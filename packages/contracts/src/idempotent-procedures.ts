// T018: the procedures a client may retry under an idempotency key (FR-106, R-DB-7;
// specs/002-identity/contracts/kernel.md "Idempotency", app-surface.md "Idempotency").
//
// Keying is a call the handler makes, so this list is what says which procedures key: the kernel's
// idempotency service accepts a scope from this list and nothing else, and the pipeline's output
// leak test (T027) asserts over the contract snapshot that none of these carries a token in its
// output, since a stored outcome is replayed as stored. `onboarding.complete` answers tokens and is
// therefore not here: its single use is the onboarding token's own `jti` mark.
//
// Additive-only once merged (R-API-9): a procedure joins when it is written, none leaves.

/** The keyed procedures of the user surface, by path. */
export const idempotentProcedures = [
  'teacher.application.submit',
  'account.delete',
  'teacher.payout.register',
  // Phase 2 (specs/003-booking/contracts/app-surface.md "Idempotent procedures").
  'teacher.packages.create',
  'teacher.slots.create',
  'checkout.hold',
  'checkout.pay',
  'checkout.retry',
  // Phase 3 (specs/004-sessions/contracts/app-surface.md, "`sessions.cancellation`"; T021).
  'sessions.cancellation.request',
  // 003:T112 (SRS §3.8.6, FR-POSTPONE-1, DEC-90): `sessions.postpone`, keyed as
  // `sessions.cancellation.request` is.
  'sessions.postpone',
  // 006:T029 (B-FA; SRS DEC-118, FR-756): «الجلسة ماتمّتش», the claim and its answer, keyed as
  // `sessions.postpone` is.
  'sessions.assessmentNotHeld.claim',
  'sessions.assessmentNotHeld.answer',
  // Phase 3 (specs/004-sessions/contracts/app-surface.md, "`sessions.dispute`"; T026).
  'sessions.dispute.raise',
  // Phase 3 (specs/004-sessions/contracts/app-surface.md, "`sessions.remedy`"; T031, Q14 (a)).
  'sessions.remedy.counter',
  // Phase 3 (specs/004-sessions/contracts/admin-surface.md, "`cases`"; T064, Q1 (a)).
  'cases.openManual',
  // T059 of specs/004-sessions (admin-surface.md, `disputes.revise` and `sessions.review.revise`):
  // the administrator surface's first keyed procedures, keyed on the kind's transaction (runOn).
  'disputes.revise',
  'sessions.review.revise',
  // T037 of specs/004-sessions (app-surface.md, "`chat`"; B40's conflict check, F3).
  'chat.send',
  // T061 of specs/004-sessions (admin-surface.md, `sessions.restore`): keyed on the kind's
  // transaction (runOn), as T059's are.
  'sessions.restore',
  // T070 of specs/004-sessions (admin-surface.md, `enrollments.releaseSlot`): keyed on the kind's
  // transaction (runOn), as `sessions.restore` is.
  'enrollments.releaseSlot',
  // T072 of specs/004-sessions (admin-surface.md, `students.liftBan`, `teachers.liftBan`,
  // `teachers.liftRevocation`): keyed on the kind's transaction (runOn), as `sessions.restore` is.
  'students.liftBan',
  'teachers.liftBan',
  'teachers.liftRevocation',
  // T077 of specs/004-sessions (admin-surface.md, `teachers.keptData.setEraseDate` and
  // `teachers.keptData.eraseNow`): keyed on the kind's transaction (runOn), as T072's lifts are.
  'teachers.keptData.setEraseDate',
  'teachers.keptData.eraseNow',
  // T082 of specs/004-sessions (admin-surface.md, `sessions.endEnrollment`): keyed on the kind's
  // transaction (runOn), as `sessions.restore` is.
  'sessions.endEnrollment',
  // T081 of specs/004-sessions (admin-surface.md, `users.delete`): keyed on the kind's transaction
  // (runOn), as `sessions.restore` is.
  'users.delete',
  // T004 of specs/005-certification (app-surface.md, `account.certificateName.set`; admin-surface.md,
  // `users.setCertificateName`): the student's own in its own transaction (run), the administrator's
  // on the kind's transaction (runOn), as `users.delete` is.
  'account.certificateName.set',
  'users.setCertificateName',
  // T006 of specs/005-certification (app-surface.md, `teacher.ijazahRequests.send`): in its own
  // transaction (run), its stored outcome the request's id and status.
  'teacher.ijazahRequests.send',
  // T007 of specs/005-certification (admin-surface.md, `ijazahRequests.approve` and `.reject`):
  // keyed on the kind's transaction (runOn), as `users.delete` is; approve's stored outcome the
  // ijazah's id and number.
  'ijazahRequests.approve',
  'ijazahRequests.reject',
  // 005:T010 (admin-surface.md, `ijazahs.revoke`, `.bar` and `.liftBar`): keyed on the kind's
  // transaction (runOn), as the review's decisions are; revoke's stored outcome the number.
  'ijazahs.revoke',
  'ijazahs.bar',
  'ijazahs.liftBar',
  // 005:T032 (admin-surface.md, `ijazahs.signOff` and `.rerender`): keyed on the kind's transaction
  // (runOn); the stored outcome the certificate number.
  'ijazahs.signOff',
  'ijazahs.rerender',
  // 005:T011 (app-surface.md, `reports.create`; admin-surface.md, `reports.resolve`): the user's in
  // its own transaction (run), its stored outcome `{ received: true }`; the administrator's on the
  // kind's transaction (runOn).
  'reports.create',
  'reports.resolve',
  // 005:T013 (app-surface.md and admin-surface.md, `genderFlags.raise`; admin-surface.md,
  // `genderFlags.dismiss`): one scope for the path on both surfaces, the user's in its own
  // transaction (run), the administrator's on the kind's transaction (runOn); a key is the actor's
  // own (`(scope, actor_id, key)`, ERD §15 rule 26), so a user and an administrator never share one.
  'genderFlags.raise',
  'genderFlags.dismiss',
  // 005:T014 (admin-surface.md, `genderFlags.correct`): on the kind's transaction (runOn).
  'genderFlags.correct',
  // 005:T015 (admin-surface.md, `genderFlags.fraudBan`): on the kind's transaction (runOn).
  'genderFlags.fraudBan',
  // 005:T024 (admin-surface.md, `settings.update`): on the kind's transaction (runOn); the stored
  // outcome the key and the value before and after.
  'settings.update',
  // 003:T105: the administrator's mark that a release of a teacher's share was executed.
  'payouts.mark',
  // 003:T105: the undo of a mark made in error (the owner, 2026-11-18).
  'payouts.unmark',
  // 006:T003 (specs/006-programme/contracts/app-surface.md and admin-surface.md): every programme
  // mutation is keyed; each procedure is written by its own task (T007 to T017).
  'programme.offer',
  'programme.pay',
  'programme.renew',
  'programme.request',
  'programme.autoRenewOff',
  'programme.cancel',
  'programmes.decide',
  'programmes.reopen',
  // 006:T049 (the owner's «أ» of 2026-12-15): an administrator's hide of a pair's assessment notes
  // from the student and its undo, on the kind's transaction (runOn).
  'programmes.hideNotes',
  'programmes.showNotes',
  // 003:T129 (SRS DEC-111): a teacher's new make-up time, keyed as `teacher.slots.create` is.
  'teacher.makeupTimes.create',
  // 003:T130 (SRS DEC-111, FR-MAKEUP-3 as amended): the student's booking at once of a make-up
  // time's occurrence, keyed as `sessions.remedy.counter` is.
  'sessions.remedy.book',
  // 006:T025 (B-FA; SRS DEC-115; FR-735, FR-736, FR-759): an administrator's turn-on and turn-off
  // of a track's free offer and the correction of one allowance, on the kind's transaction (runOn).
  'freeOffers.start',
  'freeOffers.end',
  'freeOffers.returnAllowance',
  'freeOffers.countAgain',
  // 006:T026 (FR-743): the student's free booking, in its own transaction (run).
  'booking.assessment.bookFree',
  // 006:T029 (SRS DEC-118's note): the student's end of an assessment that will not happen.
  'programme.noSuitableTime',
  'programme.requestRefund',
  // 006:T079 (SRS DEC-183): the student's report of a late offer, in its own transaction (run).
  'programme.reportLateOffer',
  // 006:T028 (B-FA; SRS DEC-116; FR-754, FR-761): the teacher's renewal switch and the student's
  // later recitation package with the same teacher, each in its own transaction (run). B-FA lane r2
  // (2026-12-01, the owner's «لا انا عايز زر التجديد يكون لكل اشتراك»): the switch per enrollment,
  // `programme.setRenewal`, replacing the package's (never released).
  'programme.setRenewal',
  'booking.programme.bookAgain',
  // 006:T049 (R4; SRS DEC-140; FR-801): the teacher's edit of the pair's assessment notes, in its own
  // transaction (run).
  'programme.notes.update',
  // 006:T041 (B-MW lane e1; SRS DEC-123, DEC-125): the time requests, each in its own transaction
  // (run); the administrator's cancel and return on the kind's transaction (runOn).
  'programme.timeRequests.send',
  'programme.timeRequests.edit',
  'programme.timeRequests.withdraw',
  'programme.timeRequests.accept',
  'programme.timeRequests.refuse',
  // 006:T042 (B-MW lane e2): the next month's request.
  'programme.timeRequests.sendNext',
  // 006:T042 (§H 59 (1)): the student's next-month removal.
  'programme.timeRequests.nextLeaving',
  'enrollments.cancelTimeRequest',
  'enrollments.returnTimeRequest',
  // 006:T032 (B-FA; SRS DEC-120, FR-762): an administrator's excused release on a recitation
  // teacher's dropout and its cancel, on the kind's transaction (runOn).
  'payouts.addExcused',
  'payouts.cancelExcused',
  // 006:T062 (SRS DEC-149; FR-813): the pounds an order in another currency brought, recorded and
  // corrected by an administrator, on the kind's transaction (runOn).
  'payouts.recordReceived',
  'payouts.correctReceived',
  // R1 T206 (SRS DEC-136; FR-AUTH-14 as amended): an administrator's «إلغاء الحذف» of a pending
  // deletion, on the kind's transaction (runOn), as `users.delete` is.
  'users.cancelDeletion',
  // R1 T207 (the owner's Q4 of 2026-12-13): an administrator removes a linked sign-in, on the kind's
  // transaction (runOn), as `users.cancelDeletion` is.
  'users.removeSignInIdentity',
  // L3-2 of the third review: an administrator takes a profile photo off, on the kind's transaction
  // (runOn), as `users.removeSignInIdentity` is.
  'users.removePhoto',
  // 002:T285 (SRS DEC-190): an administrator signs a person out of every device, on the kind's
  // transaction (runOn), as `users.removeSignInIdentity` does.
  'users.signOutEverywhere',
  // 004:T090 (R3; the owner's B1 (a1) of 2026-12-14): an administrator's withdrawal of a move request
  // and its return to the weekly count, on the kind's transaction (runOn).
  'sessions.moveRequests.withdraw',
  'sessions.moveRequests.return',
  // 006:T055 (SRS DEC-149): an administrator's acts on an exchange rate, on the kind's transaction (runOn).
  'exchangeRates.accept',
  'exchangeRates.refuse',
  'exchangeRates.setByHand',
  'exchangeRates.returnToSource',
  // 006:T056 (SRS DEC-147): a country turned on or off, and a user's own country set or lifted (runOn).
  'pricingCountries.setEnabled',
  'pricingCountries.setForUser',
  'pricingCountries.liftForUser',
  // 002:T242 (diff C G15; the owner's Q8 (a)): `POST /uploads/chat`, outside tRPC, under its optional key.
  'uploads.chat',
] as const;

/** A scope the idempotency service accepts: one of the keyed procedures. */
export type IdempotentProcedure = (typeof idempotentProcedures)[number];

/** Whether `scope` names a keyed procedure. */
export function isIdempotentProcedure(scope: string): scope is IdempotentProcedure {
  return (idempotentProcedures as readonly string[]).includes(scope);
}
