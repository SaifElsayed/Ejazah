# Data model: the ijazah programme

One forward migration in B-P1 (`<stamp>_ijazah_programme`, stamped after `20261119124112` and after any track 1
migration merged first), with the new enum values committed first (the `20261108120000_sessions_pass:19-28`
precedent). Every timestamp is `timestamptz` and ends `_at`. Owners follow `packages/config/module-tables.json`. The
ERD gains a dated block at its end, rows from 65 and §15 rules from 70 (B-M4's reservation with B50); no version line
changes. One more in B-P2 (`<stamp>_programme_card_consent`, stamped after
`20261122111346_teacher_decision_histories`; ERD row 74, §15 rule 82; Q-4 (a), 2026-11-23).

## Changed: `packages` (catalog; R-503)

- New: `price_30_piasters`, `price_45_piasters`, `price_60_piasters` (bigint, > 0).
- `session_count`, `session_duration_minutes`, `price_piasters` become NULL-able.
- Check: a recitation package, or an ijazah-track package created while `programme_enabled` is off ⇒ the three old
  columns set and the three prices NULL. A programme package ⇒ the three prices set and the three old columns NULL.
- A new column `is_programme` boolean NOT NULL DEFAULT false tells the two ijazah kinds apart, so the check reads it.
- The migration changes no existing row. Flipping `programme_enabled` on deactivates the old ijazah-track packages
  (R-503).

## Changed: `payments` (payments; R-502, R-509)

- New: `kind` `order_kind` NOT NULL DEFAULT `package` (`package` · `assessment` · `rest_in_full` · `instalment`).
- New: `instalment_month` smallint NULL. A check: set (≥ 1) exactly when `kind = 'instalment'`.
- New: `attempt` smallint NULL (an automatic charge's attempt, 0–4) and `automatic` boolean NOT NULL DEFAULT false.
- New: `decline_kind` `decline_kind` NULL (`soft` · `hard`), set on a `failed` automatic order.
- New: `confirmed_at` timestamptz NULL: the confirm step's per-order marker (V-3).
- New (B-P2, T009): `card_consent_at` timestamptz NULL: the instant `saveCard` was ticked on a programme order;
  copied into `programme_cards.consented_at` by T013.
- New (R4, T051): `card_consent_version` text NULL, `terms_consent_at` timestamptz NULL, `terms_consent_version`
  text NULL: the two ticks' text versions and the second's instant, the request's, as `card_consent_at`; none on
  an `automatic` order.
- `gateway_order_id` becomes NULL-able, with a check: NULL only on an `automatic` order in `created` (until the
  gateway answers), `expired` (never answered), or `failed` with `decline_kind = 'hard'` (refused before the gateway,
  `no_payee`; PR #153 r3 Major 1). The unique index keeps non-NULL values unique (analyze N-3).
- An index on (`enrollment_id`, `kind`, `instalment_month`). Not unique: a second paid order for a month is recorded
  and goes to the case (FR-718).

## Changed: `sessions` (sessions; R-507)

- New: `programme_month` smallint NULL.
  - Set at generation for a programme's offer sessions (≥ 1).
  - NULL for the assessment (session 1) and for every non-programme session.
  - A make-up or a postponed session's new row copies its original's month.
- Rule 38 (`sequence_number >= 1`) is unchanged: the assessment is session 1 (R-501).

## Changed: enums

- `cancellation_reason` + `offer_declined`, `offer_lapsed`, `assessment_refused`, `programme_stopped`. Each frees the
  weekly time at once; none is in the occupancy's closing-hold list (`slot-occupancy.repository.ts:92-96`).
- `share_release_milestone` + `assessment`, `programme_stopped`.
- `enrollment_event_kind` + `programme_offered`, `programme_paused`, `programme_resumed`, `programme_reopened`.
- `payment_event_type` + `card_saved` (R-510).

## New: `programmes` (booking; one per programme enrollment)

| Column | Type | Rule |
|---|---|---|
| `enrollment_id` | uuid PK, FK → `enrollments` | an `ijazah_track` enrollment created by an assessment |
| `state` | enum `programme_state`: `awaiting_offer` · `offered` · `active` · `paused` · `closed` | |
| `offer_due_at` | timestamptz NULL | the delivered assessment's end + `programme_offer_hours` (24); derived by booking from session 1's current outcome chain (settled `done` or `student_no_show`, or its make-up's delivery) on every read while `awaiting_offer`, the column holding the last derived value (R-505, I-2 (a); B-P2, Q-3 (a) amended, 2026-11-23); an extension adds 24 h *(2026-12-23, SRS DEC-183, T079: after it the offer is late; `offer_closes_at`, NULL while the time is open, is the instant after which none is accepted, and `offer_asked_at` and `offer_reminded_at` the two pushes' instants)* |
| `fee_from_enrollment_id` | uuid NULL, FK → `programmes` | on a programme with no assessment, the pair's earlier programme on the track whose paid fee comes off this offer; written at the booking or as the offer is sent; named by one open or paid programme at most (ERD §15 rule 130; 2026-12-23, SRS DEC-186, T080) |
| `pay_by_at` | timestamptz NULL | the spec's «pay_by»: the offer's time + `programme_pay_rest_hours` (48), set at the offer (R-505); named `_at` by ERD §0 (B-P1, Q-A1 (a), 2026-11-22) |
| `level`, `readiness`, `expected_length` | text NULL (1–500) | set at the offer *(2026-12-03, T046: replaced by `assessment_notes`, see «B-MW (T046)» below)* |
| `offered_at` | timestamptz NULL | set once; the count (N+1), length and total frozen on the enrollment then |
| `month_count` | smallint NULL | ⌈N ÷ 4⌉, set at the offer |
| `payment_plan` | enum `programme_plan`: `in_full` · `monthly`, NULL until the first payment | |
| `months_paid` | smallint, default 0 | the highest paid month; in full = `month_count` |
| `next_due_at` | timestamptz NULL | the paid month's last session's end (`lastToEnd`) |
| `first_failure_at`, `retries_done` | timestamptz NULL, smallint 0–4 | the current month's automatic attempts (R-508) |
| `paused_at` | timestamptz NULL | set by the sweep; cleared by a payment; the reopen time on a reopen |
| `closed_at` | timestamptz NULL | set by the close hook (R-510) |
| `created_at`, `updated_at` | | |

Checks:
- state ∈ {`offered`, `active`, `paused`} ⇒ `offered_at` set;
- `paused_at` set ⇔ state = `paused`;
- `closed_at` set ⇔ state = `closed`;
- `months_paid` ≤ `month_count`.

An index on (`state`, `next_due_at`) for the sweep.

## New: `programme_requests` (booking; R-513)

| Column | Type | Rule |
|---|---|---|
| `id` | uuid v7 | |
| `enrollment_id`, `teacher_user_id` | uuid FKs | from the enrollment, never the input |
| `kind` | enum `programme_request_kind`: `stop` · `refusal` · `no_offer` (I-2 (a)) · `pay_blocked` (FR-706b) · `charge_unknown` (SRS DEC-113, B-P3) | `no_offer`, `pay_blocked` and `charge_unknown` are raised by the sweep, not by the teacher; `refusal` unused since SRS DEC-112 (below) |
| `reason` | text (1–500) | mandatory for `stop` and `refusal`; on a `no_offer` item, the administrator's record of why no offer was made, written at the decision (SRS DEC-112, below) |
| `status` | enum `programme_request_status`: `open` · `approved` · `declined` · `withdrawn` · `extended` (a `no_offer` or `pay_blocked` item only) | |
| `reported_at` | timestamptz NULL | the student's report of a late offer, on a `no_offer` item only (rule 129; 2026-12-23, SRS DEC-183, T079) |
| `decided_by_admin_id`, `decided_at` | | set together on approve or decline (a check) |
| `created_at`, `updated_at` | | |

A partial unique index on (`enrollment_id`, `kind`) WHERE `status = 'open'`; one on (`status`, `created_at`) for the
queue.

> *(2026-11-23, SRS DEC-112, the owner: «لا متخليش في زر رفض الطلب في التصميم / لازم بقى يخش يكلم الدعم من الاعدادات
> ومش هنوضحله ده»; «بس خلي جنب مفيش عرض السبب اللي العرض متعملش بسببه او اللي المعلم بعته يعني».)*
> - The `refusal` value is unused: `programme.request` takes `stop` only, and the refusal is an approved `no_offer`
>   item. It stays in `programme_request_kind`, with no enum migration (dropping a Postgres enum value means
>   recreating the type); no row of it is ever written.
> - The `no_offer` item's reason uses the existing `reason` column: nullable (`prisma/schema/booking.prisma:214`), and
>   rule 80's check (`20261122110318_ijazah_programme/migration.sql:258-260`) requires it only on `stop` and `refusal`
>   and bounds it to 1–500 when given, so writing it at a `no_offer` decision passes; no migration. «Mandatory when
>   deciding a `no_offer` item» is `programmes.decide`'s rule in the service, red first, not a database check (ERD §15
>   rule 80 as amended, changelog row 75).

## New: `programme_cards` (payments; R-510)

| Column | Type | Rule |
|---|---|---|
| `enrollment_id` | uuid PK, FK → `enrollments` | one card per programme |
| `token_encrypted` | bytea | `ColumnCipher`, column `programme_cards.token_encrypted`, the row id bound (R-DB-8) |
| `last4`, `brand` | text | shown to the student only |
| `consented_at` | timestamptz | the student's consent at the payment that saved it |
| `created_at`, `updated_at` | | |

The row is deleted by the close hook, at the programme's end, by the account's erasure, when the student turns the
automatic renewal off (DEC-95), and at a teacher's suspension, ban or departure (DEC-94).

## Settings (R-515)

Ten keys: the first eight with seed 95 → 103 (`programme_offer_hours` 24 among them); *(2026-11-24, B-P3, SRS
DEC-113: + `programme_charge_inquiry_tries`, 108 → 109; 2026-11-25, B-P4, SRS DEC-114: + `programme_pay_reminder_hours`,
109 → 110)*:
- `programme_enabled` (off);
- `assessment_price_piasters` (0) *(2026-11-22, B-P1 Q-B4 (a): named `_price_` because R-MONEY-6's lint refuses «fee» with an amount outside payments)*;
- `assessment_duration_minutes` (30);
- `programme_offer_hours` (24; since 2026-12-23 the hours after which the offer is late, SRS DEC-183);
- `programme_offer_limit_hours` (0: the offer's time is open) and `programme_offer_quiet_days` (7) *(2026-12-23, T079, SRS DEC-183; 176 → 178)*;
- `programme_pay_rest_hours` (48, from the offer);
- `programme_stop_request_days` (7);
- `programme_pay_reminder_hours` (12, 1 to 47; the student's reminder line before `payBy`, FR-708) *(2026-11-25, B-P4, SRS DEC-114)*;
- `programme_renew_early_days` (3);
- `programme_charge_retry_days` ([1,3,5,7]);
- `programme_charge_inquiry_tries` (6; unanswered asks about an automatic charge before the `charge_unknown` item) *(2026-11-24, B-P3, SRS DEC-113; listed 2026-11-25, B-P4)*.

A new registry unit `piasters`.

## State transitions (`programmes.state`)

- `awaiting_offer` →
  - `offered` (the offer, after the assessment's delivery);
  - closed by `assessment_refused` (an approved refusal), `offer_declined` (the student cancels), or an approved
    `no_offer` item;
  - closed by any of today's closings.
- `offered` →
  - `active` (the rest in full or month 1 paid by `pay_by_at`);
  - closed by `offer_declined`, `offer_lapsed` (`pay_by_at` passed unpaid; with a `pay_blocked` item open, only by its
    approval, FR-706b) or today's closings; a close withdraws an open item.
- `active` →
  - `paused` (the next month unpaid at its first occurrence);
  - `closed` (fully paid and completed through the completion gate, or today's closings).
- `paused` →
  - `active` (a month paid; an open stop request withdrawn);
  - `closed` (an approved stop, `programme_stopped`, or today's closings).
- `closed` → `paused` (an administrator's reopen of a `programme_stopped` programme).

Every close passes the close hook (R-510).

## B-FA (T024, 2026-12-01): the free assessment, recitation as a programme, the assessment's postponement

One forward migration, `20261130235000_free_assessment_and_recitation_programme`, stamped after
`20261129132754_remedy_lapsed_by_ruling`, its enum value committed first (the `20261108120000_sessions_pass`
precedent). SRS DEC-115 to DEC-118; ERD changelog rows 86 to 90, §15 rules 88 to 93; the owner's answers of
2026-12-01 on B-FA's conflict check. No row is deleted.

### New: `free_assessment_offers` (booking; the 55th table)

| Column | Type | Rule |
|---|---|---|
| `id` | uuid v7 | |
| `track` | `package_track` | one open offer per track: a partial unique on (`track`) WHERE `ended_at IS NULL` |
| `started_at`, `started_by` | timestamptz, FK `admin_users` | the turn-on |
| `ends_at` | timestamptz NULL | the end date typed in the turn-on dialog (Q-1 (a)), after `started_at` |
| `ended_at`, `ended_by`, `end_reason` | timestamptz, FK `admin_users`, enum `free_offer_end_reason` (`admin` · `end_date`), NULL | set together; `ended_by` exactly for `admin` |
| `period_mode` | enum `free_offer_period_mode` (`same_day_for_all` · `days_from_signup` · `none`) | chosen in the turn-on dialog, fixed for the offer (Q-2 (c)); `days_from_signup` counts from `users.created_at` (Q-3 (a)) |
| `period_days` | smallint NULL | NULL exactly for `none`, else 1 to 365 |
| `started_with` | jsonb | the count, the days and the daily cap at the turn-on: evidence only |
| `created_at`, `updated_at` | | |

DELETE and TRUNCATE revoked from the application role; UPDATE granted on `ended_at`, `ended_by`, `end_reason` and
`updated_at` only. A `LockedTable` (`platform/db/row-lock.ts`), after `makeup_times` and before `slot_holds`.

### Changed: `programmes`

- `assessment_kind` enum `assessment_kind` (`paid` · `free` · `none`) NOT NULL DEFAULT `paid`: every existing row
  `paid`; `none` a later recitation package with the same teacher (Q-9 (a)).
- `free_offer_id` FK `free_assessment_offers` NULL, set exactly when `free`; `free_returned_at` and
  `free_return_reason` enum `free_return_reason` (`teacher_cancelled` · `admin_cancelled` · `teacher_absent` ·
  `teacher_postponed_no_time`) NULL, set together. Counted = the student's programmes naming the open offer with no
  return.
- `student_postponed_at`, `teacher_postponed_at` NULL: the assessment's postponement, once per party.
- `not_held_by` (enum `role`), `not_held_at`, `not_held_reason` (1–500), `not_held_session_id` (FK `sessions`) NULL,
  set together: «the session did not happen», once per assessment; `not_held_answer` (enum `not_held_answer`:
  `agreed` · `refused`, Q-d4 (a)) and `not_held_answered_at` NULL, set together, only on a claim.
- `teacher_share_percent`, `assessment_teacher_percent` smallint NOT NULL and `half_release_percent` smallint
  (NULL exactly on recitation), each 0–100: the rates every later order reads, copied at the start from the
  assessment order the confirm step confirms (its share as both, its half; `insertAwaitingOffer`). The rows before
  B-FA are back-filled from their first processed assessment order only; the migration stops on any programme
  without one (Q-d1: no default; `ijazah_integrity_b` was recreated empty first, and `ijazah` waits for the
  same at its migrate).
- `track` `package_track` NOT NULL: the enrollment's `snapshot_track`, a declared cache (ADR 0027), held equal to it
  by the composite foreign key (`enrollment_id`, `track`) → `enrollments` (`id`, `snapshot_track`), ON UPDATE
  CASCADE, over a new unique (`id`, `snapshot_track`) on `enrollments`. A check: a recitation programme's
  `payment_plan` is NULL or `in_full` and its `month_count` NULL, so its `months_paid` stays 0 (Q-d2 (b)).

### Changed: `packages`

- `packages_programme_shape_check` on both tracks (its track clause dropped).
- `renewal_enabled` boolean NOT NULL DEFAULT false: the teacher's renewal switch (Q-8 (b) modified).
  *(2026-12-02, the owner's «لا انا عايز زر التجديد يكون لكل اشتراك», «يبقى شغال ديفولت»; lane r2; ERD changelog row 92.)*
  Superseded: the switch is each enrollment's, `programmes.renewal_enabled` (boolean NOT NULL DEFAULT true), and
  `packages.renewal_enabled` is dropped (migration `20261201115318_programme_renewal_switch`). There are no late lists:
  the teacher sees the late outcome before pressing (`renewalLateOpen`).

### Changed: enums

- `cancellation_reason` + `assessment_not_suitable` (the student's «no suitable time» after the teacher's
  postponement).
- New: `assessment_kind`, `free_offer_end_reason`, `free_offer_period_mode`, `free_return_reason`, `not_held_answer`.
- The compensation case's `assessment_refund_request` is no enum: `disputes.reason` is text and the value joins
  `COMPENSATION_REASONS` in code with T029 (Q-d3 (a)). T084's `ruling_after_close` (SRS DEC-203) likewise.

### Settings (114 → 128)

In track 2's seed block after `programme_pay_reminder_hours`, each with its registry `default` and its §3.14 row:
`recitation_programme_enabled` (0), `recitation_assessment_price_piasters` (0), `recitation_assessment_duration_minutes`
(30), `assessment_teacher_share_percent` (70, 0–100), per track (`recitation`, `ijazah`)
`free_assessment_count_<t>` (1, 1–100), `free_assessment_every_days_<t>` (1, 0–365, 0 = no limit) and
`free_assessment_daily_cap_<t>` (20 / 10, 0–10,000, 0 = no cap), `assessment_reschedule_days` (7, 1–28),
`assessment_not_held_claim_hours` (48, 1–72), `assessment_not_held_answer_hours` (48, 1–72),
`renewal_late_open_days` (7, 1 or more). The existing `assessment_price_piasters` and `assessment_duration_minutes`
keep their keys and are the ijazah track's.

*(2026-12-02, checked against `apps/api/src/platform/settings/registry.ts` and `tests/seed/seed.spec.ts`.)* The
registry now has 133 settings. B-FA added five more after these 14: `rate_limit_free_offer_switch` (129, T025),
`rate_limit_assessment_not_held` (130, T029), `assessment_no_time_cancel_days` (131, T029), `renewal_pay_days` (132,
T028) and `book_again_enabled` (133, T033). Since T034, `recitation_programme_enabled` defaults to 1 (was 0, above).

## B-MW (T036, 2026-12-02): one to seven weekly times, their swap and the next month

One forward migration, `20261202155654_multiple_weekly_times`, stamped after
`20261201115318_programme_renewal_switch`. ADR 0028 D1–D3, D5; SRS DEC-121 to DEC-125; ERD changelog rows 93 to 96,
§15 rules 95 to 100; the owner's answers of 2026-12-02 (`ejazah-tools\track2\b-mw\owner-decisions.md`). No row is
deleted. 55 → 57 tables; 58 → 60 enums.

### New: `enrollment_slots` (booking; the 56th table)

| Column | Type | Rule |
|---|---|---|
| `id` | uuid v7 | |
| `enrollment_id` | FK `enrollments` RESTRICT | never two current times on one day: a partial unique on (`enrollment_id`, `day_of_week`) WHERE `replaced_at IS NULL` |
| `slot_id` | FK `availability_slots` RESTRICT | the weekly time; a deactivation never takes it from the student (DEC-123) |
| `day_of_week` | smallint 0–6 | copied from the slot at the booking: the slot's stored day, the teacher's zone (Q-2) |
| `position` | smallint 1–7 | the order the student sees |
| `replaced_at` | timestamptz NULL | set when a swap, the offer or the next month left the time; the row is kept |
| `held_until_at` | timestamptz NULL | set only on a replaced time (check `enrollment_slots_held_until_check`): the end of the last session still on it; until then the time stays held and hidden from others (ADR 0028 D1, Q-a1 (a)) |
| `created_at`, `updated_at` | | |

DELETE and TRUNCATE revoked. The back-fill: every enrollment's `slot_id` at position 1 with its slot's day, one
already holding a time skipped. `enrollments.slot_id` stays as the first time (the booking's); a reader that means
«the times» reads this table.

### New: `enrollment_time_requests` (booking; the 57th table)

| Column | Type | Rule |
|---|---|---|
| `id` | uuid v7 | |
| `enrollment_id` | FK `enrollments` RESTRICT | one open request per enrollment: a partial unique WHERE `state = 'open'` |
| `sent_by` | enum `role` | the party who sent it |
| `kind` | new enum `time_request_kind` (`swap` · `next_add` · `next_swap`) | |
| `replaced_enrollment_slot_id` | FK `enrollment_slots` NULL | set exactly on `swap` and `next_swap` |
| `proposed_slot_id` | FK `availability_slots` | held while open |
| `state` | new enum `time_request_state` (`open` · `accepted` · `refused` · `withdrawn` · `expired` · `cancelled`) | an automatic closing is `refused` (§C3 24) |
| `answer_due_at`, `paused_at` | timestamptz NULL | the window; a suspension pauses it, the restore restarts it in full |
| `is_counted` | boolean DEFAULT true | false for a withdrawal within the grace minutes |
| `closed_at` | timestamptz NULL | set exactly once not open |
| `returned_at`, `returned_by_admin_id`, `return_reason` | NULL | an administrator's return to the sender's count, set together, the reason 1–500 |
| `created_at`, `updated_at` | | `created_at` is the send |

DELETE and TRUNCATE revoked. A party's count is derived from its rows (counted, not returned), never stored (R-DB-4).

### Changed: `slot_holds`

- `group_id` uuid NOT NULL, FK `slot_holds` RESTRICT: the lead hold's id, a single hold its own; back-filled `= id`;
  a BEFORE INSERT trigger `slot_holds_own_group` sets it to the row's `id` when an insert names none.
- The per-student unique `slot_holds_student_user_id_active_key` re-created under its name on
  (`student_user_id`) WHERE `released_at IS NULL AND id = group_id`: one active group per student (ADR 0028 D2,
  superseding ADR 0010 D6's index). The per-slot unique unchanged.
- *(2026-12-03, T040; owner-decisions §H 52 (3), Q-d2 (a); ERD changelog row 98, §15 rule 102.)*
  `preferred_duration_minutes` smallint NULL (30, 45 or 60) and `preferred_session_count` smallint NULL (≥ 1),
  check `slot_holds_preferences_check`: the student's preferences at `checkout.hold`, on a programme package's lead
  hold only; the confirmation, the free booking and `bookAgain` copy them to `programmes` from the enrollment's
  first lead hold.
  *(2026-12-03, T042, §H 58; ERD changelog row 99: `preferred_session_count` dropped with its bound; the length alone
  stays.)*

### Changed: `programmes`

- `preferred_duration_minutes` smallint NULL (30, 45 or 60) and `preferred_session_count` smallint NULL (≥ 1): the
  student's preferences at the booking, information only for the offer (Q-9).
  *(2026-12-03, T040, §H 52 (3).)* Copied from the lead hold's `preferred_*` when the programme is started.
  *(2026-12-03, T042, §H 58; ERD changelog row 99: `preferred_session_count` dropped; the length alone is copied.)*

### Settings (133 → 148, T037)

The fifteen keys of SRS §3.14's rows of 2026-12-02, in the seed after `book_again_enabled`; see the registry
(`apps/api/src/platform/settings/registry.ts`) for the names and bounds.

## B-MW (T046, 2026-12-03): the ijazah track booked again and the assessment's notes

One forward migration, `20261203190300_assessment_notes`, stamped after the last migration of T040–T042. SRS DEC-127,
DEC-128; ERD changelog row 97, §15 rule 101 (rule 78 as amended); spec FR-791 to FR-798; the owner's decisions of
2026-12-03 (`ejazah-tools\track2\b-mw\owner-decisions.md` §I 46–48). No row is deleted. 57 tables; 60 enums.

### Changed: `programmes`

- `assessment_notes` text NULL (1–1,000, not blank; `programmes_assessment_notes_check`): the teacher's «ملاحظات
  التقييم», set at the offer on both tracks and required by the offer's contract, replacing `level`, `readiness` and
  `expected_length`.
- Back-fill: each row's notes are the set ones of `level`, `readiness`, `expected_length` joined by a line break in
  that order (none set: NULL); the migration stops on a joined text above 1,000 characters. Then the three columns and
  `programmes_offer_words_check` are dropped (the old three are test data only, the owner's words).
- The pair's last notes: the teacher's offer read of a programme booked again (`assessment_kind = 'none'`) answers the
  notes of the pair's programme on the same track (the same student and teacher on `enrollments`, not deleted, and
  `programmes.track` equal to the new programme's) with the latest `offered_at` whose notes are set (the owner's
  «موافق» on (a), 2026-12-03, `owner-decisions.md` §I 51), read on the path `pairProgrammesOf` already reads; no new index (R-DB-9). The
  teacher's sent text is the new programme's own; the earlier rows are never changed.
- An ijazah programme booked again is a `none` programme as on recitation (no session 1, no fee); its plan is
  `in_full` or `monthly`. Its `teacher_share_percent`, `assessment_teacher_percent` and `half_release_percent` are
  the rates in force at the booking, `ijazah_half_release_percent` included, as the free ijazah booking copies them
  (FR-746, FR-791; the reviewer's ruling of 2026-12-03).
- The contracts' `level`, `readiness` and `expectedLength` stay deprecated (R-API-9; FR-797, the reviewer's ruling of
  2026-12-03): optional on output if `contract:snapshot --check` accepts it, else required, each carrying the notes'
  text; removed in a later task after the store's minimum build moves.

### Settings (148 → 149, T046)

`ijazah_book_again_enabled` (0 or 1, default 1): a top switch beside `book_again_enabled` (`topSwitches`), turned on and
off with the typed word; `book_again_enabled` reads on the recitation track only.

## B-MW (T042, 2026-12-03): the next month's times, the close causes, the cut event, the count dropped

The owner's «Approve all», typed 2026-12-03 in B-MW's implementing session (`owner-decisions.md` §H 54, §H 58,
§H 59); ERD changelog row 99, §15 rules 103 and 104 (rules 100 and 102 amended). One migration, four parts; one
enum added (61).

### Changed: `enrollment_slots`

- `leaves_at` timestamptz NULL: the student's next-month removal, or his kept-times choice under a lowered cap, on
  a current time; the end of the month's last held session at the choice. The time stays current and held until the
  month ends; the renewal does not carry it; it is freed once the renewal is confirmed without it (booking's
  occupancy), or by the enrollment's own release when the renewal lapses. Cleared when he takes it back before the
  renewal opens.

### Changed: `enrollment_time_requests`

- `close_cause` enum `time_request_close_cause` NULL (accepted · refused_by_receiver · withdrawn · expired ·
  cancelled_by_admin · closed_enrollment_ended · closed_time_inactive · closed_renewal_off · closed_at_renewal),
  written at every close and agreeing with `state` (check `enrollment_time_requests_close_cause_check`); NULL on
  the rows closed before.

### Changed: `enrollment_events`

- `enrollment_event_kind` gains `times_cut_at_renewal`; `slot_id` FK `availability_slots` RESTRICT NULL, plain
  index, set exactly on that kind (check `enrollment_events_slot_check`): one row per weekly time a lowered cap cut
  at a renewal's opening, on the ended enrollment.

### Changed: `slot_holds` and `programmes`

- `preferred_session_count` dropped from both, with its bound (`slot_holds_preferences_check` and
  `programmes_preferences_check` re-created on the length alone); the refusal `preferred_count_above_month` is
  removed (§H 58). A recitation offer is exactly 4 × N sessions (§H 54).
