# Jobs: Phase 4 additions

Each job follows the jobs README: identifiers-only payloads; stores from module entries; windows read from settings on
every run; a double-run spec through `runOnceAndTwice` (R-API-14).

| Job | Kind | Payload / schedule | What it does | Idempotent by |
|---|---|---|---|---|
| `render-certificate` | on demand | `{ ijazahId, generation }`, `jobId` = `<ijazahId>-<generation>` (BullMQ 6 refuses `:` in a custom id, `job.js:912`; a UUID's dashes leave the generation the last segment; B46, the review session's ruling on lane C) | renders the PDF with the Typst CLI (R-401), puts it in storage with its pages' pictures beside it (002:T240; `<generation>.page-<n>.png`; pictures that cannot be drawn or kept are logged and left), sets `ijazahs.rendered_at` for that generation (the administrators' queue shows it ready to sign off) | `rendered_at` set, or a newer generation → no write |
| `render-certificate-preview` | on demand, by `teacher.ijazahRequests.previewImage` while it waits (005:T036) | `{ teacherUserId, enrollmentId }`, `jobId` = `preview-<teacherUserId>-<enrollmentId>`, priority 1 (after every job added with none), one attempt, removed when it ends | draws the request's certificate, marked «معاينة», from the rows as they are, and hands its pages, encrypted, to Redis until the ask's end, 60 s after it was made; writes no table and no storage | no ask waiting, or its picture already drawn → nothing drawn |
| `deliver-notification` | on demand | `{ notificationId }` | sends to each of the user's device tokens through `PushPort`, sets `pushed_at`, removes stale tokens; a push that the other party waits (005:T052, 2026-12-24) goes at high priority with the seconds its join window has left, and is skipped once they passed | `pushed_at` set → skip |
| `send-reminder` | sweep, every minute | none | records `session_reminder` for each (session, user, offset) whose `scheduled_start_at - offset <= now < scheduled_start_at` and that has no row yet, so a run after downtime catches up; skips sessions no longer scheduled; read through ERD §14's `sessions (scheduled_end_at) WHERE status = 'scheduled'` index, bounded by end time; a session booked inside an offset's window gets that reminder on the next run (R-407). Then (005:T052, 2026-12-24, SRS DEC-192), of the `scheduled` sessions begun at least `session_waiting_push_minutes` ago whose `join_window_minutes` have not passed, records one `session_teacher_waiting` or `session_student_waiting` to a party with no `joined` event while the other is in the room, under the offset 0; 0 minutes records none | `session_reminders` primary key |

`reresolve-session-instants`' hook (`:181-182`) is reworded to point here: the sweep reads the committed instants, so
nothing is rescheduled (R-407).

The lint rule `no-push-outside-job` already confines `PushPort` to jobs; its allowed file becomes
`deliver-notification.ts` (its spec names `send-reminder.ts` today, `tests/lint-plugin/no-push-outside-job.spec.ts:89`).
