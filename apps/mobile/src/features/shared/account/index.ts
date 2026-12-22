// T052: what the student's and the teacher's account tabs share (screens.md §8 and §16). T074: the
// restricted screen, the identity request and the card a home shows while one is open. T097: the
// banned state without a session. T193: the photo of both roles' profile editors.
export {
  AccountLoading,
  AccountSettings,
  initialOf,
  initialsOf,
} from './components/AccountSettings';
export { IdentityRequestCard } from './components/IdentityRequestCard';
export { ProfilePhoto } from './components/ProfilePhoto';
export {
  AccountRestricted,
  BannedSignedOut,
  Restricted,
  TeacherRestricted,
} from './components/Restricted';
export { SignOutSheet } from './components/SignOutSheet';
export { VerifyIdentity } from './components/VerifyIdentity';
export { useAccountActions } from './hooks';
export { AccountSettingsScreen } from './components/AccountSettingsScreen';
// 002:T234: «اللغة» as a page of its own, for the `language` route.
export { LANGUAGE_ROUTE, LanguagePage } from './components/LanguagePage';
export { signInMethodsOf } from './sign-in-methods';
