// 006:T062 (SRS DEC-149; FR-812, FR-813; ADR 0031 D6): the pounds an order in another currency brought,
// recorded by an administrator where the gateway did not say them, and corrected.
//
// Everything is decided under the order's locks (`lockOrder`: the enrollment, then the order), which the
// paid event and the release sweep take too, so of two administrators one records and the other is
// told, and no release is written on a figure being changed. The share is `packages/money`'s of what
// the order brought, the instalment fee's part aside; the sweep then writes what was due.
//
// THE CORRECTION is refused once a release that draws from the order is marked paid (undo that mark
// first), and where the gateway itself said the figure. An unmarked release already written takes the
// new amount, one conditional update each, so a mark at once wins or loses whole. One that today's facts
// would not write as it stands (a refund came after it, an excuse was added) is not computed again: the
// correction is refused. 003:T149 as amended: whether the student had gone on with the teacher when a
// month's end was written is read off its amount, and the new amount is computed on the same answer, so
// a renewal paid or cancelled since changes nothing already released. Logs carry ids and the cause,
// never an amount or a reason.
import type {
  PayoutsCorrectReceivedInput,
  PayoutsRecordReceivedInput,
} from '@ijazah/contracts/admin';
import { type Piasters, piasters } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  lockOrder,
  orderById,
  type OrderReceived,
  orderReceivedOf,
  type OrderRef,
  writeOrderReceived,
} from './payments.repository.js';
import { type ReleaseRow, rewriteRelease } from './share-release.repository.js';
import {
  type PlanAt,
  type PlannedRelease,
  plannedReleases,
  type ReleaseFacts,
} from './share-release.rules.js';
import {
  type EnrollmentReleases,
  type ReleaseReads,
  releasesAmong,
  windowHoursOf,
} from './share-release.service.js';

const RECORD_SCOPE = 'payouts.recordReceived';
const CORRECT_SCOPE = 'payouts.correctReceived';
const POUNDS = 'EGP';

type Refusal =
  | 'in_pounds'
  | 'not_paid'
  | 'already_recorded'
  | 'not_recorded'
  | 'reported_by_gateway'
  | 'changed_meanwhile'
  | 'release_paid'
  | 'release_fixed';

/** A record as its audit entry names it; the key's row keeps it (JSON). */
export type ReceivedOutcome = {
  readonly paymentId: string;
  readonly received_piasters: Piasters;
  /** What a correction replaced. */
  readonly previous_piasters?: Piasters;
};

type Answer = ReceivedOutcome & { readonly replayed: boolean };

/** The administrator's two procedures on an order's pounds. */
export interface ReceivedAmounts {
  recordReceived(
    tx: Transaction,
    adminId: string,
    input: PayoutsRecordReceivedInput,
  ): Promise<Answer>;
  correctReceived(
    tx: Transaction,
    adminId: string,
    input: PayoutsCorrectReceivedInput,
  ): Promise<Answer>;
}

export interface ReceivedAmountsDependencies {
  readonly settings: SettingsReader;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly reads: ReleaseReads;
  /** The enrollment's releases with the orders each draws from (the payouts' `releaseLinesOf`). */
  readonly linesOf: (
    one: EnrollmentReleases,
    at: PlanAt,
  ) => readonly {
    readonly paidAt?: Date;
    readonly orders: readonly { readonly paymentId: string }[];
  }[];
  readonly log: Pick<Logger, 'info'>;
  readonly clock: (tx: Transaction) => Promise<Date>;
}

/**
 * The releases a correction writes again, and the renewal they were written on (`renewedAt`), none
 * where the student had not gone on in time.
 */
interface OpenReleases {
  readonly open: readonly ReleaseRow[];
  readonly renewal: Pick<ReleaseFacts, 'renewedAt'>;
}

/** The two answers a release was written on: not renewed by its due time, or renewed before it. */
const RENEWALS: readonly OpenReleases['renewal'][] = [{}, { renewedAt: new Date(0) }];

export function createReceivedAmounts({
  settings,
  idempotency,
  reads,
  linesOf,
  log,
  clock,
}: ReceivedAmountsDependencies): ReceivedAmounts {
  const refuse = (
    paymentId: string,
    code: 'NOT_FOUND' | 'CONFLICT',
    reason: Refusal | 'no_order',
  ) => {
    log.info({ paymentId, errorCode: code, reason }, "An order's pounds were not recorded");
    return markRefusalLogged(
      new DomainError(
        code,
        undefined,
        code === 'CONFLICT' ? { details: [{ path: 'paymentId', code: reason }] } : undefined,
      ),
    );
  };

  /** The order under its locks, paid and in another currency than the pound. */
  const lockedOrder = async (
    tx: Transaction,
    paymentId: string,
  ): Promise<{ readonly ref: OrderRef; readonly order: OrderReceived }> => {
    const ref = await orderById(tx, paymentId);
    if (ref === null) throw refuse(paymentId, 'NOT_FOUND', 'no_order');
    await lockOrder(tx, ref);
    const order = await orderReceivedOf(tx, paymentId);
    if (order.charged.currency === POUNDS) throw refuse(paymentId, 'CONFLICT', 'in_pounds');
    if (order.status !== 'paid' && order.status !== 'refunded') {
      throw refuse(paymentId, 'CONFLICT', 'not_paid');
    }
    return { ref, order };
  };

  /** The releases written and not marked; refused where a marked one draws from the order. */
  const openReleasesOf = async (
    tx: Transaction,
    { paymentId, enrollmentId }: OrderRef,
    at: PlanAt,
  ): Promise<OpenReleases> => {
    const [one] = await releasesAmong(tx, [enrollmentId], reads);
    if (one === undefined) return { open: [], renewal: {} };
    const paid = linesOf(one, at).some(
      ({ paidAt, orders }) =>
        paidAt !== undefined && orders.some((draw) => draw.paymentId === paymentId),
    );
    if (paid) throw refuse(paymentId, 'CONFLICT', 'release_paid');
    const open = one.written.filter(({ markedAt }) => markedAt === null);
    const renewal = RENEWALS.find((answer) => {
      const planned = plannedAgain(one, { open, renewal: answer }, at);
      return open.every((row) => {
        const now = planned.get(row.milestone);
        return (
          now?.amount_piasters === row.amount_piasters &&
          now.topup_piasters === row.topup_piasters &&
          now.refundTakenOff_piasters === row.refundTakenOff_piasters
        );
      });
    });
    if (renewal === undefined) throw refuse(paymentId, 'CONFLICT', 'release_fixed');
    return { open, renewal };
  };

  /** What the rules would write now in place of `open`, by milestone. */
  const plannedAgain = (
    one: EnrollmentReleases,
    { open, renewal }: OpenReleases,
    at: PlanAt,
  ): ReadonlyMap<string, PlannedRelease> => {
    const milestones = new Set<string>(open.map(({ milestone }) => milestone));
    const written = one.facts.written.filter(({ milestone }) => !milestones.has(milestone));
    const { renewedAt: _since, ...facts } = one.facts;
    return new Map(
      plannedReleases({ ...facts, written, ...renewal }, at).map((part) => [part.milestone, part]),
    );
  };

  const rewriteOpen = async (
    tx: Transaction,
    { paymentId, enrollmentId }: OrderRef,
    releases: OpenReleases,
    at: PlanAt,
  ): Promise<void> => {
    const [one] = await releasesAmong(tx, [enrollmentId], reads);
    const planned = one === undefined ? undefined : plannedAgain(one, releases, at);
    for (const { id, milestone } of releases.open) {
      const part = planned?.get(milestone);
      const amount_piasters = part?.amount_piasters ?? null;
      // A release of nothing is no row (the table's own check), so it cannot be written again as one.
      if (part === undefined || amount_piasters === null) {
        throw refuse(paymentId, 'CONFLICT', 'release_fixed');
      }
      if (!(await rewriteRelease(tx, id, { ...part, amount_piasters }))) {
        throw refuse(paymentId, 'CONFLICT', 'release_paid');
      }
    }
  };

  return {
    recordReceived: async (tx, adminId, { idempotencyKey, ...input }) => {
      const { outcome, replayed } = await idempotency.runOn<ReceivedOutcome>(
        tx,
        { scope: RECORD_SCOPE, key: idempotencyKey, actorId: adminId, input },
        async (on) => {
          const { paymentId, reason } = input;
          const received_piasters = piasters(input.received_piasters);
          const { order } = await lockedOrder(on, paymentId);
          if (order.received_piasters !== null) {
            throw refuse(paymentId, 'CONFLICT', 'already_recorded');
          }
          const at = await clock(on);
          await writeOrderReceived(on, paymentId, order, received_piasters, {
            adminId,
            at,
            reason,
          });
          log.info({ adminId, paymentId }, "An order's pounds were recorded");
          return { paymentId, received_piasters };
        },
      );
      return { ...outcome, replayed };
    },

    correctReceived: async (tx, adminId, { idempotencyKey, ...input }) => {
      const { outcome, replayed } = await idempotency.runOn<ReceivedOutcome>(
        tx,
        { scope: CORRECT_SCOPE, key: idempotencyKey, actorId: adminId, input },
        async (on) => {
          const { paymentId, reason } = input;
          const received_piasters = piasters(input.received_piasters);
          const { ref, order } = await lockedOrder(on, paymentId);
          const previous_piasters = order.received_piasters;
          if (previous_piasters === null) throw refuse(paymentId, 'CONFLICT', 'not_recorded');
          if (!order.byAdmin) throw refuse(paymentId, 'CONFLICT', 'reported_by_gateway');
          if (previous_piasters !== input.current_piasters) {
            throw refuse(paymentId, 'CONFLICT', 'changed_meanwhile');
          }
          const [now, windowHours] = await Promise.all([clock(on), windowHoursOf(settings)]);
          const at = { now, windowHours };
          const open = await openReleasesOf(on, ref, at);
          await writeOrderReceived(on, paymentId, order, received_piasters, {
            adminId,
            at: now,
            reason,
          });
          await rewriteOpen(on, ref, open, at);
          log.info({ adminId, paymentId }, "An order's pounds were corrected");
          return { paymentId, received_piasters, previous_piasters };
        },
      );
      return { ...outcome, replayed };
    },
  };
}
