---
description: 'Task list for the ijazah programme — the assessment and prepaid monthly instalments'
---

# Tasks: The ijazah programme — the assessment and prepaid monthly instalments

> **Amended 2026-11-21 (the owner's decisions on the full-codebase review; SRS DEC-100 and DEC-92 as amended; PLAN.md).** The programme ships in the first release, built before the design week and the store's preparation, its screens on today's design. The lines below that say «beside the design week», «the screens after it, on the new design» or «merged by 12/4, else v1.1» are replaced by this; the fallback to v1.1 is removed.

**Input**: Design documents from `/specs/006-programme/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Included.
- **Full TDD** (each spec red first on its own, negatives red under a named mutant, every mutant restored and
  `cmp`-checked) for money and time: T001, T002, T004, T005, T006, T007, T008, T009, T010, T011, T012, T013, T014, T015, T016,
  T017.
- **Lighter specs** (a render or behaviour spec per screen, Arabic and English) for T019, T020, T021.
- `advance-programmes` and the changed jobs have their double-run specs (R-API-14).
- **Adversarial (R-PROC-5):** every task that adds a user procedure registers it in `tests/adversarial`, both gender
  directions, in its own batch; T022 is only the final reach check.
- DB specs run on `ijazah_integrity_b` only (track 2).

**Organization**: the foundations, then the stories of spec.md in priority order, then the screens and the proofs,
in the batches B-P1 to B-P4. DEC-92: the server beside the design week, the screens after it; all merged by 12/4,
else v1.1. At most six tasks a batch, a task in at most two lanes. Revised after the analysis of 2026-11-19
(`ejazah-tools\track2\b-m4\analyze-triage.md`) and DEC-94.

**The owner's answers (all settled, 2026-11-19).** DEC-92 (Q-1 to Q-4), DEC-93 (clarify), and DEC-94:
- the assessment's share;
- the 48 hours from the offer;
- the offer within 24 hours, else an Administrator item (I-2 (a));
- the fee seeded 0 (P1 (a));
- the old ijazah packages deactivated when `programme_enabled` is turned on (P2 (a), T002);
- the switch (I-3);
- the student's own weekly time protected (U-1);
- FR-PROFILE-8 for the programme (I-1);
- a teacher suspended, banned or gone handled as today (G-4): a suspension pauses (no due, no charge, no retry, no pause; the card deleted); a ban, a departure or an Administrator's end of a suspended programme ends it, with DEC-85's full refund;
- PR #153's review, round 1 (the owner's «Approve all», 2026-11-20): every finding fixed, and the student can turn the
  automatic renewal off (Major 4 (a), DEC-95).

No open question remains.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on incomplete work).
- **[Story]**: US1–US9 of spec.md (US7–US9 added 2026-12-01, B-FA).
- A task of another file is written `003:T105`; a bare id is this file's. Every task names its file paths.

## Path Conventions

`apps/api/src/` (`modules/<module>/`, `platform/`, `surfaces/`, `jobs/`, `main.ts`, `worker.ts`), `apps/mobile/src/`,
`apps/admin/src/`, `packages/contracts/src/`, `packages/money/src/`, `prisma/`, `tests/`.
- Batches are cut from `develop` after `003:T108`'s PR merges, as `Ejazah_app/006-programme/<ids>`.
- The integration owns, each in a `006:` block:
  - `main.ts`, `worker.ts` (the new job's registration);
  - `surfaces/context.ts`, `app.router.ts`, `admin.router.ts`;
  - `packages/contracts/src/index.ts`;
  - the snapshot.

## Phase 1: Foundations (B-P1)

- [x] T001 The migration, the schema and the ERD (data-model.md; R-501, R-502, R-503, R-507, R-510, R-513):
  - A forward migration stamped after the latest merged one, the enum values committed first:
    - `order_kind`, `decline_kind`, `programme_state`, `programme_plan`, `programme_request_kind`,
      `programme_request_status`;
    - `cancellation_reason` + 4, `share_release_milestone` + 2, `enrollment_event_kind` + 4,
      `payment_event_type` + `card_saved`.
  - Then:
    - `payments.kind`, `instalment_month`, `attempt`, `automatic`, `decline_kind`, `confirmed_at`, and
      `gateway_order_id` made NULL-able under its check (automatic `created`, `expired`, or `failed` with
      `decline_kind = 'hard'` only; N-3, PR #153 r3 Major 1);
    - `packages.is_programme` and the three prices, with the three old columns made nullable under the check;
    - `sessions.programme_month`;
    - `programmes`, `programme_requests`, `programme_cards` with their checks and indexes.
  - No existing row is changed (P2 (a): the old ijazah packages are deactivated by turning the switch on, T002).
  - `prisma/schema/{base,booking,catalog,payments,sessions}.prisma`; `packages/config/module-tables.json`.
  - `docs/ERD.md`: a dated block at its end, rows from 65 and §15 rules from 70.
  - `tests/seed/seed.spec.ts` table count 45 + 3.
  - A migration spec red under a mutant migration.
  > **B-P1's conflict check, Q-2 (a) (the owner, 2026-11-22, «موافق على س2 وس3 وس4 (أ)»).** `gateway_order_id`
  > NULL-able as written; the reads that need a string (`modules/payments/checkout.repository.ts`,
  > `payments-monitor.repository.ts`) refuse a NULL with an invariant error until T014 writes one; the monitor's contract
  > stays `string` (T014/T018 widen it). ERD rows 65–73 and §15 rules 70–81 (R1a: rows 62–64, rules 67–69, agreed
  > 2026-11-22); the ERD footer, `module-tables.json`, `tests/seed/seed.spec.ts:346` 45 → 48 and
  > `tests/seed/migrate-from-empty.spec.ts:96` 48 → 51 (50 and 53 at the second merge with R1a).
  > **Done (B-P1, 2026-11-22).** Migration `20261122110318_ijazah_programme` (the enum values first): `payments`'
  > six columns with `gateway_order_id` NULL-able under rule 72, `packages.is_programme` and the three prices (rules
  > 73–74), `sessions.programme_month`, `programmes`, `programme_requests`, `programme_cards`; ERD rows 65–73, rules
  > 70–81, the footer 51; `module-tables.json`; the seed spec 48 tables, `migrate-from-empty` 51. `programmes.pay_by_at`
  > (Q-A1 (a): ERD §0's `_at`), `month_count` kept as a snapshot (Q-A2 (a), `schema-check.ts`). The two Q-2 readers refuse
  > a NULL gateway id. `ijazah_integrity_b` rebuilt from empty on the owner's word (2026-11-22). The migration spec: 61
  > cases, each red against the base and under 19 mutants.
- [x] T002 [P] The settings and the switch (R-515; FR-732; I-3, P1 (a)):
  - `apps/api/src/platform/settings/registry.ts`:
    - a new unit `piasters`;
    - the eight keys in track 2's block, `programme_enabled` off, `assessment_price_piasters` 0 = unset, `programme_offer_hours` 24;
    - if the bounds shapes refuse a boolean, a `count` 0/1.
  - `prisma/seed.ts` after `postponement_interval_weeks` (`:185`); `tests/seed/seed.spec.ts` 95 → 103.
  - Both admin catalogues' labels (`tests/admin-i18n/settings-labels.spec.ts`).
  - Turning the switch on deactivates every old-style ijazah-track package (`modules/catalog/packages.service.ts`, an
    audited effect of the setting's change, logged once). It gates only new programme packages and new assessments;
    turning it off stops no running programme and reactivates nothing (N-4), red first.
  > **B-P1's conflict check, Q-3 (a)(a) and Q-6 (the owner, 2026-11-22; SRS DEC-110).** The switch's effect is a
  > catalog entry called by `settings.update` on its transaction, its own audit entry `packages.retired_by_switch` with
  > the count, and one log line `{ adminId, count }`. While the switch is on, `teacher.packages.update` refuses
  > reactivating an old-style ijazah package with a named code, red first; turning it off reactivates none. Q-6 («تظهر
  > جنيه فقط»): the unit `piasters` is shown and typed in pounds only, with no «قرش» label, and stored in piasters:
  > `apps/admin/src/pages/settings/words.ts` `boundsText`, `draftOf` and `parsedDraft` convert it, the value shown
  > through `formatPounds` (`lib/format.ts`), typed with at most 2 decimals and × 100 to whole piasters; a spec in
  > `pages/settings/settings.spec.tsx` red first («150» typed stores 15000), and a negative under a mutant. Outside
  > files: `modules/admin/settings.service.ts`, `admin/index.ts`, `admin/settings.router.ts`, `modules/catalog/index.ts`,
  > `apps/admin/src/pages/audit/actions.ts`, `packages/contracts/src/admin/settings.ts`,
  > `apps/admin/src/pages/settings/words.ts`, `apps/admin/src/pages/settings/settings.spec.tsx`. Settings 95 → 103 (107
  > at the second merge with R1a).
  > **Done (B-P1, 2026-11-22).** The eight keys (`assessment_price_piasters` by Q-B4 (a), R-MONEY-6), the seed 103,
  > both catalogues; the switch's turn-on deactivates the old ijazah packages on its own transaction (audit
  > `packages.retired_by_switch` with the count, one log line); `programme_switch_on` refuses a reactivation while it is
  > on; the fee shown and typed in pounds only (`packages/money`'s `piastersOfPoundsText`/`poundsText`, Q-B1 (a)); kernel.md's
  > `006:T002` row.
  > **Amended 2026-12-01 (the switches redesigned; the owner, typed in B-FA's implementing session 2026-12-01: «يعم الباقة الجديدة هي المعتمدة في المسار مفيش حاجة اسمها مسار قديم بدون برنامج خلاص انساه / ومفيش حاجة اسمها يقدروا يعملوا البرنامج القديم بعد الوقف / انا عايز زرارين زر بيوقف انشاء باقات مسار تسميع جديدة عند فتحه وزر بيوقف انشاء باقات اجازة جديدة عند فتحه / بنفس مواصفات الازرار لكن زر البرنامج ده مينفعش»; his «ايوة صح» on the three points (on = new packages may be created, off = refused; off, existing packages stay shown and bookable and running enrollments go on; both on by default); on a teacher's own inactive package reactivated while off, his «لا مينفعش يفتحها», typed in B-FA's review session 2026-12-01 (it replaced his «موافق عالاتنين», «allowed»); SRS DEC-94's second note, FR-764; T034). Stays [x].** `programme_enabled` now means «creating new ijazah-track packages», 1 by default; its turn-on deactivates no old-style package and records no `packages.retired_by_switch` entry (`retirePreProgrammeIjazahPackages` removed).
- [x] T003 [P] The contracts (contracts/*):
  - `packages/contracts/src/programme.ts`, `packages/contracts/src/admin/programme.ts`;
  - the package output as a union by track (recitation and pre-switch ijazah unchanged, non-null; K-3);
  - discovery, slots, monitor and restore changes;
  - `idempotent-procedures.ts`;
  - every refusal code named;
  - the snapshot regenerated.
  > **B-P1's conflict check, Q-4 (a) (the owner, 2026-11-22).** The union's discriminant is `isProgramme`; the mobile
  > readers the type check names narrow to today's member until B-P4's screens (T019, T020).
  > **Done (B-P1, 2026-11-22).** `programme.ts`, `admin/programme.ts`, the package union on `isProgramme`, the enum
  > members, the monitor's optional fields, `idempotent-procedures.ts`'s eight mutations, the snapshot. The money names
  > carry `_piasters` (R-MONEY-2; the fee `assessmentPrice_piasters`, R-MONEY-6 (b); Q-C1). Six phone readers narrow to
  > today's member until B-P4.
- [x] T004 [US1] The three prices and the catalogue (FR-704, FR-704a; R-503, R-516), behind `programme_enabled`:
  - `modules/catalog/packages.service.ts`, `packages.repository.ts`, `packages.router.ts`: a programme package takes
    `prices {m30, m45, m60}`; publishing is refused `assessment_fee_unset` while the fee is 0.
  - Discovery: `assessmentFee`, `priceRange`.
  - DEC-88's average per length (T113's read).
  - Every reader of the three old columns branches on `is_programme`.
  - Adversarial registrations of the changed reads.
  > **B-P1's conflict check, Q-5 (a) (the owner, 2026-11-22, «س5 (أ) تمام»).** A programme package is created or
  > activated only while the fee is above 0 (`assessment_fee_unset`; a draft allowed); discovery and `booking.slots`
  > show none while the fee is 0 or the switch is off. Platform-funded promotions are v1.1.
  > **Done (B-P1, 2026-11-22).** Packages by shape (`PackageRow`, `BookablePackage` unions), `programmeAvailabilityOf`,
  > `priceForLength`; the create/update rules (`programme_switch_on`, `programme_disabled`, `assessment_fee_unset`, a draft
  > allowed); discovery's `prices`, `priceRange`, `assessmentPrice_piasters`, none shown while closed; DEC-88's programme
  > pool (kept counting while the switch is off, the owner's (a)); the nearest slot at the assessment's length. Q-D1 (a):
  > one advisory key `programme-switch` taken by an old-style create or edit and by the turn-on (kernel.md `006:T004`).
  > **Follow-up (PR #156 r1 nit, 2026-11-22).** `catalog/discovery.service.ts` `highestOf` compares piasters beside
  > `packages/money`'s `lowest`; a `highest` in `packages/money` keeps the pair together. A file outside B-P1's list,
  > so it waits for the batch that next touches discovery's price range, red first on its own spec.
  > **Amended 2026-12-01 (the switches redesigned; the owner, typed in B-FA's implementing session 2026-12-01: «يعم الباقة الجديدة هي المعتمدة في المسار مفيش حاجة اسمها مسار قديم بدون برنامج خلاص انساه / ومفيش حاجة اسمها يقدروا يعملوا البرنامج القديم بعد الوقف / انا عايز زرارين زر بيوقف انشاء باقات مسار تسميع جديدة عند فتحه وزر بيوقف انشاء باقات اجازة جديدة عند فتحه / بنفس مواصفات الازرار لكن زر البرنامج ده مينفعش»; his «ايوة صح» on the three points (on = new packages may be created, off = refused; off, existing packages stay shown and bookable and running enrollments go on; both on by default); on a teacher's own inactive package reactivated while off, his «لا مينفعش يفتحها», typed in B-FA's review session 2026-12-01 (it replaced his «موافق عالاتنين», «allowed»); SRS DEC-94's second note, FR-764; T034). Stays [x].** Every new package is a programme package; the old-style create is refused in either state, and the switch's off refuses a create `package_creation_off`. `programmeAvailabilityOf` reads only the fee and the length: the switch no longer closes a track's booking. The switch's advisory key is taken by every create.
- [x] T005 [US1] The assessment's booking and confirmation (FR-701, FR-702; R-504, R-511; U-1):
  - **Slots:** `modules/booking/booking-slots.service.ts:198` and `holds.service.ts:505` take a weekly time of length ≥
    the assessment's for a programme package, and refuse one overlapping the student's own active
    programme's weekly time (active = `awaiting_offer`, `offered`, `active`, `paused`). The same time is excluded from
    the make-up proposal and counter options and the postponement's placement of the student's other enrollments
    (`modules/sessions/remedy-offer.service.ts`, `remedy.service.ts`, `postponement.service.ts`; sessions' area,
    coordinated; N-12).
  - **The order:** `modules/payments/checkout.service.ts` `#createAndRecord` writes an `assessment` order, gross = the
    fee, with the rate and 25 % read as today.
  - **Confirmation:** `jobs/confirm-enrollment.ts` generates session 1 only, at the assessment's length
    (`sessions/generation.service.ts`, `GenerationPlan {count: 1, firstSequenceNumber: 1}`).
  - **The programme row:** `modules/booking/programmes.*` writes it `awaiting_offer`; the snapshot holds count 1, the
    assessment's length and the fee.
  - **Snapshot readers:** the inventory of `snapshot_session_count`/`duration`/`price` readers is written and each is
    tested for a one-session enrollment (U-8).
  - Adversarial registrations.
  > **B-P1's conflict check, Q-7 (a) (the owner, 2026-11-22, «س7 أ»).** The outside files of T005 and T006 named in the
  > conflict check are approved; any further one is batched at the lane's end.
  > **Done (B-P1, 2026-11-22).** `booking/programmes.*`; a programme package booked as its assessment (one session at
  > `assessment_duration_minutes`, the fee) on the sheet, the hold, the summary, current, pay and retry; the student's
  > active programme time busy everywhere (U-1) and for the make-ups (N-12, `EnrollmentSide.programmeTimesOf`); the order
  > `kind = 'assessment'`; session 1 only and the row `awaiting_offer`. A closed programme answers an empty slot list (the
  > hidden-times rule, Q-5 (a)). The U-8 inventory: `ejazah-tools\track2\runs\b-p1\lane-e\u8-inventory.md` (21 readers).
- [x] T006 The confirm step by kind (FR-718; R-502; V-3), `jobs/confirm-enrollment.ts:229-284`:
  - the per-order marker `payments.confirmed_at`;
  - expected kinds skip the cover and case gates; one paid during an open `teacher_suspended` or `student_suspended`
    case opens a case instead of generating (PR #153 r1 Minor 2);
  - a no-hold path for `rest_in_full` and `instalment` (generation only, under the enrollment's lock, from max+1 with
    `programme_month`);
  - a second paid order for a paid month → `duplicate_payment`;
  - a refused generation never cancels a programme (the order stays paid, a case, a log line);
  - `package` orders unchanged.
  - Specs: a replay; month m+1 paid while m's case is open; two paid events for one month (DB race).
  - The kernel.md row for programme → enrollment → payment (`specs/004-sessions/contracts/kernel.md`, coordinated with
    track 1).
  > **Follow-up (PR #153's review, round 3, outside the round; the review session's word, 2026-11-20).** Unverified: the
  > close hook (R-510) sets `programmes.state` from booking's cancel path, and the termination subscriber reaches that
  > path holding the enrollment's lock, which would be enrollment → programme, the reverse of kernel.md's programme →
  > enrollment. T006's kernel.md row states where the close hook takes the programme's lock (before the enrollment's,
  > or a key-share that cannot deadlock), with a DB race spec of a termination against the sweep. Passed to the
  > money-lane review. Not scheduled apart from T006.
  > **B-P1's conflict check (2026-11-22).** The close hook's lock order stays with the 11/30 money review; T006's
  > `kernel.md` row states the confirm step's own order only.
  > **B-P2 (the owner, 2026-11-23, «موافق على الكل (أ)», Q-2 (a)).** The close hook's lock order is settled in T008
  > (the programme before the enrollment on every cancel path), with its race spec; the 11/30 money review checks it.
  > **Done (B-P1, 2026-11-22).** The per-order `confirmed_at`; the expected kinds skip the cover and case gates; a month
  > paid during an open suspension case opens `party_restricted` (PR #153 r1 Minor 2's precedent); the no-hold path from
  > max+1 with `programme_month`; a second paid month → `duplicate_payment`; a refused generation opens a case and cancels
  > nothing; the programme row locked by `enrollment_id` (`row-lock.ts`); kernel.md's T006 row (T008's close hook takes
  > the same order).
  > **Integration note (B-P1, 2026-11-22).** `specs/004-sessions/contracts/kernel.md:9`'s one-order list does not name
  > `programmes`; T006's row states it. The shared line is track 1's too, so it is amended at an integration both
  > tracks agree.

## Phase 2: The offer, the first payment and the money (B-P2)

- [x] T007 [US2] The offer (FR-705; R-506), `programme.offer`, in `modules/booking/programmes.service.ts`,
  `programmes.repository.ts`, `programmes.router.ts`:
  - **The harness first (PR #153 r1 Major 2):** `tests/adversarial/procedure-harness.ts` adds `programme` to the routers
    reached whatever the caller kind (beside `SESSION_ROUTERS`, `:268`) and to the never-exempt `ATTACKED_ROUTERS`
    (`:287-291`), red first with an unregistered `programme.*` fixture of each caller kind (#142 r1 Major 1).
  - the length ≤ the reserved time's;
  - the count 1–200;
  - the total = N × the price for that length, under the package's lock;
  - the offer and the snapshot (N+1, length, total) in one transaction, frozen after.
  - Refusals red first: `assessment_not_delivered`, `not_awaiting_offer`, `offer_due_passed`, `length_exceeds_slot`,
    `count_out_of_bounds`, `teacher_not_active`.
  - The amounts from `packages/money` through payments' entry (K-5).
  - A live `enrollment` signal after commit; adversarial registration.
  > **B-P2's conflict check (the owner, 2026-11-23, «موافق على الكل (أ)»).** `programme` is a list of its own beside
  > `SESSION_ROUTERS`, read by the reach and spread into `ATTACKED_ROUTERS`, not inside `SESSION_ROUTERS` (whose FR-496
  > kinds do not apply). «Under the package's lock» is the teacher's `users` row, the lock every price writer takes
  > (kernel.md, the `006:T002` row), then `programmes`, then `enrollments`. The amounts come from a payments function
  > exported from `payments/index.ts` (K-5).
  > **PR #156 r2 Minor 2 (carried, Q-6 (a)).** The offer's snapshot price is written from
  > `booking/programmes.repository.ts`, so `tests/pipeline/admin-writes-no-money.spec.ts`'s `allowedBecause` names it
  > with `006:T007`; in the same change it names `price30Piasters`, `price45Piasters` and `price60Piasters` for
  > `catalog/packages.repository.ts` with `006:T004`, the scanner reads those keys inline or follows a same-file
  > function's returned object, and the listing pins `insertPackage` and `changePackage` again; red first on M-G7 (a
  > price written from an admin file through a helper's return).
  > **Done (B-P2, 2026-11-23).** The harness reach (`PROGRAMME_ROUTERS`); `programme.offer` under users → programmes →
  > enrollments, the snapshot frozen, six refusals; the amounts from `packages/money` (K-5); one `programme_offered`
  > event; the money guard follows a same-file helper (Minor 2); attacks in both gender directions.
- [x] T008 [US2] The 48 hours, the cancellation, the refusal and the missing offer (FR-706, FR-707, FR-709; R-505, R-513; I-2 (a)):
  - `offer_due_at` = the delivered assessment's end + 24 h (set when session 1 is `done`; a make-up moves it); `pay_by` = the offer + 48 h;
  - no offer by `offer_due_at` → the `no_offer` Administrator item (never a lapse; the weekly time stays reserved); `programmes.decide` approve (a refusal) or extend (`programme_offer_hours` more, counted from the decision);
  - `programme.cancel` (`offer_declined`);
  - `programme.request` `refusal` and `programmes.decide` approving it (`assessment_refused`);
  - session 1's outcomes: `done` or `student_no_show` start the offer window; a no-show of the teacher, a both-no-show,
    a cancellation by agreement or a postponement wait for the make-up; any other end with no make-up pending opens
    the `no_offer` item 24 h after its scheduled end (analyze N-2);
  - the `no_offer` item's decisions: approve (a refusal) or extend (closed `extended`, a new item at the new
    deadline); no decline (N-10);
  - the lapse (`offer_lapsed`), the `pay_blocked` item and the `no_offer` item as pure functions for T015;
  - **`pay_blocked` (FR-706b, SRS DEC-101; PR #153 r4 follow-up 2):** `offered` past `pay_by` unpaid while, in live
    mode, the teacher's payout account is not verified at that instant raises the item, once per deadline, in place of
    the lapse; the weekly time stays reserved. `programmes.decide` on it: approve (the lapse, `offer_lapsed`) or extend
    (`pay_by` = the decision + `programme_pay_rest_hours`; closed `extended`); no decline.
    - «Unverified in live mode» is one payments entry, built here and read by T016 and T018: the payment mode is live
      and `payoutRecipient(teacherUserId)` answers none (`modules/payments/checkout.service.ts:508`) (PR #155's review, round 1, N4).
    - While the item is open the lapse never runs, also not once the account is verified; `programme.pay` answers
      `pay_by_passed`; only `programmes.decide` ends it, or a close (the student's `programme.cancel`, a ban, a
      departure, a deletion), which sets the item `withdrawn` in the close hook (Major 1).
    - `programmes.decide` takes the programme's row lock, the lock of the sweep's step.
    - Red first: «unverified in live mode: no lapse, one item», «the same in test mode lapses», «verified while the
      item is open: no lapse», «the student's cancellation withdraws the item», and a race spec of the decision
      against the sweep;
  - each close through booking's close hook (programme state and `closed_at` set by booking; the card deleted by
    T013's payments entry; until T013, a stub whose call the specs assert), freeing the weekly time at once
    (`slot-occupancy.repository.ts`).
  - Live signals; adversarial registrations.
  > **B-P2's conflict check (the owner, 2026-11-23, «موافق على الكل (أ)»; Q-3 amended, «موافق على التعديل»).**
  > - Q-2 (a): the close hook is built here and wired into every cancel path that can close a programme today (the
  >   termination subscriber's `cancelConfirmed`; booking's `cancel`, `terminateNoShow` and `complete`), each taking
  >   the programme's row before the enrollment's (kernel.md's order), with a kernel.md row and a DB race spec of a
  >   termination against `programmes.decide`; T013 replaces only the card stub. This closes the follow-up under T006.
  > - Q-3 (a), amended: while the programme is `awaiting_offer`, booking derives `offer_due_at` from session 1's
  >   current outcome chain on every read (in `programme.offer` and in the window function T015 runs) and writes the
  >   derived value: session 1's, or its delivered make-up's, scheduled end + `programme_offer_hours`. It is never set
  >   once at the first read; the column holds the last derived value, because session 1's outcome can change after it
  >   settles (`reresolution.repository.ts:90`, `admin-outcome.repository.ts:33`, `dispute-raise.repository.ts:33`).
  >   Example: done Mon 18:00 → due Tue 18:00; re-resolved Tue as a teacher's no-show, the make-up delivered Thu 18:00
  >   → due Fri 18:00. Red first on that case: a re-resolution to a make-up moves the deadline, and no `no_offer` item
  >   opens at the old one. No sessions writer changes.
  > - Q-7 (a): `programmes.decide` lives in `modules/booking/programmes-admin.router.ts`, mounted as `programmes` in
  >   `admin.router.ts`'s `006:` block.
  > - «Unverified in live mode» reads `payoutRecipient` (`checkout.service.ts:243`, called at `:561` on `34744575`)
  >   and the payment mode handed to payments by `main.ts`'s `006:` block. «Once per deadline» = no item of the kind
  >   created at or after the current deadline.
  > **Not scheduled, a rare case (PR #155's review, round 1, the reviewer's question; the owner, 2026-11-22, «موافق على التلاتة»).** FR-706b reads the
  > payout account when the 48 hours end. An account unverified for most of them and verified shortly before the end
  > leaves the student little time, and the offer lapses as FR-706 says (fee 200 EGP: the teacher's 140 released). Left
  > as it is (the owner again, 2026-11-22, on PR #155's review, round 2, Major 1: «حاول تقفلها بدون ضرر»). A lapsed offer has
  > no reopen (`programmes.reopen` takes a `programme_stopped` programme only, R-513; T017 is not widened): the student
  > reaches support and books a new assessment, and an Administrator may open a manual compensation case for the fee
  > (SRS FR-ADMIN-20 (c)). The wider rule (an item whenever payment was
  > closed at any time inside the 48 hours) needs a recorded instant of the closing; recorded for later.
  > **Not scheduled, a rare case (B-P2 lane b, 2026-11-23; the review session).** An offer accepted while a `no_offer`
  > item is open, after session 1's outcome chain moved the deadline later (a re-resolution or a dispute's outcome),
  > leaves that item open in the queue. The administrator's side is guarded: `programmes.decide` approving it is refused
  > `offer_sent`, so nothing is ended; the item closes with the programme (the close hook withdraws it).
  > **The owner, 2026-11-23, «لا متخليش في زر رفض الطلب في التصميم / لازم بقى يخش يكلم الدعم من الاعدادات ومش هنوضحله
  > ده» (SRS DEC-112).** The bullet «`programme.request` `refusal` and `programmes.decide` approving it» above no longer
  > holds: the teacher's app has no refusal request.
  > - `programme.request` takes `stop` only (T017's): the `refusal` kind leaves its input
  >   (`packages/contracts/src/programme.ts:182`), its refusals `assessment_not_delivered` and `offer_sent` (`:198-199`),
  >   the service branch, its attacks and its specs; the snapshot regenerated. The `programme_request_kind` value
  >   `refusal` stays in the database, unused (no migration; data-model.md, ERD changelog row 75).
  > - The refusal is the `no_offer` path built here: the teacher tells support and sends no offer; at `offer_due_at` the
  >   item opens; `programmes.decide`'s approve is the refusal (`assessment_refused`, the fee kept, the weekly time freed
  >   at once through the close hook, the assessment's share per DEC-94). `programmes.decide` loses its `refusal` branch.
  > **The owner, 2026-11-23, «بس خلي جنب مفيش عرض السبب اللي العرض متعملش بسببه او اللي المعلم بعته يعني» (SRS
  > DEC-112).** `programmes.decide` on a `no_offer` item (approve or extend) requires `reason` (1–500), the
  > administrator's record of what the teacher sent to support, written to `programme_requests.reason` in the decision's
  > transaction (nullable, `prisma/schema/booking.prisma:214`; rule 80's check,
  > `prisma/migrations/20261122110318_ijazah_programme/migration.sql:258-260`, lets it through; no migration). Not
  > `note` (`adminReason`, 1–1000, `packages/contracts/src/admin/admins.ts:10`). Without it the decision is refused
  > with a cause of `programmesDecideRefusal`, writes nothing and logs ids and the cause, never the text. «Required» is
  > the service's rule, not a database check. Red first: «a `no_offer` decision without a reason is refused», «the
  > reason is written on the item».
  > **The owner, 2026-11-23, «موافق عالكل» (SRS DEC-112; Q-B5 (a)).** `programmes.decide` refuses approving a
  > `no_offer` item while session 1's make-up is pending; the cause joins `programmesDecideRefusal`, red first.
  > **The owner, 2026-11-23, «موافق عالكل» (SRS DEC-112; the three audit labels, as proposed).** Written to
  > `apps/admin/src/pages/audit/actions.ts` and both catalogues (`apps/admin/src/i18n/ar.json`, `en.json`):
  > `programme_request.approved` «اعتماد طلب في برنامج الإجازة» / "Programme request approved";
  > `programme_request.declined` «رفض طلب في برنامج الإجازة» / "Programme request declined";
  > `programme_request.extended` «تمديد مهلة في برنامج الإجازة» / "Programme deadline extended".
  > **Done (B-P2, 2026-11-23).** `offer_due_at` from session 1's outcome chain on every read; the windows as pure
  > functions and `createProgrammeWindows` for T015; «unverified in live mode»; the close hook, the programme before the
  > enrollment on every cancel path (race spec against `programmes.decide`); `programme.cancel`; `programme.request` `stop`
  > only (DEC-112); `programmes.decide` with `reason_required` and `makeup_pending`; the three labels.
  > **PR #158 r1 Follow-up 1 (a) (the owner, 2026-11-23, «صلح ومتابعة أ»; FR-BOOK-15, «after the assessment»).**
  > `programme.cancel` is refused `assessment_not_settled` (a new cause of `programmeCancelRefusal`, additive, the
  > snapshot regenerated) until session 1's outcome chain (sessions' `assessmentOutcome`) is consumed, `done` or
  > `student_no_show`: still to come, waiting for its make-up, or ended with no assessment held. Nothing is written;
  > one line of ids and the cause. Red first in `tests/db-integrity/programme-windows.spec.ts` («still to come»,
  > «waits for its make-up», «ended with no assessment held»), then under M-F1.
- [x] T009 [US2] Paying in full or a month (FR-710 to FR-713; R-507, R-511), `programme.pay`, in
  `modules/booking/programmes.service.ts`, `programmes.router.ts`, `modules/payments/checkout.service.ts`,
  `checkout.repository.ts`:
  - no hold; expiry = min(`slot_hold_ttl_minutes`, `pay_by`); FR-BOOK-12's one checkout per student;
  - refused `party_suspended` while a `teacher_suspended` or `student_suspended` case is open (PR #153 r1 Minor 2);
  - `rest_in_full` = total − fee (refused `rest_not_positive` if ≤ 0), or `instalment` month 1 = 4 × the session price (with N < 4, the whole N: the remainder rule of FR-711);
  - the rate and 25 % copied from the assessment order;
  - the confirm step (T006) generates sessions 2..N+1, or month 1's 4, from the first weekly occurrence after `pay_by`
    (no lead), with `programme_month`;
  - `saveCard` records the consent.
  - Adversarial registration.
  > **PR #156 r2 Follow-up 1 (carried, Q-6 (a); first, before any `instalment` order).** `payments.confirmed_at` is the
  > worker's clock read before the locks (`jobs/confirm-enrollment.ts:581`, handed on at `:427-428`), so the walk
  > (`confirmed_at`, `id`) can differ from the order the months were settled in (PROBE-R2a: month 3 opened
  > `duplicate_payment`). `markOrderConfirmed` (`payments/payments.repository.ts:161-170`) takes the instant from the
  > database under the locks (`clockTimestamp`, `clock_timestamp()`), red first on PROBE-R2a.
  > **PR #156 r2 Minor 1 (carried, Q-6 (a)).** The marker's two allowances (`tests/pipeline/confirmation-path.spec.ts`,
  > `admin-writes-no-money.spec.ts`) also require the written delegate to be `payment`, red first on M-G11 (an
  > enrollment's `confirmedAt` inside `markOrderConfirmed`).
  > **B-P2's conflict check (the owner, 2026-11-23, «موافق على الكل (أ)»).** Month 1 and the rest start from the
  > first weekly occurrence after `pay_by_at` with no lead, in the confirm step (`jobs/confirm-enrollment.ts`,
  > booking's `lockForConfirmation` carrying `pay_by_at`). FR-BOOK-12 holds both ways: a payable programme order
  > refuses a new hold and a payable checkout refuses `programme.pay`; `checkout.current` and `continue` show it
  > (R-509). Q-4 (a): `saveCard` is recorded as `payments.card_consent_at` on the order, one migration (ERD row 74,
  > rule 82), copied into `programme_cards.consented_at` by T013.
  > **B-P2 lane c (the owner, 2026-11-23, «موافق على الاتنين (أ)», Q-C1 (a)).** No task wrote the programme on a
  > payment (data-model.md's `offered` → `active`, `payment_plan`, `months_paid`). The confirm step's path with no
  > hold, under the programme's lock, records every awaited payment through one booking entry
  > (`recordProgrammePaid`): `offered` → `active` with its plan, and `months_paid` = `month_count` in full, else the
  > month paid; a duplicate records nothing. Red first on «a second first payment is not taken as a fresh one» and
  > «the state after one payment». T016 keeps clearing `paused_at`. **Q-C2 (a):** `checkout.current` answers an
  > optional `programmeOrder: { enrollmentId, expiresAt, canContinue }` (`packages/contracts/src/checkout.ts`,
  > additive, the snapshot regenerated): not a hold, only the student's payable programme order; `continue` with its
  > enrollment hands its page back.
  > **The owner, 2026-11-23, «موافق عالكل» (SRS DEC-112; Q-C5 (a)).** FR-BOOK-12 with a bare hold: `checkout.pay`
  > refuses `PREVIOUS_CHECKOUT` while a programme order of the student is payable, as a payable checkout refuses
  > `programme.pay` (`modules/booking/programmes.service.ts:673-680`; the error built at `checkout-holds.service.ts:139`),
  > red first.
  > **Done (B-P2, 2026-11-23).** FU1 (the marker's instant from the database) and Minor 1 first; `programme.pay` in full
  > or month 1, no hold, expiry min(TTL, `pay_by`), rates copied; `card_consent_at` (migration `20261123104538`);
  > sessions from after `pay_by_at`; `active` with its plan and `months_paid` (Q-C1); `checkout.current.programmeOrder`
  > (Q-C2); FR-BOOK-12 every way (Q-C5).
- [x] T010 [US4] [US5] The completion gate and the counts (FR-712, FR-728; R-501; V-1):
  - `modules/sessions/completion.service.ts`: a programme completes only when fully paid and not `awaiting_offer`,
    `offered` or `paused`. Red first on «a paid month settled, the next unpaid, 72 h passed».
  - `share-release.rules.ts` `halfReached` over the N+1 snapshot count, the assessment counted (DEC-94: 41 → 21),
    pinned.
  - `sessions/restore.service.ts` refuses `programme_enrollment` (G-1).
  > **Follow-up (PR #156 r1 Follow-up 1, 2026-11-22).** Three make-up writers read no programme time:
  > `remedy.service.ts:1152-1157` (the choice-end sweep books the proposal after `heldTimesOf` only),
  > `makeup-booking.service.ts:358-366` and `restore.service.ts:472-474`. A make-up placed before the programme existed
  > is then booked onto its weekly time, and a later month's generation meets the session exclusion: the whole month is
  > refused (`slot_unavailable` case, the order paid). Each reads `EnrollmentSide.programmeTimesOf` as T005's searches
  > do, red first on «a make-up booked onto the student's programme time», with T010's restore refusal.
  > **B-P2's conflict check (the owner, 2026-11-23, «موافق على الكل (أ)»).** The note above is in T010's scope; its
  > first line is at `remedy.service.ts:1156-1161` on `34744575`. The gate reads the programme through
  > `EnrollmentSide.enrollmentFor`'s terms (the port and booking's `enrollmentTermsById`, Q-8 (a)).
  > **Done (B-P2, 2026-11-23).** The gate (fully paid, not `awaiting_offer`/`offered`/`paused`); `halfReached` pinned
  > over N+1; restore refuses `programme_enrollment`; the three make-up writers read `programmeTimesOf`; a counter refused
  > `programme_time` released at once (Q-D1); the race spec against a payment (Q-D2), the gate waiting on the programme row.
- [x] T011 [US5] The programme's releases (FR-703, FR-725, FR-728; R-512; DEC-94), `share-release.rules.ts`,
  `share-release.repository.ts`, `release-teacher-shares`:
  > **Follow-up (B-P1's lane e, 2026-11-22).** Today `share-release.rules.ts` would list `ijazah_half` at session 1 for
  > an assessment-only enrollment (count 1, half reached). The rules branch on the `assessment` kind (FR-703, R-512)
  > before the switch is turned on (B-P4); red first on «an assessment-only enrollment lists no `ijazah_half`».
  - `assessment` only when not continued (at the close, or at `pay_by` where an offer was sent, whichever is later, once session 1's 72 h have passed, no
    case: DEC-94); never while a `pay_blocked` item is open, the programme not being closed (FR-706b), red first on
    «the item open past `pay_by`: no `assessment` release»;
  - `ijazah_half` = 25 % × the share of the programme's price as paid (1,750 in full; 1,837.50 by months, fee 500),
    capped at the paid orders' shares − releases (red first: today's base is the first order's share, `:246`);
  - `ijazah_end` and `programme_stopped` = shares − the half released or owed − the refund share (U-4);
  - `package` orders keep today's rules.
  > **B-P2's conflict check (the owner, 2026-11-23, «موافق على الكل (أ)»).** `ijazah_half` is owed only once the
  > student continued (a `rest_in_full` or month 1 paid; R-512's two branches). Q-5 (a): `ijazah_end` and
  > `programme_stopped` subtract every release written and the half owed, as today's `share-release.rules.ts` does, so
  > a reopened programme's end never pays a first stop's release again. Worked: 10,000 offer, fee 500, 70 %, 25 %: the
  > half 1,750 in full, 1,837.50 by months; the end 5,250 and 5,512.50 with no refund; today's base gives 87.50.
  > **Not scheduled, should not happen (B-P2 lane e, 2026-11-23; the review session).** A programme enrollment with no programme row gives no half and logs one warn line; T005 writes both rows in one transaction.
  > **The owner, 2026-11-23, «موافق» (FU-E2 (a), B-P2 lane e).** programme_stopped falls due after the window of the last consumed session (done or student_no_show), not the last done one.
  > **Done (B-P2, 2026-11-23).** Every paid order with its kind in the facts; `assessment` only when not continued and
  > never while a `pay_blocked` item is open; the half on the price as paid, capped; the end and the stop subtract every
  > release written (Q-5); the stop after the last consumed session (FU-E2); a missing programme row warned (FU-E3, Q-E4).
  > **PR #158 r1 Follow-up 1 (a) (the owner, 2026-11-23, «صلح ومتابعة أ»).** Where the assessment was never held
  > (session 1's chain consumed by neither `done` nor `student_no_show`, e.g. an approved `no_offer` item after the
  > teacher's no-show whose remedy lapsed), no `assessment` release is owed to the teacher (`assessmentHeld`, over the
  > release facts' sessions; no new read); the fee is left to the administrator's compensation case. Fee 500 EGP: the
  > teacher's 350 not owed. Red first in `share-release.rules.spec.ts`, then under M-F2.
- [x] T012 [US5] The case amounts on a programme (FR-729, FR-730; R-512; G-3, G-4), `case-amount.rules.ts`
  (+ spec), `share-release.rules.ts:277-291`:
  - each session valued by its own order (the assessment = the fee; a month's session = the month ÷ its sessions; in
    full = (total − fee) ÷ N), red first: today it is the first order ÷ the count;
  - the dropout set for a programme: the case `teacher_ended` (a teacher's ban, revocation or departure, the enrollment
    cancelled `teacher_suspended`, `termination.subscriber.ts:352`), `absence_termination`, and the case `admin_ended`
    only when it covered an open `teacher_suspended` case (an Administrator's end of a suspended programme,
    `sessions/enrollment-end.service.ts`'s `closePausedCaseOnEnd`); a direct end of an unsuspended programme is not in
    the set. Each refunds everything (DEC-85). An open `teacher_suspended` case is a pause and is never in the set (PR
    #153 r1 Major 1, r2 Minor 3), red first on «a suspension shows no refund» and on «an administrator's end of a
    suspended programme shows it»;
  - the dropout amount shown only once the enrollment is ended (cancelled `teacher_suspended`, `teacher_ended`); an
    open suspension case is a pause and shows none (analyze N-1);
  - at a teacher's suspension, ban or departure, booking's `termination.subscriber.ts` calls payments'
    `deleteProgrammeCard` at once (DEC-94); a spec red first that asserts the call (until T013, against T008's stub);
  - a restore after a suspension on a programme is deferred (restore refused, T010).

  > **Amended 2026-11-21 (SRS DEC-96; `specs/003-booking/tasks.md` T125; the owner's decision on the full-codebase review, Q2).** A direct end of an unsuspended programme at the Student's choice is in the set: `admin_ended` releases the share of the sessions consumed, each valued by its own order, what was already released taken off, and the case shows the untaken value; nothing is executed until an Administrator resolves the case. Example: 10,000 EGP paid in full, 10 sessions, share 7,000, 6 delivered with the half (1,750) released → the teacher 4,200 in all (2,450 more), the student 4,000, the platform 1,800. T125 builds it with this task's set.
  > **B-P2's conflict check (the owner, 2026-11-23, «موافق على الكل (أ)»).** The student-chosen direct end of the
  > amendment above is T125's (R1b, after B-P2), built on this task's set; B-P2 adds `admin_ended` only where it covered
  > an open `teacher_suspended` case.
  > **Not scheduled, a rare case (B-P2 lane e, 2026-11-23; the review session).** A rest paid in full whose sessions were never generated (`slot_unavailable`, T006) has no sessions to value, so a complaint close refunds nothing for that order; the refused generation's compensation case (T006) already covers the paid order, so nothing is counted twice.
  > **Done (B-P2, 2026-11-23).** Each session valued by its own order (`programmePlaces`, `sumByOrder`) in the case
  > amounts and in `student_complaint_close`'s release (Q-T12-1); the dropout set with `admin_ended` only over an open
  > suspension (`ended_meanwhile`); `deleteProgrammeCard` at a teacher's suspension (T008's stub until T013).

## Phase 3: Renewal, the pause and the stop (B-P3)

- [x] T013 [US3] Saved cards and the close hook (FR-713, FR-719; R-510):
  - **The port:** `platform/ports/payment/payment.port.ts` `createCheckout`'s `saveCard` and the `card_saved` event.
  - **Paymob:** `paymob.adapter.ts` takes the token callback (`payment_event_type` `card_saved`, id
    `paymob:<txId>:token`), refused unless verified; off without the saved-card integration id.
  - **The fake:** `fake.adapter.ts`.
  - **Where the token is written:** encrypted into `programme_cards` in the webhook's own transaction, beside the
    `payment_events` row, never in a job payload; a spec asserts the enqueued payload carries ids only (PR #153 r1
    Minor 3).
  - **The card store:** `modules/payments/programme-cards.*`, the token through `ColumnCipher` in
    `createEncryptedColumns`.
  - **The close hook:** booking's cancel path, for every reason, sets the programme `closed` and `closed_at` on its own
    table, then calls payments' entry `deleteProgrammeCard` (R-API-6; analyze N-6).
  - **Erasure:** the card deleted by `identity/deletion.service.ts`, `identity/consequences.ts`,
    `jobs/erase-kept-data.ts`, with `main.ts`'s wiring by the integration.
  - **Specs:** no card detail in any log, audit entry or response (SC-707).
  > **Follow-up (B-P2 lane b, T008, 2026-11-23).** T008's close hook calls payments' `deleteProgrammeCard` (a stub)
  > where `main.ts` builds it: the termination subscriber, `EnrollmentSide` and `programmes.decide`. Two builders
  > outside lane b's files take booking's `noProgrammeCardYet` default (no card exists before T013, and the stub
  > deletes none): `worker.ts:231`'s `createEnrollmentSide` (its closes also write no line, no log bound) and
  > `createBookingServices` (`booking-slots.service.ts`) for `programme.cancel`. T013 binds payments' entry and the
  > log in both when the card becomes real.
  > **The owner, 2026-11-23, «موافق عالكل» (SRS DEC-112; Q-B2 (a)).** T013 binds payments' `deleteProgrammeCard` and the
  > log into booking's close hook where it is built: in `worker.ts`'s `createEnrollmentSide` (`apps/api/src/worker.ts:231`)
  > and in `createBookingServices` (`apps/api/src/main.ts:398`), replacing T008's stub. A close the worker runs then
  > writes its log line as the API's does (ids and a reason only), red first.
  > **B-P3's conflict check (the owner, 2026-11-24, «موافق على الكل (أ) مع تحسين س٢»).** Line drift: `createBookingServices` is `main.ts:410`. Q-4 (a): no edit
  > to `deletion.service.ts`, `consequences.ts` or `erase-kept-data.ts`: an account's erasure reaches the card through
  > the close hook (an administrator's deletion → `onAccountTerminated` → the termination subscriber →
  > `closeProgrammes`), proved by a DB spec; a student's own deletion is refused while a programme is live, and
  > `erase-kept-data` erases teachers' kept profiles only. A `card_saved` for a closed programme writes no card (R-510),
  > red first. The token column is registered in payments' `createEncryptedColumns` for `reencrypt-columns`.
  > **Done in part (B-P3 lane a, 2026-11-24).** The port's optional `saveCard` and `card_saved`; Paymob's `TOKEN`
  > callback (its eight signed fields, `paymob:<obj.id>:token`, the holder and the expiry never read; off without
  > `savedCardIntegrationId`); the fake's `cardSavedEvent`; the card written on the webhook's transaction only for an
  > order carrying `card_consent_at` and a programme not closed, the token under `ColumnCipher`, nothing enqueued;
  > the real `deleteProgrammeCard`; the column in `createEncryptedColumns`; `worker.ts`'s `createEnrollmentSide` and
  > the webhook's cipher bound in `006:` blocks; DB specs for Q-4 (a) and the close race
  > (`tests/db-integrity/programme-cards.spec.ts`).
  > **Follow-up (B-P3 lane a, 2026-11-24): waiting for approval.** (1) `createBookingServices`
  > (`apps/api/src/modules/booking/booking-slots.service.ts:270`) takes no `deleteProgrammeCard`, so `main.ts:410`
  > cannot bind it for `programme.cancel` without that file. (2) `checkout.service.ts:652-658` does not hand
  > `saveCard` to the port yet. (3) Paymob's switch: `platform/ports/payment/index.ts` `paymobFrom` and the env
  > schema need `PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID`; until then the token callback stays off.
  > **Follow-up (B-P3 lane a, 2026-11-24).** `tests/support/gateway-stand-in.ts` has no `card_saved` builder: the DB
  > spec signs it by hand in the stand-in's shape. Paymob's token message keeps three open boundaries (`id` |
  > `masked_pan`, `masked_pan` | `merchant_id`, `merchant_id` | `order_id`): check the merchant id against the
  > account's at the closed test. A kernel.md row for the webhook's card write (enrollment, payment, then
  > `programme_cards`, the programme's state read with no lock under the enrollment's) when the review agrees.
  > **Follow-up (B-P3 lane a, 2026-11-24): a failing test that is not T013's.**
  > `tests/db-integrity/ijazah-programme.spec.ts:196` («adds the members of share_release_milestone at its end»)
  > fails on `ijazah_integrity_b`: its enum lacks `direct_end`, so
  > `20261123174326_r1b_release_refund_and_encryption_events` seems not deployed there (its deploy needs the owner's word).
  > **Settled (B-P3 lane a, 2026-11-24; the owner, «موافق على الملفات برا المهام», «موافق على الاتنين»).** Follow-up
  > (1): `createBookingServices` takes `deleteProgrammeCard`, bound at `main.ts:410`, so the API's `programme.cancel`
  > deletes the card (`programme-windows.spec.ts`, `programme-cards-binds.spec.ts`, red first). (2): the checkout asks
  > `saveCard` exactly when the order carries the consent (`checkout.service.spec.ts`, red first). The harness has
  > `cardSaved` (`gateway-stand-in.fixtures.ts`, `tests/support/gateway-stand-in.ts`), which the DB spec now uses. The
  > failing test: R1b's two migrations deployed on `ijazah_integrity_b`, and `ijazah-programme.spec.ts` is green.
  > Follow-up (3) waits for the review sessions to agree the env hunk with R2.
  > **Settled (B-P3 lane a, 2026-11-24; the env hunk agreed by the review session for R2).** Follow-up (3):
  > `PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID` (optional in both modes, a provider key, a whole number) in the env
  > schema and `.env.example`, and `paymobFrom` hands it to the adapter as `savedCardIntegrationId` (`config.spec.ts`,
  > `index.spec.ts`, red first). `PAYMENT_GATEWAY_API_KEY` already exists (`env.schema.ts:205`), so Q-11 (a) needs no
  > new key: T014 reads it in `paymobFrom` and changes only its `.env.example` comment.
  > **Follow-up (B-P3 lane a, 2026-11-24).** `docs/RUNBOOK.md:319` lists the keys set at contracting; it should name
  > `PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID` too (not edited here).
  > **Settled (B-P3, 2026-11-24; the owner, «Approve all», typed in the review session).** kernel.md's 006:T013 row
  > (`specs/004-sessions/contracts/kernel.md`): the webhook's card write under `lockOrder` (the enrollment, then the
  > order), after the event's row; the delete on the close hook's transaction. Left to the closed-test checklist:
  > Paymob's token message's three open boundaries, and the merchant id against the account's.
  > **Follow-up (PR #160 r1, 2026-11-24, Follow-up 4).** `PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID`'s number is never used:
  > `paymob.adapter.ts` reads only whether it is set; a `saveCard` checkout is created on `integrationId`, and
  > `#integrations()` does not list it, so a transaction paid on a separate saved-card integration would be refused.
  > Closed-test checklist: either the consent checkout names that integration, or the key becomes a switch.
- [x] T014 [US3] The automatic charge (FR-714, FR-716, FR-717; R-509):
  - **The port:** `PaymentPort.chargeSavedCard(paymentId, …)`; Paymob on the Moto integration with the split, off until
    configured; the fake's paid, soft and hard answers.
  - **Declines:** `GatewayEvent.failed.declineKind` from a code table, unknown → hard; persisted in
    `payments.decline_kind` (`order-events.service.ts`, `payments.repository.ts`).
  - **Order before call:** recorded `created` with `gateway_order_id` NULL and `expires_at` = now +
    `slot_hold_ttl_minutes`, then called once after commit, never under a lock and never again; an order left with no
    gateway id expires, and a late webhook is matched by the merchant reference (the payment id), the order's
    `gatewayOrderId` written from the event then (PR #153 r4, the money-lane note), and handled as
    FR-PAYG-19 (analyze N-3), red first on «crash between commit and call». An automatic order that expires with no
    answer counts as a soft decline (`first_failure_at` set, «pay now» shown, the retries start; PR #153 r1 Minor 1),
    red first.
  - **The payee guard (PR #153 r1 Major 3):** in live mode `chargeSavedCard` refuses a charge naming no payee
    (`paymob.adapter.ts`, as `createCheckout` does at `:220-222`) and the Moto intention carries `split_amounts`. The
    sweep records the refusal as a `failed` order with `declineKind` `hard`, with no gateway call and no retry; the
    month pauses until the teacher's payout account is verified, since a manual payment is refused the same way
    (`checkout.service.ts:507-508`) (PR #153 r2 Minor 2). A spec red first for each, and one (PR #153 r3 Major 1)
    in which the `no_payee` refusal is recorded `failed`/`hard` with `gateway_order_id` NULL under T001's check, is
    never expired, and is never retried.
  - **The failure's push:** `payment_failed` through today's path, unchanged, except on a `no_payee` refusal: no push,
    and neither «pay now» nor «change card» while `payeePending` is true; once the payout account is verified both are
    shown and the student pays by hand, with no retry (PR #153 r3 Minor 1, r4 Minor 1, R-HONEST), red first.
  > **The owner, 2026-11-22, B-P1's conflict check, Q-2 (SRS DEC-110): never charge again while an earlier attempt's
  > status is unknown.** (1) Before an automatic order is expired and before any retry, the gateway is asked by the
  > merchant reference (the payment's id): a new `PaymentPort` method, the fake answering paid, none and no answer.
  > (2) Paid → recorded paid, no new charge. (3) No transaction → failed (the soft decline above), the retries go on.
  > (4) No answer → no new charge, asked again later; still none → an Administrator item. (5) A second paid order for a
  > month stays T006's `duplicate_payment` case. This replaces this task's «an order left with no gateway id expires»
  > and «an automatic order that expires with no answer counts as a soft decline». The asking interval, the count
  > before the item and the item's kind are B-P3's conflict check. Paymob's inquiry: research.md R-509. Each step red
  > first.
  > **Follow-up (PR #158 r1 Follow-up 4, 2026-11-23; the owner, «صلح ومتابعة أ»: a tasks.md line in B-P3).** A
  > duplicate paid programme order counts in the shares until its refund is recorded: `share-release.rules.ts:395`
  > sums every paid order, while a package reads its first order only (Q-B1-10 (a)). Month 1 paid twice (1,000 EGP
  > each): shares 350 + 700 + 700. Once the duplicate's refund is recorded it nets out (700 − 700); if its case is
  > closed with no refund recorded, the stop or the end pays 700 too much. With this task's duplicate handling, red
  > first.
  > **B-P3's conflict check (the owner, 2026-11-24, «موافق على الكل (أ) مع تحسين س٢»; SRS DEC-113).** Q-1 (a): the gateway is asked at the automatic order's
  > expiry and then every `slot_hold_ttl_minutes` (10); after `programme_charge_inquiry_tries` (6) unanswered asks an
  > Administrator item `charge_unknown` opens (one `programme_request_kind` value, ERD row 80); asking goes on while it
  > is open and an answer withdraws it; approve = no charge found in the gateway (expired, a soft decline, the retries
  > go on), extend = keep asking; while unanswered, no retry, and `charge_pending` refuses a manual payment. Example:
  > order sent Thursday 18:31, no answer from 18:41 to 19:31 → the item; «paid» at 19:45 → recorded paid, the item
  > withdrawn. Q-2 (a) amended: the automatic charge is two gateway steps, the intention, then the token payment. The
  > intention's `intention_order_id` is written to `gateway_order_id` in its own short transaction right after the
  > intention step and before the token payment. An intention with no answer means no charge was possible: a soft
  > decline at once, with no inquiry. A token payment with no answer: its late callback is matched by the signed
  > `order.id`, and Q-1's inquiry asks by that order id; the unsigned `merchant_order_id` is never trusted. The token
  > payment is sent once, never again. Both steps' shapes are verified on Paymob's developer pages before the Paymob
  > part. This replaces the note's «matched by the merchant reference, the order's `gatewayOrderId` written from the
  > event». Today's expiry sweep leaves automatic orders to the inquiry (`order-expiry.repository.ts:28-37` takes every
  > `created` order), red first. Q-5 (a): the shares read only the awaited orders (the confirm step's walk by
  > `confirmed_at`, id); a duplicate's share and its refunds are left out (the `duplicate_payment` case's). Example:
  > month 1 paid twice, 1,000 EGP each: shares 350 + 700. Line drift: `checkout.service.ts:507-508` → `:646-658`;
  > `share-release.rules.ts:395` → `:422`. The monitor's `gatewayOrderId` is nullable for an automatic order
  > (`payments-monitor.repository.ts:12-15`).
  > **Lane b's Paymob questions (the owner, 2026-11-24, «موافق على س١٠ (أ) بالتظبيطات وس١١ (أ)», typed in B-P3's review session; SRS DEC-113; `ejazah-tools\track2\b-p3\paymob-docs.md` §2).** Q-10 (a)
  > with three adjustments: (1) `declineKind`'s code table follows Visa's categories: `soft` only for the «cannot
  > approve now» codes, 51 (insufficient funds), 61 and 65 (limits), 91 and 96 (issuer unavailable) and the rest of
  > Visa's Category 2, each code cited in the table's comment; every other code, and any unknown one, is `hard`, so no
  > retry ever reaches a Category 1 card (lost, stolen, closed, invalid, expired 54, stop-recurring R0/R1/R3). (2) The
  > kind comes only from the inquiry's authenticated answer: the callback's `txn_response_code` and
  > `acq_response_code` are outside Paymob's HMAC and are never read; a signed `failed` callback records the failure
  > with no kind. (3) An answer with no code is `hard` (the month by hand). This replaces «unknown → hard» read from
  > the event. Q-11 (a): one optional env value `PAYMENT_GATEWAY_API_KEY` (`config/env.schema.ts`, `.env.example`),
  > the inquiry's auth token taken from it; with no value the live inquiry is off (the owner sets it at contracting);
  > the hunk agreed with R2's review session before lane b commits it. Closed-test checklist: whether the inquiry's
  > answer carries `data.txn_response_code` and `acq_response_code`. Red first, each.
  > **Done in part (B-P3 lane b, 2026-11-24; stop 1's answers, the owner's «Approve all», Q-b1 (a) adjusted, Q-b2 (a),
  > Q-b3 (a); Q-b4 settled by the Generate Auth Token page).**
  > - **The port:** `chargeSavedCard` runs two steps through the caller's `recordOrder`: the payment is sent only
  >   after the gateway's order id is recorded, once. `inquireOrder` answers `transaction`, `none` or `no_answer`.
  >   `failed.declineKind` is set only from the inquiry.
  > - **Paymob:**
  >   - The Moto intention carries the split and `special_reference`, then `payments/pay` with the token.
  >   - `charge_off` unless both `PAYMENT_GATEWAY_MOTO_INTEGRATION_ID` and `PAYMENT_GATEWAY_API_KEY` are set;
  >     `no_payee` in live mode.
  >   - The inquiry makes a fresh auth token from the API key, then asks by the order id. Anything not final or
  >     unreadable is `no_answer`; Paymob's adapter never answers `none`.
  >   - Visa's Category 2 table (soft) is checked against Adyen's «Visa integrity fees» page; every other code is
  >     hard.
  > - **The fake:** `onCharge` and `onInquiry`.
  > - **The charge entry:** `modules/payments/automatic-charge.ts`, through payments' `createProgrammeCharges`.
  >   - `record`: on the caller's transaction, the order is `created` with no gateway id and expires in 10
  >     minutes. With no card nothing is written. In live mode with no payee the order is `failed`/`hard`.
  >   - `charge`: after commit, with no lock held, sent once. An unanswered first step is expired (a soft
  >     decline). A refusal is recorded `failed`/`hard` with no push.
  >   - `inquire`: nothing is asked before the expiry. An order with no id is expired with no question. The answer
  >     is recorded through the webhook's branch, which writes the decline kind (also on a replay). `none` expires
  >     the order.
  > - **The rest:**
  >   - `expire-pending-payments` leaves automatic orders to the inquiry.
  >   - Q-5 (a): the shares read only the awaited orders.
  >   - The migration `20261124105820_programme_charge_unknown`: the value, a `COMMIT`, then rule 80's check
  >     replaced.
  >   - The setting `programme_charge_inquiry_tries` = 6.
  >   - The contract `programmeRequestKind` gains `charge_unknown`; `ALLOWED.charge_unknown = []`.
  > - **Specs:** `paymob.charge.spec.ts`, `fake.charge.spec.ts`, `tests/db-integrity/automatic-charge.spec.ts`,
  >   `tests/seed/programme-charge-unknown.spec.ts`, red first, with named mutants.
  > **Follow-up (B-P3 lane b, 2026-11-24): waiting for a decision.** The monitor's nullable `gatewayOrderId` (settled
  > by `payments-monitor.repository.ts:12-15`) fails `contract:snapshot --check`. The gate reports
  > `admin payments.get $.gatewayOrderId`, `$.paidOrders[].gatewayOrderId` and `payments.list $.items[].gatewayOrderId`
  > as `string → null|string` (R-API-9). The change is held as a patch (`track2\runs\b-p3\lane-b\48-monitor-held.patch`),
  > so the monitor still refuses an automatic order that has no gateway id.
  > **Settled (the owner, 2026-11-24, «موافق», typed in B-P3's review session).** Option (d): the monitor's part is T018's (lane f), carried by the follow-up
  > under T018; the held patch is not used. T014 is done with it carried.
  > **Follow-up (B-P3 lane b, 2026-11-24).** «Neither "pay now" nor "change card" while `payeePending`»
  > (`tasks.md:529-531`) is `programme.get`'s (T018) and the screen's (T020). T014 builds the no-push half.
  > `share-release.rules.ts`' half base still reads `inFull` from any `rest_in_full`, a duplicate after months included
  > (rare; outside Q-5's two sums).
  > **Closed-test checklist (B-P3 lane b).**
  > - The pay call's synchronous answer and its authorisation (the secret key is sent).
  > - The Moto split's `split_payment_methods`.
  > - The inquiry: its «no transaction» answer; where it carries `acq_response_code` (`data.` or the top level); its
  >   `currency` and `created_at`.
  > - The auth token's lifetime.
  > - The Category 2 table, against Visa's own publication.
  > **Settled (PR #160 r1, 2026-11-24, Major 1; the owner's answers (a) and «(a) ADR 0026»).** ADR 0026; the constitution's R-HONEST-1 amended, 2.7.0 at the integration's version pass (the version line stays 2.6.2). The inquiry's authenticated `paid` is recorded through the
  > webhook's branch (DEC-110 (2)); R-HONEST-1, SRS FR-PAYG-3 and ERD `payment_events.signature_verified_at` now say
  > «the gateway's signed webhook, or the gateway's authenticated answer to the platform's own inquiry about an
  > automatic charge (DEC-110, DEC-113)». Whether an inquiry's row should be told apart from a signed one (a column or
  > an event-id suffix, an ERD change) is a follow-up for the owner.
  > **Closed-test checklist (PR #160 r1, 2026-11-24, Major 1; Paymob question 11 in `ejazah-tools\paymob-questions-additions.md`).**
  > ⚠️ Is the inquiry's `success: true` / `pending: false` as final as the signed callback, and can a transaction it
  > reports paid be voided, refunded or charged back with no signed callback?
  > ⚠️ (T061, 2026-12-16) Is `amount_cents` for KWD, BHD, OMR, JOD, TND, IQD and LYD in thousandths or in hundredths?
  > The adapter sends the currency's smallest unit, thousandths. Such a currency gets an integration id only after one
  > real test charge of it showed the right amount.
  > ⚠️ (T062, 2026-12-16) Which field says the pounds that an order in another currency brought, and is it in the
  > callback or only in the inquiry?
  > **Follow-up (PR #160 r1, 2026-11-24, Follow-up 5).** The stand-in's `inquireOrder` about an order it does not hold (a worker restarted
  > after the charge) rejects «unknown order»: the month stays `charge_pending`, the error is reported every 10 minutes
  > and no item opens. Development only; answering `no_answer` would follow DEC-110.
  > **Follow-up (PR #160 r2, nit 6, 2026-11-24).** `tests/db-integrity/automatic-charge.spec.ts:349` («order before
  > call») checks `expires_at − created_at` within ±1 s, but `expires_at` comes from `clock_timestamp()` inside the
  > transaction and `created_at` from the transaction's start, so the case went red once under load
  > (`track2\b-p3\review\r2-runs\m-M14b.txt`). Not B-P4's change; fix by reading both from one clock.
- [x] T015 [US3] [US4] `advance-programmes` (FR-714, FR-717, FR-721; R-508), `jobs/advance-programmes.ts`:
  - only `confirmed` enrollments with no open `teacher_suspended` or `student_suspended` case (a suspension pauses;
    analyze N-1), red first;
  - the `pay_by` (the lapse, or FR-706b's `pay_blocked` item, once per deadline, and no lapse while one is open; T008's functions), due, retry (1, 3, 5, 7; at most 4; soft only; only while a saved card exists, otherwise the month is by hand) and
    pause steps, each under the programme's lock in its
    own transaction, with one log line each;
  - «pending» per A-1;
  - after commit, `chargeSavedCard` for each `created` automatic order;
  - the due time by `lastToEnd` over the month's sessions;
  - a live `enrollment` signal after the pause's commit (N-15);
  - the double-run spec; the retry and early-renewal days are whole 24-hour multiples on the instant, through
    `packages/time`, and a DST spec names the day-7 retry against the next occurrence across a DST change (PR #153 r1
    nit 5);
  - registered by the integration.
  > **The owner, 2026-11-22, Q-2 (SRS DEC-110).** The retry step asks the gateway first (T014's note);
  > `chargeSavedCard` is never called for a month whose earlier automatic order is unanswered.
  > **Follow-up (B-P2 lane a, 2026-11-23; the owner, «موافق الكل أ»).** The pause step writes the
  > `programme_paused` enrollment event (`enrollment_event_kind`, data-model.md:48), one row on the pause's
  > transaction, red first, as T007's offer writes `programme_offered` (FU-A1 (a)).
  > **Follow-up (B-P2 lane b, T008, 2026-11-23).** T008's step (`createProgrammeWindows`, booking's entry) is what
  > this sweep runs per programme; `worker.ts` binds it with payments' `createProgrammePayee({ paymentMode:
  > config.PAYMENT_MODE, cipher })` (no T008 path in `main.ts` reads the mode) and `deleteProgrammeCard`. Its live
  > signal goes on the transaction's bound publisher, none in the worker until T015 binds one. An order of
  > `programme.pay` still `created` at `pay_by_at` (A-1) is not read by T008's lapse: T015's «pending» decides it.
  > **The owner, 2026-11-23, «موافق عالكل» (SRS DEC-112; Q-B3 (a)).** T015 binds payments'
  > `createProgrammePayee({ paymentMode, cipher })` («unverified in live mode», T008's entry) in `worker.ts` for the
  > sweep's `pay_by` step; T016 and T018 bind it in `main.ts`.
  > **Follow-up (PR #158 r1 Follow-up 2, 2026-11-23; the owner, «صلح ومتابعة أ»: a tasks.md line in B-P3; rare).** A
  > programme completes with its paid sessions never generated: `completion.service.ts:178-181` counts `in_full`
  > as fully paid, so if the rest's generation was refused (`slot_unavailable`, T006) only session 1 exists, and
  > 72 h after it the enrollment moves to `completed` and the close hook closes the programme. 9,500 EGP paid, 0 of
  > 40 sessions written; `ijazah_end` (350 + 6,650 − refunds) is held only while the case is open. The gate also
  > waits for that case (or for the N + 1 rows), red first.
  > **Follow-up (PR #158 r1 Follow-up 3, 2026-11-23; the owner, «صلح ومتابعة أ»: a tasks.md line in B-P3).** A first
  > payment confirmed late generates from `pay_by_at`, which may be in the past (`jobs/confirm-enrollment.ts:509-514`,
  > `from = pay_by_at`, lead 0): a paid event processed after the first weekly occurrence past `pay_by_at` writes a
  > session already begun. With this task's «pending at `pay_by`» rule: floor at the confirm instant, red first.
  > **Follow-up (PR #158 r2 Follow-up 1, 2026-11-23; B-P3's conflict check Q-8 (a), the owner, 2026-11-24, «موافق على الكل (أ) مع تحسين س٢»).** A close ignores a
  > first payment still being processed (paid, `confirmed_at` NULL): `programme.cancel` (`programmes.service.ts:683-725`)
  > and the lapse (`:818-848`) read no order. «Pending» at `pay_by` also counts a paid, unconfirmed programme order
  > (`programmeProcessing`, `:893-900`), so the lapse waits; `programme.cancel` refuses it `payment_processing` (additive
  > in `programmeCancelRefusal`). Example: 9,500 EGP paid two minutes before `pay_by`, the worker restarting: no lapse
  > and no cancel until the confirm step runs. Red first, each.
  > **B-P3's conflict check (the owner, 2026-11-24, «موافق على الكل (أ) مع تحسين س٢»).** Q-3 (a): the sweep derives `next_due_at` under the programme's lock on every
  > step from the paid months' sessions (`lastToEnd`) and writes it when it moved (no writer exists today); a postponed
  > last session moves it. Q-6 (a): `programmeMayComplete` (`completion.service.ts:178-181`) also waits while an open
  > `slot_unavailable` or `party_restricted` case is on the enrollment. Follow-up 3 (settled by its text): the first
  > payment's sessions start after max(last end, `pay_by_at`, the confirm instant), lead 0.
  > **Lane b's Paymob questions (the owner, 2026-11-24, «موافق على س١٠ (أ) بالتظبيطات وس١١ (أ)», typed in B-P3's review session; SRS DEC-113).** The sweep asks the gateway at once after an automatic
  > order fails, on the next minute, not only before the day-1 retry, so the student sees «pay now» or «change card»
  > right away. No retry ever runs without an authenticated kind: an unanswered inquiry means no retry (DEC-110), an
  > answer with no code means `hard`. Red first.
  > **Done in part (B-P3 lane c, 2026-11-24).**
  > - The windows' step reads the suspension cases again under its locks, and past `pay_by_at` waits while a programme
  >   order is payable or paid and not yet processed (payments' `checkoutOrdersAmong`, bound as `orders`);
  >   `programme.cancel` refuses `payment_processing` then (additive in `programmeCancelRefusal`), once `orders` is bound.
  > - `programmes.rules.ts`: the due point by `lastToEnd` over the paid month's sessions (Q-3 (a)); the due, retry
  >   (1, 3, 5, 7 whole days on the instant, soft only, at most 4, only with a card, never while unanswered or with no
  >   authenticated kind), `charge_unknown` (the 6th unanswered ask, 10 minutes apart, once per order; withdrawn by an
  >   answer) and pause steps; the cadence; the DST spec of the day-7 retry against the next occurrence.
  > - `programmes.service.ts` `createProgrammeMonths`: each step its own transaction (the teacher key-shared, the
  >   programme, the enrollment), the due point written when it moved, payments' `record` on the step's transaction, the
  >   gateway's call handed back for after the commit, the pause's `programme_paused` row and live signal.
  > - `jobs/advance-programmes.ts`: the page, the suspension filter, the windows' step, the ask before the steps, the
  >   call after commit; its double-run spec over a stand-in sweep.
  > - Q-6 (a) in `completion.service.ts`; FU3 in `confirm-enrollment.ts`; kernel.md's 006:T015 row.
  > - Specs: `programmes-months.rules.spec.ts`, `programmes-months.service.spec.ts`, `advance-programmes.spec.ts`,
  >   `tests/db-integrity/advance-programmes.spec.ts`, red first, with named mutants.
  > **Follow-up (B-P3 lane c, 2026-11-24): waiting for approval (outside lane c's files).** (1) `modules/booking/index.ts`
  > exports `createProgrammeMonths`, `programmesToSweep` and their types, so the job and the DB specs reach them through
  > the entry. (2) Payments has no answer of a month's orders: a reader of the month's latest automatic order (status,
  > expiry, decline kind, attempt), whether a programme order is payable or paid unconfirmed, and whether a card is
  > saved (a boolean), with its `index.ts` export; `worker.ts` binds the job only once it exists. (3)
  > `booking-slots.service.ts` and `main.ts` hand `checkoutOrdersAmong` to `programme.cancel`, so its
  > `payment_processing` runs in the API. (4) The worker has no live channel to the API's streams: the pause's
  > `enrollment` signal goes on the transaction's publisher, which no worker binds (N-15).
  > **Follow-up (B-P3 lane c, 2026-11-24): a question.** Whether approving or extending a `charge_unknown` item
  > (approve: no charge found, the order expired as a soft decline, retries on; extend: keep asking) is T015's or
  > T021's: T015's text names the item's opening and withdrawal, not its decision. `ALLOWED.charge_unknown = []`
  > stays as lane b set it.
  > **Settled (B-P3 lane c, 2026-11-24; the owner, «موافق», typed in the review session).** (1) booking's `index.ts`
  > exports the month steps and the page. (2) payments' `programmeMonthOrdersOf` (no lock; `cardSaved` a boolean
  > only, SC-707) and its export. (3) `createBookingServices` takes `programmeOrders`, bound at `main.ts` to
  > `checkoutOrdersAmong`, so the API's `programme.cancel` refuses `payment_processing`
  > (`advance-programmes-binds.spec.ts`). Q-4: approving or extending a `charge_unknown` item is T021's;
  > `ALLOWED.charge_unknown = []` stays. Q-5: a failed automatic order with no kind is asked on the sweep minute after
  > the failure (its `updated_at`), then every `slot_hold_ttl_minutes` (10), at most `programme_charge_inquiry_tries`
  > (6) times; then asking stops and nothing is written (no item, no column): the order stays failed with no kind, is
  > never retried, and the month is paid by hand; a later authenticated soft kind starts the retries from then. The
  > job is registered in `worker.ts`'s `006:` block (`advance-programmes-binds.spec.ts`). DB specs: the double run
  > (two sweeps at once: one order, one payment, one item) and the month step's races against the webhook's paid, a
  > manual checkout of the same month and `programme.cancel` (`tests/db-integrity/advance-programmes-sweep.spec.ts`),
  > red first. The race against a stop's approval is T017's.
  > **Follow-up (B-P3 lane c, 2026-11-24).** The pause's `enrollment` signal is added on the transaction's publisher,
  > which no worker binds: the worker has no live channel to the API's streams (`main.ts` holds the only
  > `InProcessLiveBus`), so a pause reaches a client only on its next read (N-15). T008's windows' signal is the same.
  > **Follow-up (PR #160 r1, 2026-11-24, Follow-up 1).** The last month's `charge_unknown` item is not withdrawn by its answer:
  > `programmesToSweep` (`booking/programmes.repository.ts`) takes only `months_paid < month_count`, so once the last
  > month's unanswered charge is recorded paid the programme leaves the page and the item stays open until completion's
  > close hook withdraws it. T021's decision must read the order's state before it acts. Rare.
  > **Follow-up (PR #160 r1, 2026-11-24, Follow-up 3).** The asking cadence stores no ask: `inquiryDue` / `asksMade`
  > (`booking/programmes.rules.ts`) count by the clock, so a sweep minute that misses an ask's 60-second window (a slow
  > run, a restart) skips it, and the item can open after fewer than 6 real asks. For a failed order with no kind the
  > six windows end 51 minutes after the failure whether or not an ask ran: a worker down for that hour leaves a soft
  > decline (insufficient funds) never retried, the month by hand. Safe; worth one stored counter.
- [x] T016 [US3] Manual renewal and the automatic renewal off (FR-713a, FR-715, FR-716, FR-722, FR-724),
  `programme.renew` and `programme.autoRenewOff`, in `modules/booking/programmes.service.ts`, `programmes.router.ts`,
  `modules/payments/checkout.service.ts`, `modules/payments/programme-cards.*`:
  - `programme.autoRenewOff` (the student, at any time) deletes the card under the programme's row lock (kernel.md's
    order, programme → enrollment → payment), the lock the sweep's due step reads the card under, so the two cannot
    race; later months by hand under the same rules; a charge already `created` stays (DEC-95, settled by the review session as the reading of the owner's (a): a charge already sent cannot be recalled; PR #153 r1
    Major 4 (a), r2 Minor 1), red first, with a race spec against the due step;
  - refused `party_suspended` while a suspension case is open (PR #153 r1 Minor 2);
  - open from `programme_renew_early_days` for a student without a card; refused `charge_pending` while an automatic
    order is `created`;
  - «pay now» and «change card» after a failure;
  - `programme.pay` and `programme.renew` refuse a typed `CONFLICT` `payee_unverified` before the gateway while, in live
    mode, the teacher's payout account is not verified (read through T008's payments entry; `paymob.adapter.ts:220-222`, `checkout.service.ts:507-508`; PR
    #153 r3 Minor 1, r4 Minor 2), red first, a spec for each mode: in test mode nothing is refused and the stand-in
    charges;
  - after a `no_payee` refusal, once the payout account is verified `programme.renew` takes the month by hand («pay
    now»), red first (PR #153 r4 Minor 1);
  - the paid month generates from max+1 and the next occurrence, clears `paused_at` and withdraws an open stop request
    with one log line;
  - live signals; adversarial registration.
  > **v1.1 (PR #153's review, round 4, follow-up 1; the owner, 2026-11-21, «بعد الإطلاق v1.1»; SRS DEC-101).** A push
  > telling the student that payment has opened once the teacher's payout account is verified. Not built in the first
  > release: the screen shows «pay now» (T019). `PLAN.md`, «The first update (v1.1)».
  > **Follow-up (B-P2 lane a, 2026-11-23; the owner, «موافق الكل أ»).** The paid month that clears `paused_at`
  > writes the `programme_resumed` enrollment event, one row on its transaction, red first, as T007's offer writes
  > `programme_offered` (FU-A1 (a)).
  > **B-P3's conflict check (the owner, 2026-11-24, «موافق على الكل (أ) مع تحسين س٢»).** The paid month's resume (`active`, `paused_at` cleared, an open stop withdrawn
  > with one line, `programme_resumed`) is written by the confirm step's booking entry (`writeProgrammePaid`,
  > `programmes.repository.ts:259-277`), where every paid month lands, an automatic one after a pause included.
  > `programme.autoRenewOff` gains its refusal enum (`party_suspended`, `closed`; B-P2 Q-B1's precedent). `programme.pay`
  > gains the `payee_unverified` check with `programme.renew` (no code refuses it today).
  > **Done (B-P3 lane d, 2026-11-24).** `programme.autoRenewOff` (booking `turnAutoRenewOff`; refusals
  > `closed`, `party_suspended`, contract `programmeAutoRenewOffRefusal`): the programme's lock, then the
  > enrollment's, then payments' `deleteProgrammeCard`, one line, `enrollment` to both parties.
  > `programme.renew` (payments' `programmeRenew` over booking's `checkedProgrammeRenew`, run before the
  > gateway and again under the record's locks): month `months_paid` + 1 at `packages/money`'s month
  > amount (10,000 EGP over 40 sessions: month 2 = 1,000; the last month the remainder), the assessment
  > order's rates (R-511), the checkout's TTL, a ticked consent kept as `card_consent_at` («change card»);
  > refused `closed`, `nothing_due`, `party_suspended`, `charge_pending` (the month's automatic order
  > `created`), `not_due_yet` (a card and no failure; no card before the due point less
  > `programme_renew_early_days`), FR-BOOK-12's `PREVIOUS_CHECKOUT`. `programme.pay` and `programme.renew`
  > refuse `payee_unverified` before the gateway through T008's `createProgrammePayee`, which
  > `createCheckoutServices` builds over `paymentMode` (`main.ts`'s `006:` line,
  > `programme-renewal-binds.spec.ts`). The paid month's resume in `writeProgrammePaid` /
  > `recordProgrammePaid` (the confirm step hands its log): `active`, `paused_at` cleared,
  > `programme_resumed`, an open stop withdrawn, one line each. Races
  > (`tests/db-integrity/programme-renewal.spec.ts`): the «off» against the due step both ways, the resume
  > against the pause both ways, the renewal against a retry of the same month; kernel.md `006:T016`;
  > adversarial `autoRenewOff` and `renew`, both directions. Approved outside files (the owner,
  > «موافق عالكل», 2026-11-24): booking's and payments' `index.ts`, `main.ts`'s `006:` line.
  > **Follow-up (B-P3 lane d, 2026-11-24; the owner, Q-D2 (a)).** A card saved by a «change card» payment
  > can be written again after the student turns the automatic renewal off, when Paymob's TOKEN callback
  > arrives after the «off» (month 3 paid 18:00:00 with consent, «off» at 18:00:20, the callback at 18:00:30:
  > the card saved again and month 4, 1,000 EGP, charged at its due point). Rare (a window of seconds);
  > not guarded: the «off» stores no state (it only deletes the card), and refusing a card after an «off»
  > would also refuse a later consent. The student turns it off again; the screen shows the card.
  > **Follow-up (B-P3 lane d, 2026-11-24).** The paid month's resume signals `enrollment` on the confirm
  > step's transaction publisher, which no worker binds (lane c's N-15 follow-up under T015): a client
  > sees the resume on its next read.
- [x] T017 [US4] The stop request, the close and the reopen (FR-723, FR-725, FR-727; R-513), in
  `modules/booking/programmes.service.ts`, `programme-requests.*`, `programmes.router.ts`,
  `modules/booking/programmes-admin.router.ts` (the admin decisions):
  - `programme.request` `stop` (refused before 7 days);
  - `programmes.decide` approving it → `programme_stopped` through the close hook, the time free at once, T011's
    release;
  - `programmes.reopen` under the slot's lock with `slot_taken`, `party_restricted`, `gender_mismatch`, `paused_at` =
    the reopen time;
  - audited; live signals; adversarial registration.
  > **Follow-up (PR #153's review, round 1, follow-up 1; the owner's «Approve all», 2026-11-20).** A programme stopped,
  > reopened and stopped again cannot write a second `programme_stopped` release (`@@unique([enrollmentId, milestone])`),
  > and T011's «shares − the half released or owed − the refund share» subtracts only the half, while today's code
  > subtracts every written release (`share-release.rules.ts:251-254`). With a first stop releasing 2,800, a reopen and
  > 1,000 more paid, an end built to the letter would release the 2,800 again and a second stop nothing for the new
  > month's 700. The fix: «− every release written», and a release per stop. Rare; not scheduled.
  > *(B-P2, the owner, 2026-11-23, Q-5 (a).)* The first half is closed by T011 (the end subtracts every release
  > written); «a release per stop» stays not scheduled.
  > **Follow-up (B-P2 lane a, 2026-11-23; the owner, «موافق الكل أ»).** `programmes.reopen` writes the
  > `programme_reopened` enrollment event, one row on the reopen's transaction, red first, as T007's offer writes
  > `programme_offered` (FU-A1 (a)).
  > **Follow-up (B-P2 lane b, T008, 2026-11-23).** T008's `programme.request` answers `stop` with `not_paused` while
  > the programme is not `paused` and throws on a paused one (no path pauses before T015); `programmes.decide`
  > refuses any decision on a `stop` item `decision_not_allowed`. T017 replaces both.
  > **B-P3's conflict check (the owner, 2026-11-24, «موافق على الكل (أ) مع تحسين س٢»).** `programme_stopped` joins `ProgrammeEndReason`
  > (`programme-close.service.ts:96`) and releases through its own branch (`share-release.rules.ts:565-575`); R1b's
  > `CLOSE_RELEASES` is untouched.
  > **Lane e's questions (the owner, 2026-11-24, «موافق عالكل», typed in B-P3's review session).** Q-e1 (a): the
  > reopen moves the enrollment through a third writer of the status, `reopenStoppedEnrollment`
  > (`enrollment-side.repository.ts`; `cancelled` `programme_stopped` with `confirmed_at` set → `confirmed`, the reason,
  > `slot_released_at` and `admin_end_reason` cleared, never `confirmed_at`), its one reach the reopen; the confirmation
  > gate widened. Q-e2 (a) `not_stopped`, Q-e3 (b) `slot_inactive`, Q-e6 `time_taken` (another booking of a party
  > over the weekly time's coming weeks, as restore reads it), additive in `programmesReopenRefusal`. Q-e4 (b): a stop's
  > approval refused `sessions_pending` (additive in `programmesDecideRefusal`) while a session of the programme is
  > `scheduled` or a remedy is open; example: month 1 is 4 × 250 EGP, a make-up set for 12/03, the approval on 11/30 →
  > refused. Q-e5 (a): the audit label of `programme.reopened` («إعادة فتح برنامج الإجازة» / «Programme reopened»).
  > **Done (B-P3 lane e, 2026-11-24).**
  > - `programme.request` `stop` (`programme-requests.service.ts`): `not_paused`, `too_early` (`paused_at` +
  >   `programme_stop_request_days`, whole days on the instant, the database's clock), `request_open`; the open stop
  >   with the reason, its teacher the row's; one line of ids; `enrollment` to both parties.
  > - `programmes.decide` on a stop: approve → `programme_stopped` through booking's own end and the close hook (the
  >   time free at once, the card deleted, T011's release: 17,500 + 70,000 = 87,500 pt in the DB spec); decline;
  >   `sessions_pending`; `not_open` once no longer paused; no extension.
  > - `programmes.reopen` (`programmes-admin.router.ts`, audited `programme.reopened` with the administrator's
  >   reason): users, the teacher's slots' key, the slot, the programme, the enrollment; `not_stopped`,
  >   `party_restricted`, `gender_mismatch` (both directions), `slot_inactive`, `slot_taken`, `time_taken`; the
  >   enrollment `confirmed`, the programme `paused` since the reopen, one `programme_reopened` row; no session.
  > - Races, red first (`tests/db-integrity/programme-stop.spec.ts`; kernel.md 006:T017): the approval against the
  >   sweep's due step (006:T015's open item), the reopen against a new booking of the same weekly time.
  > **Follow-up (B-P3 lane e, 2026-11-24).** The admin harness of `tests/adversarial` covers the user surface only:
  > `programmes.reopen`'s gender refusal is asserted both ways in the unit and DB specs, not by the harness.
  > `programme.request`'s registration is unchanged (both directions, `not_paused`).
  > **Follow-up (PR #160 r1, 2026-11-24, Follow-up 2).** A close while a charge is under way: approving a stop refuses
  > `sessions_pending` but has no `payment_processing` (the cancel and the lapse have it since Q-8). Example: the
  > student pays month 4, 1,000 EGP, by `programme.renew` while the administrator approves the stop; the paid order lands
  > on a cancelled enrollment as a `duplicate_payment` case, and `awaitedOrdersOf` (which walks by month number only)
  > counts its 700 EGP share in the `programme_stopped` release until the refund is recorded. Also, after any close an
  > unanswered automatic order is never asked about again (the sweep takes `confirmed` enrollments only). Rare; needs
  > an additive refusal code.
- [x] T018 [US2] [US6] The reads (FR-726, FR-727), in `modules/booking/programmes.service.ts`,
  `programmes.repository.ts`, `programmes.router.ts`, `modules/booking/programmes-admin.router.ts`, and
  `modules/payments/payments-monitor.*`:
  - `programme.get`, the two parties only, the card to the student only, `teacherUnavailable` (FR-BOOK-19),
    `payeePending` (in live mode, the teacher's payout account not verified; false in test mode, a spec for each mode;
    PR #153 r3 Minor 1, r4 Minor 2; read through T008's payments entry) and `payBlocked` (a `pay_blocked` item is open),
    with its adversarial registration;
  - `programmes.queue` (paused, stop, refusal, no_offer, pay_blocked; oldest first, how late, the reason; a `pay_blocked` item with whether the payout account is
    verified now) and `programmes.get`
    (admin);
  - the monitor's `kind`, `instalmentMonth`, `automatic`, `declineKind` (`payments-monitor.*`).
  > **The owner, 2026-11-23, «بس خلي جنب مفيش عرض السبب اللي العرض متعملش بسببه او اللي المعلم بعته يعني» (SRS
  > DEC-112).** The queue offers no `refusal` filter (the value at `packages/contracts/src/admin/programme.ts:31` is
  > kept, unused, as the next note says; R-API-9; PR #158 r1 nit): no new refusal item can exist (T008's note). `programmes.queue` and the admin `programmes.get` (the
  > programme's history) read a `no_offer` item's `reason`, the administrator's record written by `programmes.decide`
  > (T008), beside the item; `programmeRequestItem.reason`'s comment (`:48-49`) says so.
  > **B-P2 (2026-11-23; R-API-9, the review session's Q-B6 (a)).** The `refusal` value is not removed from
  > `programmesQueueFilter` (`packages/contracts/src/admin/programme.ts`): R-API-9 keeps a published enum value
  > (additive only; deprecate, then remove after a minimum client version), and `contract:snapshot --check` refuses the
  > removal. It stays, marked unused since SRS DEC-112, and the queue never offers it, as `programmeRequestRefusal`'s
  > `assessment_not_delivered` and `offer_sent` stay unused since T008.
  > **The owner, 2026-11-23, «موافق» (B-P2 lane e's FU-E1 (a)).** On the payouts screen («تحويلات المعلمين»), every
  > programme release lists the paid orders it draws from, with the amount from each, before the switch is turned on
  > (B-P4). Today `payouts.service.ts` `releaseLinesOf` shows `order.paymentId`, which for a programme is the
  > assessment's order for every release (T011 keeps `ReleaseFacts.order` as the first paid order and adds `orders`).
  > Built here, with the reads (`modules/payments/payouts.*`, the admin payouts page). Example: offer 10,000 EGP by
  > months, fee 500: `ijazah_half` 1,837.50 lists the assessment (350) and the months it draws from (700 each, capped).
  > **The owner, 2026-11-23, «ايوة الادمن ساعتها بقا بتقرر اننا نديها للطالب بطريقة ما» (PR #158 r1 Q-R1 (b)).**
  > `programmes.queue` and the admin `programmes.get` carry, on a `no_offer` item, whether the assessment was held
  > (session 1's outcome chain, T008's read), so T021 can show «the assessment was not held; the fee is unreleased».
  > **Follow-up (PR #158 r2 Follow-up 2, 2026-11-23; the owner, 2026-11-24, «موافق على الكل (أ) مع تحسين س٢»).** «The fee is unreleased» is reachable only from the
  > `no_offer` decision. The admin `programmes.get` carries «the assessment was not held» on any closed programme with no
  > `assessment` release (`assessmentHeld`, `share-release.rules.ts:463-467`), so T021 shows it on the programme's page
  > too. Example: fee 500 EGP; cancelled Monday; a dispute upheld Wednesday as the teacher's no-show → the 500
  > unreleased, the page says so. Red first.
  > **B-P3's conflict check (the owner, 2026-11-24, «موافق على الكل (أ) مع تحسين س٢»).** Q-9 (a): the admin `programmes.get` gains `cardSaved` (a boolean, never a card
  > detail). Under Q-1 (a) the queue offers `charge_unknown` beside `pay_blocked` (T021 shows it). FU-E1:
  > `payoutRelease` gains `orders: [{ paymentId, amount_piasters }]` (additive).
  > **Follow-up (carried from T014 (the owner, 2026-11-24, «موافق», typed in B-P3's review session); option (d)).** The admin monitor and an automatic order with no
  > gateway id (its first step unanswered, or refused before it was sent): the contract keeps `gatewayOrderId:
  > z.string()`, with no snapshot change and no new field. `payments-monitor.repository.ts` drops the refusal in
  > `withGatewayOrderId` (today one such order fails the whole list page); the rows keep `string | null` inside, the
  > search compares the inner value (`adminSearch` is `min(1)`, so `''` never matches), and only the contract's edge
  > maps NULL to `''`. The admin pages (`AdminPayments.tsx:148`, `PaymentPanel.tsx:84`, `:170`, `:242`; outside
  > files, approved) show «—» for `''` with a short ar/en line saying the order has no Paymob number (refused before
  > it was sent, or Paymob gave none); `check:i18n:admin`. No nullable field until a page needs one (R-API-9 keeps a
  > published field forever). Example: a 1,000 EGP automatic order whose intention got no answer is listed with
  > «—», and every other order on its page is listed too. Red first: the list page, `payments.get` and the
  > enrollment's `paidOrders`.
  > **Settled (the owner, 2026-11-24, «موافق عالكل», typed in B-P3's review session; lane f's stop 1).** Q-f1 (a):
  > `booking-slots.service.ts`, `booking/index.ts`, `payments/programme-cards.repository.ts` (`programmeCardOf`, the last
  > four and the brand only), `payments/index.ts` and `share-release.rules.ts` (`export` on `awaitedOrdersOf`) approved.
  > Q-f2 (a): `chargePending` is true while the month's automatic order is `created`, until the gateway answers, expired
  > or not. Q-f3 (a): `renewOpen` is «`programme.renew` would be accepted now» (one rule, `renewalRefusalOf`, shared
  > with the renewal's check): with a card saved only after a failed or expired charge («pay now», «change card»), with
  > none «renew now»; false while `payeePending`, `chargePending` or a suspension holds; no new field. Q-f4 (a): the two
  > administrator reads are audited `programmes.listed` and `programmes.viewed` (admin-surface.md amended). Q-f5 (a):
  > each programme release draws its orders' shares oldest first, each less what earlier releases took (offer 10,000
  > EGP over 10 months, fee 500, 70 %: `ijazah_half` 1,837.50 = 350 + 700 + 700 + 87.50; `ijazah_end` 5,512.50 =
  > 612.50 + 700 × 7).
  > **Done (B-P3 lane f, 2026-11-24).** `programme.get` (participant; NOT_FOUND to anyone but the two parties; the card's
  > last four and brand to the student only; `payeePending` through T008's payee entry, a spec per mode against the
  > real `createProgrammePayee`), `programmes.queue` (`charge_unknown` added; `no_offer` with `assessmentHeld`,
  > `pay_blocked` with `payeeVerifiedNow`) and the admin `programmes.get` (orders by kind, items with reasons,
  > `cardSaved`, `assessmentHeld` on a closed programme with no `assessment` release); the monitor's four columns and
  > option (d) («—» and its line on the admin pages); FU-E1 (`payoutRelease.orders`, the payouts page); the binds in
  > `main.ts` and `surfaces/context.ts` (`006:T018` lines, a source-level bind spec); adversarial `programme.get`, both
  > directions; `tests/db-integrity/programme-reads.spec.ts`.
  > **Follow-up (B-P3 lane f, 2026-11-24).** (1) `packages/contracts/src/admin/payments.ts:58-60` still says the four
  > terms are «absent until T018 answers them»: a stale comment (the owner, 2026-11-24). (2) The queue reads a
  > `no_offer` item's `assessmentHeld` and a `pay_blocked` item's payee once per item (sessions has no batched entry),
  > bounded by `admin_list_page_size`. (3) `programmes.listed` and `programmes.viewed` have no label in
  > `apps/admin/src/pages/audit/actions.ts` yet: the audit page shows the stored action (T021). (4) FU-E1: a refund's
  > share is taken off the end release, so the last orders stay partly undrawn; a complaint or direct-end close is
  > attributed oldest first too, not by each session's own order (Q-f5 (a)).

## Phase 4: Screens and proofs (B-P4, on today's design; amended 2026-11-21)

- [x] T019 [US1] [US2] [US3] The student's phone, `apps/mobile/src/features/student/programme/`:
  - the range and the fee on the profile;
  - the assessment's booking (each time's length, «sessions up to this long»);
  - the offer with its total, its months and the 48 h deadline (a reminder before it, FR-708);
  - pay in full or monthly with the consent line;
  - months paid and next due;
  - «renew now», «pay now», «change card»;
  - while `payeePending` is true, a line that payment opens once the teacher's payment details are verified, and no
    «pay now» or «change card»; once it is false, both again, the student paying the month by hand (PR #153 r3 Minor 1,
    r4 Minor 1);
  - on the offer: while `payeePending` is true, the same line and neither «pay in full» nor «pay monthly»; while
    `payBlocked` is true, a line that payment is stopped until the administration decides, no pay button, the
    cancellation still offered (FR-706b; PR #155's review, round 1, N3);
  - turn the automatic renewal off (shown while a card is saved; `programme.autoRenewOff`, FR-713a), and after it,
    the month's renewal by hand; while `chargePending` is true, a line that this month's charge is already under way
    (PR #153 r2 Major 1, Minor 1);
  - paused;
  - «the teacher is unavailable» (FR-BOOK-19).
  - i18n in a `programme` group.
  > **B-P4's conflict check (the owner, 2026-11-25, «س5 ب»; «6أ»; «موافق على الكل زي ما اقترحت / بس الشرح يتعمل لكل
  > الزراير مش للبرنامج بس», typed in B-P4's review session).** The screens hang on the enrollment detail
  > (`EnrollmentDetail.tsx`, `IjazahRequestPanel`'s pattern) and read `programme.get`. Q-3 (a): the student's
  > `enrollments.list`/`get` gain an optional `programme: { state, payBy, payReminderFrom }` (additive), so the card and
  > the detail know a programme. Q-4 (a): the enrollment outputs' session count is widened to
  > `MAX_PROGRAMME_SESSION_COUNT + 1` (a programme of more than 51 offered sessions failed the output parse of the
  > student's and the teacher's enrollment reads and of the panel's payment detail, `admin/payments.ts:163`), red first
  > on a 60-session offer. Q-5 (b) (FR-708, SRS DEC-114): a §3.14 setting `programme_pay_reminder_hours` (default 12,
  > Admin range 1–47; settings 109 → 110); while `offered`, the card and the detail show «pay before {date} {time}» from
  > `payBy` minus it; the server answers that instant as `payReminderFrom` on `programme.get` and on the enrollment's
  > `programme` (the phone reads no setting); no job; the push stays v1.1. Example: offer Mon 18:00, `payBy` Wed 18:00,
  > the line from Wed 06:00. The deadline shows as a date and time. The consent line (FR-713) is on «monthly»; «in full»
  > sends `saveCard: false`. The profile's programme card (range, fee), its booking bar and the booking sheet's length
  > per time replace today's narrowing (`ProfilePackage.tsx:35-36`, `TeacherProfile.tsx:100-101`,
  > `BookingSheet.tsx:221-222`). Every new Arabic string, the consent words first, goes to the owner before the commit.
  > **Lane a's stop (the owner, 2026-11-25, «تمام موافق», typed in B-P4's review session).** The `payeePending` line
  > reads «الدفع غير متاح مؤقتًا، وسيُتاح قريبًا.» / "Payment is temporarily unavailable and will open soon.", the
  > owner's wording in place of this line's «payment opens once the teacher's payment details are verified»; the gate is
  > unchanged (no «pay now» or «change card» while it shows). The cancellation is worded as declining the offer («رفض
  > العرض»), and `programme.cancel`'s `payment_processing` refusal shows its own line («دفعتك قيد التأكيد، لا يمكن رفض
  > العرض الآن.»). Q-A1 (a): after a programme payment the phone returns to the enrollment's page (a second
  > `checkout/hosted.ts` entry), not the assessment's success screen; Q-A2 (a): `CheckoutPrevious.tsx` continues a
  > payable programme order (`checkoutCurrentOutput.programmeOrder`). Both outside files approved.
  > **Done (B-P4 lane a, 2026-11-25; lane head `845b2540`, merged at `487dd3f6`).** `features/student/programme/`: the
  > profile's programme card (range, fee) and its booking bar; the booking sheet's length per time; the enrollment's
  > panel, shown only on the `programme` marker (the offer with its deadline as date and time, in full or monthly with
  > the consent on monthly only, «رفض العرض» behind a dialog, months paid and next due, «renew now» / «pay now» /
  > «change card» from `renewOpen` and the card, the off row only with a card, the `payeePending`, `payBlocked`,
  > `chargePending`, paused and unavailable lines); «ادفع قبل {date} {time}» from `payReminderFrom` on the card and
  > the page; a programme of 61 sessions drawn. Q-A1 (a): a programme payment returns to the enrollment's page
  > (`checkout/hosted.ts`); Q-A2 (a): `CheckoutPrevious.tsx` continues a payable programme order. 49 strings approved
  > by the owner (2026-11-25), `programme.student.payReminder` with them. Red first, named mutants, each restored and
  > cmp-checked (`track2\runs\b-p4\lane-a\`).
- [x] T020 [US2] [US4] The teacher's phone:
  - `apps/mobile/src/features/teacher/packages/` (the three prices with the average per length);
  - `teacher/programme/` (the offer with the deadline, «late since», the stop and refusal requests; while `payBlocked`
    is true, a line that the offer is with the administration because the payout account was not verified, FR-706b).
  > **The owner, 2026-11-23, «لا متخليش في زر رفض الطلب في التصميم / لازم بقى يخش يكلم الدعم من الاعدادات ومش هنوضحله
  > ده»; «طلب الايقاف يفضل زرار بس بيظهر بعد ال 7 ايام» (SRS DEC-112).** No refusal request and no refusal button: a
  > teacher who wants to refuse contacts support from settings, and the app does not explain this (no line, no hint).
  > The stop request stays a button, shown only from `paused_at` + 7 days (`programme_stop_request_days`, §3.14); the
  > server's `too_early` stays the guard (FR-723).
  > **B-P4's conflict check (the owner, 2026-11-25).** Q-2 (a): `programme.get` gains `stopRequestFrom` (datetime, null
  > unless paused; the teacher's), the server's `paused_at` + `programme_stop_request_days` on the database's clock, so
  > the button shows from that instant; `too_early` stays the guard. Red: «no stop button before it», «no refusal
  > button», each under a named mutant. Q-3 (a) for the teacher's students list/get (`programme: { state, payBy,
  > payReminderFrom }`). Q-6 (a): one «تواصل مع الدعم» row in the teacher's account (the existing support mailto), with
  > no word about refusing. The editor, the card, the groups' counts and the deactivate sheet stop narrowing to the fixed
  > package (`PackageEditor.tsx:58-62`, `PackageCard.tsx:46-47`, `PackageGroups.tsx:26-27`,
  > `PackageDeactivateSheet.tsx:53-63`). The offer form hangs on `TeacherEnrollment.tsx`.
  > **Lane b's questions (the owner, 2026-11-25, typed in B-P4's review session).** Q-B1 (a): `platform.publicConfig`
  > gains `programmeEnabled`, so a new ijazah-track package offers the three prices while the switch is on; Q-B2 (a):
  > `programme.get` gains the teacher's `offerTerms: { slotMinutes, prices }` (lengths ≤ the weekly time, the total
  > before sending); Q-B3 (a): the teacher's `stopRequestOpen`, «طلبك بانتظار قرار الإدارة» and no button while open.
  > Reading 1, «د»: while the switch is on, editing an existing recitation package shows its track fixed (no
  > ijazah-track option); a programme is made as a new package. Reading 2: no draft is offered.
  > **Done (B-P4 lanes s and b, 2026-11-25; merged at `43b2c2a8` and the integration's last lane-b merge).**
  > `features/teacher/packages/`: the programme package's card, groups and pause sheet, its editor with the three
  > prices, each with its share line and average (three `averagePrice` calls), `assessment_fee_unset` in the owner's
  > words; `features/teacher/programme/` on `TeacherEnrollment.tsx` (the `programme` marker only): the offer form from
  > `offerTerms`, its deadline as date and time, each refusal worded, the offer as sent, the `payBlocked` line, months
  > paid and next due, «late since», the stop button only from `stopRequestFrom` and «طلبك بانتظار قرار الإدارة»
  > while open; no refusal button or hint; the account's «تواصل مع الدعم» row. Every string approved by the owner
  > (2026-11-25). Red first, named mutants, each restored and cmp-checked (`track2\runs\b-p4\lane-b\`, `lane-s\`).
- [x] T021 [US6] The panel, `apps/admin/src/pages/programmes/`:
  - the queue (paused, stop, refusal, no_offer, pay_blocked) oldest first, decide, extend, reopen;
  - each screen explains itself: a `pay_blocked` item says why it opened, whether the payout account is verified
    now, and what each decision does (approve: the offer lapses, the fee kept; extend: 48 hours more from now);
  - the monitor's columns;
  - the `programme_enabled` setting's label explaining what flipping it does;
  - `admin.programme` i18n.
  > **The owner, 2026-11-23, «بس خلي جنب مفيش عرض السبب اللي العرض متعملش بسببه او اللي المعلم بعته يعني» (SRS
  > DEC-112).** The queue has no `refusal` filter (T018's note). Beside a `no_offer` item the panel shows why the offer
  > was not made, i.e. what the teacher sent to support, as recorded; deciding the item (approve, the refusal; or
  > extend) asks for that reason (1–500, mandatory, T008's note), and the dialog explains itself: approve closes the
  > programme as refused, the fee kept, the weekly time freed; extend gives the teacher 24 hours more from now.
  > **The owner, 2026-11-23, «ايوة الادمن ساعتها بقا بتقرر اننا نديها للطالب بطريقة ما» (PR #158 r1 Q-R1 (b)).** Deciding a
  > `no_offer` item whose assessment was never held (session 1's chain ended with no `done` or `student_no_show`; no
  > `assessment` release is owed, T011's note), the panel shows «the assessment was not held; the fee is unreleased» and
  > offers opening a compensation case for the student (FR-ADMIN-20 (c)); no case opens by itself. Example: fee 500 EGP,
  > the teacher absent and the remedy lapsed: the 500 goes back to the student by the Administrator's decision.
  > **B-P4's conflict check (the owner, 2026-11-25; SRS DEC-113, B-P3 lane c's Q-4).** Q-1 (a), amended:
  > `programmes.decide` takes `charge_unknown`'s approve and extend only, with no third «confirm paid» decision (a payment
  > is confirmed only by the gateway: R-HONEST-1, ADR 0026). Under the programme's row, then the enrollment's, then the
  > order's (kernel.md `006:T021`), the month's automatic order is read; still `created` → approve writes it `expired`
  > through payments' entry (a soft decline: the retries start from the decision), extend writes the item `extended`
  > (the asking goes on, and the gateway's answer confirms the month by itself; no new item for that order); an order
  > already answered → refused `charge_answered` (additive), nothing written (PR #160 r1 FU1). A DB race spec against the
  > sweep's inquiry, red first. The item's dialog says beside «extend»: «لو لقيت العملية مدفوعة في Paymob اختار مد،
  > والتأكيد هييجي من Paymob لوحده». Example: month 3, 1,000 EGP, charged Thu 18:31, item 19:31; Fri 10:00 nothing in
  > Paymob, approved → expired, retry 1 Sat 10:00, «pay now» shown at once; had Paymob shown it paid, extend, and the next
  > ask records it paid. The queue offers a `charge_unknown` tab and no `refusal` tab.
  > **Q-7, replaced by the owner's design (the owner, 2026-11-25, «لكل الزراير»).** The settings table shows an «i»
  > button beside each setting's name (hover: «اضغط للشرح»); a press opens a dialog with that setting's explanation. A
  > new piece of the admin design system. Every setting gets its explanation in B-P4 (110 with DEC-114's), each written
  > from its SRS §3.14 / ERD row and the code, never new behaviour; `programme_enabled`'s says on (old-style ijazah
  > packages deactivated, one audit entry), off (no new programme package or assessment; running programmes go on) and
  > ⚠️ off reactivates no package. The texts sit under their own leaves (not `admin.settings.keys`), and
  > `tests/admin-i18n/settings-labels.spec.ts` asserts one per registry key in both catalogues. All Arabic texts go to
  > the owner in one file at the lane's end. A setting another batch adds needs its explanation too.
  > **Q-8 (b) (the owner, 2026-11-25).** `ManualCaseDialog` gains an optional preset fixing the party to the student,
  > locked (as `remedyId` does). On a `no_offer` item whose assessment was not held, the line names the fee and that it is
  > the student's, beside «the assessment was not held; the fee is unreleased»; the button reads «افتح قضية تعويض
  > للطالب»; no case opens by itself. The monitor's four columns in the payments list and panel; the stale comment
  > `admin/payments.ts:58-60` and the labels of `programmes.listed` / `.viewed` (T018's follow-up).
  > **Done (B-P4 lanes s and c, 2026-11-25; merged at `1fdf7fad` and `0f162878`).** Lane s: `programmes.decide` takes
  > `charge_unknown`'s approve and extend only, under the programme's, the enrollment's and the order's locks
  > (kernel.md `006:T021`); approve writes a still-`created` automatic order `expired` (no gateway call;
  > `first_failure_at` = the decision's instant only when none is set), an answered order is refused `charge_answered`;
  > the race against the inquiry's answer both ways (`tests/db-integrity/programme-charge-unknown.spec.ts`); bound in
  > `main.ts`'s `006:T021` block (`programme-decisions-binds.spec.ts`). Lane c: `pages/programmes/` (the queue without a
  > `refusal` tab, each tab and decision explained, the no_offer reason 1–500, «مد» with the owner's line on
  > `charge_unknown`, «رسوم جلسة التقييم {amount} من حق الطالب» read through `payments.get` and «افتح قضية تعويض
  > للطالب» on `ManualCaseDialog`'s locked student preset, the reopen); the monitor's four columns; the audit labels of
  > `programmes.listed` / `.viewed`; the stale `admin/payments.ts` comment; Q-7: `InfoButton` and an explanation for
  > each of the 110 settings (`programme_enabled`: on, off, ⚠️ off reactivates no package), the labels spec requiring
  > one per key; five older strings say «التقييم»; `docs/design/components.md` lists `InfoButton`. Every string
  > approved by the owner (2026-11-25). Red first, named mutants, each restored and cmp-checked
  > (`track2\runs\b-p4\lane-s\`, `lane-c\`).
  > **Follow-up (PR #161 r1, 2026-11-25, Follow-up 2, nit 3; the owner kept it a follow-up).** The panel shows the
  > reopen on any closed programme with an approved `stop` in its history (`apps/admin/src/pages/programmes/
  > ProgrammePanel.tsx:126`, `stoppedByItsStop`), so a programme stopped, reopened, then closed again by something
  > else still shows it; the server refuses `not_stopped` in its own words and writes nothing. Rare (rule 6). Fix:
  > show the reopen only when the latest approved stop's `decidedAt` is at or after `closedAt`.
- [x] T022 The final adversarial reach: no user procedure unregistered (`procedure-harness.spec.ts`, with `programme`
  in the both-directions reach and the never-exempt routers since T007, so teacher-kind procedures count), and the
  card-detail assertions across the suite.
  > **B-P4's conflict check (the owner, 2026-11-25).** The reach is met on `76b2bd2d`
  > (`procedure-harness.ts:286-301`, `procedure-harness.spec.ts:463-516`, the seven `programme.*` registrations). Added:
  > (1) an adversarial read of a programme with a saved card, both directions (the student last4 + brand, the teacher
  > `card: null`, everyone else NOT_FOUND); (2) one suite-level check that no programme response, log line or audit entry
  > of the run carries a token, a PAN-like digit run or an expiry (SC-707); (3) the changed reads' registrations
  > (`programme.get`'s `stopRequestFrom` and `payReminderFrom`, the enrollments' `programme`) re-read. Q-10 (a), PR #160
  > r2: Minor 1, a DB case: `inquire` on a manual `instalment` order with a gateway id, past its expiry, throws, the order
  > stays `created`, no `payment_events` row (red under A1); nit 1, a DB case: `checkout.status` answers while the latest
  > order is automatic with no gateway id.
  > **Q-i1 (the owner, 2026-11-25, «Yes, (a)», typed in B-P4's review session).** The adversarial world's logger
  > keeps every line (debug up) in memory, writes nothing to stdout, and the run-wide SC-707 check reads it.
  > **Done (B-P4 lanes s and i, 2026-11-25).** Every `programme.get` attack runs on programmes holding a saved card,
  > both directions (the student exactly the last four and the brand, the teacher `card: null`, everyone else
  > NOT_FOUND), and re-reads `stopRequestFrom`, `payReminderFrom`, `offerTerms` and `stopRequestOpen` (the student
  > never gets the teacher's fields). One check after the run scans every programme answer and refusal, every audit
  > entry naming the run's ids and every log line for a token, a card number, an expiry or a card field
  > (`programme.attacks.ts`, called from `procedure-harness.spec.ts`; `discovery-world.ts` captures the logs). No
  > procedure unregistered; `test:adversarial` 732 passed, 6 todo. PR #160 r2: Minor 1 (`inquire` on a manual order
  > throws, nothing written; red under A1) and nit 1 (`checkout.current` / `.status` with an automatic order and no
  > gateway id; red under L and P). Red first, named mutants, each restored and cmp-checked
  > (`track2\runs\b-p4\lane-i\`).
- [x] T023 The close:
  - quickstart.md §1–§3 on the last batch's commit, each run's output in its own file;
  - SC-703 and SC-706 timed by hand;
  - `docs/ARCHITECTURE.md`'s module graph;
  - the switch left off for the owner to flip (I-3).
  > **B-P4's conflict check (the owner, 2026-11-25).** Q-9 (a): §1 run on the last commit; §2 as its specs (a table from
  > each of the 14 steps to the spec that proves it, each output in its own file); §3, SC-703 and SC-706 on the phones day
  > with the stack running (`track2\b-p4\phones-day.md`). ARCHITECTURE gains «the graph the programme builds» from the
  > code; its header is untouched. The switch stays off. The constitution's 2.6.2 → 2.7.0 (ADR 0026) waits for the
  > integration's version pass (the owner, «Yes, keep 2.6.2»).
  > **Done (B-P4 lane i, 2026-11-25).** §1 run on the batch's last lane commit, each output in its own file; §2 as its
  > specs (`track2\b-p4\quickstart-s2-map.md`: each of the 14 steps to the specs that prove it; four missing steps
  > got their DB cases, extend then pay, the `payment_failed` push, no session while paused, the time free after
  > `offer_declined`); §3, SC-703 and SC-706 on the phones day (`track2\b-p4\phones-day.md`, steps 13, 26a, 27).
  > ARCHITECTURE gains «The graph the programme builds» (no new module edge; the functions booking declares and
  > where `main.ts` / `worker.ts` hand them in). The switch stays off: seed 0 (`prisma/seed.ts`), registry default
  > 0, only `settings.update` writes it.

## Phase 5: The free assessment, recitation as a programme and the assessment's postponement (B-FA; added 2026-12-01)

The owner's decisions of 2026-11-30 and his answers of 2026-12-01 on B-FA's conflict check
(`ejazah-tools\track2\b-fa\owner-answers.md`); SRS DEC-115 to DEC-118; ADR 0024 amended. Cut from `develop`
`9a4665b2`. The ERD rows 86–90 and rules 88–93, `data-model.md`, the contracts' docs and the kernel.md rows go in
their lanes' commits.

- [x] T024 The free assessment's and recitation programme's data (ERD rows 86–90, §15 rules 88–93; SRS DEC-115 to DEC-118). One migration `<stamp>_free_assessment_and_recitation_programme`: `free_assessment_offers` (55th table, one open per track, DELETE revoked, `period_mode` `same_day_for_all` / `days_from_signup` / `none` and `period_days` NULL only for `none`); `programmes` gains `assessment_kind` (`paid`, `free`, `none`), `free_offer_id`, `free_returned_at`, `free_return_reason`, the three rates (old rows back-filled from their assessment order) and the postponement and not-held columns (with `not_held_session_id`); `packages_programme_shape_check` on both tracks; recitation in full only; `packages.renewal_enabled`; `cancellation_reason` + `assessment_not_suitable`, `compensation_case_reason` + `assessment_refund_request`. `free_assessment_offers` a `LockedTable`. 14 settings in track 2's seed block (the not-held hours 48 and 48, `renewal_late_open_days` 7), the registry (with `default`) and `seed.spec.ts` (114 → 128), labels in both catalogues; the label of `programme_pay_rest_hours` says «after the offer». The migration spec covers the back-fill and every check. B-FA
  > **Lane d's questions (the owner, 2026-12-01, «خلاص توكلل على الله موافق على الكل», typed in B-FA's review session;
  > `ejazah-tools\track2\b-fa\owner-answers.md`, «Lane d questions»).**
  > - Q-d1: the three rates NOT NULL, back-filled from each programme's first processed assessment order only, no
  >   setting or §3.14 default; the migration stops with the count on any programme without one. `ijazah_integrity_b`
  >   was recreated empty first (the owner's word, typed in the implementing session); `ijazah` the same at its migrate
  >   (ask then). `insertAwaitingOffer` writes the rates the confirm step copies from the order it confirms.
  > - Q-d2 (b): `programmes.track`, the enrollment's, NOT NULL with a composite foreign key to
  >   `enrollments (id, snapshot_track)`, and a check: recitation ⇒ `payment_plan` NULL or `in_full`, `month_count`
  >   NULL (ADR 0027, constitution R-DB-4's declared caches, the schema gate's cache list).
  > - Q-d3 (a): `assessment_refund_request` is a code value of `COMPENSATION_REASONS`, added by T029; no migration.
  > - Q-d4 (a): a new enum `not_held_answer` (`agreed`, `refused`); enums 58.
  > - Q-d5 (a): no registry change; the panel's labels already say «from the offer» (SRS :772 is the PR's docs commit).
  > - Strings: the recitation track is «مسار التسميع» in every new string.
  > **Done (B-FA lane d, 2026-12-01).** Migration `20261130235000_free_assessment_and_recitation_programme` deployed on
  > `ijazah_integrity_b` (`prisma migrate diff` empty after): table 55 `free_assessment_offers` (one open per track,
  > its end, end date and period checks, UPDATE only of its end), the `programmes` columns with rules 89 to 92, the
  > shape check on both tracks, `packages.renewal_enabled`, `cancellation_reason.assessment_not_suitable`; five
  > enums. `free_assessment_offers` a `LockedTable`. Settings 114 → 128 (registry, seed, both catalogues with «i»
  > texts). ERD rows 86–90, rules 88–93, 55 tables; ADR 0027. Specs: `tests/db-integrity/free-assessment-schema.spec.ts`
  > (each check red by its own mutant, the back-fill and its guard by four), the writer's, the registry's and the
  > seed's; fixtures per rule d.
  > *(2026-12-01, B-FA lane f, the review session's answer (a) on T025's open limit.)* Settings 128 → 129:
  > `rate_limit_free_offer_switch` (5 per 3600 s, per Administrator; §3.14's dated row), the count of the
  > conflict check's §2.5 corrected; lane s adds the 130th (`rate_limit_assessment_not_held`).
  > *(2026-12-01, B-FA lane s, the review session's answer (a), the owner's «تمام» on the strings.)* Settings 129 → 130:
  > `rate_limit_assessment_not_held` (5 per 3600 s, per caller; §3.14's dated row), the label «حد بلاغات «الجلسة لم تتم»
  > والرد عليها» and its «i» text in both catalogues. The owner's Q-s8 adds the 131st, `assessment_no_time_cancel_days` (3).
  > *(2026-12-02, the owner's «غيّرها لطلب», typed in B-FA's implementing session 2026-12-01.)* The «did not happen»
  > claim is a «طلب», never a «بلاغ»: the 130th setting's label now reads «حد طلبات «الجلسة لم تتم» والرد عليها» (lane
  > a's second run). Code names stay.
  > **Amended 2026-12-01 (the switches redesigned; the owner, typed in B-FA's implementing session 2026-12-01: «يعم الباقة الجديدة هي المعتمدة في المسار مفيش حاجة اسمها مسار قديم بدون برنامج خلاص انساه / ومفيش حاجة اسمها يقدروا يعملوا البرنامج القديم بعد الوقف / انا عايز زرارين زر بيوقف انشاء باقات مسار تسميع جديدة عند فتحه وزر بيوقف انشاء باقات اجازة جديدة عند فتحه / بنفس مواصفات الازرار لكن زر البرنامج ده مينفعش»; his «ايوة صح» on the three points (on = new packages may be created, off = refused; off, existing packages stay shown and bookable and running enrollments go on; both on by default); on a teacher's own inactive package reactivated while off, his «لا مينفعش يفتحها», typed in B-FA's review session 2026-12-01 (it replaced his «موافق عالاتنين», «allowed»); SRS DEC-94's second note, FR-764; T034). Stays [x].** `programme_enabled` and `recitation_programme_enabled` default to 1 in the registry and the seed (were 0).
  > *(2026-12-02, T028's lane r2 note, ERD changelog row 92; T035.)* The line's `packages.renewal_enabled` was dropped
  > (migration `20261201115318_programme_renewal_switch`): the renewal switch is each enrollment's
  > (`programmes.renewal_enabled`, NOT NULL DEFAULT true). The pay window of `programme_pay_rest_hours` counts from the
  > offer (the panel's label «from the offer», Q-d5 (a)) and is now 72 h (T035; was 48).
- [x] T025 [US7] The free offers (FR-735 to FR-737; DEC-115). `freeOffers.list`, `.start` (keyed, the typed word, the period mode and days stored on the row, refused `free_offer_open`, `assessment_fee_unset`), `.end` (keyed, `free_offer_not_open`), `.returnAllowance` / `.countAgain` (reason, audited); `audit_logs` `free_offer.started` / `.ended` with the numbers; the `end-free-offers` job ends an offer at `ends_at` (one info line, an audit row by the system); `rate_limit_free_offer_switch`. Race spec: two turn-ons. Each refusal red first. B-FA
  > *(2026-12-01, B-FA lane f; the owner's answers to lane f's questions, «موافق عالكل», recorded in
  > `ejazah-tools\track2\b-fa\owner-answers.md`, «Lane f questions».)*
  > - Settings 128 → 129: `rate_limit_free_offer_switch` (5 per 3600 s, per Administrator), the count of
  >   the conflict check's §2.5 corrected; lane s adds the 130th.
  > - Q-f4 (the owner's change): the end at `ends_at` writes an `audit_logs` row `free_offer.ended_on_date`
  >   whose actor is the offer's `started_by` (he set the date), a distinct action from the hand end
  >   `free_offer.ended`; the offer row keeps `end_reason = 'end_date'`, `ended_by` NULL, and one info line.
  > - Q-f5 (b): `free_return_reason` gains `admin_returned` in its own migration
  >   `20261201012010_free_return_admin_returned` (deployed on `ijazah_integrity_b` on the owner's word);
  >   `returnAllowance` writes it with the typed reason in the audit entry, `countAgain` clears the pair.
  > - Q-f6: the typed word in either language, «تشغيل» / «turn on», «إيقاف» / «turn off», any other refused.
  > - The end date is typed as a calendar date (`endsOn`, the last Cairo day; R-TIME-6), the offer ending at
  >   that day's end. The audit target of `free_offer.started` / `.ended` / `.ended_on_date` is the
  >   `admin` (as `payouts.listed`), the offer's id and numbers in `after`; the corrections' the enrollment.
  > **Done (B-FA lane f, 2026-12-01).** `freeOffers.list`, `.start`, `.end` (keyed; the typed word in either language;
  > `rate_limit_free_offer_switch`, 5 per 3600 s per administrator, the 129th setting with its §3.14 row and both
  > catalogues' label and «i» text, the owner's word on the Arabic name «حد تشغيل عرض التقييم وإيقافه»), `.returnAllowance`
  > (`admin_returned`) and `.countAgain`, each audited (`free_offer.started`, `.ended` on the `admin` target with the
  > offer's numbers; `free_offer.allowance_returned`, `.allowance_counted_again` on the enrollment with the typed reason);
  > `jobs/end-free-offers.ts` every minute, `free_offer.ended_on_date` by the offer's `started_by`; all under
  > `lockKey('free-assessment', <track>)`. Specs: `booking/free-offers.{service,router}.spec.ts`,
  > `jobs/end-free-offers.spec.ts`, `packages/contracts/src/admin/free-offers.spec.ts`,
  > `tests/db-integrity/free-offers.spec.ts` (two turn-ons, red under «no track key»; the end date's audit row and
  > double run), `tests/seed/settings-registry.spec.ts` and `seed.spec.ts` (129); kernel.md's two `freeOffers` rows.
- [x] T026 [US7] The free booking (FR-738 to FR-745). `booking.assessment.bookFree` (keyed, `rate_limit_payment_initiation`): under `users`, `lockKey('free-assessment', track)`, `free_assessment_offers`, then the confirmation's order (a kernel.md row); refusals `free_off`, `free_used_up`, `free_period_ended`, `free_wait_days`, `free_cap_today`, `assessment_fee_unset`; the period read from the offer row; the hold confirmed with no `payments` row and no gateway call (a spec asserts the gateway double is never called); a spec that after a free booking `chat.send` succeeds for both parties and answers `CHAT_CLOSED` after a «not continued» close (FR-SESS-6); `freeStatus`. Returns and counts per FR-744. Race specs: the last free place of the day; a double tap; a booking against a turn-off. Adversarial: both gender directions. B-FA
  > **Done (B-FA lane f, 2026-12-01).** `booking.assessment.bookFree` (keyed, `rate_limit_payment_initiation`) and
  > `.freeStatus`: the six causes in the conflict check's order, the period read from the offer row, Cairo days by
  > `packages/time`, a returned free assessment out of the count, the N days and the cap (FR-744's counting); the hold
  > confirmed by booking's `confirmFreeEnrollment` with no order, no `enrollment_events(confirmed)` row and no gateway call
  > (the owner's Q-f1 (a); the R-HONEST-1 gate names its one reach); session 1 generated; the programme `free` on its offer
  > at the rates in force (FR-746); the programme's targets carry its kind and rates for payments (W-1 (b)). Specs:
  > `booking/free-assessment.{service,router}.spec.ts`, `tests/db-integrity/free-booking.spec.ts` (the free path and the
  > gateway double never called, the chat open then `CHAT_CLOSED`, the last free place of the day, a double tap, a
  > booking against a turn-off, each red under its own mutant), `tests/db-integrity/programme-targets.spec.ts`,
  > `tests/adversarial/free-assessment.attacks.ts` (both gender directions); kernel.md's `bookFree` row. Follow-up: the
  > automatic return (`free_returned_at`) on a teacher's or an administrator's cancellation of a free assessment is written
  > by T029's paths (lane s); the administrator's `sessions.cancel` (`session-cancel.service.ts`) is in no lane's list.
- [x] T027 [US7] [US8] The assessment's money (FR-746 to FR-751; DEC-117). A programme detected by its row, not its assessment order; the rates copied from the programme (pay, renew, the automatic charge); by months `(total − fee) ÷ N` per session, the last month the remainder; the 25 % base the total in both plans; the half over the offer's sessions (a `none` programme has no session 1); a free session 1 worth 0; the not-continued release at `assessment_teacher_share_percent`; the recitation programme's end and dropout through `programmePlaces` (the fee not refunded). Specs with the worked examples (10,000/500: 9,500, 10 × 950, 1,750, 20; 42 sessions: 952.40 × 10 + 476.00; recitation 2,400/300, 5 taken: 1,400). B-FA
  > **2026-12-01, owner Q-m2 (a)** (relayed by the review session; `ejazah-tools\track2\b-fa\owner-answers.md`): the
  > recitation example reads **1,225**, not 1,400. The untaken sessions are refunded by their own orders
  > (`programmePlaces`): the rest paid in full is 2,400 − 300 = 2,100, 175 a session over 12, so 7 untaken refund 1,225;
  > the teacher's release 210 + 5 × 122.50 = 822.50, the platform's part 352.50; the fee not refunded.
  > **2026-12-01, owner Q-m2 re-asked** (SRS DEC-119; «لو المعلم انسحب مياخدش حاجة، وأكد عليا نكتب ده في العقد»): on
  > recitation a teacher's dropout (`teacher_ended`, `absence_termination`) releases **0** to the teacher, the assessment
  > and the sessions delivered or missed included; the 822.50 above becomes 0. The student 1,225, the platform 1,175.
  > The ijazah track's dropout is unchanged (DEC-85).
  > **Done (B-FA lane m, 2026-12-01).** `packages/money`'s `programmeMonthAmount` (the rest ÷ N a session, 4 a month, the
  > last month the exact remainder). Pay, renew and the automatic charge read the programme's rates and kind from
  > booking's targets, and deduct the fee only where the assessment was `paid` (free and `none`: 0, no assessment order
  > read). An assessment's order is created at `assessment_teacher_share_percent`; the confirm step copies the share in
  > force and the order's rate (Q-m1 (a)). The releases tell a programme by its row: the 25 % of the total in both plans,
  > the half over the offer's sessions, a free session 1 worth 0, the recitation programme's end of its paid shares. The
  > recitation dropout refunds 1,225 and releases nothing (DEC-119); the case amount tells a programme by its row
  > (`case-amount.service.ts`). Specs: the worked examples, each red first (old code or mutants M-m1 to M-m3, restored and
  > `cmp`-checked). The admin strings for DEC-119 wait for the owner (`track2\runs\b-fa\lane-m\strings-ar.md`). The full
  > `pnpm typecheck` stopped on RAM five times after the merge of lane f; it was green before it (`4016a5e9`), and
  > `lint:types` is green over every changed file.
  > *(2026-12-02, T035, FR-765: a recitation offer is one month, at most 4 sessions; SRS DEC-119's note.)* The
  > 12-session examples above (2,400/300, 5 taken: 1,400, then 1,225, 822.50, 352.50, 1,175) are no longer allowed
  > offers. By the code's rules: 4 × 200 = 800, the fee 300 (the rest in full 500, 125 a session), 2 taken: the
  > student 250, the teacher 0, the platform 550 (T032's note).
- [x] T028 [US8] Recitation as a programme (FR-752 to FR-754, FR-761; DEC-116). `recitation_programme_enabled` and its turn-on deactivating old recitation packages (one audit entry with the count); the package gates, prices and refusals per track; the track literals widened (`programmes.service.ts:1095`, `:1696`, `:1842`); recitation in full only (`monthly` refused); `teacher.packages.setRenewal`; the renewal shown at the end while the switch is on, at the price then, 48 h to pay with the time held; the switch turned on after an end opens that renewal only within `renewal_late_open_days` (7) of the package's end and only while its weekly time is free, else `late_open_passed` or `time_taken`, each listed on the teacher's screen (a red spec at day 7 opens, at day 8 `late_open_passed`; race spec: a late turn-on against another student's hold of the same time); `booking.programme.bookAgain` for a later package with the same teacher (`assessment_kind = 'none'`, no session 1, the Enrollment confirmed with no order, the offer due 24 h from the booking, refused `assessment_needed`), with a spec that the chat opens for the offer. kernel.md rows. Each refusal red first. B-FA
  > **2026-12-01, the owner's answers to lane r's questions** (`ejazah-tools\track2\b-fa\owner-answers.md`, «Lane r
  > questions»; typed in the review session and the coordinator's session, «موافق عالكل», «ابدأ»): Q-r1 (a), the
  > renewal a confirmed enrollment `offered` at once, its sessions generated at payment, lapsed by the sweep; a late
  > turn-on by package, nothing stored. Addition 1: setting 132 `renewal_pay_days` (5, 1 to 28), the window from the
  > renewal's opening. Addition 2: while a renewal is open its weekly slot is not moved or turned off
  > (`SLOT_IN_USE`, cause `renewal_open`) and its package's switch is not turned off (`renewal_lock`), the phone's
  > controls disabled with captions. Q-r2, Q-r4 approved; Q-r5 (i): one named list of the no-order confirm paths.
  > **Done (B-FA lane r, 2026-12-01).** `recitation_programme_enabled`'s turn-on deactivates the old recitation
  > packages (one `packages.retired_by_switch` entry with the count); the package rules, prices and refusals per
  > track; the renewal answer's track from the row; recitation in full only (`in_full_only`; no month count, no months
  > paid); `teacher.packages.setRenewal` (keyed; `not_recitation_programme`, `renewal_lock`; turned on, the late open
  > answered `opened` / `notOpened` with `late_open_passed` or `time_taken`); the renewal at the package's end
  > (`renewals.service.ts`, bound into the close hook's `completed` close by `main.ts` and `worker.ts`), `pay_by_at`
  > = its opening + `renewal_pay_days`; `booking.programme.bookAgain` (no order, no session 1, the offer due 24 h from
  > the booking, the chat open; `assessment_needed`); a `none` programme's N offer sessions everywhere (the reads,
  > the offer's snapshot, the confirm step); the slot's renewal hold and the package's lock on the teacher's reads
  > (`renewalHold`, `renewalLockedUntil`). Specs: `tests/db-integrity/book-again.spec.ts`,
  > `recitation-renewal.spec.ts` (day 7 opens, day 8 `late_open_passed`, `time_taken`, the race, the guard, the
  > window from the opening), the packages, slots, settings, programmes and confirm-step unit specs, the gates
  > `confirmation-path.spec.ts` and `admin-writes-no-money.spec.ts` (the renewal writer named), `tests/adversarial`
  > (`bookAgain` both directions; `teacher-packages-renewal.spec.ts`), each red first (old code, stubs or mutants
  > M-r1 to M-r5, restored and `cmp`-checked, `track2\runs\b-fa\lane-r\`). Settings 131 → 132.
  > **Follow-up (B-FA lane m, 2026-12-01, seen in T032's full typecheck after merging `1a42d391`):** `tests/adversarial/book-again.attacks.ts:64` (TS2339: `programme` does not exist on the caller's `booking`, which shows only `slots` and `assessment`) and `:92` (TS7006). Not lane m's file; `app.router.ts:99-102` mounts `programme: bookAgainRouter` in the merged `booking`, so the caller's type misses it. Lane r or the integration. Also `tests/pipeline/confirmation-path.spec.ts:1333` (`has one reach of confirmFreeEnrollment: the free booking`): `booking/book-again.service.ts` now reaches `confirmFreeEnrollment` too (`createBookAgainServices`), so the list of reaches has two more entries; the spec or the reach is T028's call.
  > **2026-12-01, B-FA lane r2: the renewal switch per enrollment (the owner, typed in the implementing session:
  > «لا انا عايز زر التجديد يكون لكل اشتراك», «يبقى شغال ديفولت», «ايوة»; his «موافق» on the late outcome shown before
  > pressing; SRS DEC-116's note, FR-754's and FR-761's notes, ERD changelog row 92, §15 rule 93 as amended).** The
  > switch moves from the package to each enrollment's programme (`programmes.renewal_enabled`, NOT NULL DEFAULT true;
  > `packages.renewal_enabled` dropped, migration `20261201115318_programme_renewal_switch`): ON for every new
  > enrollment (a paid booking, `bookAgain`, a free booking), copied to a renewal's own programme. `programme.setRenewal`
  > (keyed, the teacher kind) replaces `teacher.packages.setRenewal` (never released): the teacher's own recitation
  > enrollment only (another's NOT_FOUND; ijazah `not_recitation_programme`); off refused `renewal_lock` while that
  > enrollment's renewal is open; on after its end opens that one renewal or is refused `late_open_passed` / `time_taken`
  > (nothing written). `programme.get` gives its teacher `renewalEnabled`, `renewalLockedUntil` and `renewalLateOpen`
  > (the same rule, `booking/renewal-late-open.rules.ts`). Removed: the package's switch, its lock and late lists, and
  > lane x's Q-p8 `studentName` with its adversarial case. `platform.publicConfig` gains `renewalPayDays`. T028 stays [x].
  > **Follow-up (B-FA lane k, 2026-12-01; a failing test that is not lane k's).** At the integration `2c84b381`, `apps/api/src/programme-cards-binds.spec.ts:77` (two cases, `main.ts` and `worker.ts`) expects the `programmes` binding of sessions' `EnrollmentSide` to be exactly `{ deleteProgrammeCard: payments.deleteProgrammeCard, log }`; lane r's `80402128` added `renewal: booking.createRenewals({ settings, log }).atEnd` to both. The spec's expected text gains the renewal, rule d; lane r's or the integration's (`track2/runs/b-fa/lane-k/run2-modules-1.log`).
  > **Answered (B-FA integration, 2026-12-01; `396676a1`).** The spec's expected text gains lane r's `renewal:`
  > binding in `main.ts` and `worker.ts`; 4 of 4 pass.
  > *(2026-12-02, T034's line and notes; lane r2's note above; T035.)* T034 removed the turn-on's retirement:
  > `recitation_programme_enabled` now means «creating new recitation packages», and turning it on deactivates nothing
  > (no `packages.retired_by_switch`). Each enrollment's `programme.setRenewal` (lane r2) replaced
  > `teacher.packages.setRenewal`, which was never released. The line's «48 h to pay with the time held» is the
  > renewal's pay window: it is now `renewal_pay_days` (setting 132, 5 days, 1 to 28), counted from the renewal's
  > opening with the weekly time held. It is not `programme_pay_rest_hours`, which is 72 h since T035.
  > **2026-12-02, PR #165 r1 (Saif's Major 1 and Minor 1, Follow-up 1; the owner's «موافق» on the one-minute gap,
  > typed in the implementing session, and his «س٢ أ» on Follow-up 1, typed in the review session, both
  > 2026-12-02).** The renewal at the package's end leaves the completion's transaction: the close hook opens
  > none (its `renewal` member, both bindings and `Renewals.atEnd` removed). The `advance-programmes` sweep opens it
  > instead: a second page, booking's `renewalsDue` (a recitation programme closed `completed` within
  > `renewal_late_open_days`, its switch on, not renewed since, no open suspension case), then per row
  > `renewals.openAtEnd` in a transaction of its own, under the switch's own locks, now one shared function
  > (`renewal-locks.ts`' `lockedRenewalSource`, used by `programme.setRenewal` too): `users` (teacher and student,
  > one call, id order) → `availability_slots` → `slot_holds` (the live holds on the slot) → `programmes` →
  > `enrollments`. Under them it reads again, at the database's clock: still `completed` (`not_completed`), the
  > switch on (`switch_off`), no renewal since (`already_renewed`); Follow-up 1, answered «أ» (yes): the package
  > active (`package_inactive`); the teacher's payout account verified (`payee_unverified`, read as
  > `programme.pay` reads it: payments' payee, «unverified in live mode»); both accounts `active` (`party_suspended`,
  > read as the reopen and the hold read a party's standing: identity's `readStanding`); the weekly time not taken by another enrollment (`time_taken`). A refusal writes nothing
  > and logs one info line of ids and the reason. ⚠️ The one behaviour change: up to a minute passes between the end
  > and the opening; another student who books that exact weekly time in that minute takes it, and the renewal is
  > refused `time_taken`, logged (the owner's «موافق», reading (a): no hold in the gap). Minor 1: the renewal's
  > quoted first session is the first weekly occurrence at least `first_session_lead_hours` after its opening, the
  > rule the confirm step applies at payment (T035), no longer after `pay_by_at`. *(Same day, the review
  > session's decision 3 (b): a refusal logged once, then retried silently.)* The step writes nothing for a
  > refusal and logs none; the sweep logs it. A due row refused `time_taken`, `package_inactive`,
  > `payee_unverified` or `party_suspended` comes back every minute within `renewal_late_open_days`. The sweep
  > logs its line once per row and reason; later refusals for the same reason write nothing. A new reason logs
  > once more. A cleared cause still opens the renewal on a retry, with its `renewal_opened` line. The record
  > is the worker process's own: in the job's closure, the (enrollment, reason) pairs already logged, pruned at
  > the end of each run to the ids still on the due page, so it never grows past the page. It survives a sweep
  > outage, since it is not a time window. A restart forgets it, and each still-refused row then logs once
  > again (accepted). No stateless rule covers an outage without a schema change. The other refusals
  > (`not_completed`, `switch_off`, `already_renewed`) do not come back on the page and are logged each time.
  > *(Same day, the owner's «موافق», typed in the review session: (a) on both.)* The teacher's line, accepted
  > as is: in the gap case (`time_taken`) and for Follow-up 1's refusals, the teacher's renewal switch shows on,
  > with no «الموعد محجوز» or other line. `programme.get`'s `renewalLateOpen` is read only for a switch that is
  > off. For `time_taken` the reason shows only after the teacher turns the switch off and on again (the late
  > turn-on's outcome). No code change. ⚠️ The late turn-on reads none of Follow-up 1's three causes, so an
  > off/on there shows no reason; within the days and with the time free, it opens the renewal. This is left to
  > the review session. Nit 1's scope note in `platform/db/row-lock.ts` (the `LockScope` doc), approved
  > as an outside file, now says what kernel.md :100 says.
  > *(Same day, the owner's «موافق ب», typed in the review session, with his standing rule «يبان مقفول من الأول، مش
  > يضغط ويترفض»; it answers the ⚠️ above.)* The late turn-on runs Follow-up 1's checks too, through one shared
  > function (`renewals.service.ts`' `partiesRefusal`) that both it and `openAtEnd` take, with the same
  > readings. The late open's one rule (`renewal-late-open.rules.ts`) answers three more states, read within the
  > days, before the weekly time: `package_inactive`, `payee_unverified`, `party_suspended`.
  > - `programme.get`'s `renewalLateOpen.state` carries them (additive).
  > - `programme.setRenewal` (on, late) refuses each with `CONFLICT` and that cause, nothing written, under its
  >   locks.
  > - The phone shows each before a press: the switch off, faded and disabled, with its line under it. A
  >   refused press in a race keeps it off with the same line.
  > - The lines, MSA, approved by the owner:
  >   - `package_inactive`: «لا يمكن تشغيل التجديد لأن هذه الباقة متوقفة.»
  >   - `payee_unverified`: «لا يمكن تشغيل التجديد قبل التحقق من حساب استلام الأرباح.»
  >   - `party_suspended`: «لا يمكن تجديد هذا الاشتراك حاليًا.» It is neutral on purpose: the teacher never
  >     learns which party.
  > *(Same day, the review session's decision on lane F1's question: the wire value renamed. It carries out the
  > owner's approved intent, that the teacher must never learn the student is suspended.)* `party_suspended` was
  > still on the wire: a teacher who reads it while using the app can infer that the student is the suspended
  > party. Everything the teacher reads now carries `renewal_unavailable`, which names no party:
  > - `programme.get`'s `renewalLateOpen.state`;
  > - `programme.setRenewal`'s `CONFLICT` cause;
  > - the contract's `programmeSetRenewalRefusal`;
  > - the phone's map.
  > `party_suspended` stays the internal cause: `partiesRefusal`'s answer, `openAtEnd`'s reason, the sweep's
  > log-once record and every log line. The late open's rule is the one place the internal cause becomes the
  > wire's; the internal one rides beside it for the log only. An adversarial spec checks that neither the
  > teacher's read nor the refusal body carries «suspend», in both gender directions.
  > **2026-12-14, the owner removed T028's turn (R3 lane A; `r3\owner-answers.md`, third round, 2 (a), and Q-A4 (a)), the phone editor included.** A recitation package is never edited onto the ijazah track, so the recitation → programme turn is gone: `teacher.packages.update` refuses `track` `ijazah_track` on a package naming no ijazah (`VALIDATION_FAILED` `track`, `003:` T135), and the phone's package editor shows an existing recitation package's track fixed, the programme on or off. A programme package is created as a new package.
- [x] T029 [US9] The assessment's postponement and «ماتمّتش» (FR-755 to FR-758; DEC-118). `sessions.postpone` on the assessment: once per party (`assessment_postponed_once`), 12 h, a reason, no 4-week interval, options within `assessment_reschedule_days` from the make-up times and the free weekly times; `programme.noSuitableTime`; `sessions.assessmentNotHeld.claim` / `.answer` (48 h / 48 h, once, not while a dispute is open; agreed → `cancelled_by_agreement`, a make-up offered, the session's DTO carrying `notHeldAgreed` for the label; while a claim waits the offer's 24 h and the release wait); `programme.requestRefund` after the second teacher absence (an `assessment_refund_request` case); free returns. kernel.md rows; race specs: a claim against a dispute, two postponements. Adversarial for each new procedure. B-FA
  > **The owner's answers on lane s's questions (2026-12-01, typed in B-FA's review session; `ejazah-tools\track2\b-fa\
  > owner-answers.md`, «Lane s questions»).** Q-s3 (b): the postponed assessment's new time from the teacher's make-up
  > times only, within the 7 days (SRS DEC-118's note, FR-755's). Q-s5.1 (a): no free return on a cancellation by
  > agreement. Q-s5.2 (a): the teacher absent twice closes `assessment_not_suitable` (paid: the refund case; free: returned,
  > «ارجعلي فرصتي المجانية»). Q-s8: `programme.noSuitableTime` is the student's cancel, admitted only
  > `assessment_no_time_cancel_days` (3, the 131st setting) Cairo days after the teacher's postponement with no new time
  > booked; refused `not_teacher_postponed`, `no_time_wait_not_passed`, `new_time_booked`; never automatic (FR-757's
  > note). Q-s1, Q-s2, Q-s4, Q-s6, Q-s7, Q-s9 (a): the outside files approved («موافق»). Strings in Modern Standard Arabic,
  > «لم تتم» for «ماتمّتش» (the owner, «تمام»). Settings 129 → 130 (`rate_limit_assessment_not_held`) → 131.
  > **Follow-up (B-FA lane s, 2026-12-01; not lane s's code).** `tests/pipeline/confirmation-path.spec.ts:1332` («has one
  > reach of confirmFreeEnrollment: the free booking») fails after merging the integration's `1a42d391`: lane r's
  > `booking/book-again.service.ts:194` is a second reach (`bookAgain` confirms with no order, FR-761), so the gate's named
  > reaches need `book-again.service.ts` added (the Q-f1 precedent: the gate gains its named reaches). Lane r's, or the
  > integration's; lane s does not touch it.
  > **Follow-up (B-FA lane s, 2026-12-01; not lane s's code).** `pnpm typecheck` after the same merge:
  > `tests/adversarial/book-again.attacks.ts:64` reads `booking.programme`, which the app router does not mount on
  > `1a42d391` (TS2339, and TS7006 at `:92`): `booking.programme.bookAgain`'s mount is the integration's `006:` block.
  > **Done (B-FA lane s, 2026-12-01).** `sessions.postpone` on a programme's assessment: once per party
  > (`assessment_postponed_once`, the party's instant on the programme), 12 h, a reason, no 4-week interval, its options
  > from the teacher's make-up times only within `assessment_reschedule_days` (7) (Q-s3 (b)); `sessions.get` carries
  > `assessmentPostponeOpen` and an agreed claim's `notHeldAgreed`. `sessions.assessmentNotHeld.claim` / `.answer`
  > (keyed, the participant kind, `rate_limit_assessment_not_held`): 48 h / 48 h, once, never while a dispute is open,
  > agreed → `cancelled_by_agreement` and the make-up offered (Q-10 (a)); while a claim waits, unanswered and for at most
  > `assessment_not_held_answer_hours` (48) from it, every reader of session 1's outcome reads `waiting` (the offer,
  > the cancellation, the windows' step, `programme.get`, the administrator's reads, the `no_offer` decision and its
  > make-up check; Q-s10 (a)), so the offer's 24 h and the release wait. Both absent a second time follows the
  > student-absent rule and owes no third make-up (Q-11 (a), Q-s7 (a)). `programme.noSuitableTime` (the student's
  > cancel `assessment_no_time_cancel_days` Cairo days after the teacher's postponement with no new time booked, never
  > automatic; Q-s8) and `programme.requestRefund` (the teacher absent twice; Q-s5.2 (a)) close the programme
  > `assessment_not_suitable`: paid opens an `assessment_refund_request` case (a code value, Q-d3 (a)), free returns the
  > count. Free returns (FR-744) through booking's one writer on an administrator's `sessions.cancel`
  > (`admin_cancelled`), the teacher absent twice and the postponement with no time; none on a cancellation by agreement
  > (Q-s5.1 (a)). The owner's answers Q-s1 to Q-s10 (a) as noted above (the outside files of Q-s1, Q-s2, Q-s4, Q-s6,
  > Q-s7, Q-s9 approved; Q-s3 (b); Q-s8 the 131st setting; Q-s10 (a) the coordinator's). Settings 129 → 130
  > (`rate_limit_assessment_not_held`, 5 per 3,600 s) → 131 (`assessment_no_time_cancel_days`, 3, 1 to 28), with their
  > §3.14 rows, seed, registry and both admin label catalogues. kernel.md rows: the postponement, «did not happen», the
  > free return and the refund close, the student's ends. Race specs (`tests/db-integrity/assessment-postponement.spec.ts`):
  > two postponements by one party, a claim against a dispute's raising. Adversarial, both gender directions:
  > `sessions-assessment-not-held.attacks.ts` and `programme.attacks.ts` (`noSuitableTime`, `requestRefund`). Each case
  > red first (stubs, old code, or mutants M-s1 to M-s3 and M-s5 to M-s15, each restored and `cmp`-checked).
  > Follow-ups: lane r's two above (`confirmation-path.spec.ts:1332`, `book-again.attacks.ts:64`); the phone's and the
  > panel's strings and screens are T030's and T031's.
  > **Follow-up (B-FA lane r, 2026-12-01; a failing test that is not lane r's).** On the integration `e833c153`,
  > `tests/db-integrity/programme-offer.spec.ts` (6 cases) and `programme-windows.spec.ts` (15 cases) fail with a
  > ZodError «expected number, received undefined»: their settings stand-ins (`programme-offer.spec.ts:44`, the
  > `HOURS` map) have no `assessment_not_held_answer_hours`, which T029's `answerHoursOf` now reads on the offer and the
  > windows (`booking/programmes.service.ts:675`, `:769`, `:955`, `:1090`). The fix is one key in each stand-in (48),
  > rule d; left to the integration (lane r's `track2\runs\b-fa\lane-r\db-2.log`).
  > **Answered (B-FA integration, 2026-12-01; `f66a3b8f`).** Both stand-ins carry `assessment_not_held_answer_hours`
  > (48).
  > **Follow-up (B-FA lane r2, 2026-12-01; a failing test that is not lane r2's).** On `_b` at `dd7346e3` + lane r2,
  > `tests/db-integrity/advance-programmes.spec.ts:312-336` (3 cases: `programme.cancel` refused `payment_processing`
  > while an order is payable / processing; still cancels with only an expired order) fail with a ZodError «expected
  > number, received undefined»: its settings stand-in has no `assessment_not_held_answer_hours`, which T029's
  > `answerHoursOf` now reads on the cancel (`booking/programmes.service.ts:2451`). One key (48) in the stand-in, rule d;
  > left to the integration (`track2\runs\b-fa\lane-r2\db-full-1.log`).
  > **Answered (B-FA integration, 2026-12-01; `db2e8ce5`).** The stand-in carries `assessment_not_held_answer_hours`
  > (48); with `ijazah-programme.spec.ts`'s fix (T032), 75 cases green on `_b`.
  > **Amended 2026-12-01 (the owner's «موافق على كله», typed in B-FA's implementing session, on the «لم تتم» change; the
  > review session's additions; SRS DEC-118's note, FR-756's note; B-FA lane k). T029 stays [x].** A claim on a `done`
  > session holds nothing (the outcome reads as if no claim waited, so the offer's 24 h and the release run; the claim
  > still reaches the other party, an agreement still makes `cancelled_by_agreement` and the make-up); on
  > `student_no_show` it holds as before. An «agreed» answer is refused `CONFLICT` `not_held_offer_sent`, nothing
  > written, once the programme no longer awaits its offer or its 24 h (or an extension's) have passed; «refused» stays
  > allowed. An agreement before the offer restarts the offer's 24 h from the make-up's outcome (claim Monday 20:00,
  > agreed Tuesday 18:00, make-up Thursday: nothing lapses from Tuesday 20:00). An agreement against the offer at once:
  > exactly one wins on the programme's row (a DB race spec; kernel.md's row). Specs red first; adversarial both
  > directions. The owner's Q-p9 (a) («موافق», lanes p and a): the lists' `listedSession.notHeldAgreed`, by
  > `notHeldAgreedOf`, one read for the list's enrollments (lane k; the phone's wiring is lane p's).
  > **2026-12-01, the owner's «أيوة الاتنين» on lane p's Q-p10 (a) (typed in the implementing session; the review session's specs; B-FA lane k, second run). T029 stays [x].** `sessions.get` gains `notHeldClaimOpen` (optional): true only when a claim by the caller would be admitted now, by the claim's own rule (`claimRefusalOf`, which the claim now decides by too) after its own checks (both accounts active, a programme, the session along the assessment's chain): a held session, before `assessment_not_held_claim_hours` from its scheduled end by the database's clock, the programme awaiting its offer, no claim yet on the assessment (waiting, refused or agreed), no open dispute. Present on a programme's session only. Specs red first: true at 47:59:59.999, false at 48:00; false while one waits, after a refused one and an agreed one; false once the offer is sent; the read and the claim agree at each boundary (unit and DB); adversarial both directions plus a stranger. The phone shows the link only while it is true (lane p).
  > **2026-12-02, PR #165 r1, Saif's Major 2 (the owner's Q-s3 (b): «مواعيد التعويض بس»; SRS DEC-118's note, FR-755's
  > note; B-FA lane F2). T029 stays [x].** A postponed assessment (`postponedAssessment`, `makeup-options.ts`: the
  > session moved by a postponement while its programme awaits its offer, decided there once and carried on the
  > make-up reading) never falls back to the enrollment's free weekly time. Three fallbacks are suppressed for it, two
  > Saif named and one the fix plan found: (1) the offer (`offerLocked`): with too few kept make-up times
  > (`too_few_times`) or none free in the window (`no_free_occurrence`), no proposal is written and nothing is logged;
  > the next run of `advance-remedies` offers once a make-up time inside `assessment_reschedule_days` (7) is free;
  > (2) the sweep's check (`recheck`): a `makeup_times` remedy with nothing free is kept, never switched to the
  > proposal; (3) the choice window's end (`bookMakeupTimesAtDeadline`): with none free it waits (`not_due`), nothing
  > written or logged, each later run booking the nearest free make-up time inside the window as soon as one appears.
  > With no time booked, the student's `programme.noSuitableTime` opens after 3 Cairo days and is never refused
  > `new_time_booked` for a weekly time. Every ordinary remedy keeps its three fallbacks. Saif's example: weekly time
  > Sunday 18:00 Cairo, session 1 Sun 6 Dec 2026, the teacher postpones Sat 5 Dec 10:00 keeping one make-up time;
  > before, the proposal was Sun 20 Dec 18:00, 15 days later while the window closed Sat 12 Dec 10:00; now no offer.
  > **Answered (Q2, 2026-12-02, the owner's «س١ أ», typed in B-FA's review session; his س١ is this question):**
  > `makeup_times_minimum` (2) does not apply to a postponed assessment. One kept make-up time, free inside the 7
  > days, is offered (`placementOf` skips the minimum when the reading's `postponedAssessment` is true; so
  > `too_few_times` never arises for it); with none free, nothing is offered, as above. Every ordinary remedy keeps
  > the minimum (one kept time → `too_few_times`). In Saif's example, one kept time Wed 9 Dec 20:00, free, is
  > offered. Specs red first; a mutant per suppression point and one for the minimum's condition.
- [x] T030 [US7] [US8] [US9] The phone (FR-745, US7 to US9). Student: the free choice and its lines on the booking sheet, the fee per track, recitation in full, a later package with the same teacher booked with no assessment, postpone / «الجلسة ماتمّتش» / «مفيش ميعاد مناسب» / «اطلب استرجاع فلوسي», an agreed claim shown «ماتمّتش (باتفاق الطرفين)» with the reason and the answer. Teacher: recitation prices, the renewal switch (a late turn-on lists the renewals opened and those not opened, with the cause), the months after the fee, postpone and the answer, the agreed label. Today's design system; ar + en to the owner first; jest per state and refusal. B-FA
  > **2026-12-01, B-FA lane x (the read fields; the owner's «موافق» on lane p's Q-p1 to Q-p6 and Q-p8, review session).** Added, each optional (R-API-9), each computed by the rule its procedure enforces: `sessions.get` `notHeldClaim` (the waiting claim: `by`, `reason`, `claimedAt`, `answerBy`, by the answer's own window `answerClosesAtOf`) and `noTimeCancelOpensAt` (the student's, `noTimeCancelOpensAtFor`, `programme.noSuitableTime`'s own rule); `programme.get` `assessmentKind` (both parties) and `refundRequestOpen` (the student's, `refundRequestOpenOf`, `programme.requestRefund`'s own); `offerTerms` `track` and `assessmentDeducted_piasters` (payments' fee rule; the brief's «fee» renamed: the money-vocabulary gate refuses `fee_piasters` outside payments, R-MONEY-6); the profile's programme package `bookAgainOpen` (`discovery.teacher`, `bookAgain`'s own `heldAnAssessment`); `platform.publicConfig` `recitationProgrammeEnabled` (catalog's `switchOnOf`); `setRenewal`'s late lists `studentName`. Specs: `packages/contracts/src/programme-read-fields.spec.ts`, the services' specs, `tests/db-integrity/recitation-renewal.spec.ts`, `tests/adversarial/read-fields.spec.ts` (both gender directions). Run records: `ejazah-tools/track2/runs/b-fa/lane-x/`.
  > **2026-12-01, Q-p5 removed (the review session's decision on the owner's «شيل الخمسة»: the teacher's offer form shows the package price only; the fee deduction is not the teacher's business; B-FA lane k, second run).** `offerTerms.track` and `offerTerms.assessmentDeducted_piasters` are removed, unreleased and read by no one: from the contract, `programme.get`'s read, `ProgrammeReadPayments.assessmentFeeOf` (no other caller) with `main.ts`'s binding, payments' `feeOf` export (back to the module's own), their specs, stand-ins and adversarial lines, and the snapshot. The programme view's `track` stays (the renewal fields read it). The follow-up merging the fee rule with `checkout.service.ts#feeOf` stays; its other side is now `automatic-charge.ts#feeOf`.
  > **Follow-up (B-FA lane x, 2026-12-01; a failing test that is not lane x's).** `tests/db-integrity/programme-reads.spec.ts` fails at f66a3b8f on its settings stand-in (`VALUES`, `:52-64`): no `assessment_not_held_answer_hours`, which T029's `answerHoursOf` (`programme-close.service.ts`) reads in `programme.get` (`programmes.service.ts:679`), as lane r's follow-up above found for `programme-offer.spec.ts` and `programme-windows.spec.ts`. One key (48), rule d; left to the integration. Lane x's own rule d hunks in that file (the deduction's binding, `offerTerms`' track) were checked green on a probe copy with the key, deleted after.
  > **Answered (B-FA integration, 2026-12-01; `85c641a3`).** The stand-in carries `assessment_not_held_answer_hours`
  > (48).
  > **2026-12-01, owner «ب» on DEC-119's excuse** (SRS DEC-120, FR-762): the teacher's dues label of the new `dropout_excused` release (and its cancelled rows left out) is T032's, lane p.
  > **Follow-up (B-FA lane p, 2026-12-01; a failing test that is not lane p's).** `apps/mobile/src/features/student/programme/panel.spec.tsx:202` («shows the offer: its texts, sessions, total, months and the deadline…», 006:T019) failed twice when run beside four other suites (`track2\runs\b-fa\lane-p\jest-3.log`, `jest-4.log`: the panel's title not found within the default 1 s of `findByText` at `:199`, the first case of the file) and passed alone (`jest-5-panel-alone.log`, 27 of 27) with no change to the code it reads: a timing flake under load, not a defect. Left as is; a longer `findByText` timeout for the file's first case is the fix if CI meets it.
  > **Follow-up (B-FA lane r2, 2026-12-01; a failing test that is not lane r2's).** `tsc --build apps/api` at `dd7346e3`
  > fails on `apps/api/src/modules/booking/programmes-get.service.spec.ts:55` (TS2741: `assessmentFeeOf` missing from its
  > `payments` stand-in): lane x's Q-p5 made `ProgrammeReadPayments.assessmentFeeOf` required
  > (`booking/programmes.service.ts:2038`) and this spec was not given it. The fix is one stand-in line, rule d: done by
  > lane r2 on the review session's word (`track2\runs\b-fa\lane-r2\tsc-api-2.log`).
  > **Done (B-FA lane p, 2026-12-01; commits `3fff24e0`, `4aae41d6`, `0b2f6844`).** Student: the free allowance's lines and «احجز مجانًا» on the booking sheet (keyed `bookFree`, no gateway), «مجاني» on the profile; the fee per track; a recitation offer paid in full only; with `bookAgainOpen`, «احجز مجددًا» alone (keyed `bookAgain`, no fee on the card); on the assessment's session screen its postponement while `assessmentPostponeOpen` (the once-per-party line), the small link «الجلسة لم تتم؟» while `notHeldClaimOpen` (Q-p10), the waiting request or the other party's with «أوافق» / «لا أوافق» (`not_held_offer_sent` worded), «لا يوجد موعد مناسب» with the chat and, from `noTimeCancelOpensAt`, the cancel; the refund request by kind while `refundRequestOpen`; «لم تتم (باتفاق الطرفين)» with its reason on the pre-session screen and the session lists (Q-p9). Teacher: recitation prices on the form and on a new package (Q-p6); each recitation enrollment's renewal switch (on, off, locked faded on, the late states before any press), none on the package form; a renewal-held weekly time disabled with its caption; the agreed label. No enrollment postponement while the programme awaits its offer (Q-p7). The offer form unchanged (Q-p5 removed). Strings: the owner's parts A–B and E (E17–E20a removed). Jest per state and refusal, ar + en, red first (stubs, old code, mutants M-p1 to M-p23, each `cmp`-checked; `ejazah-tools/track2/runs/b-fa/lane-p/red-table.md`, `red-table-2.md`). Phone checks: `b-fa/phones-day.md` items 19–38.
  > *(2026-12-02, the owner, typed in B-FA's implementing session 2026-12-01: «لا انا عايز زر التجديد يكون لكل اشتراك»,
  > «يبقى شغال ديفولت», «ايوة», and «موافق» on the late state shown before the press; T028's lane r2 note.)* The line's
  > «a late turn-on lists the renewals opened and those not opened, with the cause» is replaced: the switch is each
  > recitation enrollment's (`programmes.renewal_enabled`), on the teacher's screen of that student's enrollment, and
  > the teacher sees the late outcome before pressing (`renewalLateOpen`: it can open, the days passed, the time taken;
  > the switch disabled in the last two). There are no late lists.
  > *(2026-12-02, the owner's screen addition, B-FA's implementing session 2026-12-01: when a party postpones the
  > assessment, a confirmation shows with a small line that the postponement is allowed once per party.)* The
  > postponement's confirmation carries that line, «التأجيل مسموح مرة واحدة فقط لكل طرف.»
  > *(2026-12-02, the owner, typed in B-FA's implementing session 2026-12-01: «خلي كل النصوص عربي».)* The line's labels
  > read in Modern Standard Arabic: «الجلسة لم تتم» (the link «الجلسة لم تتم؟»), «لم تتم (باتفاق الطرفين)», «لا يوجد
  > موعد مناسب؟ تواصل مع المعلم ليضيف موعدًا», «اطلب استرداد المبلغ» (free: «أعد إليّ فرصتي المجانية»); was «الجلسة
  > ماتمّتش», «ماتمّتش (باتفاق الطرفين)», «مفيش ميعاد مناسب», «اطلب استرجاع فلوسي». Code names stay.
  > **2026-12-19, amended by `002:T247` (batch DC-A; SRS DEC-118 and FR-BOOK-15 as amended 2026-12-19).** The postponement on the phone is one step: both parties pick the new time inside the sheet, from the teacher's free make-up times inside the window (`sessions.assessmentPostponeOptions`), and `sessions.postpone` carries it; with none, the sheet says so and the button stays off. The redo request carries its new time (`002:T247`'s note). This line is not rewritten; the screens are T247's.
- [x] T031 [US7] [US8] [US9] The panel (FR-759; the admin final-control rule). The settings' labels, «i» texts and the «no limit» check of N days and the cap; «العروض المجانية» with both 3-step dialogs (the turn-on's period as three named radio buttons, each with a dated example line, and its days) and the offers list with each offer's period; the programme panel's assessment kind, allowance, returns, postponements, claim (an agreed one «ماتمّتش (باتفاق الطرفين)» with the reason and the answer, on the session monitor too), refund request and a late renewal's outcome, with the return and re-count actions. Admin vitest for each. B-FA
  > **2026-12-01, B-FA lane x (the read fields; the owner's «موافق» on lane a's Q-a1 to Q-a3, review session).** Added, each optional (R-API-9), on `adminProcedure` reads only: `programmes.get` `assessmentKind`, `freeReturn` (`returnedAt`, `reason`), `postponements` (both instants), `notHeld` (the claim, its session and its answer); `sessions.monitor.get`'s session `notHeldAgreed` (the phone's rule, `notHeldAgreedOf`); `freeOffers.list` `startedByName` / `endedByName` (the offer's own relations to `admin_users`); `payments.caseAmount`'s `excusableCap_piasters` on `recitation_dropout` and `direct_end`, `payouts.addExcused`'s own admission (`excusedAddOf`, factored from it), present only where an add of an amount above zero would be admitted. Specs: `packages/contracts/src/admin/programme-read-fields.spec.ts`, the services' specs, `tests/db-integrity/free-offers.spec.ts`.
  > **2026-12-01, owner «ب» on DEC-119's excuse** (SRS DEC-120, FR-762): the panel's part of T032 (the excused release's dialog, its cancel and its rows) is T032's, lane a.
  > **2026-12-01, the owner's choice on Q-r1 (a)** (`ejazah-tools\track2\b-fa\owner-answers.md`, «Lane r questions»): a late renewal's outcomes (`opened`, `late_open_passed`, `time_taken`) live only in `teacher.packages.setRenewal`'s answer to the teacher; nothing is stored and there is no admin list. «A late renewal's outcome» on the panel is therefore the renewal programme it opened, shown `offered` on the programme panel like any other; a renewal not opened leaves nothing for the panel to show (one info line in the log, FR-760).
  > **Done (B-FA lane a, 2026-12-01).** `/settings`: the «بلا حد» check (sends 0) on the four `free_assessment_every_days_*` / `_daily_cap_*` settings. `/programmes`: «العروض المجانية», each track on/off with its one act, the 3-step turn-on (three named periods, each with a dated example; N 1–365; the optional end date, today or later; the typed word in the panel's language; the numbers in force, a fee of 0 warned) and turn-off; the offers list newest first, an offer ended on its end date «انتهى في تاريخ النهاية الذي حدده <اسم المشرف>» (`startedByName`, Q-a2). The programme panel's «جلسة التقييم» (lane x's Q-a1 fields): the kind, a free one's allowance counted or returned (when, why), each party's postponement, the «did not happen» request (who, when, the reason) and its answer, an agreed one «لم تتم (باتفاق الطرفين)»; «إعادة الفرصة المجانية» while counted, «احتسابها مجددًا» while returned, only on a free one, each with a reason and a key, each refusal in words. The session monitor: the agreed label with who asked, the reason and the agreement's instant (`notHeldAgreed`). The refund request is its own case («طلب استرجاع رسوم التقييم») on `/cases` and the monitor, as before (no `programmes.get` field in Q-a1 (a)). `/audit`: the eight actions by name, and their `after` fields in words (Q-a4). Admin vitest per state and refusal, ar + en, red first (`ejazah-tools/track2/runs/b-fa/lane-a/red-table.md`); strings parts A–D approved, part E to the owner.
  > **Follow-up (B-FA lane r2, 2026-12-01; a failing typecheck that is not lane r2's).** After merging the integration
  > `db2e8ce5`, the full `pnpm typecheck` fails in `apps/admin/src/pages/programmes/free-offers.spec.tsx:196`, `:237`
  > (TS2352, `null` as `string`) and `:229` (TS2339, `startedByName` not on the spec's offer literal type). Lane a's
  > spec, T031's; left to lane a or the integration (`track2\runs\b-fa\lane-r2\typecheck-full-6.log`).
  > **Follow-up (B-FA lane k, 2026-12-01; a failing check that is not lane k's).** The full `pnpm typecheck` at the integration `db2e8ce5` + lane k fails in `apps/admin/src/pages/programmes/free-offers.spec.tsx` only: `:196` and `:237` (TS2352, `HAND.endedAt as string` / `BY_DATE.endedAt as string` on a fixture typed `null`) and `:229` (TS2339, `startedByName` absent from the `BY_DATE` fixture's inferred type). Lane k touches neither the file nor `free-offers.ts`; lane a's (T031), or the integration (`track2/runs/b-fa/lane-k/typecheck-2.log`).
  > **Answered (B-FA integration, 2026-12-01).** Both follow-ups above are fixed by `ec130679`: the spec's offer fixture is typed as the server's loose answer (`OfferFixture`), and its 20 cases pass.
  > *(2026-12-02, the owner, typed in B-FA's implementing session 2026-12-01: «خلي كل النصوص عربي».)* The line's
  > «ماتمّتش (باتفاق الطرفين)» reads «لم تتم (باتفاق الطرفين)» on the panel. Code names stay.
  > **Follow-up under T031 (R0's gates, 2026-12-13): two cases of `apps/admin/src/pages/programmes/free-offers.spec.tsx` fail on certain dates.** «lists each offer with its track, period, end date, state and the numbers it started with, in both languages» (line 223, «بلا مدة» not found) and «keeps the date’s words on an offer ended on its end date when the server answers no name» («انتهى في تاريخ النهاية، 7 ديسمبر 2026» not found). Cause: `offerRow` finds a row by its start date with `findAllByText(start, { exact: false })`, a substring match; on 2026-12-13 (Cairo) `BY_DATE`'s start, `daysAgo(40)`, reads «2 نوفمبر 2026», which is inside «22 نوفمبر 2026», the start of the offer of `daysAgo(20)`, so the first match is the wrong row. Same result with `TZ=UTC`; the branch changes no code under `apps/admin`. The fix is in the spec only (match the whole date). **Done in R0 (the owner's approval of 2026-12-13, review session):** `offerRow` matches the start cell's whole date; the spec's 20 cases pass; the commit is the one that adds this line's close («T031 follow-up: the free offers spec matches a row's whole start date»). Output: `ejazah-tools\redesign-build\r0-record\gates-1\vitest-1-of-4.txt`, `run-fo-utc.txt`.
- [x] T032 [US8] The excused release on a recitation teacher's dropout («صرف بعذر»; FR-762; SRS DEC-120, the owner's «ب» and his (b) of 2026-12-01). `payouts.addExcused` (keyed, a reason, `rate_limit_payout_mark`, any administrator as `payouts.mark`): only on a recitation enrollment closed as a teacher's dropout (`teacher_ended`, `absence_termination`, a covered suspension); whole piasters above zero, at most the cap, the teacher's share of the sessions taken by their own orders (`programmePlaces`; 12 × 200, fee 300, 5 taken: 822.50), computed under the enrollment's lock in the add's transaction and written in the audit row as the cap then, never planned as a release; a `teacher_share_releases` row of the new milestone `dropout_excused`, due at once (`due_at` the add's instant), marked by hand as every release; one `audit_logs` row (the administrator, the enrollment, the amount, the cap, the reason); no gateway call, no new setting. Refusals `CONFLICT`: `not_recitation`, `not_teacher_dropout`, `above_cap`, `excused_live`, `amount_invalid`. `payouts.cancelExcused` (keyed, a reason): an unmarked one only, `cancelled_at` / `cancelled_by_admin_id` / `cancel_reason` set together, one audit row, the row kept, the correct amount added again after it; a marked one refused, a cancelled one never marked (check and service); cancelled rows out of the due lists and the teacher's dues. Migration: the enum value committed before use, the three cancel columns and their check, rule 62's unique reshaped to every milestone but `dropout_excused`, the live row's partial unique (ERD changelog row 91, §15 rule 94). Locks: `payouts.mark`'s row in kernel.md extended (the enrollment, then the release). Specs: each refusal red first; at the cap and one piaster above; cancel then re-add; two live rows refused (the partial unique, a DB race spec); marked → no cancel, cancelled → no mark; the race «cancel against mark», exactly one wins; adversarial for both procedures. Lanes: m (API, migration), a (the panel: the cap, the worked example and «nothing is paid until it is executed in Paymob»), p (the teacher's dues label of the new milestone). B-FA
  > **Lane m's part done (B-FA, 2026-12-01; T032 stays open for lanes a and p).** Migrations `20261201061635_share_release_dropout_excused` (the enum value alone) and `20261201061636_share_release_cancel` (the cancel's three columns, their check, rule 62's unique reshaped to a partial index, rule 94's partial unique), deployed on `ijazah_integrity_b` on the owner's word, `prisma migrate diff` empty. `payouts.addExcused` and `.cancelExcused` (keyed, a reason, `rate_limit_payout_mark`, audited `payout_release.excused_added` with the cap then and `.excused_cancelled`); the cap `excusedCapOf` (822.50 on 12 × 200, fee 300, 5 taken); `payouts.mark` refuses a cancelled one `cancelled`; every read of the releases leaves a cancelled one out; kernel.md's two rows; ERD §7 columns and §14 indexes; the milestone's labels in both catalogues (the owner's «موافق الباقي»). Specs red first: the schema's, the cap's, the service's, the router's, the contract's, and the DB races «two adds at once» and «cancel against mark» under named mutants. Lane a owes the panel's dialogs, refusals and audit labels (strings to the owner); lane p the dues screen's spec of the new label.
  > **Lane p's part done (B-FA, 2026-12-01; T032 stays open for lane a).** The dues screen's render spec of `dropout_excused` («باقة أُنهيت بانسحابك: صرف بعذر», 822.50 due, both directions; `teacher/dues/dues.spec.tsx`), red under the mutant M-p1 (the label mapped to `directEnd`; restored and `cmp`-checked, `track2\runs\b-fa\lane-p\cmp-1-M-p1.txt`). Cancelled rows never reach the phone (the server leaves them out).
  > **Follow-up (B-FA lane r2, 2026-12-01; a failing test that is not lane r2's).** On `_b`,
  > `tests/db-integrity/ijazah-programme.spec.ts:237` («adds the members of share_release_milestone at its end») expects
  > `assessment, programme_stopped, direct_end` as the enum's tail; T032's `dropout_excused` (migration
  > `20261201061635_share_release_dropout_excused`) now ends it. The spec's `later` list for the enum gains
  > `dropout_excused`, rule d; left to lane m or the integration (`track2\runs\b-fa\lane-r2\db-full-1.log`).
  > **Answered (B-FA integration, 2026-12-01; `db2e8ce5`).** The enum's tail ends with `dropout_excused`.
  > **Lane a's part done (B-FA, 2026-12-01; the panel).** On a case whose `payments.caseAmount` answers `excusableCap_piasters` (lane x's Q-a3: a recitation dropout or an end that covered one, where the add would be admitted now), «صرف بعذر»: the rule, the worked example (822.50), this package's cap now, «nothing is paid until it is executed in Paymob», the amount in pounds sent in whole piasters, a reason, a key; each add refusal in words (`not_recitation`, `not_teacher_dropout`, `above_cap`, `excused_live`, `amount_invalid`, NOT_FOUND). `/payouts`: the cancel beside «تم الصرف» on an unmarked excused release only, its refusals (`not_excused`, `already_marked`, `cancelled`, NOT_FOUND); «تم الصرف» refused `cancelled` in words. `/audit`: `payout_release.excused_added` / `.excused_cancelled` by name, the cap then in pounds. Admin vitest red first.
  > **2026-12-01, T035 (recitation one month, FR-765).** The worked example becomes 4 × 200 EGP, the fee 300, 2 taken: the cap 210 + 2 × 87.50 = 385.00 (was 822.50 on 12 × 200, 5 taken); the panel's example text takes these numbers (lane a).
  > *(2026-12-02, T035, FR-765; SRS DEC-119's and DEC-120's notes, lane k's.)* The worked example above (12 × 200, fee
  > 300, 5 taken: the cap 822.50; the student 1,225, the teacher 0, the platform 1,175) is no longer an allowed
  > recitation offer (at most 4 sessions a month). By the code's rules: 4 × 200 = 800, the fee 300 (the rest in full
  > 500, 125 a session), 2 taken: the student 250, the teacher 0, the platform 550; the «صرف بعذر» cap
  > 210 + 2 × 87.50 = 385.00; at the package's end the teacher's release 560.
  > **Done (B-FA, 2026-12-02).** All three parts merged: lane m's API and migrations (`d26a2c57`), lane a's panel
  > (`d8b209f9`, its live-release line `cb4c7455`, the T035 example `9a5a637a`), lane p's dues label (`3fff24e0`, merged
  > in `5aae5f92`).
  > **Follow-up (not built; seen at pre-launch batch 2's pre-push run, 2026-12-08).** `tests/db-integrity/excused-release.spec.ts`, «adds 385.00 at the cap», failed once at line 210: the row's `dueAt` was 1 ms after its `createdAt`, where the case asks it no later. The batch changes no file of the release. Not scheduled
- [x] T033 [US8] The top switches' server side (FR-763; SRS DEC-94's, DEC-110's and DEC-116's notes of 2026-12-01; the owner, typed in B-FA's implementing session, 2026-12-01: «عايز زرار دايما يفتح الحاجة ويقفلها عشان لو لقينا ثغره فحاجة نقفلها», narrowed to one new switch; «الزراير اللي هي محطوطة فوق لوحدها دي يبقى التوضيح بتاعها في نافذة وقفلها وفتحها يبقا على ٣ خطوات زي ما عملنا قبل كده / وأي زرار يتحط معاهم يبقى نفس النظام»; «موافق على كله»). `book_again_enabled` (the 133rd setting; 0 or 1, default 1; registry, seed, §3.14 row, the admin label and window text approved): off, the profile's `bookAgainOpen` false and `booking.programme.bookAgain` refused `CONFLICT` `feature_off`, the switch read under the booking's locks with its other settings, a programme booked before going on (its offer sent and paid). The top group (`programme_enabled`, `recitation_programme_enabled`, `book_again_enabled`), named by `settings.list`'s `topSwitches`: `settings.update` of one of them carries the typed word of its action (`confirmation`: «تشغيل» / `turn on` to set 1, «إيقاف» / `turn off` to set 0, FR-736's words, Q-f6), checked on the server; no word or the other action's refused `VALIDATION_FAILED` `confirmation_word`, nothing written, no audit entry; any other key unchanged. ⚠️ An administrator's one-step change of the two programme switches now needs the word. The free offer's `freeOffers.start` / `.end` unchanged. kernel.md rows (`bookAgain`'s switch read, `settings.update`'s word). Specs red first: off → `feature_off` and `bookAgainOpen` false; on → books; booked before off → its offer paid after; the race «a switch-off against a bookAgain» (DB, one order, never half); each top key with the right word saved, with none or the other refused, in English saved; another key with no word. Adversarial: `feature_off` in both gender directions. Lane k; the panel's dialogs are lane a's, the phone's hiding lane p's. B-FA
  > **Done (B-FA lane k, 2026-12-01; `ce579fa9`).** `book_again_enabled` (133rd setting, registry, seed, §3.14 row, the approved label and window in both catalogues); `bookAgain` reads it under `users` at the decision (`bookAgainSwitchOn`, refused `feature_off`), the profile's `bookAgainOpen` by the same rule; `settings.update` of the three top switches checks `confirmation` (FR-736's words, reused from `freeOfferStartWord` / `freeOfferEndWord` as `settingSwitchWord`), refused `VALIDATION_FAILED` `confirmation_word` before anything is keyed or written; `settings.list` answers `topSwitches`. Specs red first (`track2/runs/b-fa/lane-k/`): the contract, the service and router, the registry, the discovery read, `tests/db-integrity/book-again.spec.ts` (off, on, booked before then paid, the race under M-k2), `tests/adversarial/top-switches-and-claim.spec.ts` (both directions and a stranger). Rule d: the programme switches' existing specs now send their word (`settings.service.spec.ts`, `settings-recitation-switch.service.spec.ts`, `settings.repository.spec.ts`), the contract snapshot regenerated. `tests/seed/seed.spec.ts` (133) not run: its temporary databases need the owner's word.
  > **Answered (B-FA integration, 2026-12-01; `4b873fd2`).** seed.spec ran on the owner's word on its temporary
  > databases (setting 133); its planted map gains `book_again_enabled: 1`; seed.spec and settings-registry.spec pass
  > 82 of 82.
  > **Panel part done (B-FA lane a, 2026-12-01; T033 stays [x] from lane k; the owner's «موافق عالكل» on part F).** `/settings` draws `settings.list`'s `topSwitches` first, in its order, above a divider, with each track's free offer (on or off, linked to «العروض المجانية» on `/programmes`, its own dialogs not duplicated); every other setting follows under its group, never a top key, so the plain change dialog never opens for one. Each switch's explanation opens in a window; its turn-on and turn-off take the free offer's 3 steps (a confirm, the typed word in the panel's language, what happens and the reason) and send `settings.update` with `confirmation` and a key; `confirmation_word` is said in words. Admin vitest red first (old code; mutants M-a17 to M-a20).
- [x] T034 [US1] [US8] The per-track «create new packages» switches (FR-764; SRS DEC-94's, DEC-110's and DEC-116's notes of 2026-12-01; the owner, typed in B-FA's implementing session 2026-12-01: «يعم الباقة الجديدة هي المعتمدة في المسار مفيش حاجة اسمها مسار قديم بدون برنامج خلاص انساه / ومفيش حاجة اسمها يقدروا يعملوا البرنامج القديم بعد الوقف / انا عايز زرارين زر بيوقف انشاء باقات مسار تسميع جديدة عند فتحه وزر بيوقف انشاء باقات اجازة جديدة عند فتحه / بنفس مواصفات الازرار لكن زر البرنامج ده مينفعش»; his «ايوة صح» on the three points (on = new packages may be created, off = refused; off, existing packages stay shown and bookable and running enrollments go on; both on by default); on a teacher's own inactive package reactivated while off, his «لا مينفعش يفتحها», typed in B-FA's review session 2026-12-01 (it replaced his «موافق عالاتنين», «allowed»)). `programme_enabled` and `recitation_programme_enabled` mean «creating new packages in the track», 1 by default (registry, seed, §3.14 rows; their labels lane a's); off: `teacher.packages.create` in the track refused `CONFLICT` `package_creation_off`, the switch read under the create's advisory key before the account, nothing written; on: a programme package; the old-style create refused in either state. Off stops creation only: `programmeAvailabilityOf` no longer closes a track, and booking, `bookAgain` (its `programme_disabled` removed), the renewal, the free offer and discovery read nothing from the switch; `platform.publicConfig` answers `packageCreation` (`ijazah`, `recitation`) in place of `recitationProgrammeEnabled` (removed, unreleased) and `programmeEnabled` always true. A teacher's own inactive package is not reactivated while off either (the owner's «لا مينفعش يفتحها», 2026-12-01, review session, replacing his «موافق عالاتنين»): refused `package_creation_off` on `isActive`, read under the keys the edit takes before the account. The turn-on retires nothing: `retirePreProgrammeIjazahPackages` and the recitation one, their audit entry `packages.retired_by_switch` and `retiredPackages` removed. The typed word (T033) unchanged. kernel.md rows. Specs red first: off → `package_creation_off`, nothing written, the other track unaffected; on → a programme package; no old-style create; off → an active package listed and bookable, a running enrollment, `bookAgain` and the renewal go on; off → a reactivation refused, nothing written; on → it succeeds; the turn-on writes no retirement; the races «a switch-off against a create» and «a reactivation against a switch-off» (mutants reading the switch before the keys red); the defaults 1 (seed.spec on the owner's word). Adversarial: the teacher's own create. Follow-up: a cleanup batch removes the old-style read and booking paths for existing rows. Lane k; the panel's labels lane a's, the phone's «create package» lane p's. B-FA
  > **Follow-up (B-FA lane k, 2026-12-01; the brief's cleanup batch, not B-FA).** The old-style (non-programme) package's read and booking paths for rows that already exist stay (seeds and test data only; nothing launched): `catalog/packages.service.ts`'s edit rules that still read the switch with its old meaning (`reactivatedPreProgrammeTrack`, `#refuseChangeByProgramme`'s `programme_switch_on` / `programme_disabled` on a track turn), `answerOf`'s and `sessionPriceOf`'s fixed branch, the fixed booking terms in `booking/programmes.service.ts` and the discovery cards' per-session price of a fixed package. A cleanup batch removes them, with the contract's old create shape after its deprecation (R-API-9).
  > **Phone part done (B-FA lane p, 2026-12-01; the review session's brief, the owner's «يبان مقفول من الأول» and his «موافق» on the lines).** From `platform.publicConfig.packageCreation`, shown before any press: a paused package of a track whose creation is off has «تفعيل» disabled with the owner's line («إنشاء باقات جديدة أو تفعيل باقة متوقفة في مسار التسميع/الإجازة متوقف مؤقتًا.»); in the editor, a new package on an off track shows the line under the track and its save stays disabled; with both tracks off, «باقة جديدة» is disabled with both lines; a create or a reactivation refused `package_creation_off` in a race says the track's line; absent `packageCreation`, today's behaviour. A new recitation package is a programme package once `packageCreation` is answered (Q-p6 now reads it; `recitationProgrammeEnabled` and `bookAgain`'s `programme_disabled` dropped). Jest red first (old code; mutants M-p24 to M-p27, `cmp`-checked), ar + en (`teacher/packages/package-creation.spec.tsx`, `programme-package.spec.tsx`; `ejazah-tools/track2/runs/b-fa/lane-p/red-table-2.md`). Rule d: `packages.spec.tsx`'s empty and locked states render in a query client.
  > **Panel part done (B-FA lane a, 2026-12-01; the owner's «موافق عالكل» on part F).** The settings page's top group draws both creation switches with their new labels («مسار الإجازة: إنشاء باقات جديدة», «مسار التسميع: إنشاء باقات جديدة») and windows (what each allows, what off refuses, that active packages stay shown and bookable and running enrollments go on, what on brings back); their 3 steps say the same, with no number in force; nothing of an old style, a retirement or `programme_disabled` remains. The audit label of `packages.retired_by_switch` removed. The panel shows no package refusal, so `package_creation_off` needs no words there. Admin vitest red first under mutants M-a21 and M-a22 (`ejazah-tools/track2/runs/b-fa/lane-a/red-table.md`).
  > **Done (B-FA, 2026-12-02).** All three parts merged: lane k's API (`fd09a619`), lane p's phone (`c21ce0f1`), lane
  > a's panel (`58153c95`). The cleanup follow-up above stays open (not B-FA).
- [x] T035 [US1] [US8] The pay window, the first session after payment, recitation as one month (FR-765; SRS FR-BOOK-15's, DEC-94's, DEC-114's, DEC-116's, DEC-119's and DEC-120's notes of 2026-12-01; the owner, typed in B-FA's review session 2026-12-01: «لو ما دفعش في الـ 48 ساعة خليهم 72 ساعة», «تبدأ من أول حد … مش المفروض لو دفع علطول لو اكتر من 24 ساعة على الحلقة الاوى يبقى هي دي انما لو اقل يبقى اللي البداية من اللي بعدها», «التسميع بيبقى بالشهر … فالحصص المختارة تبقى جوه نطاق الشهر», then «24 ساعة خليها 12 ساعة / موافق على الباقي»; and «موافق أ» on the shared lead). `programme_pay_rest_hours` 72 (was 48), `programme_pay_reminder_hours` bounded 1–71 (its 12 kept), `first_session_lead_hours` 12 (was 24; the assessment's booking lead, a make-up's placement and a counter-proposal's bounds with it): registry, seed, §3.14. The confirm step starts the first payment's sessions at the first weekly occurrence at least the lead after the confirmation by the database's clock, no longer after `pay_by_at`; the months' dates follow. A recitation offer at most 4 sessions per weekly time (1 today), refused `CONFLICT` `recitation_sessions_above_month`; `offerTerms.maxSessionCount` for the form. Every 12-session recitation example changes; the dropout and «صرف بعذر» example becomes 4 × 200 = 800 EGP, the fee 300 (the rest in full 500, 125 a session), 2 sessions taken: the Student 250, the Teacher 0, the platform 550; the excused release's cap 210 + 2 × 87.50 = 385.00. kernel.md rows. Specs red first: the defaults and bounds; the start at lead − 1 ms (next week) and at the lead (this week), paid well before, an early payment no longer waiting, the months' dates, both tracks; a DB «pay then confirm» at each side of the lead; the cap (4 accepted, 5 refused, nothing written) and the read equal to it; the new figures by the code's rules. Adversarial: the cap's refusal and the read in both directions plus a stranger. Lane k; the offer form's max lane p's, the settings' bound texts and the panel's example lane a's. B-FA
  > **Panel part done (B-FA lane a, 2026-12-02; the owner's «موافق» on the new example, implementing session 2026-12-02).** «صرف بعذر»'s worked example now reads 4 × 200, fee 300 (share 210), 2 taken: the cap 210 + 2 × 87.50 = 385.00 (`admin.money.payouts.excuse.example`, both catalogues; the cases and audit specs' figures with it, red first). The settings page draws every bound from the registry (72, 12, 1–71 with no change); one «i» text held a number, `programme_pay_reminder_hours`'s «من 1 إلى 47» / "1 to 47", now 71, its words unchanged.
  > **Phone part done (B-FA lane p, 2026-12-02; the owner's «موافق» on the two lines, implementing session).** The offer form's count is at most `offerTerms.maxSessionCount`: below the ijazah track's 200 the field says «الحد الأقصى {max} حصص، أي شهر واحد.» before any press (4 today), a count above it is the field's error and nothing is sent; `recitation_sessions_above_month` in a race is said «عدد الحصص أكثر من حصص شهر واحد. لم يُرسَل العرض.»; absent, today's 1 to 200. Red first (old code; mutant M-p28, `cmp`-checked; `teacher/programme/panel.spec.tsx`). The phone's strings carry no 48-hour, 24-hour or 12-session number (each is read); fixtures updated: the student panel spec's `payBy` is the offer + 72 h, the renewal spec's recitation enrollment has 4 sessions.
  > **Follow-up (B-FA lane p, 2026-12-02; a failing gate that is not lane p's).** `pnpm check:magic-numbers` fails at `089f8c2d` (the integration `d922db8c`): «R-MONEY-12: apps/api/src/modules/booking/programmes.rules.ts:421:52 the numeric literal 4» (`RECITATION_SESSIONS_PER_WEEKLY_TIME = 4`, T035, lane k). A literal other than 0 and 1 must be a setting or carry the gate's accepted form; left to lane k or the integration (`track2/runs/b-fa/lane-p/check-magic-6.log`).
  > **Answered (B-FA integration, 2026-12-02; `28f83558`).** `RECITATION_SESSIONS_PER_WEEKLY_TIME` moved to `packages/contracts/src/programme.ts` beside `MAX_PROGRAMME_SESSION_COUNT`; `pnpm check:magic-numbers` passes on lane p's branch after the merge (`track2/runs/b-fa/lane-p/check-magic-7.log`).
  > **Follow-up (B-FA lane p, 2026-12-02; a failing test that is not lane p's).** `apps/mobile/src/features/student/programme/panel.spec.tsx:202` («shows the offer: its texts, sessions, total, months and the deadline…») now fails alone 3 times of 3 at `089f8c2d`, the committed spec included (`jest-34`, `jest-35`, `jest-36`): the panel's title «برنامج الإجازة» is not found within `findByText`'s default 1 s, though the tree dumped after shows it. It passed alone at `4aae41d6` (`jest-24`), so it began with the T034/T035 merges or the machine's load; the other 26 cases pass. A longer `findByText` timeout on the file's first case is the fix if it is timing; left to the integration with T030's earlier follow-up.
  > **Answered (B-FA lane p, 2026-12-02).** The cause was in the spec, not the merges. `student/programme/panel.spec.tsx` drew `EnrollmentDetail` with the real push binding. The screen asks for pushes once the enrollment is read (`student/enrollments/screens/EnrollmentDetail.tsx:97`, `useAskForPush`), and the binding's first `require('expo-notifications')` (`shared/push/binding.ts:46`) held the file's first render about 1.2 s. That is past `findByText`'s 1 s; the same render took 53 ms on the case's second pass and about 55 ms in every later case. It had sat near the edge since R3's binding (716a3034), so it failed or passed with the load. Proof with the same code (`track2/runs/b-fa/lane-p/jest-38-panel-probe.log`, `jest-39-panel-probe-push.log`): the first render took 1182 ms with the real binding and 122 ms with the stand-in. The fix: the spec takes the stand-in binding, as `push-ask.spec.tsx` does. No timeout was raised. Red: `jest-34` to `jest-36` (3 of 3 alone). Green: `jest-40` alone (27 of 27) and `jest-41` (185 of 185).
  > **Done (B-FA, 2026-12-02).** All three parts merged: lane k's API (`bfe836a1`; the integration's `d922db8c` removed
  > the unused `programmePayByAt`, `28f83558` the magic-number literal), lane a's panel (`9a5a637a`), lane p's phone
  > (`0f686a32`, its panel spec fix `4057d665`).

**Owed follow-ups (carried 2026-12-02 from PRs #165 and #166; not B-FA's tasks, written here as B-MW's tasks commit
records them).**

- > **Follow-up (PR #165 r2, 2026-12-02, Minor).** No spec covers the prune that keeps the sweep's log-once map bounded
  > (`apps/api/src/jobs/advance-programmes.ts:225-228`); mutant MR12 stays green.
- > **Follow-up (PR #165 r2, 2026-12-02, Follow-up).** The renewals-due page scans every closed programme each minute,
  > only the `state` prefix being indexed; a partial index later needs an ADR, and R-DB-9 waits for a measured slow
  > query.
- > **Follow-up (PR #165 r2, 2026-12-02, Nit 1).** Minor 1's case checks the confirm rule, not the enrollment-status
  > read (`firstSessionMoved`).
- > **Follow-up (PR #165 r2, 2026-12-02, Nit 2).** kernel.md's «red on 581dc974» describes the lane's earlier draft.
- > **Recorded (PR #165, 2026-12-02, outside file).** `specs/006-programme/contracts/jobs.md`, one line (the sweep's
  > renewals-due page), approved after the fact by the owner («موافق», B-FA's review session).
- > **Follow-up (PR #166 r1, 2026-12-02, FU1).** `scripts/dependency-alerts.ts:2-14` fails on any open critical
  > Dependabot alert, and GitHub raises them against `main`; the GHSA-ghv9-86vm-4v8m alert stays open until `main`
  > carries cross-spawn 7.1.x or the owner dismisses it with a reason. The owner's call.
- > **Done (PR #166 r1, 2026-12-02, Nit 2; the owner's «موافق» of 2026-12-02 on the outside file).**
  > `specs/001-foundations/tasks.md:624`, T179's bracket reworded in B-MW's tasks commit.

---

## Phase 6: Multiple weekly times, their swap and the next month (B-MW; added 2026-12-02)

The owner's words of 2026-12-01 («من ميعاد ل 7 مواعيد / مينفعش ميعادين في نفس اليوم / في دفعة لوحدها») and his answers
of 2026-12-02 on B-MW's conflict check and its open items (`ejazah-tools\track2\b-mw\owner-decisions.md` §A–§G); SRS
DEC-121 to DEC-126; ADR 0028; ADR 0010 D1 and D6 and ADR 0024 D2 noted. Cut from `develop` `7d5ed590`. The ERD
changelog rows 93–96 and §15 rules 95–100 (57 tables), `data-model.md`, the contracts' docs and the kernel.md rows go
in their lanes' commits. Settings 133 → 148. A taken time is `SLOT_TAKEN` with the slot's id; the new `CONFLICT`
causes: `weekly_times_same_day`, `weekly_times_above_cap`, `weekly_times_disabled`, `weekly_times_mixed_zones`,
`next_month_cutoff_outside_window`, and the request causes T041 names.

> *(Added 2026-12-03, T046: the owner's decisions of 2026-12-03, typed in B-MW's review session and relayed by the
> reviewer, `owner-decisions.md` §I 46–48; SRS DEC-127, DEC-128; spec FR-791 to FR-798, User Story 12.)* ERD changelog
> row 97 and §15 rule 101 (57 tables, 60 enums unchanged); settings 148 → 149 (`ijazah_book_again_enabled`). No new
> `CONFLICT` cause: an ijazah booking again reuses `assessment_needed` and `feature_off`.

- [x] T036 [US10] The data (ADR 0028 D1–D3, D5; ERD rows 93–96, rules 95–100): one migration with
  `enrollment_slots`, `enrollment_time_requests`, `slot_holds.group_id` and the moved per-student unique, the
  preferences on `programmes` (`preferred_duration_minutes`, `preferred_session_count`), the enums
  (`time_request_kind`, `time_request_state`), the backfill (`enrollment_slots` from `enrollments.slot_id` at position
  1, `group_id = id`); the schema files, ERD, data-model.md; the migration spec (backfill of every enrollment at
  position 1, the same-day unique, one open request, one group per student) red first.
  > **Done (B-MW lane a, 2026-12-02; `5dfced6d`, `c855ec09`, `8ac314ff`).** `20261202155654_multiple_weekly_times`:
  > `enrollment_slots` (with `held_until_at`, set only on a replaced time, the owner's Q-a1 (a), ADR 0028 D1's dated
  > note) and `enrollment_time_requests` (55 → 57 tables), `slot_holds.group_id` (the trigger `slot_holds_own_group`,
  > the per-student unique re-created on the lead hold under its old name), the programme's two preferences, the two
  > enums, the back-fills; ERD rows 93–96 and rules 95–100, data-model.md. Applied to `ijazah_integrity_b` on the
  > owner's word (§H). `tests/db-integrity/multiple-weekly-times-schema.spec.ts` red first (19 of 19 before the
  > migrate, the `held_until_at` case on its own), 20 of 20 after; three mutants of the migration's back-fills red
  > (`track2/runs/b-mw/lane-a/`). seed.spec, migrate-from-empty.spec, the schema check and tests/db-integrity
  > (1813 of 1813) pass. Rule d: `packages/config/module-tables.json` (006:T024's precedent),
  > `tests/lint-plugin/table-ownership.spec.ts` and `tests/seed/migrate-from-empty.spec.ts` (55 → 57),
  > `scripts/schema-check.ts` (`programmes.preferred_session_count`, beside 006:T001's `programmes.month_count`).
- [x] T037 [US10] [US11] The 15 settings (SRS §3.14's rows of 2026-12-02; the owner's §G 35): registry, seed, bounds;
  `seed.spec.ts` 133 → 148; the four switches in the top group; the two rate limits' «i» explanation says plainly they
  are against automated use or an attack, not people (`owner-decisions.md` §G 35's text); the cross-setting rule (the
  next-month cut-off hours below the section's days × 24, either change breaking it refused
  `next_month_cutoff_outside_window`, red first).
  > **Done (B-MW lane a, 2026-12-02; `5b2fbcb4`, `c47f6025`, `a71a518d`).** The 15 settings (133 → 148) in the
  > registry and the seed after `book_again_enabled`; the four switches in `TOP_SWITCHES`; the labels and «i»
  > explanations as `strings-ar.md` was approved (§G 35's three lines as the owner wrote them). The cross-setting rule
  > in `settings.service.ts`: both rows of the pair locked in key order (the kernel's `lockSettings`, the owner's
  > §H 42; kernel.md's 006:T037 row) before the other value is read, refused CONFLICT
  > `next_month_cutoff_outside_window` with nothing written; every other key keeps its one-row path. Red first: the
  > registry (29), the top switches (9), the rule's unit spec (7 of 8), `lockSettings` (its statement), the pair's race
  > in `settings.repository.spec.ts`; mutants `<=` and the days unchecked (unit), the lock taken out (race).
  > Rule d: `settings.router.spec.ts` (the top switches' list), `apps/api/src/platform/db/row-lock.ts` and
  > `specs/004-sessions/contracts/kernel.md` (B-FA lane d's precedent).
  > **Follow-up (B-MW lane a, 2026-12-02; T038).** The panel shows every CONFLICT of `settings.update` as a reused
  > key (`apps/admin/src/pages/settings/words.ts`, `changeFailure`): `next_month_cutoff_outside_window` needs its own
  > words.
- [x] T038 [US11] Every setting change in three steps (DEC-126): `SettingDialog.tsx` stepped as `SwitchDialog.tsx` is
  (confirm, typed word, old → new with the reason); the red «منطقة الخطر» section with its divider and the shaded
  «تغيير المواعيد» group (`AdminSettings.tsx`, `TopSwitches.tsx`); `settings.spec.tsx` for each step.
  > **Done (B-MW lane b, 2026-12-02; `d458a816`, `03bf0a31` and the commit of this line).** `SettingDialog` in the
  > top switches' three steps (the free offer's pieces): the value in its shape, the typed word «تغيير» / `Change`,
  > then «القيمة الحالية … ← الجديدة …», the effect and the reason; only the last step sends. The top switches under a
  > red «منطقة الخطر» above the divider; the three time-change switches in the shaded «تغيير المواعيد» group right after
  > «تعدد المواعيد» (keys aligned with T037's `TOP_SWITCHES`). The review of `d458a816` (rule d, B-FA T033's
  > precedent): the server checks the word on every key, `settingChangeWord` in the contract, a switch's word on
  > another key or «تغيير» on a switch refused `confirmation_word`, nothing written. Lane a's follow-up above: the
  > CONFLICT `next_month_cutoff_outside_window` said in its own words (`words.ts`, the owner's «موافق ب»), any other
  > CONFLICT still a reused key. Red first: each step (old code or stub), the group and the section (stub), the word's
  > cases (old code and stub), the cut-off's words (old code); mutants 1–14 with `cmp`. Rule d: `ar.json`,
  > `en.json`, `words.ts`, `packages/contracts/src/admin/settings.ts` and its spec, `settings.service.ts` and the
  > admin module's settings specs. The contract snapshot is the integration's.
- [x] T039 [US10] Booking takes 1 to N times (DEC-121; FR-BOOK-9, -12, -13): `checkout.hold` and the free booking take
  `slotIds` (old `slotId` read as one); grouped holds placed, released and converted together; the refusals
  `weekly_times_same_day`, `weekly_times_above_cap`, `weekly_times_disabled`, `weekly_times_mixed_zones`, a taken time
  `SLOT_TAKEN` with its id; the distinct-days maximum; make-up times never offered; Pay, the confirm job and its rehold
  on every time; occupancy and the student's programme times from `enrollment_slots`; generation over N times in
  instant order; restore, release, make-up and counter checks over the enrollment's times. kernel.md rows; DB race
  specs (two students on overlapping sets, a double tap, the same-day unique, a slot edit vs an N-time hold);
  `tests/adversarial` both gender directions.
  > **Follow-up (B-MW lane c2, 2026-12-02; T039).** The six outside paths the owner approved (owner-decisions §H 44)
  > read or lock every current time since lane c2's second commit: `lockForConfirmation`, sessions' reservations,
  > `endEnrollment`'s release, the ban lift, the monitor and `sessions.get`. Still open: `booking/holds.service.ts`
  > `reholdEnrollment` takes `slotIds` (c1's; the job hands it `EnrollmentToRehold`). `renewals.*` `slotTakenExcept`
  > checks the source's first time only: T042's. Sessions' `weeklyTimeOn` throws for a date on a replaced time: T041
  > decides how a swap's remedy reads it. `heldTimesOf` projects `session_count` weeks per hold, so N grouped holds
  > over-reserve (safe, not exact).
  > **Done (B-MW lanes c1 and c2, 2026-12-02; `5060a2db`, `2381166a`, `f4333c2e`, `f7e22708`, the merges
  > `ef68f379`, `6afb1c67` and the integration's commits).** The follow-up's `reholdEnrollment` is closed: it
  > re-holds the job's `slotIds` as one group (c1), and the confirm job's conversion of the group needs no change
  > (`convertHoldOf` by the enrollment). The integration bound the process's logger into `checkout.hold`'s placement
  > (`main.ts`, carried as `notices` is), regenerated the contract snapshot, and fixed by rule d the enum count of
  > `contract-snapshot.spec.ts` (T036's two) and the clean-up of `checkout.spec.ts` and `book-again.spec.ts`
  > (Pay's `enrollment_slots`). The student's own times shown faded (owner-decisions §E 30) are T043's booking sheet.
- [x] T040 [US10] Months and the offer (DEC-122; FR-BOOK-14, -16): a month = 4 × N in the confirm job
  (`SESSIONS_PER_MONTH`) and `packages/money` (`SESSIONS_PER_PROGRAMME_MONTH`), the months ⌈count ÷ 4N⌉, the amounts
  per session after the fee with the owner's numbers as specs (10,000, fee 500, 40 sessions: N = 2 → 5 × 1,900; N = 3
  → 2,850, 2,850, 2,850, 950); the recitation cap 4 × N (`WEEKLY_TIMES_PER_ENROLLMENT` replaced by the row count); the
  pause at the next occurrence of any time; the offer confirms or removes times (freed at once) and shows the
  preferences; `bookAgain` takes N times.
  > **Follow-up (B-MW lane d, 2026-12-02; T040; settled 2026-12-03 but for the first point).** Q-d1, Q-d2,
  > payments' N and kernel.md's offer row were answered by the owner (owner-decisions §H 52, «Approve all four») and
  > built (the Done of 2026-12-03 below). Still open: the phone's offer form counts one time (lane f's, T044).
  > Fixed after the review of 2026-12-03: the reopen locks and checks every current time, a refusal naming it
  > (`f6f858de`); the offer's swap checks the new time against both parties' sessions, both accounts locked
  > (`2dc6f51b`). The panel names the refused time (owner-decisions §H 59 group 1 (a)): the refusal carries
  > `dayOfWeek` and `startTimeLocal` beside `slotId` (`417e5f25`), the panel prints «الأحد 09:00»; a removed time
  > has no row to read, so its refusal carries the slot id alone and the panel says the line without a time. The
  > panel's two new lines (`66fdc1e7`) were approved by the reviewer on the owner's delegation, 2026-12-03 (§H 62).
  > **Follow-up (B-MW lane d, 2026-12-03; a failing test that is not lane d's change).**
  > `tests/db-integrity/automatic-charge.spec.ts`' first case («records the month `created` … expiring in 10 minutes»)
  > failed once, `ten_minutes` false, run beside two other files (`runs/b-mw/lane-d/pay-n-db-green-1.txt`), and passed
  > alone with no change (`pay-n-db-green-2.txt`, 22 of 22) and in the full run: a timing flake of the file's first
  > case under load. Left as is.
  > **Done (B-MW lane d, 2026-12-02; `8c925a79` and the commit of this line).** `packages/money`: a month 4 × N
  > (`programmeMonthSessions`), the months ⌈count ÷ 4N⌉, the owner's numbers as specs; the confirm job's
  > `SESSIONS_PER_MONTH` over the enrollment's current times; the recitation cap 4 × N over the offer's kept times
  > (`WEEKLY_TIMES_PER_ENROLLMENT` removed); the pause at the next occurrence of any time; the offer's
  > `removedSlotIds` (refusals `time_not_held`, `times_all_removed`, `first_time_kept`), each removed time freed at
  > once (`replaced_at`, no hold; logged `times_removed`); the offer's terms list every current time, the shortest
  > length and the preferences; the reopen's count 4 × N; `bookAgain` over two times (DB spec). Red first: stubs, old
  > code and mutants M1–M5 with `cmp`. Rule d: `programme-read-fields.spec.ts`, `programmes-recitation.service.spec.ts`,
  > the confirm job's N-time case, `book-again.spec.ts`' settings. The contract snapshot is the integration's.
  > **Done (B-MW lane d, 2026-12-03; `9c8f444f`, `390a473f`, `618dedd1`, `1a2a8645` and the commit of this
  > line).** The offer's swap (owner-decisions §H 45): `swappedTimes`, each new time one of the teacher's own free
  > active regular times on a day no other kept time is on, held from the offer, the old freed at once, the new freed on
  > a lapse or decline; refusals `swap_time_not_offered`, `weekly_times_same_day`, `weekly_times_mixed_zones`,
  > `SLOT_TAKEN` with its id; the new slots locked in one id-ordered call after the teacher; the offer's terms answer
  > the teacher's free times and `programme.get` the swaps. §H 52 (1): `programme.pay`, `programme.renew` and the
  > automatic charge pass the enrollment's current N to `programmeMonthAmount` (N = 2: 5 × 1,900; N = 3: 2,850 ×
  > 3, 950). §H 52 (2): a removed or swapped first time moves `enrollments.slot_id` to the first kept time, freed at
  > once; `first_time_kept` gone. §H 52 (3): `slot_holds.preferred_duration_minutes` / `preferred_session_count`
  > (ERD row 98, rule 102, `20261202232143_slot_hold_preferences`), written by `checkout.hold` on a programme's lead
  > hold, a recitation count above 4 × N refused `preferred_count_above_month`, copied to the programme by the
  > confirmation, the free booking and `bookAgain`. §H 52 (4): kernel.md's offer row. Red first: stubs, old code and
  > mutants M0, M6–M13 with `cmp`. Rule d: `programme-read-fields.spec.ts`, the renewal-read, recitation, reads and
  > none-count specs, `programme-charge-unknown.spec.ts`. Outside files, the owner's word (§H 52): payments'
  > `checkout.service.ts`, `automatic-charge.ts`, `programme-amounts.ts`, the hold's contract and placement;
  > `scripts/schema-check.ts` names `slot_holds.preferred_session_count` (006:T036's precedent). N of an enrollment
  > with no current `enrollment_slots` row reads 1, its `slot_id`, as the confirm job reads it.
- [x] T041 [US11] The mid-subscription swap and the request rules (DEC-123, DEC-125): send, edit, withdraw, answer, with
  the 48 h window paused by a suspension, the 24 h start, the month anchor, blocks and hard guard, the old time held
  until its last session; one open request; the 10-minute grace; the per-party count and wait; the automatic closings;
  the administrator's cancel and return; the 2 rate limits (the user's line «حاولت عدة مرات، حاول بعد قليل»). The edge
  specs of `owner-decisions.md` §C1 item 13 (day 28; Tue → Sun; a mid-week start; N > 1; DST; recitation; ijazah by
  months; ijazah in full; the new occurrence already past in its block while the old is ahead: accepted Wednesday, old
  Thursday, new Monday → the block keeps Thursday), each asserting the same count, every date inside its month and no
  two on one day.
  > **Done (B-MW lane e1, 2026-12-03; `a9c3eb67`, `08b59461`, `c010af42`, `53c632c7`, `d18a9f8c` and the commit of
  > this line).** `programme.timeRequests.*` (send, edit, withdraw, accept, refuse, get, options) and the
  > administrator's `enrollments.cancelTimeRequest` / `.returnTimeRequest` (audited on the enrollment, with the
  > reason); `rate_limit_time_request` and `rate_limit_time_request_admin`; the `expire-time-requests` sweep every
  > minute (expired, paused and restarted in full, closed as refused when the subscription ends or the proposed time is
  > deactivated). The month-block rule is pure (`time-requests.rules.ts`, `moveInMonthBlock` in `packages/time`), the
  > anchor derived from the sessions and the accepted swaps (no column, Q-e1-1); every §C1 13 edge spec asserts the same
  > count, every date in its month and no two on one day. The swap runs the booking's overlap check
  > (`session-overlap.service.ts`) for both parties on every session it would move, refused `SLOT_TAKEN` (the
  > reviewer's addition of 2026-12-03). Sessions move through sessions' `swap-move.repository.ts`; booking's occupancy
  > holds an open request's proposed time. kernel.md's T041 row; DB race specs
  > (`tests/db-integrity/time-requests.spec.ts`); `tests/adversarial/time-requests.attacks.ts` both directions. Red
  > first: stubs and mutants M1–M23, M-DB1–M-DB5, M-ADV1–M-ADV3, M-JOB2 with `cmp`. Rule d:
  > `enrollment-side.repository.spec.ts`, `enrollments.router.spec.ts`, `teacher-students.router.spec.ts`, the admin
  > surface fixture, `row-lock.ts`. Outside files: `slot-occupancy.repository.ts`, `booking-slots.service.ts`,
  > `programmes.router.ts`, `enrollments-admin.router.ts`, the adversarial world, harness and registry.
  > **Follow-up (B-MW lane e1, 2026-12-03).** Sessions' `weeklyTimeOn` still throws for a date on a replaced time
  > (T039's follow-up): Q-e1-2 proposes a fallback to a replaced time still held, in sessions, waiting for a word.
  > `tests/adversarial/read-fields.spec.ts` (`programme.get`'s `offerTerms` keys) fails on this branch's base: T040
  > added `times`, `freeTimes`, `preferences`; not touched here.
- [x] T042 [US11] The next month at a recitation renewal (DEC-124): the section's window, the removal (no request;
  freed at payment or lapse), the add and swap requests (cut-off 48 h before the last session; closed as refused at the
  opening), the renewal built from the next month's times; the lowered cap at renewal (the choice, else the first X in
  week order from Saturday, logged); the switch-off closings; a spec pinning that a renewal opens on a deactivated time
  (`owner-decisions.md` §C 25, verified on `7d5ed590`: `renewals.service.ts:203-243`, `:265-290` and
  `renewals.repository.ts:130` never read `is_active`).
  > **Follow-up (B-MW lane e2, 2026-12-03).** Built: the window, the `next_add`/`next_swap` requests over T041's
  > request service, the renewal from the next month's times, the cap's default cut (logged `times_cut_at_renewal`),
  > the closings at the opening and at a switch-off, the §C 25 spec. Not built, waiting for a word: the student's
  > removal and his choice of the kept times have no column in the ERD (Q-e2-1, `runs/b-mw/lane-e2/questions.md`),
  > so T042 stays open; Q-e2-2 to Q-e2-8 beside it.
  > *(2026-12-03, the owner's «Approve all», `owner-decisions.md` §H 54, §H 58, §H 59; the reviewer's rulings on Q-e2-5
  > and Q-e2-8.)* T042 also carries the batch's one migration (ERD changelog row 99): `enrollment_slots.leaves_at` (the
  > removal through a quiet path behind `time_change_remove_enabled`, and the kept-times choice under a lowered cap),
  > `enrollment_time_requests.close_cause` written at every close (e1's and e2's paths), the `times_cut_at_renewal`
  > event with its slot, and the student's count preference dropped (`preferred_session_count` on both tables,
  > `preferred_count_above_month`, the contracts' field, booking, the confirm job and `bookAgain`). A time cut or
  > removed is freed once the renewal is confirmed without it (booking's occupancy), else by the enrollment's own
  > release on a lapse; a renewal is found by any of its current times (Q-e2-8, d587f954). A recitation offer and
  > renewal are exactly 4 × N (§H 54, settling Q-e2-2), the free offer and `bookAgain` included.
  > **Done (B-MW lane e2, 2026-12-03; `1fae1bfd`, `d587f954`, `5659f9bf`, `43d11bf4` and the commit of this line).**
  > The migration `20261203190000_next_month_times` (on `ijazah_integrity_b` only); `programme.timeRequests.nextLeaving`;
  > the opening without the leaving times, 4 × N, one `times_cut_at_renewal` event per cut time (no outcome read shows
  > it); occupancy freeing a time a paid renewal does not carry (Q-e2-5 (a)). The DB asserts written after the code bite
  > under two mutants, each restored and `cmp`-checked: M-DB-CUT-EVENT (`renewals.repository.ts`, the cut events not
  > written: the cap-cut case red) and M-DB-LEAVING-CARRIED (`renewals.service.ts`, the leaving times carried: the
  > removal case red).
  > **Follow-ups.** (1) A clearer cause for the exactly-4 × N refusal (today `recitation_sessions_above_month`, also
  > for fewer). (2) The renewal's cut times in the admin timeline (the sessions port's `EnrollmentEventKind` and the
  > admin `enrollmentOutcomeKind` with its labels; the outcome reads leave them out today).
  > **Done, an accepted next-month time is seen by the student's other programmes (the owner's word of 2026-12-15).** The one read of a student's programmes (`programmeTimesOf`) also reads each programme's accepted next-month times, at the lessons' full length, so a booking, an offer, a swap, a next-month time, a make-up and a postponement in another programme are refused over one. Before it, two recitation programmes could each have an overlapping time accepted, and the second renewal paid made no session and opened a `slot_unavailable` case. A time holds from its acceptance until the renewal opens, which then holds it as its own: undone, lapsed unpaid or released with the month, it holds nothing. The time a swap replaces holds until the month's end. The new time is not left free until the month changes, since a booking is checked on one date, which may come before the change; so in the month's last days (`next_month_section_days`, 7) one dated session of another programme at that hour is refused without need. No new lock: the student's `users` row decides two acceptances at once. Files: `booking/programmes.repository.ts`, `booking/programmes.service.ts`; `tests/db-integrity/time-requests-other-programmes.spec.ts`. (R4 lane B, 2026-12-15)
- [x] T043 [US10] [US11] The student's screens: the booking sheet (1–N times; held vs information said plainly; own
  times faded; others hidden), the enrollment screen's times, request card, «الشهر القادم» section with the quiet
  removal link and the price line, the rate limit's line «حاولت عدة مرات، حاول بعد قليل», the swap notice «من [تاريخ
  أول حصة] ستصبح المواعيد: [القائمة]» with the sessions on the old time marked; the MSA strings approved by the owner
  on 2026-12-02 (`ejazah-tools\track2\b-mw\strings-msa-review.md`); mobile jest. *(2026-12-03, owner-decisions §H 45:
  the student's offer view shows each swap the offer made, «تم تبديل [old] بـ [new]», from `programme.get`'s
  `offer.swaps`; paying is the agreement.)* *(2026-12-03, owner-decisions §H 56, §H 58: the student's offer view shows
  live how the count splits into months and their amounts (40 sessions on 3 times: 3 months of 12 at 2,850, then 4 at
  950, total 9,500; recitation its fixed 4 × N); the booking sheet asks no session count, the preferred length only;
  the MSA strings to the owner before commit.)* *(2026-12-03, done in B-MW lane f. Own times faded in the booking sheet: dropped by the reviewer, because the server refuses the student's own time with words; a post-launch row in feature-work.md. The swap notice reads «أول حصة على الموعد الجديد: {date}» (§H 66), from the first session at the new time. Also built, on the owner's words: the switches hide their actions (§H 63), the final removal of a next-only time with its warning and the add-again line (§H 65, §H 69, §H 71), and the return request first (§H 67, §H 70).)*
- [x] T044 [US10] [US11] The teacher's screens: the offer's times with remove and the preferences, the schedule's
  «محجوز مؤقتًا – طلب في انتظار الرد» colour, the request's accept and refuse, the in-app mark, the next-month notice
  «قلّل الطالب مواعيده للشهر القادم من [3] إلى [2].»; mobile jest. *(2026-12-03, owner-decisions §H 45: the offer
  form's swap, a chosen time replaced by one of the teacher's free regular times (`offerTerms.freeTimes`, a day not
  among the other kept times), sent as `swappedTimes`, its refusals shown: `swap_time_not_offered`,
  `weekly_times_same_day`, `weekly_times_mixed_zones`, `SLOT_TAKEN`.)* *(2026-12-03, owner-decisions §H 56, §H 58: the
  offer form shows live how the count splits into months and their amounts as the teacher sets it (40 sessions on 3
  times: 3 months of 12 at 2,850, then 4 at 950, total 9,500); recitation shows its fixed 4 × N, not chosen; the
  student's preference shown is the length only; the MSA strings to the owner before commit.)* *(2026-12-03, done in B-MW lanes f and h. The held time is marked by the caption «محجوز مؤقتًا – طلب في انتظار الرد» (DEC-125's mark); its own colour is on the design-revision list, by the reviewer's ruling. The offer form's months amounts use the assessment as paid, hidden while unknown.)*
- [x] T045 [US11] The administrator: the enrollment detail lists every time (current, held, replaced) and every request
  with its outcome; cancel an open request and return one to a party's count, each with a reason, audited; every
  refusal and automatic action readable (ids, cause); admin specs.
- [x] T046 [US12] The ijazah track booked again and the assessment's notes (SRS DEC-127, DEC-128; FR-791 to FR-798;
  `ejazah-tools\track2\b-mw\owner-decisions.md` §I 46–48; added 2026-12-03). **The data**: one migration
  `<stamp>_assessment_notes` (ERD row 97, §15 rule 101, rule 78 as amended): `programmes.assessment_notes` text NULL
  (1–1,000, not blank), back-filled from `level`, `readiness` and `expected_length` (the set ones joined by a line
  break in that order, none set NULL), the migration stopping on a joined text above 1,000; then the three columns and
  `programmes_offer_words_check` dropped; no row deleted; the schema file, ERD, data-model.md. **The switch**: setting
  149 `ijazah_book_again_enabled` (0 or 1, default 1), a top switch beside `book_again_enabled` in `topSwitches`, with
  FR-763's three steps and typed word; the seed's and the registry spec's counts 148 → 149; `book_again_enabled` read
  on the recitation track only. **The path**: `booking.programme.bookAgain` on an ijazah-track package
  (`book-again.service.ts`'s recitation-only gate widened), allowed only on a delivered ijazah-track assessment of the
  pair, else `assessment_needed`; `feature_off` read under the booking's locks; the rates in force at the booking,
  `ijazah_half_release_percent` included, as the free ijazah booking reads them (FR-746, FR-791; the reviewer's ruling
  of 2026-12-03), with a spec; both plans with no fee (a `none` programme, the fee 0), the owner's numbers as specs (40 × 250 =
  10,000, N = 2 → 5 × 2,000; in full 10,000); the profile's book-again answer per track; kernel.md's `bookAgain` row.
  **The notes**: the contracts' `assessmentNotes` (1–1,000) on the offer's input and output and the pair's last notes
  on the same track on the teacher's offer read (nullable, additive; the pair's programme on that track with the latest
  `offered_at` whose notes are set; §I 51), the old three fields kept deprecated (R-API-9; FR-797, the
  reviewer's ruling of 2026-12-03: optional on output if `contract:snapshot --check` accepts it, else required and each
  carrying the notes' text; removed in a later task after the store's minimum build moves; no `--no-verify`, no hand
  edit to the snapshot); the API writes and reads them; the admin programme panel shows them; the
  mobile teacher's offer form (one field, its track's hint and «تظهر هذه الملاحظات للطالب.», prefilled on a programme
  booked again) and the student's and the teacher's offer views. The strings approved by the owner on 2026-12-03
  (§I 47: «ملاحظات التقييم», the two hints, the line under the field; §I 50: the two switch labels, the new
  switch's four-line window and the old window's «موعد المعلم الأسبوعي» → «المواعيد الأسبوعية التي اختارها», with the
  English to match, as FR-793's note gives them; the admin `ar.json` and `en.json` in the lane); any other new string
  goes to the owner first. «باقة تلاوة» → «باقة تسميع» (`apps/mobile/src/i18n/ar.json`
  `recitationEnd`, approved; may ride in lane f, T043/T044). **Specs, each red first**: the back-fill and its stop; the
  gate on a recitation-only assessment (`assessment_needed`); the switch both ways and independent of
  `book_again_enabled`; the by-months and in-full amounts; the notes' bounds; the prefill read (the same track's last notes, never the other track's); the visibility in both
  gender directions. The migrate on `ijazah_integrity_b` waits for the owner's word typed in the implementing session. *(2026-12-03, done in B-MW lane i: migration `20261203190300_assessment_notes` on `_b` on the owner's word (§H 73); `booking/renewals.repository.ts` copies the notes into a renewal (§H 74); the offer's `assessmentNotes` input is optional with a refine and a service refusal, because the snapshot refuses a required input field, and pre-T046 builds can't send an offer (the reviewer's Q1 (a)).)*
  > **Follow-up (PR #167 CI, 2026-12-03, four failing tests in stage 2).** Run 47136735442 at 2048193e. Recorded
  > before any fix (the owner's 2026-10-29 rule).
  > (1) `tests/pipeline/built-entrypoints.spec.ts` (beforeAll, `:142`): `pnpm --filter @ijazah/api... run build`
  > ran out of Node's default heap (exit 134, "JavaScript heap out of memory") on the private ~7 GB runner.
  > (2) `tests/pipeline/contract-snapshot.spec.ts:717`: the enum count is 62, not 60. B-MW added four enums
  > (`TimeRequestKind`, `TimeRequestState`, `TimeRequestCloseCause`, `TimeRequestUndoCause`), not two.
  > (3) `tests/pipeline/magic-number-gate.spec.ts:278`: R-MONEY-12 refuses the literal `20` at
  > `payments/checkout.repository.ts:247` (`ASSESSMENT_ORDERS_READ`, lane h round 7).
  > (4) `tests/db-integrity/next-month-undo-schema.spec.ts:89`: the spec reads the newest request by `created_at`,
  > and CI's database holds another spec's committed request dated 2027-02-25, so the spec's own row isn't the one read.
  > None of the four ran locally: the pipeline tests were left to CI, and the DB spec passed on `_b`, which had no later row.
  > **Follow-up (PR #167 CI, 2026-12-03, run 47147924725 at dc480706, one failing phone test).** Recorded before any fix.
  > `apps/mobile/src/features/student/remedies/enrollment-rows.spec.tsx`, «draws each remedy status once on its
  > session's row» and «draws no remedy line for a session with none» (`:118`, `:130`): «Unable to find an element with
  > text: الشيخ أحمد». CI's dump at the failure already holds the name, so the screen did draw it, but after
  > `findByText`'s default 1 s. The spec's enrollment has no `programme`, so B-MW's time-request and next-month parts
  > don't mount; what B-MW adds here is the weekly-times line and its hooks. Locally (`--maxWorkers=3`), one run passed
  > and a second run on a loaded machine exceeded jest's 5 s test timeout on the same test. Each test draws the full
  > screen four times (both directions, both colour schemes).
  > **Follow-up (PR #167 CI, 2026-12-03, run 47159917625 at 52219226; the phone test step out of memory).** Recorded before
  > any fix. No test failed. The step «Phone tests (Jest, apps/mobile)» (`pnpm --filter @ijazah/mobile test`, ci.yml
  > `:162`) died with «JavaScript heap out of memory» (Mark-Compact at about 1,977 MB, Node's default heap) after 120
  > suites had passed. On the private 2-core runner, jest's default is one worker, so it runs in band and one process
  > keeps every file's memory. `apps/mobile/jest.config.js` sets no `workerIdleMemoryLimit`. B-MW's large phone specs
  > grew the run past the limit.
  > **Follow-up (PR #167 CI, 2026-12-03, run 47169172043 at dfaae4ce; the phone step never started).** Recorded before
  > any fix. The root suite passed (814 files, 15,154 tests). The phone step failed in 0.4 s with pnpm's
  > «Unknown option: 'maxWorkers'»: in `pnpm --filter @ijazah/mobile test --maxWorkers=2` (ci.yml `:166`), pnpm 9.12.0
  > read the flag as its own option. The implementer checked jest locally through `pnpm exec jest`, never the step's own
  > line. `pnpm --filter @ijazah/mobile exec jest --maxWorkers=2` is accepted (`--listTests` lists 154 files).
  > **Follow-up (prepush-full at 70adbb3e, 2026-12-03, before any push; stage 4 has not run on #167 yet).** Recorded
  > before any fix. `tests/db-integrity/advance-programmes-sweep.spec.ts` (2 tests) and `programme-stop.spec.ts`
  > (2 tests): the sweep's renewal opening read two settings missing from the specs' own `VALUES` map, so `schema.parse`
  > threw (ZodError, «expected number, received undefined»):
  > - `assessment_teacher_share_percent` (B-FA's 006:T028 read);
  > - `weekly_times_cap_recitation` (B-MW's 006:T042 cap, read when a renewal has two weekly times or more).
  >
  > The fix adds both, at their seed defaults 70 and 7 (rule d): 29/29 on `_b`. Also: `tests/adversarial/procedure-harness.spec.ts`,
  > discovery.browse directCall, «the database did not settle in 5 reads», failed locally on `_b` only. CI's adversarial job
  > passed at dfaae4ce, on the same code.
  > **Follow-up (PR #167 CI, 2026-12-03, run 47187987331 at 8685f7f8; stage 5 red, all else green).** Recorded before any fix.
  > Stages 2, 3 and 4 started together at 19:46 and passed (phone 154 suites, 1,796 tests; stage 4 green). Stage 5's
  > `pnpm build` ran `apps/api`'s `tsc -p tsconfig.json` out of Node's default heap (exit 134, «JavaScript heap out of
  > memory», at about 2 GB on the private runner). It's the same limit as built-entrypoints' build, and stage 5 had never
  > run on #167 before. Locally the default heap is larger, so prepush-full's build passed. The production VPS
  > (4 GB) will meet the same limit if it builds the API itself: a deploy note for Phase 6.

### The redesign's record (the owner's «ابدأ ضيف التصميم» of 2026-12-12; R0)

Every item of the design notes, its layers, its task and its build batch: `C:\Users\amrkn\Documents\ejazah-tools\redesign-build\r0-record\mapping.md`. The owner's answers to its conflict check (2026-12-12) are written in.

- [x] T047 The recitation's next month opens at the last regular session's end, and a make-up never holds the weekly time (SRS DEC-133; FR-754 as amended, FR-802 new; `003` FR-394 as amended, `004` FR-449's note; SRS FR-BOOK-10's amendment of 2026-11-10 and DEC-124's notes; the notes items 13 and 14; the owner's decision of 2026-12-09).
  - **What is built.** Today the renewal opens only once the enrollment is `completed`, every session and make-up settled (`apps/api/src/modules/booking/renewals.service.ts:18-36`, `renewalsDue` and `openAtEnd`, refusing `not_completed`; the `advance-programmes` sweep). Built: (13) a recitation programme's renewal is due when its month's last regular session (not a make-up) has ended, at that session's scheduled end, which a move of it does not change (R8 (a)), its switch on and not renewed since; `openAtEnd` reads that instant instead of `completed`, under the same locks, and its other refusals are unchanged; `renewal_late_open_days` (7) and `renewal_pay_days` (5) count from that instant; the old month's make-ups, and a session moved by `004:` T090, stay with the old month (`programme_month`) and never delay the opening. (14) A make-up never holds the weekly time: with the renewal opened it holds the time from its opening as today; with none opened within the late-open days, or one that lapses unpaid, the weekly time is released by `slot-release.service.ts` (`releaseHeldSlot`) as FR-BOOK-10 releases it, counted from the last regular session, whatever make-ups of the old month remain.
  - **Files.** `apps/api/src/modules/booking/renewals.service.ts`, `renewals.repository.ts`, `renewal-late-open.rules.ts`, `slot-release.service.ts`, `programmes.service.ts`; `apps/api/src/jobs/advance-programmes.ts`; the specs beside them; the panel's programme page for the renewal's opening instant.
  - **Acceptance (red first).** A month with a make-up still to come: the renewal opens at the last regular session's end; a month whose last regular session was moved: the opening reads the regular session's end; no renewal within 7 days: the weekly time released while a make-up of the old month is still booked, and that make-up kept; a renewal racing the release (a DB spec); the ijazah track unchanged.
  - **Settings.** None new; `renewal_late_open_days` and `renewal_pay_days` keep their values, their «i» texts naming the last regular session's end.
  - **Switch.** None new: the renewal's own switch (FR-754) as today.
  - **The administrator.** The programme's panel shows when the renewal opened and why, and a released weekly time on the enrollment's record; the opening and the release are automatic and both listed there (the admin full-control rule), each undone as today (his cancel of the renewal, his re-offer of a time).
  - **Strings (MSA).** None new on the phones; the panel's «فُتح التجديد بعد آخر حلقة أساسية».
  - Batch R4 (the redesign, R0's split in four).
  > **Decision under T047 (the owner's «موافق، و(أ) للمهلة», typed 2026-12-15 in the R4 review session; it corrects «What is built» and «Settings» above).** `renewal_late_open_days` (7) counts from the last regular session's scheduled end. `renewal_pay_days` (5) counts from the renewal's own opening, not from that end: a switch turned on late, on day 6 or 7, still gives the student the full 5 days to pay. Both «i» texts say so. He also approved these files outside the line: `apps/api/src/modules/booking/` `slot-occupancy.repository.ts`, `time-requests.rules.ts`, `time-requests.service.ts`, `slot-release.repository.ts` and `index.ts`; `packages/contracts/src/admin/programme.ts`; the wording of `specs/004-sessions/contracts/kernel.md`, `specs/006-programme/contracts/jobs.md` and `docs/ERD.md`. The next-month section also serves `monthEndsAt` («موافق أ في التلاتة», 2026-12-15).
  > **Done.** One instant, the latest scheduled end among the month's sessions that are neither a make-up nor the assessment, whatever their status (`lastRegularSessionOf`, `monthEndOf`, `renewal-late-open.rules.ts`). A moved or postponed session keeps its row and its time, its make-up standing beside it, so the instant does not move. The `advance-programmes` sweep opens the renewal from it to 7 days after it, inclusive, make-ups of the month still to come or not (`openAtEnd`, refusing `month_not_ended` and `late_open_passed`). A month with no renewal, or one lapsed unpaid, gives its weekly time back on FR-BOOK-10's date counted from that instant and only after the 7 days (`releaseEndedMonth`, `slot-release.service.ts`); one whose paid renewal dropped a time gives it back at once. The make-up, its session and the enrollment are kept. A released month still `confirmed` holds nothing (`slot-occupancy.repository.ts`): not its weekly times, its accepted next-month times, an open request's proposed time, nor the minutes T048 stretched each by; `tests/db-integrity/released-month-occupancy.spec.ts` reads one through the hold, the booking sheet, discovery, the offer's free and stretched times and the teacher's edit and new time. `programme.timeRequests.nextMonth` answers `monthEndsAt`, the same instant, null while the section is hidden. The opening, the late turn-on and the release take the same locks in the same order, each judged again under them. The administrator's `programmes.get` answers `renewalOpenedAt` and `weeklyTimeReleasedAt`, drawn on the programme's page. No migration. The ijazah track is unchanged. The design and every reader of a running enrollment: `ejazah-tools\redesign-build\r4\lane-b\t047-design.md` (R4 lane B, 2026-12-15).
  > **Follow-ups under T047 (not built).** (1) With `makeup_end_placement_enabled` on (default off), an end-of-package make-up whose weekly time was given away answers `slot_unavailable`, and the student chooses another time. (2) The sweep judges each ended month not yet released again every minute, until the late-open days, the week and the buffer have all passed since it completed (14 days by the defaults if the buffer is 0): 11 pages over 2,154 rows took under a second on the specs' database; watch it as the months grow. (3) Closed, built (the owner's answer 10, typed 2026-12-15; R4 lane B): a released month's weekly times are no longer its own student's busy times, so he books them again as any other does, and the offer form names the student who booked the time since. `slotReleasedAt: null` in `programmes.repository.ts`' `activeProgrammeSlotsOf` and `studentsOnTimes`; both in `tests/db-integrity/released-month-occupancy.spec.ts`. (4) A swap of a weekly time is still accepted on a released month; it holds nothing and moves no session. (5) A renewal beside its old month not yet released (make-ups to come): with stretched lessons, a change of its times to one inside its own old minutes is refused `SLOT_TAKEN` while the old month still uses its weekly time (until it is released or completes). Safe, and no other free time is refused. The cause: each read leaves out one enrollment, the renewal, and the old month still uses the minutes its stretched lesson takes. Files: `booking/slot-occupancy.repository.ts` (`usesOf`, the refusal seen), and `booking/programmes.repository.ts` (`activeProgrammeSlotsOf`), which would refuse it next. (6) A month already `completed` whose renewal has not opened yet (a late switch-on, or a refusal tried again) is not read by the student's other programmes, for its current or its accepted times; found by reading, older than R4. (7) After a student undoes a swap, the old time stays held until the renewal opens; it errs on the safe side. (R4 lane B, 2026-12-15)
  > **Follow-ups under T047 (not built; PR #175 r2's two Minors, 2026-12-15).** (8) An older month's late make-up can hold back the third month's renewal: the renewal's reads count every other enrollment's times as used, the student's own earlier months on the same package included (`apps/api/src/modules/booking/renewals.service.ts:390`, `anyTimeTaken`; `renewals.repository.ts:140`, `slotTakenExcept`). The fix: leave those earlier months out of both reads. (9) No test covers the new check on a second weekly time: every case has one `enrollment_slots` row, so a mutant that reads only the first survives (`tests/db-integrity/recitation-renewal.spec.ts:765`). One more case with two rows. *(2026-12-17: scheduled in batch A1.)* **Both built in batch A1, lane A:** `pairMonthsTo`, left out of both reads (`renewals.repository.ts`); the two cases in `tests/db-integrity/recitation-renewal.spec.ts`.
  > **Done, PR #175 r1 A1 (Major; 2026-12-15; the owner's «موافق على الكل», typed in the implementing session).** A renewal opens, at the month's end or by the late turn-on, only while every minute of its lessons is free: the teacher's week is read once under the locks (`anyTimeTaken`, `renewals.service.ts`), and another student's stretched lesson over a kept time, or anything in the minutes a longer lesson takes after it, is `time_taken`. Before it, the student could pay for a month that generates no session. `offer_stretch_enabled` is not read: what was stretched stays. Specs: `tests/db-integrity/recitation-renewal.spec.ts`.
- [x] T048 The offer stretches a held time to a longer length, or swaps one that cannot stretch (SRS DEC-139; FR-705 as amended, FR-799, FR-800 new; SRS FR-BOOK-14's note; the notes items 50س and 50ع; the owner's decisions of 2026-12-11).
  - **What is built.** In the offer (`programme.offer`), a length longer than a reserved weekly time: for each time the server checks the minutes after it on the same weekday every week of the package (no halaqa, no held time and no make-up time; R9 (a)); free, the time stretches and the added minutes are held for the student, hidden from others; not free, the offer is refused `CONFLICT` `time_cannot_stretch` naming the time, nothing written, one log line. «تبديل» beside a time that cannot stretch lists only the teacher's free times holding the length, by themselves or stretched, on days with no other time of this student, and the swap is taken at the offer's sending as `006:` T041's removal. The student's offer shows the stretched times and the price for the length. Behind `offer_stretch_enabled`, a top switch, on by default: off, a longer length is refused as before; an offer already sent stays.
  - **Files.** `apps/api/src/modules/booking/programmes.service.ts` and the offer's repository, `apps/api/src/modules/catalog/slots.service.ts`, the hold rows of `006:` T040; `packages/contracts/src/programme.ts` (additive; the snapshot regenerated); settings registry, seed, seed spec (+ 1), `TOP_SWITCHES`; mobile `features/teacher/programme/components/OfferForm.tsx`, `features/student/programme/components/ProgrammePanel.tsx`; the panel's programme page.
  - **Acceptance (red first).** Two 30-minute times, both free after: the 60-minute offer stretches both; one not free: refused naming it, and the swap to a free time sends; the added minutes hidden from another student's booking; two teachers' offers racing for the same minutes (a DB spec); switch off: refused as today.
  - **Settings.** `offer_stretch_enabled` (0/1, default 1), with its registry default, the seed, the seed spec (+ 1), `TOP_SWITCHES` and both admin catalogues' «i» (`apps/admin/src/i18n/ar.json`, `en.json`), «i»: «يسمح للشيخ في العرض بعد التقييم بمدّ موعد الطالب المحجوز إلى مدة أطول إذا كان وقته بعده فارغًا، أو تبديله بموعد فارغ آخر. عند الإيقاف: لا يُقبل عرض بمدة أطول من الموعد المحجوز، ويبقى العرض المرسل كما هو.».
  - **Switch.** Yes, on: the owner's list of switches (mapping) gives it one.
  - **The administrator.** The programme's panel shows each stretched and swapped time with the offer; he may cancel the offer as today (FR-ADMIN-20); the switch's changes audited.
  - **Strings (MSA).** «يمتد {N} دقيقة، ووقتك بعده فارغ»، «لا يمتد: لديك حلقة مع {الاسم} {الوقت}»، «لا يمكن {المدة} دقيقة: موعد {اليوم} لا يمتد. اختر مدة أقصر، أو بدّل موعد {اليوم} بموعد آخر فارغ لديك.»، «تبديل»، «تبديل موعد {اليوم} {الوقت}»، «{الموعد الجديد} · بدلًا من {الموعد القديم} · يمتد {N} دقيقة»، «امتدّ موعداك من نصف ساعة إلى ساعة كما اتفقتما في التقييم.». Frames: «كتابة العرض: مدّ الموعد إلى ساعة», «كتابة العرض: الموعد لا يمتد», «كتابة العرض: تبديل الموعد الذي لا يمتد», «كتابة العرض: بعد التبديل والمدّ», «عرض الشيخ: الموعد امتدّ إلى ساعة».
  - Batch R4 (the redesign, R0's split in four).
  > **Decision under T048 (2026-12-15): no migration.** The added minutes are the enrollment's session length less the weekly time's own, on a programme's enrollment, read wherever a weekly time's use is read (`slot-occupancy.repository.ts`), so they are held from the offer's commit, freed with the time, and carried by a renewal and a change of times with the length. Who gets the minutes is decided under the teacher's `users` row, which every path that places a time already takes (kernel.md, `006:T048`). Files beside the line's, approved by the owner («موافق على كله», 2026-12-15): `booking/slot-occupancy.repository.ts`, `booking/offer-stretch.service.ts` (new), `booking/programme-requests.service.ts` (the reopen), `booking/time-requests.service.ts`, `booking/index.ts`, `catalog/slots.repository.ts`, `catalog/catalog-use.port.ts`, `catalog/makeup-times.service.ts`, `catalog/index.ts`.
  > **Decision under T048 (2026-12-15, the owner's answers, typed in the R4 review session): the changes of times too.** A time shorter than the sessions is taken in a swap or an added time only when the minutes after it are free, at the proposal and again at the acceptance, and they are held with it (FR-774 and FR-780 as amended). «أ: يقف في الاتنين»: the switch off stops the stretch in the offer and in the requests; what was stretched stays, and a request already open may still be accepted.
  > **Done, lane A's part (the box stays open).** The server (the offer, the requests, the reopen, the occupancy, the make-up times and the weekly times' save), `offer_stretch_enabled` with its switch, `OfferForm` (the three lengths, each time's line, the swap sheet) and the administrator's panel. Specs: `tests/db-integrity/offer-stretch.spec.ts`, `stretched-times-occupancy.spec.ts`, `time-requests.spec.ts`, the modules', the form's and the panel's. **Left for lane C:** the student's offer (`ProgrammePanel.tsx`): its stretched times from `offer.times` and «امتدّ موعداك من نصف ساعة إلى ساعة كما اتفقتما في التقييم.». (R4 lane A, 2026-12-15)
  > **Done, lane A's second run: the owner's answers 3 and 7 of 2026-12-15.** The swap sheet as its frame: a press selects, «تبديل إلى {اليوم} {الوقت}» swaps and is off until a time is selected, and the line under the list says what is not there; closing the sheet swaps nothing, «تراجع» stays. The frame names the day of the student's one other time; with none the clause is left out, with more it says «ولا موعد في أيام مواعيد الطالب الأخرى». `OfferForm` shows no months where the rest does not split (`006:` T051, `programmeSplitsByMonth`), and its months are the student's payment: 8,500 EGP over 36 is 8 months of 944.48, then 944.16. Specs: `offer-form.spec.tsx`, `panel.spec.tsx`. (R4 lane A, 2026-12-15)
  > **Done, the student's offer (T048 complete).** `ProgrammePanel.tsx`: while `offer.times` holds a stretched time, «مواعيدك الأسبوعية» lists every weekly time, a stretched one with its new end (23:30 for 45 minutes ends at 00:15), over «امتدّ موعداك من نصف ساعة إلى ساعة كما اتفقتما في التقييم.»: one time «موعدك», three or more «مواعيدك»; the earlier length left out when the times had different ones, and «كما اتفقتما في التقييم» when no assessment came first. The price is the offer's own for the length: 40 sessions at 300 EGP are 12,000, less 500 paid is 11,500 EGP, the checkout's sum (`shareLeft`). No time stretched, or an older server: the offer as before. Spec: `features/student/programme/offer-times.spec.tsx`. (R4 lane C, 2026-12-15)
  > **Done, the student's other programmes (the owner's answer 9, typed 2026-12-15).** A swap, an added time or a next-month time is refused `SLOT_TAKEN` (line `sessions_overlap`) when it meets a weekly time of another active programme of the student, both lessons read at full length, in weeks not generated yet too (FR-BOOK-5; U-1): not offered, refused at the send, and again at the acceptance. Before it, such a request was accepted and the other programme's next month, once paid, made no session and opened a `slot_unavailable` case. The read is the offer's (`offerBusyTimesOf`), the request's own enrollment left out; a request that moves no session is checked on its time's next occurrence. No new lock: two acceptances at once in two programmes of one student wait on his `users` row. A time is refused while the other programme is open, after its last session too, as booking does. Files: `booking/time-requests.service.ts`, `booking/programmes.service.ts`; `tests/db-integrity/time-requests-other-programmes.spec.ts`. (R4 lane B, 2026-12-15)
  > **Follow-ups under T048 (not built; the owner's word of 2026-12-15 to record them).** (1) **Before launch:** a paid programme month whose generation is refused (`slot_unavailable`, `generation_refused`) tells the student that the month he paid for has no sessions yet; today nothing does. (2) **Before launch:** the administrator can generate that month again from its case once the time is free, instead of only settling it by hand; until then no later month of the programme falls due. (3) A weekly time or a make-up time is refused `SLOT_OVERLAP` when it meets the own minutes of a deactivated weekly time still in use (`slotInUse`), on create, on a move and on reactivation. One info line of ids and the reason `overlaps_time_in_use`. Files: `catalog/slots.service.ts` (`#refuseOverlap`), `catalog/makeup-times.service.ts` (`create`; its `use` gains `slotInUse`), their specs and one database case: a deactivated time of a monthly programme with no session generated ahead. No migration. For the owner when it is taken: a teacher who deactivates a booked time can then no longer publish another over it until it is released, so the refusal needs clear words (MSA). (R4 lane B, 2026-12-15) *(2026-12-17: scheduled in batch A1.)*
  > **Done: (1) and (2) (A1, 2026-12-17).** (1) `programme.get` answers the student alone `paidMonthsWithoutSessions`, each paid month whose sessions were refused, until its case is settled; its words are batch B's, and a push would need a new kind. (2) `cases.resolve` takes `generateMonths`: the sessions are written by the confirm job's own steps under its own locks, the first this transaction takes (`createUngeneratedMonths`, `jobs/confirm-enrollment.ts`), and the case closes with them. Refused `time_still_taken`, `party_suspended` or `no_month_to_generate`, writing nothing. `cases.get` names the months. `main.ts` hands the steps in (the integration). And a month of 0 at a 100 % discount is answered to the student, with the teacher's share beside it (`price-quotes.spec.ts`). Specs: `paid-month-generated.spec.ts`; five mutants. (lane B)
  > **Follow-up under T048 (not built; PR #175 r1, 2026-12-15).** The offer form's `swapLede`, `swapHidden` and `stretchNote` (`weeklyTimes.offer`, `ar.json`) say «الطالب» to a female teacher too, whose student is female; they should follow the gender, with T049's `notesHidden`.
- [x] T049 The assessment notes kept per pair, edited at any time, and the hints (SRS DEC-140, DEC-130; FR-794 to FR-796, FR-798 as amended, FR-801 new; the notes items 2 (the hint), 50ف, 50ق; the owner's decisions of 2026-12-11 and 2026-12-12).
  - **What is built.** The notes move from each offer to the student–teacher pair on a track (a migration copying each pair's latest offer's notes; the offer keeps its copy as sent); `programme.notes.update` for the teacher at any time, 1 to 1,000 characters, not blank, audit-logged with the old and new text; the student's and the teacher's «تفاصيل الاشتراك» show «ملاحظات التقييم» with «آخر تعديل {التاريخ}», the teacher's with «تعديل الملاحظات»; a new offer to the same pair on the same track prefills them with «من اشتراككما السابق. عدّلها إن تغيّر شيء.»; the hints as FR-794 as amended; «مسار الحفظ» in every line of this task.
  - **Files.** `apps/api/src/modules/booking/programmes.service.ts` and its repository, a migration, `packages/contracts/src/programme.ts`; mobile `features/teacher/programme/components/OfferForm.tsx`, `TeacherProgrammePanel.tsx`, `features/teacher/students/screens/TeacherEnrollment.tsx`, `features/student/enrollments/screens/EnrollmentDetail.tsx`; `apps/mobile/src/i18n/ar.json` (`notesHintIjazah`, `notesHintRecitation`); the panel's programme page; `tests/adversarial`.
  - **Acceptance (red first).** An edit of 1,001 characters refused and a blank one refused; the student's update refused; the notes read by the pair only, never across pairs or the other track; the prefill on an offer booked again; the audit row with both texts.
  - **Settings.** None (1,000 is FR-794's cap). **Switch.** None: a text the teacher already writes.
  - **The administrator.** Every edit on the programme's panel with its old and new text and time; he may hide a note that breaks the rules through the report path as today.
  - **Strings (MSA).** «ملاحظات التقييم»، «آخر تعديل {التاريخ}»، «تعديل الملاحظات»، «{n} من 1000 حرف»، «حفظ»، «يراها الطالب ولا يعدّلها، وتبقى بينكما إن اشترك معك مرة أخرى.»، «يكتبها الشيخ ويحدّثها متى شاء.»، «من اشتراككما السابق. عدّلها إن تغيّر شيء.»، and the two hints of FR-794 as amended. Frames: «تعديل ملاحظات التقييم», «اشتراك الطالب», «تفاصيل الاشتراك», «كتابة العرض بعد التقييم · الإجازة», «كتابة العرض · الحفظ», «كتابة العرض: طالب اشترك معك قبل ذلك».
  - Batch R4 (the redesign, R0's split in four).
  > **Decision under T049 (2026-12-15, the owner's «أ», typed in the R4 review session): the administrator's hide is built here.** «he may hide a note that breaks the rules through the report path as today» named a path that holds no such move (a report's decision hides nothing), so the hide is two procedures of the programme's panel, `programmes.hideNotes` and `programmes.showNotes`, each with a reason and audited. While hidden the student reads the text nowhere, the copy in the offer sent with it and the three deprecated fields included; the teacher is told, without the reason; another text from him shows at once; the same text sent again stays hidden; a hidden text prefills no offer. The spec: FR-795, FR-796 and FR-801 as amended that day; SRS DEC-140's note; ERD changelog row 118, §15 rules 109 to 111.
  > **Decision under T049 (2026-12-15): two tables, not a column.** `assessment_notes` (one row per student, teacher and track) and `assessment_note_edits` (each change with both texts). An edit by the teacher is «audit-logged» in the second table, not in `audit_logs`, which records administrators' actions (R-API-12) and keeps no second copy of a text.
  > **Done, lane A's part (the box stays open).** The notes live with the pair on each track (`20261215100000_assessment_notes_pair`, copied from each pair's latest offer); every offer writes them and opens prefilled with them; `programme.notes.update` edits them in any state of the programme; `programme.get` answers them to both parties; the administrator's panel lists them with every edit and hides or shows them; the two hints end with the amount per session; `OfferForm` says where its text comes from, or that the administration hid it. Specs: `tests/seed/assessment-notes-pair-migration.spec.ts`, `tests/db-integrity/assessment-notes-pair.spec.ts`, `tests/adversarial/assessment-notes.spec.ts`, the module's and the panel's. **Left for lane C:** «ملاحظات التقييم» with «تعديل الملاحظات» on both parties' «تفاصيل الاشتراك» (`TeacherProgrammePanel.tsx`, `TeacherEnrollment.tsx`, `EnrollmentDetail.tsx`), `notesHidden` handed to `OfferForm`, and the student's offer without its notes while `notesWithheld`. (R4 lane A, 2026-12-15)
  > **Done, lane A's second run: the owner's answer 4 of 2026-12-15.** The administrator's log names `programme.notes_hidden` «إخفاء ملاحظات التقييم عن الطالب» and `programme.notes_shown` «إظهار ملاحظات التقييم للطالب» (`apps/admin/src/pages/audit/actions.ts`). Spec: `audit.spec.tsx`. (R4 lane A, 2026-12-15)
  > **Done, the two parties' screens (T049 complete).** The teacher (`TeacherProgrammePanel.tsx`, which `TeacherEnrollment.tsx` already draws, so that file is unchanged): «ملاحظات التقييم» under the programme's card in any state, with «آخر تعديل», who reads it, and «تعديل الملاحظات», whose sheet takes 1 to 1,000 characters, not blank, and saves through `programme.notes.update` (`updateNotes` in `features/teacher/programme/api.ts`, the owner's item 14). Hidden by the administration, it says so without the reason and another text may be written. While the offer form is open the notes are written there only (`notesHidden` handed to it), and the sent offer leaves out its copy while it is the same text. The student (`EnrollmentDetail.tsx`): the text, «آخر تعديل» and who writes it, no edit; no section when there is none or it is hidden, nor while the offer on the page shows the same text; the offer draws no notes while `notesWithheld`. Specs: `features/teacher/programme/assessment-notes.spec.tsx`, `features/student/enrollments/assessment-notes.spec.tsx`, `offer-times.spec.tsx`. (R4 lane C, 2026-12-15)
  > **Follow-ups under T049 (not built; the owner's word of 2026-12-15 to record them).** (1) An administrator can show again a notes text hidden before the teacher wrote a new one. Today the new text clears the hide from the notes, the earlier text stays withheld in the edits and in the old offer's copy, and `programmes.showNotes` has nothing to undo. Show takes the edit's id, clears that edit's hide and the matching copy's, and writes its audit row. Files: `booking/programme-requests.service.ts` (the notes' hide), `booking/programmes.repository.ts`, the contract of `programmes.showNotes`, the panel's notes section. (2) `programmes.get` answers the latest edits of a pair's notes only, newest first, `admin_list_page_size` of them with a cursor, and the panel loads the rest on request. Today `notes.edits` answers every edit with both texts, and a teacher may edit at any time, so the answer grows without a bound. Files: `booking/programmes.repository.ts` (`notesEditsOf`), `booking/programmes.service.ts`, the contract of `programmes.get`, the panel's notes section. (R4 lane B, 2026-12-15)
  > **Follow-up under T049 (not built; R4's integration, 2026-12-15).** The teacher's line on hidden notes, `notesHidden` in `ar.json`, says «عن الطالب» to a female teacher too, whose student is female; it should follow the gender as the neighbouring lines do.
  > **Follow-up under T049 (not built; PR #175 r1, 2026-12-15).** The administrator's hide acts on the pair's text as it stands (FR-801). An offer sent with a text that breaks the rules keeps showing it to the student, until it is paid or lapses, once the teacher has written another: let the hide take an edit's id, with follow-up (1) above.
- [x] T050 The programme's screens in the new look, and the offer's «دفعت في التقييم» line (SRS DEC-134; FR-713's and FR-761's screens unchanged in rule; the notes items 44, 50ب5 (screens, offer), 50غ (the programme's frames); the owner's decisions of 2026-12-10 to 2026-12-12).
  - **The code check.** The offer (`apps/mobile/src/features/student/programme/components/ProgrammePanel.tsx`, `OfferPart` `:266-360`) draws the rows sessions, months, pay-by and the total (`:300-316`), and uses `assessmentPaid` (`programme.assessmentPaid_piasters`, `:202`) only inside the months' split (`MonthsSplit`'s `rest_piasters`, `:329-338`): the deduction is never shown as a line. Built: a line «دفعت في التقييم − {المبلغ}» before the total and the total after it, from the served `assessmentPaid_piasters` (no server change); on the recitation track «هذا الشهر الأول، ويتجدد كل شهر بسعره وقتها.». The display part (R2): the offer, the pay-by, the monthly instalments and the paid-days lines in the new look from data already served. The new frames: the free and the paid assessment booked, its postponement once, «لم تتم» and its redo request, the offer expired, the recitation renewal, the monthly payment, the card change, the auto-renewal stopped, «متوقف حتى الدفع»; the teacher's late student, stop request and «الطلب عند الإدارة».
  - **Files.** Mobile `features/student/programme/components/ProgrammePanel.tsx`, `PayReminder.tsx`, `AssessmentEnd.tsx`, `ProgrammePackage.tsx`, `features/teacher/programme/components/TeacherProgrammePanel.tsx`, `StopRequest.tsx`; *(added 2026-12-15, the owner's Q1 (أ) on R4's conflict check, «أ في الاتنين»)* `features/shared/assessment/components/AssessmentPanel.tsx` («تأجيل حلقة التقييم», «حلقة التقييم لم تتم: طلب إعادتها») and `features/student/enrollments/components/NextMonthSection.tsx` («تجديد اشتراك مسار الحفظ»); `apps/mobile/src/i18n/ar.json`, `en.json`.
  - **Acceptance (red first).** The line with a paid assessment and none with a free one; the total after it equals the checkout's; the recitation line on the recitation track only; each frame's state.
  - **Settings.** None. **Switch.** None.
  - **The administrator.** Nothing new.
  - **Strings (MSA).** «دفعت في التقييم»، «هذا الشهر الأول، ويتجدد كل شهر بسعره وقتها.». Frames: «عرض الشيخ بعد التقييم · الإجازة», «عرض الشيخ بعد التقييم · الحفظ», «عرض الشيخ · الدفع شهريًا», «حجز حلقة التقييم مجانًا», «تم حجز حلقة التقييم», «تأجيل حلقة التقييم», «حلقة التقييم لم تتم: طلب إعادتها», «انتهت مهلة دفع العرض», «تجديد اشتراك مسار الحفظ», «برنامج الإجازة: الدفع الشهري», «برنامج الإجازة: أيام الدفع», «برنامج الإجازة: تغيير البطاقة», «برنامج الإجازة: إيقاف التجديد التلقائي», «برنامج الإجازة: متوقف حتى الدفع», «برنامج الإجازة: الطالب متأخر», «برنامج الإجازة: طلب الإيقاف», «برنامج الإجازة: الطلب عند الإدارة», «الرئيسية: طالبة مع معلمة» (the «المعلمة» sample).
  - Batch R4 (the redesign, R0's split in four; the display part in R2).
  > **Decision under T050: the exact R2 list (the owner's Q2 (أ) of 2026-12-13 on R2's conflict check, «أ في التلاتة»; the code check at `8a7f4136`).** R2 draws, in T050's files only, the frames whose state develop already has, from data already served (`programme.get`, `packages/contracts/src/programme.ts:199-300`), with no server change; every other frame stays in R4 with the rest of T050. The checkout charges the offer's total less the assessment as paid (`apps/api/src/modules/payments/checkout.service.ts:56`, `:194`), so the line's total is that rest.
  > - **R2, the student (`ProgrammePanel.tsx`, `PayReminder.tsx`, `AssessmentEnd.tsx`, `ProgrammePackage.tsx`):**
  >   - «عرض الشيخ بعد التقييم · الإجازة»: state `offered`, `monthCount` set: the teacher's notes, the sessions, the months and their split (`MonthsSplit`), the pay-by, then «دفعت في التقييم − {المبلغ}» when `assessmentPaid_piasters` > 0 and the total after it (the offer's total less that amount); no line when it is 0 (free, or none) or null (unknown: the total as today).
  >   - «عرض الشيخ بعد التقييم · الحفظ»: state `offered`, `monthCount` null (a recitation offer, in full only, 006:T030): the same rows and the line, then «هذا الشهر الأول، ويتجدد كل شهر بسعره وقتها.», on this track only.
  >   - «تم حجز حلقة التقييم»: state `awaiting_offer`: the card with its badge, as served.
  >   - «حجز حلقة التقييم مجانًا»: the profile's programme package (`ProgrammePackage.tsx`) with the free assessment's mark (`assessmentPrice_piasters` 0) or its fee; the booking sheet itself is `003:` T141's, also in R2.
  >   - «برنامج الإجازة: الدفع الشهري»: state `active`, `monthCount` set: the months paid of the count, the next due, «جدّد الآن» / «ادفع الآن» as `gates.ts` offers them, the charge-pending and payee-pending lines.
  >   - «برنامج الإجازة: أيام الدفع»: the pay-by reminder (`PayReminder.tsx`, from `payReminderFrom`) and the next due line.
  >   - «برنامج الإجازة: إيقاف التجديد التلقائي»: the card's line (brand, last four) and the off button behind its dialog (`AutoRenewRow`).
  >   - «برنامج الإجازة: متوقف حتى الدفع»: state `paused`: the paused-since line, and the teacher-unavailable line where served.
  >   - The refund request after the teacher's second absence (`AssessmentEnd.tsx`, while `refundRequestOpen`), in the new look; it has no frame of its own in the list.
  >   - The existing choice in full or monthly and its one consent tick, restyled only; the frame «عرض الشيخ · الدفع شهريًا» is R4's (below).
  > - **R2, the teacher (`TeacherProgrammePanel.tsx`, `StopRequest.tsx`):**
  >   - «برنامج الإجازة: الطالب متأخر»: state `paused`, the late-since line (`lateSince`).
  >   - «برنامج الإجازة: طلب الإيقاف»: the stop button from `stopRequestFrom`, its sheet and reason.
  >   - «برنامج الإجازة: الطلب عند الإدارة»: the open stop request's line (`stopRequestOpen`), and the offer with the administration while `payBlocked` (FR-706b).
  >   - The sent offer, its months paid and next due, in the new look.
  > - **R4, with the rest of T050:**
  >   - «عرض الشيخ · الدفع شهريًا» and «برنامج الإجازة: تغيير البطاقة»: their frames carry the consent in two ticks, which is T051's (SRS DEC-145).
  >   - «انتهت مهلة دفع العرض»: `programme.get` serves no reason a `closed` programme closed for, so an expired offer cannot be told from a declined one without a server change.
  >   - «تأجيل حلقة التقييم» and «حلقة التقييم لم تتم: طلب إعادتها»: drawn by `features/shared/assessment/components/AssessmentPanel.tsx` (the session screen), which is not among T050's files; the redo is the sessions' requests (`004:` T090–T095, R3).
  >   - «تجديد اشتراك مسار الحفظ»: drawn by `features/student/enrollments/components/NextMonthSection.tsx`, not among T050's files, and its opening moves with T047 (R4).
  >   - «الرئيسية: طالبة مع معلمة»: the home is `003:` T137's (R3).
  > **Done, the R2 part only (the box stays open for R4).** `OfferPart` (`features/student/programme/components/ProgrammePanel.tsx`) now draws «دفعت في التقييم − {المبلغ}» before the total when `assessmentPaid_piasters` > 0. The total after it is the rest the checkout charges, `packages/money`'s `shareLeft(total, [], paid)` (`checkout.service.ts:206`). With 0 or null there is no line and the total is the one served. A recitation offer (`monthCount` null) says «هذا الشهر الأول، ويتجدد كل شهر بسعره وقتها.» under its rows; an ijazah offer says nothing of it. The other R2 items are rebuilt to their frames' layout, below (the owner's second review). No server change. Spec: `features/student/programme/offer-paid-line.spec.tsx` (five cases, both languages), red first: the two lines against the old panel, and the three "none" cases under the mutants m11 (the guard dropped) and m12 (the line on every offer) (R2 lane B, 2026-12-13).
  > **Decision under T050: the R2 frames' layout (the owner's second review of 2026-12-13, `redesign-build/r2/owner-questions.md`, «The owner's answers»).** He asked for the decisions to be reviewed again («راجع القرارات تاني كلها وشوف لو في حاجة افضل»), and to the review's third change, the R2 items rebuilt to their frames' layout (sections and rows) inside the existing panels from served data only, a row with no served data dropped and reported, he answered «موافق على التلاتة». «سعر الحلقة» is served: `offer.sessionPrice_piasters`, and the total is that price times the count exactly (FR-BOOK-14, `packages/money`'s `programmeOfferAmounts`).
  > - **Dropped, no served data or a rule against it:** the weekly times as a list in the offer (the details page draws them, `EnrollmentTimes`; only the swaps sit under «مواعيدك الأسبوعية»); «عدد الحلقات»'s «4 لكل موعد في الشهر» (exact only when the count is 4 per time); the monthly surcharge hint (R4, not served); «تم حجز حلقة التقييم»'s teacher, assessment time and weekly time rows (drawn elsewhere on the details page); the free fee struck through (`Text` has no strike); «تغيير البطاقة متاح في الأيام التي تسبق الدفع» and the renewal's caption (both against `gates.ts`); the month's ordinal («الشهر الثالث» becomes «الشهر التالي»); the student's name in the teacher's banner («الطالب»); «برنامج الإجازة: الدفع الشهري»'s charge row «يُخصم {date}» and «إيقاف التجديد التلقائي»'s caption «يُخصم … تلقائيًا», dropped by the owner's later word of 2026-12-13 under T051 (no charge line on the subscription card; the student knows the amount from the subscription): the renewal's state is the frame's «البطاقة المحفوظة •••• {last4}» row and, over «إيقاف التجديد التلقائي», the line «التجديد التلقائي مفعّل على بطاقة {brand} المنتهية بـ {last4}.» as before (corrected in PR #173 r1 Major 3: the owner dropped only the charge line, and T051 keeps the renewal's state «as today»), and «إيقاف التجديد التلقائي» keeps its button, its words and its confirmation as before, T051's to restyle.
  > - **Kept over the frame:** the teacher's next due while paused (FR-726: the teacher sees the next month due), which the frame hides.
  > - **Unchanged:** `PayReminder` and `AssessmentEnd` (no frame of their own).
  > **Done, the R2 frames (the box stays open for R4).** The student's `ProgrammePanel`: the offer as «ملاحظات التقييم», then «مواعيدك الأسبوعية» with the swaps, the rows «مدة الحلقة», «عدد الحلقات», «سعر الحلقة», «دفعت في التقييم» (above 0) and «الإجمالي», the recitation line, the «طريقة الدفع» field (the hint on in full; the months and the consent on monthly), the deadline line, «ادفع {المبلغ}» (the rest in full, or the first month, `programmeMonthAmount`) and «رفض العرض» behind its sheet; `awaiting_offer` says when the offer comes; the running programme's «الدفع الشهري» rows (the months paid, the next month due or due since, the saved card) with the renewal line «التجديد التلقائي مفعّل على بطاقة …» (restored in PR #173 r1 Major 3), «إيقاف التجديد التلقائي» and its dialog as before (no charge line, T051); the paused banner since its date. `ProgrammePackage`: «مجانًا» beside the fee. The teacher's `TeacherProgrammePanel`: the late banner since its date, «الدفع الشهري» rows, the sent offer's rows; `StopRequest`: the date it opens before `stopRequestFrom`, the button after it, and a row with «بانتظار قرار الإدارة» once sent or open. Old keys no longer drawn removed from `ar.json` and `en.json`. Specs: `features/student/programme/frames.spec.tsx` (11 cases) and `features/teacher/programme/frames.spec.tsx` (5 cases), both languages, red first against the old panels, and the mutants m14 (decline without `onCancel`), m15 (the deadline while the administration decides), m16 (the teacher's next due hidden while paused) and m17 (the stop button before its instant); `panel.spec.tsx` (both sides) and `profile-booking.spec.tsx` follow the new rows under rule d (R2 lane B, 2026-12-13).
  > **Note for R4 under T050 (R3's documents commit, 2026-12-14; the R2 reviewer's finding of 2026-12-13, `ejazah-tools\redesign-build\plan.md` «R2 start»).** Two files draw T050's frames and are not among its files: `apps/mobile/src/features/shared/assessment/components/AssessmentPanel.tsx` draws «تأجيل حلقة التقييم» and «حلقة التقييم لم تتم: طلب إعادتها», and `apps/mobile/src/features/student/enrollments/components/NextMonthSection.tsx` draws «تجديد اشتراك مسار الحفظ». R4's first commit adds them to T050's files, or names the task that draws them.
  > **Decision under T050 (R4's documents commit, 2026-12-15; the owner's Q1 (أ) of 2026-12-15, «أ في الاتنين», typed in the R4 review session; `ejazah-tools\redesign-build\r4\conflict-check.md`).** Both files join T050's files above, and T050 draws their three frames; the opening instant `NextMonthSection.tsx` shows is served, and moves with T047.
  > **Done, the programme's remaining frames (the box stays open: the consent's ticks are T051's, the expired offer's other cases and the parts below wait).** `AssessmentPanel.tsx`: «تأجيل حلقة التقييم» opens with whose assessment it is and its time (both zones when they differ), that the new time comes from the teacher's make-up times, once per party, «السبب» with who reads it, and «تأجيل الحلقة»; the other party's request is «إعادة حلقة التقييم»: who says the assessment of which day was not held, the reason, what agreeing records and until when, «موافق، تُعاد الحلقة» and «رفض، الحلقة تمّت». `NextMonthSection.tsx`: «تجديد الاشتراك» with «مواعيدك الأسبوعية» as a list, how to add or swap a time while a request can be sent, and rows in place of the one price line («هذا الشهر», «سعر الحلقة», «الشهر القادم»: 12 sessions at 100 EGP read 1,200 EGP); the removal stays the quiet link (FR-779). `ProgrammePanel.tsx`: on «شهريًا», «الإجمالي بالأقساط» over the number of months, the rest the checkout charges (10,000 less 500 paid is 9,500, ten months of 950 EGP); «تغيير البطاقة» opens a sheet with what the new card pays and replaces, the one existing consent and «المتابعة إلى الدفع»; a programme closed `offer_lapsed` after a paid assessment says «انتهت مهلة الدفع», read from `checkout.status`'s `cancellationReason` (no server change). The lines of these files that name the teacher to a student say «الشيخ» or «المعلمة» by the student's gender, `AssessmentEnd.tsx`'s refusal among them.
  > - **Dropped, no served data or a rule against it:** choosing the new time, the 12 hours and «والإدارة» in the postponement's sheet (FR-755 offers the times after it; the notice is not served; the panel shows no postponement reason); «موعدها الجديد» in the request (the make-up is offered once agreed, FR-756); the month's end date, the checkboxes always on and «ادفع» in the renewal (no date served; FR-779; the renewal is paid as an enrollment of its own); the instalments' surcharge (DEC-117 and DEC-122 charge none); «72 ساعة» (a setting, so the served deadline instead) and «احجز من جديد» in the expired offer.
  > - **Specs:** `features/shared/assessment/assessment-frames.spec.tsx`, `features/student/enrollments/next-month-frame.spec.tsx` and `features/student/programme/frames-rest.spec.tsx` (41 cases, both languages), red first against the old screens (37), the "not shown" cases under mutants; `assessment-panel`, `assessment-end`, `panel` and `time-requests` specs follow under rule d (R4 lane C, 2026-12-15).
  > **Done, the last parts (T050 complete; the consent's two ticks are T051's).** Three lines above are replaced: the lapsed offer no longer reads `checkout.status`, and the month's end date and «احجز من جديد» are no longer dropped. `programme.get` answers the student an optional `offerLapsed: { bookAgainOpen }` on a programme closed because its offer was not paid in time, and nothing for any other reason, nor to the teacher; `bookAgainOpen` is T052's one rule (`bookAgainOpenAmong`), with the caller's gender from the router (the owner's item 13). So «انتهت مهلة الدفع» shows after a paid, a free and no assessment, the fee's row only above 0, and «احجز من جديد» opens the teacher's page while booking is open. «تجديد الاشتراك» says «ينتهي شهرك مع الشيخ {date}.» («انتهى» once passed) from the served `monthEndsAt`, in the student's zone; an older server sends none, so no line. Specs: `programmes-reads.service.spec.ts`, `programmes.router.spec.ts`, `packages/contracts/src/programme-read-fields.spec.ts`, `tests/adversarial/enrollments-book-again.spec.ts` (eight other reasons), `frames-rest.spec.tsx`, `next-month-frame.spec.tsx`. (R4 lane C, 2026-12-15)
  > **Follow-up under T050 (not built; the owner's word of 2026-12-15 to record it).** The offer's weekly times, and the swap's lines, are in the teacher's zone with no label, so a student in another zone reads the teacher's hours as his own. `ProgrammePanel.tsx`. (R4 lane C's item 4; recorded by lane B, 2026-12-15)
  > **2026-12-19, amended by `002:T247` (batch DC-A; SRS DEC-118 as amended 2026-12-19; the owner's round 2, 2 and 3).** The «Dropped» line above no longer holds for «تأجيل حلقة التقييم» and «حلقة التقييم لم تتم: طلب إعادتها»: the server now serves the new time (`sessions.assessmentPostponeOptions`, and `sessions.postpone`'s `makeupTimeId` / `localDate`, the postponement and its make-up one request), so the sheet picks it and «تأجيل الحلقة» waits for a pick; the redo's new time is recorded under `002:T247` (its storage needs a migration, not in DC-A). The screens are T247's, its screens' lane.
- [x] T051 The automatic renewal's consent in two ticks (SRS DEC-145; FR-713 as amended; the notes item 50ب8; the owner's decision of 2026-12-12 and his word of 2026-12-13 dropping the card's charge line).
  - **What is built.** At the first monthly checkout with the card saved, two separate ticks, both required before «ادفع»: the first with the amount, every 4 weeks (DEC-122's month), the card about to be used, how to stop and the support address, with no first or last charge date (the owner's answers of 2026-12-13 to R0's second conflict check, R10-2), the second the Terms and the privacy policy; the checkout (`packages/contracts/src/programme.ts`, `saveCard` `:410`, `:417`) records each tick's text version and time with the order. The subscription card is unchanged: no charge line (the owner's word of 2026-12-13: no charge line on the card, since the student knows the amount from the subscription; the card keeps the automatic renewal's state and the small «إيقاف» with its confirmation, as today), «إيقاف» opening `programme.autoRenewOff` as today.
  - **Files.** `packages/contracts/src/programme.ts`, `checkout.ts` (additive); `apps/api/src/modules/payments/checkout.service.ts`, `automatic-charge.ts`; mobile: the checkout screen; `ar.json`, `en.json`.
  - **Acceptance (red first).** Pay refused with one tick; the order holds both ticks' versions; the card draws no charge line; «إيقاف» stops the next charge and deletes the card as today.
  - **Settings.** None. **Switch.** None: the consent required by the automatic charge.
  - **The administrator.** The order's page shows both consents with their text version and time.
  - **Strings (MSA).** «أوافق على خصم {المبلغ} جنيه تلقائيًا كل 4 أسابيع من البطاقة التي ستدفع بها الآن. يمكنني إيقاف التجديد التلقائي في أي وقت قبل موعد الخصم بزر «إيقاف التجديد التلقائي» في كارت الاشتراك، فلا يُخصم الشهر التالي وتُحذف البطاقة المحفوظة. للمساعدة: support@ijazahapp.com» (R10-1, R10-2; final; *corrected 2026-12-15, the owner's «موافق على الكل»: the button by its own label, where the text said «إيقاف»; the version stays the first*)، «أوافق على الشروط والأحكام وسياسة الخصوصية.»، «اختر الموافقتين معًا لحفظ البطاقة، أو اتركهما لدفع هذا الشهر فقط.» (by «ادفع» with one tick; 2026-12-15). Frames: «برنامج الإجازة: الدفع الشهري», «برنامج الإجازة: إيقاف التجديد التلقائي».
  - Batch R4 (the redesign, R0's split in four).
  > **Done.** `programme.pay` and `programme.renew` take `consents` beside `saveCard` (additive): the first tick with its text's version (`AUTO_RENEW_CONSENT_VERSION`) and the amount read, the second with the Terms' version. The card is saved with both only; neither pays the month by hand as before (FR-713). Refused, with no order row and no gateway call: `consent_required` (one tick, or `saveCard` without both), `consent_not_asked` (both with `saveCard: false`, or the card where no later month follows: a payment in full, the last month, a programme of one month), `consent_outdated` (a text never published, Terms other than `terms_version`, or an amount the order does not charge). The order keeps both versions and their instant (`payments`, ERD changelog row 119); an automatic charge records none.
  > - **The Terms in force:** `terms_version` as `acceptTerms` and the sign-up read it (002:T205): a raised version is the one asked from its raise on, before and after its effective day.
  > - **Phone:** `AutoRenewConsent.tsx` draws both ticks on «شهريًا» and in «تغيير البطاقة», with what this payment charges; one alone keeps the button off, and on «شهريًا» a line says why; on the last month «تغيير البطاقة» is not offered, and an offer of one month draws no ticks (`laterMonthFollows`, the server's rule too); no tick while the amount or the Terms' version is unknown. The subscription's card, «إيقاف» and `automatic-charge.ts` are unchanged, and `checkout.ts` needed nothing.
  > - **Administrator:** the order's page shows both ticks with their version and time and, on an automatic charge, the order they were given on.
  > - **The months (the owner, 2026-12-15, «موافق على الكل»):** `programmeMonthAmount` rounds a session up, so no month is above month 1 (FR-748, DEC-117). Where the last month would be nothing or less (`programmeSplitsByMonth`: rests up to 384.16 EGP, under 1.96 a session) the programme is paid in full only: the phone draws no «شهريًا», the server answers `in_full_only`.
  > - **Follow-ups:** the teacher's offer form (`OfferForm.tsx`) threw on such a rest; fixed in lane A's second run (2026-12-15, the owner's answer 7): no months are shown and the total stays. A minimum price per session would close it at the source (R4 lane D, 2026-12-15).
  > **Follow-up under T051 (not built; the owner's word of 2026-12-15 to record it).** The last month's few piastres are not shown when the sessions divide evenly, on either screen: 8,500 EGP over 36 reads 9 months of 944.48, and the ninth is charged 944.16. Both screens agree and the student never pays more than he reads. `OfferForm.tsx` and `ProgrammePanel.tsx` together. (R4 lane A's second run; recorded by lane B, 2026-12-15)
  > **Follow-up under T051 (not built; PR #175 r1, 2026-12-15).** In «تغيير البطاقة», when the amount or the Terms' version cannot be read, the sheet draws no tick and «المتابعة إلى الدفع» stays off with no word why (`ChangeCardSheet`, `ProgrammePanel.tsx`): a line or a retry is missing.
- [x] T052 «احجز مجددًا مع الشيخ» under each ended subscription (SRS DEC-146; FR-761, FR-791, FR-793 as amended, FR-803 new; the notes item 50أ3; the owner's decision of 2026-12-11).
  - **What is built.** `enrollments.list`'s ended items (`apps/api/src/modules/booking/enrollment-lists.service.ts`, `book-again.service.ts`) carry whether booking again is open for that teacher and track (the track's switch, FR-761 or FR-791, the predicate, an active package on the track), read additively; each ended card of «اشتراكاتي ← المنتهية» shows «احجز مجددًا مع الشيخ» when it is, opening the teacher's page; the card still opens the details.
  - **Files.** `apps/api/src/modules/booking/enrollment-lists.service.ts`, `book-again.service.ts`; `packages/contracts/src/enrollments.ts`; mobile `features/student/enrollments/screens/EnrollmentsEnded.tsx`, `components/EnrollmentCard.tsx`, `app/(student)/enrollments/ended.tsx`; `tests/adversarial`.
  - **Acceptance (red first).** Shown with the switch on and an active package; hidden with the switch off, with no package on the track, and for a teacher no longer visible to the student; the tap opens the teacher's page.
  - **Settings.** None new. **Switch.** The tracks' existing book-again switches (`book_again_enabled`, `ijazah_book_again_enabled`) hide it.
  - **The administrator.** Nothing new; the switches as today.
  - **Strings (MSA).** «احجز مجددًا مع الشيخ». Frames: «اشتراكاتي المنتهية», «صفحة المعلم: احجز مجددًا».
  - Batch R4 (the redesign, R0's split in four).
  > **Files under T052 (the owner's «موافق على الكل», 2026-12-15).** Also approved: `apps/api/src/modules/booking/enrollments.router.ts` (the session's gender handed to the list) and `book-again.repository.ts` (one query for a page's teachers).
  > **Done.** `enrollments.list`'s ended items answer `bookAgainOpen`, by one exported rule, `bookAgainOpenAmong(tx, { userId, gender }, pairs, settings)` (`book-again.service.ts`, through `booking/index.ts`), asked once for the page: the track's switch on and its assessment fee set, the teacher visible to this student for a booking, an active programme package on the track, and an assessment held (FR-761, FR-791). One statement of each kind for the whole page. T050's «احجز من جديد» on a lapsed offer reads the same rule. The visibility asked is a booking's, so a teacher at «verification required» hides the button though the page still opens. The ended card shows «احجز مجددًا مع الشيخ», «المعلمة» to a female student, which opens the teacher's page; the card still opens the details. Specs: `book-again.service.spec.ts`, `enrollment-lists.service.spec.ts`, `enrollments.router.spec.ts`, `tests/adversarial/enrollments-book-again.spec.ts` (both genders), `features/student/enrollments/ended.spec.tsx` (R4 lane B, 2026-12-15).

### The country batch (the owner's decisions of 2026-11-30 and 2026-12-15; SRS §3.6.4, DEC-147 to DEC-153; ADR 0031)

The worked numbers are ADR 0031's: $5 a session, a $3 fee, 40 sessions, 4 a month; 50 EGP, 3.75 SAR and 0.307 KWD to the dollar. A string below is a proposal until the review passes it.

- [x] T053 Amounts in more than one currency: `packages/money`, the lint rules and the constitution (ADR 0031 D1, D2; FR-807, FR-811, FR-812).
  - **What is built.** `UsdCents`, `Money` (a currency and whole smallest units), the 20 countries' currencies with their decimals, price step and pay step, `CurrencyMismatchError`, the rate as a whole number × 10^8 read from text, and the pure rules: convert and round up, the discount, the total and the rest, the month and its last, the instalment fee, the share of the EGP received, the split, the platform's addition under its ceiling, a refund's proportion. `Piasters` and its functions keep their behaviour. The lint rules know the suffixes `_usd_cents` and `_minor` and refuse arithmetic on them outside the package.
  - **Files.** `packages/money/src/**`; `packages/config/eslint-plugin-ijazah` (the three money rules and their specs); `.specify/memory/constitution.md` (R-MONEY-1, R-MONEY-2; its version number at the integration's pass).
  - **Acceptance (red first).** Every number of ADR 0031 D2, D5, D6 and D7, to the smallest unit; two currencies in one operation throw; a float, an unsafe or a negative amount throws; IQD, LBP, YER, SYP and IRR give whole units, KWD, BHD, OMR and JOD tenths in a price; the old functions' specs unchanged.
  - **Settings.** None.
  - **Switch.** None new.
  - **The administrator.** Nothing new.
  - **Strings (MSA).** None.
  - Batch: country.
  > **Done.** R-MONEY-1 and R-MONEY-2 are amended (the owner's answer of 2026-12-15, ADR 0031's closed points). `packages/money/src/currency.ts` holds `UsdCents`, `Money` (`currency`, `amount_minor`), `RateE8`, the 20 countries' 20 currencies (Palestine ILS, Jordan JOD) and the pure rules; `months.ts` is the one division of a rest by months, shared with `programmeMonthAmount`, whose behaviour and specs are unchanged. Every number of ADR 0031 D2, D5, D6 and D7 is a case. The lint rules hold each kind of amount to its own suffix, and refuse one under another's.
  > - The platform's addition by months: the first nine of ten are 344.74 EGP and the last 344.84, adding up to 3,447.50.
  > - **For T054:** `scripts/schema-check.ts`' `piasters-type` reads `_piasters` columns only; `_usd_cents`, `_minor` and `_e8` need the same check. The file is not among T054's: it waits for approval.
  > - Specs: `packages/money/src/currency.spec.ts`, and cases in the three rules' specs; red first; 11 mutants killed. (The country batch, 2026-12-15)
- [x] T054 The schema, the settings and the contracts' shape (ERD §7.1, rules 113 to 121, changelog rows 120 to 126).
  - **What is built.** One migration, `20261216100000_country_pricing`: the six tables with the 20 countries and Egypt's 50 %, the columns of rows 124 and 125, and the checks. Existing orders take `charged_minor` = `gross_piasters`, `refunded_minor` = `refunded_piasters` and `teacher_share_minor` = `teacher_share_piasters`; every package with EGP prices is deactivated (ERD row 124). The settings' new keys and the two replaced. The shared contract shape of an amount (`currency`, `amount_minor`, T053's `Money`; additive). The new module's folder and its tables' ownership.
  - **Files.** `prisma/schema/*.prisma`, `prisma/migrations/20261216100000_country_pricing`, `prisma/seed.ts`; `packages/config/module-tables.json`, `eslint.boundaries.js`; `apps/api/src/platform/settings/registry.ts`; `packages/contracts/src/pricing.ts` (new); `apps/api/src/modules/pricing/{index.ts,README.md}` (new); `tests/seed/*` and the migration specs; `docs/ERD.md` (the counts).
  - **Acceptance (red first).** Migrating from empty and from the base with orders in it: an old order of 950.00 EGP reads `charged_minor` 95,000 in EGP; each check refuses its bad row by name; 67 tables, 175 settings; the contract gate green against the base.
  - **Settings.** New: `assessment_price_usd_cents` and `recitation_assessment_price_usd_cents` (0, unset), `instalment_base_piasters` (300), `instalment_fee_factor_egypt` (3), `instalment_fee_factor_abroad` (5), `exchange_rate_stale_hours` (48), `exchange_rate_jump_percent` (20), `rate_limit_pricing_action` (10 per 60 s). Out of the registry: the two `_piasters` fees, their rows left unread. 169 → 175.
  - **Switch.** None new.
  - **The administrator.** Each new setting in the panel with its «i» text and its place.
  - **Strings (MSA).** None.
  - **Done** (2026-12-15).
    - Two keys are named by the house rules: `instalment_base_piasters` (R-MONEY-6 refuses a name that pairs «fee» with «piasters» outside payments) and `rate_limit_pricing_action`.
    - `payments_egp_charged`, a trigger, gives an EGP order inserted with no charge its gross, so the writers of before stand until T061.
    - Rule 120 admits an older paid order of 0 that has a gateway id: the test database held two, and a strict check would stop the migration there. T061 writes none.
    - Files past the list, on the owner's «موافق على الاتنين» (2026-12-15, the implementing session): `scripts/schema-check.ts`, `packages/contracts/src/{index,admin/settings}.ts`, the panel's `settings/words.ts` with its specs and both catalogues, `tests/lint-plugin/table-ownership.spec.ts`, `catalog/packages.service.ts`, `payments/{payments-monitor,share-release}.repository.ts`. Specs broken by the change: `tests/db-integrity/{harness,ijazah-programme.spec,free-assessment-schema.spec,schema-check.spec}.ts`.
    - Left to their tasks: the API still reads the two old fee keys, which a fresh database has no row for, until T058. The specs that plant an active programme package in EGP (`price_30_piasters` in `tests/db-integrity` and `tests/adversarial`) are refused by rule 121 until T058 moves them. The free offers' dialog shows no fee until T065 reads the dollar key. `payments-monitor.service.ts` would draw an unknown EGP as 0 until T062; no such order exists before T061.
  - Batch: country.
- [x] T055 The daily exchange rates (FR-809; DEC-149; ADR 0031 D8).
  - **What is built.** A port with the Frankfurter adapter and a stand-in, the default everywhere but production, and a daily job that stores one row per currency, holds a jump for an administrator, keeps the last rate on a failure, and alerts on a stale one. The administrator's acts: accept, refuse, set by hand with a reason, return to the source; each audited. The one read of «the rate in force».
  - **Files.** `apps/api/src/platform/ports/exchange-rate/**` (new), `apps/api/src/platform/config/env.schema.ts`, `apps/api/src/jobs/fetch-exchange-rates.ts` (new) with its queue entry, `apps/api/src/modules/pricing/rates.*`, `packages/contracts/src/admin/pricing.ts` (new), `apps/api/src/modules/admin/home.service.ts`.
  - **Acceptance (red first).** 50 → 55 EGP (10 %) applies, and 50 → 61 (22 %) waits with 50 still in force; a source down for 49 hours alerts once and prices go on at the last rate; a rate typed by hand survives the next fetch; a currency missing from the answer keeps its rate; a malformed or zero rate is refused; a job run twice stores once; the request carries currencies only. No real call in any spec.
  - **Settings.** Reads `exchange_rate_stale_hours`, `exchange_rate_jump_percent`.
  - **Switch.** None new.
  - **The administrator.** The rates, where each came from, what waits, and each correction with its reason (T065 draws them).
  - **Strings (MSA).** The panel's: «سعر ينتظر موافقتك: تغيّر بنسبة {النسبة}»، «لم يصل سعر جديد منذ {المدة}».
  - **Done** (country batch lane A, 2026-12-15).
    - `fetch-exchange-rates` runs hourly at :15 and asks the source once a UTC day, so a source that was down is asked again within the hour. A rate set by hand keeps the source's later ones as `recorded`.
    - Every writer of `exchange_rates` first takes the rates' turn (`lockRates`; since PR #176's round 1 an advisory lock), so two fetches, or a fetch and an act, never interleave.
    - Files past the list: `.env.example` and `config.spec.ts` (the new key), `packages/contracts/src/admin/index.ts` (the export), `packages/contracts/src/idempotent-procedures.ts` (the four keyed acts), `apps/api/src/surfaces/context.ts` (the service).
    - Left to the integration: the mount, the job in `worker.ts`, the service and the home's counts in `main.ts` and `admin/index.ts`, `homeSummaryOutput`'s field, `kernel.md`'s lock row and the contract snapshot. A hosted server now refuses to start without `EXCHANGE_RATE_PROVIDER=frankfurter`.
    - Not proved: the shape of Frankfurter's real answer; the specs read it as documented.
    - At the merge (2026-12-15): all of that is wired, `jobs/README.md` has the job, and the snapshot is regenerated (66 enums).
  - **Follow-up** (T054's; seen 2026-12-15): `tests/pipeline/contract-snapshot.spec.ts:765` expects 62 enums and `base.prisma` declares 66 since T054, and `generated-file-check.spec.ts` is red until the snapshot is regenerated. Both are the integration's.
  - Batch: country.
- [x] T056 The pricing country of a request, the countries' switches and an administrator's own country for a user (FR-805, FR-806, FR-817; DEC-147; ADR 0031 D3, D9).
  - **What is built.** The request's header, read beside the build's (`surfaces/context.ts`): a code and its source (`play`, `test`); a `test` one is none in `live` mode. The resolver: the override, the header, none; then payable or the cause (`country_unsupported`, `country_unknown`, `country_off`, `rate_missing`, `currency_not_chargeable`). The refusal on each entry: the hold, the paid and free assessment, booking again, the renewal's payment. The gateway port answers whether it can charge a currency, from the environment's integration ids per currency.
  - **Files.** `apps/api/src/modules/pricing/countries.*`, `apps/api/src/surfaces/context.ts`, `apps/api/src/platform/ports/payment/{payment.port,paymob.adapter,fake.adapter}.ts`, `apps/api/src/platform/config/env.schema.ts`; the entries `apps/api/src/modules/booking/{holds,free-assessment,book-again,renewals}.service.ts` and their routers; `packages/contracts/src/{pricing,platform}.ts`, `packages/contracts/src/admin/pricing.ts`.
  - **Acceptance (red first).** SA sent → SAR; none → browsing works and each entry is refused by its code; `test` in `live` → none; an override EG beats SA; SA turned off refuses a new hold, while a running programme's next month and an offer due after a held assessment are paid; no user row, log line or analytics event holds the Play country; an environment without a SAR id makes SA not payable.
  - **Settings.** None.
  - **Switch.** Each country's own switch, on from the start.
  - **The administrator.** Turns a country on or off, and sets or lifts a user's country, with a reason; audited and rate-limited.
  - **Strings (MSA).** «الدفع غير متاح في بلدك حاليًا. يمكنك تصفّح المعلمين.»، «لإتمام الدفع، ثبّت التطبيق من Google Play وسجّل الدخول إلى المتجر.»
  - **Done** (country batch lane A, 2026-12-15).
    - The header is `x-pricing-country: SA;play` (or `;test`), read by `readCountryClaim`; anything malformed is none. T064 sends it.
    - The hold is checked for the request's country and keeps it on every time's row. The paid and the free assessment and a package booked again are checked for the hold's country, never the request's again (FR-808): one check, in `pay.service.ts`. A renewal's payment is checked for the request's country; an offer after an assessment or a package booked again, and the next months, are never refused for it.
    - A hold's check comes before anything else is read or locked, so a refusal ends no earlier checkout and says nothing about the package.
    - The reason of a country's switch is the audit entry's alone (`pricing_countries` has no column for it); a user's country keeps its own reason.
    - Files past the list: `booking/{checkout-holds,pay,programmes}.service.ts`, `booking/{holds,pay,programmes}.repository.ts`, `payments/{checkout.service,checkout.router,index}.ts` and `ports/payment/index.ts` (the check and the claim carried to each entry), `packages/contracts/src/idempotent-procedures.ts` (the three keyed acts), `.env.example`. `renewals.service.ts` and `platform.ts` needed nothing.
    - Left to the integration: the claim's line in `app.module.ts`, the check in `main.ts`, the admin router's mount. Until they are wired nothing is refused; once they are, a phone that sends no header can pay for nothing, so T064 ships with them or before.
    - Until T061, orders are still created in pounds: `PAYMENT_GATEWAY_CURRENCY_INTEGRATIONS` stays empty until then.
    - At the merge (2026-12-15): the claim, the check and the router are wired. An answer that nothing can be paid carries the country's currency, so a teacher whose country is turned off still reads their own. A country is payable only while the pound has a rate too: the teacher's share and the instalment fee are valued by it.
  - Batch: country.
- [x] T057 The country discounts and their limits (FR-810, FR-814; DEC-150, DEC-153; ADR 0031 D7).
  - **What is built.** Create, replace, end, turn on and off a country's discount; the current one read for a country and an instant; a use taken under the discount row's lock and given back at the enrollment's end where no paid order of it carries an addition; the panel's preview of the most the platform would pay.
  - **Files.** `apps/api/src/modules/pricing/discounts.*`, `packages/contracts/src/admin/pricing.ts`, `apps/api/src/modules/booking/termination.subscriber.ts` and the hold's and the offer's unpaid ends (the use given back), `tests/db-integrity/country-discounts.spec.ts` (new).
  - **Acceptance (red first).** Egypt reads 50 % from the migration; a dated discount starts and ends at its instants; a platform-borne one without either limit is refused; the preview of 20 subscriptions at 7,000 EGP is 140,000; two transactions at the last use: one takes it, the other is priced without it; an end with nothing paid gives it back once; limit 1, a paid assessment, the offer declined: the next student is priced without the discount; a free assessment, the offer declined: given back; a replaced discount leaves its quotes as they were.
  - **Settings.** None.
  - **Switch.** Each discount's own switch: off, the next price has none and the frozen quotes stay.
  - **The administrator.** Every discount with who made it, its uses and what it has cost so far.
  - **Strings (MSA).** The panel's: «أقصى ما ستدفعه الإدارة: {المبلغ}»، «يتحمّله المعلم والإدارة معًا»، «تتحمّله الإدارة وحدها».
  - Batch: country.
  - **Done.** `discounts.service.ts` answers `CountryDiscountsPort` by the database's clock, takes a use (`takeDiscountUse`: the discount locked `FOR UPDATE`, read again, its live uses counted, the use written; `none_left` or `not_in_force` with one line otherwise) and gives it back (`giveBackDiscountUses`, no lock of the discount). Only a discount with a limit has uses, so Egypt's locks nothing. Given back by a hold's release and by the programme's close hook (decline, lapse, refusal, stop, an account's end, completion) where no paid order carries an addition: payments' answer is handed in as `paidAdditions`, and where none is bound the use is kept with a warning. `discounts-admin.*`: `list`, `preview`, `create`, `replace`, `end`, `switch`, under `rate_limit_pricing_action`, each act with a reason and an audit row; a platform-borne discount is on only with its product sent back (`most_not_shown`). `country_discounts` joins `row-lock.ts` after `payments` (kernel.md's row). **Owed:** the integration mounts `discounts` and binds the services; T060 calls `takeDiscountUse`, and takes a use again where a late payment restores an enrollment whose use was given back. (country batch lane C, 2026-12-15)
  - **Payments' reader bound** (2026-12-15, the owner's «Yes, edit them», typed in the implementing session, on six files past the list: `payments/order-standing.repository.ts`, `payments/index.ts`, `booking/{booking-slots,programme-requests}.service.ts`, `account-deletion.ts`, `jobs/advance-programmes.ts`; and the roots): every close asks `paidAdditionsOf` and gives an unspent use back.
  - **Decided** (the owner, 2026-12-15, «Stays counted», typed in the implementing session): a refunded order's use stays spent, so the most shown is never passed. The panel's cost then counts that order's addition as well, though T063 may have stopped it: T063 corrects the figure.
- [x] T058 The teacher's dollar prices and the administrator's dollar fees (FR-804, FR-704, FR-704a; DEC-148).
  - **What is built.** A package's create, edit and reactivation with the three dollar prices; the average in dollars; the equivalent served; old packages inactive, with a line asking for dollar prices. The share line under each price (`money.packageEditor.teacherShare`): the share in EGP of the price, and one more line for each country whose discount the teacher shares; the rates and those discounts are served, and the editor computes with `packages/money`. The assessment fees read from the dollar settings. The published `_piasters` inputs become optional and are refused by name on a new programme package; the published `_piasters` outputs stay, filled at the day's rate.
  - **Files.** `apps/api/src/modules/catalog/packages.*`, `packages/contracts/src/packages.ts`; `apps/mobile/src/features/teacher/packages/**`; `apps/admin/src/pages/settings/words.ts`; both apps' `ar.json` and `en.json`.
  - **Acceptance (red first).** $5 typed shows «≈ 250 جنيه» to a teacher in Egypt and «≈ 18.75 ر.س» to one in Saudi Arabia; at $5 the share reads about 175 EGP, and about 87.50 from a student in Egypt; with Egypt's discount off, or borne by the platform alone, the one line of 175; $5.005 and 0 are refused; the average of $4 and $6 is $5; an old package is not bookable and its editor opens empty; an old app's EGP price is refused by name.
  - **Settings.** Reads the two `_usd_cents` fees.
  - **Switch.** None new.
  - **The administrator.** Nothing new.
  - **Strings (MSA).** «السعر بالدولار»، «≈ {المبلغ} بسعر اليوم»، «اكتب أسعار الباقة بالدولار لتظهر للطلاب من جديد»، «نصيبك من الحلقة: نحو {المبلغ} جنيه»، «من طالب في {الدولة}: نحو {المبلغ} جنيه».
  - **Done** (2026-12-15).
    - The prices are read in EGP through one bridge, `catalog/packages.egp-view.ts`, for the readers that still count in pounds (the offer, the renewal, the holds, the checkout): Egypt's rate and Egypt's discount, until T059 to T061. `main.ts` and `worker.ts` bind it (`bindEgpView`); unbound, or with no EGP rate, the answer is `CONFLICT usdPrices rate_missing`, nothing guessed. The published `_piasters` outputs take the same rate, so `packages.list`, `create` and `update` of a dollar package answer the same.
    - The equivalents and the shared discounts are on `packages.list` only: the saved answer of a create or an edit would keep the currency of the teacher's country in the idempotency table (D3).
    - The average is over programme packages alone, and answers dollars without an equivalent while the currency has no rate.
    - A package of the old fixed shape has no dollar prices to ask for, and stays as it is.
    - `tests/pipeline/admin-writes-no-money.spec.ts` reads `…UsdCents` and `_usd_cents` writes too.
    - Files past the list (rule d, specs the change broke): `modules/pricing/index.ts` (type exports), `catalog/discovery{,-tracks}.service.spec.ts`, `booking/{available-teachers,book-again,booking-slots,free-offers,holds,nearest-slot,programmes}.service.spec.ts`, `payments/checkout.service.spec.ts`, `contracts/src/top-switches.spec.ts`, and the specs of `tests/db-integrity` and `tests/adversarial` that planted a programme package in EGP, with their `db-integrity/pricing.fixtures.ts`.
    - Left to T059: `discovery.repository.ts` reads the EGP columns only, so browsing and a teacher's page fail where a dollar package is shown. Red until then: `tests/adversarial/{procedure-harness,discovery-search,enrollments-book-again,top-switches-and-claim}.spec.ts` and `tests/db-integrity/discovery.spec.ts`.
    - (country batch lane B, 2026-12-15)
  - Batch: country.
- [x] T059 The student's prices in their own currency (FR-805, FR-807; DEC-148).
  - **What is built.** Discovery, the teacher's page, the booking sheet and the checkout's summary serve and draw the student's amount. Where nothing is payable: dollars, no discount, and the pay and free-assessment buttons replaced by the reason. One formatter by currency, its name and digits in both languages.
  - **Files.** `apps/api/src/modules/catalog/discovery.*`, `apps/api/src/modules/booking/{discovery,checkout-reads,checkout-holds}.service.ts`, `packages/contracts/src/{discovery,checkout}.ts`; `apps/mobile/src/features/student/{discovery,booking,checkout}/**`, `apps/mobile/src/lib/formatters.ts`, `ar.json`, `en.json`.
  - **Acceptance (red first).** $5 reads 125 EGP in Egypt, 19 SAR, 1.600 KWD, and $5 elsewhere; ordering and filtering by price give one order in every country; the price before the discount is absent while it is not explained; no student's answer carries the dollars where they can pay, nor the average; the phone computes no amount; Arabic and English, RTL.
  - **Settings.** None.
  - **Switch.** None new.
  - **The administrator.** Nothing new.
  - **Strings (MSA).** The currencies' names; T056's two lines; where the discount is explained, the administrator's text.
  - **A fault found here, fixed on the owner's «أ»** (2026-12-15, the implementing session; it was in develop): the assessment's fee and length were read with no track, so a recitation package was held, checked and charged at the ijazah track's, was hidden while that track's fee was unset, and was offered times by its length. Now each package's own track. Files past the list: `booking/{holds,booking-slots,nearest-slot,available-teachers}.service.ts` and `catalog/slots.repository.ts`. `discovery.service.ts` is this task's, `pay.service.ts` T060's. Closed by `tests/db-integrity/price-quotes.spec.ts`: different fees and lengths on the two tracks, and the ijazah fee unset, over the times offered, the hold, the summary and the order.
  - **Done.**
    - The answers carry the student's price beside the published `_piasters` fields: `{ price, before? }` where they can pay, `{ price_usd_cents }` where not, and `pricing` says which and why (`studentPrice`, `studentPricing` in `contracts/src/pricing.ts`). `before` and the text are there only where the discount is explained.
    - Discovery orders by no price and filters by none; a teacher's cheapest session is chosen on the dollars, so it is one in every country.
    - Every programme package is shown and priced by its own track's fee. Until now all three reads used the ijazah track's (the owner's approval, 2026-12-15).
    - The checkout's summary is priced at the hold's frozen country, not the student's present one.
    - Where the discount is the whole price the published pounds carry the price before it, since the contract keeps them above zero.
    - With no port bound, or no rate for the pound, the reads are refused `CONFLICT price rate_missing`.
    - The phone picks the line of a refused country in one function, `countryLine` in `student/checkout/price.ts`, now `pricingRefusalKey` (T064). An unknown country keeps the booking buttons, since the tap asks Play again.
    - Left to T060: `price` on `checkout.status`, so the outcome screens read pounds until then, and the comparison of `quoted.price` in Pay and the free booking.
    - Files past the list: `contracts/src/pricing.ts`; `catalog/{index,packages.egp-view,packages.repository}.ts`; `booking/{index,discovery.router,checkout-holds.repository}.ts`; the new `catalog/discovery.prices.ts` and `booking/checkout-prices.fixtures.ts`; the phone's `student/programme/components/ProgrammePackage.tsx` and its case in `frames.spec.tsx`; and the specs the change broke, with `tests/adversarial/discovery{-world,.attacks}.ts` (rule d).
    - (country batch lane B, 2026-12-16)
  - Batch: country.
- [x] T060 The frozen quotes (FR-808, FR-807; DEC-149; ADR 0031 D4).
  - **What is built.** `price_quotes` written at «ادفع» on the assessment, the free booking, the offer and the renewal's opening, with the discount's use taken in the same transaction. `SUMMARY_CHANGED` compares the quote's amount. The offer form's expected share in EGP. `snapshot_price_piasters` becomes the offer's total in EGP at its rates. The next month's price beside a change of times (`time-requests.service.ts`, `#nextPrices`) becomes an estimate by side: the student's in their own currency, the teacher's expected share in EGP. A renewal repriced for another country swaps the discount's use in the same transaction. Enrollments from before the batch have no quote and go on as today. A renewal whose request brings no country, at its read and its payment, takes the country of the quote it renews (the owner, 2026-12-15; FR-805).
  - **Files.** `apps/api/src/modules/pricing/quotes.*`, `apps/api/src/modules/booking/{pay,free-assessment,programmes,book-again,renewals,time-requests,offer-stretch}.service.ts`, `packages/contracts/src/{programme,checkout}.ts`; `apps/mobile/src/features/teacher/programme/**`, `apps/mobile/src/features/student/{programme,enrollments}/**` (the offer's and the renewal's rows).
  - **Acceptance (red first).** The rate moves from 50 to 55 after the offer: every month stays 501.52; it moves between the hold and «ادفع»: the new amount is shown first; the discount ends after the offer: unchanged; a student who moves pays their months in the old currency and their renewal in the new one at its opening day's rate; a Saudi offer of 40 at $5 is 760 SAR less the 12 paid; the teacher never reads the student's country or price; the next month at 8 sessions of $5 in Egypt reads 1,000 EGP to the student and 700 EGP as the teacher's share, and 152 SAR to a student in Saudi Arabia; a renewal repriced from EG to SA gives EG's use back and takes SA's once, under two taps, and with SA's last use gone has no discount; a renewal paid with no country sent is priced in the country of the quote it renews, refused `country_off` where that one is turned off, and a first booking with none is still refused `country_unknown`.
  - **Settings.** None.
  - **Switch.** None new.
  - **The administrator.** Nothing new.
  - **Strings (MSA).** «نصيبك المتوقع: {المبلغ} جنيه»، «قد يختلف قليلًا حسب المبلغ الذي يصل».
  - **Done** (2026-12-16).
    - `pricing/quotes.*` writes, reads and reprices a quote (`createQuotes`); `booking/programme-quotes.service.ts` is the offer's, the renewal's and the next month's use of it. The student's amounts are in `offer.price`, `quoted.price` and the next month's `total` and `unit`; the teacher's `_piasters` fields carry the expected share where there is a quote, never the price.
    - `programme.pay` takes `quotedTotal` and refuses `SUMMARY_CHANGED` on another amount. A renewal paid from another country is priced by the rates and the discount of its opening day, a limited discount only while it is still in force and has a use left.
    - Until T061 an order in a currency other than EGP is refused `currency_not_chargeable` before the gateway and again before the order is written (`payments/chargeable-currency.ts`), and an automatic charge the same.
    - An enrollment with no quote goes on as before, and its renewal opens with none.
    - A package's own track decides the fee and the length of its assessment at «ادفع» (a fault from before the batch, its fix approved by the owner).
    - **Owed:** `main.ts` and `worker.ts` build `createQuotes` and hand it in; with none bound, everything is priced in pounds as before. The phone's own short money format goes once T059's is merged.
    - (country batch lane C, 2026-12-15)
  - Batch: country.
- [x] T061 Charging the order in its currency: the instalment fee, an order of 0 and the automatic charge (FR-811, FR-815, FR-807; DEC-151, DEC-153; ADR 0031 D5, D7, D9).
  - **What is built.** Every order is created with the quote's currency, its amount, its instalment fee and its split, on that currency's integration; the automatic charge and the retry the same. An order of 0 is confirmed by the confirm step's own function, with no gateway. The consent's amount and currency are the order's, and its text takes a new version.
  - **Files.** `apps/api/src/modules/payments/{checkout.service,automatic-charge,programme-amounts}.ts`, `apps/api/src/modules/booking/confirmation.service.ts`, `apps/api/src/jobs/confirm-enrollment.ts`, the payment port's adapters, `packages/contracts/src/{programme,checkout}.ts`; `apps/mobile/src/features/student/programme/components/{ProgrammePanel,AutoRenewConsent}.tsx`.
  - **Acceptance (red first).** Egypt: months 1 to 9 are 501.52 and the tenth 501.32, 5,090 in all, 9 of each the fee; Saudi Arabia 76.00, 1.20 the fee, 52.36 the split; Kuwait 6.420, the last 6.220; in full no fee; the consent's amount equals the first charge and an old version is `consent_outdated`; 0 makes no gateway call, one `paid` row and one confirmed enrollment under two taps, and no amount sent by a client reaches it; no screen names the fee.
  - **Settings.** Reads the three instalment-fee keys; a change reaches offers sent afterwards.
  - **Switch.** None new.
  - **The administrator.** The order shows the charge with its currency and the fee in it.
  - **Strings (MSA).** FR-713's first tick with the currency's name in place of «جنيه»; «الإجمالي كاملًا: {المبلغ}»، «الإجمالي بالأقساط: {المبلغ}» with, beside it in small type, «({العدد} × {المبلغ})», or «({العدد} × {المبلغ}، والأخير {المبلغ})» where the last month differs: 5,090 (9 × 501.52، والأخير 501.32), 772 (10 × 76.00).
  - **Also accepted only if** (the reviewer, 2026-12-15): every production writer of an order gives `charged_minor` itself. The trigger `payments_egp_charged` (T054) fills a missing one silently, so once all give it, either a later migration of this batch drops the trigger, or a spec fails when a production writer leaves it out.
  - **Done** (2026-12-16).
    - Every order takes its amount from the frozen quote: the assessment, the rest in full, each month with its instalment fee, the renewal and the automatic charge with its retry. An enrollment with no quote is charged in pounds as before. The amount is computed again under the locks before the order is written; a different one is `SUMMARY_CHANGED` and the gateway's order is cancelled.
    - A currency the gateway holds no integration for is refused `currency_not_chargeable` before the gateway (`chargeable-currency.ts`, now over the port's `canCharge`).
    - The split and the automatic charge run on the currency's own integration too: `PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS` and `PAYMENT_GATEWAY_CURRENCY_MOTO_INTEGRATIONS`. With no Moto id the automatic charge is refused `charge_off` before any request and the student pays by hand; with no split id the order goes unsplit in test and is refused in live, where the server does not start with such a currency listed.
    - Each of the three writers of an order gives `charged_minor`; `payments/order-writers.spec.ts` fails when one leaves it out or a fourth appears, so the trigger `payments_egp_charged` stays and needs no migration.
    - A paid event is compared with the order's own charge and currency, never with its quote: an order expired in SAR and paid late is taken after its renewal was priced again in EGP. T062 and T063 keep to the same rule.
    - An order of 0 is written `paid` and settled by the confirm job's own step in one transaction (`createZeroOrders` in `jobs/confirm-enrollment.ts`); where that step would open a case or cancel, the payment is refused and nothing is written. It answers `paid: true`, and the phone opens no page.
    - A late payment whose discount use was given back and taken by another is confirmed, its use recorded past the limit with one line (`LATE_PAYMENT_USE` in `pricing/discounts.service.ts`; FR-814, the owner's answer of 2026-12-16).
    - The owner's decisions of 2026-12-15: a discount of 100 % is allowed in the published pounds, a teacher's own price stays above 0; a renewal of an enrollment with no quote opens in Egypt; a repriced renewal paid with no `quotedTotal` is refused with the new amount.
    - `offer.price.months` serves the months to the phone, and `checkout.status` the price in the student's currency. The panel reads `charged` and `instalmentFee` on `payments.list` and `payments.get` (T065 draws them).
    - At the merge (2026-12-16): `main.ts` hands `zeroOrders` to `createCheckoutServices`; `apps/api/src/pricing-binds.spec.ts` fails where a composition root leaves out the quotes, that step or T065's reasons. Until T062 the panel reads 0 pounds for an order in another currency.
    - Files past the list: `platform/ports/payment/**` and `platform/web/stand-in-checkout.ts`; `payments/{payments,checkout,payments-monitor}.repository.ts`, `payments/{order-events,payments-monitor}.service.ts`, `payments/{index,chargeable-currency}.ts`; `booking/{programme-quotes,programmes,checkout-reads}.service.ts`, `booking/programmes.repository.ts`; `pricing/{discounts,quotes}.service.ts`; `contracts/src/packages.ts` and `contracts/src/admin/payments.ts`; the phone's `checkout/{hosted,outcome-api}.ts`, `checkout/screens/{Checkout,CheckoutPrevious}.tsx`; and the specs the change broke (rule d).
    - (country batch lane C, 2026-12-16)
  - Batch: country.
- [x] T062 The EGP received, the teacher's share and the platform's addition (FR-812 to FR-814; DEC-152, DEC-153; ADR 0031 D6, D7).
  - **What is built.** The paid event's optional `received_piasters` (the stand-in fills it; the Paymob adapter answers none for a foreign currency). The share, the releases, the half release, the dues and the payouts read it. An administrator records it with a reason where it is missing. The addition is kept on the order and on each release, in its own column.
  - **Files.** `apps/api/src/modules/payments/{order-events.service,share-release.rules,share-release.service,payouts.service}.ts` with their repositories and `teacher-dues.router.ts`, `apps/api/src/jobs/release-teacher-shares.ts`, `packages/contracts/src/teacher-dues.ts`, `packages/contracts/src/admin/**` (payments, payouts); `apps/mobile/src/features/teacher/dues/**`.
  - **Acceptance (red first).** 76.00 SAR bringing 1,013.33 EGP: 698.14; bringing 900.00: 620.06; 501.52 EGP: 344.77; unknown: the enrollment is confirmed, no release falls due and the item appears, and recording 1,013.33 lets what was due go, once under two administrators; an event of another amount or currency is refused as today; platform-borne 50 %, in full: 3,447.50 + 3,447.50, the releases adding up to both; an order of 0 has the addition alone; a ceiling of 7,000 with 52.50 added on the assessment lets the offer add 6,947.50, its months' additions adding up to exactly that.
  - **Settings.** None.
  - **Switch.** None new.
  - **The administrator.** Records the EGP received, and corrects that record, with a reason, until a release of that order is paid.
  - **Strings (MSA).** «يُحدَّد المبلغ بعد وصول الدفعة»، «إضافة من الإدارة: {المبلغ}».
  - **Done** (2026-12-16).
    - An order's pounds are null until they are known, and no reader takes that as 0: `paid_piasters` and `share_piasters` are `Piasters | null` in the releases, the dues, the payouts and the cases. A release that rests on such an order has no amount and never falls due; one that does not is released as before.
    - A release is planned in two parts by the same rules, the share and the platform's addition, and written with both (`amount_piasters`, `topup_piasters`). The half's addition is 25 % of the addition on the whole offer at its frozen rates.
    - The sweep judges again under the enrollment's lock before it writes, so no release is written on pounds being corrected.
    - `payouts.recordReceived` and `payouts.correctReceived`, keyed, with a reason, under `rate_limit_payout_mark`, audited on the order. The correction rewrites a release not yet paid, and is refused once one is, where the gateway said the figure, or where today's facts would not write that release again (`release_fixed`).
    - A figure the gateway says after a record is not written: it is reported to the process's errors and the record stands. **Owed:** FR-813 has it shown beside the record, which needs a column (asked of the coordinator).
    - The panel reads `egpAwaited`, `teacherAddition_piasters` and `receivedRecord` on an order, the filter `egpAwaited` on `payments.list`, and `undetermined` with the orders to record on `payouts.get`. A teacher reads «يُحدَّد المبلغ بعد وصول الدفعة» with no reason.
    - An excused release has no cap while what the sessions taken brought is not known (`egp_awaited`), and its cap holds no addition.
    - **To ask Paymob:** which field of the callback, or of the transaction's inquiry, says the pounds an order in another currency brought; until then the adapter says none and an administrator records each.
    - Files past the list: `payments/received-amount.service.ts` (new), `payments/{programme-amounts,payments-monitor.service,payments-monitor.repository,checkout.service,checkout.repository,payouts-admin.router,index}.ts`; `pricing/quotes.{rules,service,repository}.ts` and `pricing/index.ts`; `booking/programme-quotes.service.ts` (the ceiling over both); `platform/ports/payment/{payment.port,fake.adapter}.ts`; `contracts/src/idempotent-procedures.ts`; and the specs the change broke (rule d).
    - (country batch lane C, 2026-12-16)
  - Batch: country.
- [x] T063 Cases, refunds and a teacher's withdrawal in two currencies (FR-816; DEC-85, DEC-151; ADR 0031 D6).
  - **What is built.** What a student is owed is in the order's currency, and what it takes off the teacher in EGP; the instalment fee enters the ijazah-track withdrawal's amount alone; the refunded total is kept in the order's currency, with its EGP part.
  - **Files.** `apps/api/src/modules/payments/{case-amount.rules,case-amount.service,order-events.service,share-release.rules}.ts`, `apps/api/src/modules/booking/programme-close.service.ts`, the cases' contracts in `packages/contracts/src/admin/**`.
  - **Acceptance (red first).** An ijazah withdrawal after three months in Egypt: 3 × 501.52 + 75 = 1,579.56 EGP, 27 of it the fee; any other whole refund of a month: 492.52, the 9 left out; a refund of 37.40 SAR of a 76.00 order takes off half the share (349.07 EGP of 698.14); a full refund is «refunded» by the order's currency even while the EGP is unknown; an addition not yet released stops.
  - **Settings.** None.
  - **Switch.** None new.
  - **The administrator.** The case shows both amounts, each with its currency.
  - **Strings (MSA).** None.
  - **Also accepted only if** (the reviewer, 2026-12-15): a refund moves `refunded_minor` and `refunded_piasters` together, the two equal on every EGP order. Until here it moves `refunded_piasters` alone; an order refunded in between is brought level.
  - **Done** (2026-12-16).
    - An order's refund is read in its own currency (`payments/order-refund.ts`, new). A refund writes `refunded_minor` and `refunded_piasters` together: equal on an order in pounds; on another, the pounds are the same part of what it brought, and stay 0 until that is recorded, when they are written with it.
    - An order in pounds whose refunded total is in `refunded_piasters` alone is read at that total at once, and its columns are brought level by its next refund; no migration and no write outside that path.
    - An order is `refunded` when the whole of what was charged is, in its own currency, its pounds known or not. A refund event of another currency than the order's, or past the charge, is refused and reported.
    - A refund takes off the teacher's share, and off the addition not yet released, the proportion it bears to the price without the fee. The share's part alone is drawn as taken off him; an order whose pounds are not known is left out of it until they are.
    - `payments.caseAmount` answers what the student is owed in the orders' currency (`total`, `refund`, `owed`, `decision`, `refunded`) beside the pounds; `instalmentFee` on the ijazah withdrawal alone; `releaseAddition_piasters`, `additionReleased_piasters` and `additionStopped_piasters` for the addition. Where an order's pounds are not known it says `egpAwaited`, and the amounts in pounds beside it are never to be shown. `payments.list` and `payments.get` answer `refunded` in the order's currency.
    - `programme-close.service.ts` holds no amount and was not changed.
    - Files past the list: `payments/{case-amount,payments,share-release,enrollment-refund,payments-monitor}.repository.ts`, `payments/{payouts,payments-monitor}.service.ts`; `platform/ports/payment/{payment.port,paymob.adapter,fake.adapter}.ts` (a refund event carries its currency); and the specs the change broke (rule d).
    - (country batch lane C, 2026-12-16)
  - Batch: country.
- [x] T064 The Play country on the phone (FR-805; DEC-147; ADR 0031 D3).
  - **What is built.** A local native module, as `google-id` is, that reads the Play country through `getBillingConfigAsync` and sells nothing; read when the app comes to the front and before a price, kept in memory only, sent as the request's header. While the server's payment mode is `test`, a row in the account chooses a country by hand. A passing failure is asked again by the module, and once more when the student taps to book; the app knows a phone without Google Play from one whose Google Play did not answer (the owner, 2026-12-15).
  - **Files.** `apps/mobile/modules/play-country/**` (new), `apps/mobile/src/lib/client.ts`, `apps/mobile/src/lib/play-country.ts` (new), the account's screen, `apps/mobile/app.config.js` if the merged manifest needs it.
  - **Acceptance (red first).** Play answers SA → the header says SA; Play absent, signed out or slower than 2 s → no header, and the app opens as before; a network or service failure is asked again and, answered, the header is sent; with none at the tap to book, Play is asked once more before the hold, then the line is «try again» where Play is on the phone and «install» where it is not; a country changed while the app was behind is read on return; nothing is written to storage; the hand-set row is absent in `live`; the merged manifest's permissions are listed in the report. The build is native: a new APK for the phone trial.
  - **Settings.** None.
  - **Switch.** None. The dependency `com.android.billingclient:billing` and its permission are chosen (the owner, 2026-12-15); **its download needs the owner's word in the implementing session.**
  - **The administrator.** Nothing new.
  - **Strings (MSA).** «بلد التجربة»؛ «تعذّر التحقق من بلدك. حاول مرة أخرى.» (the owner, 2026-12-15).
  - **Done** (country batch lane A, 2026-12-15).
    - The phone's side is proved on a stand-in of the native ask. The library is `billing` **9.2.1** (the owner, 2026-12-16; Google accepts 9 until 2028-08-31; 614 KB, its Google dependencies 1.3 MB). The module's Kotlin compiles against the real library, with Expo's types as stand-ins; **no APK was built and no phone has answered yet**: the next EAS build is the first.
    - Permissions by the published manifests, the library's and its Google dependencies': `com.android.vending.BILLING`, `INTERNET`, `ACCESS_NETWORK_STATE`. The merged manifest is read from the next build.
    - On the owner's word (2026-12-16): a phone whose Google Play refuses, signed out among the causes, reads «سجّل الدخول إلى متجر Google Play، ثم حاول مرة أخرى.»; one line in `apps/mobile/src/app/_layout.tsx` reads the prices again when the country comes after them or changes.
    - The asks again (three at most, after a passing failure alone) are in `lib/play-country.ts`, over a module that asks once; there a spec can hold them.
    - Discovery, booking, checkout, enrollments, the programme and the teacher's packages wait for the read under way, two seconds at most from its start; every other call goes at once. An upload, the refresh and the live channel carry no country.
    - «بلد التجربة» is on «إعدادات الحساب», for both roles; «بلا» goes back to Google Play's country. The choice lasts until the app closes.
    - Left to the student's screens: `askBeforeBooking` at the tap, and `pricingRefusalOf` with `pricingRefusalKey` for the line. The hold is sent either way: an administrator's own country for the user is the server's to know.
  - Batch: country.
- [x] T065 The panel: pricing, payments, cases and payouts in both currencies (FR-813, FR-814, FR-817; FR-PAYG-11 as amended).
  - **What is built.** A page «الأسعار والدول» with three parts, countries, rates and discounts, each explained; a user's country on their page; the subscription's country, with a filter; on the payments, cases and payouts pages the charge in its currency beside the EGP, the fee, the addition, and the act that records the EGP received; the items on the home page.
  - **Files.** `apps/admin/src/pages/pricing/**` (new), `apps/admin/src/pages/{payments,cases,payouts,programmes,enrollments,users,home,settings,audit}/**`, `apps/admin/src/lib/format.ts`, `apps/admin/src/i18n/{ar,en}.json`.
  - **Acceptance (red first).** A platform-borne discount cannot be turned on before its 140,000 EGP is shown and confirmed; a country that cannot be paid in says why; a payout shows 698.14 EGP beside 76.00 SAR, and 3,447.50 and 3,447.50 apart; recording the EGP asks for a reason; no table adds two currencies; `tsc -p apps/admin` green.
  - **Settings.** None.
  - **Switch.** None new.
  - **The administrator.** This task.
  - **Strings (MSA).** The page's own, MSA, each control with its «i» text.
  - **First part done** (country batch lane A, 2026-12-16). The page «الأسعار والدول» (`/pricing`): the countries, the exchange rates and the discounts, each with its «i»; a platform-borne discount is turned on only once the server's 140,000 EGP was shown and checked. A user's country on their page, set and cleared with a reason. The home's card for the exchange rates. The pricing acts and their fields named in the audit. The free offers' dialog on the dollar fees.
    - Left: the payments, cases and payouts pages in both currencies, and the act that records the EGP received (after T062 and T063); the subscription's country with its filter, which needs a read the server does not answer yet. The box stays open until then.
  - **Second part done** (country batch lane A, 2026-12-16). Why a country was last turned on or off, and why a discount was made, turned on or off and ended, read from the audit and shown beside who and when. On the administrators' list of subscriptions (`/sessions`, `sessions.monitor`): the country each was priced in, its discount and who bears it, and a filter by country; one with no quote says so. `output-leak.names.ts` now refuses a student's country in any answer to a user. No migration.
    - At the merge: `main.ts` hands `pricingReasons` to the two lists. Left: the payments, cases and payouts pages, and the act that records the EGP received. The box stays open until then.
  - **Last part done** (country batch lane A, 2026-12-16). Each order's country and its charge in its currency beside its pounds, the instalment fee in it, the refund in both and the addition apart, on the payments, cases and payouts pages; pounds not recorded are said to be awaited, never 0, and a total that leaves their releases out says how many. An administrator records what an order brought, and corrects it, with a reason and a confirmation that repeats the figure and the charge; the home counts the orders that wait and leads to them alone; both acts named in the audit. «تم الصرف» sends the amount the page showed: `payouts.mark` holds it in the update's own condition and refuses another as `amount_changed`, and its audit entry names the amount of the row it wrote. No migration.
    - At the merge: `main.ts` hands `payments.ordersAwaitingEgp` to the home as `paymentsAwaitingEgp`.
    - **For the owner, built on their answer under T066** (FR-809, FR-813): an extra confirmation of a hand-typed exchange rate far from the one in force; and a different figure from the gateway after an administrator's record, shown beside it.
  - Batch: country.
- [x] T066 The adversarial reach and the close of the batch.
  - **What is built.** Every new procedure in the adversarial harness; the races (the last use, an order of 0, two records of one EGP figure); ADR 0031's worked numbers end to end on the stand-in for EG, SA and KW; the documents' final counts.
  - **Files.** `tests/adversarial/**`, `tests/db-integrity/**`, `docs/ERD.md`, this file.
  - **Acceptance (red first).** Another's quote, and every pricing act, is out of reach of a student, a teacher and an administrator without the right; a forged header changes no frozen amount; a forged `test` country is refused in `live`; the local gates of the batch's brief green.
  - **Settings.** None.
  - **Switch.** None new.
  - **The administrator.** Nothing new.
  - **Strings (MSA).** None.
  - **Also checked here** (the reviewer, 2026-12-15): no production writer relies on `payments_egp_charged` (T061), and `refunded_minor` equals `refunded_piasters` on every EGP order the suites leave (T063).
  - **Done, the part that waits for neither T062 nor T063.** ADR 0031's worked numbers are charged end to end on the stand-in in Egypt, Saudi Arabia and Kuwait (`worked-numbers.spec.ts`): the assessment, the offer, the ten months one after the other and the rest in full, each order paid by its signed event and the confirm job; the ten months and the assessment add up to the total the offer showed. `pricing-reach.spec.ts`: every pricing act is refused to a student's and a teacher's token and to an administrator whose second factor has not passed; another's priced programme answers as a nonexistent one, in both directions, and its own teacher reads neither the country nor the price; a forged header, and a country an administrator sets later, move no amount held or frozen; a forged `test` country holds nothing in `live`.
    - Proved before this part, so not written again: the last use of a discount under two offers, and an order of 0 under two taps with two keys (`price-quotes.spec.ts`, `country-discounts.spec.ts`); each new user procedure in the harness (T059 to T061).
    - The documents: the READMEs of pricing, catalog, booking and payments (the checkout's part), `contracts/jobs.md`, the kernel's rows of the quotes, the rates and the countries, and the RUNBOOK's switch-on order with what to ask Paymob.
    - Left: the share, the EGP received, the refunds and the cases in the worked numbers, two records of one EGP figure, and «Also checked here» (after T062 and T063); ARCHITECTURE §4, which still counts twelve modules and has no `pricing`; the two new integration keys' names in the RUNBOOK, at lane C's merge. The box stays open until then.
    - (country batch lane A, 2026-12-16)
  - **Last part done** (country batch lane A, 2026-12-16). The worked numbers go on to the pounds each order brought, its teacher's share and half of it refunded, in Egypt, Saudi Arabia and Kuwait, and a discount the platform bears alone in Kuwait to its addition. `payouts.recordReceived` and `payouts.correctReceived` are in the harness and in `pricing-reach.spec.ts`: no student, no teacher and no administrator whose second factor has not passed reaches them. Two refunds of one order at once are both counted (`received-amount.spec.ts`, where two records of one figure at once were proved already).
    - «Also checked here»: each of the three inserts of an order hands its charge, its fee and its share itself, and a fourth writer fails `order-writers.spec.ts`, so nothing in production relies on `payments_egp_charged`. The one writer of a refund writes both totals; of the 20 refunded EGP orders the five suites that refund left, none has them apart (`teacher-dues.spec.ts` planted one column alone, and now plants both).
    - The documents: the payments README, the kernel's rows of the release sweep, the mark, the record and the refund, the RUNBOOK's integration keys, what to ask Paymob, and the administrator's step that records the pounds. `docs/ERD.md`'s counts stand: 67 tables, 66 enums.
    - **For the owner**: `docs/ARCHITECTURE.md` §4 still counts twelve modules and has no `pricing`.
  - **The owner's answers, «أ في كله»** (2026-12-16, the implementing session). «ج.م» for the pound wherever the student reads a price; the offer's two totals are what is left to pay, 4,925 and 5,015 in Egypt; a rate typed by hand more than `exchange_rate_jump_percent` from the one in force is refused `rate_far` until confirmed a second time; a later, different figure from the gateway is kept in `payments.gateway_gross_piasters` (migration `20261217100000_gateway_gross`) and shown beside the administrator's; a late payment past a discount's limit stays the platform's to bear (FR-814); `docs/ARCHITECTURE.md` names the module `pricing`.
  - **PR #176, review round 1** (2026-12-16: 0 Critical, 5 Major, 8 Minor; the owner's «صلح», and his limit of 100 dollars a session, the implementing session). All thirteen are fixed:
    - Majors: a discount of 100 % in Egypt reads 0 and stops no country; the rates' turn is `lockKey('exchange-rates', 'all')`, no row's; a programme's payment or renewal refused for the country says why; a lapsed offer names the fee in the currency it was paid in; the RUNBOOK's switch-on order is the owner's (countries off, rates, fees, gateway, build, floor, countries on).
    - Minors: an automatic charge in a currency the gateway no longer charges writes nothing, so the pause still comes; the ten-minutes bound of `automatic-charge.spec.ts`; the last month of a capped three-decimal plan; the rate a return to the source applies (`returnRate`); the two limits' words; a session's price is at most 100 dollars; the teacher reads no fee before the offer either; the spec of the offer as sent.
  - **Follow-ups of round 1** (not built):
    - A renewal priced again because the student moved country finds no discount where the opening day's has since been replaced or ended, and another rate where the opening day's was set by hand and then returned to the source (`discountsOfDay`, `rateAt`).
    - `isStale` counts from our fetch: a source that repeats one old date daily never shows as stale.
    - `payments.caseAmount` fails where one renewal holds two paid orders of two currencies (a change of country and a late second payment).
    - A charge refused `charge_off` is stored as a hard decline, so the panel does not tell it from a card's refusal.
    - A figure the gateway itself reported cannot be corrected by an administrator (`reported_by_gateway`); settle it with Paymob's answer.
    - `canCharge` is optional in the payments services' types: a composition root that leaves it out skips the check.
    - **The owner, before the store release:** the privacy policy, and Play's Data safety form, do not say that the Google Play country is read and kept on the sale.
    - A country turned off between the hold and the free booking, or the booking again, reads the generic error (`BookingSheet.tsx`).
    - A currency in the split or saved-card integrations and missing from the card list is accepted with no warning at start.
    - The home's rates card counts a currency that both waits and is stale twice.
  - Batch: country.

### Batch A1, the deep review's fixes: money, booking and lessons (added 2026-12-17)

The owner's decisions of 2026-12-16 and 2026-12-17 (`ejazah-tools\full-review-2\owner-decisions.md`: its numbers 1 to 31, N1 to N7, V1 to V15 and 16 to 18, and the two last sections), SRS DEC-154 to DEC-158 and DEC-160 to DEC-162, ADR 0032. Batch A2 (the panel and the platform) is recorded by its own first commit; the numbers missing here are its.

- [x] T067 A student is charged in pounds where the gateway holds no integration for his currency (Paymob, 2026-12-16; the owner, the same day; SRS DEC-154, FR-PRICE-2 and FR-PRICE-12 as amended; ADR 0032, amending ADR 0031 D9). Every screen goes on showing his country's currency only, with no amount in pounds and no note. A country is payable when its switch is on, both rates are known, and the gateway can charge its currency **or the pound**. The order is then an order in pounds: the frozen local amount's worth at the quote's own frozen rates (`piastersOfMoney`), the instalment fee's part alike, so its gross, share, releases, refunds and cases follow the pound's path, and nothing waits for the pounds received. The order also keeps the amount shown (`shown_currency`, `shown_minor`); a student reads every paid, owed or refunded amount in it, a part of the order being the same part of the amount shown. The saved card is charged the same pounds each month. With an integration for the currency, today's path stays as it is. Acceptance: a 760 SAR offer with only the pound's integration: the intention asks for its worth in EGP, the callback in EGP is accepted, the share is known at once, the student's history says 760; the consent compares 760; half refunded reads 380; a three-decimal currency; Egypt byte for byte as today; a callback in another currency is still refused.
  - Batch: A1, lane B.
  > **Done (A1, 2026-12-17).** `chargeOf` (`payments/programme-amounts.ts`) turns the order into pounds at its own frozen rates where the gateway holds no integration for its currency and holds the pound's, after the consent is compared; the pair `shown_currency`, `shown_minor` is written with it and follows the gateway's path otherwise unchanged. A country is payable with either currency (`countries.service.ts`). The panel's payment shows both, its refund too (`shown`, `shownRefunded`, additive). The student reads no pounds on any read or push. Specs: `charged-in-pounds.spec.ts` (new), which pins that the database refuses a shown pair on an order not in EGP and half a pair; `programme-amounts.spec.ts`, `currency.spec.ts`, `pricing-countries.spec.ts`. (lane B)
  > **Follow-ups under T067 (not built).** (1) The gateway's own payment page asks in EGP, outside the app: the checkout's words for it, if any, are the owner's. (2) `RUNBOOK`'s step on the gateway's integrations should say that a country without its own is charged in pounds.
- [x] T068 The offer is priced at the prices of the booking (N1; SRS DEC-157; FR-705 corrected to agree with FR-PROFILE-3 and FR-BOOK-14). Three columns on the enrollment hold the package's dollars for 30, 45 and 60 minutes when it is booked (paid, free or «book again»); `#priceFor` reads them; an enrollment from before keeps today's rule. A renewal goes on reading the package as it is. Acceptance: $5 at the booking, $10 before the offer, 50 %: 4,925 EGP, not 9,925; recitation 425, not 925; a teacher who changes his price sees in the offer the price it will use.
  - Batch: A1, lane A.
  > **Done.** `pay.repository.ts`' insert writes the three columns, so a paid, a free and a booked-again enrollment all carry them; `offerDollarsOf` (`programmes.service.ts`) is the one rule of the offer and of the teacher's form. `price_piasters` stays the package's: it is written only where nothing is frozen in dollars, which no booking since the country batch is. `tests/db-integrity/programme-seams.spec.ts`.
- [x] T069 A free assessment never held is given back when the programme is ended by others (N3; FR-744). In the transaction of the teacher's ban, of the revocation and of the administrator's direct end, through `returnFreeAssessment`; never when the end is the student's own doing. Acceptance: each of the three ends returns it once; held, or ended for the student's fault: not returned.
  - Batch: A1, lane A.
  > **Done.** `returnUnheldFreeAssessment` (booking), reason `admin_cancelled`, on the programme's row already held, before the close. The direct end gives it back only for the teacher's stop (`teacher_ended`): `admin_ended` is the student's own stop (SRS DEC-104), and a complaint against him is his fault.
- [x] T070 After an administrator closed a programme at the teacher's wish, «book again» with that teacher needs a new assessment (N4; SRS DEC-161, FR-761 as amended). Refused `assessment_needed`; the paid assessment stays open. Acceptance: closed by that decision: refused; closed any other way: as today; a newer held assessment opens it again.
  - Batch: A1, lane A.
  > **Done.** The close counts on both tracks, for `bookAgain`, the teacher's page and the ended list alike (`wishedClosesAmong`): an approved stop, or an approved «no offer»; not a blocked payment.
- [x] T071 The teacher's last release has no date before the programme's end is known (V9; FR-703). `ijazah_end` of a programme paid by months has no date until every session of the offer exists; the panel writes «عند اكتمال البرنامج», and for the half «عند منتصف الحلقات». Acceptance: 10 months, 3 paid: no date; paid in full: the date as today; `due` unchanged in every case.
  - Batch: A1, lane B.
  > **Done (batch A1, lane B, 2026-12-17).** `ijazah_end` of a programme has no date until all its lessons exist (the assessment and every month's, make-ups not counted); the panel writes «عند اكتمال البرنامج», and for the half «عند منتصف الحلقات». Paid in full, the date is as it was; `due` is unchanged.
- [x] T073 What the country batch left (PR #176 r2, follow-ups 2 to 4). The teacher reads 0 for the fee whenever the assessment has a quote, in every state; a currency that cannot be charged is logged once for a programme and a process, and the paused student is told why (his words: batch B); the 100-dollar limit stands on inputs only, never on an answer.
  - Batch: A1, lane B.
  > **Done (batch A1, lane B, 2026-12-17).** The sweep's refusal of a currency that can be charged neither in itself nor in pounds is one line for a programme and a process; a student's own payment refused keeps its line each time. `programme.get`'s `paused` carries `cause: currency_not_chargeable` for the student alone, while a month is left to pay (his words: batch B; `main.ts` hands booking `payments.chargeableCurrencyOf`). The limit's contract part came first (5fd3b615); the teacher's fee is lane A's.
- **Existing lines scheduled in A1:** T048's follow-ups (1) and (2), and PR #176 r2's follow-up 1 (`nextMonthPiasters` accepts 0), lane B; T048's follow-up (3) as the owner widened it on 2026-12-17 (a weekly time or a make-up time is refused over the minutes of a closed time still held for a student), lane A; T047's follow-ups (8) and (9), lane A. Acceptance of (1): the student is told that the paid month has no sessions yet. Of (2): the time freed, the administrator generates the month from its case, once. Of (3): closed while booked, another over it is refused `SLOT_OVERLAP` `overlaps_time_in_use`, and admitted once the first is free.
  > The words of (1) and of (3)'s refusal in the app are batch B's.
  > **The owner, 2026-12-18, on (1) («شيلها»): dropped.** The student is told nothing of a paid month without sessions; the case is the administrator's. Already so: the monthly sweep skips a programme with a suspension case open, and `programme.renew`/`pay` refuse `party_suspended`. (3)'s words are 006:T077.
  > **(3) built (lane A):** `closedTimeInUse` (catalog), for a weekly time created, moved or turned on and for a make-up time; booking's `slotInUse` says whether a student holds the closed one. `tests/db-integrity/closed-time-in-use.spec.ts`.
- **A failing test found at A1 (2026-12-17), red on develop too:** `tests/db-integrity/next-month.spec.ts`, «the race: refused before the payment…». Cause: the spec's, by the weekday. An ended month holds its Thursday until the last lesson's date plus a week (`releaseDateOf`, the buffer at 0), and the spec's last lesson ends a minute ago; run on a Thursday, the next Thursday is that very date, so the hold is rightly admitted. Fixed in the spec: its hold reads a buffer of one week, so the date is past on every weekday.
- **Failing tests of PR #177 in CI's stage 4 (2026-12-17), 17 cases of five specs; the fault is the specs'.** (1) 16 cases (`closed-time-in-use`, `programme-pair`, `programme-seams`, `renewal-chat-block`): `programme-world.ts` read a setting it does not name from the `settings` table, which CI migrates and never seeds; a seeded local database hid it. Fixed: such a key reads the seed's own default (`tests/seed/seeded-settings.ts`), never the table. (2) One case of `stretched-times-occupancy.spec.ts` still expected an ended programme's time to be held through its closing's window, which 004:T098 ended (SRS DEC-155): not run before the push. It now expects the time free at once. (3) The fix of (1) opened a hole of its own, found by PR #177's review, round 2 (Major 1): importing `prisma/seed.ts` copied `DATABASE_URL` from `.env` into the environment, so a spec of this world no longer refused without one (002:T124). `tests/pipeline/database-spec-gate.spec.ts`, with such a spec added, was red first; the seed now reads `.env` only when run as a command.
- **The owner's answers on what A1 left as built (2026-12-17, «موافق على الخمس نقاط»): all five kept.** (1) T069: on an administrator's direct end, an unheld free assessment returns only for the teacher's stop (SRS DEC-104). (2) T070: a direct end for the teacher's reason leaves «book again» open; an approved stop or «no offer» closes it. (3) 004:T098: the direct end of an old enrollment that is no programme says it is final, though the server could restore it. (4) 004:T097: `sessions.restore` still refuses `no_free_week` for an old enrollment. (5) 003:T147: a discount the teacher shares in lowers the excused cap.

### Batch A2, the deep reviews' fixes: the panel and the platform (added 2026-12-17)

The owner's decisions of 2026-12-16 and 2026-12-17 (`ejazah-tools\full-review-2\owner-decisions.md`, its numbers as in «Batch A1»), SRS DEC-159, ADR 0019 D3 as amended. The design of each task: `ejazah-tools\release-plan\batch-a\plan-a2.md`.

- [x] T072 The panel's money words (V11, V14, 18). A free offer's two dialogs say that starting again gives every student new chances. A programme's page speaks of a fee by the assessment's kind (free: the chance is returned, no case; refunded: it was refunded). Approving a refusal, a lapsed offer or a stop says that the teacher's share becomes due after the complaint window. A rate set by hand reads «محدَّد يدويًا منذ {n} يومًا». Acceptance: one case for each text.
  - Batch: A2, lane F.
  > **Done.** The panel alone; `feeOf` and `decisionsOf` (`pages/programmes/words.ts`) choose the words. On a closed free programme the page stays silent: it never has an `assessment` release, so `assessmentHeld: false` is no ground for «لم تُعقد». A programme booked without an assessment (`none`) speaks of no fee either, nor offers a case for one.
  > **Follow-up (not built).** The queue's row on `/programmes` still says «لم تُعقد حلقة التقييم» beside a `no_offer` item of a programme booked without an assessment: `programmes.queue` sends no `assessmentKind`.

### Batch B, the app and the texts (added 2026-12-18)

The owner's decisions of 2026-12-16 to 2026-12-18 (`ejazah-tools\full-review-2\owner-decisions.md`; the texts and the four questions approved on 2026-12-18, «موافق عالباقي», in `ejazah-tools\release-plan\batch-b\plan-b.md`, «Texts» and «The four questions»). The design of each task: that plan. One PR, then one native build and one phone trial on the owner's word.

- [x] T074 The average's number comes from the server (the owner's «Settings»; batch B item 11). `money.packageEditor.averageNone` reads `minTeachers` from `packages.averagePrice` with the plural rule; a new spec fails when an app text holds a setting's number (the defaults read from the registry); the panel's `price_average_min_teachers` becomes «فورًا» with no note. Acceptance: the new spec, red on today's «3 شيوخ».
  - Batch: B, lane H.
  > **Done (batch B, lane H, 2026-12-18).** `averageNone` writes `minTeachers` from `packages.averagePrice` with the plural rule (no line while an answer carries none). `apps/mobile/src/i18n/settings-numbers.spec.ts` reads every setting's default from the server's registry and fails when an app text, its placeholders and plural keys aside, holds that number followed by the setting's unit (for a count, the thing counted); `آخر 7 أيام` and `كل 4 أسابيع` are allowed by name. The panel's `price_average_min_teachers` applies «فورًا» with no note; the note `average` is gone from `applies.ts` and both catalogues.
- [x] T075 No pounds to a student outside Egypt (T067's app side; the owner's decision of 2026-12-16). Where the local price is absent the price is not drawn, never pounds: `ProfilePackage.tsx`, `ProgrammePanel.tsx`, `checkout/price.ts`, `TeacherCard.tsx`, `NextMonthSection.tsx`, `ProgrammePackage.tsx`. Acceptance: a SAR student sees no «ج.م» on any of them; Egypt unchanged.
  - Batch: B, lane H.
  > **Done (batch B, lane H, 2026-12-18).** App side only, no server field. An amount is drawn only as served in the student's currency (`price`, `lowestPerSession`, `sessionPriceRange`, `assessmentPrice`, `offer.price`, the next month's `total`/`unit`), else not at all: checkout and its outcomes (no total row; «ادفع» bare, new key `student.checkout.payNoAmount`), the card's «من», the profile's packages, the programme card, the offer's rows, buttons, months and lapsed fee, «تغيير البطاقة»'s month, the next month's summary. An offer from before the quotes keeps its pay choices and months' sessions, with no amount, so no consent ticks (paid by hand). A package of the shape before (`discoveryFixedPackage`, pounds alone) shows no price to anyone, Egypt included. Egypt's quoted amounts read through `formatMoney` («Egyptian pounds» in English). Specs: `no-pounds.spec.tsx`, `panel.spec.tsx`, `frames-rest.spec.tsx`, `next-month-frame.spec.tsx`; the Egyptian specs quote their offers in pounds (`programme/__tests__/egypt-quote.ts`).
  > **Follow-up under T075, done (batch B, lane H, 2026-12-18, the integration's word).** `discoveryFixedPackage` gains the additive `price` and `perSession` (`studentPrice`), answered by `discovery.teacher` only to a student who reads pounds (payable, currency EGP; `readsPoundsOf`, no rate read), and the profile draws them: Egypt's fixed packages show their price and a session's again; any other student none. Specs: `discovery-fixed-price.spec.ts` (two mutants), contracts `discovery.spec.ts`, `no-pounds.spec.tsx`.
  > **Follow-up under T075, the checkout, done (batch B, lane H, 2026-12-18, the integration's word).** `pricedFor` gives a package of the shape before its pounds as the summary's `price` where the hold's country is a payable one of the pound, so Egypt's checkout draws its total row and amount as before; elsewhere none, and no dollars. No contract field. Spec: `checkout-reads.service.spec.ts` (two mutants).
  > **Follow-ups under T075 (1) and (2), done (batch B, lane H, 2026-12-18, the integration's word).** (1) Discovery's card of a teacher with fixed packages alone answers Egypt its cheapest session in pounds (`cheapestOf`, by `readsPoundsOf`). (2) `checkout.status` of a fixed-package enrollment answers its snapshot's pounds as `price` where its holds' country is one of the pound (`enrollmentHoldCountry`, the hold's `country_code`; no migration): Processing, PaymentSuccess, PaymentSlotUnavailable. Specs: `discovery-fixed-price.spec.ts`, `checkout-reads.service.spec.ts` (three mutants).
  > **Follow-up under T075 (not built):** an enrollment or offer from before the quotes (the next month's section, the offer, the lapsed fee) shows Egypt no price; data from before the country batch only.
- [x] T076 The paused student reads why (T073). `paused.cause` `currency_not_chargeable` reads «توقّف الدفع لأن الدفع غير متاح في بلدك الآن. تواصل مع الدعم إن احتجت مساعدة.»; any other pause as today. Acceptance: unit on each.
  - Batch: B, lane H.
  > **Done (batch B, lane H, 2026-12-18).** `gates.ts` reads `paused.cause` (`pausedForCurrency`); the panel's pause banner says `programme.student.pausedCurrency` for `currency_not_chargeable`, and the dated pause line otherwise. Specs: `panel.spec.tsx`, `gates.spec.ts`.
- [x] T077 The words of T048 (3)'s refusal (`SLOT_OVERLAP`, `overlaps_time_in_use`) in the weekly times and the make-up times: «هذا الوقت ما زال محجوزًا لطالب في موعد أغلقته. يمكنك فتحه بعد أن يتحرر.». Acceptance: unit.
  - Batch: B, lane H.
  > **Done (batch B, lane H, 2026-12-18).** `makeup-times.ts` reads `SLOT_OVERLAP` with the cause `overlaps_time_in_use` (`overlapsTimeInUse`): the make-up times' create says `teacher.makeupTimes.editor.error.timeInUse`, the weekly times' editor (`SlotEditor`, create and update) `teacher.availability.editor.error.timeInUse`; any other overlap as before. Specs: `makeup-times.spec.ts`, `availability.spec.tsx`.
- [x] T078 The programme's pages from the assessment to the payment (the third deep review of 2026-12-23 on `develop`: L6-3, L10-1, L10-2, L7-7, L2-4, L10-5; SRS DEC-179). «المحادثة» is back on the page that waits for the offer and on the offer. A refused payment says why over «ادفع», not under the page. The offer's count stays empty until a digit is typed, and «إرسال العرض» is off meanwhile: 24 used to become 200. The teacher whose time to offer has passed reads that the decision is the Administration's. The waiting sentences are true for a missed assessment and for a late offer.

### The open offer (the owner's decision of 2026-12-23; SRS DEC-183; ERD changelog row 135)

- [x] T079 The teacher's time to send the offer is open, and a late one is reported. The owner: «انا شايف ان العرض يبقى وقت ارساله مفتوح … ويكون الطالب يقدر يشتكي على تاخر العرض بزر يظهرله بعد 24 ساعة», then «موافق على الكل» on the four written steps. Three settings: `programme_offer_limit_hours` (0: open), `programme_offer_hours` (24: late), `programme_offer_quiet_days` (7). The teacher is asked as the assessment ends and reminded once late; from then the student may press «الإبلاغ عن تأخر العرض» (`programme.reportLateOffer`), which opens the `no_offer` item and reminds the teacher; an offer sent withdraws the item. A held assessment closed with no offer: the fee back whole by an administrator, nothing to the teacher. Migration `20261223100000_open_offer`. Acceptance: `tests/db-integrity/late-offer.spec.ts`, `programme-windows.spec.ts`, `programme-releases.spec.ts`, the attacks on `programme.reportLateOffer` in both directions; the unit and screen specs beside the code.
  > **Kept as it was, told to the owner with the pictures.** An assessment the student missed: the fee kept, the teacher's share due. A free assessment closed with no offer is given back by an administrator by hand. While the time is open the «did not happen» claim keeps its own 48 hours.
  > **Amended after the review's first round (the owner, 2026-12-24, «نرجعله ال 500 على اساس ايه»; SRS DEC-183 as amended).** A package booked with no assessment closes with nothing refunded and no case; the panel says so (`feeOnClose` in place of `returnsFee`). Closing opens no case for a fee refunded whole, nor beside an open case that settles it (`feeOnCloseOf`). The Terms' line on the fee (§7) says the same.
  > **Amended after the review's second round (the owner, 2026-12-24, «موافق عالكل»; SRS DEC-183 as amended).** While the paid assessment is under dispute nobody knows whose the fee is, so the request is not closed (`dispute_open`, `feeOnClose` `awaits_ruling`); the panel says to rule the dispute first. A dispute raised after the close and won opens the fee's case with the ruling (`openFeeCaseAfterRuling`, `fee-after-ruling.ts`; the ruling, its revision and a correction). The panel's older paragraph on the fee and its case button show only where the close returns it. Acceptance: `tests/db-integrity/late-offer-dispute.spec.ts`.
  > **Amended after the review's third round (the owner, 2026-12-24, «موافق عالكل»; SRS DEC-183 as amended).** (1) A video outage recorded after the close sends the missed assessment to the review: any outcome but the student's absence opens the fee's case, once ever (`settleFeeAfterReview`, `sessions.review.resolve`). (2) While the dispute is open the panel no longer says the assessment was not held: `assessmentDisputed` takes the place of `assessmentHeld` on the item, in the queue and on a closed programme, each with one line; the fee is called the student's only where the close returns it. (3) A closed programme offers a case by hand only while none is open on the fee (`feeCaseOpen`) and no dispute waits. (4) A ruling revised back to the student's absence says that the fee's case stays open (`disputes.revise`, `notUndone` `fee_case_open`).
  > **Amended after PR #188's second review, finding 1 (2026-12-24; SRS DEC-183 as amended).** The close leaves the fee to an open case, the system's `no_free_makeup_time` or `makeup_refused` among them; since 004:T113 a ruling that owes no make-up dismisses that case, and nobody asked for the fee. `settleFeeAfterRuling` is now handed the case the ruling dismissed (`closedCaseId`) and asks booking then too, unless the outcome is the student's absence, which keeps the fee. A case already decided is never the ruling's to dismiss, so its fee is not asked twice; nor is it after a teacher's dropout (`onlyNoOffer`), whose own case showed the fee while he was recorded absent. Tests: `late-offer-dispute.spec.ts` («closed while the system’s case for a make-up decides the fee»).
  > **Amended after PR #188's third review, findings 1 to 3 (2026-12-24; SRS DEC-183 as amended).** (1) With two disputes open, on the assessment and on its make-up, the first ruling closed the system's case and stopped at `awaits_ruling`, and nobody asked again. `openFeeCaseAfterRuling` now asks `feeOwedAfterRuling`: another dispute open on the chain does not hold the case back, unless the session under it is recorded as the student's absence, whose ruling asks for the fee itself. The close still waits for every ruling. A last ruling that says the student was absent leaves the case open for an administrator. (2) After an outage's review of a request closed for want of an offer, every open case counts, as at the close, so one opened by hand stays alone; after a ruling, and after a teacher's dropout, only one that holds a make-up. While the assessment waits in the review queue (`assessmentWaitsForOf`, `review`) the item, the queue and the closed programme say neither held nor not held, so the panel shows no line on the fee and no button. (3) Tests: `late-offer-dispute.spec.ts` (two disputes in each order, with the system's case, without it and after a dropout; the outage's four results on a request closed on the system's case; the case opened by hand during the review), `programme-close.service.spec.ts`, `programmes-reads.service.spec.ts`.
  > **Amended after PR #188's fourth review, Minors 1 to 3 (2026-12-24, the owner, «صلّحهم وارفع»).** (1) While the assessment waits in the review queue its open item says so (`assessmentUnderReview`, on the item and in the queue), where the panel read the silence of both fields as a late offer and blamed the teacher; a closed programme stays silent. (2) The fee's case on a request closed for want of an offer, which shows no amount, says that another objection still waits (`payments.caseAmount`, `awaitsRuling` with no `amount`), and that the fee is not refunded if the student is found to have missed the assessment. (3) Tests for a case opened by hand on another matter, which decides no fee after a ruling nor after a teacher's end: `late-offer-dispute.spec.ts`, `case-amount.service.spec.ts`, `programmes-reads.service.spec.ts` and the panel's.

### The assessment’s fee when the student comes back (the owner’s words of 2026-12-23; SRS DEC-186; ERD changelog row 136)

- [x] T080 The fee of an assessment the student did not go on from comes off the next package. The owner: «بالنسبة لموضوع لو مدفعش ده انا مقلتش عليه ان الخصم يتشال / لازم نصلح الحتة دي كويس». A student whose offer lapsed, or who declined it, and who books the same teacher on the same track with no assessment, pays the offer less that fee: 500 and 5,000 leave 4,500, with no time limit, once for each assessment. `programmes.fee_from_enrollment_id` names the earlier programme, written at the booking or, where none was free then, as the offer is sent; a unique index holds it to one open or paid programme. Every reader of the fee asks `feeEnrollmentOf`: the offer’s quote, the teacher’s expected share, the payment in full and by month, the automatic charge, `programme.get`, the case of an ijazah teacher’s withdrawal. The student reads it on the teacher’s page and in the booking sheet (`carriedFee`), while they wait, on the offer, on the lapsed one and before they decline (`feeCarries`); the panel on both programmes. Migration `20261223200000_fee_carried`. Acceptance: `tests/db-integrity/carried-fee.spec.ts` (both tracks, by month, declined, twice lapsed, once only, found at the offer, refunded, another teacher); the unit and screen specs beside the code.
  > **Kept as it was.** The teacher’s share of an assessment not gone on from is released as DEC-94 says. A paid assessment booked again deducts its own fee alone.
  > **Amended after the review's first round (2026-12-24).** A carried fee refunded between the booking and the offer is carried no more: as the offer is sent it is looked for again (`writeCarriedFee`), and the waiting student reads none meanwhile.
  > **Amended after the review's third round (2026-12-24).** The teacher's page reads the fee by that rule in both places, so a fee found before the offer is 0 to them, as in every state (T073).
  > **Amended after the review's second round (2026-12-24).** One rule says which fee a waiting package carries now (`carriedFeeNow`), read by the offer, the student, the teacher's form and the panel; the panel says «taken off» only once an offer is sent.

### The review of every case (the review of every case, 2026-12-24, approved by the owner; SRS DEC-198, DEC-199)

- [x] T081 The time to pay stands still while a suspension is open (B-C1; SRS DEC-198; FR-706 as amended). When a `teacher_suspended` or `student_suspended` case closes with the enrollment going on and no other is open, `pay_by_at` of an `offered` programme moves by the time since the sooner of the open suspensions began, or since the offer where that is later; an offer’s and a renewal’s alike, in the reinstatement’s own transaction. The app’s deadline and its reminder follow. Tests: suspended over the deadline, twice in one window, both parties at once, a suspension that ends the enrollment.
  - Done (2026-12-24): `EnrollmentSide.resumePayWindow`, called as a `teacher_suspended` case closes by the reinstatement and a `student_suspended` one by `cases.resolve`, the two closes that leave the enrollment going on. The time counted is the last unbroken one some case stood open, from the offer or an administrator’s extension where that is later. A renewal has no session, and clearing its student’s case failed for that: its parties are now read from the enrollment.
- [x] T082 The assessment’s fee when it is the teacher who does not go on (B-C2; the owner, «الـ500 ترجع للطالب كاملة، والمعلم ياخد 0. بس مفيش حاجة بترجع تلقائي ، يظهر للإدارة ، الطالب يقدر يعترض برضو»; SRS DEC-199). On recitation, a programme closed by the teacher’s dropout with nothing paid but its assessment: `case-amount.rules.ts` shows the whole fee as the refund due and 0 for the teacher, and `share-release.rules.ts` releases nothing, unless the student missed the assessment. The case is the one the end opens today; the administrator refunds by hand and records it. The student’s page of the ended enrollment says that the administration reviews the fee, and names the support. The Terms (§7) and their date, with `terms_version`'s default beside it: a spec holds the two to one date.
  - Done (2026-12-24): `assessmentGoesBack` (`share-release.rules.ts`) is read by the case’s amount, which marks it `assessmentOnly`, and by the excused release, whose cap is then 0; no release was ever planned on that close, so none changed. An end that covered the teacher’s suspension is the same, and with the rest paid its case shows the teacher 0, as the release already paid (the owner’s «موافق عالكل», 2026-12-24). `programme.get`’s `feeReview` puts the line and the support on the student’s page, for DEC-183’s case too. The Terms are written apart.
  - The objection won after the case was closed (2026-12-24, PR #188's first review, finding 1; SRS DEC-199): `openFeeCaseAfterRuling` also asks payments' `feeLeftByDropoutOf`, handed in by `main.ts` (R-208), so a ruling, its revision, a correction or an outage's review that says the student did not miss the assessment opens the `assessment_refund_request` case, which shows the dropout's amount. The case still open follows the ruling, and none opens on the ijazah track, whose case showed the whole (DEC-85), nor where the fee was refunded whole. After an outage's review the outcome before it is not known, so a case that was closed having shown the fee may be asked once more; an administrator closes it. `payments.caseAmount`'s `awaitsRuling` says on the case that a session is under dispute. Tests: `late-offer-dispute.spec.ts`.
  - PR #188's second review, findings 2 to 4 (2026-12-24): after a ruling, an open case for a make-up counts as deciding the fee only while it holds one (`casesHoldingRemedies`), so a case opened by hand on another matter stops nothing; at a close, on the panel's closed programme, and after an outage's review of a request closed for want of an offer (the third review, finding 2), every open one still counts, since the panel's own button opens such a case for the fee. `pricing-binds.spec.ts` reads `main.ts`'s `feeLeftByDropout`. The Terms' §7 says that a student who missed the assessment is not refunded when no offer comes either.
- [x] T083 A student who waits for an offer with nothing paid may cancel (B-C4; SRS DEC-199). The app’s cancellation on the waiting page for a free assessment and for a package booked again; the server refuses it from one who paid the fee once the offer is late (B-C5: they report it), which no app sends today.
  - Done (2026-12-24): the waiting page shows «إلغاء الطلب» once the assessment is over (or there was none) and it was not paid for, late or not; its confirmation says the time is freed, a free assessment stays counted, and an earlier fee stays the student’s (`programme.get`’s `feeCarries`, answered now while the offer is awaited too). `programme.cancel` refuses `offer_late` to one who paid the fee, from the instant the report opens.
- [x] T084 What a ruling adds to an ended enrollment’s refund is asked for (PR #188’s first review, follow-up 2; the owner, «في طلب الدمج الجاي»; SRS DEC-203). A package paid whole, its teacher gone, the case of the end closed after its refund; then an objection to a lesson recorded as the student’s absence is ruled the teacher’s, or that nobody came: that lesson’s price is due too, and no case said so. Ruled as held, nothing more is due: the student took it.
  - Done (2026-12-24): a ruling, its revision, a correction or an outage’s review that says a lesson counted as taken was not opens the case `ruling_after_close` in its own transaction (booking’s `openEndCaseAfterRuling`), where payments’ `refundLeftByEndOf` finds the end’s due above what was refunded and no open case that shows it (on a close for the student’s fault, where the refunded sum may be the administrator’s own decision, unless the whole was refunded: DEC-91). The case shows the end’s amount as it is now, the refunded sum beside it, and a line that the difference is what is left. A revision back answers `end_case_open`. None on the ijazah track’s dropout (DEC-85), on an enrollment restored since, or where only the assessment was paid (T082’s case). It covers every end whose case shows the lessons not taken, not the teacher’s dropout alone. Tests: `tests/db-integrity/ruling-after-close.spec.ts`; the unit and panel specs beside the code.
  > **Amended after PR #189’s first review, Minors 1 to 3 (2026-12-24, the owner, «صلّحهم وارفع»; SRS DEC-203 as amended).** (1) On a close for the student’s fault the case’s line asked for the difference between the due and what was refunded, which the administration’s own decision may have taken below nothing: there the line asks for that lesson’s price (`caseAmount.afterCloseFault`). (2) A session in the review queue counts as not taken in the amount, and nothing said so: `payments.caseAmount` answers `awaitsReview` (additive) beside `awaitsRuling`, on every amount that follows the outcomes and on the fee’s case with no amount (T079), each with a line of its own. (3) After an outage’s review the case opened once ever, a rule copied from the assessment’s fee, which is one sum: with a second lesson owed after the first one’s case was decided, nobody was told. `onlyFirst` is gone from `openEndCaseAfterRuling`; what `refundLeftByEndOf` answers is enough. Tests: `ruling-after-close.spec.ts`, `case-amount.service.spec.ts`, `end-refund.service.spec.ts`, `fee-after-ruling.spec.ts`, the panel’s `case-amount.spec.tsx`.
  > **Amended after its second review, Minors 1 and 2 and the follow-up (2026-12-24, the owner, «صلّحهم وارفع»; SRS DEC-203 as amended).** Words only: on a close for the student’s fault the case asks for what is left to refund of the due, names no sum and says to close it where nothing is left; on every other end it asks for the difference only where there is one, and no longer says that the due grew. `docs/CASES.md` names «الاعتراضات» where a dispute is ruled. A new case still opens where a review confirmed what the session was and less than the due was refunded; keeping the outcome from before the outage would spare it, and waits.
- [x] T085 The assessment’s fee is one price in Egypt and another in every other country (the owner, «أيوه، ضيفه في طلب الدمج الجاي»; SRS DEC-204; FR-704 and FR-804 as amended). Two §3.14 settings a track, read by the country the hold is priced in: the teacher’s page, the summary, «ادفع» and the quote it freezes. A track is closed while either is unset. The panel shows the four with what each does, and both in the free offer’s dialog.
  - Done (2026-12-24): `assessmentFeesOf` reads a track’s two fees, none while either is unset, and `feeInCountryOf` picks one by the hold’s or the request’s country; the teacher’s page, the summary, «ادفع» and the frozen quote read it, in dollars too where nothing is payable. A hold with no country is read in pounds, at Egypt’s. Egypt’s 50 % (DEC-150) still comes off its fee: $3 is 75 EGP. Settings `assessment_price_egypt_usd_cents` and `recitation_assessment_price_egypt_usd_cents`, 0 by the seed, no migration; the keys of before are the other countries’. No contract and no mobile change. Tests: `tests/db-integrity/price-quotes.spec.ts` (Egypt, Saudi Arabia, Kuwait, from the hold to the frozen quote; either fee unset closes both countries), the unit and panel specs beside the code.

## Dependencies and Execution Order

- **B-P1:** T001 first; T002 and T003 in parallel lanes; T004 and T005 after T001 and T003; T006 after T005.
- **B-P2:** T007 after T006; T008 and T009 after T007 (T009 after T006's no-hold path); T010 and T011 after T009; T012
  after T011.
- **B-P3:** T013 first; T014 after T013; T015 after T014 and T008; T016 after T015; T017 after T015, T011 and T013;
  T018 after T017.
- **B-P4:** T019 to T021 after their procedures; T022 after every procedure; T023 last.
- **B-FA:** T024 first, alone; T025 with T026 (one lane) beside T027, after T024; T028 after T026 merges (`programmes.service.ts`); T029 after T027 merges, beside T028; T030 and T031 after T028 and T029; T032 (added 2026-12-01, SRS DEC-120) after T027: its API and migration in lane m, its panel with T031 (lane a), its dues label with T030 (lane p); T033 (added 2026-12-01, FR-763) after T029 and T032's API; T034 (added 2026-12-01, FR-764) after T033; T035 (added 2026-12-01, FR-765) after T034; the integration last. *(2026-12-02: T033 to T035 added to this line.)*
- **B-MW:** T036 and T037 (lane a) beside T038 (lane b, admin only); T039 after T036 (lanes c1 and c2, c2 importing c1's `enrollment_slots` reader); T040 after T039 merges (`confirm-enrollment.ts`); T041 after T040; T042 after T041 merges (the request service); T043 and T044 after T039's contracts and T041/T042's; T045 after T041 (`ejazah-tools\track2\b-mw\lane-plan.md`). *(2026-12-03, the owner's A4: T046 after the T040–T042 chain merges (`book-again.service.ts`, the offer, the months); its «باقة تسميع» string may ride in lane f with T043/T044.)*
- **The country batch (2026-12-15):** T053, then T054, alone, first. Then three lanes: (A) T055, T056, T057, one after the other, all in `pricing`; (B) T058, then T059 after T056 merges; (C) T060 after T056 and T057 merge, then T061, T062, T063 in that order (`checkout.service.ts` and `order-events.service.ts` have one writer). T064 after T056's header, once the owner allows the library's download. T065 after T057's and T062's contracts. T066 last.
- **Two tracks:** this file is track 2's (`tracks-coordination.md` §2). Shared with track 1 (sessions' area,
  coordinated as T112 was):
  - `kernel.md` (T006's row);
  - `jobs/confirm-enrollment.ts`;
  - `sessions/generation.service.ts`, `completion.service.ts`, `restore.service.ts`.

## Batches

| When | Batch | Tasks | What |
|---|---|---|---|
| 11/21–11/22 | B-P1 | T001, T002, T003, T004, T005, T006 | Schema, settings and the switch, contracts, prices, the assessment, the confirm step by kind |
| 11/23–11/24 | B-P2 | T007, T008, T009, T010, T011, T012 | The offer, the 48 hours and the refusal, the first payment, the completion gate, the releases, the case amounts |
| 11/25–11/26 | B-P3 | T013, T014, T015, T016, T017, T018 | Saved cards and the close hook, the automatic charge, the sweep, renewal, the stop and the reopen, the reads |
| 11/27–11/29 | B-P4 | T019, T020, T021, T022, T023 | The phone, the panel, the adversarial reach, the close |
| 12/1 | B-FA | T024, T025, T026, T027, T028, T029, T030, T031, T032, T033, T034, T035 | The free assessment, recitation as a programme, the assessment's money and postponement, and the excused release on a recitation teacher's dropout (SRS DEC-115 to DEC-120; added 2026-12-01, alone and first: the owner, 2026-11-30); the top switches, the per-track package-creation switches, and the 72-hour pay window with recitation as one month (T033 to T035, added 2026-12-01, SRS FR-763 to FR-765; added to this row 2026-12-02) |
| 12/2– | B-MW | T036, T037, T038, T039, T040, T041, T042, T043, T044, T045, T046 | Multiple weekly times (1 to 7, never two on one day), the months 4N, the mid-subscription swap, the next month at a recitation renewal, every setting in three steps; track 2, alone; the ijazah track booked again and the assessment's notes (T046, added 2026-12-03, SRS DEC-127, DEC-128) |
| 11/30–12/1 | — | — | The programme's own money review, at the full review's depth, and its fixes (`PLAN.md`, «The calendar to the closed test», 2026-11-21; the fallback to v1.1 is removed, DEC-92 as amended). It checks, among the rest (PR #153's review, round 4): the close hook's lock order (the follow-up under T006), and that the webhook matched by merchant reference writes `gatewayOrderId` (T014) |
| 12/15– | country | T053, T054, T055, T056, T057, T058, T059, T060, T061, T062, T063, T064, T065, T066 | Dollar prices, the student's own currency by their Play country, the daily rates, the country discount, the instalment fee, the share of the EGP received (SRS DEC-147 to DEC-153; ADR 0031) |
| 12/17– | A1 | 006: T067, T068, T069, T070, T071, T073, with the existing lines named in its section; 003: T144, T145, T146, T147, T149, T120; 004: T096, T097, T098, T099; 005: T043, T044, T045, T047; 002: T224 | The deep reviews' fixes of money, booking and lessons, in three lanes; merged C, A, B (SRS DEC-154 to DEC-162 without DEC-159; ADR 0032) |
| 12/17– | A2 | 002: T215, T216, T217, T218, T219, T220, T221, T222, T223, T225; 003: T148; 004: T100, T101, T102, T103; 005: T041, T042, T046; 006: T072 | The deep reviews' fixes of the panel and the platform, in three lanes; merged D, E, F, then 002:T225 (SRS DEC-159; ADR 0019 as amended) |

- **B-P1 is cut from `develop` after PR #155 merges** (T001's `programme_request_kind` carries `pay_blocked`).
- **Shared with R1a on the same days** (`specs/002-identity/tasks.md`, T174's two tables): the migration order, the
  ERD's numbering, the seed's counts (T001: tables 45 → 48; T002: settings 95 → 103) and the settings registry.
  `tracks-coordination.md` §2 holds: the numbers are agreed between the two review sessions before either merges, and
  both migrations are proven on one database at integration (PR #155's review, round 1, N1).
  > **W5 note (B-P1, 2026-11-22).** At the second merge with R1a: `CheckoutSteps.currentHold`'s type
  > (`payments/checkout.service.ts` ~`:208`, R1a's region) names `programme` beside `now` and `leadHours` (B-P1's
  > `checkout.current` reads it through `HoldTerms` meanwhile); the counts become tables 50, settings 107,
  > `migrate-from-empty` 53, the ERD footer and `module-tables.json` 53.
