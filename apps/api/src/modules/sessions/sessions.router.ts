// T011 of specs/004-sessions: the `sessions` namespace's first two procedures (contracts/app-surface.md,
// "`sessions`"; FR-431, FR-432, FR-434, FR-435). Thin: the participant kind, so an anonymous caller
// and a suspended or banned account are refused before the service is reached; the input
// validated, one service call with the session's own account, never anything the input says
// (R-GENDER-4), and the output parsed by its schema, which strips a field it does not name
// (R-HONEST-4). A session the caller is not a party of answers NOT_FOUND with no field. `join` is a
// mutation: it creates the provider's room. Mounted under `sessions` by `app.router.ts`.
//
// T021: `sessions.cancellation.request` (keyed by the kernel's idempotency) and `.answer`, the same
// kind, one service call each with the caller's own account (contracts/app-surface.md,
// "`sessions.cancellation`"); T066: each hands the service the request's after-commit list
// (`ctx.live`), which the kind sends once the handler resolves and drops when it throws. T026:
// `sessions.dispute.raise`, below. T031 and T032: `sessions.remedy`, below.
//
// 003:T112 (SRS §3.8.6, FR-POSTPONE-1 to FR-POSTPONE-5, DEC-90): `sessions.postpone`, a keyed mutation
// of the same kind, keyed by the kernel's idempotency as `sessions.cancellation.request` is, with no
// limit of its own (the signed-in default counts it); one service call with the caller's own account
// and the request's after-commit list (`ctx.live`).
//
// 004:T084 (SRS DEC-105; the note under T084, (3), Q-5 (a)): `sessions.encryptionFailed`, a mutation of
// the same kind, one service call with the caller's own account and the session id, answering nothing;
// under its own declared limit, `rate_limit_encryption_failure` (5 per 60 s, the caller as subject;
// SRS DEC-106), since every report writes a record that is never deleted.
//
// 003:T130 of specs/003-booking (SRS DEC-111; B-MK's conflict check §2.2): `sessions.remedy.makeupOptions`
// (a read) and `.book` (a mutation keyed by the client's idempotency key), the student's, of the same
// kind with no limit of their own (the signed-in default counts them); the teacher's, a stranger's and
// the other gender's refusal is the service's `NOT_FOUND`. `book` hands the service the request's
// after-commit list (`ctx.live`) for the teacher's `session` and `enrollment` signals.
//
// 004:T090 of specs/004-sessions (SRS DEC-132; FR-456 and FR-515 as amended): `sessions.cancellation
// .moveOptions`, a read of the same kind with no limit of its own, for either party; the request and
// the answer carry the new time (`makeupTimeId`, `localDate`).
import {
  sessionsAssessmentNotHeldAnswerInput,
  sessionsAssessmentNotHeldAnswerOutput,
  sessionsAssessmentNotHeldClaimInput,
  sessionsAssessmentNotHeldClaimOutput,
  sessionsAssessmentNotHeldOptionsInput,
  sessionsAssessmentNotHeldOptionsOutput,
  sessionsAssessmentPostponeOptionsInput,
  sessionsAssessmentPostponeOptionsOutput,
  sessionsCancellationAnswerInput,
  sessionsCancellationAnswerOutput,
  sessionsCancellationMoveOptionsInput,
  sessionsCancellationMoveOptionsOutput,
  sessionsCancellationRequestInput,
  sessionsCancellationRequestOutput,
  sessionsComplaintDecisionInput,
  sessionsComplaintDecisionOutput,
  sessionsComplaintRaiseInput,
  sessionsComplaintRaiseOutput,
  sessionsDisputeRaiseInput,
  sessionsDisputeRaiseOutput,
  sessionsEncryptionFailedInput,
  sessionsEncryptionFailedOutput,
  sessionsGetInput,
  sessionsGetOutput,
  sessionsPostponeInput,
  sessionsPostponeOutput,
  sessionsJoinInput,
  sessionsJoinOutput,
  sessionsRemedyAcceptInput,
  sessionsRemedyAcceptOutput,
  sessionsRemedyAnswerCounterInput,
  sessionsRemedyAnswerCounterOutput,
  sessionsRemedyBookInput,
  sessionsRemedyBookOutput,
  sessionsRemedyChooseInput,
  sessionsRemedyChooseOutput,
  sessionsRemedyCounterInput,
  sessionsRemedyCounterOptionsInput,
  sessionsRemedyCounterOptionsOutput,
  sessionsRemedyCounterOutput,
  sessionsRemedyMakeupOptionsInput,
  sessionsRemedyMakeupOptionsOutput,
} from '@ijazah/contracts';

import { createAppRouter, participantProcedure } from '../../surfaces/procedures.js';

// T060 (contracts/app-surface.md, "`sessions.complaint`"; FR-452; the note under T060, F2):
// `sessions.complaint.raise`, a mutation of the participant kind, the service deciding the caller
// is the enrollment's student, under its own declared limit, `rate_limit_absence_complaint`, the
// student as subject, applied by the kind after the input and before any transaction, apart from
// the one-open rule (R-321, item 6). The caller's own account and the input handed to one call.
const complaintRouter = createAppRouter({
  raise: participantProcedure({
    input: sessionsComplaintRaiseInput,
    output: sessionsComplaintRaiseOutput,
    rateLimit: { key: 'rate_limit_absence_complaint', subject: 'caller' },
  }).mutation(({ ctx, input }) =>
    ctx.services.sessions.complaint.raise({ userId: ctx.caller.userId }, input, ctx.log),
  ),
  // R3 004:T095 (SRS DEC-146; FR-453 as amended): `sessions.complaint.decision`, a query of the
  // participant kind; the service decides the caller is a party of the enrollment.
  decision: participantProcedure({
    input: sessionsComplaintDecisionInput,
    output: sessionsComplaintDecisionOutput,
  }).query(({ ctx, input }) =>
    ctx.services.sessions.complaint.decision({ userId: ctx.caller.userId }, input, ctx.log),
  ),
});

// T026 (contracts/app-surface.md, "`sessions.dispute`"; FR-473, FR-474): `sessions.dispute.raise`,
// a keyed mutation of the participant kind, with no limit of its own (the signed-in default counts
// it, T062); the caller's own account and the input handed to one service call.
const disputeRouter = createAppRouter({
  raise: participantProcedure({
    input: sessionsDisputeRaiseInput,
    output: sessionsDisputeRaiseOutput,
  }).mutation(({ ctx, input }) =>
    // 003:T131: the request's after-commit list carries a withdrawn make-up's signals.
    ctx.services.sessions.raiseDispute({ userId: ctx.caller.userId }, input, ctx.log, ctx.live),
  ),
});

// T031 (contracts/app-surface.md, "`sessions.remedy`"; FR-463 to FR-466): the student's four, the
// participant kind (the teacher's refusal is the service's `NOT_FOUND`), with no limit of their own
// (the signed-in default counts them, T062); `counterOptions` a read, the other three mutations,
// `counter` keyed by the client's idempotency key. The caller's own account and the input handed to
// one service call each.
const remedyRouter = createAppRouter({
  choose: participantProcedure({
    input: sessionsRemedyChooseInput,
    output: sessionsRemedyChooseOutput,
  }).mutation(({ ctx, input }) =>
    ctx.services.sessions.remedy.choose({ userId: ctx.caller.userId }, input, ctx.log),
  ),
  accept: participantProcedure({
    input: sessionsRemedyAcceptInput,
    output: sessionsRemedyAcceptOutput,
  }).mutation(({ ctx, input }) =>
    ctx.services.sessions.remedy.accept({ userId: ctx.caller.userId }, input, ctx.log),
  ),
  counterOptions: participantProcedure({
    input: sessionsRemedyCounterOptionsInput,
    output: sessionsRemedyCounterOptionsOutput,
  }).query(({ ctx, input }) =>
    ctx.services.sessions.remedy.counterOptions({ userId: ctx.caller.userId }, input, ctx.log),
  ),
  counter: participantProcedure({
    input: sessionsRemedyCounterInput,
    output: sessionsRemedyCounterOutput,
  }).mutation(({ ctx, input }) =>
    ctx.services.sessions.remedy.counter({ userId: ctx.caller.userId }, input, ctx.log),
  ),
  // T032: the teacher's answer to the pending counter-proposal, a mutation of the same kind (the
  // student's refusal is the service's `NOT_FOUND`).
  answerCounter: participantProcedure({
    input: sessionsRemedyAnswerCounterInput,
    output: sessionsRemedyAnswerCounterOutput,
  }).mutation(({ ctx, input }) =>
    ctx.services.sessions.remedy.answerCounter({ userId: ctx.caller.userId }, input, ctx.log),
  ),
  // 003:T130: the student's occurrences of the teacher's make-up times, and one booked at once.
  makeupOptions: participantProcedure({
    input: sessionsRemedyMakeupOptionsInput,
    output: sessionsRemedyMakeupOptionsOutput,
  }).query(({ ctx, input }) =>
    ctx.services.sessions.remedy.makeupOptions({ userId: ctx.caller.userId }, input, ctx.log),
  ),
  book: participantProcedure({
    input: sessionsRemedyBookInput,
    output: sessionsRemedyBookOutput,
  }).mutation(({ ctx, input }) =>
    ctx.services.sessions.remedy.book({ userId: ctx.caller.userId }, input, ctx.log, ctx.live),
  ),
});

// 006:T029 of specs/006-programme (B-FA; SRS DEC-118; FR-756, FR-760): «الجلسة لم تتم»,
// `sessions.assessmentNotHeld.claim` and `.answer`, keyed mutations of the participant kind under
// their declared limit, `rate_limit_assessment_not_held` (5 per 3600 s, the caller as subject), each
// one service call with the caller's own account and the request's after-commit list.
const notHeldLimit = { key: 'rate_limit_assessment_not_held', subject: 'caller' } as const;
const assessmentNotHeldRouter = createAppRouter({
  claim: participantProcedure({
    input: sessionsAssessmentNotHeldClaimInput,
    output: sessionsAssessmentNotHeldClaimOutput,
    rateLimit: notHeldLimit,
  }).mutation(({ ctx, input }) =>
    ctx.services.sessions.assessmentNotHeld.claim(
      { userId: ctx.caller.userId },
      input,
      ctx.log,
      ctx.live,
    ),
  ),
  answer: participantProcedure({
    input: sessionsAssessmentNotHeldAnswerInput,
    output: sessionsAssessmentNotHeldAnswerOutput,
    rateLimit: notHeldLimit,
  }).mutation(({ ctx, input }) =>
    ctx.services.sessions.assessmentNotHeld.answer(
      { userId: ctx.caller.userId },
      input,
      ctx.log,
      ctx.live,
    ),
  ),
  // 002:T247: the new times the claim may name, to either party; a read, under no limit of its own.
  options: participantProcedure({
    input: sessionsAssessmentNotHeldOptionsInput,
    output: sessionsAssessmentNotHeldOptionsOutput,
  }).query(({ ctx, input }) =>
    ctx.services.sessions.assessmentNotHeld.options({ userId: ctx.caller.userId }, input, ctx.log),
  ),
});

export const sessionsRouter = createAppRouter({
  get: participantProcedure({ input: sessionsGetInput, output: sessionsGetOutput }).query(
    ({ ctx, input }) => ctx.services.sessions.get({ userId: ctx.caller.userId }, input, ctx.log),
  ),

  join: participantProcedure({ input: sessionsJoinInput, output: sessionsJoinOutput }).mutation(
    ({ ctx, input }) => ctx.services.sessions.join({ userId: ctx.caller.userId }, input, ctx.log),
  ),

  // T021.
  cancellation: createAppRouter({
    request: participantProcedure({
      input: sessionsCancellationRequestInput,
      output: sessionsCancellationRequestOutput,
    }).mutation(({ ctx, input }) =>
      ctx.services.sessions.cancellation.request(
        { userId: ctx.caller.userId },
        input,
        ctx.log,
        ctx.live,
      ),
    ),
    answer: participantProcedure({
      input: sessionsCancellationAnswerInput,
      output: sessionsCancellationAnswerOutput,
    }).mutation(({ ctx, input }) =>
      ctx.services.sessions.cancellation.answer(
        { userId: ctx.caller.userId },
        input,
        ctx.log,
        ctx.live,
      ),
    ),
    // 004:T090: the times a move request may take; the teacher reads whether one is free only.
    moveOptions: participantProcedure({
      input: sessionsCancellationMoveOptionsInput,
      output: sessionsCancellationMoveOptionsOutput,
    }).query(({ ctx, input }) =>
      ctx.services.sessions.cancellation.moveOptions({ userId: ctx.caller.userId }, input, ctx.log),
    ),
  }),

  // 003:T112.
  postpone: participantProcedure({
    input: sessionsPostponeInput,
    output: sessionsPostponeOutput,
  }).mutation(({ ctx, input }) =>
    ctx.services.sessions.postpone({ userId: ctx.caller.userId }, input, ctx.log, ctx.live),
  ),

  // 002:T247: the times the assessment's postponement offers, to either party.
  assessmentPostponeOptions: participantProcedure({
    input: sessionsAssessmentPostponeOptionsInput,
    output: sessionsAssessmentPostponeOptionsOutput,
  }).query(({ ctx, input }) =>
    ctx.services.sessions.assessmentPostponeOptions({ userId: ctx.caller.userId }, input, ctx.log),
  ),

  // T026.
  dispute: disputeRouter,

  // 006:T029.
  assessmentNotHeld: assessmentNotHeldRouter,

  // T031.
  remedy: remedyRouter,

  // T060.
  complaint: complaintRouter,

  // 004:T084.
  encryptionFailed: participantProcedure({
    input: sessionsEncryptionFailedInput,
    output: sessionsEncryptionFailedOutput,
    rateLimit: { key: 'rate_limit_encryption_failure', subject: 'caller' },
  }).mutation(({ ctx, input }) =>
    ctx.services.sessions.encryptionFailed({ userId: ctx.caller.userId }, input, ctx.log),
  ),
});
