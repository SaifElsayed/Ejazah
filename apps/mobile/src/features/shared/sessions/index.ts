// T065 of specs/004-sessions: what both roles' session screens share about a cancellation request
// (R-MOBILE-3): the «expired» display and the answer that reads the screen again after a refusal.
export {
  type AnswerCancellation,
  type CancellationView,
  cancellationShownExpired,
  useAnswerCancellation,
  useCancellationShownExpired,
} from './cancellation';
// T041: the request, its control and its words, and the panel each role's session screen places
// in its slot. 004:T090: the request is the move request: its switch, its times, and the make-up
// list it shares with the student's remedy.
export {
  cancellationAnswerShown,
  cancellationRefusal,
  cancellationRequestShown,
  declinedByKey,
  moveTimeTaken,
  type RequestableSession,
  type RequestCancellation,
  type SettledRequestKey,
  settledRequestKey,
  useAnswerRequest,
  useCancellationRequestShown,
  useRequestCancellation,
} from './cancellation-request';
export { CancellationPanel } from './components/CancellationPanel';
export { MakeupOptionPicker } from './components/MakeupOptionPicker';
export { isPickable, makeupOptionId } from './makeup-option';
export {
  moveOptionsQueryKey,
  type MoveTime,
  useMoveOptions,
  useMoveRequestOn,
  useMoveUnavailable,
} from './move-request';
export { participantReasonOf, reasonTooLong } from './reason';
// T042: the dispute's control, its raise and its words, and its panel; the reason form the
// student's complaint shares.
export { type ReasonFormWords, ReasonForm, ReasonSheet } from './components/ReasonForm';
export { DisputePanel, DisputeSheet } from './components/DisputePanel';
export { disputeRaiseShown, disputeRefusal, type RaiseDispute, useRaiseDispute } from './dispute';
