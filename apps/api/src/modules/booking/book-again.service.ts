// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761, FR-760; the conflict check's §2.2a,
// §2.5, §2.6; the owner's Q-9 (a) and round 3 of 2026-12-01): a later recitation package with the
// same teacher, booked with no assessment, `booking.programme.bookAgain`.
//
// THE RULE. Allowed only on the student's own hold of a recitation programme package whose teacher
// already held an assessment with the student: a programme of the pair, any kind and any state,
// whose session 1 (or its make-up) was delivered (sessions' `assessmentOutcome`). Otherwise
// `CONFLICT` `assessment_needed`, and the ordinary paid or free booking applies; the recitation
// programme switched off, `programme_disabled`. Today's hold refusals stand beside them
// (`NOT_FOUND`, `HOLD_EXPIRED`, `SUMMARY_CHANGED`, `NOT_BOOKABLE`, `ACCOUNT_NOT_ACTIVE`).
//
// THE BOOKING (the student; keyed `run`, scope `booking.programme.bookAgain`), one transaction, in
// kernel.md's `bookAgain` row's order, today's confirmation order: the hold's checks with no lock
// (Pay's `payTargetOf`); then `users` (both, one call, id order), under which the pair's earlier
// assessment is read; then Pay's `enrollOnHold` (`users` and the slot again, `slot_holds`; the
// visibility, the standing and the package read again, at the recitation track's own switch, fee
// and length; the enrollment written, the hold linked); then booking's `confirmFreeEnrollment` (the
// hold converted, the enrollment confirmed, no order, no gateway call, no
// `enrollment_events(confirmed)` row); then the programme started `awaiting_offer`,
// `assessment_kind = 'none'`, with no session 1, at the rates in force (FR-746; the half null on
// recitation). The teacher's 24 hours run from the booking (`programmes.rules.ts`' `offerBasisOf`),
// so the offer is the next step; the enrollment is confirmed, so the chat is open for it
// (FR-SESS-6). One info line of ids (`booked_again`). A refusal writes nothing and logs one line of
// ids and its cause (FR-760). A double tap with one key answers the first's outcome; with two keys
// the second waits on the student's account and finds the hold linked (`HOLD_EXPIRED`).
import type {
  BookAgainInput,
  BookAgainOutput,
  BookAgainRefusal,
  PackageTrack,
} from '@ijazah/contracts';
import { teacherSharePercent } from '@ijazah/contracts';
import { piasters } from '@ijazah/money';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { drawRowId } from '../../platform/db/row-id.js';
import { lockRows } from '../../platform/db/row-lock.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import {
  assessmentTeacherSharePercent,
  programmeEnabled,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { programmeAvailabilityOf, switchOnOf } from '../catalog/index.js';
import { type AssessmentOutcome, assessmentOutcome } from '../sessions/index.js';
import { pairProgrammesOf } from './book-again.repository.js';
import type { PayableProgrammeOrderOf } from './checkout-holds.service.js';
import { confirmFreeEnrollment } from './confirmation.service.js';
import { payByOf, readHoldTerms } from './holds.service.js';
import { enrollOnHold, payStoreOver, payTargetOf, type QuotedSummary } from './pay.service.js';
import { type ProgrammeRates, startProgramme } from './programmes.service.js';

/** §3.14's rates a programme starts with (FR-746), payments' keys read by name here. */
const TEACHER_SHARE_SETTING = 'teacher_share_percent';
const ASSESSMENT_TEACHER_SHARE_SETTING = 'assessment_teacher_share_percent';

/** The track a later package with the same teacher is booked on (DEC-116, FR-761). */
const RECITATION: PackageTrack = 'recitation';

/**
 * 006:T033 (B-FA; FR-763; SRS DEC-116's note; the owner's top switches, 2026-12-01): `bookAgain`'s own
 * switch (§3.14, 0 or 1, on by default), one of the settings page's top switches.
 */
export const BOOK_AGAIN_SETTING = 'book_again_enabled';

/**
 * 006:T033 (FR-763): whether `book_again_enabled` is on, the one rule `bookAgain` refuses
 * `feature_off` by and the profile's `bookAgainOpen` reads. No lock: a settings read takes none
 * (kernel.md's `settings.update` row); `bookAgain` reads it under its own locks, at the decision.
 */
export async function bookAgainSwitchOn(settings: SettingsReader): Promise<boolean> {
  return (await settings.read(BOOK_AGAIN_SETTING, programmeEnabled)) === 1;
}

/** The student `bookAgain` serves: the session's own account and gender (R-GENDER-4). */
export interface BookAgainStudent {
  readonly userId: string;
  readonly gender: RequesterGender;
}

/** `booking.programme.*`'s services. */
export interface BookAgainServices {
  bookAgain(student: BookAgainStudent, input: BookAgainInput): Promise<BookAgainOutput>;
}

export interface BookAgainDependencies {
  readonly database: Database;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  readonly settings: SettingsReader;
  readonly log: Pick<Logger, 'info'>;
  /** Payments' read of a payable programme order (Pay's check, 006:T009), bound by `main.ts`. */
  readonly programmeOrders: PayableProgrammeOrderOf;
  /** Sessions' session-1 chain of an enrollment; sessions' own unless a spec sets one. */
  readonly heldAssessment?: (tx: Transaction, enrollmentId: string) => Promise<AssessmentOutcome>;
  /** The clock before the transaction; the system's unless a spec sets one. */
  readonly now?: () => Date;
}

/**
 * Whether the teacher already held an assessment with the student: a programme of the pair whose
 * session 1, or its make-up, was delivered (this file's head). Read under both accounts' locks.
 */
export async function heldAnAssessment(
  tx: Transaction,
  pair: { readonly studentUserId: string; readonly teacherUserId: string },
  reads: {
    readonly programmesOf: typeof pairProgrammesOf;
    readonly outcome: (tx: Transaction, enrollmentId: string) => Promise<AssessmentOutcome>;
  },
): Promise<boolean> {
  // One query at a time on the one transaction (PR #156 r1 nit), the pair's programmes being few.
  for (const enrollmentId of await reads.programmesOf(tx, pair.studentUserId, pair.teacherUserId)) {
    if ((await reads.outcome(tx, enrollmentId)).kind === 'delivered') return true;
  }
  return false;
}

/** The rates a programme with no assessment starts with: those in force (FR-746), no half. */
async function ratesInForce(settings: SettingsReader): Promise<ProgrammeRates> {
  const [share, assessment] = await Promise.all([
    settings.read(TEACHER_SHARE_SETTING, teacherSharePercent),
    settings.read(ASSESSMENT_TEACHER_SHARE_SETTING, assessmentTeacherSharePercent),
  ]);
  return {
    teacherSharePercent: share,
    assessmentTeacherPercent: assessment,
    halfReleasePercent: null,
  };
}

function refusalOf(cause: BookAgainRefusal): DomainError {
  return markRefusalLogged(
    new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
  );
}

/** `bookAgain`'s services (this file's head). */
export function createBookAgainServices({
  database,
  idempotency,
  settings,
  log,
  programmeOrders,
  heldAssessment = assessmentOutcome,
  now = () => new Date(),
}: BookAgainDependencies): BookAgainServices {
  const payStore = payStoreOver(programmeOrders);
  // The recitation track's own switch, fee and length (lane r's Q-r2: bound here per track).
  const programme = (track?: PackageTrack) => programmeAvailabilityOf(settings, track);

  const refused = (
    student: BookAgainStudent,
    teacherUserId: string | null,
    cause: BookAgainRefusal,
  ): DomainError => {
    log.info(
      { studentUserId: student.userId, teacherUserId, cause },
      'A booking with no assessment was refused',
    );
    return refusalOf(cause);
  };

  const bookAgainOn = async (
    tx: Transaction,
    student: BookAgainStudent,
    input: Omit<BookAgainInput, 'idempotencyKey'>,
    read: {
      readonly switchOn: boolean;
      readonly rates: ProgrammeRates;
      readonly terms: Awaited<ReturnType<typeof readHoldTerms>>;
      readonly enrollmentId: string;
    },
  ): Promise<BookAgainOutput> => {
    const quoted: QuotedSummary = {
      ...input.quoted,
      price_piasters: piasters(input.quoted.price_piasters),
    };
    const before = await clockTimestamp(tx);
    const target = await payTargetOf(
      tx,
      { studentUserId: student.userId, holdId: input.holdId, at: before },
      quoted,
      payStore,
    );
    if (target.kind !== 'assessment' || quoted.track !== RECITATION) {
      throw refused(student, target.teacherUserId, 'assessment_needed');
    }
    if (!read.switchOn) throw refused(student, target.teacherUserId, 'programme_disabled');
    if (payByOf(target.hold.expiresAt, read.terms).getTime() <= before.getTime()) {
      throw new DomainError('HOLD_EXPIRED');
    }
    await lockRows(tx, 'users', [...new Set([student.userId, target.teacherUserId])].sort());
    // 006:T033 (FR-763; kernel.md's `bookAgain` row): its own switch, read under the locks at the
    // decision, so a turn-off committed while the booking waited is honoured; nothing written yet.
    if (!(await bookAgainSwitchOn(settings))) {
      throw refused(student, target.teacherUserId, 'feature_off');
    }
    const held = await heldAnAssessment(
      tx,
      { studentUserId: student.userId, teacherUserId: target.teacherUserId },
      { programmesOf: pairProgrammesOf, outcome: heldAssessment },
    );
    if (!held) throw refused(student, target.teacherUserId, 'assessment_needed');
    const at = await clockTimestamp(tx);
    const { enrollmentId } = read;
    await enrollOnHold(
      tx,
      target,
      { student, enrollmentId, at, leadHours: read.terms.leadHours, quoted, programme },
      payStore,
    );
    if ((await confirmFreeEnrollment(tx, { enrollmentId, at })) !== 'confirmed') {
      throw new DomainError('HOLD_EXPIRED');
    }
    await startProgramme(tx, enrollmentId, read.rates, { kind: 'none' });
    log.info(
      {
        studentUserId: student.userId,
        teacherUserId: target.teacherUserId,
        enrollmentId,
        action: 'booked_again',
      },
      'A later recitation package was booked with no assessment',
    );
    return { enrollmentId };
  };

  return {
    bookAgain: async (student, { idempotencyKey, ...input }) => {
      const [switchOn, rates, terms, enrollmentId] = await Promise.all([
        switchOnOf(settings, RECITATION),
        ratesInForce(settings),
        readHoldTerms(settings, now()),
        drawRowId(database),
      ]);
      return idempotency.run<BookAgainOutput>(
        {
          scope: 'booking.programme.bookAgain',
          key: idempotencyKey,
          actorId: student.userId,
          input,
        },
        (tx) => bookAgainOn(tx, student, input, { switchOn, rates, terms, enrollmentId }),
      );
    },
  };
}
