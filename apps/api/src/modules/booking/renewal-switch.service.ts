// 006:T028 amended of specs/006-programme (B-FA lane r2; SRS DEC-116's note, FR-754's note of
// 2026-12-01; the owner's «لا انا عايز زر التجديد يكون لكل اشتراك», «ايوة», and his «موافق» on the
// teacher seeing a late turn-on's outcome before pressing; kernel.md's `programme.setRenewal` row):
// the teacher's renewal switch of one recitation enrollment, `programme.setRenewal`, keyed (scope
// `programme.setRenewal`). It replaces the package's `teacher.packages.setRenewal` (never released).
//
// The enrollment and its programme read with no lock: another teacher's or an unknown id NOT_FOUND
// (R-GENDER-2's shape). Then the locks in the one order (`row-lock.ts`), the same set whatever the
// status read (an enrollment may end between the read and the locks): `users` (the teacher and the
// student, one call, id order: the order a hold takes the pair in); its weekly time
// (`availability_slots`) and the live holds on it (`slot_holds`); then `programmes` and
// `enrollments`; everything decided read again under them at the database's clock (T005's rule 1).
//   - An ijazah-track programme: `CONFLICT` `not_recitation_programme`.
//   - Off while this enrollment's renewal is open: `CONFLICT` `renewal_lock` with the window's end
//     (`until`); otherwise written.
//   - On for an enrollment that has not ended, or one already renewed: written, nothing opened.
//   - On for an enrollment that ended with it off: the late turn-on's one rule (`renewals.lateOpenOf`,
//     the rule `programme.get` shows beforehand). `can_open`: the switch written and the renewal
//     opened, answered `lateOpen: { outcome: 'opened', enrollmentId }`; `late_open_passed` (with the
//     last instant, `until`) or `time_taken`: refused, nothing written.
// Every refusal logs one line of ids and the cause (FR-760); every write one line of ids.
import type {
  ProgrammeSetRenewalInput,
  ProgrammeSetRenewalOutput,
  ProgrammeSetRenewalRefusal,
} from '@ijazah/contracts';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { type LockedTable, lockRows } from '../../platform/db/row-lock.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Renewals } from './renewals.service.js';
import {
  activeHoldIdsOnSlot,
  type RenewalSource,
  renewalSourceOf,
  writeRenewalSwitch,
} from './renewals.repository.js';

/** The switch's reads, locks and write, stood in by a spec. */
export interface RenewalSwitchStore {
  sourceOf(tx: Transaction, enrollmentId: string): Promise<RenewalSource | null>;
  lockRows(tx: Transaction, table: LockedTable, ids: readonly string[]): Promise<void>;
  activeHoldIdsOnSlot(tx: Transaction, slotId: string, at: Date): Promise<string[]>;
  clock(tx: Transaction): Promise<Date>;
  writeSwitch(tx: Transaction, enrollmentId: string, on: boolean): Promise<void>;
}

const renewalSwitchStore: RenewalSwitchStore = {
  sourceOf: renewalSourceOf,
  lockRows,
  activeHoldIdsOnSlot,
  clock: clockTimestamp,
  writeSwitch: writeRenewalSwitch,
};

interface SwitchLog {
  info(fields: Readonly<Record<string, unknown>>, message: string): void;
}

export interface RenewalSwitch {
  setRenewal(
    teacherUserId: string,
    input: ProgrammeSetRenewalInput,
    log: SwitchLog,
  ): Promise<ProgrammeSetRenewalOutput>;
}

export interface RenewalSwitchDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly renewals: Pick<Renewals, 'lockedUntil' | 'lateOpenOf' | 'openLate'>;
  readonly store?: RenewalSwitchStore;
}

/** A refusal's `CONFLICT`, logged once with the ids and the cause. */
function refused(
  log: SwitchLog,
  ids: Readonly<Record<string, string>>,
  cause: ProgrammeSetRenewalRefusal,
  until?: Date,
): DomainError {
  log.info({ ...ids, cause }, 'A renewal switch change was refused');
  return markRefusalLogged(
    new DomainError('CONFLICT', undefined, {
      details: [
        { path: 'cause', code: cause },
        ...(until === undefined ? [] : [{ path: 'until', code: until.toISOString() }]),
      ],
    }),
  );
}

/** `programme.setRenewal` over `dependencies` (this file's head). */
export function createRenewalSwitch({
  idempotency,
  renewals,
  store = renewalSwitchStore,
}: RenewalSwitchDependencies): RenewalSwitch {
  /** The locks in the one order, then the enrollment read again under them. */
  const lockedSource = async (
    tx: Transaction,
    seen: RenewalSource,
  ): Promise<RenewalSource | null> => {
    // The same set whatever the status read: an enrollment may end between the read and the locks,
    // and its late turn-on is then decided under the weekly time's locks too.
    await store.lockRows(tx, 'users', [seen.teacherUserId, seen.studentUserId].sort());
    await store.lockRows(tx, 'availability_slots', [seen.slotId]);
    await store.lockRows(
      tx,
      'slot_holds',
      await store.activeHoldIdsOnSlot(tx, seen.slotId, await store.clock(tx)),
    );
    await store.lockRows(tx, 'programmes', [seen.enrollmentId]);
    await store.lockRows(tx, 'enrollments', [seen.enrollmentId]);
    return store.sourceOf(tx, seen.enrollmentId);
  };

  return {
    setRenewal: (teacherUserId, { idempotencyKey, ...input }, log) =>
      idempotency.run(
        { scope: 'programme.setRenewal', key: idempotencyKey, actorId: teacherUserId, input },
        async (tx): Promise<ProgrammeSetRenewalOutput> => {
          const ids = { teacherUserId, enrollmentId: input.enrollmentId };
          const seen = await store.sourceOf(tx, input.enrollmentId);
          if (seen === null || seen.teacherUserId !== teacherUserId) {
            throw new DomainError('NOT_FOUND');
          }
          const source = await lockedSource(tx, seen);
          if (source === null || source.teacherUserId !== teacherUserId) {
            throw new DomainError('NOT_FOUND');
          }
          if (source.track !== 'recitation') {
            throw refused(log, ids, 'not_recitation_programme');
          }
          const at = await store.clock(tx);
          if (!input.on) {
            const until = await renewals.lockedUntil(tx, source, at);
            if (until !== null) throw refused(log, ids, 'renewal_lock', until);
            await store.writeSwitch(tx, source.enrollmentId, false);
            log.info({ ...ids, renewalEnabled: false }, 'A renewal switch was set');
            return { renewalEnabled: false };
          }
          const late = await renewals.lateOpenOf(tx, source, at);
          if (late !== null && late.state !== 'can_open') {
            throw refused(
              log,
              ids,
              late.state,
              late.state === 'late_open_passed' ? late.until : undefined,
            );
          }
          await store.writeSwitch(tx, source.enrollmentId, true);
          log.info({ ...ids, renewalEnabled: true }, 'A renewal switch was set');
          if (late === null) return { renewalEnabled: true };
          const enrollmentId = await renewals.openLate(tx, source, at);
          log.info(
            { ...ids, renewalEnrollmentId: enrollmentId, reason: 'renewal_opened' },
            'A late renewal was opened',
          );
          return { renewalEnabled: true, lateOpen: { outcome: 'opened', enrollmentId } };
        },
      ),
  };
}
