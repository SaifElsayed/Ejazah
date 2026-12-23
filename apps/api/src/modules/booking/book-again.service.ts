// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761, FR-760; the conflict check's §2.2a,
// §2.5, §2.6; the owner's Q-9 (a) and round 3 of 2026-12-01): a later recitation package with the
// same teacher, booked with no assessment, `booking.programme.bookAgain`.
//
// THE RULE. Allowed only on the student's own hold of a recitation programme package whose teacher
// already held an assessment with the student: a programme of the pair, any kind and any state,
// whose session 1 (or its make-up) was delivered (sessions' `assessmentOutcome`). Otherwise
// `CONFLICT` `assessment_needed`, and the ordinary paid or free booking applies. 006:T034 (FR-764):
// the recitation switch is «creating new recitation packages», so it closes no booking here
// (`programme_disabled` removed). Today's hold refusals stand beside them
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
//
// 006:T046 (B-MW; SRS DEC-127; FR-791 to FR-793; the owner's A1 to A3; the reviewer's ruling of
// 2026-12-03 on FR-791). The ijazah track is booked again the same way: allowed only when the pair's
// ijazah-track programme had its session 1 (or its make-up) delivered (A1; the recitation track keeps
// FR-761's rule, any track's assessment), behind its own switch `ijazah_book_again_enabled` read under
// the locks (A3; neither switch reads the other), at the rates in force at the booking,
// `ijazah_half_release_percent` included, read as the free ijazah booking reads them (FR-746). Its
// offer takes either plan with no fee (A2): a `none` programme has no assessment order.
import type {
  BookAgainInput,
  BookAgainOutput,
  BookAgainRefusal,
  PackageTrack,
} from '@ijazah/contracts';
import { teacherSharePercent } from '@ijazah/contracts';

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
  ijazahHalfReleasePercent,
  programmeEnabled,
} from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { discoveryStore, programmeAvailabilityOf } from '../catalog/index.js';
import { visibleTeachers } from '../identity/index.js';
import type { PayableCountries } from '../pricing/index.js';
import {
  type AssessmentOutcome,
  assessmentOutcome,
  assessmentOutcomeOf,
  type EnrollmentSessionRow,
  makeupOriginsAmong,
  sessionsOfEnrollments,
} from '../sessions/index.js';
import {
  pairProgrammesAmong,
  pairProgrammesOf,
  wishedClosesAmong,
} from './book-again.repository.js';
import { type AssessmentFeeKeptOf, carriedFeeOf } from './carried-fee.service.js';
import type { PayableProgrammeOrderOf } from './checkout-holds.service.js';
import { confirmFreeEnrollment } from './confirmation.service.js';
import { payByOf, readHoldTerms } from './holds.service.js';
import { newBookingsOn } from './new-bookings.js';
import { enrollOnHold, type PayStore, payStoreOver, payTargetOf, quotedOf } from './pay.service.js';
import { type ProgrammeRates, startProgramme } from './programmes.service.js';

/** §3.14's rates a programme starts with (FR-746), payments' keys read by name here. */
const TEACHER_SHARE_SETTING = 'teacher_share_percent';
const ASSESSMENT_TEACHER_SHARE_SETTING = 'assessment_teacher_share_percent';
const IJAZAH_HALF_RELEASE_SETTING = 'ijazah_half_release_percent';

/**
 * 006:T033 (B-FA; FR-763; SRS DEC-116's note; the owner's top switches, 2026-12-01): `bookAgain`'s own
 * switch (§3.14, 0 or 1, on by default), one of the settings page's top switches.
 */
export const BOOK_AGAIN_SETTING = 'book_again_enabled';

/**
 * 006:T046 (B-MW; SRS DEC-127; FR-793; the owner's A3): the ijazah track's own switch (§3.14, 0 or 1, on
 * by default), a top switch beside `book_again_enabled`, which now governs the recitation track only.
 */
export const IJAZAH_BOOK_AGAIN_SETTING = 'ijazah_book_again_enabled';

/** 006:T046 (FR-793): each track's switch; neither reads the other. */
const BOOK_AGAIN_SETTINGS: Readonly<Record<PackageTrack, string>> = {
  recitation: BOOK_AGAIN_SETTING,
  ijazah_track: IJAZAH_BOOK_AGAIN_SETTING,
};

/**
 * 006:T033 (FR-763), 006:T046 (FR-793): whether `track`'s switch is on, the one rule `bookAgain`
 * refuses `feature_off` by and the profile's `bookAgainOpen` reads. No lock: a settings read takes
 * none (kernel.md's `settings.update` row); `bookAgain` reads it under its own locks, at the decision.
 */
export async function bookAgainSwitchOn(
  settings: SettingsReader,
  track: PackageTrack,
): Promise<boolean> {
  return (await settings.read(BOOK_AGAIN_SETTINGS[track], programmeEnabled)) === 1;
}

/**
 * 006:T046 (FR-791; the owner's A1): the track whose programmes open `track`'s booking again: the
 * ijazah track only its own; the recitation track any (FR-761's rule, unchanged).
 */
export function heldOnTrackOf(track: PackageTrack): PackageTrack | undefined {
  return track === 'ijazah_track' ? 'ijazah_track' : undefined;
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
  /** 006:T056 (FR-805): the check of the hold's country, pricing's; none bound, no refusal. */
  readonly countries?: PayableCountries;
  /** 006:T060 (FR-808): pricing's quotes; none bound, nothing is priced in the hold's country. */
  readonly quotes?: PayStore['quotes'];
  /** 006:T080: payments' `assessmentFeeKeptOf`; none bound, no earlier fee is carried. */
  readonly feeKept?: AssessmentFeeKeptOf;
  /** Sessions' session-1 chain of an enrollment; sessions' own unless a spec sets one. */
  readonly heldAssessment?: (tx: Transaction, enrollmentId: string) => Promise<AssessmentOutcome>;
  /** The clock before the transaction; the system's unless a spec sets one. */
  readonly now?: () => Date;
}

/**
 * 006:T070 (SRS DEC-161; FR-761 as amended): an assessment opens a booking with none only when it was
 * held after the last programme of the pair an administrator closed at the teacher's wish.
 */
function heldSince(heldAt: Date | undefined, wishedCloseAt: Date | undefined): boolean {
  if (heldAt === undefined) return false;
  return wishedCloseAt === undefined || heldAt.getTime() > wishedCloseAt.getTime();
}

/**
 * Whether the teacher already held an assessment with the student: a programme of the pair whose
 * session 1, or its make-up, was delivered (this file's head). Read under both accounts' locks.
 * 006:T046 (FR-791): on `pair.track`'s programmes only when one is named (`heldOnTrackOf`). 006:T070: a
 * newer one than the last close at the teacher's wish (`heldSince`).
 */
export async function heldAnAssessment(
  tx: Transaction,
  pair: {
    readonly studentUserId: string;
    readonly teacherUserId: string;
    readonly track?: PackageTrack | undefined;
  },
  reads: {
    readonly programmesOf: typeof pairProgrammesOf;
    readonly outcome: (tx: Transaction, enrollmentId: string) => Promise<AssessmentOutcome>;
    readonly wishedCloses: typeof wishedClosesAmong;
  },
): Promise<boolean> {
  // One query at a time on the one transaction (PR #156 r1 nit), the pair's programmes being few.
  const enrollmentIds = await reads.programmesOf(
    tx,
    pair.studentUserId,
    pair.teacherUserId,
    pair.track,
  );
  if (enrollmentIds.length === 0) return false;
  const closes = await reads.wishedCloses(tx, pair.studentUserId, [pair.teacherUserId]);
  for (const enrollmentId of enrollmentIds) {
    const outcome = await reads.outcome(tx, enrollmentId);
    if (outcome.kind !== 'delivered') continue;
    if (heldSince(outcome.endsAt, closes.get(pair.teacherUserId))) return true;
  }
  return false;
}

/** 006:T052: one teacher and the track the student would book again on. */
export interface BookAgainPair {
  readonly teacherUserId: string;
  readonly track: PackageTrack;
}

/** 006:T052: the pairs `bookAgainOpenAmong` found open. */
export interface BookAgainOpen {
  has(pair: BookAgainPair): boolean;
}

/** What `bookAgainOpenAmong` reads, each in one statement for every pair asked. */
export interface BookAgainOpenReads {
  /** Identity's predicate (FR-PAYG-12) for booking: the ids visible to the student. */
  visibleTeachers(
    tx: Transaction,
    gender: RequesterGender,
    query: { readonly purpose: 'book'; readonly teacherIds: readonly string[] },
  ): Promise<readonly { readonly id: string }[]>;
  /** Catalog's active packages of the teachers. */
  packagesOf(
    tx: Transaction,
    teacherIds: readonly string[],
  ): Promise<
    readonly {
      readonly teacherUserId: string;
      readonly track: PackageTrack;
      readonly isProgramme: boolean;
    }[]
  >;
  /** The student's programmes with the teachers, any kind and state. */
  programmesAmong(
    tx: Transaction,
    studentUserId: string,
    teacherIds: readonly string[],
  ): Promise<readonly (BookAgainPair & { readonly enrollmentId: string })[]>;
  /** Of the enrollments, those whose assessment was held (sessions' `delivered`), and when. */
  heldAmong(tx: Transaction, enrollmentIds: readonly string[]): Promise<ReadonlyMap<string, Date>>;
  /** 006:T070: each teacher's last programme with the student closed at his wish. */
  wishedClosesAmong(
    tx: Transaction,
    studentUserId: string,
    teacherIds: readonly string[],
  ): Promise<ReadonlyMap<string, Date>>;
}

/** A pair as a key: ids and a track's word hold no space. */
const keyOf = ({ teacherUserId, track }: BookAgainPair): string => `${teacherUserId} ${track}`;

/**
 * 006:T052 (SRS DEC-146; FR-803): of `pairs`, those `student` may book again now with no assessment,
 * the one rule «احجز مجددًا مع الشيخ» is drawn by, whoever draws it: a whole page of ended enrollments,
 * or one pair alone. Open when, in this order:
 * - the track's own switch is on and its assessment fee is set (`programmeAvailabilityOf`: with none,
 *   the teacher's page shows no package to book);
 * - the teacher passes identity's visibility predicate for a booking by this student (the gender, the
 *   approval, the payout account, a live and active account);
 * - the teacher has an active programme package on the track;
 * - the teacher already held an assessment with the student (`heldAnAssessment`'s rule and
 *   `heldOnTrackOf`'s track: FR-761, FR-791), after the last close at the teacher's wish (006:T070).
 * One statement of each kind for all the pairs, and none for what the step before closed. No lock:
 * `bookAgain` decides again under its own.
 */
export async function bookAgainOpenAmong(
  tx: Transaction,
  student: BookAgainStudent,
  pairs: readonly BookAgainPair[],
  settings: SettingsReader,
  reads: BookAgainOpenReads = bookAgainOpenReads,
): Promise<BookAgainOpen> {
  const open = new Set<string>();
  const answer: BookAgainOpen = { has: (pair) => open.has(keyOf(pair)) };
  const tracks = new Set<PackageTrack>();
  for (const track of new Set(pairs.map((pair) => pair.track))) {
    if (!(await bookAgainSwitchOn(settings, track))) continue;
    if ((await programmeAvailabilityOf(settings, track)).open) tracks.add(track);
  }
  const asked = pairs.filter(({ track }) => tracks.has(track));
  if (asked.length === 0) return answer;
  const visible = await reads.visibleTeachers(tx, student.gender, {
    purpose: 'book',
    teacherIds: [...new Set(asked.map(({ teacherUserId }) => teacherUserId))],
  });
  if (visible.length === 0) return answer;
  const teacherIds = visible.map(({ id }) => id);
  const offered = new Set(
    (await reads.packagesOf(tx, teacherIds))
      .filter(({ isProgramme }) => isProgramme)
      .map((one) => keyOf(one)),
  );
  const offering = asked
    .filter((pair) => teacherIds.includes(pair.teacherUserId))
    .filter((pair) => offered.has(keyOf(pair)));
  if (offering.length === 0) return answer;
  const programmes = await reads.programmesAmong(tx, student.userId, teacherIds);
  const held = await reads.heldAmong(
    tx,
    programmes.map(({ enrollmentId }) => enrollmentId),
  );
  const closes = await reads.wishedClosesAmong(tx, student.userId, teacherIds);
  for (const pair of offering) {
    const track = heldOnTrackOf(pair.track);
    const assessed = programmes.some(
      (one) =>
        one.teacherUserId === pair.teacherUserId &&
        (track === undefined || one.track === track) &&
        heldSince(held.get(one.enrollmentId), closes.get(pair.teacherUserId)),
    );
    if (assessed) open.add(keyOf(pair));
  }
  return answer;
}

/**
 * Of `enrollmentIds`, those whose assessment was held, each with when: sessions' own walk (`assessmentOutcomeOf`)
 * over the sessions and the make-ups' originals, each read for them all at once. No remedy is read:
 * it tells a chain still waiting from one ended with none, never one delivered.
 */
export async function assessmentsHeldAmong(
  tx: Transaction,
  enrollmentIds: readonly string[],
): Promise<ReadonlyMap<string, Date>> {
  const sessions = await sessionsOfEnrollments(tx, enrollmentIds);
  const origins = await makeupOriginsAmong(tx, enrollmentIds);
  const outcomeOf = (rows: readonly EnrollmentSessionRow[]): AssessmentOutcome =>
    assessmentOutcomeOf(
      rows.map(({ id, sequenceNumber, status, endsAt }) => ({
        id,
        sequenceNumber,
        status,
        endsAt,
        makeupForSessionId: origins.get(id) ?? null,
        remedyStatus: null,
      })),
    );
  const held = new Map<string, Date>();
  for (const id of enrollmentIds) {
    const outcome = outcomeOf(sessions.get(id) ?? []);
    if (outcome.kind === 'delivered') held.set(id, outcome.endsAt);
  }
  return held;
}

/** The reads over the owners' entries (R-API-6) and booking's own programmes. */
const bookAgainOpenReads: BookAgainOpenReads = {
  visibleTeachers,
  packagesOf: discoveryStore.packagesOf,
  programmesAmong: pairProgrammesAmong,
  heldAmong: assessmentsHeldAmong,
  wishedClosesAmong,
};

/**
 * The rates a programme with no assessment starts with: those in force at the booking (FR-746), the
 * half on the ijazah track only. 006:T046 (FR-791; the reviewer's ruling of 2026-12-03): an ijazah
 * one is a new ijazah programme, read exactly as the free ijazah booking reads them
 * (`free-assessment.service.ts`' `ratesInForce`).
 */
export async function ratesInForce(
  settings: SettingsReader,
  track: PackageTrack,
): Promise<ProgrammeRates> {
  const [share, assessment, half] = await Promise.all([
    settings.read(TEACHER_SHARE_SETTING, teacherSharePercent),
    settings.read(ASSESSMENT_TEACHER_SHARE_SETTING, assessmentTeacherSharePercent),
    track === 'ijazah_track'
      ? settings.read(IJAZAH_HALF_RELEASE_SETTING, ijazahHalfReleasePercent)
      : Promise.resolve(null),
  ]);
  return {
    teacherSharePercent: share,
    assessmentTeacherPercent: assessment,
    halfReleasePercent: half,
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
  countries,
  quotes,
  feeKept,
  heldAssessment = assessmentOutcome,
  now = () => new Date(),
}: BookAgainDependencies): BookAgainServices {
  const payStore = payStoreOver(programmeOrders, () => newBookingsOn(settings), quotes);
  // The track's own fee and length (lane r's Q-r2: bound here per track; 006:T034: no switch).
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
      readonly rates: ProgrammeRates;
      readonly terms: Awaited<ReturnType<typeof readHoldTerms>>;
      readonly enrollmentId: string;
    },
  ): Promise<BookAgainOutput> => {
    const quoted = quotedOf(input.quoted);
    const before = await clockTimestamp(tx);
    const target = await payTargetOf(
      tx,
      { studentUserId: student.userId, holdId: input.holdId, at: before },
      quoted,
      payStore,
      countries,
    );
    // 006:T046 (FR-791): both tracks; the hold's own track, compared under the locks by Pay's check.
    const { track } = quoted;
    if (target.kind !== 'assessment') {
      throw refused(student, target.teacherUserId, 'assessment_needed');
    }
    if (payByOf(target.hold.expiresAt, read.terms).getTime() <= before.getTime()) {
      throw new DomainError('HOLD_EXPIRED');
    }
    await lockRows(tx, 'users', [...new Set([student.userId, target.teacherUserId])].sort());
    // 006:T033 (FR-763; kernel.md's `bookAgain` row), 006:T046 (FR-793): the track's own switch, read
    // under the locks at the decision, so a turn-off committed while the booking waited is honoured;
    // nothing written yet.
    if (!(await bookAgainSwitchOn(settings, track))) {
      throw refused(student, target.teacherUserId, 'feature_off');
    }
    const held = await heldAnAssessment(
      tx,
      {
        studentUserId: student.userId,
        teacherUserId: target.teacherUserId,
        track: heldOnTrackOf(track),
      },
      {
        programmesOf: pairProgrammesOf,
        outcome: heldAssessment,
        wishedCloses: wishedClosesAmong,
      },
    );
    if (!held) throw refused(student, target.teacherUserId, 'assessment_needed');
    const at = await clockTimestamp(tx);
    const { enrollmentId } = read;
    await enrollOnHold(
      tx,
      target,
      {
        student,
        enrollmentId,
        at,
        leadHours: read.terms.leadHours,
        quoted,
        programme,
        noAssessment: true,
      },
      payStore,
    );
    if ((await confirmFreeEnrollment(tx, { enrollmentId, at })) !== 'confirmed') {
      throw new DomainError('HOLD_EXPIRED');
    }
    // 006:T080 (SRS DEC-186): an assessment's fee the student paid him and no package took, carried.
    const feeFrom = await carriedFeeOf(
      tx,
      { studentUserId: student.userId, teacherUserId: target.teacherUserId, track },
      feeKept,
    );
    await startProgramme(tx, enrollmentId, read.rates, { kind: 'none', feeFrom });
    log.info(
      {
        studentUserId: student.userId,
        teacherUserId: target.teacherUserId,
        enrollmentId,
        track,
        feeFrom,
        action: 'booked_again',
      },
      'A later package was booked with no assessment',
    );
    return { enrollmentId };
  };

  return {
    bookAgain: async (student, { idempotencyKey, ...input }) => {
      const [rates, terms, enrollmentId] = await Promise.all([
        ratesInForce(settings, input.quoted.track),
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
        (tx) => bookAgainOn(tx, student, input, { rates, terms, enrollmentId }),
      );
    },
  };
}
