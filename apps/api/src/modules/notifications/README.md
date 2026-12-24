# notifications

## Owns

`notifications`, and since Phase 4 (T001 of specs/005-certification) `session_reminders`

Listed in `packages/config/module-tables.json`. Reaching a table outside this list fails the build citing R-API-6.

## Never

Deliver push outside the queued job (R-API-15). Put personal content in a push payload; identifiers for deep-linking only (R-HONEST-5).

## Shape

`notification-writer.ts` holds the rule (T005 of specs/005-certification): `NotificationWriter.record(tx, …)` writes a row on its producer's transaction, for the nine v1.0 kinds only (by type; 005:T047 added `certificate_name_requested` and `programme_offer_received`, 006:T079 `programme_offer_requested` and `programme_offer_late`, to the teacher, 005:T052 `session_teacher_waiting` and `session_student_waiting`, 005:T053 `makeup_proposed`, `makeup_booked` and `session_time_changed`, 005:T054 `time_request_received` and `renewal_opened`) and identifiers only, and enqueues `deliver-notification` on the transaction's after-commit list, refusing a transaction with none bound. `notifications.repository.ts` holds every query (`insert`, `find`, `markPushed` only where `pushed_at` IS NULL; 005:T017's `remindersOf`, `insertSessionReminder` (`ON CONFLICT DO NOTHING`, false on a held key) and `unpushedCreatedWithin`, reached by `jobs/send-reminder.ts` through `index.ts`). No router in v1.0: the notification centre is v1.1's (T029). _(Amended 2026-12-12, SRS DEC-142: the notification centre moves to v1.0, `specs/005-certification/tasks.md` T029 in the redesign's batch R4, which adds this module's router.)_ `index.ts` is the only import path: `createNotificationWriter` (bound by `main.ts` and `worker.ts`, 005:T016 and T017: sessions' `CancellationNotices`, booking's `PaymentOutcomeNotices` through payments' and the jobs' `notices` and its `OfferNotices` (005:T047) and `ProgrammeNotices` (005:T054), certification's `CertificateNameNotices` (005:T047), and `send-reminder`'s writer; no module imports notifications) and `createNotificationDeliveries` (the job's store, bound by `worker.ts`). The push itself is `jobs/deliver-notification.ts`'s (R-API-15).

## Requirement ids

FR-NOTIF-1, FR-NOTIF-3, FR-NOTIF-4; Phase 4's FR-619, FR-620, FR-621 (R-405, R-406).
002:T248 (SRS DEC-163): `createNotificationCentre` takes `detailsOf`, the port that answers a page's names and times by its rows' ids; the push still carries ids only.
