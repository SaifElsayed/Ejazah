# Feature Specification: The ijazah programme — the assessment and prepaid monthly instalments

> **Amended 2026-11-21 (the owner's decisions on the full-codebase review; SRS DEC-100 and DEC-92 as amended; PLAN.md).** The programme ships in the first release, built before the design week and the store's preparation, its screens on today's design. The lines below that say «beside the design week», «the screens after it, on the new design» or «merged by 12/4, else v1.1» are replaced by this; the fallback to v1.1 is removed.

> **Amended 2026-12-01 (the owner's decisions of 2026-11-30 and his answers of 2026-12-01 on B-FA's conflict check; SRS DEC-115 to DEC-118; ADR 0024 amended; `tasks.md` T024–T031).** The programme is each track's: recitation joins it behind its own switch, paid in full, its renewal following the teacher's renewal switch, and a later package with the same teacher needs no assessment. Per track an administrator may run a free assessment offer; a free assessment is booked with no gateway order, confirms the enrollment (the chat opens) and pays the teacher nothing. The assessment is money only, never one of the offer's sessions; by months the fee is deducted. The assessment may be postponed once per party and redone once when both agree it did not happen. The lines below that say the programme is the ijazah track's only, that a recitation package is bought as today, that by months the fee is not deducted, or that the half counts the assessment, are amended by User Stories 7 to 9 and FR-735 to FR-761.

**Feature Branch**: `Ejazah_app/003-booking/T108` (the cycle, `specs/003-booking/tasks.md` T108); the programme's batches then run as `Ejazah_app/006-programme/<task ids>`

**Created**: 2026-11-19

**Status**: Clarified (2026-11-19)

**Input**: User description: "The programme of ADR 0024 as amended by DEC-83 and DEC-92: the assessment and the ijazah-track programme paid by prepaid monthly instalments (SRS §3.5.1 FR-BOOK-13..19, FR-PAYG-19 as amended, §3.14 programme rows, DEC-63, DEC-80, DEC-81, DEC-83, DEC-85, DEC-86, DEC-90, DEC-92; ADR 0024; ADR 0025 D2, D6). specs/003-booking/tasks.md T108."

## Overview

**Objective, from SRS §3.5.1 and DEC-92.** Let a student join a teacher's ijazah track through a paid assessment,
receive one offer sized to them, and pay for it in full or month by month in advance, so that no session is ever held
unpaid and nothing closes by force.

Today a student buys a package from the catalogue in one order and all of its sessions are generated at once (Phase 2).
On the ijazah track that changes:
- The student first books and pays an **assessment session**; its fee is never refunded, except on a teacher's dropout
  (DEC-85).
- After it, the teacher sets the student's level, readiness, the programme's expected length and the number of
  sessions, and sends **one offer with one total price**.
- The student has **48 hours** to cancel or to pay: either the rest in full, or the **first month**, which saves their
  card.
- Each later month falls due **right after the paid month's last session**. A saved card is charged then,
  automatically. A student without one (a wallet, another method) renews by hand, and may do so from **3 days** before.
- A failed charge is shown to the student with «pay now» and «change card». It is retried on a soft decline only, at
  most **4 times** (1, 3, 5 and 7 days after the failure), and never on a hard decline.
- A month still unpaid at its **first session** pauses the package. Its sessions do not open, the slots stay reserved,
  the teacher sees «late since», and after **7 days** the teacher may ask an administrator to stop it. A late renewal
  pays the full month, and the sessions missed in the pause are added at the end.
- The money follows Phase 2's and track 2's rules unchanged. Each payment is an ordinary gateway order carrying the
  split. The teacher's share is **70 %** of each order, held at the gateway. Releases:
  - the assessment's share on its own only when the student does not continue, after the 48 hours and its
    **72-hour** dispute window; when the student continues, the assessment is the package's first session;
  - **25 %** of the teacher's share of the programme's whole price (in full: the offer's total; by months: the total and the fee), the assessment included, at half the sessions delivered (the
    assessment counted);
  - the rest at the end, or at a close as DEC-81 lists.
  > *(Amended 2026-12-01, DEC-117.)* The assessment is money only, never one of the offer's sessions: the 25 % is of the
  > teacher's share of the offer's total in both plans (10,000 → 1,750), the half counts the offer's sessions only
  > (40 → 20), and a free assessment pays the teacher nothing (FR-746 to FR-751).

**Scope boundary.** The programme is the **ijazah track's** (DEC-92): every ijazah-track package starts with the
assessment. A recitation package is bought exactly as today.
> *(Amended 2026-12-01, DEC-116.)* The programme is each track's: while `recitation_programme_enabled` is on, a
> recitation package is a programme too, paid in full only (FR-752 to FR-754, FR-761).
- This specification delivers:
  - the assessment (FR-BOOK-13);
  - the offer (FR-BOOK-14);
  - the 48 hours (FR-BOOK-15);
  - in full or monthly, prepaid (FR-BOOK-16 as amended by DEC-92);
  - the pause (FR-BOOK-17 as amended);
  - the stop request (FR-BOOK-18);
  - the reminders and the administrators' view (FR-BOOK-19 as amended);
  - the order's kind (FR-PAYG-19 as amended; `003 spec.md` FR-312 and FR-375 as amended);
  - the releases and refunds of the programme's orders (DEC-81, DEC-85; ADR 0025 D2, D4, D6).
- It moves no money in code. Every refund and every release is executed by an administrator in the gateway's dashboard
  (DEC-82, DEC-81). The automatic charge is the one payment the platform starts. It is the student's own monthly
  payment, made with their consent, as an ordinary order.

**When** (DEC-92, Q-1): this cycle on 2026-11-19. The server code beside the design week (11/21–11/25). The screens
after it, on the new design. Everything merged by 2026-12-04, or it moves to v1.1; until then an ijazah package is sold
as today (one order, 25 % at half; `003 tasks.md` T105's B-M2 note).

**Given, not re-specified.**
- Phase 2: the catalogue, the package editor, holds, checkout, the signed webhook and the confirm-enrollment step
  (FR-PAYG-19).
- Track 2:
  - the commission and the share kept on each order (T104, DEC-80);
  - the payee split per order (T101);
  - partial refunds (T102, DEC-82);
  - the release list, «مستحقاتي» and «تحويلات المعلمين» with the mark and its undo (T105, DEC-81, DEC-89);
  - what a closed enrollment refunds (T110, DEC-85, DEC-86, DEC-91);
  - make-up only (T111, DEC-84);
  - the postponement (T112, DEC-86, DEC-90);
  - the payment mode (T109, DEC-87).
- Phase 3: sessions, attendance, compensation cases, the live channel.
- Phase 4: push for DEC-70's kinds, among them the payment's result.

**Provenance.** Every requirement traces to SRS §3.5.1, FR-PAYG-19, §3.14, DEC-63, DEC-80 to DEC-94, ADR 0024 as
amended, ADR 0025, the owner's words (`ejazah-tools\track2\owner-words.md`), or B-M4's conflict check. Requirements come
from the SRS, never from the design boards.

**Numbering.** Phase 4's requirements run to FR-631 and its criteria to SC-609. This specification numbers from FR-701
and SC-701.

## Clarifications

### Session 2026-11-19

The owner's answers, relayed by the review session and recorded as SRS DEC-93. The worked example throughout is
40 sessions at 250 EGP = 10,000 EGP, with the assessment fee written F.

- Q: What does an ijazah-track package publish before the offer, and who sets the assessment fee? → A: The owner's own
  model: «سعر الاختبار ثابت ملهوش علاقة بالمعلم احنا اللي بنحدده وسعر ال 45 و ال 60 والنص ساعة هو اللي بيحدده … بتبقى في
  الرينج ده».
  - The assessment fee is one platform-wide amount, an Administrator's §3.14 setting; the teacher does not set it.
  - The teacher's ijazah-track package sets a price per session for each of 30, 45 and 60 minutes.
  - Before booking, the student sees the teacher's per-session range (e.g. «250 – 400 للحصة»).
  - The offer picks the length and the count (FR-BOOK-14 as written; on who picks the length: «خليها زي ما هي»), and the
    total is the count × that length's price, so it is always inside the range.
  - DEC-88's average stays per length, beside each of the three prices (FR-701, FR-704, FR-705).
- Q: Is the assessment fee deducted when paying in full or by months? → A: (a) Deducted when paying in full
  (F + (10,000 − F) = 10,000), not when paying by months (F + 10 × 1,000 = 10,000 + F). «Costs a little more» is the
  fee (FR-711).
- Q: What is «a month»? → A: (a) 4 consecutive sessions of the weekly time, a fixed amount (4 × 250 = 1,000); the last
  month takes the remainder (42 sessions = 10 × 1,000 + a last month of 2 sessions, 500) (FR-711).
- Q: What is the base of the 25 % released at half? → A: (a) The offer's total, the assessment excluded:
  25 % × 70 % × 10,000 = 1,750, the same in full or by months, capped at what is held. The assessment's share is
  released on its own after its 72 hours (FR-728). *(Superseded by the owner's re-answer below, DEC-94.)*
- Q: An Administrator approves a teacher's refusal after the assessment: the fee? → A: (a) Kept: the assessment was
  delivered (FR-BOOK-13), and its teacher share (70 % of F) is released after its 72 hours (FR-709). *(The timing restated by DEC-94: at the decision, once session 1's 72 hours
  have passed.)*
- Assumption approved (A-1): the assessment session's own length is an Administrator's §3.14 setting beside the fee,
  default 30 minutes, the shortest weekly time a teacher can publish, so it fits any of them (FR-701).
- Assumption approved (A-2 (a)): the offer may pick only a length that fits inside the reserved weekly time (60 → 30, 45
  or 60; 45 → 30 or 45; 30 → 30), each session from the time's start; the reservation, the overlap refusals and the
  release stay as built (FR-705).
- Q (the owner's re-answer, recorded as SRS DEC-94; it replaces the Q-C4 answer above and the 11/17 rule N3 (a)): when
  is the teacher paid for the assessment? → A: «المعلم مبياخدش فلوس جلسة الاختبار الا في حالة واحدة لو العرض اترفض من
  الطالب ومكملش … انما لو هيكمل ودفع هو بالنسباله كانها من ضمن الباقة … وحساب النص بيتحسب من ضمنه حصة الاختبار», and
  «Approve» on the reading and on the refusal case.
  - **The student does not continue** (declines, does not pay within the 48 hours, or an Administrator approves the
    teacher's refusal): the assessment's order is released as any order, 350 of a 500 fee, once the 48 hours have
    ended and its 72 hours have passed with no case open. The fee is never refunded.
  - **The student continues:** the assessment is the package's first session. Its share is held with the package,
    the half counts it (40 + 1 = 41, so the half falls at 21), and the 25 % is taken on the share of the programme's whole price (in full: the offer's total; by months: the total and the fee)
    (1,750 in full, 1,837.50 by months), capped at what is held (FR-703, FR-709, FR-728).
- Q (2026-11-19, the owner's answers, «Approve all», DEC-94): when do the 48 hours start, and how long does the teacher
  have to send the offer? → A:
  - The 48 hours start when the offer is sent («ال 48 ساعة دي بتبدأ من وقت عرض الباقة»); the first regular session is
    the first weekly occurrence after them (FR-706, FR-707).
  - The teacher sends the offer within 24 hours of the delivered assessment, an Administrator setting. With none by
    then, it becomes an Administrator item and never lapses on its own (FR-706a).
  - The fee is seeded 0 = unset; no programme package is published until an Administrator sets it (FR-704).
  - The existing ijazah-track packages (test data) are deactivated when `programme_enabled` is turned on, not by the
    migration; their enrollments are untouched.
- Settled by the review session on recorded precedents (DEC-94):
  - A teacher suspended, banned or gone is handled as today (FR-SESS-16): a suspension pauses (no due, no charge, no retry, no pause; the card deleted); a ban, a departure or an Administrator's end of a suspended programme ends it, with DEC-85's full refund; a restore after a
    suspension on a programme is deferred (FR-729).
  - The switch `programme_enabled`, off by default, turned on when the programme's screens land, keeps ijazah packages
    sold as today until then (DEC-92's 12/4 fallback).
  - The student's own weekly time is protected: a booking overlapping it is refused (FR-701).
  - FR-PROFILE-8 is amended for the programme (A-2 (a)'s consequence).
  - «4 sessions a month» is a definition.
- Not given by the owner, written as an assumption: the assessment fee's amount. The §3.14 row has no default; an
  ijazah-track package cannot be published until an Administrator sets it (FR-704).

## User Scenarios & Testing _(mandatory)_

### User Story 1 - A student books and pays an assessment (Priority: P1)

A student opens an ijazah-track teacher's profile, chooses the assessment at one of the teacher's weekly times, and pays
its fee through today's checkout. The weekly time is held, then reserved for the programme.

**Why this priority**: Every ijazah programme starts here (FR-BOOK-13); nothing else can be tested without it.

**Independent Test**: With a seeded ijazah-track package, book and pay the assessment; one paid order of kind
«assessment» exists; one session is generated; the weekly time is no longer offered to others.

**Acceptance Scenarios**:

1. **Given** an ijazah-track package and the assessment fee set by an Administrator, **When** the student pays it, **Then** one order of kind
   «assessment» is paid with its 70 % share kept, one assessment session exists at the chosen weekly time, and the
   time is reserved for this enrollment.
2. **Given** a recitation package, **When** the student buys it, **Then** nothing changes from today: one order, every
   session generated, no assessment.
3. **Given** a paid assessment and a student who does not continue, **When** it closes (or the 48 hours end, where an offer was sent, whichever is later) and the session's
   72 hours have passed with no case open, **Then** its share (70 % of the fee) is listed as a release due; **Given** a
   student who continues, **Then** no assessment release is listed: its share is held with the package (DEC-94).
4. **Given** a teacher's three prices (30: 250, 45: 320, 60: 400), **When** the student opens the profile, **Then** they
   see the assessment's fee and «250 – 400 للحصة» before booking.

---

### User Story 2 - The teacher makes one offer; the student pays within 48 hours (Priority: P1)

After the assessment, the teacher records the student's level, readiness and the programme's expected length, and
sends one offer: the number of sessions and one total price. The student has 48 hours to cancel or pay the rest in full
or the first month.

**Why this priority**: The offer is what the student buys (FR-BOOK-14, FR-BOOK-15).

**Independent Test**: Make an offer of 40 sessions; pay the first month within 48 hours; the first regular session is the
first weekly occurrence after the 48 hours; the month's 4 sessions exist; the card is saved.

**Acceptance Scenarios**:

1. **Given** a delivered assessment, **When** the teacher sends the offer, **Then** its count and length are frozen and
   the student sees one total price, a session's price derived from it.
2. **Given** an offer, **When** the student pays the rest in full within 48 hours, **Then** every regular session is
   generated from the first weekly occurrence after the 48 hours end, even when the student paid on the first day.
3. **Given** an offer, **When** the student pays the first month by card within 48 hours, **Then** that month's sessions
   are generated, the card is saved with the student's consent to the automatic charge, and later months are not.
4. **Given** an offer, **When** the student cancels or 48 hours pass unpaid, **Then** the reserved weekly time is offered
   to anyone again, and the assessment fee is kept (FR-BOOK-13); in live mode with the teacher's payout account
   unverified when the 48 hours end, an Administrator item instead (FR-706b).
5. **Given** an assessment, **When** the teacher does not want to continue with the student, **Then** they cannot
   refuse alone: they send an administrator a reason, and the administrator decides.
   > *(Amended 2026-11-23, SRS DEC-112, the owner: «لا متخليش في زر رفض الطلب في التصميم / لازم بقى يخش يكلم الدعم
   > من الاعدادات ومش هنوضحله ده».)* The teacher's app has no refusal request: the teacher tells support, reached from
   > the settings, and sends no offer; the app does not explain this. At `offer_due_at` the `no_offer` item opens, and
   > the administrator's approval is the refusal (`assessment_refused`, the fee kept, the weekly time freed), with the
   > reason the administrator records from what the teacher sent to support (FR-709, FR-727).

---

### User Story 3 - Each month is renewed in advance, automatically or by hand (Priority: P1)

When a paid month's last session ends, the next month falls due. A saved card is charged at once. A student without one
renews by hand, from 3 days before. A failed charge is shown with «pay now» and «change card» and retried on a soft
decline.

**Why this priority**: The owner's rule: no session is ever held unpaid («مفيش ميزة تبدا من غير دفع»).

**Independent Test**: On the payment stand-in, run three months: one charged automatically, one declined softly then
paid on the first retry, one declined hard and paid by hand; each month has exactly one paid order and its sessions.

**Acceptance Scenarios**:

1. **Given** a saved card, **When** the paid month's last session ends, **Then** one order of kind «instalment» for the
   next month is charged, and on its paid event that month's sessions open.
2. **Given** a soft decline (e.g. insufficient funds), **When** the charge fails, **Then** the student is told
   (`payment_failed` push and on screen) with «pay now» and «change card», and it is retried 1, 3, 5 and 7 days after
   the failure, at most 4 times, then only by hand.
3. **Given** a hard decline (a stolen card, a closed account), **When** the charge fails, **Then** it is never retried;
   the student pays by hand or changes the card.
4. **Given** a student without a saved card, **When** 3 days remain before the paid month's end, **Then** «renew now»
   appears; a card holder is charged automatically instead, and sees «pay now» only after a failed charge, never while
   an automatic charge is pending.
5. **Given** a manual payment and an automatic retry landing for the same month, **When** both are paid, **Then** the
   second opens a compensation case (FR-PAYG-19), and an administrator refunds it in the gateway's dashboard.
6. **Given** a saved card, **When** the student turns the automatic renewal off, **Then** the card is deleted, no later
   month is charged automatically, and «renew now» appears from 3 days before each month's end (DEC-95).

---

### User Story 4 - An unpaid month pauses the package; a teacher may ask to stop it (Priority: P1)

A month still unpaid when its first session starts pauses the package. Slots stay reserved, nothing closes by force, and
the student can renew at any time. After 7 days the teacher may ask an administrator to stop it.

**Why this priority**: FR-BOOK-17 and FR-BOOK-18; the only way a programme ends early without a complaint.

**Independent Test**: Leave month 3 unpaid past its first session; the session is not held or evaluated; on day 8 the
teacher's request is accepted; a renewal withdraws it; an approved request closes the package and frees its slots.

**Acceptance Scenarios**:

1. **Given** month n unpaid, **When** its first session's start arrives, **Then** the package is paused, the session is
   not opened and never evaluated as a no-show, the teacher sees «late since», and one log line records the pause.
2. **Given** a pause of fewer than 7 days, **When** the teacher asks to stop, **Then** it is refused; after 7 days, with a
   mandatory reason, one open request per package, it reaches the administrators.
3. **Given** a paused package, **When** the student renews late, **Then** they pay the full month, the sessions missed in
   the pause are added at the end at the same weekly time, the final session and the slot's release move with them, and
   an open stop request is withdrawn with one log line.
4. **Given** an approved stop request, **When** the package closes, **Then** all of its slots are free at once, the saved
   card is deleted, and the teacher's held share of the months paid is released after the last delivered session's
   72-hour window with no case open.

---

### User Story 5 - The programme's money is released and refunded by the existing rules (Priority: P1)

Every order of the programme carries the rate (70 %) and the 25 % the programme started with. The releases and the
compensation amounts follow DEC-81 and DEC-85.

**Why this priority**: Money rules are the owner's firmest (ADR 0025); a wrong release cannot be taken back in code.

**Independent Test**: For a 10,000 EGP offer at 250 a session, paid monthly with a 500 fee: no assessment release;
1,837.50 (25 % × 70 % × 10,500) once the assessment and 20 sessions are delivered (21 of 41), capped at what is held; the rest at the end; on a teacher's dropout the case shows
every order's whole gross.

**Acceptance Scenarios**:

1. **Given** a programme started at 70 % and 25 %, **When** an administrator later sets 65 % or 30 %, **Then** every later
   order of this programme still carries 70 % and 25 %.
2. **Given** half the sessions delivered with no case open, **When** the 72 hours after the session that reached half have
   passed, **Then** 25 % of the teacher's share of the programme's whole price (in full: the offer's total; by months: the total and the fee) is due,
   capped at what the gateway holds of the orders paid by then; the half counts the assessment (DEC-94).
3. **Given** a teacher's dropout on the programme, **When** the case opens, **Then** it shows all the money paid back,
   the assessment fee included (DEC-85); a teacher's ban or departure, or an Administrator's end of a suspended
   programme, opens this case too, while a suspension only pauses (DEC-92, DEC-94).
4. **Given** a close on a complaint against the student, or a ban, **When** the case opens, **Then** DEC-86's and
   DEC-91's amounts apply as for any package.

---

### User Story 6 - Administrators see and decide what waits on them (Priority: P2)

Administrators see paused packages and stop requests, oldest first, with how late the student is and the teacher's
reason, and decide each. They see a teacher's request to refuse a student after the assessment. They can reopen a closed
package.

> *(Amended 2026-11-23, SRS DEC-112.)* There is no teacher's request to refuse: administrators see the `no_offer` item
> instead, and beside it the reason they record when deciding it (FR-709, FR-727).

**Why this priority**: FR-BOOK-19 and the owner's admin-control rule; no student flow depends on it.

**Independent Test**: Create two paused packages and a stop request; the list is ordered oldest first; approving closes,
declining keeps the pause; a reopen restores the package as paused, awaiting payment.

**Acceptance Scenarios**:

1. **Given** paused packages and stop requests, **When** an administrator opens the queue, **Then** they are oldest
   first, each with how late and the teacher's reason; each decision is audited.
2. **Given** a closed package, **When** an administrator reopens it, **Then** it is paused awaiting the student's payment
   by hand (the card was deleted at the close).

---

### User Story 7 - A student books a free assessment under the track's offer (Priority: P1)

*(Added 2026-12-01, SRS DEC-115, DEC-117.)* An administrator turns a track's free offer on in three steps, choosing its
period. A student whose allowance permits books the assessment free: no payment screen, the enrollment confirmed, the
chat open. When free is not available, the student pays as in User Story 1.

**Why this priority**: The owner's first item of track 2 (plan-3 points 1–16); every later rule of the free assessment
rests on it.

**Independent Test**: Turn the recitation offer on (count 1, «كل طالب ليه 7 أيام من وقت ما يسجّل»); a student books free;
no `payments` row and no gateway call exist; the chat accepts a message; a second free booking is refused.

**Acceptance Scenarios**:

1. **Given** no fee set on the track, **When** an administrator turns the offer on, **Then** it is refused
   `assessment_fee_unset`.
2. **Given** an open offer with count 1 and a student with none counted, **When** the student books free, **Then** the
   enrollment is confirmed with no order, the programme is `free` with the offer's id, the status line disappears, and
   both parties can send a chat message.
3. **Given** the same student, **When** they book free again, **Then** it is refused `free_used_up` and the pay option is
   offered.
4. **Given** a daily cap of 1 already used today, **When** another student books free, **Then** it is refused
   `free_cap_today` and the student reads «الفرص المجانية خلصت النهارده، حاول بكرة بدري».
5. **Given** a free assessment the teacher cancels, **When** it is cancelled, **Then** the count returns; **Given** one
   the student misses, **Then** it stays counted.
6. **Given** a free assessment and a continuing student, **When** the teacher's offer is 9,500, **Then** the student
   pays 9,500 and the teacher's share is 6,650; not continuing, **Then** nothing is released to anyone.
7. **Given** an open offer, **When** an administrator turns it off in three steps, **Then** the line disappears for
   every student and the next assessment is paid.

---

### User Story 8 - Recitation is a programme, renewed by the teacher's switch (Priority: P1)

*(Added 2026-12-01, SRS DEC-116.)* While the recitation switch is on, a recitation package is a programme: three
per-session prices, the assessment first, the offer paid in full. At the package's end the renewal is shown only while
the teacher's renewal switch is on; a later package with the same teacher needs no assessment.

**Why this priority**: The owner's recitation items (plan-3 points 20–22, the night items 5 and 6).

**Independent Test**: Turn the recitation switch on; old recitation packages are inactive; a recitation offer refuses
`monthly`; a teacher's dropout after 5 of 12 sessions at 200 refunds 1,400; a late renewal turn-on at day 7 opens, at day
8 is refused.
> *(Note 2026-12-01, owner Q-m2 (a).)* The dropout refunds 1,225, not 1,400 (FR-753's note).
> *(Note 2026-12-01, owner Q-m2 re-asked, SRS DEC-119.)* The teacher gets 0 of it; the platform keeps 1,175.
> *(Note 2026-12-02, T035, FR-765: a recitation offer is one month, at most 4 sessions.)* The example becomes 4 × 200,
> the fee 300, 2 taken: the student 250, the teacher 0, the platform 550 (FR-753's note).
> *(Note 2026-12-02, DEC-122: 4 per weekly time.)*

**Acceptance Scenarios**:

1. **Given** the switch turned on, **When** it saves, **Then** every old recitation package is inactive and one audit
   entry holds their count.
2. **Given** a recitation offer, **When** the student chooses months, **Then** it is refused; in full is accepted.
3. **Given** a package ending with the renewal switch on, **When** its last session settles, **Then** the renewal is
   shown at the package's price, 48 hours to pay, the weekly time held.
   *(Amended 2026-12-12, SRS DEC-133: superseded: the renewal opens when the month's last regular session ends, not
   when it settles with its make-ups (FR-754 as amended).)*
4. **Given** a package that ended with the switch off, **When** the teacher turns it on within 7 days and the weekly time
   is free, **Then** the renewal opens; with the time taken, **Then** `time_taken`; after 7 days, **Then**
   `late_open_passed`; the teacher sees each.
5. **Given** a student whose assessment this teacher held, **When** they book another of the teacher's recitation
   packages, **Then** no assessment: the enrollment is confirmed, the chat opens, the offer is due in 24 hours.

---

### User Story 9 - The assessment is postponed, or redone when it did not happen (Priority: P1)

*(Added 2026-12-01, SRS DEC-118.)* Each party may postpone the assessment once, with a reason, to a time within 7 days.
When a session did not happen, either party says so within 48 hours and the other agrees within 48 hours: the session is
redone, nothing counted, no money.

**Why this priority**: The night item 7 and `postpone-and-absence.pdf` §2, approved by the owner.

**Independent Test**: Postpone an assessment once per party; the second is refused; a claim agreed makes the session
read «ماتمّتش (باتفاق الطرفين)» and offers a make-up; the teacher absent twice lets the student request a refund.

**Acceptance Scenarios**:

1. **Given** an assessment more than 12 hours away, **When** the student postpones it with a reason, **Then** the
   options are the teacher's make-up and free weekly times within 7 days; **When** the student postpones again, **Then**
   `assessment_postponed_once`.
   > *(Note 2026-12-02, PR #165's review, round 1, Major 2; SRS DEC-118's note, the owner's Q-s3 (b) of 2026-12-01;
   > FR-755's note.)* The postponed assessment's new time comes from the teacher's make-up times only, within the 7
   > days; the free weekly times are not offered.
   > *(Note 2026-12-23; SRS DEC-178; FR-755's note.)* After the booked start only, the 7 days counted from it.
2. **Given** the teacher's postponement and no suitable time, **When** the student taps «مفيش ميعاد مناسب», **Then** the
   programme closes `assessment_not_suitable`: paid, an `assessment_refund_request` case for the fee; free, the count
   returns.
3. **Given** a session's end 30 hours ago, **When** the student claims it did not happen and the teacher agrees, **Then**
   it is Cancelled-By-Agreement, shown «ماتمّتش (باتفاق الطرفين)» with the reason and the answer, a make-up is offered,
   and while the claim waited the offer's 24 hours waited.
4. **Given** the teacher absent at the assessment and at its make-up, **When** the student taps «اطلب استرجاع فلوسي»,
   **Then** an `assessment_refund_request` case opens with the fee.
> *(Note 2026-12-02, the owner, typed in B-FA's implementing session 2026-12-01: «خلي كل النصوص عربي», the app's and
> the panel's strings in Modern Standard Arabic.)* The labels quoted above now read «لم تتم (باتفاق الطرفين)» (was
> «ماتمّتش (باتفاق الطرفين)»), «لا يوجد موعد مناسب؟ تواصل مع المعلم ليضيف موعدًا» (was «مفيش ميعاد مناسب») and «اطلب
> استرداد المبلغ» (was «اطلب استرجاع فلوسي»). Code names stay.

---

### User Story 10 - A student books several weekly times and the teacher confirms them (Priority: P1)

*(Added 2026-12-02, SRS DEC-121, DEC-122; ADR 0028.)* With the assessment the student chooses one to the track's cap
(default 7) of the teacher's free regular weekly times, never two on one day in the teacher's zone; they are held from
the booking. The offer confirms them or removes some. A month is four sessions per weekly time, on both tracks.

**Why this priority**: The owner, 2026-12-01 («من ميعاد ل 7 مواعيد / مينفعش ميعادين في نفس اليوم / في دفعة لوحدها»)
and his answers of 2026-12-02 (`ejazah-tools\track2\b-mw\owner-decisions.md` §A, §B).

**Independent Test**: Book an assessment with three times (one same-day pair refused); the teacher removes one in the
offer and it is freed at once; the months and amounts follow 4 × N.

**Acceptance Scenarios**:

1. **Given** a teacher with free regular times on Sunday, Tuesday and Thursday, **When** the student books the
   assessment with all three, **Then** three holds of one group are placed and each time is refused to other students;
   the assessment is one session on the earliest chosen time after the lead.
2. **Given** two times on the same day in the teacher's zone, **When** the student books them, **Then**
   `CONFLICT` `weekly_times_same_day`, nothing written.
3. **Given** a teacher with free times on two distinct days, **When** the student asks for three, **Then** the sheet
   offers at most two and the server refuses `weekly_times_above_cap`.
4. **Given** the booking sheet, **When** it shows the choice, **Then** it says plainly that the times are held now and
   that the preferred length and session count are information the teacher confirms in the offer.
5. **Given** an ijazah offer of 40 sessions at 10,000 with the fee 500 (237.50 a session), **When** N = 2, **Then** 5
   months of 1,900; **When** N = 3, **Then** 2,850, 2,850, 2,850, 950.
6. **Given** three held times, **When** the teacher's offer removes one, **Then** it is freed at once; the offer never
   adds or swaps a time; a recitation offer carries at most 4 × N sessions.
7. **Given** the switch «تعدد المواعيد» off, **When** a booking asks for two times, **Then** `weekly_times_disabled`;
   running enrollments keep theirs.

---

### User Story 11 - Times are swapped in a subscription, and changed for the next month (Priority: P1)

*(Added 2026-12-02, SRS DEC-123 to DEC-126.)* During a subscription a time is only swapped, by a request the other
party accepts, inside each session's own month. At a recitation renewal the student may remove a time alone, or ask to
add or swap one. One open request per enrollment, limited per party.

**Why this priority**: The owner's answers of 2026-12-02 (`owner-decisions.md` §C, §D, §E), «لازم الحتة دي فيها تركيز
شديد».

**Independent Test**: A swap accepted applies 24 hours later inside each block of the fixed month; the count never
changes; the next-month removal and an add request; the request limit and its wait.

**Acceptance Scenarios**:

1. **Given** a month running the 1st to the 28th and a Tuesday swapped for a Thursday, **When** the swap applies,
   **Then** the Tuesday 25th moves to Thursday 26th; swapped for a Sunday, it moves to Sunday 23rd, never 30th.
2. **Given** a swap accepted on Wednesday with the old session on Thursday and the new day Monday already past in that
   block, **When** it applies, **Then** that block keeps Thursday and the swap starts from the next block.
3. **Given** any swap, **When** it applies, **Then** the session count is the same, every date is inside its month, no
   two sessions share a day, and the old time stays held until the last session still on it ends.
4. **Given** a request open for 48 hours with no answer, **When** the window ends, **Then** it closes as refused and the
   proposed time is freed; a suspension pauses the window, which restarts in full on the restore.
5. **Given** a party with 2 counted requests, **When** it sends a third within 7 days of the second, **Then** it is
   refused and the button reads «يمكنك إرسال طلب جديد بعد [التاريخ]»; within the first 10 minutes an edit or a
   withdrawal is not counted.
6. **Given** a recitation enrollment in its last 7 days with its renewal switch on, **When** the student removes a time,
   **Then** no request is made, the teacher sees «قلّل الطالب مواعيده للشهر القادم من [3] إلى [2]», and the time is
   freed when the next month is paid or the renewal lapses.
7. **Given** an add request still open when the renewal opens, **When** it opens, **Then** the request closes as refused
   and the renewal opens with the old times.
8. **Given** the recitation cap lowered to 2 and a student with 3 times who chose nothing, **When** the renewal opens,
   **Then** the first 2 times in week order from Saturday renew and the third is freed (logged).
9. **Given** a teacher who deactivates a time a student holds, **When** the renewal opens, **Then** it opens on that
   time (FR-PROFILE-9 as amended).

---

### User Story 12 - The ijazah track is booked again with no assessment, and the assessment's notes stay with the pair (Priority: P1)

*(Added 2026-12-03, SRS DEC-127, DEC-128.)* A student who held an ijazah-track assessment with a teacher books a later
ijazah package with that teacher with no assessment, and pays its offer in full or by months. Every offer carries one
required field, «ملاحظات التقييم», in place of the level, the readiness and the expected length; the notes stay with the
student–teacher pair and are prefilled, editable, in an offer booked again.

**Why this priority**: The owner's decisions of 2026-12-03 (`ejazah-tools\track2\b-mw\owner-decisions.md` §I 46–48):
«لا عايزين زي التلاوة»; «عايز حاجات تفيده لما يحب ياخد معاه تاني فيفتكره منها ميضطرش يعمل جلسة تقييم».

**Independent Test**: After a delivered ijazah assessment and its offer, book an ijazah package again with the same
teacher; the teacher's offer shows the last notes prefilled; pay it by months and in full; turn the switch off and see
the refusal while the recitation path stays open.

**Acceptance Scenarios**:

1. **Given** a student whose ijazah-track assessment with a teacher was delivered, **When** the student books another
   ijazah package with that teacher, **Then** the enrollment is confirmed with no order and no gateway call, the
   programme is `assessment_kind = 'none'` at `awaiting_offer` with no session 1, the teacher's 24 hours run from the
   booking, and the chat is open.
2. **Given** a student whose only delivered assessment with the teacher was on recitation, **When** the student books an
   ijazah package with that teacher again, **Then** `CONFLICT` `assessment_needed`, nothing written.
3. **Given** an ijazah offer booked again of 40 sessions at 250 = 10,000 EGP with N = 2, **When** the student pays by
   months, **Then** ⌈40 ÷ 8⌉ = 5 months of 2,000 each, no fee deducted; **When** the student pays in full, **Then**
   10,000.
4. **Given** `ijazah_book_again_enabled` off, **When** the student opens the teacher's ijazah package, **Then** the
   phone hides «احجز مجددًا» and the server refuses a booking again `CONFLICT` `feature_off`, nothing written; one
   booked before goes on and is paid. **Given** `book_again_enabled` off and `ijazah_book_again_enabled` on, **Then**
   the ijazah path stays open, and the reverse.
5. **Given** the teacher's offer form, **When** it is sent with empty notes, blank notes or notes above 1,000
   characters, **Then** `VALIDATION_FAILED`, nothing written; the field shows its track's hint and «تظهر هذه الملاحظات
   للطالب.».
6. **Given** an earlier offer of the pair on the same track with notes, **When** the teacher opens the offer of a
   package booked again, **Then** the last notes of that track are prefilled and editable; the sent text is the new
   programme's notes and the earlier programme's notes are unchanged. **Given** the pair's latest notes are on the
   other track, **Then** only the same track's last notes are prefilled (§I 51).
   *(Amended 2026-12-12, SRS DEC-140: superseded: the notes are the pair's one text on the track, edited by the teacher
   at any time, and the offer booked again prefills them (FR-796 as amended, FR-801).)*
7. **Given** an offer sent, **When** the student opens it and an administrator opens the programme, **Then** both see
   the notes; another teacher or another student is refused as today (both gender directions).
8. **Given** a programme written before T046 with a level, a readiness and an expected length, **When** the migration
   runs, **Then** its notes hold the three texts joined by a line break, in that order, and no row is deleted.

---

### Edge Cases

- A session of a paid month postponed (DEC-86, DEC-90) or made up (DEC-84) belongs to its original month: it is paid,
  wherever it lands, and needs no new payment.
- The paid month's last session, for the next month's due time, is the latest end among that month's sessions,
  make-ups and postponed sessions placed later included (research R-507).
- A teacher's no-show at the assessment: remedied by a make-up only (DEC-84); the fee is not refunded.
- A teacher suspended during a pause: the programme stays paused, the card deleted; banned or gone, the programme ends and
  the compensation case of FR-DISPUTE-5 opens (DEC-92, DEC-94); no return.
- A student who wants to continue after a close starts as a new student, with a new assessment (DEC-83).
- A refund recorded for an instalment: the order's refunded total moves as T102 records it; the share released stays.
- The card expires between months: the charge fails as a hard decline, and the student pays by hand or changes the card.
- The automatic charge is unavailable in an environment (the gateway's written answers pending): every month is renewed
  by hand there, under the same deadline.
- Two ijazah programmes of one student with two teachers: each has its own months, card consent and pauses.

## Requirements _(mandatory)_

### Functional Requirements

**The assessment**

- **FR-701**: Every ijazah-track package MUST start with an assessment session paid as its own gateway order of kind
  «assessment», through today's checkout and hold; a recitation package MUST be bought as today (DEC-92, FR-BOOK-13).
  The assessment MAY be booked on any of the teacher's weekly times at least as long as it (FR-PROFILE-8 as amended by
  DEC-94). A student's booking of another package MUST be refused on a weekly time overlapping their active
  programme's, an active programme being one `awaiting_offer`, `offered`, `active` or `paused` (DEC-94); a make-up or a
  postponement of another enrollment is never placed on that time. The setting `programme_enabled` gates only new
  programme packages and new assessments: while it is off, an ijazah-track package is sold as today (DEC-92's
  fallback); turning it off again stops no running programme and reactivates no old package.
  > *(2026-11-22, SRS DEC-110, the owner's Q-3 (a)(a) on B-P1's conflict check.)* While the switch is on, reactivating
  > an old-style ijazah package is refused with a named code; the switch's deactivation is its own audit entry with the
  > count.
  > *(Amended 2026-12-01, DEC-115, DEC-116.)* The programme is each track's, behind its own switch; the assessment MAY
  > be booked free under the track's open offer, with no gateway order (FR-738 to FR-745); a recitation package is a
  > programme while `recitation_programme_enabled` is on (FR-752).
  *(Amended 2026-12-15, SRS DEC-147: an assessment, paid or free, is booked only with a payable pricing country, FR-805.)*
- **FR-702**: The assessment's fee MUST NOT be refunded, except as part of an ijazah teacher's dropout (DEC-85); its
  order MUST carry the rate in force (70 % by default) and the 25 % in force, which become the programme's for every
  later order (ADR 0025 D6, Q6).
- **FR-703**: The assessment's teacher share MUST be listed as a release due on its own only when the student does not
  continue (the offer declined or unpaid within the 48 hours, or an approved refusal), at the close, or at the end of the 48 hours where an offer was sent, whichever is later, once
  its session's dispute window (72 h) has passed with no case open. When the student continues, the assessment is the
  package's first session and its share is held with the package (DEC-94).
  > *(Note 2026-11-23, PR #158's review, round 1, Follow-up 1 (a), the owner: «صلح ومتابعة أ».)* The share is listed
  > only where the assessment was held: session 1, or its make-up, settled `done` or `student_no_show`. Where it was
  > never held (an approved refusal after the teacher's no-show whose remedy lapsed), nothing is released to the
  > teacher; the fee is left to the administrator's compensation case (fee 500 EGP: the teacher's 350 not owed).
  > *(Amended 2026-12-01, DEC-117.)* The share is `assessment_teacher_share_percent` of the fee, copied to the programme
  > at its start; a free assessment holds and releases nothing; continued, the assessment is money within the package's
  > price, never one of its sessions (FR-749 to FR-751).
  *(Amended 2026-12-17, the owner's V9; `006:` T071: while a programme paid by months has months still unpaid, its last release has no date: «عند اكتمال البرنامج».)*
- **FR-704**: The assessment's fee MUST be one platform-wide amount and its session length one length, both §3.14
  settings an Administrator sets (the length 30 minutes by default; the fee with no default). An ijazah-track package
  MUST NOT be published while the fee is unset. The teacher's ijazah-track package MUST set a price per session for
  each of 30, 45 and 60 minutes; the catalogue MUST show the student the assessment's fee and the teacher's
  per-session range (lowest to highest of the three) before booking (DEC-93).
  > *(Amended 2026-12-01, DEC-116.)* The fee and the length are per track: the two existing settings are the ijazah
  > track's, and the recitation track has its own (§3.14).
  *(Amended 2026-12-15, SRS DEC-148: the fees are typed in US dollars and the student reads their own currency, FR-804, FR-807.)*
  *(Amended 2026-12-24, SRS DEC-204: each track has two fees, for a student in Egypt and for one in any other country, by the country the booking is priced in; the fee is unset while either of the two is. `006:` T085.)*
- **FR-704a**: The package editor's average price (DEC-88) MUST be shown per length on the ijazah track, beside each of
  the three prices, over the other teachers' ijazah-track prices for that length.
  *(Amended 2026-12-15, SRS DEC-148: the prices and the average are in US dollars, with the equivalent in the teacher's own currency, FR-804.)*

**The offer and the 48 hours**

- **FR-705**: After the assessment session is delivered, the teacher MUST be able to send one offer recording the
  student's level, readiness, the programme's expected length, the session length and the number of sessions; the
  total MUST be the count × the teacher's price for that length at the offer, so it lies inside the range. The length
  MUST fit inside the reserved weekly time (60 → 30, 45 or 60; 45 → 30 or 45; 30 → 30), each session starting at the
  time's start. The count, the length and the total are frozen from then on (FR-BOOK-14, `003` FR-312 as amended, DEC-93).
  *(Amended 2026-12-17, SRS DEC-157; `006:` T068: the price is the one the package had at the booking, kept on the enrollment; a later change reaches later bookings. Was: «a later change of the teacher's prices reaches later offers only».)*
  > *(Note 2026-12-03, SRS DEC-128; FR-794 to FR-797.)* The level, the readiness and the expected length are replaced
  > by one required field, «ملاحظات التقييم», at most 1,000 characters, kept with the student–teacher pair.
  *(Amended 2026-12-12, SRS DEC-139, the owner's decisions of 2026-12-11 (notes items 50س and 50ع, «نسمح»): a length longer than a reserved weekly time is allowed where the time stretches (FR-799), and a time that cannot stretch may be swapped (FR-800) (`006:` T048). Was: the length fits inside the reserved weekly time.)*
  *(Amended 2026-12-15, SRS DEC-149: sending the offer also freezes the country, the currency, the rates and the discount, FR-808; the offer form shows the teacher their expected share in EGP, and not the student's country.)*
- **FR-706**: The package's weekly time MUST stay reserved from the assessment until the student cancels, or until
  48 hours (§3.14) after the offer is sent pass with the rest unpaid («ال 48 ساعة دي بتبدأ من وقت عرض الباقة», DEC-94);
  then it is offered to anyone again, and the fee is kept (FR-BOOK-15, research R-505).
  *(Amended 2026-12-23, SRS DEC-186; T080: the fee is kept, and comes off the next package the student books with the
  teacher on the track, FR-748.)*
  *(Amended 2026-12-24, SRS DEC-198; T081: the time to pay stands still while either party’s suspension is open, and
  the deadline moves by as long when the last one closes.)*
- **FR-706a**: The teacher MUST send the offer within 24 hours (§3.14) of the assessment session's end as delivered (a
  make-up of it moves them). With no offer by then, the programme MUST become an Administrator item, never lapse on its
  own, and the weekly time stays reserved; the Administrator decides a refusal (FR-709) or §3.14's offer hours more,
  counted from the decision (DEC-94, I-2 (a)). Until then a late offer is refused (`offer_due_passed`).
  > *(Amended 2026-12-23, SRS DEC-183, the owner: «انا شايف ان العرض يبقى وقت ارساله مفتوح … ويكون الطالب يقدر يشتكي على
  > تاخر العرض بزر يظهرله بعد 24 ساعة»; T079.)* The teacher's time is open: `programme_offer_limit_hours` is 0, and only a
  > limit above 0 refuses an offer (`offer_due_passed`). The teacher is asked for the offer as the assessment ends
  > (`programme_offer_requested`), and reminded once it is late (`programme_offer_hours`, 24; `programme_offer_late`). From
  > then the student MAY report it (`programme.reportLateOffer`): the `no_offer` item opens with the report and the teacher
  > is told again. With no report it opens by itself `programme_offer_quiet_days` (3 since 2026-12-24, SRS DEC-200; was 7) after the assessment, or at the limit
  > when that is sooner. An offer sent withdraws the item. An extension counts all three from the decision.
  > *(Amended 2026-12-24.)* The Administrator MUST NOT close the request while the paid assessment is under dispute
  > (`dispute_open`): the dispute is ruled first. The one exception: a case about the fee is already open, which holds the
  > fee and the teacher's share until it is decided. No offer is sent before the ruling (`assessment_not_delivered`).
- **FR-706b**: *(New 2026-11-21, SRS DEC-101; PR #153's review, round 4, follow-up 2.)* An offer past its 48 hours
  unpaid while, in live mode, the teacher's payout account is not verified at that instant MUST NOT lapse on its own:
  the programme becomes an Administrator item (`pay_blocked`, once per deadline) and the weekly time stays reserved.
  The Administrator decides the lapse (FR-706: the time freed, the fee kept) or §3.14's 48 hours more, counted from
  the decision. While the item is open nothing lapses on its own, also not once the account is verified: only the
  Administrator's decision ends it, or a close (the student's cancellation, a ban, a departure, a deletion), which
  withdraws the item. Meanwhile the student cannot pay, both parties' screens say the administration is deciding, and
  the assessment's share is not released (PR #155's review, round 1, Major 1, N3). In test mode, and with the
  account verified when the 48 hours end, FR-706 applies unchanged.
- **FR-707**: The first regular session MUST be the first weekly occurrence of the package's time after the 48 hours end,
  even when the student pays on the first day (FR-BOOK-15).
- **FR-708**: The student MUST be reminded on screen before the 48 hours end (rule 17; push for it is v1.1, DEC-70).
  > *(Amended 2026-11-25, SRS DEC-114, the owner's answer on B-P4's conflict check: «س5 ب».)* The reminder is a line
  > on the enrollment's card and page while the offer is unpaid, from `payBy` minus `programme_pay_reminder_hours`
  > (§3.14, default 24 since 2026-12-24, SRS DEC-200, was 12; 1 to 71); the server answers the instant (`payReminderFrom`). Example: the offer Monday 18:00,
  > `payBy` Wednesday 18:00, the line from Wednesday 06:00.
- **FR-709**: A teacher MUST NOT refuse a student on their own after the assessment; they MAY send an administrator a
  refusal request with a mandatory reason, and the administrator decides; an approved refusal ends the programme before
  any offer, freeing the time. The assessment fee is kept, and its teacher share is released at the decision, once
  session 1's 72 hours have passed with no case open (DEC-93, DEC-94).
  > *(Amended 2026-11-23, SRS DEC-112, the owner: «لا متخليش في زر رفض الطلب في التصميم / لازم بقى يخش يكلم الدعم من
  > الاعدادات ومش هنوضحله ده».)* The teacher MUST NOT have a refusal request in the app: `programme.request` takes
  > `stop` only (FR-723). A teacher who does not want to continue tells support, reached from the settings, and sends no
  > offer; the app does not explain this. The refusal is the `no_offer` item (FR-706a): at `offer_due_at` it opens, and
  > the administrator's approval is the refusal (`assessment_refused`, the fee kept, the weekly time freed at once, the
  > share as above). Deciding a `no_offer` item MUST carry the reason the teacher sent to support, as the administrator
  > records it (1–500, written on the item; a decision without it is refused) (FR-727). The `programme_request_kind`
  > value `refusal` stays in the database, unused (no migration).
  > *(Note 2026-11-23, PR #158's review, round 1, Follow-up 1 (a), the owner: «صلح ومتابعة أ».)* «The share as above»
  > holds only where the assessment was held (FR-703's note): an approved refusal after a session 1 never held (the
  > teacher's no-show, its remedy lapsed) releases nothing to the teacher. The student's cancellation (FR-706) comes
  > only after the assessment: `programme.cancel` is refused `assessment_not_settled` until session 1, or its
  > make-up, is `done` or `student_no_show` (FR-BOOK-15, «after the assessment»).

**Paying: in full or monthly, prepaid**
  > *(Amended 2026-12-23, SRS DEC-183; T079.)* Closed because no offer came, a held assessment pays the teacher nothing and its
  > fee is given back whole by an administrator (500 back to the student, 0 to the teacher, not 350). An assessment the
  > student missed stays as above: the fee kept, the share due. *(2026-12-24.)* Disputed after the close and ruled not
  > missed, the ruling opens the case that asks for the fee.

- **FR-710**: The student MUST be able to pay the rest in full or by months, within the 48 hours (FR-BOOK-16,
  DEC-92). Each payment MUST be an ordinary gateway order carrying the payee split (T101) and the programme's rate
  (FR-702), of kind «rest in full» or «instalment» for a numbered month.
  *(Amended 2026-12-15, SRS DEC-153: a rest of 0 is confirmed with no gateway call, in full only, FR-815.)*
- **FR-711**: A month MUST be 4 consecutive sessions of the weekly time, its amount 4 × the offer's session price; the
  last month takes the remainder (the sessions and the amount left). Paying in full MUST cost the offer's total less
  the assessment fee; paying by months MUST cost the offer's total, the fee not deducted (DEC-93).
  > *(Amended 2026-12-01, DEC-117.)* By months the fee is deducted too: `(total − fee) ÷ N` per session, 4 sessions a
  > month, the last month the exact remainder (10,000 − 500 with 40 sessions: 10 × 950; FR-748).
  *(Amended 2026-12-15, SRS DEC-151: each month also carries the instalment fee's equal part, FR-811.)*
- **FR-712**: A month's sessions MUST open only when its order is paid (FR-BOOK-4 as amended).
- **FR-713**: Paying the first month by card MUST save the card for the automatic charge, with the student's explicit
  consent in words at that moment, the words saying that the automatic renewal can be turned off at any time; a
  student MAY instead choose to renew by hand each month.
  *(Amended 2026-12-12, SRS DEC-145, the owner's decision of 2026-12-12 (notes item 50ب8, «موافق على الكل»): the consent is two separate ticks, the first «أوافق على خصم {المبلغ} جنيه تلقائيًا كل 4 أسابيع من البطاقة التي ستدفع بها الآن. يمكنني إيقاف التجديد التلقائي في أي وقت قبل موعد الخصم بزر «إيقاف التجديد التلقائي» في صفحة الاشتراك، فلا يُخصم الشهر التالي وتُحذف البطاقة المحفوظة. للمساعدة: support@ijazahapp.com» (the owner's answers of 2026-12-13 to R0's second conflict check, R10-1 and R10-2: the card about to be used, no first or last charge date; the text is final), the second on its own «أوافق على الشروط والأحكام وسياسة الخصوصية.»; the subscription card gains no charge line (the owner's word of 2026-12-13: no charge line on the card, since the student knows the amount from the subscription; the card keeps the automatic renewal's state and the small «إيقاف» with its confirmation, as today) (`006:` T051). Was: one consent in words saying that the automatic renewal can be turned off at any time.)*
  *(Amended 2026-12-15, the owner's «موافق على الكل»: the first tick names the button by its own label, «إيقاف التجديد التلقائي», where it said «إيقاف»; nothing was released with the older words, so the text keeps its first version. Where no later month follows, the last month and a programme of one month, no consent is asked and no card is saved: the month is paid by hand, and `saveCard` is refused `consent_not_asked` (`006:` T051).)*
  *(Amended 2026-12-15, SRS DEC-151: {المبلغ} is the whole charge in the student's currency, the instalment fee inside it, and the word «جنيه» gives way to that currency's name; the text takes a new version, FR-811.)*
- **FR-713a**: The student MUST be able to turn the automatic renewal off at any time. Turning it off deletes the
  saved card; every later month is renewed by hand under the same due point, early renewal and pause rules (FR-714 to
  FR-722) (the owner's decision of 2026-11-20, DEC-95). A charge already recorded for the month stays as it is (settled by the review session as the reading of the owner's (a): a charge already sent cannot be recalled),
  and the screen says so while it is under way.

**Renewal**

- **FR-714**: Each later month MUST fall due right after the paid month's last session ends; with a saved card the
  platform MUST charge it then, as an ordinary order for that month (DEC-92).
- **FR-715**: A student without a saved card MUST be able to renew by hand from §3.14's early-renewal days
  (3 by default) before the paid month's end; «renew now» MUST NOT be offered while an automatic charge for that month is
  pending (DEC-92).
- **FR-716**: A failed automatic charge MUST be shown to the student with a push of DEC-70's payment result
  (`payment_failed`) and on screen, with «pay now» (any method today's checkout offers) and «change card» (paying by hand
  with a new card, which then replaces the saved one). An automatic order that expires with no answer from the gateway
  counts as a soft decline: the student is shown «pay now» and the retry schedule starts. A charge refused before the
  gateway because the teacher's payout account is not verified (`no_payee`) is not a card failure: no push, and no «pay
  now» or «change card» while the account stays unverified; the screen says payment opens once the teacher's payment
  details are verified (R-HONEST). Once it is verified, «pay now» and «change card» are shown and the student pays the
  month by hand: the refused charge is a hard decline and is never retried (PR #153's review, round 4, Minor 1). A push
  at that moment is v1.1 (SRS DEC-101).
  > *(Amended 2026-11-22, SRS DEC-110, the owner's Q-2 on B-P1's conflict check.)* An automatic order with no answer is
  > not expired, and no retry is made, before the gateway is asked by the merchant reference (the payment's id): paid →
  > recorded paid, no new charge; no transaction → the soft decline above; no answer → no new charge, asked again later,
  > and still none → an Administrator item.
  > **Amended by SRS DEC-110 and DEC-113 (PR #160 r1 Minor 6, 2026-11-24).** The gateway is asked about an automatic
  > order by the order's own gateway id, never by the merchant reference the platform sends, which is never trusted. An
  > automatic order whose intention went unanswered expires at once as a soft decline and sends no push; a charge whose
  > answer is late keeps the month `charge_pending` until the gateway answers, and after
  > `programme_charge_inquiry_tries` unanswered asks an Administrator item `charge_unknown` opens. The decline kind
  > comes only from the inquiry's authenticated answer.
- **FR-717**: A failed charge MUST be retried only on a soft decline, at most 4 times, 1, 3, 5 and 7 days after the
  failure (§3.14), then only by hand; a hard decline MUST never be retried (DEC-92).
- **FR-718**: At most one paid order MUST cover a month. A second paid order for a month already paid MUST be treated as
  FR-PAYG-19's unexpected payment: recorded, the enrollment unchanged, a compensation case opened (`003` FR-375 as
  amended).
- **FR-719**: The saved card's token MUST be stored encrypted, never logged, never sent to the app, and deleted at a
  close, at the programme's end, at the account's deletion (DEC-92), when the student turns the automatic renewal off
  (DEC-95), and at a teacher's suspension, ban or departure (DEC-94).
- **FR-720**: The automatic charge MUST run on the payment stand-in until the gateway's written answers are in (OPEN-11:
  the saved-card integration, the split on such a charge, the token's issue and its signed callback, retry fees and
  decline codes); every month MUST be renewable by hand in any environment while the teacher's payout account is
  verified. In live mode, with none, both the automatic charge (a hard decline, no retry) and the manual payment are
  refused and the month pauses (R-MONEY-6); the manual refusal is a typed `payee_unverified`, and the student is told
  why (FR-716). In test mode neither is refused: the stand-in charges with no payee (PR #153's review, round 4, Minor 2).

**The pause and the stop request**

- **FR-721**: A month unpaid when its first session's start arrives MUST pause the package: its sessions do not open and
  never reach the attendance evaluation as no-shows; the slots stay reserved; nothing closes it by force; one log line of
  ids and a reason records the pause (FR-BOOK-17 as amended, FR-BOOK-19).
- **FR-722**: A late renewal MUST pay the full month; the sessions that fell inside the pause MUST be added at the end of
  the package at the same weekly time, moving the final session and the slot's release (FR-BOOK-17, FR-BOOK-10).
- **FR-723**: For 7 days (§3.14) after a pause begins the teacher MUST NOT be able to ask
  to stop; after them the teacher MAY raise one open request per package, with a mandatory reason (FR-BOOK-18).
  > *(Amended 2026-11-23, SRS DEC-112, the owner: «طلب الايقاف يفضل زرار بس بيظهر بعد ال 7 ايام».)* The stop request
  > MUST be a button in the teacher's app, shown only from `paused_at` + 7 days (§3.14); the server's `too_early` stays
  > the guard against an earlier request.
- **FR-724**: A renewal while a stop request is open MUST withdraw it automatically, with one log line administrators
  can see; the teacher MAY raise a new one if the student is late again (FR-BOOK-18).
- **FR-725**: An administrator's approval MUST close the package and free all of its slots at once; the saved card is
  deleted; there is no return (DEC-83). The held share of the months paid is released after the last delivered
  session's dispute window with no case open (DEC-81).

**The teacher's and the administrators' screens**

- **FR-726**: The teacher MUST see, per programme, the months paid, the next month due, and when paused that the student
  is late and since when (FR-BOOK-19). The student MUST see the same and the next due date, and, where the teacher is
  suspended, banned or gone, that the teacher is unavailable (FR-BOOK-19).
- **FR-727**: Administrators MUST see paused packages, stop requests, refusal requests and the `no_offer` and `pay_blocked` items
  (FR-706a, FR-706b) oldest first, with how late
  the student is and the teacher's reason, MUST decide each (audited), and MUST be able to reopen a closed package, which
  returns paused, awaiting a payment by hand (FR-BOOK-19).
  > *(Amended 2026-11-23, SRS DEC-112, the owner: «بس خلي جنب مفيش عرض السبب اللي العرض متعملش بسببه او اللي المعلم
  > بعته يعني».)* There are no refusal requests to see (FR-709). Beside a `no_offer` item administrators MUST see why the
  > offer was not made, i.e. what the teacher sent to support. There is no support channel in the app, so the
  > administrator records it: `programmes.decide` on a `no_offer` item MUST carry a reason (1–500), written to the
  > item's `reason`, and a decision without it is refused; the queue and the programme's history show it.

**Money**

- **FR-728**: The 25 % release MUST be 25 % of the teacher's share of the programme's whole price (in full: the offer's total; by months: the total and the fee), the
  assessment included (1,750 on a 10,000 offer paid in full; 1,837.50 by months with a 500 fee; at 70 %), capped at
  what the gateway holds of the orders paid by then, at half the programme's sessions delivered with no case open,
  the assessment counted as its first session (41 sessions: the half at 21), counted by sessions (a postponed or
  make-up session counted once delivered); the rest at the end (DEC-81, N2, DEC-94).
  > *(Amended 2026-12-01, DEC-117.)* The base is the teacher's share of the offer's total in both plans (1,750 at 70 %),
  > and the half counts the offer's sessions only, the assessment never counted (40 sessions: the half at 20; FR-749).
- **FR-729**: A teacher suspended, banned or gone MUST be handled as for any enrollment today (FR-SESS-16): a
  suspension pauses the programme, its case open; a ban, a departure, or an Administrator's end of a suspended
  programme ends it, and the compensation case of FR-DISPUTE-5 then shows every order's whole gross, the assessment
  included (DEC-85, DEC-92). In every case the programme's automatic charges stop at once and its saved card is deleted
  (DEC-94); while a teacher's or a student's suspension is open, no month falls due, no charge or retry runs, no
  pause is set, and no payment by hand is taken (refused `party_suspended`).
  *(Amended 2026-12-15, SRS DEC-151: the instalment fee is in the amount only where an ijazah-track teacher withdraws or is gone, FR-816.)*
- **FR-730**: A close on a complaint against the student, a ban or a confirmed fault MUST follow DEC-86 and DEC-91 as
  for any package.
- **FR-731**: Code MUST NOT refund or release money; the automatic charge is the only payment the platform starts,
  and it is the student's own consented monthly payment (FR-PAYG-10, R-MONEY-6).

**Settings and proofs**

- **FR-732**: Every number above MUST be a §3.14 setting read from `settings` (R-MONEY-12): the switch, the assessment's fee
  and length (30 min), the offer's 24 h, 48 h, 7 days, 3 days, the 4 retries and their days.
- **FR-733**: Every refusal MUST write nothing and log one line of ids and a reason; every automatic action (charge,
  retry, pause, withdrawal) MUST log one line of ids and a reason; no line carries a card detail.
- **FR-734**: No user MUST be able to read or act on another's programme, offer, months or card, in both gender
  directions (R-GENDER).

**The free assessment (added 2026-12-01, SRS DEC-115)**

- **FR-735**: An administrator's turn-on of a track's free assessment MUST create a new `free_assessment_offers` row:
  the track, the start, the administrator, the count, N days and daily cap then in force, the period mode and days
  chosen in the dialog, and an optional end date. At most one offer per track MUST be open (a second turn-on refused
  `free_offer_open`). The period mode and days MUST be fixed for the offer, a change being a new offer; a new offer
  zeroes every older unused allowance.
- **FR-736**: The turn-on and the turn-off MUST each take three steps: a confirm, the typed word («تشغيل» / «إيقاف»)
  checked on the server, and a window stating the consequences with the numbers in force. The turn-on dialog MUST show
  the period as three named choices, «كل الطلبة لحد نفس اليوم», «كل طالب ليه N أيام من وقت ما يسجّل» and «من غير مدة»,
  each with a dated example line. The turn-on MUST be refused `assessment_fee_unset` while the track's fee is 0.
- **FR-737** *(Note 2026-12-01, B-FA lane f, the owner's change to lane f's Q-f4: the audit row of the end at
  the end date names as its actor the Administrator who started the offer and set the date, with its own
  action `free_offer.ended_on_date`, never read as an end by hand; `audit_logs` names an Administrator on
  every row.)*: An offer whose end date passes MUST be ended by the `end-free-offers` job (`end_reason = end_date`), with
  one info line and an audit row by the system; every turn-on and turn-off MUST write an `audit_logs` row with its
  numbers.
- **FR-738**: A free booking MUST be refused `free_off` while the track has no open offer or its end date has passed.
- **FR-739**: A free booking MUST be refused `free_used_up` once the student's counted free assessments in the offer
  reach the count.
- **FR-740**: A free booking MUST be refused `free_period_ended` once the offer's period has ended: the offer's start
  (`same_day_for_all`), or the later of the offer's start and the account's creation (`days_from_signup`), plus the
  period days; never for `none`. The offer's end cuts every period.
- **FR-741**: A free booking MUST be refused `free_wait_days`, with the next allowed Cairo day, while the student's last
  counted free booking was fewer than N Cairo days ago (N = 0: no limit).
- **FR-742**: A free booking MUST be refused `free_cap_today` once the track's free bookings made that Cairo day and not
  returned reach the daily cap (0: no cap), and `assessment_fee_unset` while the track's fee is 0.
- **FR-743**: A free booking MUST confirm the hold into the enrollment with no `payments` row and no gateway call, and
  start the programme with `assessment_kind = 'free'` and the offer's id. The enrollment being confirmed, the chat is
  open (FR-SESS-6): after the booking both parties can send; after a «not continued» close sending is refused
  `CHAT_CLOSED`.
- **FR-744**: A free assessment MUST stay counted when the student cancels or is absent; it MUST be returned
  (`free_returned_at` and the reason) on a teacher's or an administrator's cancellation, the teacher absent twice, or a
  teacher's postponement with no suitable time. A returned one is not counted for the N days or the daily cap.
  *(Amended 2026-12-17, the owner's N3; `006:` T069: also returned, when it was not held, as the programme is ended by the teacher's ban, the revocation or an administrator's direct end; never when the end is the student's own doing.)*
- **FR-745**: Only while the track's offer is open, the student MUST see «عندك X تقييم مجاني … لحد [يوم]», or the next
  allowed day, or «الفرص المجانية خلصت النهارده، حاول بكرة بدري», with the pay option beside it.

**The assessment's money (added 2026-12-01, SRS DEC-117)**

- **FR-746**: A programme MUST carry the teacher's share percent, the assessment percent and the half percent in force
  at its start; every later order MUST copy them from the programme. Programmes started before MUST be back-filled from
  their assessment order.
- **FR-747**: A programme MUST be detected by its programme row, never by a paid order of kind «assessment».
- **FR-748**: In full the rest MUST be the total less the fee; by months each session MUST cost `(total − fee) ÷ N` and a
  month 4 sessions, the last month the exact remainder (10,000 − 500 over 40 sessions: 10 × 950; over 42: 10 × 952.40
  and 476.00). With a free assessment or none the fee is 0.
  *(Amended 2026-12-15, the owner's «موافق على الكل» on T051's questions: a session's share is rounded up to the piaster, where it was rounded half up, so no month is above month 1, the amount agreed to: 8,500 over 36 is 8 × 944.48, then 944.16; the two examples above are unchanged. A rest whose last month would be nothing or less (384.16 over 197 sessions) is paid in full only, `in_full_only` (`006:` T051).)*
  *(Amended 2026-12-15, SRS DEC-148, DEC-151: the rounding is up to the currency's pay step, the piaster in Egypt, so its numbers are unchanged; the month's charge adds the instalment fee's part, FR-807, FR-811.)*
  *(Amended 2026-12-23, SRS DEC-186, the owner: «انا مقلتش عليه ان الخصم يتشال»; T080: a package booked again with no
  assessment (FR-761, FR-791) deducts the fee of an earlier paid assessment of the pair on the track that the student
  did not go on from, the offer declined or lapsed: 500 and an offer of 5,000 leave 4,500, whenever they come back. One
  open or paid package carries a fee; one closed before any payment leaves it to the next; a fee refunded, or settled by
  an administrator, is not carried. Paid in another currency, its worth at the two frozen rates, up to the price step.)*
- **FR-749**: The 25 % release MUST be of the teacher's share of the offer's total in both plans (10,000 at 70 %:
  1,750), at half the offer's N sessions delivered, the assessment never counted (40: at 20).
- **FR-750**: A free assessment MUST hold and release nothing. Continued, the student pays the offer's whole total and
  the teacher's share is the package share only.
- **FR-751**: A paid assessment not continued MUST release `assessment_teacher_share_percent` of its fee (500 at 70 %:
  350) under FR-703's conditions; continued, the teacher gets that percent of the fee and the package percent of the
  rest (350 + 6,650 = 7,000).

**Recitation as a programme (added 2026-12-01, SRS DEC-116)**

- **FR-752**: While `recitation_programme_enabled` is on, a new recitation package MUST be a programme, with the three
  per-session prices and the recitation track's own assessment fee and length. Turning the switch on MUST deactivate
  the old recitation packages with one audit entry holding their count; turning it off stops no running programme.
- **FR-753**: A recitation offer MUST be paid in full only (`monthly` refused). A teacher's dropout MUST refund the
  untaken sessions only, never the fee (12 × 200, fee 300, 5 taken: 1,400); the share is released at the package's end.
  > *(Note 2026-12-01, owner Q-m2 (a), relayed by the review session; `ejazah-tools\track2\b-fa\owner-answers.md`.)*
  > The example reads **1,225**, not 1,400: the untaken sessions are refunded by their own orders (`programmePlaces`).
  > The rest paid in full is 2,400 − 300 = 2,100, 175 a session over 12, so 7 untaken refund 1,225; the teacher's
  > release is 210 + 5 × 122.50 = 822.50 and the platform's part 352.50; the fee is not refunded.
  > *(Note 2026-12-01, T035, FR-765: a recitation offer is one month, at most 4 sessions.)* The example becomes
  > 4 × 200 = 800 EGP, the fee 300 (the rest in full 500, 125 a session), 2 sessions taken: the Student 250, the Teacher 0, the platform 550; the excused release's cap 210 + 2 × 87.50 = 385.00.
  > *(Note 2026-12-02, DEC-122: 4 per weekly time.)*
  > *(Note 2026-12-01, owner Q-m2 re-asked, SRS DEC-119.)* The teacher's dropout releases **nothing** to the teacher:
  > not the assessment, the sessions delivered or the sessions the student missed. The student's refund is unchanged,
  > 1,225; the teacher 0; the platform 1,175. The 822.50 above no longer holds.
  > *(Note 2026-12-01, owner «ب» on DEC-119's excuse, SRS DEC-120.)* An administrator may add one excused release to
  > the teacher, up to that 822.50, with a reason (FR-762).
- **FR-754**: At a recitation package's end the renewal (the same count and length, no assessment, the package's price
  then, 48 hours to pay, the weekly time held) MUST be shown only while the package's renewal switch is on. Turned on
  after the end, the switch MUST open the renewal of a package that ended with it off only within
  `renewal_late_open_days` (7) of the end and only while the weekly time is free; else it answers `late_open_passed` or
  `time_taken`, each shown to the teacher (the end + 7 days opens; + 8 days is refused).
  > *(Note 2026-12-01, the owner, typed in the implementing session: «لا انا عايز زر التجديد يكون لكل اشتراك», «يبقى
  > شغال ديفولت», «ايوة»; SRS DEC-116's note.)* The switch is each enrollment's (`programmes.renewal_enabled`), not the
  > package's: ON for every new enrollment (a paid booking, `bookAgain`, a free booking), set by the teacher on that
  > student's enrollment (`programme.setRenewal`, recitation only, `not_recitation_programme` otherwise), and copied to
  > the renewal's own programme. Turned off while that enrollment's renewal is open: refused `renewal_lock`. Turned on
  > after that enrollment's end: one outcome for it, opened, or refused `late_open_passed` / `time_taken` with the switch
  > left off; the teacher's `programme.get` shows the same outcome before pressing (`renewalLateOpen`, one rule for both;
  > the owner's «موافق», 2026-12-01). `renewal_pay_days` (5) is in the public config for the phone's line.
  *(Amended 2026-12-12, SRS DEC-133, the owner's decision of 2026-12-09 (notes item 13, «الشهر الجاي يفتح للدفع أول ما آخر حلقة أساسية تخلص، والتعويض يفضل تبع الشهر القديم»): the renewal opens when the month's last regular session ends, not at the enrollment's completion; the month's make-ups, and a session moved by a move request (`004` FR-515), stay with the old month and never delay the opening (FR-802; `006:` T047). Was: at the package's end, once the enrollment is completed, its make-ups and the last dispute window settled.)*

**The assessment's postponement and «ماتمّتش» (added 2026-12-01, SRS DEC-118)**

- **FR-755**: The assessment (session 1 or its make-up, not yet held) MAY be postponed once per party, at least
  `postponement_notice_hours` before, with a reason, without the 4-week interval; a second by the same party MUST be
  refused `assessment_postponed_once`. Its options MUST be the teacher's make-up times and free weekly times from now +
  24 hours to the request + `assessment_reschedule_days` (7).
  > *(Note 2026-12-01, the owner's Q-s3 (b) on B-FA lane s, `ejazah-tools\track2\b-fa\owner-answers.md`; SRS
  > DEC-118's note.)* The options are the teacher's make-up times only, within the 7 days; the free weekly times are
  > not offered. A make-up time the teacher adds later is offered only when it falls within them.
  > *(Note 2026-12-23, the third deep review, L2-2; SRS DEC-178.)* A party alone moves it later only: the options are
  > after the booked start, and the `assessment_reschedule_days` are counted from that start, not from the request. An
  > earlier time goes by the move request (DEC-132).
- **FR-756**: Either party MAY claim «الجلسة ماتمّتش» within `assessment_not_held_claim_hours` (48) of the session's
  end, with a reason, once per assessment, refused while a dispute is open; the other party MAY agree within
  `assessment_not_held_answer_hours` (48). Agreed, the session MUST become Cancelled-By-Agreement with a make-up offered,
  nothing counted and no money, and MUST be shown «ماتمّتش (باتفاق الطرفين)» with the reason and the answer on the panel
  and both phones; refused or unanswered, nothing changes. While a claim waits, the offer's 24 hours and the release
  wait (up to about 96 hours after the end).
  > *(Note 2026-12-01, the owner's «موافق على كله», typed in B-FA's implementing session; the review session's
  > additions; SRS DEC-118's note; `tasks.md` T029's amendment.)* A claim on a `done` session (the room recorded both
  > parties past the attendance threshold) holds nothing: the outcome reads as if no claim waited, so the offer's 24
  > hours and the release run; the claim still reaches the other party and an agreement still cancels by agreement
  > with its make-up. A claim on a `student_no_show` session holds as above. An «agreed» answer MUST be refused
  > `CONFLICT` `not_held_offer_sent`, writing nothing, once the programme no longer awaits its offer (sent, closed) or
  > its offer's 24 hours (or an extension's) have passed; a «refused» answer stays allowed. An agreement before the
  > offer restarts the offer's 24 hours from the make-up's outcome (claim Monday 20:00, agreed Tuesday 18:00, make-up
  > Thursday: nothing lapses from Tuesday 20:00, the 24 hours run from Thursday's outcome). An agreement and the offer
  > at once serialize on the programme's row: exactly one wins.
  > *(Note 2026-12-02, the owner, typed in B-FA's implementing session 2026-12-01: «خلي كل النصوص عربي».)* In the app
  > and the panel the claim reads «الجلسة لم تتم» (was «الجلسة ماتمّتش») and an agreed one «لم تتم (باتفاق الطرفين)»
  > (was «ماتمّتش (باتفاق الطرفين)»); this section's heading keeps the old word as history. Code names stay.
  > *(Note 2026-12-23, the third deep review, L2-1 and L2-3; SRS DEC-179.)* The claim is on the other party's home,
  > the teacher's too (`assessmentClaimsWaiting` of `teacher.today`). While the offer is awaited, a claim and any answer
  > to it, a «refused» one included, close at the offer's deadline when it is earlier than their own hours, refused
  > `not_held_window_passed`; `answerBy` is that instant everywhere. `not_held_offer_sent` is said only of an offer that
  > was sent.
- **FR-757**: After the teacher's postponement, the student's «مفيش ميعاد مناسب» (or no free option) MUST close the
  programme `assessment_not_suitable`: paid, an `assessment_refund_request` case for the fee; free, the count returned.
  > *(Note 2026-12-01, the owner's Q-s8 on B-FA lane s, «ب وافتراضي بعد ٣ أيام، ومجرد ما يتفقوا على موعد خلاص ميقدرش
  > يلغي», `ejazah-tools\track2\b-fa\owner-answers.md`; SRS DEC-118's note; supersedes «or no free option».)* After
  > the teacher's postponement the student is first shown «مفيش ميعاد مناسب؟ كلّم المعلم يضيف ميعاد» with the chat, so
  > the teacher adds a make-up time within the 7 days. `programme.noSuitableTime` (the student's cancel) MUST be refused
  > `not_teacher_postponed` with no teacher's postponement of the assessment, `no_time_wait_not_passed` before
  > `assessment_no_time_cancel_days` (3) Cairo days have passed since it, and `new_time_booked` once a new time is booked
  > (the phone hides the cancel then); admitted, it closes the programme `assessment_not_suitable`, paid opening the
  > `assessment_refund_request` case (the administrator decides), free returning the assessment
  > (`teacher_postponed_no_time`). Nothing closes automatically. Example: postponed Monday 10:00 Cairo, nothing booked:
  > refused on Tuesday and Wednesday, admitted from Thursday 00:00 Cairo.
  > *(Note 2026-12-02, the owner, typed in B-FA's implementing session 2026-12-01: «خلي كل النصوص عربي»; the approved
  > line.)* The line reads «لا يوجد موعد مناسب؟ تواصل مع المعلم ليضيف موعدًا» (was «مفيش ميعاد مناسب؟ كلّم المعلم
  > يضيف ميعاد»).
- **FR-758**: The teacher absent at the assessment MUST give a new time only; absent again at its make-up, the
  student's «اطلب استرجاع فلوسي» MUST open an `assessment_refund_request` case with the fee and close the programme
  (paid), or return the count (free). Both absent: a new time once.
  > *(Note 2026-12-01, the owner's Q-s5.2 (a) on B-FA lane s.)* Free, the assessment is returned and the programme
  > closed `assessment_not_suitable` at once, the button reading «ارجعلي فرصتي المجانية»; paid, «اطلب استرجاع فلوسي».
  > Refused `not_absent_twice` before the second absence. A cancellation by agreement returns no free assessment,
  > whoever asked (Q-s5.1 (a)).
  > *(Note 2026-12-02, the owner, typed in B-FA's implementing session 2026-12-01: «خلي كل النصوص عربي»; the approved
  > labels.)* The buttons read «أعد إليّ فرصتي المجانية» (was «ارجعلي فرصتي المجانية») and «اطلب استرداد المبلغ» (was
  > «اطلب استرجاع فلوسي»).

**Control and records (added 2026-12-01)**

- **FR-759**: An administrator MUST see every offer with its period and numbers, and on each programme the assessment's
  kind, the allowance, the returns, the postponements, the claim and its answer, the refund request and a late
  renewal's outcome; an administrator MAY return or count again one allowance with a reason, audited.
- **FR-760**: Every refusal MUST write nothing and log one line of ids and its cause; every automatic action (an offer's
  end, a return, a late renewal opened or not) MUST log one line. The free booking and `bookAgain` take
  `rate_limit_payment_initiation`, the offer's switch `rate_limit_free_offer_switch`, the claim and its answer
  `rate_limit_assessment_not_held`; every new procedure is attacked in both gender directions.
- **FR-761**: A later recitation package with the same teacher, who already held an assessment with the student, MUST
  be booked with no assessment: the hold confirmed into the enrollment with no order and no gateway call, the programme
  `assessment_kind = 'none'` at `awaiting_offer` with no session 1, the teacher's 24 hours from the booking, the chat
  open. With a teacher who never held one it MUST be refused `assessment_needed`.
  > *(Note 2026-12-01, the owner's «يبقى شغال ديفولت»; FR-754's note.)* The enrollment's renewal switch starts ON, as
  > every new enrollment's does.
  > *(Note 2026-12-01, the owner's top switches, FR-763.)* While `book_again_enabled` is off it MUST be refused
  > `feature_off`; a programme booked before goes on.
  > *(Note 2026-12-03, SRS DEC-127; FR-791 to FR-793.)* The ijazah track is booked again the same way, opened only by
  > an ijazah-track assessment of the pair and behind its own switch, `ijazah_book_again_enabled`;
  > `book_again_enabled` governs this recitation path only.
  *(Amended 2026-12-12, SRS DEC-146, the owner's decision of 2026-12-11 (notes item 50أ3, «في المكانين»): «احجز مجددًا مع الشيخ» also stands under each ended card of «اشتراكاتي ← المنتهية», opening the teacher's page, while this rule and its switch still admit the booking (FR-803; `006:` T052).)*
  *(Amended 2026-12-17, SRS DEC-161; `006:` T070: after an administrator closed a programme at the teacher's wish, refused `assessment_needed` until a newer assessment is held.)*
  *(Amended 2026-12-23, SRS DEC-186; T080: it carries an earlier assessment’s fee, found at the booking or as the offer is
  sent (`programmes.fee_from_enrollment_id`), and `discovery.teacher` says so beside `bookAgainOpen` (`carriedFee`).)*

**The excused release (added 2026-12-01, owner «ب» on DEC-119's excuse, SRS DEC-120)**

- **FR-762**: On a recitation enrollment closed as a teacher's dropout (`teacher_ended`, `absence_termination`, or an
  administrator's end that covered the teacher's suspension), an administrator MAY add one excused release to the
  teacher, with a reason: whole piasters above zero, at most the teacher's share of the sessions taken, each valued by
  its own order (`programmePlaces`; 12 × 200, fee 300, 5 taken: 822.50), computed when it is added under the
  enrollment's lock and kept in its audit entry as the cap then. It MUST be written as a `dropout_excused` release due
  at once, marked done by hand as every release is, under `rate_limit_payout_mark`, with one audit entry (the
  administrator, the enrollment, the amount, the cap, the reason), and no gateway call. It MUST be refused `CONFLICT`
  when the enrollment is not recitation, not closed as a teacher's dropout, the amount is above the cap, one is already
  live, or the amount is not whole piasters above zero. The panel MUST state the cap, the worked example and «nothing
  is paid until it is executed in Paymob». An unmarked one MAY be cancelled by an administrator, with a reason and one
  audit entry, the row kept, and the correct amount added again (the owner's (b)); a marked one MUST NOT be cancelled
  and a cancelled one MUST NOT be marked; a cancelled one MUST leave the due lists and the teacher's dues.
  > *(Note 2026-12-01, T035, FR-765.)* The example becomes 4 × 200, the fee 300, 2 taken: the cap 210 + 2 × 87.50 =
  > 385.00 (was 822.50).
  > *(Note 2026-12-02, DEC-122: 4 per weekly time.)*

**The top switches (added 2026-12-01, the owner, typed in B-FA's implementing session: «عايز زرار دايما يفتح الحاجة
ويقفلها عشان لو لقينا ثغره فحاجة نقفلها», narrowed to one new switch; «الزراير اللي هي محطوطة فوق لوحدها دي يبقى
التوضيح بتاعها في نافذة وقفلها وفتحها يبقا على ٣ خطوات زي ما عملنا قبل كده / وأي زرار يتحط معاهم يبقى نفس النظام»;
«موافق على كله»; SRS DEC-94's, DEC-110's and DEC-116's notes)**

- **FR-763**: The settings page's top switches MUST be `programme_enabled`, `recitation_programme_enabled` and
  `book_again_enabled` (§3.14, 0 or 1, default 1), named by `settings.list` (`topSwitches`) so the panel draws them
  above the divider; each explained in a window, and turned on and off in FR-736's three steps. `settings.update` of
  one of them MUST carry the typed word of its action (`confirmation`), checked on the server: «تشغيل» or «turn on» to
  set 1, «إيقاف» or «turn off» to set 0; with no word, or with the other action's word, it MUST be refused
  `VALIDATION_FAILED` (`confirmation_word` on `confirmation`), writing nothing and no audit entry. Every other key is
  changed as before, with no word. `book_again_enabled` off: the profile's `bookAgainOpen` MUST answer false and
  `booking.programme.bookAgain` MUST be refused `CONFLICT` `feature_off`, the switch read under the booking's locks
  with its other settings, so a booking racing a turn-off either commits whole or is refused with nothing written; a
  programme booked before MUST go on (its offer sent and paid). The free offer's own switches (`freeOffers.start` /
  `.end`) stay as FR-736 words them.
  > *(Note 2026-12-03, SRS DEC-127; FR-793.)* One more top switch, `ijazah_book_again_enabled`, stands
  > beside `book_again_enabled` with the same three steps and typed word; `book_again_enabled` then governs the
  > recitation track only.
  > *(Note 2026-12-01, the switches redesigned; FR-764.)* `programme_enabled` and `recitation_programme_enabled` stay
  > top switches with their typed word; their meaning is now «creating new packages in the track» (FR-764).

**The creation switches (added 2026-12-01, the owner, typed in B-FA's implementing session 2026-12-01: «يعم الباقة الجديدة هي المعتمدة في المسار مفيش حاجة اسمها مسار قديم بدون برنامج خلاص انساه / ومفيش حاجة اسمها يقدروا يعملوا البرنامج القديم بعد الوقف / انا عايز زرارين زر بيوقف انشاء باقات مسار تسميع جديدة عند فتحه وزر بيوقف انشاء باقات اجازة جديدة عند فتحه / بنفس مواصفات الازرار لكن زر البرنامج ده مينفعش»; his «ايوة صح» on the three points (on = new packages may be created, off = refused; off, existing packages stay shown and bookable and running enrollments go on; both on by default); on a teacher's own inactive package reactivated while off, his «لا مينفعش يفتحها», typed in B-FA's review session 2026-12-01 (it replaced his «موافق عالاتنين», «allowed»); SRS DEC-94's, DEC-110's and DEC-116's notes)**

- **FR-764**: Every new package, in either track, MUST be a programme package (its three prices); the old-style shape
  MUST be refused. `programme_enabled` (ijazah track) and `recitation_programme_enabled` (recitation) MUST mean
  «creating new packages in the track», 1 by default: while one is 0, `teacher.packages.create` in its track MUST be
  refused `CONFLICT` `package_creation_off`, writing nothing, the switch read under the create's locks (its advisory
  key, before the account), so a create racing a switch-off either commits whole or is refused. Off refuses creation
  and reactivation only: a teacher's own inactive package MUST NOT be made active (refused `package_creation_off` on
  `isActive`, read under the same keys); active packages MUST stay shown and bookable, and running enrollments,
  `bookAgain`, the renewal and the free offer MUST go on. No reader other than the create and the reactivation gates on
  them; `platform.publicConfig` MUST answer `packageCreation` (`ijazah`, `recitation`) from them, so the phone
  disables «create package» beforehand. A turn-on MUST deactivate nothing and record no `packages.retired_by_switch`.

**The pay window, the first session, recitation one month (added 2026-12-01, the owner, typed in B-FA's review session 2026-12-01: «لو ما دفعش في الـ 48 ساعة خليهم 72 ساعة», «تبدأ من أول حد … مش المفروض لو دفع علطول لو اكتر من 24 ساعة على الحلقة الاوى يبقى هي دي انما لو اقل يبقى اللي البداية من اللي بعدها», «التسميع بيبقى بالشهر … فالحصص المختارة تبقى جوه نطاق الشهر», then «24 ساعة خليها 12 ساعة / موافق على الباقي»; and «موافق أ» on the shared lead; SRS FR-BOOK-15's, DEC-94's,
DEC-114's, DEC-116's, DEC-119's and DEC-120's notes)**

- **FR-765**: `programme_pay_rest_hours` MUST default to 72 (both tracks) and `programme_pay_reminder_hours` be
  bounded 1 to 71. The first regular session after the rest's (or month 1's) payment MUST be the first occurrence of
  the enrollment's weekly time that starts at least `first_session_lead_hours` (12 by default, was 24) after the
  payment's confirmation by the database's clock, never after the pay window's end; the boundary is admitted (Sunday
  18:00: paid Sunday 06:00, this Sunday; 06:00:00.001, next). A recitation offer MUST carry at most 4 sessions per
  weekly time of the enrollment (1 today, so 4), refused `CONFLICT` `recitation_sessions_above_month` with nothing
  written; the teacher's offer read MUST answer that maximum (`offerTerms.maxSessionCount`) so the form shows it
  before a press. The worked example: 4 × 200 = 800 EGP, the fee 300 (the rest in full 500, 125 a session), 2 sessions taken: the Student 250, the Teacher 0, the platform 550; the excused release's cap 210 + 2 × 87.50 = 385.00.
  *(Note 2026-12-03, `owner-decisions.md` §H 54: a recitation offer carries exactly 4 sessions per weekly time (4 × N), not at most.)*

**Multiple weekly times (added 2026-12-02, SRS DEC-121 to DEC-126, ADR 0028; `owner-decisions.md` §A–§G).**

- **FR-766**: A booking (paid or free assessment, and `bookAgain`) MUST take one to the track's cap (default 7, bounds
  1–7) of the teacher's free regular weekly times, never two on one day read in the teacher's zone (the slot's stored
  day), refused `CONFLICT` `weekly_times_same_day` with nothing written; make-up-only times MUST never be offered
  (DEC-121).
  *(Note 2026-12-03, `owner-decisions.md` §H 58: a booking, `bookAgain` included, states no preferred session count; the preferred length stays.)*
- **FR-767**: N MUST be at most the number of distinct days on which the teacher has a free regular time, and at most
  the track's cap; above either, `CONFLICT` `weekly_times_above_cap` (DEC-121).
- **FR-768**: Every chosen time MUST be held from the booking, one hold per time, grouped as one checkout (ADR 0028
  D2); a taken time MUST be refused `SLOT_TAKEN` with its slot id; the group is placed, released and converted
  together; times of two zones are refused `weekly_times_mixed_zones` (DEC-121, ADR 0028 D5).
  *(Note 2026-12-03, `owner-decisions.md` §H 58, §H 59: the hold keeps the preferred length only; `slot_holds.preferred_session_count` and its refusal `preferred_count_above_month` are dropped.)*
- **FR-769**: The booking MUST state plainly which times are held and that the preferred length and session count
  (optional) are information the teacher confirms in the offer (DEC-121).
  *(Note 2026-12-03, `owner-decisions.md` §H 58: the preferred session count is removed; the booking states the preferred length only.)*
- **FR-770**: The assessment MUST be one session on the earliest chosen time after the lead; a free assessment counts
  once whatever N is (DEC-121).
- **FR-771**: The offer MUST confirm the times or remove some, each removed time freed at once, and MUST never add or
  swap one; it shows the student's preferences as information (DEC-121).
  *(Note 2026-12-03, `owner-decisions.md` §H 58: the student's preferences shown are the length only; the preferred session count is removed on both tracks.)*
- **FR-772**: A month MUST be four sessions per weekly time on both tracks; the months ⌈count ÷ 4N⌉; a month's amount its
  sessions × the per-session amount after the fee, the last the remainder (10,000, fee 500, 40 sessions: N = 2 →
  5 × 1,900; N = 3 → 2,850 three times and 950); a recitation offer at most 4 × N sessions (DEC-122).
  *(Note 2026-12-03, `owner-decisions.md` §H 54, §H 55: a recitation offer is exactly 4 × N sessions, «at most» becoming «exactly»; a recitation renewal 4 × the next month's N; the ijazah total stays the teacher's.)*
- **FR-773**: Generation MUST merge the N times in instant order; a pause starts at the next occurrence of any time
  (ADR 0028 D4).
- **FR-774**: During a subscription a time MUST only be swapped: either party proposes one of the teacher's free regular
  times (the replaced time's day counts as free), held until the answer; the other accepts within the answer window
  (48 hours, §3.14) or it closes as refused and the time is freed (DEC-123).
  *(Amended 2026-12-15, the owner's answer on `006:` T048: a proposed time shorter than the enrollment's sessions is taken
  only when the minutes after it are free by FR-799's check, at the proposal and again at the acceptance, and they are
  held with it; not free, refused `time_cannot_stretch`, nothing written. With FR-799's switch off such a time is neither
  listed nor taken; a request already open keeps what it holds and may still be accepted.)*
- **FR-775**: An accepted swap MUST apply 24 hours (§3.14) after the acceptance, inside each session's own month: the
  anchor is the month's first session as first generated, never moved; four 7-day blocks in the teacher's zone; each
  moved session to the new weekday in its own block; a block whose old session or new occurrence is past or under 24
  hours away keeps the old time; a session with anything open stays; a move outside [anchor, anchor + 28 days) is
  refused and logged; the count never changes; no money moves (DEC-123).
- **FR-776**: A time left by a swap MUST stay held, hidden from others, until the last session still on it ends
  (DEC-123).
- **FR-777**: A time a student holds (current, a swap's accepted or next month's) MUST never be taken away by the
  teacher; a deactivation only hides it from new students, and a renewal opens on it (DEC-123, FR-PROFILE-9).
- **FR-778**: At a recitation renewal, the «الشهر القادم» section MUST show in the last 7 days (§3.14) while the
  enrollment's renewal switch is on, with the times that renew, any recorded change and the new price in numbers
  (DEC-124).
- **FR-779**: The student alone MAY remove a time for the next month, through a quiet link, until the renewal opens;
  the teacher sees it in the app; the time is freed when the next month is paid or the renewal lapses (DEC-124).
- **FR-780**: Adding or swapping a time for the next month MUST be a request the teacher answers, the time held
  meanwhile, sent until 48 hours (§3.14) before the month's last session and open until the renewal opens; still open
  then, it closes as refused and the renewal opens with the old times; the ijazah track never adds or removes
  (DEC-124).
  *(Amended 2026-12-15, `006:` T048: a time shorter than the sessions by FR-774's rule as amended that day.)*
- **FR-781**: A lowered recitation cap MUST apply at the next renewal: the section asks the student to choose; with no
  choice by the opening, the first times in week order from Saturday are kept and the rest freed, logged; a lowered
  ijazah cap binds new students only (DEC-121, DEC-124).
- **FR-782**: One open time request per enrollment (swap and next month together); in the first 10 minutes (§3.14) the
  sender edits or withdraws it uncounted; after, a withdrawal counts (DEC-125).
- **FR-783**: Each party MUST have its own count per enrollment: after 2 counted requests of any outcome (§3.14) it
  waits 7 days (§3.14) from the second, the button faded with «يمكنك إرسال طلب جديد بعد [التاريخ]» (DEC-125).
  *(Amended 2026-12-23, `003:T155`, SRS DEC-191: a request nobody answered in its window is not counted.)*
- **FR-784**: A request MUST close automatically as refused, the held time freed, when the enrollment ends, on a final
  ban after the restore window, when the renewal switch is turned off (next-month requests), or when the teacher
  deactivates the proposed time («الموعد لم يعد متاحًا»); a suspension pauses the window, which restarts in full on the
  restore (DEC-125).
- **FR-785**: The administrator MUST see every request and its outcome, cancel an open one and return one to a party's
  count, each with a reason, audited (DEC-125).
- **FR-786**: Every list of times MUST show only times that pass every rule: the student's own current times faded and
  untappable, others hidden; the teacher's schedule marks a time held for a request «محجوز مؤقتًا – طلب في انتظار
  الرد» (DEC-125).
- **FR-787**: Four switches, default on, MUST stand in the settings page's top «منطقة الخطر»: «تعدد المواعيد» and the
  shaded group «تغيير المواعيد» (add, swap, remove); off, the action is hidden and the server refuses new ones, open
  requests run to their end, and running enrollments keep their N (DEC-121, DEC-124, DEC-126).
- **FR-788**: Every settings change MUST take three steps: a confirm, the typed word, and the old → new value with the
  mandatory reason (DEC-126).
- **FR-789**: The next-month cut-off hours MUST stay below the section's days × 24; a change of either breaking it is
  refused `CONFLICT` `next_month_cutoff_outside_window` (DEC-124).
- **FR-790**: Each time-request write MUST be rate limited per caller (10 per 3,600 s) and each administrator action
  per administrator (30 per 3,600 s); their explanation says they are against automated use or an attack, not people;
  the user's refusal line reads «حاولت عدة مرات، حاول بعد قليل» (DEC-125; the owner's answer of 2026-12-02).

**The ijazah track booked again, and the assessment's notes (added 2026-12-03, SRS DEC-127, DEC-128; the owner's
decisions of 2026-12-03, `owner-decisions.md` §I 46–48; `tasks.md` T046)**

- **FR-791**: A later ijazah-track package with the same teacher MUST be booked with no assessment as FR-761 books a
  recitation one: the hold confirmed into the enrollment with no order and no gateway call, the programme
  `assessment_kind = 'none'` at `awaiting_offer` with no session 1, the teacher's 24 hours from the booking, the chat
  open, one to the track's cap of weekly times (FR-766), under `rate_limit_payment_initiation` (FR-760), at the rates in
  force at the booking (FR-746), `ijazah_half_release_percent` included, exactly as the free ijazah booking reads them:
  it is a new ijazah programme (the reviewer's ruling of 2026-12-03, B-MW's review session). It MUST be allowed only when
  the teacher held an assessment with the student on the ijazah track (a programme of the pair on that track whose
  session 1, or its make-up, was delivered); otherwise `CONFLICT` `assessment_needed`, nothing written (DEC-127 A1).
  The recitation path keeps FR-761's rule unchanged.
  *(Amended 2026-12-12, SRS DEC-146 (notes item 50أ3): the ended card's entry of FR-803 reads this rule on the ijazah track (`006:` T052).)*
  *(Amended 2026-12-23, SRS DEC-186; T080: an ijazah-track assessment’s fee is carried the same way, in full and by months.)*
- **FR-792**: The offer of an ijazah package booked again MUST allow both plans, in full or by months. With no
  assessment fee to deduct, by months the total is spread by FR-772's rule with the fee 0: 40 sessions × 250 =
  10,000 EGP, N = 2 → ⌈40 ÷ 8⌉ = 5 months of 2,000; in full, 10,000. The releases follow today's rules for a `none`
  programme unchanged (T027) (DEC-127 A2).
- **FR-793**: `ijazah_book_again_enabled` (§3.14, 0 or 1, default 1) MUST be a top switch beside `book_again_enabled`,
  in the same group, named by `settings.list` (`topSwitches`), explained in a window and turned on and off with
  FR-763's three steps and typed word, checked on the server. Off: the profile's book-again answer for the ijazah track
  MUST be false and an ijazah-track `booking.programme.bookAgain` MUST be refused `CONFLICT` `feature_off`, the switch
  read under the booking's locks with its other settings, so a booking racing a turn-off either commits whole or is
  refused with nothing written; a programme booked before MUST go on (its offer sent and paid). `book_again_enabled`
  MUST then govern the recitation track only; neither switch reads the other (DEC-127 A3).
  > *(2026-12-03, the strings approved by the owner's «موافق», `owner-decisions.md` §I 50; the English to match.)*
  > The labels: `book_again_enabled` «حجز باقة تسميع جديدة مع المعلم نفسه دون جلسة تقييم» ("Booking a new recitation
  > package with the same teacher with no assessment session"); `ijazah_book_again_enabled` «حجز باقة إجازة جديدة مع
  > المعلم نفسه دون جلسة تقييم» ("Booking a new ijazah package with the same teacher with no assessment session").
  > The new switch's window, four lines:
  > 1. «يسمح للطالب الذي حضر جلسة تقييم في مسار الإجازة مع معلم من قبل بأن يحجز باقة إجازة جديدة مع المعلم نفسه دون
  >    جلسة تقييم جديدة، وتُحجز له المواعيد الأسبوعية التي اختارها إلى أن يدفع.» ("Lets a student who has already
  >    attended an ijazah-track assessment session with a teacher book a new ijazah package with the same teacher with
  >    no new assessment session; the weekly times they chose are held for them until they pay.")
  > 2. «عند الإيقاف: يختفي زر «احجز مجددًا» لباقات الإجازة من التطبيق، ويرفض الخادم أي حجز جديد بهذه الطريقة.» ("When
  >    turned off: the «Book again» button for ijazah packages disappears from the app, and the server refuses any new
  >    booking made this way.")
  > 3. «الحجز الذي تم قبل الإيقاف يبقى كما هو، ويستطيع الطالب أن يدفعه.» ("A booking made before it was turned off
  >    stays as it is, and the student can pay it.")
  > 4. «عند التشغيل: يظهر الزر مرة أخرى لكل طالب حضر جلسة تقييم إجازة مع المعلم.» ("When turned on: the button shows
  >    again for every student who attended an ijazah assessment session with the teacher.")
  >
  > In the old switch's window, «موعد المعلم الأسبوعي» becomes «المواعيد الأسبوعية التي اختارها» ("The teacher's
  > weekly time is held" becomes "The weekly times they chose are held").
  *(Amended 2026-12-12, SRS DEC-146 (notes item 50أ3): off, the ended card's «احجز مجددًا مع الشيخ» (FR-803) is hidden for the ijazah track too (`006:` T052).)*
- **FR-794**: Every offer (FR-705), on both tracks, MUST carry one field, `assessmentNotes` («ملاحظات التقييم»),
  replacing the level, the readiness and the expected length: trimmed, required, 1 to 1,000 characters, not blank;
  else `VALIDATION_FAILED`, nothing written. The form MUST show its track's hint, ijazah «مثال: مستوى الإتقان، وسلامة
  المخارج والصفات، وضبط أحكام التجويد، وطلاقة القراءة.», recitation «مثال: قوة الحفظ وثباته، ونوع الأخطاء الغالبة
  (نسيان أو تشابه أو تجويد)، وسرعة الاستيعاب.», and under the field on both «تظهر هذه الملاحظات للطالب.» (DEC-128).
  *(Amended 2026-12-12, SRS DEC-140 and DEC-130, the owner's decisions of 2026-12-11 and 2026-12-12 (notes items 50ف, 50ق, 50ب5, «يفضل وضبط أحكام التجويد»): the hints read, ijazah «مثال: مستوى الإتقان، وسلامة المخارج والصفات، وضبط أحكام التجويد، وطلاقة التسميع، ومقدار التسميع في الحلقة الواحدة.», recitation «مثال: قوة الحفظ وثباته، ونوع الأخطاء الغالبة (نسيان أو تشابه أو تجويد)، وسرعة الاستيعاب، ومقدار التسميع في الحلقة الواحدة.», then «تظهر هذه الملاحظات للطالب.» (`006:` T049). Was: the ijazah hint ending «وطلاقة القراءة.» and the recitation hint without the amount.)*
  *(Amended 2026-12-17, the owner's decisions 2, 22 and 27; `005:` T043, T045: the teacher's edit is refused `gender_mismatch` for a pair that may not meet and `chat_blocked` while a block by the student stands, the text staying readable; the student's erasure blanks it.)*
- **FR-795**: The notes MUST be shown to the teacher, to the student in the offer and to an administrator on the
  programme's panel, and to no one else: every read that returns them stays behind today's ownership and visibility
  guards, attacked in both gender directions (DEC-128).
  *(Amended 2026-12-12, SRS DEC-140, the owner's decision of 2026-12-11 (notes item 50ف): the notes are also shown on both parties' «تفاصيل الاشتراك» under «ملاحظات التقييم» with «آخر تعديل {التاريخ}», the student reading them at any time with «يكتبها الشيخ ويحدّثها متى شاء.» (FR-801; `006:` T049). Was: shown to the student in the offer only.)*
  *(Amended 2026-12-15, the owner's «أ», typed in the R4 review session; SRS DEC-140's note: while an administrator hides them (FR-801 as amended) the student's every read carries neither the text nor the reason: not «ملاحظات التقييم», not an offer whose copy is that text, its three deprecated fields included, on a running and on an ended enrollment. `006:` T049.)*
- **FR-796**: The notes MUST stay with the student–teacher pair: the teacher's offer read of a programme booked again
  MUST answer the pair's last notes on the same track (the notes of the pair's programme on that track with the latest
  `offered_at` whose notes are set, read on the path the book-again rule already reads; the owner's «موافق» on (a),
  2026-12-03, `owner-decisions.md` §I 51), and the form MUST prefill them, editable; the text sent is the new
  programme's own and the earlier programmes' notes are unchanged. Notes of the other track are never prefilled. An
  offer after an assessment starts empty, the owner's words naming the offer booked again only (DEC-128).
  *(Amended 2026-12-12, SRS DEC-140, the owner's decision of 2026-12-11 (notes item 50ف, «الملاحظات بتفضل مع الشيخ والطالب»): the notes are the pair's one text, which the teacher edits at any time (FR-801); the offer of a package booked again opens with them prefilled under «من اشتراككما السابق. عدّلها إن تغيّر شيء.» (`006:` T049). Was: each programme's own notes, the earlier ones unchanged, edited by the teacher only in a new offer.)*
  *(Amended 2026-12-15, `006:` T049: every new offer of the pair on the track opens prefilled, one after an assessment too, in place of «An offer after an assessment starts empty»; the other track's notes are still never prefilled, nor a text an administrator hides.)*
- **FR-797**: The rows written before T046 MUST keep their words: the migration writes each programme's notes from its
  level, readiness and expected length, the set ones joined by a line break in that order (none set: NULL), stops if
  a joined text is above 1,000 characters, then drops the three columns; no row is deleted (the old three are test data
  only, the owner's words). The contracts' `level`, `readiness` and `expectedLength` MUST NOT be removed (R-API-9): kept
  deprecated, accepted and ignored on input. On output (the reviewer's ruling of 2026-12-03, B-MW's review session):
  if `contract:snapshot --check` accepts them optional, they are optional and no longer sent; if it refuses, they stay
  required and deprecated, and `level`, `readiness` and `expectedLength` each carry the notes' text, so an old build
  parses and shows it. They are removed in a later task, after the store's minimum build moves. Never `--no-verify`
  and never a hand edit to the snapshot. The migrate on `ijazah_integrity_b` waits for the owner's word typed in the implementing session.
- **FR-798**: In user text the track's Arabic name MUST be «مسار التسميع», never «التلاوة»; the mobile app's
  `recitationEnd` «باقة تلاوة» becomes «باقة تسميع» (approved). Code names (`recitation`) stay (DEC-128).
  *(Amended 2026-12-12, SRS DEC-130, the owner's decisions of 2026-12-09 and 2026-12-11 (notes items 2 and 50ق, «مسار التسميع ← مسار الحفظ»): the recitation track's Arabic name is «مسار الحفظ»; both tracks are recited («تسميع»), and the ijazah track is never described as «القراءة» (`002:` T200; `006:` T049). Was: «مسار التسميع».)*

**The redesign's record (added 2026-12-12, the owner's «ابدأ ضيف التصميم»; SRS DEC-133, DEC-139, DEC-140, DEC-146)**

- **FR-799**: (New 2026-12-12, SRS DEC-139) When the offer's length is longer than a reserved weekly time, the server
  MUST check, for each such time, the minutes right after it on the same weekday every week: free (no session, no held time and no
  make-up-only time; R9 (a), 2026-12-13), the time stretches to the length, the added minutes held for the student and hidden
  from others («السبت 10:00 – 11:00 ص», «يمتد 30 دقيقة، ووقتك بعده فارغ»); not free, the time is shown red «لا يمتد:
  لديك حلقة مع {الاسم} {الوقت}», the length's line reads «لا يمكن {المدة} دقيقة: موعد {اليوم} لا يمتد. اختر مدة أقصر، أو
  بدّل موعد {اليوم} بموعد آخر فارغ لديك.», and «إرسال العرض» stays disabled; with several times, every one must
  stretch. The student's offer shows the stretched times («امتدّ موعداك من نصف ساعة إلى ساعة كما اتفقتما في التقييم.»)
  and the price for that length before paying. The stretch stands behind its own switch (§3.14, on by default): off, a
  length longer than a reserved time is refused as before; an offer already sent stays as sent (the owner's decision of
  2026-12-11, notes item 50س, «نسمح»; `006:` T048).
- **FR-800**: (New 2026-12-12, SRS DEC-139) Beside a time that cannot stretch, «تبديل» MUST open «تبديل موعد {اليوم}
  {الوقت}», listing only the teacher's free times that hold the chosen length, by themselves or stretched under FR-799,
  on days with no other time of this student; after the swap the row reads «{الموعد الجديد} · بدلًا من {الموعد القديم}
  · يمتد {N} دقيقة» where it stretches, and «إرسال العرض» opens once every time holds the length; the swap takes effect
  when the offer is sent, as FR-771's removal does (the owner's decision of 2026-12-11, notes item 50ع, «تمام موافق»;
  `006:` T048).
- **FR-801**: (New 2026-12-12, SRS DEC-140) The assessment notes MUST be kept with the student–teacher pair on each
  track (FR-796's other-track rule standing): the teacher edits them at any time from «تفاصيل الاشتراك» («تعديل
  الملاحظات»: the text, the track's hint, «{n} من 1000 حرف» and «حفظ», under them «يراها الطالب ولا يعدّلها، وتبقى
  بينكما إن اشترك معك مرة أخرى.»), each save 1 to 1,000 characters, not blank, audit-logged with its old and new text
  and shown to administrators on the programme's panel; the student reads them at any time and never edits them (the
  owner's decision of 2026-12-11, notes item 50ف; `006:` T049).
  *(Amended 2026-12-15, the owner's «أ», typed in the R4 review session; `006:` T049.)* An administrator MAY hide the
  pair's text as it stands from the student, with a reason, and undo it with a reason, each in the audit log under his
  name with the reason and never the text; the hide applies to the text he read (another written meanwhile: refused
  `notes_changed`). The teacher reads «أخفت الإدارة هذه الملاحظات عن الطالب. يمكنك كتابة ملاحظات أخرى.», never the
  reason; another text from him shows at once, the same text sent again stays hidden. The programme's panel lists every
  edit with both texts and whether the earlier one stood hidden.
- **FR-802**: (New 2026-12-12, SRS DEC-133) On the recitation track a make-up MUST never hold the weekly time: the
  renewal holds it from its opening (FR-754 as amended); with no renewal opened, or one that lapses unpaid, the weekly
  time is freed as at any end (`003` FR-394 as amended), whatever make-ups of the old month are still to come (the
  owner's decision of 2026-12-09, notes item 14, «لو الطالب ماجدّدش، الميعاد الأساسي يفضى عادي»; `006:` T047).
- **FR-803**: (New 2026-12-12, SRS DEC-146) Each ended card of the student's «اشتراكاتي ← المنتهية» MUST carry
  «احجز مجددًا مع الشيخ», opening the teacher's page, only while that track's book-again switch is on
  (`book_again_enabled` for recitation, `ijazah_book_again_enabled` for the ijazah track) and the teacher can still be
  booked again by FR-761 or FR-791 (visible to the student under the predicate, with an active package on that track);
  the card itself still opens the details (the owner's decision of 2026-12-11, notes item 50أ3; `006:` T052).

**Countries, currencies and discounts** *(new 2026-12-15; SRS §3.6.4, DEC-147 to DEC-153; ADR 0031)*

The worked numbers use $5 a session, a $3 fee, 40 sessions, 4 a month, and 50 EGP, 3.75 SAR and 0.307 KWD to the dollar.

- **FR-804**: A teacher MUST type a package's three prices, and an administrator each track's assessment fee, in US
  dollars (whole cents), a package's price at most 100 dollars a session (the owner, 2026-12-16). The equivalent beside each, and the average (DEC-88), MUST be in dollars and in the currency
  of the teacher's own country, EGP when it is unknown, at the day's rate and marked approximate. A package with the
  old EGP prices is inactive until its teacher types dollar ones. While typing, the teacher MUST read the share each
  price brings, in EGP: one amount, and another for each country whose discount the teacher shares ($5: about 175 EGP,
  and about 87.50 from a student in Egypt) (`006:` T058).
  *(Amended 2026-12-24, SRS DEC-204: two assessment fees a track, Egypt's and every other country's; `006:` T085.)*
- **FR-805**: The server MUST take each request's pricing country from the administrator's own country for that user,
  else from the Play country the app sends, else none, and MUST keep it on the hold and the quote only. With none, or
  one that is off, has no rate or has a currency the gateway cannot charge, it MUST refuse a hold, a paid or free
  assessment, a package booked again and a renewal, with a named code for each cause, and leave browsing as it is. In
  `live` payment mode a country chosen by hand MUST be read as none. For a renewal alone, none MUST fall back on the
  country the subscription it renews was priced in, still refused where that country is not payable. The app MUST ask
  Google Play again after a passing failure and when the student books, and MUST tell apart a phone without Google Play
  (install from it) from one whose Google Play did not answer (try again) (the owner, 2026-12-15; `006:` T056, T060,
  T064).
- **FR-806**: Turning a country off MUST NOT touch a running subscription, its months, or an offer due or sent after a
  held assessment (`006:` T056, T060).
- **FR-807**: Every amount a student reads or pays MUST be computed by the server in this order: dollars × rate, up to
  the price step; less the discount, up again; × the sessions; less the fee as paid; by months, per session up to the
  pay step × the month's sessions, the last month the remainder. Egypt at 50 %: 250 → 125 EGP, total 5,000, rest
  4,925, a month 492.52, the last 492.32. Saudi Arabia: 19 SAR, 760, 748, 74.80. Kuwait: 1.600 KWD, 64.000, 63.000,
  6.320, the last 6.120. The student sees the price after the discount, and the price before it only where the
  discount is explained (`006:` T053, T059, T060).
- **FR-808**: The country MUST be fixed at the hold. The assessment's amounts MUST be frozen at «ادفع», or at the free
  booking; were they to change after the hold, `SUMMARY_CHANGED` MUST show the new amount before any payment. The
  programme's MUST be frozen when the offer is sent, in the assessment's country and currency, at that day's rates and
  discount. A renewal's dollars, discount and rates MUST be frozen when it opens, its country being the student's at
  the payment; repriced for another country, it MUST give back its discount's use and take the new country's in one
  transaction. A package booked again takes its country at the booking and the rest at the offer. The next month's price
  shown beside a change of times (FR-778) is an estimate that freezes nothing: the student reads it in the currency of
  their country now, at the day's rate and discount; the teacher reads their expected share in EGP only (`006:` T060).
- **FR-809**: The rates MUST be fetched daily, through a port. A failure MUST keep the last. A rate older than
  `exchange_rate_stale_hours`, and one that moved more than `exchange_rate_jump_percent`, MUST alert administrators;
  the second MUST wait for one to accept it. One set by hand, with a reason, MUST stand until an administrator returns
  the currency to the source; one that moves the rate in force by more than `exchange_rate_jump_percent` MUST be
  confirmed a second time (the owner, 2026-12-16) (`006:` T055, T065).
- **FR-810**: A country MUST have at most one current discount. A change of its percent, bearer or limits MUST be a new
  row, and every quote MUST keep the one it was priced with. Egypt MUST start with 50 %, borne by both, permanent, not
  explained. Where it is explained, the app shows the administrator's text in the reader's language (`006:` T057).
- **FR-811**: By months, the instalment fee MUST be the base × the months × the country's factor, converted, up to the
  price step, then ÷ the months, up to the pay step, the same in each. Egypt, ten months: 3 × 10 × 3 = 90 EGP, 9 a
  month, 501.52 charged and 501.32 the last, 5,015 left to pay against 4,925 in full. Saudi Arabia: 3 × 10 × 5 = 150 EGP =
  12 SAR, 1.20 a month, 76.00 charged, 760 left against 748. No screen names it as a line: the offer shows both totals,
  each what is left to pay after the assessment (the owner, 2026-12-16), and beside the one by instalments its months,
  which add up to it: «10 × 76.00», or «9 × 501.52، والأخير 501.32» where the last differs. The
  automatic renewal's consent MUST name the amount the order charges. It is not added on the recitation track, whose
  month is a package of its own (`006:` T061).
- **FR-812**: The teacher's share of an order MUST be its rate of the EGP the order brought, less the instalment fee's
  part, up to the piaster: 1,013.33 EGP for 76.00 SAR gives 698.14 EGP; 501.52 EGP gives 344.77 EGP. The split sent
  MUST be the same part in the order's currency (52.36 SAR). An event whose amount or currency is not the order's MUST
  still be refused (`006:` T062).
- **FR-813**: While the EGP of a paid order is unknown, the payment and the sessions MUST go on, the teacher MUST read
  that the amount is set once the payment is received, no release of that order MUST fall due, and administrators MUST
  have an item where one records the figure with a reason. A later different figure from the gateway MUST be kept,
  shown beside it and not overwrite it (`006:` T062, T065).
- **FR-814**: Under a discount the platform alone bears, the teacher's share MUST be of the price before it. The part
  above the payment's own share is the platform's addition: released at the same milestones, shown apart to the
  teacher and the administrator, and paid outside the gateway. Egypt at 50 %, in full: 3,447.50 + 3,447.50 EGP; on the
  fee 52.50 + 52.50. Such a discount MUST carry the most subscriptions it covers and the most the platform adds for
  one, and the panel MUST show their product before it is on (20 × 7,000 = 140,000 EGP). A use is taken when an
  enrollment's first quote with the discount is frozen, a renewal included, and given back at its end only if no paid
  order of it, the assessment's included, carries an addition; one refunded since still counts
  (the owner, 2026-12-15). The most for one subscription MUST cover its assessment's
  addition and its programme's together. The last
  use MUST go to one student only; the next is priced without the discount, and an amount already shown to that
  student changes through `SUMMARY_CHANGED`. A payment that arrives late, its use given back and taken by another meanwhile,
  MUST keep its price, and the platform bears its addition past the limit: 21 of 20, at most 147,000 EGP for 140,000
  (the owner, 2026-12-16) (`006:` T057, T061, T062).
- **FR-815**: An order whose amount the server computed as 0 MUST be `paid` and its enrollment confirmed in one
  transaction, with no gateway call and no saved card. It is paid in full only. Nothing a client sends may lead to it
  (`006:` T061).
- **FR-816**: A refund MUST be in the order's currency, and its effect on the teacher's share in EGP, in the proportion
  it bears to the order's price without the instalment fee. The instalment fee MUST be refunded in an ijazah-track
  teacher's withdrawal alone, for the months paid: after three months in Egypt, 3 × 501.52 + 75 = 1,579.56 EGP, 27 of
  it the fee. The platform's addition not yet released MUST stop with the release it belongs to (`006:` T063).
- **FR-817**: The panel MUST list countries, rates and discounts with who changed each and why, every subscription's
  country, and each order's charge in its currency beside its EGP. An administrator MUST be able to set or lift a
  user's country, with a reason, for what is priced afterwards (`006:` T056, T065).
- **FR-818** *(2026-12-17, SRS DEC-154, FR-PRICE-13; ADR 0032; T067)*: Where the gateway holds no integration for the
  quote's currency and holds the pound's, the order MUST be in EGP at the quote's frozen rates and MUST keep
  `shown_currency` and `shown_minor`. The consent MUST be compared on the amount shown. A student MUST read every
  amount of the order in the currency shown, a refund being the same part of it, whole when all is refunded.

### Key Entities _(include if feature involves data)_

- **Ijazah-track prices**: a teacher's price per session for 30, 45 and 60 minutes on their ijazah-track package.
- **Programme**: the ijazah enrollment with its offer (level, readiness, expected length, count, length, total price,
  sent and frozen times) *(2026-12-03, FR-794: the level, readiness and expected length are one field, the assessment's
  notes)*, its rate and 25 % fixed at the assessment, its state (awaiting offer, offered, active, paused,
  closed), and when paused, since when.
- **Order kind**: on each gateway order, «assessment», «rest in full» or «instalment», and for an instalment its month.
- **Month**: a numbered month of a programme, its sessions and amount, due when the previous paid month's last session
  ends, paid by one order.
- **Saved card**: a programme's (or student's) card token, encrypted, with the consent's time; deleted at a close, the
  end, or the account's deletion.
- **Charge attempt**: an automatic charge or retry for a month, its result (paid, soft decline, hard decline) and time.
- **Stop request**: package, teacher, reason, raised, decided (administrator, time, approved or declined), or withdrawn
  by a renewal.
- **Refusal request**: after the assessment, teacher, reason, decision.
  > *(Amended 2026-11-23, SRS DEC-112.)* None is raised: the refusal is a decided `no_offer` item, its reason the
  > administrator's record of what the teacher sent to support (FR-709); the kind's `refusal` value stays unused.
- **Free offer** *(added 2026-12-01, DEC-115)*: a track's free assessment offer: start, end (by hand, at its end date),
  the administrator, the numbers it started with, its period mode and days; one open per track.
- **Programme** *(amended 2026-12-01, DEC-115 to DEC-118)*: also its assessment's kind (paid, free, none), its free
  offer and any return, the three rates in force at its start, each party's postponement, and a «did not happen» claim
  with its session, reason and answer.
- **Pricing country, exchange rate, country discount** *(added 2026-12-15, SRS §3.6.4)*: a supported country with its
  currency and switch; a currency's units for one dollar, fetched or typed; a country's one current discount, its
  bearer and limits.
- **Price quote** *(added 2026-12-15, FR-808)*: what one enrollment's assessment, or its programme, was priced at, frozen.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-701**: In 100 % of runs on the stand-in, no regular session is held or opened for a month without a paid order.
- **SC-702**: In 100 % of runs, no month has two paid orders except through the case of FR-718, and every such case is
  visible to administrators.
- **SC-703**: A student renews a month by hand in under one minute from the notice.
- **SC-704**: In 100 % of failed charges, the student is notified within two minutes, and a hard decline is never retried.
- **SC-705**: Every release and every compensation amount of the programme equals DEC-81's and DEC-85's rule on a worked
  example of 10,000 EGP at 250 a session (350 of a 500 fee only when the student does not continue; 1,750 in full or 1,837.50 by months at the 21st of 41
  sessions; the rest; the full refund on a dropout).
- **SC-706**: Administrators find every paused package and stop request, oldest first, and decide one in under one minute.
- **SC-707**: No card detail (the token, the card number, the expiry) appears in any log, response or audit entry, in
  100 % of the suite's attempts; a card's last four digits and brand are shown to its student only.

## Assumptions

- The cycle runs on 2026-11-19 in B-M4's implementing session; the programme's batches (B-P1 onwards) run in track 2,
  on `ijazah_integrity_b`, the server beside the design week and the screens after it, all merged by 2026-12-04, or the
  programme moves to v1.1 (DEC-92).
- The automatic charge is a merchant-initiated charge on the saved card through the gateway's saved-card integration,
  not its subscription service (DEC-92); until the gateway's written answers, it runs on the stand-in behind the payment
  port, and the closed test renews by hand.
- The teacher's share held and released later rests on the owner's assumption of 2026-11-15 (ADR 0025 D8).
- A package has one weekly time (FR-BOOK-4), so one session a week.
- A refusal request approved after the assessment keeps the fee (the owner's answer, DEC-93). *(2026-11-23, SRS
  DEC-112: the refusal is the approved `no_offer` item; the fee is kept the same way.)*
- The assessment fee has no default; an ijazah-track package cannot be published until an Administrator sets it
  (the owner did not give the amount).
- A postponed or made-up session belongs to the month of its original session and is paid (G-6).
- A teacher's no-show at the assessment is made up (DEC-84), never refunded (G-7).
- A reopened package returns paused, awaiting a payment by hand, since the card was deleted at the close (G-8).
- Push uses DEC-70's existing payment-result kinds; no new kind is added.
- No ERD row or migration is written in this cycle; the data model is in this folder's `data-model.md` (plan), the
  migration and ERD rows (from 65, rules from 70) come with B-P1.
