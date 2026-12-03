# ADR 0028 — An enrollment owns one to seven weekly times, swapped by request inside each month

**Status:** accepted · **Date:** 2026-12-02 · **Decided by:** the owner, 2026-12-01 in B-FA's review session («من ميعاد
ل 7 مواعيد / مينفعش ميعادين في نفس اليوم / في دفعة لوحدها») and 2026-12-02 in B-MW's review session (his answers on
B-MW's conflict check, «موافق ابعت», and on its open items; `ejazah-tools\track2\b-mw\owner-decisions.md`) ·
**Amends:** [ADR 0010](0010-database-refuses-double-booking.md) D1 (its illustration) and D6 (the per-student index),
[ADR 0024](0024-assessment-and-ijazah-programme-by-instalments.md) D2 (a month's sessions) · **Rests on:** SRS DEC-121
to DEC-125; `specs/006-programme/tasks.md` T036–T045

## Context

Today an enrollment has one weekly time: `enrollments.slot_id`, held by one `slot_holds` row, and the database refuses
a second active hold per student (ADR 0010 D6, `slot_holds_student_user_id_active_key`). Generation makes one session
a week from it; a month is four sessions (SRS DEC-93), in the confirm job (`SESSIONS_PER_MONTH`) and `packages/money`
(`SESSIONS_PER_PROGRAMME_MONTH`). B-FA left the hook: `WEEKLY_TIMES_PER_ENROLLMENT = 1`.

The owner wants one to seven weekly times per enrollment, never two on one day, chosen at the assessment's booking,
swapped mid-subscription by a request the other party accepts, and changed at a recitation renewal.

**Worked example.** Ijazah, 250 EGP a 45-minute session, fee 500, offer 40 sessions = 10,000 → 237.50 a session after
the fee. Times Sunday and Tuesday (N = 2): a month is 8 sessions, 5 months of 1,900. Times Sunday, Tuesday, Thursday
(N = 3): 2,850, 2,850, 2,850, 950. A month running the 1st to the 28th with a Tuesday swapped for a Thursday: the
Tuesday 25th moves to Thursday 27th; a Tuesday swapped for a Sunday moves to Sunday 23rd, never 30th.
*(Note 2026-12-03, B-MW lane e2 at the reviewer's request: «Thursday 26th» corrected to «Thursday 27th»; the
Thursday after Tuesday the 25th is the 27th.)*

## Decision

### D1 — `enrollment_slots`
One row per weekly time of an enrollment: `enrollment_id`, `slot_id`, `day_of_week` copied from the slot, `position`,
`replaced_at`, `held_until`. A partial unique on `(enrollment_id, day_of_week) WHERE replaced_at IS NULL` holds «never
two on one day» in the database (the slot's stored day, the Teacher's zone). A time left by an accepted swap keeps its
row with `replaced_at` and `held_until` (the end of the last session still on it), so it stays held and hidden from
others until then. `enrollments.slot_id` stays as the first time (the booking's); the migration back-fills every
enrollment at position 1.
*(Note 2026-12-02, the owner's Q-a1 (a): the column is named `held_until_at`, ERD §0.)*
*(Note 2026-12-03, the owner's «تمام موافق», typed 2026-12-03 in B-MW's review session; `b-mw\owner-decisions.md` §H 45: the offer may swap a time. The old row gets `replaced_at` = the offer's instant
with no `held_until_at` (freed at once, as a removal); the new time is a current row at the old one's `position`,
`created_at` = the offer's instant, held from the offer and freed with the Enrollment when the offer lapses or is
declined. The offer locks the new times' slots in one call in id order, after the Teacher's `users` row and before the
programme (kernel.md's offer row). Swapping `enrollments.slot_id` is refused `first_time_kept` until lane d's Q-d1 is
answered.)* *(Superseded the same day by the next note.)*
*(Note 2026-12-03, the owner's «Approve all four», typed 2026-12-03 in B-MW's implementing session;
`b-mwowner-decisions.md` §H 52 (2), Q-d1 (a): when the offer removes or swaps the booking's first time,
`enrollments.slot_id` moves to the first kept time (the student's order, a swapped time in its place), in the offer's
transaction under the Enrollment's lock, so the old time is freed at once; the column then means «the first kept
time». The interim `first_time_kept` refusal is gone, never released. The move takes no slot's lock: the new first
time is already the Enrollment's own.)*
*(Note 2026-12-03, the owner's «Approve all», typed 2026-12-03 in B-MW's implementing session; `ejazah-tools\track2\b-mw\owner-decisions.md` §H 59 (1);
ERD changelog row 99: `enrollment_slots.leaves_at` records the student's next-month removal and his kept-times choice
under a lowered cap. The time stays current until the month ends and is not carried into the renewal; it is freed
once the renewal is confirmed without it, or by the Enrollment's own release when the renewal lapses.)*

### D2 — Grouped holds
`slot_holds.group_id` (the lead hold's id; a single hold is its own group). The per-student active unique moves to
`(student_user_id) WHERE released_at IS NULL AND id = group_id`: one active **group** per student, so «one checkout»
(FR-BOOK-12) keeps its meaning with N holds. The per-slot unique of ADR 0010 D1 is unchanged. A group is placed,
released and converted together. **Supersedes ADR 0010 D6's index.**

### D3 — `enrollment_time_requests`
One row per request: the enrollment, the party who sent it, its kind (`swap`, `next_add`, `next_swap`), the replaced
time (for a swap), the proposed slot (held while open), its state, the answer deadline (paused by a suspension), the
counted flag and the Administrator's return. A partial unique keeps one open request per enrollment. A party's count
is derived from the rows, never stored (R-DB-4).
*(Note 2026-12-03, `ejazah-tools\track2\b-mw\owner-decisions.md` §H 59 (2); ERD changelog row 99: every close records its cause, `close_cause`, beside its
state: the receiver's answer, the sender's withdrawal, the expiry, an Administrator's cancel, or an automatic close.)*

### D4 — Generation and the month
Generation merges the N times in instant order. A month is the 28 days from its first session as first generated, an
anchor that never moves, read in the Teacher's zone, in four 7-day blocks; a swapped session moves to the new weekday
inside its own block, and a move whose date falls outside [anchor, anchor + 28 days) is refused (the session keeps its
time, the refusal logged). A month is four sessions per weekly time (DEC-122).
*(Note 2026-12-03, the owner's «أيوه 4 بالظبط»; `ejazah-tools\track2\b-mw\owner-decisions.md` §H 54, §H 58: a recitation offer is exactly 4 × N sessions,
not at most, and a recitation renewal 4 × the next month's N; the Student states no preferred count, on either track.)*

### D5 — One zone per enrollment
All times of an enrollment share the Teacher's zone (`snapshot_slot_timezone`); times of two zones are refused
(`weekly_times_mixed_zones`, logged; rare).

### D6 — Locks
All of an enrollment's slots are locked in one `lockRows` call (id order); `kernel.md`'s one lock order is unchanged;
the request row is locked after the enrollment.

## Alternatives rejected
- **N enrollments, one per time:** splits one offer, one price and one chat into N; the months and the count would no
  longer be one programme's.
- **An array of slot ids on `enrollments`:** no foreign key, no same-day unique, no history of a replaced time.
- **A separate hold-group table:** a 58th table for what one column and a partial unique predicate hold.

## Consequences
- 55 → 57 tables; 15 settings (133 → 148); `CONFLICT` causes only, no new error code.
- Every reader of `enrollments.slot_id` that means «the times» reads `enrollment_slots` (occupancy, restore, release,
  make-up, renewal); a reader that means «the first time» may keep the column.
- Nothing about money moves on a swap: the count, price and length are unchanged.

## Documents amended
SRS FR-PROFILE-9, FR-BOOK-9, FR-BOOK-10, FR-BOOK-12, FR-BOOK-13, FR-BOOK-14, FR-BOOK-16, FR-BOOK-17, DEC-93, §3.14,
§14 (DEC-121 to DEC-126); ADR 0010 D1 and D6; ADR 0024 D2; ERD (lane a's commit); `specs/006-programme/` spec.md and
tasks.md.
