// 006:T079 of specs/006-programme (the owner, 2026-12-23, «موافق على الكل»; SRS DEC-183; FR-706a as
// amended): a late offer. The offer's time is open (`programme_offer_limit_hours` 0), so a missing one
// is late, not refused (`programmes.rules.ts`): the teacher is asked for it as the assessment ends and
// reminded once it is late, and the student may report it.
//
// THE PUSHES (`tellTeacher`), the sweep's and the report's: one notification row of the enrollment's id
// (R-HONEST-5) on the caller's transaction and its after-commit list, and the instant on the programme,
// so neither is sent twice. The caller holds the teacher's row `FOR KEY SHARE`, taken first
// (kernel.md), and the programme's: the row's foreign key waits on nothing.
//
// THE REPORT (`programme.reportLateOffer`), the student's, keyed. The programme read with no lock for
// its student (another's NOT_FOUND), then the teacher's row `FOR KEY SHARE`, `programmes` and
// `enrollments`, read again under them. Refused `CONFLICT` with its cause, nothing written, one line of
// ids and the cause: `not_awaiting_offer`; `assessment_not_delivered`; `too_early`, not late yet. Then
// the `no_offer` item: opened with the report, or the report written on the open one; and the teacher
// is told at once, while the offer may still be sent. An item already reported answers its own instant
// and tells nobody again. An administrator's extension closes the item, so a later report opens a new
// one. The offer, once sent, withdraws the item (`programmes.service.ts`).
import type {
  ProgrammeActionInput,
  ProgrammeReportLateOfferOutput,
  ProgrammeReportLateOfferRefusal,
} from '@ijazah/contracts';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Transaction } from '../../platform/db/prisma.repository.js';
import { keyShareRows, lockRows } from '../../platform/db/row-lock.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { type LivePublisher, onList } from '../../platform/live/live-publisher.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { AssessmentOutcome, NotHeldAnswerHours } from '../sessions/index.js';
import { readOfferTiming } from './offer-timing.js';
import { answerHoursOf, assessmentOutcomeHeld } from './programme-close.service.js';
import {
  insertRequest,
  lastExtendedAt,
  markReported,
  openNoOfferItem,
} from './programme-requests.repository.js';
import { markOfferPush, type ProgrammeFacts, programmeFactsOf } from './programmes.repository.js';
import { offerBasisOf, offerClosesOf, offerDueOf, offerOpenOn } from './programmes.rules.js';

/** The two kinds a teacher is told of an awaited offer by. */
export type AwaitedOfferNotice = 'programme_offer_requested' | 'programme_offer_late';

/** Where the pushes are recorded, on the caller's transaction (the notifications module's writer). */
export interface AwaitedOfferNotices {
  record(
    tx: Transaction,
    notice: {
      readonly userId: string;
      readonly type: AwaitedOfferNotice;
      readonly payload: { readonly enrollmentId: string };
    },
  ): Promise<unknown>;
}

const NOTICE_OF = { ask: 'programme_offer_requested', remind: 'programme_offer_late' } as const;

/** The write of a push's instant; a spec's stand-in. */
export type MarkOfferPush = typeof markOfferPush;

/** The push to the teacher and its instant (this file's head, THE PUSHES). */
export async function tellTeacher(
  tx: Transaction,
  { enrollmentId, teacherUserId }: Pick<ProgrammeFacts, 'enrollmentId' | 'teacherUserId'>,
  { push, at }: { readonly push: 'ask' | 'remind'; readonly at: Date },
  {
    notices,
    live,
    mark,
  }: {
    readonly notices: AwaitedOfferNotices;
    readonly live: LivePublisher;
    readonly mark: MarkOfferPush;
  },
): Promise<void> {
  await onList(tx, live, () =>
    notices.record(tx, {
      userId: teacherUserId,
      type: NOTICE_OF[push],
      payload: { enrollmentId },
    }),
  );
  await mark(tx, enrollmentId, push, at);
}

/** What the report reads and writes, over booking's rows and the owners' entries. */
export interface LateOfferStore {
  programmeFactsOf(tx: Transaction, enrollmentId: string): Promise<ProgrammeFacts | null>;
  keyShareTeacher(tx: Transaction, teacherUserId: string): Promise<void>;
  lockProgramme(tx: Transaction, enrollmentId: string): Promise<void>;
  lockEnrollment(tx: Transaction, enrollmentId: string): Promise<void>;
  assessmentOutcome(
    tx: Transaction,
    enrollmentId: string,
    answerHours: NotHeldAnswerHours,
  ): Promise<AssessmentOutcome>;
  lastExtendedAt(tx: Transaction, enrollmentId: string): Promise<Date | null>;
  openItem: typeof openNoOfferItem;
  insertItem: typeof insertRequest;
  markReported: typeof markReported;
  markOfferPush: MarkOfferPush;
}

export const lateOfferStore: LateOfferStore = {
  programmeFactsOf,
  keyShareTeacher: (tx, teacherUserId) => keyShareRows(tx, 'users', [teacherUserId]),
  lockProgramme: (tx, enrollmentId) => lockRows(tx, 'programmes', [enrollmentId]),
  lockEnrollment: (tx, enrollmentId) => lockRows(tx, 'enrollments', [enrollmentId]),
  assessmentOutcome: assessmentOutcomeHeld,
  lastExtendedAt: (tx, enrollmentId) => lastExtendedAt(tx, enrollmentId, 'no_offer'),
  openItem: openNoOfferItem,
  insertItem: insertRequest,
  markReported,
  markOfferPush,
};

/** What the report is built over; the composition root binds the writer. */
export interface LateOfferDependencies {
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly settings: SettingsReader;
  readonly log: { info(fields: Readonly<Record<string, unknown>>, message: string): void };
  readonly notices?: AwaitedOfferNotices | undefined;
  /** The database's clock on the transaction (`clock_timestamp()`), the report's instant. */
  readonly clock?: (tx: Transaction) => Promise<Date>;
  readonly store?: LateOfferStore;
}

/** `programme.reportLateOffer` (this file's head, THE REPORT). */
export function reportLateOffer(
  studentUserId: string,
  { idempotencyKey, ...input }: ProgrammeActionInput,
  live: LivePublisher,
  {
    idempotency,
    settings,
    log,
    notices,
    clock = clockTimestamp,
    store = lateOfferStore,
  }: LateOfferDependencies,
): Promise<ProgrammeReportLateOfferOutput> {
  const { enrollmentId } = input;
  const ids = { studentUserId, enrollmentId };
  const refused = (cause: ProgrammeReportLateOfferRefusal): DomainError => {
    log.info({ ...ids, reason: cause }, 'A report of a late offer was refused');
    return markRefusalLogged(
      new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
    );
  };
  return idempotency.run(
    { scope: 'programme.reportLateOffer', key: idempotencyKey, actorId: studentUserId, input },
    async (tx) => {
      const seen = await store.programmeFactsOf(tx, enrollmentId);
      if (seen === null || seen.studentUserId !== studentUserId) throw new DomainError('NOT_FOUND');
      await store.keyShareTeacher(tx, seen.teacherUserId);
      await store.lockProgramme(tx, enrollmentId);
      await store.lockEnrollment(tx, enrollmentId);
      const facts = await store.programmeFactsOf(tx, enrollmentId);
      if (facts?.state !== 'awaiting_offer' || facts.status !== 'confirmed') {
        throw refused('not_awaiting_offer');
      }
      const outcome = await offerBasisOf(facts, async () =>
        store.assessmentOutcome(tx, enrollmentId, await answerHoursOf(settings)),
      );
      const counted = {
        outcome,
        extendedAt: await store.lastExtendedAt(tx, enrollmentId),
        ...(await readOfferTiming(settings)),
      };
      const dueAt = offerDueOf(counted);
      if (!offerOpenOn(outcome) || dueAt === null) throw refused('assessment_not_delivered');
      const at = await clock(tx);
      if (at.getTime() <= dueAt.getTime()) throw refused('too_early');
      const item = await store.openItem(tx, enrollmentId);
      if (item !== null && item.reportedAt !== null) {
        return { reportedAt: item.reportedAt.toISOString() };
      }
      if (item === null) {
        await store.insertItem(tx, {
          enrollmentId,
          teacherUserId: facts.teacherUserId,
          kind: 'no_offer',
          reportedAt: at,
        });
      } else {
        await store.markReported(tx, item.id, at);
      }
      const closesAt = offerClosesOf(counted);
      if (notices !== undefined && (closesAt === null || at.getTime() <= closesAt.getTime())) {
        await tellTeacher(
          tx,
          facts,
          { push: 'remind', at },
          { notices, live, mark: store.markOfferPush },
        );
      }
      log.info({ ...ids, reason: 'offer_reported_late' }, 'A late offer was reported');
      live.afterCommit([studentUserId, facts.teacherUserId], { type: 'enrollment', enrollmentId });
      return { reportedAt: at.toISOString() };
    },
  );
}
