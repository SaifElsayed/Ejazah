// 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-123, DEC-125; FR-774 to FR-777, FR-782 to
// FR-786, FR-790; ADR 0028 D3, D4, D6; owner-decisions §C1, §C3, §E): the `programme.timeRequests`
// namespace of the user surface, the mid-subscription swap of a weekly time and the rules of every
// time request.
//
// Either party of a subscription (a confirmed enrollment whose programme is `active` or `paused`)
// proposes one of the teacher's free regular times in place of one of the enrollment's own; the
// other accepts or refuses within `time_request_answer_hours`, paused while a party is suspended.
// One open request per enrollment; the sender edits or withdraws it uncounted within
// `time_request_grace_minutes`; each party has its own count (`time_request_count`, then a wait of
// `time_request_wait_days` from the last counted one). Every mutation takes the kernel's idempotency
// key and is counted under `rate_limit_time_request` per caller; every refusal answers `CONFLICT`
// with one of the causes below as `details.cause` (or `SLOT_TAKEN` naming the slot), writes nothing
// and logs one line of ids and a reason. Inputs name the enrollment or the request and never who
// asks (R-GENDER-4): anyone but its two parties is answered NOT_FOUND. No money crosses: a swap
// changes no count, price or length (DEC-123). Additive only once merged (R-API-9). The next
// month's kinds (`next_add`, `next_swap`) are T042's.
import { z } from 'zod';

import { idempotencyKey } from './idempotency-key.js';
import { moneyAmount } from './pricing.js';
import { slotDayOfWeek, slotStartTimeLocal } from './slots.js';

/**
 * ERD `time_request_kind` (ADR 0028 D3). §H 67 (B-MW lane h): `next_return`, the student's return from
 * an accepted next-month swap to the time it replaced. Additive (R-API-9).
 */
export const timeRequestKind = z.enum(['swap', 'next_add', 'next_swap', 'next_return']);

/** ERD `time_request_state` (ADR 0028 D3). */
export const timeRequestState = z.enum([
  'open',
  'accepted',
  'refused',
  'withdrawn',
  'expired',
  'cancelled',
]);

/** Who sent a request: one of the enrollment's two parties. */
export const timeRequestParty = z.enum(['student', 'teacher']);

/** `programme.timeRequests.send`: swap one of the enrollment's current times for a teacher's free one. */
export const timeRequestSendInput = z
  .object({
    enrollmentId: z.uuid(),
    /** The enrollment's current weekly time to replace. */
    replacedSlotId: z.uuid(),
    /** One of the teacher's own free regular times. */
    proposedSlotId: z.uuid(),
    idempotencyKey,
  })
  .strict();

/** `programme.timeRequests.edit`: the sender's new proposed time, within the grace minutes. */
export const timeRequestEditInput = z
  .object({ requestId: z.uuid(), proposedSlotId: z.uuid(), idempotencyKey })
  .strict();

/** `withdraw` (the sender), `accept` and `refuse` (the other party): the request named. */
export const timeRequestActionInput = z.object({ requestId: z.uuid(), idempotencyKey }).strict();

/** A weekly time as both parties see it, in the teacher's zone. */
export const timeRequestTime = z.object({
  slotId: z.uuid(),
  dayOfWeek: slotDayOfWeek,
  startTimeLocal: slotStartTimeLocal,
});

/** A request as its two parties see it. */
export const timeRequestView = z.object({
  id: z.uuid(),
  enrollmentId: z.uuid(),
  kind: timeRequestKind,
  sentBy: timeRequestParty,
  state: timeRequestState,
  /** The time it replaces (a swap's); null on a next-month add. */
  replaced: timeRequestTime.nullable(),
  proposed: timeRequestTime,
  /** The end of the answer window; null while a suspension pauses it. */
  answerDueAt: z.iso.datetime().nullable(),
  /** Set while a party's suspension pauses the window (DEC-125). */
  pausedAt: z.iso.datetime().nullable(),
  /** Until when the sender may edit or withdraw it uncounted. */
  graceEndsAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  closedAt: z.iso.datetime().nullable(),
  /** Whether the proposed time is still one of the teacher's active times («الموعد لم يعد متاحًا»). */
  proposedActive: z.boolean(),
  /**
   * §H 67 (B-MW lane h): on a `next_return`, the swap's new time it frees («الرجوع إلى {old} بدل
   * {new}»: `proposed` the old, `freed` the new); absent on the other kinds. Additive (R-API-9).
   */
  freed: timeRequestTime.nullable().exactOptional(),
  /**
   * 002:T238 (frames st81, te46): on `programme.timeRequests.get`'s open swap, the first session at the
   * proposed time were it accepted now (the accept's `lastSwap.appliesFrom` rule, over the sessions the
   * accept would move); null when it would move none. Absent elsewhere. Additive (R-API-9).
   */
  startsFrom: z.iso.datetime().nullable().exactOptional(),
});

/** What a send, an edit, a withdrawal or an answer leaves: the request. */
export const timeRequestOutput = z.object({ request: timeRequestView });

/** `programme.timeRequests.get`: the enrollment's open request and the caller's own count. */
export const timeRequestGetInput = z.object({ enrollmentId: z.uuid() }).strict();

/**
 * 006:T043/T044 (B-MW lane h, Q-f1; owner-decisions §H 63): one of the enrollment's weekly times: a
 * current one (`heldUntil` null), or one an accepted swap replaced, still held until the end of the
 * last session left on it (`heldUntil`).
 */
export const timeRequestEnrollmentTime = timeRequestTime.extend({
  position: z.int().min(1).max(7),
  heldUntil: z.iso.datetime().nullable(),
});

/**
 * 006:T043/T044 (Q-f1): the enrollment's last accepted mid-subscription swap: the time it replaced,
 * the time it took, the accept, and `appliesFrom`, the start of the first session at the new time
 * (the earliest of the enrollment's sessions, not a make-up, on the new time from the accept on;
 * round 3, the reviewer's ruling on Q-h3 (b)); null with none (the subscription ends first).
 */
export const timeRequestLastSwap = z.object({
  requestId: z.uuid(),
  from: timeRequestTime,
  to: timeRequestTime,
  acceptedAt: z.iso.datetime(),
  appliesFrom: z.iso.datetime().nullable(),
});

export const timeRequestGetOutput = z.object({
  open: timeRequestView.nullable(),
  /** When the caller may send again after the wait; null when he may now (FR-783). */
  nextAllowedAt: z.iso.datetime().nullable(),
  /**
   * 006:T043/T044 (Q-f1): the enrollment's current times in position order, then the replaced ones
   * still held, each with its slot id. Additive (R-API-9).
   */
  times: z.array(timeRequestEnrollmentTime).optional(),
  /** 006:T043/T044 (Q-f1): the last accepted swap, or null with none. Additive (R-API-9). */
  lastSwap: timeRequestLastSwap.nullable().optional(),
  /**
   * B-MW lane h, round 6: the caller's requests left before the wait (FR-783), of the live
   * `time_request_count` (`total`): «المتبقي لك: {left} من {total}». Additive (R-API-9).
   */
  requests: z
    .object({ left: z.int().nonnegative(), total: z.int().positive() })
    .refine(({ left, total }) => left <= total, { message: 'left within total', path: ['left'] })
    .exactOptional(),
});

/** `programme.timeRequests.options`: the times a swap of `replacedSlotId` may propose. */
export const timeRequestOptionsInput = z
  .object({ enrollmentId: z.uuid(), replacedSlotId: z.uuid() })
  .strict();

/**
 * Only times that pass every rule (FR-786): the teacher's free active regular times in the
 * enrollment's zone, on no day of another current time, free of both parties' sessions on every
 * session the swap would move; the enrollment's own current times listed with `own` true, shown
 * faded and untappable; times others hold, held for a request or ruled out are absent.
 */
export const timeRequestOptionsOutput = z.object({
  times: z.array(timeRequestTime.extend({ own: z.boolean() })),
});

/**
 * Every request's `CONFLICT` causes (beside `SLOT_TAKEN`, the proposed time or a moved session
 * taken, the booking's cause, with the slot's id): `not_in_subscription` (no confirmed enrollment
 * with an active or paused programme), `feature_off` (`time_change_swap_enabled` off; open requests
 * run to their end), `time_request_open` (another is open), `time_request_wait` (the party's count
 * reached; `details` carries `nextAllowedAt`), `time_not_held` (the replaced time is not the
 * enrollment's current one), `swap_time_not_offered` (not one of the teacher's active regular
 * times, or the replaced one itself), `weekly_times_same_day`, `weekly_times_mixed_zones`,
 * `time_request_not_open`, `time_request_own` (answering one's own request), `time_request_other`
 * (editing or withdrawing the other party's), `time_request_grace_passed` (an edit after the grace
 * minutes), `time_request_paused` (answered while a suspension pauses it), `time_request_expired`
 * (answered after the window). PR #167 r1 Minor 1, additive (R-API-9): `open_matter`, the replaced
 * time is one an accepted next-month swap already replaces.
 */
export const timeRequestRefusal = z.enum([
  'not_in_subscription',
  'feature_off',
  'time_request_open',
  'time_request_wait',
  'time_not_held',
  'swap_time_not_offered',
  'weekly_times_same_day',
  'weekly_times_mixed_zones',
  'time_request_not_open',
  'time_request_own',
  'time_request_other',
  'time_request_grace_passed',
  'time_request_paused',
  'time_request_expired',
  'open_matter',
  // 006:T048 (R4; SRS DEC-139; the owner's Q2 of 2026-12-15): a proposed time shorter than the
  // enrollment's sessions whose minutes after it are not free, at the proposal or at the acceptance;
  // `details` carries its `slotId`. Additive.
  'time_cannot_stretch',
]);

// 006:T042 of specs/006-programme (B-MW lane e2; SRS DEC-124; FR-778 to FR-781, FR-786; owner-
// decisions §C2 15 to 17, §D 26): the next month at a recitation renewal. Either party asks to add a
// time (`next_add`) or to swap one (`next_swap`) for the next month, the other answers; the request
// stays open until the renewal opens (no answer window), and is sent only while the section shows and
// before the cut-off. The rules of every request (one open, the grace, the count, the rate limit)
// are the swap's. Additive (R-API-9).

/** A swap names the time it replaces, an add and a return none (ERD §15 rule 98). */
const replacedExactlyOnSwap = (input: {
  readonly kind: 'next_add' | 'next_swap' | 'next_return';
  readonly replacedSlotId?: string | undefined;
}): boolean => (input.kind === 'next_swap') === (input.replacedSlotId !== undefined);

const replacedMessage = {
  message: 'a next-month swap names the time it replaces, an add none',
  path: ['replacedSlotId'],
};

/**
 * `programme.timeRequests.sendNext`: a next-month add (no replaced time) or swap (the time replaced);
 * §H 67 (B-MW lane h; ERD §15 rule 106), the student's return (`next_return`) naming the accepted swap
 * it returns from (`returnsRequestId`) and proposing that swap's old time.
 */
export const timeRequestSendNextInput = z
  .object({
    enrollmentId: z.uuid(),
    kind: z.enum(['next_add', 'next_swap', 'next_return']),
    /** The next month's time a swap replaces; absent on an add and a return. */
    replacedSlotId: z.uuid().optional(),
    /** One of the teacher's own free regular times; a return's, the swap's old time. */
    proposedSlotId: z.uuid(),
    /** §H 67: the accepted `next_swap` a return returns from; on a return only. Additive (R-API-9). */
    returnsRequestId: z.uuid().optional(),
    idempotencyKey,
  })
  .strict()
  .refine(replacedExactlyOnSwap, replacedMessage)
  .refine((input) => (input.kind === 'next_return') === (input.returnsRequestId !== undefined), {
    message: 'a return names the swap it returns from, an add and a swap none',
    path: ['returnsRequestId'],
  });

/** `programme.timeRequests.nextOptions`: the times a next-month add or swap may propose. */
export const timeRequestNextOptionsInput = z
  .object({
    enrollmentId: z.uuid(),
    kind: z.enum(['next_add', 'next_swap']),
    replacedSlotId: z.uuid().optional(),
  })
  .strict()
  .refine(replacedExactlyOnSwap, replacedMessage);

/**
 * 006:T042 (§C2 16; owner-decisions §H 59 (1); ERD changelog row 99): `programme.timeRequests.
 * nextLeaving`, the student's removal with no request: the whole set of his current times that leave
 * at the next month (none: every time taken back), each kept to the month's end and not carried into
 * the renewal; under a lowered cap his kept choice. Until the renewal opens; one time kept at least.
 */
export const timeRequestNextLeavingInput = z
  .object({
    enrollmentId: z.uuid(),
    leavingSlotIds: z
      .array(z.uuid())
      .max(7)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'each time once' }),
    idempotencyKey,
  })
  .strict();

/** `programme.timeRequests.nextMonth`: the «الشهر القادم» section of an enrollment. */
export const timeRequestNextMonthInput = z.object({ enrollmentId: z.uuid() }).strict();

/** PR #176 r2, follow-up 1 (batch A1): 0 under a discount of 100 %. */
const nextMonthPiasters = z.int().nonnegative();

/**
 * Finding 3 (a1) (B-MW lane h; owner-decisions §H 63 (1); ERD changelog row 100, §15 rule 105): why
 * an accepted next-month change was undone. `removed_by_student`: the student took out, through
 * `nextLeaving`, the time that exists only next month (an add's, or a swap's new time).
 * `returned_by_request` (§H 67): the teacher accepted the student's return from a swap.
 */
export const timeRequestUndoCause = z.enum(['removed_by_student', 'returned_by_request']);

/**
 * Finding 3 (a1): an accepted next-month change undone before the renewal opened, both parties shown
 * it (the teacher's in-app note): its request, its kind, the time a swap replaced (null on an add),
 * the time it had added, when and why.
 */
export const timeRequestUndoneChange = z.object({
  requestId: z.uuid(),
  kind: z.enum(['next_add', 'next_swap']),
  replaced: timeRequestTime.nullable(),
  proposed: timeRequestTime,
  undoneAt: z.iso.datetime(),
  cause: timeRequestUndoCause,
});

/**
 * The section (FR-778): shown from `opensAt` (the last session's end less
 * `next_month_section_days`) on a recitation subscription with its renewal switch on, until the
 * renewal opens; a request is sent until `cutoffAt` (the last session's start less
 * `next_month_cutoff_hours`). `times` are the times that renew (the current ones with the accepted
 * next-month requests applied); above `cap` the opening keeps the first in week order from Saturday
 * and frees `cut` (FR-781). `leaving` (006:T042, §H 59 (1)): the current times the student took out
 * of the next month, not among `times`, both parties shown. The price in numbers: this month's count and total, and the next's
 * count, price a session now and total (`_piasters` from `packages/money`), both at the package's
 * price now; null on an enrollment that is no recitation programme or whose package is gone.
 */
export const timeRequestNextMonthOutput = z.object({
  shown: z.boolean(),
  sendable: z.boolean(),
  opensAt: z.iso.datetime().nullable(),
  cutoffAt: z.iso.datetime().nullable(),
  /**
   * 006:T047 (R4; SRS DEC-133; FR-802): the month's end, its last regular session's scheduled end,
   * from which the renewal opens whatever make-ups remain; null while the section is hidden. Additive
   * (R-API-9).
   */
  monthEndsAt: z.iso.datetime().nullable().exactOptional(),
  /**
   * B-MW lane h, round 6: a time an accepted next-month request brought carries `acceptedChange`:
   * its kind, its request, and on a swap the time it replaced (null on an add); absent on a current
   * time. Additive (R-API-9).
   */
  times: z.array(
    timeRequestTime.extend({
      acceptedChange: z
        .object({
          kind: z.enum(['next_add', 'next_swap']),
          requestId: z.uuid(),
          replaced: timeRequestTime.nullable(),
        })
        .exactOptional(),
    }),
  ),
  cap: z.int().min(1).max(7),
  cut: z.array(z.uuid()),
  leaving: z.array(z.uuid()),
  /**
   * Finding 3 (a1): the accepted next-month changes the student undid this month (`nextLeaving` on a
   * time that exists only next month), oldest first. Additive (R-API-9).
   */
  undone: z.array(timeRequestUndoneChange).exactOptional(),
  /**
   * §H 67 (B-MW lane h): the accepted next-month swaps not undone, each one the student may return
   * from («الرجوع إلى {from}»): the request, the time it replaced (`from`) and the time it took
   * (`to`). Additive (R-API-9).
   */
  returnable: z
    .array(z.object({ requestId: z.uuid(), from: timeRequestTime, to: timeRequestTime }))
    .exactOptional(),
  current: z
    .object({
      sessionCount: z.int().positive(),
      total_piasters: nextMonthPiasters,
      /**
       * 006:T060 (FR-808), here and on `next`: the amount in the student's currency, to the student
       * alone; the teacher's expected share in pounds, to the teacher alone, whose `_piasters` fields
       * then carry it. Absent on an enrollment from before the country batch. Additive (R-API-9).
       */
      total: moneyAmount.exactOptional(),
      expectedShare_piasters: z.int().nonnegative().exactOptional(),
    })
    .nullable(),
  next: z
    .object({
      sessionCount: z.int().positive(),
      sessionPrice_piasters: nextMonthPiasters,
      total_piasters: nextMonthPiasters,
      /** 006:T060: an estimate, at today's rate and discount: the renewal is priced at its opening. */
      unit: moneyAmount.exactOptional(),
      total: moneyAmount.exactOptional(),
      expectedShare_piasters: z.int().nonnegative().exactOptional(),
    })
    .nullable(),
});

/**
 * The next month's `CONFLICT` causes beside the swap's: `next_month_not_open` (no section now: not
 * a recitation subscription, its renewal switch off, or before `opensAt`), `next_month_cutoff_passed`
 * (at or after `cutoffAt`), `weekly_times_above_cap` (an add above the recitation cap); the
 * student's removal's (§H 59 (1)): `next_leaving_student_only` (the teacher's call),
 * `next_times_none_kept` (every next-month time leaving); the return's (§H 67):
 * `next_return_not_returnable` (the swap named is not this enrollment's accepted next-month swap, or
 * it was undone), `next_return_student_only` (the teacher's call).
 */
export const timeRequestNextRefusal = z.enum([
  'next_month_not_open',
  'next_month_cutoff_passed',
  'weekly_times_above_cap',
  'next_leaving_student_only',
  'next_times_none_kept',
  'next_return_not_returnable',
  'next_return_student_only',
]);

export type TimeRequestKind = z.infer<typeof timeRequestKind>;
export type TimeRequestState = z.infer<typeof timeRequestState>;
export type TimeRequestParty = z.infer<typeof timeRequestParty>;
export type TimeRequestSendInput = z.infer<typeof timeRequestSendInput>;
export type TimeRequestEditInput = z.infer<typeof timeRequestEditInput>;
export type TimeRequestActionInput = z.infer<typeof timeRequestActionInput>;
export type TimeRequestTime = z.infer<typeof timeRequestTime>;
export type TimeRequestView = z.infer<typeof timeRequestView>;
export type TimeRequestOutput = z.infer<typeof timeRequestOutput>;
export type TimeRequestGetInput = z.infer<typeof timeRequestGetInput>;
export type TimeRequestGetOutput = z.infer<typeof timeRequestGetOutput>;
export type TimeRequestOptionsInput = z.infer<typeof timeRequestOptionsInput>;
export type TimeRequestOptionsOutput = z.infer<typeof timeRequestOptionsOutput>;
export type TimeRequestRefusal = z.infer<typeof timeRequestRefusal>;
export type TimeRequestSendNextInput = z.infer<typeof timeRequestSendNextInput>;
export type TimeRequestNextOptionsInput = z.infer<typeof timeRequestNextOptionsInput>;
export type TimeRequestNextMonthInput = z.infer<typeof timeRequestNextMonthInput>;
export type TimeRequestNextLeavingInput = z.infer<typeof timeRequestNextLeavingInput>;
export type TimeRequestNextMonthOutput = z.infer<typeof timeRequestNextMonthOutput>;
export type TimeRequestNextRefusal = z.infer<typeof timeRequestNextRefusal>;
export type TimeRequestEnrollmentTime = z.infer<typeof timeRequestEnrollmentTime>;
export type TimeRequestLastSwap = z.infer<typeof timeRequestLastSwap>;
export type TimeRequestUndoCause = z.infer<typeof timeRequestUndoCause>;
export type TimeRequestUndoneChange = z.infer<typeof timeRequestUndoneChange>;
