// @ijazah/contracts (T009): the only shared type surface between apps/api, apps/mobile and apps/admin.
// The admin surface and the user surface are exported separately and must stay disjoint (FR-048, R-API-11).
// Nothing here may be removed or renamed once merged; add and deprecate instead (R-API-9).
//
// Since T018 the package publishes built JavaScript to Node under `dist/` and its source under the
// export condition `@ijazah/source` (as `@ijazah/time` does, T151), because the API's kernel reads
// its lists at runtime; a test or a bundler resolves the source through the condition.
export * from './account.js';
export { AUDIT_LABEL_MAX_LENGTH } from './audit-label.js';
export * from './auth.js';
export { type AuthorityAllowList, authorityAllowList } from './authority-allow-list.js';
export * from './booking.js';
export * from './catalog.js';
// T037 of specs/004-sessions: the `chat` namespace.
export * from './chat.js';
export * from './checkout.js';
export * from './discovery.js';
export * from './empty-input.js';
export * from './enrollments.js';
export {
  type IdempotentProcedure,
  idempotentProcedures,
  isIdempotentProcedure,
} from './idempotent-procedures.js';
// T006 of specs/005-certification: `teacher.ijazahRequests` and the enrollment reads' request.
export * from './ijazah-requests.js';
// 005:T009 (the owner's «موافق», Q-D1): the parties' certificates, `certificates.list` and `.link`.
export * from './certificates.js';
// 005:T011 (B47): `reports.create`, a user's report of another user.
export * from './reports.js';
// 005:T013 (B47): `genderFlags.raise`, a user's flag of another user's declared gender.
export * from './gender-flags.js';
export * from './live.js';
export * from './onboarding.js';
export * from './packages.js';
export * from './password.js';
export * from './payout.js';
export * from './platform.js';
// 006:T054: an amount of a named currency, `moneyAmount`.
export * from './pricing.js';
export * from './sessions.js';
export * from './slots.js';
export * from './teacher-application.js';
export * from './teacher-credentials.js';
export * from './teacher-profile.js';
// T003 of specs/005-certification: the teacher's signature.
export * from './teacher-signature.js';
export * from './teacher-students.js';
// 002:T218: the one rule of what people type.
export * from './text.js';
// 003:T105: the teacher's «مستحقاتي», `teacher.dues.get`.
export * from './teacher-dues.js';
// 006: specs/006-programme (ADR 0024).
// 006:T003: the `programme` namespace, the ijazah programme's assessment, offer and months.
export * from './programme.js';
// 006:T041 (B-MW lane e1; SRS DEC-123, DEC-125): `programme.timeRequests`, the mid-subscription swap.
export * from './time-requests.js';
// 003: specs/003-booking (B-MK).
// 003:T129: the `teacher.makeupTimes` namespace, a teacher's make-up-only times.
export * from './makeup-times.js';
// 005:T029: the `notifications` namespace, the notification centre.
export * from './notifications.js';
