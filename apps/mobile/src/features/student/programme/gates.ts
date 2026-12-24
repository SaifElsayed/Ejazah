// 006:T019 (FR-706b, FR-710, FR-713, FR-713a, FR-715, FR-716, FR-726, FR-BOOK-19): what the
// student's programme panel offers, from `programme.get` alone; the server stays the guard of every
// action. On the offer (`offered`): «pay in full» and «pay monthly» unless an administrator is
// deciding (`payBlocked`, FR-706b) or the teacher's payment details are unverified (`payeePending`,
// FR-716), each with its line, the administration's first; the cancellation always (FR-706). On a
// running programme (`active`, `paused`): «renew now» with no card saved, «pay now» and «change
// card» with one («change card» not on the last month, which no later month follows), only while
// `renewOpen` and never while `payeePending` or `chargePending`, each
// with its line; the automatic renewal's off row only while a card is saved (FR-713a). The consent
// (FR-713) saves the card on «monthly» only: in full has no later month to charge; «change card»
// saves the new card with the same consent ticked only (PR #161 r1 Follow-up 1 (a)); since 006:T051
// the consent is two ticks, sent with their texts' versions beside `saveCard`. The reminder
// (FR-708, SRS DEC-114): «pay before» while `offered`, from the server's `payReminderFrom` on.
import { secondsUntil } from '@ijazah/time/calendar';

import {
  type EnrollmentProgramme,
  laterMonthFollows,
  type MoneyAmount,
  type ProgrammeConsents,
  type ProgrammeGetOutput,
  type ProgrammePlan,
  type ProgrammeState,
} from '@ijazah/contracts';

export type RenewalButton = 'renewNow' | 'payNow' | 'changeCard';
export type OfferLine = 'payBlocked' | 'payeePending';

export interface OfferView {
  /** «pay in full» and «pay monthly». */
  readonly pay: boolean;
  readonly line: OfferLine | null;
  readonly cancel: boolean;
}

export interface RenewalView {
  readonly buttons: readonly RenewalButton[];
  /** Payment opens once the teacher's payment details are verified (FR-716). */
  readonly payeeLine: boolean;
  /** This month's charge is already under way (FR-713a). */
  readonly chargeLine: boolean;
}

export interface ProgrammeView {
  readonly offer: OfferView | null;
  readonly renewal: RenewalView | null;
  readonly autoRenewOff: boolean;
  readonly pausedSince: string | null;
  /** 006:T076 (T073): paused because the student's currency cannot be charged now. */
  readonly pausedForCurrency: boolean;
  readonly unavailable: boolean;
}

/** The states a paid programme runs in, renewed month by month. */
const RUNNING: readonly ProgrammeState[] = ['active', 'paused'];

function offerOf(programme: ProgrammeGetOutput): OfferView | null {
  if (programme.state !== 'offered') return null;
  const line: OfferLine | null = programme.payBlocked
    ? 'payBlocked'
    : programme.payeePending
      ? 'payeePending'
      : null;
  return { pay: line === null, line, cancel: true };
}

function renewalOf(programme: ProgrammeGetOutput): RenewalView | null {
  if (!RUNNING.includes(programme.state)) return null;
  const { renewOpen, payeePending, chargePending, card, monthsPaid, monthCount } = programme;
  const open = renewOpen && !payeePending && !chargePending;
  const buttons: readonly RenewalButton[] = !open
    ? []
    : card === null
      ? ['renewNow']
      : // 006:T051 (2026-12-15): a new card serves the later months; the last month has none.
        monthCount !== null && laterMonthFollows(monthsPaid + 1, monthCount)
        ? ['payNow', 'changeCard']
        : ['payNow'];
  return { buttons, payeeLine: payeePending, chargeLine: chargePending };
}

export function programmeViewOf(programme: ProgrammeGetOutput): ProgrammeView {
  return {
    offer: offerOf(programme),
    renewal: renewalOf(programme),
    autoRenewOff: programme.card !== null && RUNNING.includes(programme.state),
    pausedSince: programme.paused?.since ?? null,
    pausedForCurrency: programme.paused?.cause === 'currency_not_chargeable',
    unavailable: programme.teacherUnavailable,
  };
}

/** 006:T051: whether a payment saves its card, and the two ticks it does so with (FR-713). */
export type CardChoice =
  { readonly saveCard: true; readonly consents: ProgrammeConsents } | { readonly saveCard: false };

/** `programme.pay`'s plan and consent: the card saved on «monthly» with both ticks only. */
export function payInputOf(
  plan: ProgrammePlan,
  consents: ProgrammeConsents | null,
  /** 006:T060: the offer's total as shown, which the server compares before it makes an order. */
  quotedTotal?: MoneyAmount,
): CardChoice & { readonly plan: ProgrammePlan; readonly quotedTotal?: MoneyAmount } {
  const seen = quotedTotal === undefined ? {} : { quotedTotal };
  return plan === 'monthly' && consents !== null
    ? { plan, saveCard: true, consents, ...seen }
    : { plan, saveCard: false, ...seen };
}

/**
 * `programme.renew`'s `saveCard`: «change card» pays with a new card that replaces the saved one,
 * saved only with FR-713's two ticks (PR #161 r1 Follow-up 1 (a); 006:T051).
 */
export function renewInputOf(
  button: RenewalButton,
  consents: ProgrammeConsents | null,
): CardChoice {
  return button === 'changeCard' && consents !== null
    ? { saveCard: true, consents }
    : { saveCard: false };
}

/**
 * The reminder's deadline (FR-708, SRS DEC-114): `payBy` while the offer awaits payment and `now` has
 * reached the server's `payReminderFrom` (`payBy` − `programme_pay_reminder_hours`); else null. The
 * instant is read on the phone's clock by `secondsUntil` (R-TIME-1); the phone reads no setting.
 */
export function payReminderOf(
  programme: EnrollmentProgramme | undefined,
  now: Date,
): string | null {
  if (programme?.state !== 'offered') return null;
  const { payBy, payReminderFrom } = programme;
  if (payBy === null || payReminderFrom === null) return null;
  return secondsUntil(payReminderFrom, now) === 0 ? payBy : null;
}

/**
 * 002:T237 (diff B #24–#26, #31): the programme's state that has its own page in place of the
 * details: the offer awaited after the assessment, or after booking again (`enrw`, a due instant
 * served and no refund request open); the offer sent (`soffer`); the offer not paid in time
 * (`soexp`, the result screen). Null otherwise: the details as they are.
 */
export type ProgrammePage = 'awaiting' | 'offer' | 'lapsed';

/** The programme's assessment as the student's sessions tell it: its start, held or missed by the student. */
export interface AssessmentTaken {
  readonly startsAt: string;
  readonly missed: boolean;
}

/**
 * What the page awaiting the offer says (deep review 3, L2-4; 006:T079, SRS DEC-183): `closed` once
 * the limit an administrator set has passed; `reported` once the student reported the late offer;
 * `late` from the server's instant on, when they may; whatever came before. Else booked `again` with no
 * assessment, the assessment `missed` by the student, or `held`; `plain` where no session says how it
 * ended (a dispute, a review).
 */
export type AwaitingLine = 'closed' | 'reported' | 'late' | 'again' | 'missed' | 'held' | 'plain';

export function awaitingLineOf(
  {
    offerDueAt,
    offerClosesAt,
    offerReport,
    assessmentKind,
  }: Pick<ProgrammeGetOutput, 'assessmentKind' | 'offerClosesAt' | 'offerReport'> & {
    readonly offerDueAt: string;
  },
  assessment: AssessmentTaken | null,
  now: Date,
): AwaitingLine {
  const passed = (instant: string) => secondsUntil(instant, now) === 0;
  if (offerClosesAt !== undefined && passed(offerClosesAt)) return 'closed';
  // An assessment that ended with nothing to offer on takes no report: the administration's.
  if (offerReport === undefined && passed(offerDueAt)) return 'closed';
  if (offerReport?.reportedAt != null) return 'reported';
  if (offerReport !== undefined && passed(offerReport.from)) return 'late';
  if (assessmentKind === 'none') return 'again';
  if (assessment === null) return 'plain';
  return assessment.missed ? 'missed' : 'held';
}

/**
 * 006:T083 (SRS DEC-199): whether the student may cancel while awaiting the offer: the assessment is
 * over (the server serves the report's instant) and nothing was paid for this request: it was free, or
 * there was none. One who paid the fee reports the late offer, which gives it back.
 */
export function awaitingCancelOpen({
  state,
  offerReport,
  assessmentKind,
}: Pick<ProgrammeGetOutput, 'state' | 'offerReport' | 'assessmentKind'>): boolean {
  return (
    state === 'awaiting_offer' &&
    offerReport !== undefined &&
    (assessmentKind === 'free' || assessmentKind === 'none')
  );
}

export function programmePageOf(programme: ProgrammeGetOutput): ProgrammePage | null {
  if (programme.offerLapsed !== undefined && programme.payBy !== null) return 'lapsed';
  if (programme.state === 'offered' && programme.offer !== null) return 'offer';
  if (
    programme.state === 'awaiting_offer' &&
    programme.offerDueAt !== null &&
    programme.refundRequestOpen !== true
  ) {
    return 'awaiting';
  }
  return null;
}
