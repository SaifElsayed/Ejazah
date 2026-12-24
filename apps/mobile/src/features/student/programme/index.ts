// 006:T019: the student's programme (specs/006-programme): its card on the teacher's profile, and
// its panel on the enrollment's page, and the reminder before the 72 hours end on its card and
// page. 006:T030: the student's end of an assessment that will not happen (`AssessmentEnd`).
export { programmeQueryKey, useProgramme } from './api';
export { AssessmentEnd } from './components/AssessmentEnd';
export { AssessmentFeeReview } from './components/AssessmentFeeReview';
export { PayReminder } from './components/PayReminder';
export { ProgrammePackage } from './components/ProgrammePackage';
export { ProgrammePanel, type ProgrammePerson, ProgrammeScreen } from './components/ProgrammePanel';
// 002:T237: a programme state's own page, the free assessment's confirm page and its result.
export { type ProgrammePage, programmePageOf } from './gates';
export { AssessmentBooked } from './screens/AssessmentBooked';
export { FreeAssessmentConfirm } from './screens/FreeAssessmentConfirm';
