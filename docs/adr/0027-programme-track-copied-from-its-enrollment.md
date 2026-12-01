# ADR 0027 — `programmes.track` is the enrollment's track, copied so the database holds recitation to «in full»

**Status:** accepted · **Date:** 2026-12-01 · **Decided by:** the owner, 2026-12-01 («خلاص توكلل على الله موافق على الكل»,
typed in B-FA's review session on lane d's questions, Q-d2 (b); `ejazah-tools\track2\b-fa\owner-answers.md`, «Lane d
questions») · **Amends:** constitution R-DB-4 (its declared caches), ERD `programmes` (§5, §15 rules 90 and 92) · **Rests
on:** SRS DEC-116; `specs/006-programme/tasks.md` T024

## Context

R-DB-4 forbids storing a derived value except the declared caches, «and never add another without an ADR». R-DB-5
forbids leaving to code alone a cross-field invariant a check constraint can hold.

SRS DEC-116 makes recitation a programme paid in full only. The plan lives on `programmes.payment_plan` (with
`month_count`, the months of a programme paid by months), and the track lives on `enrollments.snapshot_track`. A check
constraint reads one row, so «a recitation programme is never paid by months» could not be a check: only the service
would hold it, and a bug in a later pay or renew path would write a monthly recitation programme unnoticed.

Lane d of B-FA asked (Q-d2) whether to leave it to the service, add a trigger, or copy the track onto the programme.
The owner chose the copy.

**Worked example.** A recitation programme: 12 sessions at 200 EGP, fee 300, the offer 2,400 paid in full. Its row
reads `track = 'recitation'`, `payment_plan = 'in_full'`, `month_count` NULL. A write of `payment_plan = 'monthly'` or
of a month count on it is refused by the database. An ijazah-track programme of 40 sessions by months keeps
`payment_plan = 'monthly'`, `month_count = 10`, as before.

## Decision

- `programmes.track` (`package_track`, NOT NULL) is the enrollment's `snapshot_track`, copied when the programme is
  written (`insertAwaitingOffer`, the confirm step's start of the programme) and back-filled from the enrollment by
  migration `20261130235000_free_assessment_and_recitation_programme`.
- The database keeps it equal to the enrollment's: a composite foreign key `(enrollment_id, track)` →
  `enrollments (id, snapshot_track)`, `ON UPDATE CASCADE`, `ON DELETE RESTRICT`, over a new unique index
  `enrollments_id_snapshot_track_key`. A programme can never name another track than its enrollment's, and the copy
  cannot drift: `snapshot_track` never changes, and if it did the cascade would carry it.
- With the track on the row, the checks hold what R-DB-5 asks:
  - `programmes_recitation_in_full_check`: a recitation programme's `payment_plan` is NULL or `in_full`, and its
    `month_count` is NULL;
  - `programmes_rates_check`: its `half_release_percent` is NULL exactly on a recitation programme.
- It is a declared cache in R-DB-4's list, beside `sessions.teacher_user_id` / `student_user_id`, copied from the
  enrollment for the same reason (ADR 0010).
- The schema gate's `DECLARED_CACHES` names it (`scripts/schema-check.ts`), so a missing or retyped column fails the
  gate.

## Consequences

- **Constitution.** R-DB-4's list of declared caches names `programmes.track` and cites this ADR. The version line is
  left to the integration's version pass (`tracks-coordination.md` §3).
- **ERD.** §0's conventions, the `programmes` table (§5), §15 rules 90 and 92 and changelog row 88 name it.
- **Code.** Every writer of a programme sets the track: today `insertAwaitingOffer` (from the enrollment); B-FA's free
  booking and `bookAgain` (T026, T028) through the same writer. A recitation programme paid in full keeps
  `month_count` NULL, so `months_paid` stays 0 on it (rule 78 bounds it by the month count); T027 and T028 mark a
  recitation programme paid by its state and plan, not by `months_paid`.
- **Cost.** One unique index on `enrollments` and one foreign key check on each programme write; no lock beyond the
  key-share the foreign key takes on the enrollment, which every writer already holds `FOR UPDATE` (kernel.md, the
  confirm step's row).
