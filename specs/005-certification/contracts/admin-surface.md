# Admin surface: Phase 4 additions (admin router)

`adminProcedure`: throttled before the transaction, audited on it (R-API-12), live events flushed after commit.
Mutations carry an `idempotencyKey`, and their scopes are listed in `idempotent-procedures.ts`. Schemas live in
`packages/contracts/src/admin/{ijazahs,reports,gender-flags,settings}.ts`. The audit target is a kind word and an id,
never a name (FR-ADMIN-17).

| Procedure | Input | Output | Limit | Audit action |
|---|---|---|---|---|
| `ijazahRequests.list` | `{ status?, cursor? }` | page of `{ requestId, teacher, student, subject, status, sentAt, teacherStanding }` | default | `ijazah_requests.listed` |
| `ijazahRequests.get` | `{ requestId }` | the request, its frozen chain and names, `teacherStanding: { status, reason? }`, a link to the frozen signature | default | `ijazah_request.viewed` |
| `ijazahRequests.approve` | `{ requestId, idempotencyKey }` | `{ ijazahId, certificateNumber }` | `rate_limit_ijazah_decision` | `ijazah.issued` |
| `ijazahRequests.reject` | `{ requestId, reason, idempotencyKey }` | void | `rate_limit_ijazah_decision` | `ijazah_request.rejected` |
| `ijazahs.list` / `ijazahs.get` | filters / `{ ijazahId }` | the record, `revoked`, `rendered` | default | `ijazahs.listed` / `ijazah.viewed` |
| `ijazahs.signOff` | `{ ijazahId, idempotencyKey }` | void | `rate_limit_ijazah_decision` | `ijazah.signed_off`; refused `not_rendered`, `revoked`, `already_signed_off` (DEC-72) |
| `ijazahs.rerender` | `{ ijazahId, reason, idempotencyKey }` | void | `rate_limit_ijazah_decision` | `ijazah.rerendered`; refused once signed off or revoked |
| `ijazahs.revoke` | `{ ijazahId, reason, idempotencyKey }` | void | `rate_limit_ijazah_decision` | `ijazah.revoked` |
| `ijazahs.bar` / `ijazahs.liftBar` | `{ targetUserId, reason, idempotencyKey }` (B46: the no-authority-in-input lint refuses `userId`; `admin/documents.ts:18-19`'s precedent) | void | `rate_limit_ijazah_decision` | `ijazah_bar.set` / `ijazah_bar.lifted` |
| `ijazahs.barred` | `{ cursor? }` | page of `{ barId, student, reason, barredAt, barredBy }`, the open bars, newest first (B49, Q-P2 (b)) | default | `ijazah_bars.listed` |
| `users.setCertificateName` | `{ targetUserId, name, reason, idempotencyKey }` | void | `rate_limit_ijazah_decision` | `user.certificate_name_set` (no name in the entry) |
| `reports.list` / `reports.get` | `{ status?, cursor? }` / `{ reportId }` | queue and detail, links to the session or enrollment | default | `reports.listed` / `report.viewed` |
| `reports.resolve` | `{ reportId, outcome: 'actioned' \| 'dismissed', note, idempotencyKey }` | void | default | `report.resolved` |
| `reports.chat` (005:T034, R1a; SRS FR-SESS-13 as amended, DEC-100) | `{ reportId, enrollmentId, cursor? }` | the page `disputes.chat` answers (newest first, each sender by role); `reports.get` answers `chatAvailable` (open and naming an enrollment). Refused: unknown report `NOT_FOUND`; not open `CONFLICT` `not_open`; a profile report, or an `enrollmentId` other than the report's, `NOT_FOUND`. Read-only, no lock; moderation's `ReportChat` port bound in `main.ts` to chat's `createDisputeChat()` | default | `chat.read` on the enrollment, one entry per page read (as `disputes.chat`) |
| `reports.chatFileLink` (2026-12-08, 004:T088; SRS FR-SESS-13 as amended, DEC-129) | `{ reportId, enrollmentId, messageId }` | `{ url, expiresAt }`, one signed link per press, valid `document_link_ttl_seconds`. Refused as `reports.chat` is; a message of another enrollment, with no file or purged `NOT_FOUND` | default | `chat.file_view` on the enrollment, the `messageId` in `after`, one entry per press |
| `genderFlags.list` / `genderFlags.get` | queue / `{ flagId }` | the flag; on `get`, the enrollments a correction would end (a preview count and one line per enrollment: subject, sessions, the other party; B49, Q-G1 (b)), composed in the admin module (R-409); on `get`, `flagged?: { displayName \| null, role \| null, declaredGender }` (005:T041) | default | `gender_flags.listed` / `gender_flag.viewed` |
| `genderFlags.raise` | `{ userId, reason, reportId?, idempotencyKey }` | `{ flagId }` | `rate_limit_gender_decision` | `gender_flag.raised` |
| `genderFlags.dismiss` | `{ flagId, reason, idempotencyKey }` | void | `rate_limit_gender_decision` | `gender_flag.dismissed` |
| `genderFlags.correct` | `{ flagId, reason, seenDeclared?, idempotencyKey }` | `{ endedEnrollments: number }` | `rate_limit_gender_decision` | `gender.corrected` ⚠️ irreversible ends; `seenDeclared` is compared, never written: `CONFLICT` `seenDeclared` `gender_changed` (005:T041) |
| `genderFlags.fraudBan` | `{ flagId, reason, seenDeclared?, idempotencyKey }` | void | `rate_limit_gender_decision` | `gender.fraud_banned` ⚠️; `seenDeclared` is compared, never written: `CONFLICT` `seenDeclared` `gender_changed` (005:T041) |
| `settings.list` | void | every registry key: value, default, bounds, unit, group, SRS row | default | `settings.listed` |
| `settings.update` | `{ key, value, reason, idempotencyKey, acceptedWarnings? }` | `{ key, value }` | `rate_limit_settings_update` | `setting.changed` (before and after); a rule between settings broken (002:T220): `CONFLICT` `value` with `settingPairRefusal`, or `acceptedWarnings` with `settingPairWarning` until the input names it |

`ijazahRequests.approve` writes the ijazah and enqueues `render-certificate` after commit (R-402).
`genderFlags.correct` and `.fraudBan` are composed in the admin module (R-409), run on one transaction with the lock
order of R-409, and record one row in `specs/004-sessions/contracts/kernel.md`.
