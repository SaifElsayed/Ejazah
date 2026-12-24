// T034: the root layout. The file tree is the navigation tree; the route groups are the guard's
// boundaries (plan.md). Providers, outermost first: theme, direction (from the locale, i18n/), the
// query cache, the API client; then the session guard, which lands the person by the session's
// `landing` (lib/session.ts) and lets a route the session allows render.
//
// T052 (B10b): a stored or new session lands where `account.me` says (`landing`, the server's rule,
// and the application's status for an applicant), and the device's zone is reported once per
// launch when it is one a person lives by and differs from the account's (FR-131, FR-AUTH-10; the
// server keeps a zone chosen by hand). The routes are a stack: `time-zone` and `terms` are modals
// whose back arrow dismisses (screens.md "Routing"); the two modals take the device's insets here,
// the sign-in screens and the tab groups in their own layouts.
//
// T074: `restricted` and `verify-identity` sit outside the role groups and take the insets here.
//
// T136: a session that ends (a sign-out, the account's deletion) leaves nothing typed behind on the
// phone: the teacher's application draft (its `reapply` mode with it), the onboarding draft and the
// pending address with its password are cleared with the query cache.
//
// T138 (FR-205): NetInfo drives the query cache's connection (lib/online.ts), once per process as
// TanStack's React Native guide does; with no connection `account.me` waits, so the launch says it
// cannot load rather than waiting on a blank screen.
//
// T015 (R-217, FR-383): AppState drives the query cache's focus (lib/focus.ts), once per process
// beside NetInfo, so stale queries read again when the app comes back to the foreground.
//
// T017 (research R-316): the video SDK's WebRTC globals are registered once per process here, at
// the root, before any room (lib/livekit.ts).
//
// T078: the stacks, this one and the role groups', take the scheme's navigation theme, so a pushed
// screen's card, the system bars' insets included, is the scheme's background and not
// react-navigation's light default.
//
// T065 of specs/004-sessions (research R-324, items 3 and 8; R-325, item 3): one live channel here,
// while the person is signed in and the app is `active` (lib/live-channel.ts); and the query
// cache retries only a failure with no API code, never a refusal, `RATE_LIMITED` included
// (`retryNetworkFailure`, lib/client.ts), so a refused read counts once against a limit.
//
// 003:T109 (SRS DEC-87; Q-B3 (a)): «نسخة تجريبية» over every screen, the launch's included, while
// the server's payment mode is `test` (features/shared/test-mode).
//
// R3 T183 (Q-5 (a)): crash reports start first, off unless the build carries a DSN
// (lib/reporting.ts); Sentry wraps the root, and a render error below the theme and the direction
// shows the crash screen (features/shared/crash). A report carries the account's id only and the
// route's name, each following the session and the route. The touch boundary `Sentry.wrap` adds
// reads no text from the touched element (PR #163 r1 Major 2: a name, an e-mail or a chat line on
// screen would ride in its breadcrumb; `lib/reporting.ts` rebuilds a tap's breadcrumb as well).
//
// R3 T184 (SRS DEC-99, DEC-109): once any answer refuses this build `UPDATE_REQUIRED` (lib/api.tsx),
// the update screen (features/shared/update) is drawn inside the crash boundary and the providers
// in place of the session guard: no route, tab or back is left to reach, signed in or not.
//
// T196 (ADR 0030 D3): the three bundled faces load before the first screen (design/fonts.ts); until
// then the root draws nothing, and a failed load opens the app in the phone's own font.
//
// R1 T208 (SRS DEC-143): `terms` and `privacy` open the pages in an in-app browser tab and leave
// (lib/legal-pages.ts), so the stack shows them as a transparent modal with no animation.
//
// R1 T206 (SRS DEC-136; FR-AUTH-14 as amended): while `account.me` answers a pending deletion
// (`heldBy`, lib/account.ts), a signed-in session lands on the deletion's landing
// (features/shared/deletion/pending.ts), drawn in the device's insets in place of every route, the
// restricted screen's included, so nothing else is reachable. The launch's calls the server refuses
// meanwhile are not made: the zone's report waits until it is settled, and the live channel opens
// none (`held`). A call refused for the pending deletion at any time (lib/client.ts) reads
// `account.me` again, which lands there.
//
// R1 T205 as amended (SRS FR-AUTH-11, DEC-143): a version of the Terms to accept is a notice over the
// routes, once per version (features/shared/terms-notice), never a landing: nothing waits on it, and
// the deletion's landing, drawn in place of every route, wins.
//
// 002:T285 (SRS DEC-190): while signed in, a sign-in on another device is asked about over the routes, a
// lesson's room included (features/shared/sign-in-request); a restricted account, whose live channel
// is closed, is never asked.
//
// 006:T064 (FR-805): a country that comes after prices were read, or another one, reads them again
// (lib/play-country.ts).
//
// R4 T214 (FR-208): the moves between the routes are lib/stack-transitions.ts's, one per
// presentation; the two legal routes keep none (T208).
//
// 002:T265 (SRS DEC-173): `account.me` names the reader's gender to the i18n runtime (`useReader`)
// in the commit before the session lands, so every screen after sign-in draws its first line in it;
// a sign-out takes it away.
//
// 002:T226 (decision 13; M13): a tapped push opens its screen, warm or cold, while a home's routes are
// reachable and no deletion holds the account (features/shared/notifications/push-taps.ts).
import * as Sentry from '@sentry/react-native';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  ThemeProvider as NavigationThemeProvider,
  Redirect,
  Stack,
  useSegments,
} from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFontsReady } from '../design/fonts';
import { Banner, Button } from '../design/primitives';
import { DirectionProvider, navigationTheme, ThemeProvider, useTheme } from '../design/theme';
import { tokens } from '../design/tokens';
import { clearPendingEmail } from '../features/shared/auth/pending';
import { type PushTaps, usePushTaps } from '../features/shared/notifications/push-taps';
import { signOutOfProviders } from '../features/shared/account/hooks';
import { CrashBoundary } from '../features/shared/crash';
import { clearDraft as clearOnboardingDraft } from '../features/shared/onboarding/draft';
import { SignInRequest } from '../features/shared/sign-in-request';
import { TermsNotice } from '../features/shared/terms-notice';
import { UpdateRequired } from '../features/shared/update';
import { CHECKOUT_FAILED_ROUTE } from '../features/student/checkout/outcome';
import { ENROLLMENT_ROUTE } from '../features/student/enrollments/api';
import { STUDENT_NOTIFICATIONS_ROUTE } from '../features/student/home/notifications';
import { STUDENT_PRE_SESSION_ROUTE } from '../features/student/sessions/api';
import { clearApplication } from '../features/teacher/application/draft';
import { TEACHER_NOTIFICATIONS_ROUTE } from '../features/teacher/home/notifications';
import { TEACHER_PRE_SESSION_ROUTE } from '../features/teacher/sessions/api';
import { TEACHER_OFFER_ROUTE } from '../features/teacher/students';
import { TEACHER_ENROLLMENT_ROUTE } from '../features/teacher/students/screens/TeacherEnrollment';
import { useReader, useStoreDeviceLanguage, useT } from '../i18n';
import { DeletionPending } from '../features/shared/deletion/pending';
import { heldBy, ME_QUERY_KEY, useMe } from '../lib/account';
import { ApiProvider, useApi, useUpdateRequired } from '../lib/api';
import { retryNetworkFailure } from '../lib/client';
import { genericErrorKey } from '../lib/error-message';
import { followAppState } from '../lib/focus';
import { useLiveChannel } from '../lib/live-channel';
import { registerVideoGlobals } from '../lib/livekit';
import { followNetInfo } from '../lib/online';
import { playCountry } from '../lib/play-country';
import { initReporting, setReportingRoute, setReportingUser } from '../lib/reporting';
import {
  allows,
  destinationFor,
  getSession,
  type SessionState,
  setSession,
  signedInAs,
  useSession,
} from '../lib/session';
import { useStackTransitions } from '../lib/stack-transitions';
import { deviceTimeZone } from '../lib/time-zone';

initReporting();
followNetInfo();
followAppState();
registerVideoGlobals();

export default Sentry.wrap(RootLayout, {
  touchEventBoundaryProps: { extractTextFromChildren: false },
});

function RootLayout() {
  const [queries] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: retryNetworkFailure } } }),
  );
  const fontsReady = useFontsReady();
  useEffect(() => playCountry.subscribe(() => void queries.invalidateQueries()), [queries]);
  if (!fontsReady) return null;
  return (
    <ThemeProvider>
      <DirectionProvider>
        <CrashBoundary>
          <QueryClientProvider client={queries}>
            <ApiProvider
              onSignedOut={signOutOfProviders}
              onAccountPending={() => readAccountAgain(queries)}
            >
              <BuildGate queries={queries} />
            </ApiProvider>
          </QueryClientProvider>
        </CrashBoundary>
      </DirectionProvider>
    </ThemeProvider>
  );
}

/** The update screen in place of every route once this build is refused, else the session guard. */
function BuildGate({ queries }: { readonly queries: QueryClient }) {
  return useUpdateRequired() ? <UpdateRequired /> : <SessionGuard queries={queries} />;
}

function SessionGuard({ queries }: { readonly queries: QueryClient }) {
  const session = useSession();
  const segments = useSegments();
  useRestoreSession();
  const me = useLanding();
  const { client } = useApi();
  const held = session.kind === 'signed-in' ? heldBy(me.data) : null;
  useLiveChannel(client, queries, held !== null);
  // 002:T226: the taps, once the role's routes are reachable.
  usePushTaps(held === null && allows(session, segments) ? pushTapsOf(session) : undefined);
  useEffect(() => setReportingRoute(segments), [segments]);
  // What one account read is never shown to the next on a shared device (review of B6, finding 4),
  // nor what one person typed: every draft, and the pending address with its password (T136).
  useEffect(() => {
    if (session.kind !== 'signed-out') return;
    setReportingUser(null);
    queries.clear();
    clearApplication();
    clearOnboardingDraft();
    clearPendingEmail();
  }, [session.kind, queries]);
  const destination = destinationFor(session);
  if (destination === null) {
    return me.isError || me.isPaused ? (
      <LaunchFailed error={me.error} onRetry={() => void me.refetch()} />
    ) : (
      <Waiting />
    );
  }
  const deletion = me.data?.pending?.deletion;
  if (held === 'deletion' && me.data !== undefined && deletion !== undefined) {
    return (
      <Landing>
        <DeletionPending account={me.data} erasesAt={deletion.erasesAt} />
      </Landing>
    );
  }
  if (!allows(session, segments)) return <Redirect href={destination as never} />;
  return (
    <>
      <Routes />
      {session.kind === 'signed-in' && me.data !== undefined ? (
        <TermsNotice key={me.data.userId} account={me.data} />
      ) : null}
      {session.kind === 'signed-in' && session.landing !== 'restricted' ? <SignInRequest /> : null}
    </>
  );
}

/** 002:T226: the screens a tapped push opens for the home the session lands on; none elsewhere. */
function pushTapsOf(session: SessionState): PushTaps | undefined {
  if (session.kind !== 'signed-in') return undefined;
  if (session.landing === 'student_home') {
    return {
      targets: {
        session: STUDENT_PRE_SESSION_ROUTE,
        enrollment: ENROLLMENT_ROUTE,
        failedPayment: CHECKOUT_FAILED_ROUTE,
      },
      centre: STUDENT_NOTIFICATIONS_ROUTE,
    };
  }
  if (session.landing === 'teacher_home') {
    return {
      targets: {
        session: TEACHER_PRE_SESSION_ROUTE,
        offer: TEACHER_OFFER_ROUTE,
        timeRequest: TEACHER_ENROLLMENT_ROUTE,
      },
      centre: TEACHER_NOTIFICATIONS_ROUTE,
    };
  }
  return undefined;
}

/** R1 T206: `account.me` read again, kept if already on its way (a burst of refusals reads once). */
function readAccountAgain(queries: QueryClient): void {
  void queries.invalidateQueries({ queryKey: ME_QUERY_KEY, exact: true }, { cancelRefetch: false });
}

/** A landing drawn in place of every route, in the device's insets (R1 T206). */
function Landing({ children }: { readonly children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { color } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        backgroundColor: color.bg,
      }}
    >
      {children}
    </View>
  );
}

/** The stack of every route; the modals and the landings take the device's insets. */
function Routes() {
  const insets = useSafeAreaInsets();
  const { scheme, color } = useTheme();
  const transitions = useStackTransitions();
  const framed = {
    contentStyle: {
      paddingTop: insets.top,
      paddingBottom: insets.bottom,
      backgroundColor: color.bg,
    },
  };
  // An iOS modal is a sheet below the status bar, so it needs no top inset of its own.
  const modal = {
    ...transitions.modal,
    contentStyle: {
      ...framed.contentStyle,
      paddingTop: Platform.OS === 'ios' ? 0 : insets.top,
    },
  };
  // R1 T208: the two legal routes open the browser tab and leave; nothing of theirs is drawn.
  const browserTab = {
    ...transitions.transparentModal,
    animation: 'none' as const,
    contentStyle: { backgroundColor: 'transparent' },
  };
  return (
    <NavigationThemeProvider value={navigationTheme(scheme)}>
      <Stack screenOptions={{ headerShown: false, ...transitions.card }}>
        <Stack.Screen name="restricted" options={framed} />
        <Stack.Screen name="verify-identity" options={framed} />
        <Stack.Screen name="time-zone" options={modal} />
        <Stack.Screen name="language" options={framed} />
        <Stack.Screen name="terms" options={browserTab} />
        <Stack.Screen name="privacy" options={browserTab} />
      </Stack>
    </NavigationThemeProvider>
  );
}

/**
 * At launch, from the stored tokens: none is a signed-out person; tokens are a session whose
 * landing `account.me` answers, so the guard waits meanwhile.
 */
function useRestoreSession(): void {
  const { sessions } = useApi();
  useEffect(() => {
    if (getSession().kind !== 'unknown') return;
    let cancelled = false;
    void sessions.read().then((tokens) => {
      if (!cancelled) setSession(tokens === null ? { kind: 'signed-out' } : { kind: 'restoring' });
    });
    return () => {
      cancelled = true;
    };
  }, [sessions]);
}

/**
 * Lands a session by `account.me` (its gender named to the i18n runtime first, T265), reports the
 * device's zone once per launch (T052) and, under «لغة الجهاز», writes the language the app opens in
 * to the account (R1 T201's follow-up), neither while a deletion is pending.
 */
function useLanding() {
  const session = useSession();
  const me = useMe();
  const { client } = useApi();
  const queries = useQueryClient();
  const reported = useRef(false);
  const account = me.data;
  useReader(session.kind === 'signed-out' ? undefined : account?.gender);

  useEffect(() => {
    if (account === undefined) return;
    if (session.kind !== 'restoring' && session.kind !== 'signed-in') return;
    setReportingUser(account.userId);
    const next = signedInAs(account);
    if (!sameState(getSession(), next)) setSession(next);
  }, [account, session.kind]);

  useEffect(() => {
    if (session.kind === 'signed-out') reported.current = false;
    if (account === undefined || reported.current || account.landing === 'restricted') return;
    // R1 T206: refused while a deletion is pending; reported once it is settled.
    if (heldBy(account) !== null) return;
    reported.current = true;
    const device = deviceTimeZone();
    if (device === null || device === account.timezone) return;
    void client.api.account.reportDeviceTimezone
      .mutate({ timezone: device })
      .then(() => queries.invalidateQueries({ queryKey: ME_QUERY_KEY }))
      .catch(() => undefined);
  }, [account, session.kind, client, queries]);

  useStoreDeviceLanguage(
    session.kind === 'signed-out' ? undefined : account?.preferredLanguage,
    account !== undefined && heldBy(account) !== null,
    (language) =>
      client.api.account.setLanguage
        .mutate({ language })
        .then(() => queries.invalidateQueries({ queryKey: ME_QUERY_KEY })),
  );

  return me;
}

function sameState(a: SessionState, b: SessionState): boolean {
  if (a.kind !== 'signed-in' || b.kind !== 'signed-in') return a.kind === b.kind;
  if (a.landing === 'teacher_application' && b.landing === 'teacher_application') {
    return a.applicationStatus === b.applicationStatus;
  }
  return a.landing === b.landing;
}

/** The launch surface while the session is not known: the background, nothing to press. */
function Waiting() {
  const { color } = useTheme();
  return <View style={{ flex: 1, backgroundColor: color.bg }} />;
}

/**
 * The launch when `account.me` could not be read (offline, the server down): say so, retry. A read
 * refused RATE_LIMITED says when to try again (T065, `genericErrorKey`).
 */
function LaunchFailed({
  error,
  onRetry,
}: {
  readonly error: unknown;
  readonly onRetry: () => void;
}) {
  const t = useT();
  const message = genericErrorKey(error, 'common.state.loadError');
  const { color } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        gap: tokens.space['3'],
        paddingHorizontal: tokens.layout.gutter,
        backgroundColor: color.bg,
      }}
    >
      <Banner icon={{ name: 'wifi-off' }} tone="danger">
        {t(message.key, message.values)}
      </Banner>
      <Button label={t('common.action.retry')} variant="secondary" onPress={onRetry} />
    </View>
  );
}
