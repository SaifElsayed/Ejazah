# App surface: the programme (user router)

Additive only (R-API-9).
> *(2026-11-22, B-P1 Q-C1.)* Money fields carry `_piasters` (R-MONEY-2), and the assessment's fee crosses as
> `assessmentPrice_piasters` (R-MONEY-6 (b) refuses «fee» with an amount outside the payment folders): the names below
> are the code's.
- Every output has its `.output(schema)`, and every procedure declares its caller kind.
- Schemas live in `packages/contracts/src/programme.ts`.
- An `idempotencyKey` is required on every mutation, with its scope listed in `idempotent-procedures.ts`.
- Every refusal writes nothing and logs one line of ids and a reason.
- Every procedure here is registered in the adversarial harness, both gender directions, in the batch that adds it
  (R-517).
- The switch `programme_enabled` (R-503, I-3) gates only new programme packages and new assessments: while it is off,
  ijazah-track packages are sold as today and no new programme starts; a running programme goes on whatever it says. The
  procedures that start one answer
  `programme_disabled`.

| Procedure | Kind | Input | Output | Notes |
|---|---|---|---|---|
| `teacher.packages.create` / `.update` (changed) | teacher | a programme package: `{ subjectId, track: 'ijazah_track', prices: { m30_piasters, m45_piasters, m60_piasters } }` | the package as a union by track: recitation (and a pre-switch ijazah package) as today, non-null; a programme package with `prices` | refusals: `assessment_fee_unset`, a price ≤ 0 |
| `teacher.packages.averagePrice` (changed) | teacher | `{ track, durationMinutes }` | as today; `minTeachers?` (002:T220) | on a programme package, over the other teachers' prices for that length (FR-704a) |
| `discovery.*` (changed) | participant | as today | a programme card adds `{ assessmentPrice_piasters, priceRange: { lowest_piasters, highest_piasters } }` | gender-filtered as today |
| `booking.slots` (changed) | student | as today | for a programme package: active weekly times of length ≥ `assessment_duration_minutes`, each with its length; none overlapping the student's own active programme's weekly time (U-1) | |
| `checkout.hold` / `pay` (changed) | student | as today | as today | a programme package → an `assessment` order, gross = the fee; the hold checks length ≥, not = (`holds.service.ts:505`); `checkout.current` on a hold of a programme package answers CONFLICT `programme_disabled` or `assessment_fee_unset` once the programme closed meanwhile, a read that refuses (`checkout-reads.service.ts:126`; PR #156 r1); `checkout.pay` on a bare own hold is refused `PREVIOUS_CHECKOUT` `payable` (naming the programme's enrollment and the order's expiry) while a programme order of the student is payable (T009, Q-C5 (a)) |
| `checkout.hold` / `checkout.pay` / `booking.assessment.bookFree` / `booking.programme.bookAgain` (changed, 002:T250, SRS DEC-165) | student | as today | as today | while `new_bookings_enabled` is off, `CONFLICT` with `details` `{ path: 'cause', code: 'feature_off' }` and `{ path: 'switch', code: 'new_bookings' }`, nothing written: `hold` and `pay` before anything is placed or asked of the gateway, every one of the three bookings again under `enrollOnHold`'s locks. A key that already completed answers its first outcome. `platform.publicConfig` gains `newBookings?: boolean` (additive; absent reads as on). |
| `checkout.current` / `continue` (changed) | student | as today | `checkout.current` adds an optional `programmeOrder: { enrollmentId, expiresAt, canContinue }` (`packages/contracts/src/checkout.ts`; T009, Q-C2 (a)) | the student's programme order still payable (`programme.pay`'s, which has no hold), so the previous-checkout screen shows it; not a hold; `continue` with its enrollment hands its page back |
| `programme.get` | participant | `{ enrollmentId }` | `{ state, offerDueAt, payBy, offer \| null, plan, monthsPaid, monthCount, nextDueAt, paused: { since } \| null, renewOpen, chargePending, payeePending, payBlocked, teacherUnavailable, card: { last4, brand } \| null }` | the two parties only, else NOT_FOUND; `card` to the student only; `payeePending` is true only in live mode with the teacher's payout account unverified (PR #153 r4 Minor 2); `payBlocked` is true while a `pay_blocked` item is open (FR-706b) *(2026-12-23, T080, SRS DEC-186: `feeCarries` for the student alone, on an offer he may still leave and on a lapsed one: the assessment’s fee comes off the next package with the teacher on the track. `assessmentPaid_piasters` with `assessmentKind: none` is an earlier assessment’s fee, deducted here.)*; `feeReview?: open \| settled` (006:T082, SRS DEC-199): the student’s alone, on a closed programme whose paid assessment’s fee is, or was, under the administration’s review; `feeCarries` also in `awaiting_offer` of a package booked again (006:T083) |
| `programme.offer` | teacher | `{ enrollmentId, level, readiness, expectedLength, durationMinutes, sessionCount, idempotencyKey }` | `{ total_piasters, sessionPrice_piasters, monthCount }` | refusals: `assessment_not_delivered`, `not_awaiting_offer`, `offer_due_passed` (unless an administrator extended it), `length_exceeds_slot`, `count_out_of_bounds` (1–200), `teacher_not_active` |
| `programme.reportLateOffer` (new, 006:T079, SRS DEC-183) | student | `{ enrollmentId, idempotencyKey }` | `{ reportedAt }` | «الإبلاغ عن تأخر العرض»: opens the `no_offer` item or marks the open one, and tells the teacher; an item already reported answers its own instant. Refused `CONFLICT`: `not_awaiting_offer`, `assessment_not_delivered`, `too_early` (before `offerDueAt`); another's enrollment `NOT_FOUND` |
| `programme.pay` | student | `{ enrollmentId, plan: 'in_full' \| 'monthly', saveCard: boolean, consents?: { autoRenew?: { textVersion, amount_piasters }, terms?: { termsVersion } }, idempotencyKey }` | `{ checkoutUrl }` | the first payment, within `payBy`; no hold; the order expires at min(`slot_hold_ttl_minutes`, `payBy`); FR-BOOK-12's one checkout per student applies; `saveCard` records consent: both ticks of `consents` with it, neither without it (T051, 2026-12-15); refusals: `consent_required`, `consent_not_asked`, `consent_outdated` (T051), `in_full_only` (monthly on a recitation offer, or on a rest too small to split by months), `not_offered`, `pay_by_passed`, `party_suspended`, `payee_unverified` (CONFLICT, before the gateway, in live mode only), `rest_not_positive` (in full with total ≤ fee); and FR-BOOK-12's `PREVIOUS_CHECKOUT` (the error as a hold's, not a cause): `payable` (naming the enrollment and the order's expiry) while the student's own hold's order or an order of the programme itself is payable, `processing` while the own hold's order is paid, or a `rest_in_full` or `instalment` order of the programme is paid and not yet processed by the confirm step (`confirmed_at` NULL; PR #158 r1 Major 1) |
| `programme.renew` | student | `{ enrollmentId, saveCard: boolean, consents?, idempotencyKey }` (`consents` as `programme.pay`'s) | `{ checkoutUrl }` | the next month by hand: «renew now» (no saved card, from `programme_renew_early_days`), «pay now» and «change card» (after a failed or unanswered charge); refusals: `party_suspended`, `payee_unverified` (CONFLICT, before the gateway, in live mode only; no «pay now» while `payeePending`, shown again once it is false), `not_due_yet`, `charge_pending` (an automatic order of the month `created`, expired or not, until the gateway answers; Q-f2 (a)), `nothing_due`, `closed`, `consent_required`, `consent_not_asked` (also on the last month, which saves no card), `consent_outdated` (T051, 2026-12-15), and FR-BOOK-12's `PREVIOUS_CHECKOUT` as `programme.pay`'s (a manual checkout of the month payable, the student's own hold's order payable or paid, or the programme's paid order not yet processed; PR #160 r2 nit 4) *(PR #160 r1 Minor 6, 2026-11-24)* |
| `programme.request` | teacher | `{ enrollmentId, kind: 'stop', reason, idempotencyKey }` | `{ requestId }` | stop: `not_paused`, `too_early` (before 7 days; the app shows the button only from `paused_at` + 7 days, `too_early` its guard), `request_open`; no `refusal` kind (SRS DEC-112, below) |
| `programme.autoRenewOff` | student | `{ enrollmentId, idempotencyKey }` | `{ ok }` | at any time: deletes the saved card; later months by hand under the same rules; a charge already `created` stays (the review session's reading of DEC-95); under the programme's row lock, the due step's lock; refusals (CONFLICT, a cause of `programmeAutoRenewOffRefusal`, B-P3): `party_suspended`, `closed` |
| `programme.cancel` | student | `{ enrollmentId, idempotencyKey }` | `{ ok }` | before any payment of the rest: cancels `offer_declined`, the fee kept; refusals (CONFLICT, a cause of `programmeCancelRefusal`): `rest_paid` (`active` or `paused`), `closed` (the programme closed, or its enrollment no longer `confirmed`), `assessment_not_settled` (until session 1, or its make-up, is `done` or `student_no_show`: FR-BOOK-15 «after the assessment»; PR #158 r1 Follow-up 1 (a)), `payment_processing` (a programme order payable or paid and not yet confirmed; PR #158 r2 Follow-up 1, B-P3 Q-8 (a)); `offer_late` (006:T083, SRS DEC-199): the offer awaited past its due instant, to one who paid the assessment’s fee, which `programme.reportLateOffer` gives back; one with nothing paid cancels at any time |

> *(2026-11-23, SRS DEC-112, the owner: «لا متخليش في زر رفض الطلب في التصميم / لازم بقى يخش يكلم الدعم من الاعدادات
> ومش هنوضحله ده».)* `programme.request` takes `stop` only: the `refusal` kind, its refusals (`assessment_not_delivered`,
> `offer_sent`), its service branch, attacks and specs are removed (T008). A teacher who wants to refuse tells support
> and sends no offer; the refusal is the administrator's approval of the `no_offer` item (admin-surface.md).

The live channel: an `enrollment` signal to both parties after commit on every programme change (offer, payment,
pause, request, decision, close, reopen); no new member.

> **B-P4 (the owner's answers on B-P4's conflict check, 2026-11-25; additive, R-API-9).** `programme.get` gains
> `stopRequestFrom` (the teacher's: `paused_at` + `programme_stop_request_days` on the database's clock, null unless
> paused; Q-2 (a)) and `payReminderFrom` (`payBy` − `programme_pay_reminder_hours` while `offered`, else null; Q-5 (b),
> SRS DEC-114). The student's `enrollments.list` / `get` and the teacher's students list / get gain an optional
> `programme: { state, payBy, payReminderFrom }` on a programme's enrollment (Q-3 (a)), and the enrollment outputs'
> session count is widened to `MAX_PROGRAMME_SESSION_COUNT + 1` (Q-4 (a); the admin payment detail's
> `paymentEnrollment.summary` with it). No new procedure.
> *B-P4 round 2 (the owner's delegation to the review session, 2026-11-25; additive).* `programme.get` also gains,
> for the teacher alone, `offerTerms: { slotMinutes, prices: { m30_piasters, m45_piasters, m60_piasters } } | null`
> (the reserved weekly time's length and the programme package's three prices, while the offer is open to send:
> `awaiting_offer`, the enrollment `confirmed`, the assessment delivered, not past `programme.offer`'s deadline; null
> otherwise and to the student; Q-B2 (a)) and `stopRequestOpen: boolean` (a `stop` request is open; false to the
> student; Q-B3 (a)). `platform.publicConfig` gains `programmeEnabled: boolean` (`programme_enabled` = 1, read on
> every call; Q-B1 (a)).

> **R4 (006:T049, 2026-12-15; SRS DEC-140; FR-795, FR-796 and FR-801 as amended; additive, R-API-9).** A new
> procedure and three optional fields. `programme.notes.update` (teacher, `approved`; the signed-in default limit):
> `{ enrollmentId, text, idempotencyKey }`, strict, `text` trimmed, 1 to 1,000 characters, not blank → the notes as they
> stand (`notes` below); another teacher's or an unknown enrollment NOT_FOUND, the student FORBIDDEN by the kind; refusal
> (CONFLICT, `programmeNotesUpdateRefusal`): `notes_not_written` (no offer wrote the pair's notes on the track yet). In
> any state of the programme, an ended one too; the text as it stands writes nothing.
> `programme.get` gains `notes: { text, track, editedAt, canEdit, hidden } | null`: the pair's notes on the programme's
> track, null while none were written; `canEdit` true to the teacher alone; `hidden` true to the teacher alone while the
> administration hides them, when the student's `notes` is null. `offerTerms.lastNotes` is the pair's text as it stands on
> the track, on every offer still to send; null while none or while hidden. The student's `offer` gains
> `notesWithheld: true` when its copy is a text hidden from him: `assessmentNotes` and the three deprecated fields then
> carry «—», and the screen leaves the notes out. No field anywhere carries the administrator's reason.

> **R4 (006:T048, 2026-12-15; SRS DEC-139, FR-BOOK-14's note; FR-799, FR-800; additive, R-API-9).** No new procedure.
> `programme.offer` takes a `durationMinutes` longer than a weekly time it keeps or swaps in while
> `offer_stretch_enabled` is 1: the time stretches over the minutes after it, held for the student from the offer's
> commit. Refusal (CONFLICT, `programmeOfferRefusal`, nothing written, one line of ids): `time_cannot_stretch`, with
> `details` `slotId` naming the time; with the switch 0 a longer length is `length_exceeds_slot`, as before.
> `programme.get`: each of `offerTerms.times` and `offerTerms.freeTimes` gains `stretches: [{ durationMinutes,
> addedMinutes, free, blockedBy: { studentName | null, dayOfWeek, startTimeLocal } | null }]`, one entry per lesson
> length longer than the time, absent while the switch is 0. `blockedBy` names the teacher's own student when a booked
> time of his stands there; with no name it is a make-up time, a booking not paid or a request's time; null with
> `free: false` is a session of either party, not described further. `offer` gains `times: [{ slotId, dayOfWeek,
> startTimeLocal, durationMinutes, stretchedMinutes | null, swappedFrom: { slotId, dayOfWeek, startTimeLocal,
> durationMinutes } | null }]`, to both parties and the administrator's `programmes.get`: `durationMinutes` is the weekly
> time's own, `stretchedMinutes` what the sessions take beyond it, `swappedFrom` the time it replaced.
> `programme.timeRequests`: `timeRequestRefusal` gains `time_cannot_stretch` (`slotId`): a proposed time shorter than
> the enrollment's sessions whose minutes after it are not free, at the proposal or the acceptance (the owner's Q2 of
> 2026-12-15). With the switch 0 such a time is not listed and is refused `swap_time_not_offered`; a request already
> open keeps what it holds and may still be accepted.

**The design-completion batch DC-A (002:T233, T236, T247; 2026-12-19; additive, R-API-9).**

| Procedure | Caller | Input | Output | Notes |
|---|---|---|---|---|
| `enrollments.home` (changed, 002:T233) | student | as today | adds optional `awaitingOffer: { enrollmentId, teacher: { teacherId, displayName, displayNameOrNull }, offerDueAt }`: the student's programme in `awaiting_offer` whose offer is not yet due, the one due first; absent when none or the enrollment is paused | own enrollments only |
| `discovery.available` (changed, 002:T233) | participant | as today | each teacher adds optional `tracks: PackageTrack[]` and `lowestPerSession: StudentPrice` (the cheapest programme session, else the cheapest fixed package's per-session), priced for the caller's account and claimed country; both absent for a teacher the profile no longer admits | gender-filtered as today |
| `checkout.current` (changed, 002:T236) | student | as today | `hold` adds optional `weeklyTimes: [{ slotId, dayOfWeek, startTimeLocal, startsAt }]` (1–7, the group's holds in id order; `startsAt` the time's next start) and optional `assessment: { localDate, startsAt }` (a programme package's one session) | the checkout's «مواعيدك الأسبوعية» and «حلقة التقييم», and «دفع سابق لم يكتمل»'s earlier times; read in booking's `currentHoldOf` (`checkout-reads.service.ts`) |
| `sessions.postpone` (changed, 002:T247) | participant | adds optional `makeupTimeId` and `localDate` (both or neither), on a programme awaiting its offer | adds optional `makeup?: { makeupSessionId, startsAt }` | the postponement and the make-up on that time in one request (SRS DEC-118 as amended); refusals `VALIDATION_FAILED` (`makeupTimeId` `required` / `not_allowed`), `SLOT_NOT_OFFERED`, `MAKEUP_REFUSED` |
| `sessions.assessmentPostponeOptions` (new, 002:T247) | participant, query | `{ enrollmentId }` | `{ times: [{ makeupTimeId, localDate, startTimeLocal, timezone, startsAt, durationMinutes }], windowDays, noticeHours }` | the teacher's free make-up times from now + `first_session_lead_hours` to now + `assessment_reschedule_days`, nearest first, to both parties; empty when none (the sheet says so and the button stays off) |

> **002:T238 (2026-12-19; frames st81, te46; additive, R-API-9).** `programme.timeRequests.get`: `open` on a `swap` gains `startsFrom: datetime | null`, the first session at the proposed time were it accepted now (the accept's plan with `time_swap_start_hours` as it is, read by the rule of `lastSwap.appliesFrom`); null when the accept would move no session; absent on the other kinds and on every other output.

> **002:T235 (2026-12-19; frame st43; additive, R-API-9).** `booking.slots`: the output gains optional `offerHours` (a positive integer, `programme_offer_hours`), sent only on a programme package, for «… خلال {hours} ساعة» on book-again; absent elsewhere.

**The design-completion batch DC-B (002:T247; 2026-12-22; additive, R-API-9).**

| Procedure | Caller | Input | Output | Notes |
|---|---|---|---|---|
| `sessions.assessmentNotHeld.options` (new, 002:T247) | participant, query | `{ sessionId }` | `{ times: [{ makeupTimeId, localDate, startTimeLocal, timezone, startsAt, durationMinutes }], windowDays }` | the teacher's free make-up times from now + `move_request_earliest_lead_hours` to now + `assessment_reschedule_days`, nearest first; empty when none or when a claim would not be admitted; `NOT_FOUND` to a stranger |
| `sessions.assessmentNotHeld.claim` (changed, 002:T247) | participant | adds optional `makeupTimeId` and `localDate` (both or neither) | as today; `answerBy` is `first_session_lead_hours` before the time when that is earlier | the time is held until the answer; refusals `VALIDATION_FAILED` (`makeupTimeId` `required`), `SLOT_NOT_OFFERED` |
| `sessions.assessmentNotHeld.answer` (changed, 002:T247) | participant | as today | adds optional `makeup: { makeupSessionId, startsAt }` and `timeUnavailable: true` | an agreement books the time once; no longer free, it stands and the make-up is offered; refusal `MAKEUP_REFUSED` |
| `sessions.get` (changed, 002:T247) | participant | as today | `notHeldClaim` adds optional `requested: { localDate, startTimeLocal, timezone, startsAt }` | the new time asked for |
