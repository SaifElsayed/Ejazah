// 006:T008 of specs/006-programme (FR-706, FR-706a, FR-706b; R-505, R-508; SRS DEC-101; Q-3 (a)
// amended) — the windows as pure functions, for T015's sweep and T008's own steps: the offer's
// deadline derived from session 1's outcome chain and an administrator's extension; the `no_offer`
// item once per deadline (006:T079: the offer's time open, the teacher's two pushes); and past `pay_by_at`, the lapse, or in live mode with the payout account
// unverified the `pay_blocked` item once per deadline, never a lapse while one is open.
import { addSeconds } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { AssessmentOutcome } from '../sessions/index.js';
import {
  nextDueOf,
  type NoOfferFacts,
  noOfferStep,
  offerClosesOf,
  offerDueOf,
  type OfferPushFacts,
  offerPushOf,
  type PayWindowFacts,
  payByAfterSuspension,
  payWindowStep,
} from './programmes.rules.js';

/** Cairo is UTC+2 in November: 18:00 local is 16:00Z. */
const MONDAY_1800 = new Date('2026-11-23T16:00:00Z');
const TUESDAY_1800 = new Date('2026-11-24T16:00:00Z');
const TUESDAY_1900 = new Date('2026-11-24T17:00:00Z');
const WEDNESDAY_1000 = new Date('2026-11-25T08:00:00Z');
const THURSDAY_1000 = new Date('2026-11-26T08:00:00Z');
const THURSDAY_1800 = new Date('2026-11-26T16:00:00Z');
const FRIDAY_1800 = new Date('2026-11-27T16:00:00Z');
const after = (instant: Date) => new Date(addSeconds(instant, 1));

const delivered = (endsAt: Date): AssessmentOutcome => ({ kind: 'delivered', endsAt });
const WAITING: AssessmentOutcome = { kind: 'waiting' };

function offerFacts(change: Partial<NoOfferFacts> = {}): NoOfferFacts {
  return {
    outcome: delivered(MONDAY_1800),
    extendedAt: null,
    offerHours: 24,
    // 006:T079 (SRS DEC-183): a limit of 24 hours, the old rule; a case below opens it.
    limitHours: 24,
    quietDays: 7,
    now: after(TUESDAY_1800),
    openItem: false,
    lastItemAt: null,
    ...change,
  };
}

describe('the offer’s deadline (FR-706a, R-505, Q-3 (a) amended)', () => {
  it('is the delivered assessment’s scheduled end + programme_offer_hours', () => {
    expect(offerDueOf(offerFacts())).toStrictEqual(TUESDAY_1800);
  });

  it('has none while session 1 waits for its make-up', () => {
    expect(offerDueOf(offerFacts({ outcome: WAITING }))).toBeNull();
  });

  it('is the end + programme_offer_hours when session 1 ended with no make-up pending (N-2)', () => {
    expect(
      offerDueOf(offerFacts({ outcome: { kind: 'ended', endsAt: MONDAY_1800 } })),
    ).toStrictEqual(TUESDAY_1800);
  });

  it('is the administrator’s extension + programme_offer_hours, counted from the decision', () => {
    expect(offerDueOf(offerFacts({ extendedAt: WEDNESDAY_1000 }))).toStrictEqual(THURSDAY_1000);
  });

  it('follows a later delivery past an earlier extension', () => {
    expect(
      offerDueOf(offerFacts({ outcome: delivered(THURSDAY_1800), extendedAt: WEDNESDAY_1000 })),
    ).toStrictEqual(FRIDAY_1800);
  });
});

describe('the owner’s example: a re-resolution moves the deadline (Q-3 (a) amended)', () => {
  it('done Monday 18:00 → due Tuesday 18:00', () => {
    expect(noOfferStep(offerFacts({ now: MONDAY_1800 }))).toStrictEqual({
      offerDueAt: TUESDAY_1800,
      offerClosesAt: TUESDAY_1800,
      raise: false,
    });
  });

  it('re-resolved Tuesday as the teacher’s no-show, the make-up pending: no deadline and no item at the old one', () => {
    expect(noOfferStep(offerFacts({ outcome: WAITING, now: TUESDAY_1900 }))).toStrictEqual({
      offerDueAt: null,
      offerClosesAt: null,
      raise: false,
    });
  });

  it('the make-up delivered Thursday 18:00 → due Friday 18:00, the item only after it', () => {
    const facts = offerFacts({ outcome: delivered(THURSDAY_1800) });
    expect(noOfferStep({ ...facts, now: FRIDAY_1800 })).toStrictEqual({
      offerDueAt: FRIDAY_1800,
      offerClosesAt: FRIDAY_1800,
      raise: false,
    });
    expect(noOfferStep({ ...facts, now: after(FRIDAY_1800) })).toStrictEqual({
      offerDueAt: FRIDAY_1800,
      offerClosesAt: FRIDAY_1800,
      raise: true,
    });
  });
});

describe('the no_offer item (FR-706a; I-2 (a); N-2, N-10)', () => {
  it('opens once the deadline has passed with no offer, never at the deadline itself', () => {
    expect(noOfferStep(offerFacts()).raise).toBe(true);
    expect(noOfferStep(offerFacts({ now: TUESDAY_1800 })).raise).toBe(false);
  });

  it('opens 24 h after the scheduled end when session 1 ended with no make-up pending (N-2)', () => {
    expect(
      noOfferStep(offerFacts({ outcome: { kind: 'ended', endsAt: MONDAY_1800 } })),
    ).toStrictEqual({
      offerDueAt: TUESDAY_1800,
      offerClosesAt: TUESDAY_1800,
      raise: true,
    });
  });

  it('opens no second item while one is open', () => {
    expect(noOfferStep(offerFacts({ openItem: true })).raise).toBe(false);
  });

  it('opens once per deadline: none when an item was created at or after it', () => {
    expect(noOfferStep(offerFacts({ lastItemAt: TUESDAY_1800 })).raise).toBe(false);
    expect(noOfferStep(offerFacts({ lastItemAt: after(TUESDAY_1800) })).raise).toBe(false);
  });

  it('opens a new item at the extension’s new deadline (closed `extended`)', () => {
    const extended = offerFacts({ extendedAt: WEDNESDAY_1000, lastItemAt: after(TUESDAY_1800) });
    expect(noOfferStep({ ...extended, now: THURSDAY_1000 }).raise).toBe(false);
    expect(noOfferStep({ ...extended, now: after(THURSDAY_1000) })).toStrictEqual({
      offerDueAt: THURSDAY_1000,
      offerClosesAt: THURSDAY_1000,
      raise: true,
    });
  });
});

// 006:T079 (the owner, 2026-12-23, «موافق على الكل»; SRS DEC-183). His example: the assessment ended Monday
// 18:00 Cairo. The teacher is asked then, reminded after Tuesday 18:00; the offer is taken at any time;
// with neither offer nor report the administration's item comes on Monday 18:00, 7 days on.
describe('the offer’s time open (006:T079)', () => {
  const MONDAY_AFTER_1800 = new Date('2026-11-30T16:00:00Z');
  const WEDNESDAY_AFTER_1000 = new Date('2026-12-02T08:00:00Z');
  const open = (change: Partial<NoOfferFacts> = {}) => offerFacts({ limitHours: 0, ...change });

  it('is late 24 hours after the end and closes never', () => {
    expect(offerDueOf(open())).toStrictEqual(TUESDAY_1800);
    expect(offerClosesOf(open())).toBeNull();
    expect(offerClosesOf(open({ limitHours: 48 }))).toStrictEqual(new Date('2026-11-25T16:00:00Z'));
  });

  it('raises the item 7 days after the end, not at the due instant', () => {
    expect(noOfferStep(open()).raise).toBe(false);
    expect(noOfferStep(open({ now: MONDAY_AFTER_1800 })).raise).toBe(false);
    expect(noOfferStep(open({ now: after(MONDAY_AFTER_1800) }))).toStrictEqual({
      offerDueAt: TUESDAY_1800,
      offerClosesAt: null,
      raise: true,
    });
  });

  it('counts the 7 days from an extension’s decision', () => {
    const extended = open({ extendedAt: WEDNESDAY_1000, lastItemAt: after(TUESDAY_1800) });
    expect(noOfferStep({ ...extended, now: after(MONDAY_AFTER_1800) }).raise).toBe(false);
    expect(noOfferStep({ ...extended, now: after(WEDNESDAY_AFTER_1000) }).raise).toBe(true);
  });

  it('raises none over an open item, the student’s report among them', () => {
    expect(noOfferStep(open({ now: after(MONDAY_AFTER_1800), openItem: true })).raise).toBe(false);
  });

  it('raises the item of an assessment nobody held at its 24 hours still (N-2)', () => {
    const ended = open({ outcome: { kind: 'ended', endsAt: MONDAY_1800 } });
    expect(noOfferStep({ ...ended, now: TUESDAY_1800 }).raise).toBe(false);
    expect(noOfferStep({ ...ended, now: after(TUESDAY_1800) }).raise).toBe(true);
  });

  const push = (change: Partial<OfferPushFacts> = {}) =>
    offerPushOf({
      outcome: delivered(MONDAY_1800),
      extendedAt: null,
      offerHours: 24,
      limitHours: 0,
      now: after(MONDAY_1800),
      askedAt: null,
      remindedAt: null,
      ...change,
    });

  it('asks once from the assessment’s end, and reminds once past the due instant', () => {
    const asked = after(MONDAY_1800);
    expect(push()).toBe('ask');
    expect(push({ askedAt: asked })).toBeNull();
    expect(push({ askedAt: asked, now: TUESDAY_1800 })).toBeNull();
    expect(push({ askedAt: asked, now: after(TUESDAY_1800) })).toBe('remind');
    expect(push({ askedAt: asked, remindedAt: after(TUESDAY_1800), now: FRIDAY_1800 })).toBeNull();
  });

  it('sends the reminder alone where both are owed', () => {
    expect(push({ now: TUESDAY_1900 })).toBe('remind');
  });

  it('tells nobody of an assessment that waits, or ended with nothing to offer on', () => {
    expect(push({ outcome: WAITING, now: TUESDAY_1900 })).toBeNull();
    expect(push({ outcome: { kind: 'ended', endsAt: MONDAY_1800 }, now: TUESDAY_1900 })).toBeNull();
  });

  it('tells nobody once the offer’s limit has passed', () => {
    expect(push({ limitHours: 24, now: after(TUESDAY_1800) })).toBeNull();
    expect(push({ limitHours: 48, now: after(TUESDAY_1800) })).toBe('remind');
  });
});

/** Offered Monday 16:00Z: `pay_by_at` 48 hours later, Wednesday 16:00Z. */
const PAY_BY = new Date('2026-11-25T16:00:00Z');

function payFacts(change: Partial<PayWindowFacts> = {}): PayWindowFacts {
  return {
    now: after(PAY_BY),
    payByAt: PAY_BY,
    openItem: false,
    lastItemAt: null,
    unverifiedInLiveMode: false,
    ...change,
  };
}

describe('the time to pay after a suspension (006:T081, SRS DEC-198)', () => {
  /** Sent Monday 18:00, to be paid by Thursday 10:00. */
  const window = { offeredAt: MONDAY_1800, payByAt: THURSDAY_1000, extendedAt: null };
  const span = (openedAt: Date, closedAt: Date | null) => ({ openedAt, closedAt });
  const FRIDAY_1000 = new Date('2026-11-27T08:00:00Z');

  it('moves the deadline by as long as the last suspension stood', () => {
    expect(
      payByAfterSuspension(window, [span(TUESDAY_1800, FRIDAY_1800)], FRIDAY_1800),
    ).toStrictEqual(new Date('2026-11-29T08:00:00Z'));
  });

  it('counts two that overlap once, from the first’s beginning, and only once both are closed', () => {
    const student = span(TUESDAY_1800, THURSDAY_1800);
    expect(
      payByAfterSuspension(window, [span(WEDNESDAY_1000, null), student], THURSDAY_1800),
    ).toBeNull();
    expect(
      payByAfterSuspension(window, [span(WEDNESDAY_1000, FRIDAY_1800), student], FRIDAY_1800),
    ).toStrictEqual(new Date('2026-11-29T08:00:00Z'));
  });

  it('leaves out an earlier one, whose time was given already', () => {
    expect(
      payByAfterSuspension(
        window,
        [span(TUESDAY_1800, WEDNESDAY_1000), span(THURSDAY_1000, FRIDAY_1000)],
        FRIDAY_1000,
      ),
    ).toStrictEqual(FRIDAY_1000);
  });

  it('counts nothing before the offer, nor before an extension given during it', () => {
    const since = new Date('2026-11-20T08:00:00Z');
    expect(payByAfterSuspension(window, [span(since, TUESDAY_1800)], TUESDAY_1800)).toStrictEqual(
      new Date('2026-11-27T08:00:00Z'),
    );
    expect(
      payByAfterSuspension(
        { ...window, extendedAt: THURSDAY_1000 },
        [span(TUESDAY_1800, FRIDAY_1000)],
        FRIDAY_1000,
      ),
    ).toStrictEqual(FRIDAY_1000);
  });

  it('moves nothing with no suspension, or one closed before the offer', () => {
    expect(payByAfterSuspension(window, [], FRIDAY_1000)).toBeNull();
    const before = new Date('2026-11-20T08:00:00Z');
    expect(payByAfterSuspension(window, [span(before, before)], before)).toBeNull();
  });
});

describe('past pay_by_at unpaid: the lapse or the pay_blocked item (FR-706, FR-706b, DEC-101)', () => {
  it('does nothing until pay_by_at has passed, at pay_by_at itself included', () => {
    expect(payWindowStep(payFacts({ now: PAY_BY }))).toBe('none');
    expect(payWindowStep(payFacts({ now: PAY_BY, unverifiedInLiveMode: true }))).toBe('none');
  });

  it('the same in test mode lapses: offer_lapsed', () => {
    expect(payWindowStep(payFacts())).toBe('lapse');
  });

  it('unverified in live mode: no lapse, one item', () => {
    const first = payFacts({ unverifiedInLiveMode: true });
    expect(payWindowStep(first)).toBe('raise_pay_blocked');
    expect(payWindowStep({ ...first, openItem: true, lastItemAt: after(PAY_BY) })).toBe('none');
  });

  it('verified while the item is open: no lapse', () => {
    expect(payWindowStep(payFacts({ openItem: true, lastItemAt: after(PAY_BY) }))).toBe('none');
  });

  it('raises once per deadline: no second item for an item created at or after pay_by_at', () => {
    expect(payWindowStep(payFacts({ unverifiedInLiveMode: true, lastItemAt: PAY_BY }))).toBe(
      'none',
    );
  });

  it('raises a new item at an extension’s new pay_by_at', () => {
    const extendedPayBy = new Date('2026-11-28T10:00:00Z');
    expect(
      payWindowStep(
        payFacts({
          now: after(extendedPayBy),
          payByAt: extendedPayBy,
          unverifiedInLiveMode: true,
          lastItemAt: after(PAY_BY),
        }),
      ),
    ).toBe('raise_pay_blocked');
  });
});

// PR #164 r1 Minor 1 (003:T131, Q-12 (a): a make-up copies its original's `programme_month`, a
// withdrawn one too): a `makeup_withdrawn` make-up holds no time (ERD §15 rule 19), so its end is no
// end of the month. Saif's example, Cairo UTC+2 in December: month 2's last session Thu 12/10
// 18:00–18:45 a Teacher-No-Show, its make-up booked Sat 12/19 16:00 then withdrawn on the teacher's
// dispute, the re-booked one Mon 12/14 20:00–20:45: the due point is 12/14 20:45, never 12/19 16:45.
describe('the due point leaves out a withdrawn make-up (PR #164 r1 Minor 1)', () => {
  const MONDAY_1214_2045 = new Date('2026-12-14T18:45:00Z');
  const sessions = [
    { programmeMonth: 1, endsAt: new Date('2026-12-03T16:45:00Z'), status: 'done' },
    { programmeMonth: 2, endsAt: new Date('2026-12-10T16:45:00Z'), status: 'teacher_no_show' },
    { programmeMonth: 2, endsAt: new Date('2026-12-19T14:45:00Z'), status: 'makeup_withdrawn' },
    { programmeMonth: 2, endsAt: MONDAY_1214_2045, status: 'scheduled' },
  ];

  it('is Mon 12/14 20:45, the re-booked make-up’s end, not the withdrawn one’s Sat 12/19 16:45', () => {
    expect(nextDueOf({ plan: 'monthly', monthsPaid: 2, monthCount: 3, sessions })).toEqual(
      MONDAY_1214_2045,
    );
  });
});
