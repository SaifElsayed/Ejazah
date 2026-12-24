// 003:T110 (ADR 0025 D4, SRS DEC-85, DEC-86, FR-DISPUTE-6; the note under T110, Q-5 (a)): what a
// compensation case that closes an enrollment shows. Pure: the caller hands in the facts; the
// amounts are `packages/money`'s (R-MONEY-5). An administrator decides the case and executes the
// amount by hand in the gateway's dashboard (DEC-82); nothing here moves money.
//
// THE CAUSES are the releases' own closed set (`closingCauseOf`, Q-5 (a)), so a reason outside it, any
// reason added later included, shows no amount. A complaint or a
// session dispute shows none whatever its text.
// - A teacher's dropout on the ijazah track: the whole of every order, in three parts (`dropoutParts`):
//   the share the gateway still holds, the platform's own part, and the share already released, the
//   releases marked done.
// - A teacher's dropout on recitation: the refund of the sessions not taken (a session the student
//   missed is consumed, not refunded: Q-C3 (b)), and no release to the teacher (006:T027, SRS DEC-119,
//   the owner's Q-m2 re-asked, 2026-12-01: 0, replacing the share of the sessions taken).
//   006:T082 (SRS DEC-199): with nothing paid but the assessment, its fee is the refund, whole, taken
//   or not, unless the student missed it (`assessmentGoesBack`); an administrator's end that covered
//   the teacher's suspension is the same dropout.
// - A close on a complaint against the student: the refund of the sessions not consumed, and the
//   teacher's release of the share of those delivered and of those the student missed, less what an
//   earlier release gave (T105's `student_complaint_close`, Q-B1-5 (a)). Since 003:T112 (Q-4 (a)) that
//   is the administrator's end on a teacher's complaint against the student, `student_complaint_ended`.
// - 003:T124 (SRS DEC-91, FR-ADMIN-5, FR-AUTH-11; ADR 0018 D5; Q-7 (a), Q-7a (a), Q-7b (a)): a close on
//   the student's ban or confirmed fault (`student_banned`, `student_fault_confirmed`), its own cause
//   `student_fault_close`. No refund is shown for the sessions the close took: the sessions owed before
//   it (an original `teacher_no_show`, `both_no_show`, `cancelled_by_agreement` or `postponed`, not
//   taken through a make-up) are a refund due, on both closes; the rest not taken is the
//   administrator's decision in the case; the teacher's release is the complaint close's, unchanged
//   (T105's map). What is not refunded stays where the gateway holds it (Q-7a (a)).
// - 003:T125 (SRS DEC-104, DEC-96; Q-1 (a) to Q-3 (a)): an end by the administration (`admin_ended`, the
//   student's stop; `account_deleted`, a student's deletion by an administrator; `gender_correction`),
//   its own cause `direct_end`: the complaint close's figures, on both tracks. A programme's
//   `admin_ended` that covered its suspension stays a dropout (below); `teacher_ended` from the end
//   is a teacher's dropout.
// A delivered make-up takes the value of the session it makes up (Q-B1-4 (a)). Beside each amount,
// the refunds already recorded on its orders (Q-C1 (a)), nothing taken off it.
//
// 006:T012 (FR-729, FR-730; R-512; analyze G-3, G-4; DEC-85, DEC-94). A PROGRAMME (006:T027, FR-747:
// told by its row, `facts.programme`; a free session 1 is valued by no order) values each session
// by its own order (`programmePlaces`): the assessment the fee, in full (total − fee) ÷ N, by months the month ÷ its sessions; an offer of 10,000 EGP with a 500 fee
// gives 500, 237.50 and 250 EGP. Its refunds and releases sum the orders' own; the refunds already
// recorded are every order's. Its dropout set is `teacher_ended`, `absence_termination` and an
// `admin_ended` that covered its open `teacher_suspended` case (`coversSuspension`), each the whole of
// every order (DEC-85); a direct end of an unsuspended programme is the student's stop (T125), and
// an open suspension case is a pause and shows none. A package keeps the rules above on its first order.
//
// 006:T063 (SRS DEC-151; FR-816; ADR 0031 D6). TWO CURRENCIES. What a student is owed is computed in the
// orders' own currency (an enrollment's orders are all of one), and beside it in pounds as the same part
// of what each order brought; on an order in pounds the two are one figure. The instalment fee is given
// back only where the ijazah-track teacher withdraws (the whole of every order); anywhere else the
// sessions are valued at the price without it. What a release gives the teacher is in pounds, the
// platform's addition in it named apart; a part not released stops with its release. An amount in
// pounds that rests on an order whose pounds are not known is null, never 0.
import {
  type Currency,
  dropoutParts,
  type Money,
  money,
  type Piasters,
  piasters,
  shareLeft,
  shareOfSessions,
  subtractMoney,
  sumOf,
  toPlainNumber,
  untakenValue,
} from '@ijazah/money';

import { type OrderMoney, poundsOf, sumOfMoney } from './order-refund.js';
import {
  assessmentGoesBack,
  closingCauseOf,
  complaintCloseAmount,
  CONSUMED,
  eachByOrder,
  programmePlaces,
  SUSPENSION_COVERING_END,
  type ReleaseSession,
  type SessionPlace,
  valuedSequence,
} from './share-release.rules.js';

/** One paid order of the enrollment with a teacher's share, in id order (ERD §7). */
export interface CaseOrder extends OrderMoney {
  readonly paymentId: string;
  /** 006:T012 (R-502): what the order pays for; `package` on every order before the programme. */
  readonly kind: 'package' | 'assessment' | 'rest_in_full' | 'instalment';
  /** 006:T012: an `instalment` order's month; null on any other. */
  readonly instalmentMonth: number | null;
  /** The pounds it brought and the teacher's share of them; 006:T063: null while they are not known. */
  readonly paid_piasters: Piasters | null;
  readonly share_piasters: Piasters | null;
  /** The platform's addition on it (FR-814). */
  readonly topup_piasters: Piasters;
}

/** A release of the enrollment's teacher's share as written, and whether it was marked done. */
export interface CaseRelease {
  readonly milestone: string;
  readonly amount_piasters: Piasters;
  /** 006:T063: the platform's addition in the amount. */
  readonly topup_piasters: Piasters;
  readonly marked: boolean;
}

export interface CaseAmountFacts {
  readonly kind: 'session_dispute' | 'compensation_case' | 'absence_complaint';
  /** A compensation case's code (`COMPENSATION_REASONS`); a complaint's text. */
  readonly reason: string;
  readonly track: 'recitation' | 'ijazah_track';
  readonly sessionCount: number;
  /** The enrollment's paid orders with a share, oldest first; the first carries the share. */
  readonly orders: readonly CaseOrder[];
  readonly sessions: readonly ReleaseSession[];
  readonly releases: readonly CaseRelease[];
  /**
   * 006:T012: an `admin_ended` case covered the enrollment's open `teacher_suspended` case (an
   * administrator's end of a suspended programme, `closePausedCaseOnEnd`).
   */
  readonly coversSuspension: boolean;
  /**
   * 006:T027 (FR-747; the owner's W-1 (b)): the enrollment carries a programme row. A programme is
   * told by it, never by an `assessment` order: a free assessment, or a programme with none, has no
   * such order.
   */
  readonly programme: boolean;
  /**
   * 006:T080 (SRS DEC-186): the paid assessment of the earlier enrollment whose fee was taken off this
   * one's offer, its own order there; none on any other.
   */
  readonly carriedFee?: CaseOrder | undefined;
}

export type CaseAmount =
  | (Refunds & {
      readonly cause: 'ijazah_dropout';
      readonly total_piasters: Piasters | null;
      readonly held_piasters: Piasters | null;
      readonly platformPart_piasters: Piasters | null;
      readonly released_piasters: Piasters;
      /** 006:T063: the whole in the orders' currency, and the instalment fee in it. */
      readonly total: Money;
      readonly instalmentFee: Money;
      /** 006:T063 (FR-814): the platform's addition, in none of the parts above. */
      readonly additionReleased_piasters?: Piasters;
      readonly additionStopped_piasters?: Piasters;
      /** 006:T080: an earlier assessment's fee this package carries, in none of the parts above. */
      readonly earlierAssessment?: Money;
      readonly earlierAssessment_piasters?: Piasters | null;
    })
  | (Refunds &
      TeacherRelease & {
        // 003:T125: `direct_end`, an end by the administration.
        readonly cause: 'recitation_dropout' | 'student_complaint_close' | 'direct_end';
        readonly refund_piasters: Piasters | null;
        readonly refund: Money;
        /** 006:T082 (SRS DEC-199): a recitation dropout before the rest was paid: the fee, whole. */
        readonly assessmentOnly?: true;
      })
  | (Refunds &
      TeacherRelease & {
        // 003:T124: a close on the student's ban or confirmed fault.
        readonly cause: 'student_fault_close';
        /** A refund due: the sessions owed before the close, not taken through a make-up. */
        readonly owed_piasters: Piasters | null;
        readonly owed: Money;
        /** The rest not taken: the administrator's decision, no refund shown for it. */
        readonly decision_piasters: Piasters | null;
        readonly decision: Money;
      });

/** The refunds already recorded on the orders valued (Q-C1 (a)), in their currency and in pounds. */
interface Refunds {
  readonly refunded: Money;
  readonly refunded_piasters: Piasters | null;
}

/** What the close releases to the teacher, the platform's addition in it named where there is one. */
interface TeacherRelease {
  readonly release_piasters: Piasters | null;
  readonly releaseAddition_piasters?: Piasters;
}

/** 003:T124: the closes on the student's ban or confirmed fault (DEC-91). */
const FAULT_CLOSES: ReadonlySet<string> = new Set(['student_banned', 'student_fault_confirmed']);

/** 003:T124 (Q-7b (a)): the outcomes owed a remedy before a close, a postponement among them. */
const OWED_BEFORE_CLOSE: ReadonlySet<string> = new Set([
  'teacher_no_show',
  'both_no_show',
  'cancelled_by_agreement',
  'postponed',
]);

/** The sequence numbers, each a make-up's original's, of the sessions whose outcome is in `kept`. */
function sequencesIn(
  sessions: readonly ReleaseSession[],
  kept: ReadonlySet<string>,
): readonly number[] {
  return sessions
    .filter(({ outcome }) => outcome !== undefined && kept.has(outcome))
    .map(valuedSequence);
}

/** An amount of the student's: in the orders' currency, and in pounds where every order's are known. */
interface Owed {
  readonly amount: Money;
  readonly amount_piasters: Piasters | null;
}

/** A sum of pounds, null where one of them is not known. */
function knownSum(amounts: readonly (Piasters | null)[]): Piasters | null {
  const known = amounts.filter((one_piasters) => one_piasters !== null);
  return known.length === amounts.length ? sumOf(known) : null;
}

/** `part` of what `order` charged, in both. */
const owedOn = ({ charged, paid_piasters }: CaseOrder, part: Money): Owed => ({
  amount: part,
  amount_piasters: poundsOf(part, charged, paid_piasters),
});

const sumOfOwed = (parts: readonly Owed[], currency: Currency): Owed => ({
  amount: sumOfMoney(
    parts.map(({ amount }) => amount),
    currency,
  ),
  amount_piasters: knownSum(parts.map(({ amount_piasters }) => amount_piasters)),
});

function refundsOf(orders: readonly CaseOrder[], currency: Currency): Refunds {
  const { amount, amount_piasters } = sumOfOwed(
    orders.map((order) => owedOn(order, order.refunded)),
    currency,
  );
  return { refunded: amount, refunded_piasters: amount_piasters };
}

/**
 * A value `packages/money` computes on whole piasters, over the order's price without the instalment
 * fee in its own smallest units: the sessions' split is the same on either.
 */
function ofPrice(
  { charged, instalmentFee }: CaseOrder,
  value: (price_piasters: Piasters) => Piasters,
): Money {
  const { currency, amount_minor } = subtractMoney(charged, instalmentFee);
  return money(currency, toPlainNumber(value(piasters(amount_minor))));
}

/** How a case values sessions named by their valued sequence numbers. */
interface SessionValues {
  /** What was paid for the sessions not named: the refund of what was not taken. */
  untaken(named: readonly number[]): Owed;
  /** What was paid for the named sessions (FR-337's split). */
  paid(named: readonly number[]): Owed;
  /** The teacher's share of the named sessions; null where one of their orders' is not known. */
  share(named: readonly number[]): Piasters | null;
  /** 006:T063 (FR-814): the platform's addition for the named sessions. */
  addition(named: readonly number[]): Piasters;
  /** The refunds already recorded on the orders valued (Q-C1 (a)). */
  readonly refunds: Refunds;
}

/** The share of the sessions at `positions`: nothing where none is there, whatever the order brought. */
function shareAt(
  { share_piasters }: CaseOrder,
  count: number,
  positions: readonly number[],
): Piasters | null {
  if (positions.length === 0) return piasters(0);
  return share_piasters === null ? null : shareOfSessions(share_piasters, count, positions);
}

/** A package: every session valued by its first order ÷ the count (T110). */
function packageValues(order: CaseOrder, sessionCount: number): SessionValues {
  return {
    untaken: (named) =>
      owedOn(
        order,
        ofPrice(order, (price_piasters) => untakenValue(price_piasters, sessionCount, named)),
      ),
    paid: (named) =>
      owedOn(
        order,
        ofPrice(order, (price_piasters) => shareOfSessions(price_piasters, sessionCount, named)),
      ),
    share: (named) => shareAt(order, sessionCount, named),
    addition: (named) => shareOfSessions(order.topup_piasters, sessionCount, named),
    refunds: refundsOf([order], order.charged.currency),
  };
}

/** 006:T012 (R-512, G-3): a programme: each session valued by its own order (`programmePlaces`). */
function programmeValues(
  orders: readonly CaseOrder[],
  currency: Currency,
  places: ReadonlyMap<number, SessionPlace<CaseOrder>>,
): SessionValues {
  const owed =
    (value: typeof untakenValue) =>
    (named: readonly number[]): Owed =>
      sumOfOwed(
        eachByOrder(places, named, (order, count, positions) =>
          owedOn(
            order,
            ofPrice(order, (price_piasters) => value(price_piasters, count, positions)),
          ),
        ),
        currency,
      );
  return {
    untaken: owed(untakenValue),
    paid: owed(shareOfSessions),
    share: (named) => knownSum(eachByOrder(places, named, shareAt)),
    addition: (named) =>
      sumOf(
        eachByOrder(places, named, ({ topup_piasters }, count, positions) =>
          shareOfSessions(topup_piasters, count, positions),
        ),
      ),
    refunds: refundsOf(orders, currency),
  };
}

/** The share in a release's amount, the platform's addition aside. */
const shareIn = ({ amount_piasters, topup_piasters }: CaseRelease): Piasters =>
  shareLeft(amount_piasters, [topup_piasters], piasters(0));

/** An ijazah dropout (DEC-85): the whole of every order, the instalment fee in it. */
function ijazahDropout(
  orders: readonly CaseOrder[],
  currency: Currency,
  marked: readonly CaseRelease[],
  carried: CaseOrder | undefined,
): CaseAmount {
  const released = marked.map(shareIn);
  const known = orders.flatMap(({ paid_piasters, share_piasters }) =>
    paid_piasters === null || share_piasters === null ? [] : [{ paid_piasters, share_piasters }],
  );
  const parts =
    known.length === orders.length
      ? dropoutParts(known, released)
      : {
          total_piasters: null,
          held_piasters: null,
          platformPart_piasters: null,
          released_piasters: sumOf(released),
        };
  const addition_piasters = sumOf(orders.map(({ topup_piasters }) => topup_piasters));
  const additions = marked.map(({ topup_piasters }) => topup_piasters);
  return {
    cause: 'ijazah_dropout',
    ...parts,
    total: sumOfMoney(
      orders.map(({ charged }) => charged),
      currency,
    ),
    instalmentFee: sumOfMoney(
      orders.map(({ instalmentFee }) => instalmentFee),
      currency,
    ),
    ...(addition_piasters === 0
      ? {}
      : {
          additionReleased_piasters: sumOf(additions),
          additionStopped_piasters: shareLeft(addition_piasters, additions, piasters(0)),
        }),
    // 006:T080 (SRS DEC-186): it was a part of this package's price, paid on another order.
    ...(carried === undefined
      ? {}
      : { earlierAssessment: carried.charged, earlierAssessment_piasters: carried.paid_piasters }),
    ...refundsOf(orders, currency),
  };
}

/** The amount the case's cause gives, or none. */
export function caseAmountOf(facts: CaseAmountFacts): CaseAmount | undefined {
  if (facts.kind !== 'compensation_case') return undefined;
  const cause = closingCauseOf(facts.reason);
  const [order] = facts.orders;
  if (order === undefined) return undefined;
  const { sessionCount, sessions, releases } = facts;
  const { programme } = facts;
  const { currency } = order.charged;
  // 006:T012 (FR-729): an administrator's end of a suspended programme is a dropout (DEC-85).
  const coveredSuspension =
    programme && facts.reason === SUSPENSION_COVERING_END && facts.coversSuspension;

  if ((cause === 'teacher_dropout' || coveredSuspension) && facts.track === 'ijazah_track') {
    return ijazahDropout(
      facts.orders,
      currency,
      releases.filter(({ marked }) => marked),
      facts.carriedFee,
    );
  }
  if (cause === undefined) return undefined;

  const values = programme
    ? programmeValues(facts.orders, currency, programmePlaces(facts.orders, sessions))
    : packageValues(order, sessionCount);
  if (
    (cause === 'teacher_dropout' || coveredSuspension) &&
    assessmentGoesBack(facts.orders, sessions)
  ) {
    const fee = values.untaken([]);
    return {
      cause: 'recitation_dropout',
      assessmentOnly: true,
      refund: fee.amount,
      refund_piasters: fee.amount_piasters,
      release_piasters: piasters(0),
      ...values.refunds,
    };
  }
  const consumed = sequencesIn(sessions, CONSUMED);
  const untaken = values.untaken(consumed);
  // 003:T125 (SRS DEC-85, DEC-119): the suspension covered by the administration's end is a dropout here
  // too, as the release reads it (`closingCauseIn`).
  if (cause === 'teacher_dropout' || coveredSuspension) {
    return {
      cause: 'recitation_dropout',
      refund: untaken.amount,
      refund_piasters: untaken.amount_piasters,
      // 006:T027 (SRS DEC-119): nothing is released to a teacher who drops out on recitation.
      release_piasters: piasters(0),
      ...values.refunds,
    };
  }

  // 003:T125: a close takes off every release but its own (`student_complaint_close` or `direct_end`).
  const own = cause === 'direct_end' ? 'direct_end' : 'student_complaint_close';
  const others = releases.filter(({ milestone }) => milestone !== own);
  const share_piasters = values.share(consumed);
  // 006:T063 (FR-814): the addition of the sessions taken goes with their share, each less its own.
  const releaseAddition_piasters = complaintCloseAmount(
    values.addition(consumed),
    others.map(({ topup_piasters }) => topup_piasters),
  );
  const release: TeacherRelease = {
    release_piasters:
      share_piasters === null
        ? null
        : sumOf([
            complaintCloseAmount(share_piasters, others.map(shareIn)),
            releaseAddition_piasters,
          ]),
    ...(releaseAddition_piasters === 0 ? {} : { releaseAddition_piasters }),
  };

  if (FAULT_CLOSES.has(facts.reason)) {
    // 003:T124: a session is owed once by its valued sequence, unless that sequence was taken.
    const taken = new Set(consumed);
    const owed = sequencesIn(sessions, OWED_BEFORE_CLOSE).filter((one) => !taken.has(one));
    // The value of the named sessions, as a share of sessions is valued (FR-337's split).
    const due = values.paid(owed);
    const decided = values.untaken([...consumed, ...owed]);
    return {
      cause: 'student_fault_close',
      owed: due.amount,
      owed_piasters: due.amount_piasters,
      decision: decided.amount,
      decision_piasters: decided.amount_piasters,
      ...release,
      ...values.refunds,
    };
  }

  return {
    // 003:T125 (DEC-104): an end by the administration shows the complaint close's figures under
    // its own name.
    cause: own,
    refund: untaken.amount,
    refund_piasters: untaken.amount_piasters,
    ...release,
    ...values.refunds,
  };
}
