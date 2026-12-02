# ADR 0024 — The assessment and the ijazah programme paid by instalments

**Status:** accepted · **Date:** 2026-11-10 · **Decided by:** the owner, 2026-11-03, 2026-11-04, 2026-11-05 and 2026-11-09 (the decisions B37's tasks commit records; `PLAN.md`, «The road to the store») · **Amends:** [ADR 0007](0007-direct-gateway-checkout.md) D2 (one gateway order confirms an enrollment and generates all of its sessions) and D4 (`payments` holds one row per gateway order, now several per enrollment); SRS FR-BOOK-3, FR-BOOK-4, FR-BOOK-10, FR-PAYG-19, §3.14, §14, §16 (adds §3.5.1, FR-BOOK-13 to FR-BOOK-19, DEC-63 and OPEN-12) · **Leaves for later:** ADR 0007 D1 (0% commission, no per-session deferred share) and R-MONEY-6 are **not** amended here: the commission (`specs/003-booking/tasks.md` T104) and the teacher's share released session by session (T105) wait for their own ADR (the notes under T104 and T105) · **Amended by:** SRS DEC-83 (2026-11-16, the owner's decision: D4's open point closed, no return after a close); SRS DEC-92 (2026-11-19, the owner's decisions on B-M4's conflict check: D2's instalments are prepaid orders, not a subscription; D3.1's pause starts at an unpaid month's first session; D3.7's «no case» means no return request); what it leaves for later is settled by [ADR 0025](0025-commission-teacher-share-held-to-milestones-and-payment-mode.md)

## Context

`PLAN.md`'s «After the MVP» held, since 2026-11-03, a programme that starts with an assessment and is paid in stages,
to be built after every phase closed. On 2026-11-09 the owner moved it before the server, inside the dated road to
the store (11/24 to 11/30), and settled its rules: a package that starts with a paid assessment, a total-price offer
after it, and on the ijazah track a monthly instalment paid through the gateway's subscription service, with a pause
the student ends by renewing and a stop that only an administrator decides.

Four documents say the opposite today. ADR 0007 D2 and SRS FR-BOOK-3, FR-BOOK-4 and FR-PAYG-5 confirm an enrollment by
one full payment and generate all of its sessions at once. SRS FR-PAYG-19 (Phase 2's FR-375) treats a second paid
order on a confirmed enrollment as a student who paid twice and opens a compensation case. SRS FR-BOOK-10 (Phase 2's
FR-394) releases a slot only from the week after the final session. Phase 2's FR-312 freezes a package's track and
session length once it has an enrollment.

## Decision

### D1 — The programme starts with a paid assessment

- A package of the programme starts with an assessment session. Its fee is part of the package's price and is never
  refunded. What remains to pay is the package's price less the assessment fee; with instalments the fee may not be
  deducted, so paying by instalments costs a little more.
- After the assessment the teacher sets the student's level, readiness, the programme's expected length, the number of
  sessions and their length (30, 45 or 60 minutes). The student receives one offer with one total price; a session's
  price is derived from it. The count and the length are set once, at the offer, and frozen from then on, as FR-312
  freezes them for a package today.
- *(Amended 2026-12-03, SRS DEC-128; `specs/006-programme/tasks.md` T046:)* the level, the readiness and the expected
  length are replaced by one required field, «ملاحظات التقييم» (at most 1,000 characters), seen by the teacher, the
  student in the offer and an administrator, and kept with the student–teacher pair: in a later offer booked with no
  assessment (SRS DEC-116's note, DEC-127, which opens it on the ijazah track too) the pair's last notes are prefilled
  and editable.
- After the assessment the package's slots stay reserved while the student decides: cancel, or pay the rest within
  **two days (48 hours)**. The first regular session is the first weekly occurrence of the package's slot after the
  two days end, even when the student pays on the first day. A cancellation, or no payment by the deadline, offers the
  slots to anyone again. The student is reminded before the deadline.
- The teacher cannot refuse a student on their own: they give an administrator a reason, and the administrator decides.
- The 48 hours are a §3.14 setting, read from `settings` (R-MONEY-12; the owner's decision of 2026-11-10 on B37's
  conflict check, Q3).
- *(Changed 2026-11-10, the owner's decision of the same day, before this ADR reached `develop`:)* the period was
  24 hours, with the first regular session's start less 2 hours as the deadline when sooner and a session less than
  2 hours after the assessment not counted as the first; that margin and its setting are removed.

### D2 — Instalments, on the ijazah track only

- The recitation track is paid in full, as today. The ijazah track may be paid in full or by monthly instalments.
- Each instalment covers its month's sessions. After a month's last session, the next month's sessions do not open
  until the student renews. Each instalment is a gateway order of its own, so one enrollment holds several paid orders
  by design: an order carries its kind (the assessment, the rest in full, an instalment), and a paid order of an
  expected kind is never a second payment (FR-PAYG-19 as amended).
- Instalments go through the gateway's subscription service; the payee split applies there too (ADR 0007 D1's
  settlement to the teacher stands). That the split applies under the subscription service is the gateway's verbal
  answer only; its written answer is awaited (SRS OPEN-11). What the gateway documents and what it said only verbally
  are recorded in OPEN-11 and in the open point on the gateway's answers (`PLAN.md`, «The road to the store»).
- *(Amended 2026-11-19, the owner's decisions, SRS DEC-92:)* no subscription service. Each month is a prepaid gateway
  order with the split. The first is paid at acceptance and saves the card; each later month is charged to it right
  after the paid month's last session, or renewed by hand. A failed charge is retried on a soft decline only, at most
  4 times, then paid by hand. A month unpaid at its first session pauses the package (D3.1), and a late renewal pays
  the full month with the paused sessions added at the end.

*(Amended 2026-12-02, SRS DEC-122, [ADR 0028](0028-an-enrollment-owns-one-to-seven-weekly-times.md) D4: a month is four sessions per weekly time.)*

### D3 — Renewal: the grace stays open, and only an administrator closes

1. The grace stays open. The package is paused, its slots stay reserved, and the student can renew at any time. There
   are no extensions, no student requests and no timers; nothing closes by force, and no automatic close exists.
   *(Amended 2026-11-19, SRS DEC-92:)* the pause starts at the unpaid month's first session.
2. A paused package has no release, and its paused sessions never reach the attendance sweep as no-shows.
3. On renewal, the sessions that fell inside the pause are added at the end of the package, at the same weekly times;
   they move the final session, and with it the slot's release (FR-BOOK-10).
4. For the first **7 days** of a pause (a §3.14 setting, Q3) the teacher cannot ask to stop it. After them the teacher
   can raise a request to an administrator to stop the package because the student is late, with a reason; one open
   request at a time. The administrator decides. Approved, the package closes and all of its slots return to being
   available at once, which FR-BOOK-10 as amended allows.
5. A renewal while a stop request is open withdraws the request by itself, with one log line of ids and a reason that
   administrators can see; the teacher may raise a new one if the student is late again.
6. The student is reminded when an instalment is due; the teacher's screen shows that the student is late and since
   when; administrators see paused packages and stop requests oldest first, with how late the student is and the
   teacher's reason, decide each, and can reopen a closed package. Each automatic pause, and the withdrawal of a
   request, logs one line with ids and a reason.
7. A teacher who is suspended, banned or gone: a closed package offers no return and opens no case for an
   administrator; the app says the teacher is unavailable; sessions already paid and not taken stay under Phase 3's
   termination and remedy rules. *(Amended 2026-11-19, SRS DEC-92:)* «opens no case» means no return request; the
   compensation case of FR-DISPUTE-5 opens with DEC-85's amount.

### D4 — What stays open

**Returning after a close** is not decided (SRS OPEN-12). The owner is reviewing with their sheikh whether it is
realistic, and answers before 11/23, before the programme's Spec Kit cycle. Hanging on it: whether a teacher
reinstated later makes a return possible again, and the gateway's subscription being suspended rather than cancelled
when a package closes (a cancelled subscription cannot be resumed on the same instalments). D3.7 is worded to stand
whatever OPEN-12 decides.

*(Amended 2026-11-16, the owner's decision, SRS DEC-83:)* **closed: there is no return after a close.** A package closed by an administrator on the teacher's stop request frees its slots at once (D3.4); a student who wants to continue starts as a new student, with a new subscription and a new paid, never-refunded assessment (D1). The proposal of 2026-11-09 is dropped. Of what hung on it: a reinstated teacher makes no return possible, since there is none; and the gateway's subscription may be cancelled at a close. D3.6's reopening of a closed package by an administrator stays.

*(Amended 2026-12-01, the owner's decisions of 2026-11-30 and his answers of 2026-12-01 on B-FA's conflict check, SRS DEC-115 to DEC-118; `specs/006-programme/tasks.md` T024–T031:)* **the programme is each track's, and its assessment may be free.** Recitation joins it, paid in full, and a later recitation Package with the same Teacher starts with no assessment. An assessment may be free under a recorded per-track offer (`free_assessment_offers`, which also keeps the offer's period), booked with no gateway order; the programme then carries the rates in force, which every later order copies (R-511 read them from the assessment order, which a free or assessment-less programme lacks). The assessment is money only, never one of the offer's sessions; by months the fee is deducted. The assessment may be postponed once per party, and redone once when both agree it did not happen. The decisions above are otherwise unchanged; the SRS rows as amended govern. No platform-paid amount (the owner, 2026-11-30 night).

## Consequences

- No code before the programme's own Spec Kit cycle on 11/23 (R-PROC-1); the build runs 11/24 to 11/30, and nothing of
  it may slide past 12/6 into Phase 6 (R-PROC-6; `PLAN.md`, «The road to the store»).
- The cycle writes what the build needs from this ADR: the order's kind and FR-375 in `specs/003-booking/spec.md`, the
  offer's count and length beside FR-312, the pause, the stop request and the reminders in the ERD and the
  programme's data model, and the two new settings (48 hours, 7 days) in the seed.
- The session code already reads the number and length of sessions from the enrollment's snapshot and assumes no
  one-time generation (FR-424 of `specs/004-sessions/spec.md`), which D2 and D3 rely on.
- ADR 0007 D1 and R-MONEY-6 are unchanged by this ADR. The commission (T104) and the share released per session (T105)
  conflict with them, and their ADR is written before 11/24, after the commission decision of 11/16 and the gateway's
  written answer; without that written answer T105 is not built in 11/24 to 11/30 (the notes under T104 and T105).

## Documents amended

`docs/SRS.md` (the amendment of 2026-11-10, §3.5.1, FR-BOOK-3, FR-BOOK-4, FR-BOOK-10, FR-PAYG-19, §3.14, DEC-63,
OPEN-12), `PLAN.md` («The road to the store»; «After the MVP»). In the programme's cycle (11/23):
`specs/003-booking/spec.md` (FR-312, FR-375), `docs/ERD.md`, the programme's own `specs/` folder.
