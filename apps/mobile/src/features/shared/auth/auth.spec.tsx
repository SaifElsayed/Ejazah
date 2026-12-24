// T050 (FR-120 to FR-123, FR-129): the sign-in screens against the boards, in both languages, and
// what each action asks of the API. A sign-in that yields a session stores the two tokens and hands
// the landing to the guard (`restoring`, then `account.me`); one that yields an onboarding token
// starts the onboarding draft and opens Role; an email that belongs to another method opens the
// conflict sheet naming that method, never linking the accounts.
//
// T097 (FR-155): a new account refused with `ACCOUNT_RESTRICTED` (the identifiers of a banned
// person's deleted account) lands on the signed-out banned state, storing no session, no draft and
// no password; any other refusal keeps its message.
//
// T106: Welcome paints the theme's background itself, in both schemes, since the navigation stack
// beneath it draws React Navigation's light default.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { addSeconds } from '@ijazah/time';
import { secondsUntil } from '@ijazah/time/calendar';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Animated, Easing, Platform } from 'react-native';

import {
  colour,
  inBothDirections,
  liftedBy,
  nodesOf,
  renderIn,
  styleOf,
} from '../../../design/primitives/__tests__/harness';
import { type ColorScheme, tokens as designTokens } from '../../../design/tokens';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { formatCountdown } from '../../../lib/formatters';
import { getSession, setSession } from '../../../lib/session';
import { clearDraft, getDraft } from '../onboarding/draft';
import { apiError, fakeApi, tokens } from '../__tests__/api-double';
import { LOOK_EVERY_MS } from './components/OtherDevice';
import { EmailSignIn, EmailSignUp, ForgotPassword, Otp, ResetPassword, Welcome } from './index';
import { clearPendingEmail, getPendingEmail, setPendingEmail } from './pending';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
  },
  useLocalSearchParams: () => mockParams,
  // R1 T202: the welcome sets its logo back when it is shown again; a spec calls it to return.
  useFocusEffect: (effect: () => void) => {
    mockOnFocus = effect;
  },
}));
let mockOnFocus: () => void = () => undefined;

// R1 T202: the device's secure store, kept in a map the specs read, so a reset permit written
// anywhere on the device is seen.
jest.mock('expo-secure-store', () => {
  const kept = new Map<string, string>();
  return {
    kept,
    AFTER_FIRST_UNLOCK: 0,
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    getItemAsync: async (key: string) => kept.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void kept.set(key, value),
    deleteItemAsync: async (key: string) => void kept.delete(key),
  };
});
const keptSecurely = jest.requireMock<{ kept: Map<string, string> }>('expo-secure-store').kept;

const mockIdentity = jest.fn<(provider: string, nonce: string) => Promise<unknown>>();
let mockDevEnabled = false;
// B50 T148: one case runs the real providers over Google's mocked module, end to end.
let mockRealProviders = false;
jest.mock('./providers', () => ({
  nativeIdentity: (provider: 'google' | 'apple', nonce: string) =>
    mockRealProviders
      ? jest
          .requireActual<typeof import('./providers')>('./providers')
          .nativeIdentity(provider, nonce)
      : mockIdentity(provider, nonce),
}));
const mockGoogleIdSignIn = jest.fn<(webClientId: string, nonce: string) => Promise<unknown>>();
jest.mock('../../../lib/google-id', () => ({
  googleIdSignIn: (webClientId: string, nonce: string) => mockGoogleIdSignIn(webClientId, nonce),
  googleIdSignOut: () => Promise.resolve(),
}));
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: () => undefined,
    hasPlayServices: () => Promise.resolve(true),
    signIn: () => Promise.reject(new Error('google-signin is not the Android path')),
    signOut: () => Promise.resolve(null),
  },
  isErrorWithCode: () => false,
  isSuccessResponse: () => false,
  statusCodes: { SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED' },
}));
jest.mock('./dev-sign-in', () => ({
  ...jest.requireActual<typeof import('./dev-sign-in')>('./dev-sign-in'),
  devSignInEnabled: () => mockDevEnabled,
}));

// 002:T285: each sign-in's own key: 32 bytes, a new one each time.
let mockDraw = 0;
jest.mock('expo-crypto', () => ({
  getRandomValues: (array: Uint8Array) => array.fill(++mockDraw),
}));
const ATTEMPT = expect.stringMatching(/^[0-9a-f]{64}$/) as unknown as string;
const mockOpenUrl = jest.fn<(url: string) => Promise<void>>();
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpenUrl(url) }));

const said = (direction: 'rtl' | 'ltr', key: MessageKey, values?: MessageValues) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const ar = (key: MessageKey, values?: Record<string, string>) => translate('ar', key, values);

beforeEach(() => {
  mockApi = fakeApi();
  mockNavigate.mockReset();
  mockParams = {};
  mockIdentity.mockReset();
  mockRealProviders = false;
  mockGoogleIdSignIn.mockReset();
  mockDevEnabled = false;
  setSession({ kind: 'signed-out' });
  mockApi.api.auth.providerNonce.mutate.mockResolvedValue({
    nonce: 'nonce-1',
    expiresAt: '2026-10-21T10:05:00Z',
  });
});

describe('Welcome', () => {
  // 002:T284 (SRS DEC-188).
  it('says the account was signed in on another device, until a sign-in is tried', async () => {
    setSession({ kind: 'signed-out', because: 'signed_in_elsewhere' });
    mockIdentity.mockRejectedValue(new Error('cancelled'));
    await renderIn('rtl', <Welcome />);
    expect(screen.getByText(ar('auth.welcome.elsewhere'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.google') }));
    await waitFor(() => expect(screen.queryByText(ar('auth.welcome.elsewhere'))).toBeNull());
  });

  it('says nothing of another device after an ordinary sign-out', async () => {
    await renderIn('rtl', <Welcome />);
    expect(screen.queryByText(ar('auth.welcome.elsewhere'))).toBeNull();
  });

  it('draws the brand, the two feature lines and the three ways in', async () => {
    await inBothDirections(
      () => <Welcome />,
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'auth.welcome.tagline'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'auth.welcome.feature.isnad'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'auth.welcome.feature.gender'))).toBeTruthy();
        for (const key of [
          'auth.welcome.google',
          'auth.welcome.apple',
          'auth.welcome.email',
        ] as const) {
          expect(screen.getByRole('button', { name: said(direction, key) })).toBeTruthy();
        }
        expect(
          screen.queryByRole('button', { name: said(direction, 'auth.welcome.devSignIn') }),
        ).toBeNull();
      },
    );
  });

  it('offers Apple on iOS only (ADR 0012 D1)', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderIn('rtl', <Welcome />);
    expect(screen.queryByRole('button', { name: ar('auth.welcome.apple') })).toBeNull();
    jest.restoreAllMocks();
  });

  // R1 T202 (frame «الدخول: النقلة عند الضغط على البريد», its keyframes `wtL`, `wtF`, `wtY`): the
  // email sign-in page has no logo because the welcome's logo leaves with the welcome: it rises
  // 117, shrinks to 0.56 and fades over 490 ms, the words and the ways in fading before it, and only
  // then the sign-in opens. With reduce-motion on, nothing moves and the sign-in opens at once.
  describe('the logo moves from the welcome (T202)', () => {
    const logo = () => screen.getByTestId('welcome-logo');
    const departs = (reduced: boolean) => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced);
      // The animation runs to its end at once; the sign-in must not open before it ends.
      return jest.spyOn(Animated, 'timing').mockImplementation((value, config) => ({
        start: (done) => {
          if (config.toValue === 1) expect(mockNavigate).not.toHaveBeenCalled();
          (value as Animated.Value).setValue(config.toValue as number);
          done?.({ finished: true });
        },
        stop: () => undefined,
        reset: () => undefined,
      }));
    };
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('rises, shrinks and fades the logo, then opens the email sign-in', async () => {
      const timing = departs(false);
      await renderIn('rtl', <Welcome />);
      expect(styleOf(logo())).toMatchObject({
        opacity: 1,
        transform: [{ translateY: 0 }, { scale: 1 }],
      });
      await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.email') }));
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/email-sign-in'));
      expect(timing).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ toValue: 1, duration: 490, useNativeDriver: true }),
      );
      expect(styleOf(logo())).toMatchObject({
        opacity: 0,
        transform: [{ translateY: -117 }, { scale: 0.56 }],
      });
    });

    // T260: back from the email sign-in it comes in as it left, over the same time.
    it('brings the logo back as it left when the welcome is shown again', async () => {
      const timing = departs(false);
      await renderIn('rtl', <Welcome />);
      await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.email') }));
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/email-sign-in'));
      await act(async () => {
        mockOnFocus();
        await Promise.resolve();
      });
      expect(timing).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ toValue: 0, duration: 490, useNativeDriver: true }),
      );
      expect(styleOf(logo())).toMatchObject({
        opacity: 1,
        transform: [{ translateY: 0 }, { scale: 1 }],
      });
    });

    it('with reduce-motion on, moves nothing and opens the email sign-in at once', async () => {
      const timing = departs(true);
      await renderIn('rtl', <Welcome />);
      await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.email') }));
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/email-sign-in'));
      expect(timing).not.toHaveBeenCalled();
      expect(styleOf(logo())).toMatchObject({
        opacity: 1,
        transform: [{ translateY: 0 }, { scale: 1 }],
      });
    });
  });

  // T201 (FR-AUTH-5, FR-LOC-3 as amended): the app opens in the phone's language and the language
  // is changed from the settings, so the welcome screen has no switch.
  it('has no language switch', async () => {
    await inBothDirections(
      () => <Welcome />,
      (_rendered, direction) => {
        expect(screen.queryAllByRole('radio')).toHaveLength(0);
        expect(screen.queryByLabelText(said(direction, 'common.language.a11y.label'))).toBeNull();
      },
    );
  });

  it('signs a returning person in with Google: the nonce, the token, the session stored', async () => {
    mockIdentity.mockResolvedValue({ identityToken: 'google-token' });
    mockApi.api.auth.signInWithProvider.mutate.mockResolvedValue({
      outcome: 'session',
      ...tokens,
      landing: 'student_home',
    });
    await renderIn('rtl', <Welcome />);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.google') }));
    await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
    expect(mockIdentity).toHaveBeenCalledWith('google', 'nonce-1');
    // With a body: tRPC 11.19's server cannot read a mutation sent without one (T099).
    expect(mockApi.api.auth.providerNonce.mutate).toHaveBeenCalledWith({});
    expect(mockApi.api.auth.signInWithProvider.mutate).toHaveBeenCalledWith({
      provider: 'google',
      identityToken: 'google-token',
      nonce: 'nonce-1',
      attempt: ATTEMPT,
    });
    expect(mockApi.sessions.current()).toEqual(tokens);
  });

  it("carries the server's nonce unhashed to Google's module on Android and back with the token (B50 T148)", async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    process.env['EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID'] = 'web-client-id';
    mockRealProviders = true;
    mockApi.api.auth.providerNonce.mutate.mockResolvedValue({
      nonce: 'server-nonce-7f3a',
      expiresAt: '2026-10-21T10:05:00Z',
    });
    mockGoogleIdSignIn.mockResolvedValue({ idToken: 'google-id-token', email: 'amal@example.com' });
    mockApi.api.auth.signInWithProvider.mutate.mockResolvedValue({
      outcome: 'session',
      ...tokens,
      landing: 'student_home',
    });
    try {
      await renderIn('rtl', <Welcome />);
      await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.google') }));
      await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
      expect(mockGoogleIdSignIn).toHaveBeenCalledWith('web-client-id', 'server-nonce-7f3a');
      expect(mockApi.api.auth.signInWithProvider.mutate).toHaveBeenCalledWith({
        provider: 'google',
        identityToken: 'google-id-token',
        nonce: 'server-nonce-7f3a',
        attempt: ATTEMPT,
      });
    } finally {
      delete process.env['EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID'];
      jest.restoreAllMocks();
    }
  });

  it('starts the onboarding of a new person and opens Role', async () => {
    mockIdentity.mockResolvedValue({ identityToken: 'apple-token', authorizationCode: 'code-1' });
    mockApi.api.auth.signInWithProvider.mutate.mockResolvedValue({
      outcome: 'onboarding',
      onboardingToken: 'onboarding-1',
      prefill: { displayName: 'أمل', emailVerified: false },
    });
    await renderIn('rtl', <Welcome />);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.apple') }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/role'));
    expect(mockApi.api.auth.signInWithProvider.mutate).toHaveBeenCalledWith({
      provider: 'apple',
      identityToken: 'apple-token',
      nonce: 'nonce-1',
      authorizationCode: 'code-1',
      attempt: ATTEMPT,
    });
    expect(getDraft()).toMatchObject({
      onboardingToken: 'onboarding-1',
      identity: 'provider',
      displayName: 'أمل',
      emailVerified: false,
    });
    expect(mockApi.sessions.current()).toBeNull();
  });

  // R1 T207 (SRS DEC-138; FR-AUTH-13, §13 as amended): no answer names the way an address signs in.
  // A Google sign-in on a password account either links (a session) or answers SIGN_IN_FAILED,
  // which reads as any failed sign-in; an older server's EMAIL_IN_USE_BY_OTHER_METHOD reads the same.
  it.each([
    ['SIGN_IN_FAILED', []],
    ['EMAIL_IN_USE_BY_OTHER_METHOD', [{ path: 'email', code: 'email' }]],
    ['EMAIL_IN_USE_BY_OTHER_METHOD', [{ path: 'email', code: 'apple' }]],
  ] as const)(
    'answers a refused Google sign-in (%s) with the ordinary failure, naming no method (T207)',
    async (code, details) => {
      mockIdentity.mockResolvedValue({ identityToken: 'google-token', email: 'amal@example.com' });
      mockApi.api.auth.signInWithProvider.mutate.mockRejectedValue(apiError(code, [...details]));
      await inBothDirections(
        () => <Welcome />,
        async (_rendered, direction) => {
          await fireEvent.press(
            screen.getByRole('button', { name: said(direction, 'auth.welcome.google') }),
          );
          expect(await screen.findByText(said(direction, 'auth.welcome.failed'))).toBeTruthy();
          // T267: clear of the fade over the page's end.
          let clear = screen.getByText(said(direction, 'auth.welcome.failed')).parent;
          while (clear !== null && styleOf(clear)['paddingBottom'] !== designTokens.layout.fade) {
            clear = clear.parent;
          }
          expect(clear).not.toBeNull();
          // The removed conflict sheet's title (R1 T207).
          expect(screen.queryByText(/هذا البريد له حساب|already has an account/)).toBeNull();
          expect(screen.queryByText(/كلمة المرور|password|مسجّل|registered/i)).toBeNull();
        },
      );
      expect(getSession()).toEqual({ kind: 'signed-out' });
      expect(mockNavigate).not.toHaveBeenCalled();
    },
  );

  // R1 T207 (the owner's Q3 (a) of 2026-12-13): the onboarding starts over here when its last step
  // answers ONBOARDING_TOKEN_INVALID, and the welcome says so; it says nothing otherwise.
  it('says «تعذّر إتمام التسجيل. ابدأ من جديد.» when the onboarding starts over (T207)', async () => {
    mockParams = { problem: 'onboarding_restart' };
    await inBothDirections(
      () => <Welcome />,
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'onboarding.restart'))).toBeTruthy();
      },
    );
    mockParams = {};
    await renderIn('rtl', <Welcome />);
    expect(screen.queryByText(ar('onboarding.restart'))).toBeNull();
  });

  it('does nothing when the person closes the provider, and says so when it fails', async () => {
    mockIdentity.mockResolvedValueOnce(null);
    await renderIn('rtl', <Welcome />);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.google') }));
    await waitFor(() => expect(mockIdentity).toHaveBeenCalled());
    expect(mockApi.api.auth.signInWithProvider.mutate).not.toHaveBeenCalled();
    expect(screen.queryByText(ar('auth.welcome.failed'))).toBeNull();

    mockIdentity.mockRejectedValueOnce(new Error('the provider failed'));
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.google') }));
    expect(await screen.findByText(ar('auth.welcome.failed'))).toBeTruthy();
  });

  it('lands a new account refused as banned on the signed-out banned state (T097)', async () => {
    clearDraft();
    mockIdentity.mockResolvedValue({ identityToken: 'google-token', email: 'amal@example.com' });
    mockApi.api.auth.signInWithProvider.mutate.mockRejectedValue(apiError('ACCOUNT_RESTRICTED'));
    await renderIn('rtl', <Welcome />);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.google') }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/banned'));
    expect(screen.queryByText(ar('auth.welcome.failed'))).toBeNull();
    expect(getSession()).toEqual({ kind: 'signed-out' });
    expect(mockApi.sessions.current()).toBeNull();
    expect(getDraft()).toBeNull();
  });

  it('keeps the failed line for any other refusal of the provider sign-in', async () => {
    mockIdentity.mockResolvedValue({ identityToken: 'google-token' });
    mockApi.api.auth.signInWithProvider.mutate.mockRejectedValue(apiError('FORBIDDEN'));
    await renderIn('rtl', <Welcome />);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.google') }));
    expect(await screen.findByText(ar('auth.welcome.failed'))).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalledWith('/(auth)/banned');
  });

  it('offers the development sign-in only behind its flag, with the stand-in token', async () => {
    mockDevEnabled = true;
    mockApi.api.auth.signInWithProvider.mutate.mockResolvedValue({
      outcome: 'session',
      ...tokens,
      landing: 'student_home',
    });
    await renderIn('rtl', <Welcome />);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.devSignIn') }));
    await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
    const [input] = mockApi.api.auth.signInWithProvider.mutate.mock.calls[0] as [
      { provider: string; identityToken: string; nonce: string },
    ];
    expect(input.provider).toBe('google');
    expect(input.identityToken).toMatch(/^fake\.google\.[\w-]+\..+\.verified\.nonce-1$/);
    expect(mockIdentity).not.toHaveBeenCalled();
  });

  it.each<[ColorScheme, 'rtl' | 'ltr']>([
    ['light', 'rtl'],
    ['dark', 'ltr'],
  ])('draws on the %s theme background (T106)', async (scheme, direction) => {
    const rendered = await renderIn(direction, <Welcome />, scheme);
    const provider = rendered.toJSON() as { children: { props: Record<string, unknown> }[] };
    const [root] = provider.children;
    expect(styleOf(root!)['backgroundColor']).toBe(colour(scheme, 'bg'));
  });
});

describe('EmailSignIn', () => {
  it('draws the two fields, the forgotten-password link and the way to an account', async () => {
    await inBothDirections(
      () => <EmailSignIn />,
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'auth.emailSignIn.title'))).toBeTruthy();
        expect(screen.getByLabelText(said(direction, 'auth.field.email'))).toBeTruthy();
        expect(screen.getByLabelText(said(direction, 'auth.field.password'))).toBeTruthy();
        expect(
          screen.getByRole('link', { name: said(direction, 'auth.emailSignIn.forgotPassword') }),
        ).toBeTruthy();
        expect(
          screen.getByRole('link', { name: said(direction, 'auth.emailSignIn.createAccount') }),
        ).toBeTruthy();
      },
    );
  });

  it('signs in and stores the session', async () => {
    mockApi.api.auth.email.signIn.mutate.mockResolvedValue({ ...tokens, landing: 'teacher_home' });
    await renderIn('rtl', <EmailSignIn />);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.email')), 'amal@example.com');
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.password')), 'a long secret');
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.emailSignIn.signIn') }));
    await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
    expect(mockApi.api.auth.email.signIn.mutate).toHaveBeenCalledWith({
      email: 'amal@example.com',
      password: 'a long secret',
      attempt: ATTEMPT,
    });
    expect(mockApi.sessions.current()).toEqual(tokens);
  });

  it('says one sentence for a wrong email or password, announced (EmailSignInError)', async () => {
    mockApi.api.auth.email.signIn.mutate.mockRejectedValue(apiError('SIGN_IN_FAILED'));
    await renderIn('rtl', <EmailSignIn />);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.email')), 'amal@example.com');
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.password')), 'wrong one');
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.emailSignIn.signIn') }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText(ar('auth.emailSignIn.error.invalidCredentials'))).toBeTruthy();
    expect(getSession()).toEqual({ kind: 'signed-out' });
  });

  // T065 of specs/004-sessions: an action refused with `RATE_LIMITED` says when to try again.
  it.each([
    ['gives the time', '61', 'common.state.rateLimitedIn', { count: 2 }],
    ['gives no time', undefined, 'common.state.rateLimited', undefined],
  ] as const)(
    'says so in place of the generic banner when RATE_LIMITED %s (T065)',
    async (_case, seconds, key, values) => {
      mockApi.api.auth.email.signIn.mutate.mockRejectedValue(
        apiError(
          'RATE_LIMITED',
          seconds === undefined ? [] : [{ path: 'retryAfterSeconds', code: seconds }],
        ),
      );
      await inBothDirections(
        () => <EmailSignIn />,
        async (_rendered, direction) => {
          await fireEvent.changeText(
            screen.getByLabelText(said(direction, 'auth.field.email')),
            'amal@example.com',
          );
          await fireEvent.changeText(
            screen.getByLabelText(said(direction, 'auth.field.password')),
            'a long secret',
          );
          await fireEvent.press(
            screen.getByRole('button', { name: said(direction, 'auth.emailSignIn.signIn') }),
          );
          expect(await screen.findByText(said(direction, key, values))).toBeTruthy();
          expect(screen.queryByText(said(direction, 'common.state.actionError'))).toBeNull();
        },
      );
    },
  );

  // R1 T202 (FR-129 as amended): the email sign-in page has no logo, and stays as it is when the
  // keyboard opens: its action rises above the keyboard.
  it('has no logo and lifts its action above the keyboard (T202)', async () => {
    await inBothDirections(
      () => <EmailSignIn />,
      (_rendered, direction) => {
        for (const key of ['common.brand.mark', 'common.brand.name'] as const) {
          expect(
            screen.queryByText(said(direction, key), { includeHiddenElements: true }),
          ).toBeNull();
        }
      },
    );
    await renderIn('rtl', <EmailSignIn />);
    const signIn = screen.getByRole('button', { name: ar('auth.emailSignIn.signIn') });
    expect(await liftedBy(signIn, 300)).toBe(300);
  });

  // R1 T202 (lane G1's Q3; frame «الدخول: النقلة عند الضغط على البريد», keyframes `wtBf`, `wtBf2`,
  // `wtBf3`): as the page fades in, the email field, the password field and the forgotten-password
  // link each rise 16 into place over 770 ms, 70 ms after the one before, on (0.2, 0.6, 0.3, 1).
  // With reduce-motion on, nothing moves.
  describe('the fields rise as the page appears (T202)', () => {
    const pieces = () =>
      ['sign-in-rise-0', 'sign-in-rise-1', 'sign-in-rise-2'].map((id) => screen.getByTestId(id));
    /** Holds each animation until `run` is called, so the start is read before the end. */
    const appears = (reduced: boolean) => {
      jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduced);
      const held: (() => void)[] = [];
      const timing = jest.spyOn(Animated, 'timing').mockImplementation((value, config) => ({
        start: (done) => {
          held.push(() => {
            (value as Animated.Value).setValue(config.toValue as number);
            done?.({ finished: true });
          });
        },
        stop: () => undefined,
        reset: () => undefined,
      }));
      return { timing, run: () => held.forEach((end) => end()) };
    };
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('rises each piece 16 into place, 70 ms after the one before, over 770 ms', async () => {
      const { timing, run } = appears(false);
      await renderIn('rtl', <EmailSignIn />);
      await waitFor(() => expect(timing).toHaveBeenCalledTimes(3));
      for (const piece of pieces()) {
        expect(styleOf(piece)).toMatchObject({ transform: [{ translateY: 16 }] });
      }
      expect(timing.mock.calls.map(([, config]) => config)).toEqual(
        [0, 70, 140].map((delay) =>
          expect.objectContaining({ toValue: 1, duration: 770, delay, useNativeDriver: true }),
        ),
      );
      const curve = Easing.bezier(0.2, 0.6, 0.3, 1);
      for (const [, config] of timing.mock.calls) {
        expect(config.easing?.(0.4)).toBeCloseTo(curve(0.4), 6);
      }
      await act(async () => run());
      for (const piece of pieces()) {
        expect(styleOf(piece)).toMatchObject({ transform: [{ translateY: 0 }] });
      }
    });

    it('with reduce-motion on, moves nothing: each piece stands in place at once', async () => {
      const { timing } = appears(true);
      await renderIn('rtl', <EmailSignIn />);
      await waitFor(() =>
        expect(styleOf(screen.getByTestId('sign-in-rise-2'))).toMatchObject({
          transform: [{ translateY: 0 }],
        }),
      );
      for (const piece of pieces()) {
        expect(styleOf(piece)).toMatchObject({ transform: [{ translateY: 0 }] });
      }
      expect(timing).not.toHaveBeenCalled();
    });
  });

  it('leads to the forgotten password and to a new account', async () => {
    await renderIn('rtl', <EmailSignIn />);
    await fireEvent.press(
      screen.getByRole('link', { name: ar('auth.emailSignIn.forgotPassword') }),
    );
    await fireEvent.press(screen.getByRole('link', { name: ar('auth.emailSignIn.createAccount') }));
    expect(mockNavigate.mock.calls).toEqual([
      ['/(auth)/forgot-password'],
      ['/(auth)/email-sign-up'],
    ]);
  });
});

describe('EmailSignUp', () => {
  const fill = async (email: string, password: string, confirm: string) => {
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.email')), email);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.password')), password);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.confirmPassword')), confirm);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.emailSignUp.sendCode') }));
  };

  it('draws the three fields in both languages', async () => {
    await inBothDirections(
      () => <EmailSignUp />,
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'auth.emailSignUp.title'))).toBeTruthy();
        expect(screen.getByLabelText(said(direction, 'auth.field.confirmPassword'))).toBeTruthy();
      },
    );
  });

  it('refuses a short password and two that differ, asking nothing of the server', async () => {
    await renderIn('rtl', <EmailSignUp />);
    await fill('amal@example.com', 'short', 'short');
    expect(await screen.findByText(ar('auth.password.minLength'))).toBeTruthy();
    await fill('amal@example.com', 'a long secret', 'another secret');
    expect(await screen.findByText(ar('auth.password.mismatch'))).toBeTruthy();
    await fill('not an email', 'a long secret', 'a long secret');
    expect(await screen.findByText(ar('auth.field.emailInvalid'))).toBeTruthy();
    expect(mockApi.api.auth.email.requestSignUpCode.mutate).not.toHaveBeenCalled();
  });

  it('sends the code and opens the code screen, the password kept on the device', async () => {
    await renderIn('rtl', <EmailSignUp />);
    await fill('Amal@Example.com', 'a long secret', 'a long secret');
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/otp'));
    expect(mockApi.api.auth.email.requestSignUpCode.mutate).toHaveBeenCalledWith({
      email: 'Amal@Example.com',
      password: 'a long secret',
    });
  });

  /** The password field's own column: the nearest view holding its input and not the confirmation's. */
  const passwordField = (
    inside: ReturnType<typeof screen.getByText>,
    direction: 'rtl' | 'ltr' = 'rtl',
  ) => {
    for (let at = inside.parent; at !== null; at = at.parent) {
      if (within(at).queryByLabelText(said(direction, 'auth.field.password')) !== null) {
        expect(
          within(at).queryByLabelText(said(direction, 'auth.field.confirmPassword')),
        ).toBeNull();
        return at;
      }
    }
    throw new Error('no field holds the text');
  };

  // T137 (the owner's decision of 2026-11-01): a breached password is told at the step that holds
  // its field, under the field, and no code goes out.
  it('says a breached password under its own field, the code screen not opened', async () => {
    mockApi.api.auth.email.requestSignUpCode.mutate.mockRejectedValue(apiError('PASSWORD_WEAK'));
    clearPendingEmail();
    await renderIn('rtl', <EmailSignUp />);
    await fill('amal@example.com', 'password123', 'password123');
    const told = await screen.findByText(ar('auth.password.weak'));
    expect(passwordField(told)).toBeTruthy();
    expect(screen.queryByText(ar('auth.password.minLength'))).toBeNull();
    expect(screen.queryByText(ar('common.state.actionError'))).toBeNull();
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(getPendingEmail()).toBeNull();
  });

  it('says a breached password under its field when the last step leads back here', async () => {
    mockParams = { problem: 'password_weak' };
    await inBothDirections(
      () => <EmailSignUp />,
      (_rendered, direction) => {
        expect(
          passwordField(screen.getByText(said(direction, 'auth.password.weak')), direction),
        ).toBeTruthy();
      },
    );
  });
});

describe('Otp', () => {
  beforeEach(() =>
    setPendingEmail('amal@example.com', 'a long secret', addSeconds(new Date(), 120)),
  );

  it('names the address, draws six cells and the resend countdown', async () => {
    await inBothDirections(
      () => <Otp />,
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'auth.otp.title'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'auth.otp.lede', { email: 'amal@example.com' })),
        ).toBeTruthy();
        expect(screen.getByTestId('otp-input')).toBeTruthy();
        expect(
          screen.getByText(
            new RegExp(said(direction, 'auth.otp.resendIn', { time: 'X' }).replace('X', '.+')),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('verifies the code and starts the onboarding of the email identity with its password', async () => {
    mockApi.api.auth.email.verifySignUpCode.mutate.mockResolvedValue({
      onboardingToken: 'email-1',
    });
    await renderIn('rtl', <Otp />);
    await fireEvent.changeText(screen.getByTestId('otp-input'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.otp.confirm') }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/role'));
    expect(mockApi.api.auth.email.verifySignUpCode.mutate).toHaveBeenCalledWith({
      email: 'amal@example.com',
      code: '123456',
    });
    expect(getDraft()).toMatchObject({
      onboardingToken: 'email-1',
      identity: 'email',
      password: 'a long secret',
      email: 'amal@example.com',
      emailVerified: true,
    });
  });

  it('lands a proved address refused as banned on the signed-out banned state (T097)', async () => {
    clearDraft();
    mockApi.api.auth.email.verifySignUpCode.mutate.mockRejectedValue(
      apiError('ACCOUNT_RESTRICTED'),
    );
    await renderIn('rtl', <Otp />);
    await fireEvent.changeText(screen.getByTestId('otp-input'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.otp.confirm') }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/banned'));
    expect(screen.queryByText(ar('common.state.actionError'))).toBeNull();
    expect(getSession()).toEqual({ kind: 'signed-out' });
    expect(mockApi.sessions.current()).toBeNull();
    expect(getDraft()).toBeNull();
    // The password chosen on EmailSignUp is dropped with the address.
    expect(getPendingEmail()).toBeNull();
  });

  it('keeps the general line for any other refusal of the code', async () => {
    mockApi.api.auth.email.verifySignUpCode.mutate.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', <Otp />);
    await fireEvent.changeText(screen.getByTestId('otp-input'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.otp.confirm') }));
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalledWith('/(auth)/banned');
    expect(getPendingEmail()).toMatchObject({
      email: 'amal@example.com',
      password: 'a long secret',
    });
  });

  // R1 T207: a sign-up on a registered address goes on as for a new one, and its code step answers
  // CODE_INVALID; an older server's EMAIL_IN_USE_BY_OTHER_METHOD names no method either.
  it('reads a registered address’s code as a wrong code, and names no method (T207)', async () => {
    mockApi.api.auth.email.verifySignUpCode.mutate.mockRejectedValueOnce(apiError('CODE_INVALID'));
    await renderIn('rtl', <Otp />);
    await fireEvent.changeText(screen.getByTestId('otp-input'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.otp.confirm') }));
    expect(await screen.findByText(ar('auth.code.wrong'))).toBeTruthy();
    mockApi.api.auth.email.verifySignUpCode.mutate.mockRejectedValueOnce(
      apiError('EMAIL_IN_USE_BY_OTHER_METHOD', [{ path: 'email', code: 'google' }]),
    );
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.otp.confirm') }));
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(screen.queryByText('هذا البريد له حساب بالفعل')).toBeNull();
    expect(screen.queryByText(/Google|جوجل/)).toBeNull();
    expect(getDraft()).toBeNull();
  });
});

// R1 T194 and T203 (SRS FR-AUTH-1, FR-AUTH-6, NFR-SEC-10 as amended, DEC-135): the code screen
// counts the wait the server answered, from the request's `{ retryAfterSeconds }`, from a refused
// request's `RATE_LIMITED` and from the last attempt's `CODE_INVALID`; «إعادة الإرسال» waits for
// it. A wrong code reads «الرمز غير صحيح.», never what is left, and the boxes never turn red.
describe('the one-time code’s wait and errors (T194, T203)', () => {
  const NOW = new Date('2026-12-13T10:00:00.000Z');
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, advanceTimers: true });
    setPendingEmail('amal@example.com', 'a long secret', addSeconds(NOW, 120));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const waitingLine = (direction: 'rtl' | 'ltr', seconds: number) =>
    said(direction, 'auth.otp.resendIn', {
      time: formatCountdown(seconds, direction === 'rtl' ? 'ar' : 'en'),
    });
  const newCodeLine = (direction: 'rtl' | 'ltr', seconds: number) =>
    said(direction, 'auth.code.waitNew', {
      time: formatCountdown(seconds, direction === 'rtl' ? 'ar' : 'en'),
    });
  /** The six boxes the code is drawn in. */
  const boxes = (rendered: Awaited<ReturnType<typeof renderIn>>) =>
    nodesOf(rendered).filter(
      (node) =>
        styleOf(node)['height'] === designTokens.size['otp-height'] &&
        styleOf(node)['borderWidth'] !== undefined,
    );
  const tryCode = async (code: string, direction: 'rtl' | 'ltr' = 'rtl') => {
    await fireEvent.changeText(screen.getByTestId('otp-input'), code);
    await fireEvent.press(
      screen.getByRole('button', { name: said(direction, 'auth.otp.confirm') }),
    );
  };

  it('counts the wait down from the seconds the sign-up request answered (T194)', async () => {
    clearPendingEmail();
    mockApi.api.auth.email.requestSignUpCode.mutate.mockResolvedValue({ retryAfterSeconds: 95 });
    const signUp = await renderIn('rtl', <EmailSignUp />);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.email')), 'amal@example.com');
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.password')), 'a long secret');
    await fireEvent.changeText(
      screen.getByLabelText(ar('auth.field.confirmPassword')),
      'a long secret',
    );
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.emailSignUp.sendCode') }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/otp'));
    await signUp.unmount();
    await inBothDirections(
      () => <Otp />,
      (_rendered, direction) => {
        expect(screen.getByText(waitingLine(direction, 95))).toBeTruthy();
        expect(screen.queryByRole('link', { name: said(direction, 'auth.otp.resend') })).toBeNull();
      },
    );
    await renderIn('rtl', <Otp />);
    await act(() => jest.advanceTimersByTime(30_000));
    expect(screen.getByText(waitingLine('rtl', 65))).toBeTruthy();
    await act(() => jest.advanceTimersByTime(65_000));
    expect(screen.getByRole('link', { name: ar('auth.otp.resend') })).toBeTruthy();
  });

  it('says «الرمز غير صحيح.» for a wrong code, counts nothing left and never reddens a box', async () => {
    mockApi.api.auth.email.verifySignUpCode.mutate.mockRejectedValue(apiError('CODE_INVALID'));
    await inBothDirections(
      () => <Otp />,
      async (rendered, direction) => {
        await tryCode('000000', direction);
        expect(await screen.findByText(said(direction, 'auth.code.wrong'))).toBeTruthy();
        expect(boxes(rendered)).toHaveLength(6);
        for (const box of boxes(rendered)) {
          expect(styleOf(box)['borderColor']).not.toBe(colour('light', 'danger'));
        }
        expect(screen.queryByText(/\d+ (محاولة|محاولات|attempt)/)).toBeNull();
        // The wait of the sent code still runs; nothing is asked of the person.
        expect(screen.getByText(waitingLine(direction, 120))).toBeTruthy();
      },
    );
  });

  it('after the last attempt shows the wait from CODE_INVALID and holds the confirm', async () => {
    mockApi.api.auth.email.verifySignUpCode.mutate.mockRejectedValue(
      apiError('CODE_INVALID', [{ path: 'retryAfterSeconds', code: '900' }]),
    );
    await inBothDirections(
      () => <Otp />,
      async (rendered, direction) => {
        await tryCode('000000', direction);
        expect(await screen.findByText(newCodeLine(direction, 900))).toBeTruthy();
        expect(screen.queryByText(said(direction, 'auth.code.wrong'))).toBeNull();
        expect(screen.queryByText(waitingLine(direction, 120))).toBeNull();
        expect(
          screen.getByRole('button', { name: said(direction, 'auth.otp.confirm') }).props[
            'accessibilityState'
          ],
        ).toMatchObject({ disabled: true });
        for (const box of boxes(rendered)) {
          expect(styleOf(box)['borderColor']).not.toBe(colour('light', 'danger'));
        }
      },
    );
  });

  it('counts a refused resend down from RATE_LIMITED’s seconds, the resend held meanwhile', async () => {
    setPendingEmail('amal@example.com', 'a long secret', addSeconds(NOW, 0));
    mockApi.api.auth.email.requestSignUpCode.mutate.mockRejectedValue(
      apiError('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '75' }]),
    );
    await renderIn('rtl', <Otp />);
    await fireEvent.press(screen.getByRole('link', { name: ar('auth.otp.resend') }));
    expect(await screen.findByText(newCodeLine('rtl', 75))).toBeTruthy();
    expect(screen.queryByRole('link', { name: ar('auth.otp.resend') })).toBeNull();
    expect(mockApi.api.auth.email.requestSignUpCode.mutate).toHaveBeenCalledWith({
      email: 'amal@example.com',
    });
  });

  it('starts the wait again from the seconds a resend answered', async () => {
    setPendingEmail('amal@example.com', 'a long secret', addSeconds(NOW, 0));
    mockApi.api.auth.email.requestSignUpCode.mutate.mockResolvedValue({ retryAfterSeconds: 110 });
    await renderIn('rtl', <Otp />);
    await fireEvent.press(screen.getByRole('link', { name: ar('auth.otp.resend') }));
    expect(await screen.findByText(waitingLine('rtl', 110))).toBeTruthy();
    expect(screen.queryByRole('link', { name: ar('auth.otp.resend') })).toBeNull();
  });
});

// Deep review 3, L6-6: a code request refused for the wait between two codes opens the code's page
// all the same, with that wait; no other refusal does.
describe('a code sent a moment ago (L6-6)', () => {
  const NOW = new Date('2026-12-23T10:00:00.000Z');
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, advanceTimers: true });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const EMAIL = 'amal@example.com';
  const PASSWORD = 'a long secret';
  const seconds = { path: 'retryAfterSeconds', code: '75' };
  const refusal = (cause?: string) =>
    apiError(
      'RATE_LIMITED',
      cause === undefined ? [seconds] : [seconds, { path: 'cause', code: cause }],
    );
  const askSignUp = async () => {
    await renderIn('rtl', <EmailSignUp />);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.email')), EMAIL);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.password')), PASSWORD);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.confirmPassword')), PASSWORD);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.emailSignUp.sendCode') }));
  };
  const askReset = async () => {
    await renderIn('rtl', <ForgotPassword />);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.email')), EMAIL);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.forgotPassword.sendCode') }));
  };
  const cases = [
    [
      'the sign-up',
      askSignUp,
      () => mockApi.api.auth.email.requestSignUpCode.mutate,
      '/(auth)/otp',
      PASSWORD,
    ],
    [
      'the forgotten password',
      askReset,
      () => mockApi.api.auth.email.requestPasswordReset.mutate,
      '/(auth)/reset-password',
      undefined,
    ],
  ] as const;

  it.each(cases)(
    '%s opens the code’s page with the wait left',
    async (...[, ask, request, route, password]) => {
      clearPendingEmail();
      request().mockRejectedValue(refusal('resend_wait'));
      await ask();
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(route));
      const pending = getPendingEmail();
      expect(pending).toMatchObject({ email: EMAIL });
      expect(pending?.password).toBe(password);
      const left = secondsUntil(pending?.nextCodeAt ?? '', NOW);
      expect(left).toBeGreaterThanOrEqual(75);
      expect(left).toBeLessThan(80);
      expect(
        screen.queryByText(said('rtl', 'common.state.rateLimitedIn', { count: 2 })),
      ).toBeNull();
    },
  );

  it.each(cases)('%s stays for a rate limit, a lockout or a cap', async (...[, ask, request]) => {
    for (const cause of [undefined, 'lockout', 'daily_cap']) {
      clearPendingEmail();
      request().mockRejectedValue(refusal(cause));
      await ask();
      expect(
        await screen.findByText(said('rtl', 'common.state.rateLimitedIn', { count: 2 })),
      ).toBeTruthy();
      expect(mockNavigate).not.toHaveBeenCalled();
      expect(getPendingEmail()).toBeNull();
      await cleanup();
    }
  });

  it('the sign-in says a mistyped address under its field, and sends nothing', async () => {
    await renderIn('rtl', <EmailSignIn />);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.email')), 'amal@example');
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.password')), PASSWORD);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.emailSignIn.signIn') }));
    expect(await screen.findByText(ar('auth.field.emailInvalid'))).toBeTruthy();
    expect(mockApi.api.auth.email.signIn.mutate).not.toHaveBeenCalled();
  });
});

describe('ForgotPassword', () => {
  it('sends the code with one answer for every address and opens the recovery code', async () => {
    await inBothDirections(
      () => <ForgotPassword />,
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'auth.forgotPassword.lede'))).toBeTruthy();
      },
    );
    await renderIn('rtl', <ForgotPassword />);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.email')), 'amal@example.com');
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.forgotPassword.sendCode') }));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/reset-password'));
    expect(mockApi.api.auth.email.requestPasswordReset.mutate).toHaveBeenCalledWith({
      email: 'amal@example.com',
    });
  });

  // R1 T202 (FR-129 as amended): «الدخول بطريقة أخرى» is removed.
  it('offers no other way in (T202)', async () => {
    await inBothDirections(
      () => <ForgotPassword />,
      (_rendered, direction) => {
        expect(screen.queryAllByRole('link')).toHaveLength(0);
        expect(screen.queryByText(/طريقة أخرى|another way/)).toBeNull();
      },
    );
  });
});

// R1 T202 (SRS FR-AUTH-6 as amended; the owner's «ب» of 2026-12-13): the reset is two pages.
// «رمز الاستعادة» sends `auth.email.verifyResetCode({ email, code })` and keeps the permit it
// answers in memory only; «كلمة مرور جديدة» sends `auth.email.setNewPassword({ resetToken,
// newPassword })`, which answers a session. `PASSWORD_WEAK` keeps the person and the permit on the
// password page; `CODE_INVALID` there sends them back to ask for a new code. The one-call
// `auth.email.resetPassword` is never called.
describe('ResetPassword, in two pages (T202)', () => {
  const NOW = new Date('2026-12-13T10:00:00.000Z');
  const PERMIT = 'reset-permit-7f3a';
  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, advanceTimers: true });
    setPendingEmail('amal@example.com', undefined, addSeconds(NOW, 120));
    keptSecurely.clear();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const verify = async (code: string, direction: 'rtl' | 'ltr' = 'rtl') => {
    await fireEvent.changeText(screen.getByTestId('otp-input'), code);
    await fireEvent.press(
      screen.getByRole('button', { name: said(direction, 'auth.resetCode.verify') }),
    );
  };
  const save = async (password: string, direction: 'rtl' | 'ltr' = 'rtl') => {
    // 002:T232: in English the bar's title is the field's label too; the field is the last.
    const fields = await screen.findAllByLabelText(said(direction, 'auth.field.newPassword'));
    await fireEvent.changeText(fields[fields.length - 1] as (typeof fields)[number], password);
    await fireEvent.changeText(
      screen.getByLabelText(said(direction, 'auth.field.confirmPassword')),
      password,
    );
    await fireEvent.press(
      screen.getByRole('button', { name: said(direction, 'auth.resetPassword.save') }),
    );
  };
  const permitted = () =>
    mockApi.api.auth.email.verifyResetCode.mutate.mockResolvedValue({ resetToken: PERMIT });

  it('opens on «رمز الاستعادة»: the address, the code and «تحقق», no password yet', async () => {
    await inBothDirections(
      () => <ResetPassword />,
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'auth.resetCode.title'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'auth.resetCode.lede', { email: 'amal@example.com' })),
        ).toBeTruthy();
        expect(screen.getByTestId('otp-input')).toBeTruthy();
        expect(
          screen.getByRole('button', { name: said(direction, 'auth.resetCode.verify') }),
        ).toBeTruthy();
        expect(screen.queryByLabelText(said(direction, 'auth.field.newPassword'))).toBeNull();
      },
    );
  });

  it('spends a right code for a permit and opens «كلمة مرور جديدة»', async () => {
    permitted();
    await renderIn('rtl', <ResetPassword />);
    await verify('123456');
    expect(await screen.findByText(ar('auth.resetPassword.title'))).toBeTruthy();
    expect(screen.getByText(ar('auth.newPassword.lede'))).toBeTruthy();
    expect(screen.queryByTestId('otp-input')).toBeNull();
    expect(mockApi.api.auth.email.verifyResetCode.mutate).toHaveBeenCalledWith({
      email: 'amal@example.com',
      code: '123456',
    });
  });

  it('refuses a wrong code on the code page with «الرمز غير صحيح.»', async () => {
    mockApi.api.auth.email.verifyResetCode.mutate.mockRejectedValue(apiError('CODE_INVALID'));
    await renderIn('rtl', <ResetPassword />);
    await verify('000000');
    expect(await screen.findByText(ar('auth.code.wrong'))).toBeTruthy();
    expect(screen.queryByLabelText(ar('auth.field.newPassword'))).toBeNull();
  });

  it('after the last attempt shows the wait and holds «تحقق» (T203)', async () => {
    mockApi.api.auth.email.verifyResetCode.mutate.mockRejectedValue(
      apiError('CODE_INVALID', [{ path: 'retryAfterSeconds', code: '900' }]),
    );
    await renderIn('rtl', <ResetPassword />);
    await verify('000000');
    expect(
      await screen.findByText(ar('auth.code.waitNew', { time: formatCountdown(900, 'ar') })),
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: ar('auth.resetCode.verify') }).props['accessibilityState'],
    ).toMatchObject({ disabled: true });
  });

  it('saves the new password with the permit and signs in, never the one-call reset', async () => {
    permitted();
    mockApi.api.auth.email.setNewPassword.mutate.mockResolvedValue({
      ...tokens,
      landing: 'student_home',
    });
    await renderIn('rtl', <ResetPassword />);
    await verify('123456');
    await save('a new long secret');
    await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
    expect(mockApi.api.auth.email.setNewPassword.mutate).toHaveBeenCalledWith({
      resetToken: PERMIT,
      newPassword: 'a new long secret',
    });
    expect(mockApi.api.auth.email.resetPassword.mutate).not.toHaveBeenCalled();
    expect(mockApi.sessions.current()).toEqual(tokens);
    expect(getPendingEmail()).toBeNull();
  });

  it('keeps the person and the permit on the password page for PASSWORD_WEAK', async () => {
    permitted();
    mockApi.api.auth.email.setNewPassword.mutate
      .mockRejectedValueOnce(apiError('PASSWORD_WEAK'))
      .mockResolvedValueOnce({ ...tokens, landing: 'student_home' });
    await renderIn('rtl', <ResetPassword />);
    await verify('123456');
    await save('password1');
    expect(await screen.findByText(ar('auth.password.weak'))).toBeTruthy();
    expect(screen.getByLabelText(ar('auth.field.newPassword'))).toBeTruthy();
    expect(getSession()).toEqual({ kind: 'signed-out' });
    await save('a new long secret');
    await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
    expect(mockApi.api.auth.email.setNewPassword.mutate.mock.calls).toEqual([
      [{ resetToken: PERMIT, newPassword: 'password1' }],
      [{ resetToken: PERMIT, newPassword: 'a new long secret' }],
    ]);
    expect(mockApi.api.auth.email.verifyResetCode.mutate).toHaveBeenCalledTimes(1);
  });

  it('sends the person back to ask for a new code when the permit is refused (CODE_INVALID)', async () => {
    permitted();
    mockApi.api.auth.email.setNewPassword.mutate.mockRejectedValue(apiError('CODE_INVALID'));
    await inBothDirections(
      () => <ResetPassword />,
      async (_rendered, direction) => {
        await verify('123456', direction);
        await save('a new long secret', direction);
        expect(await screen.findByText(said(direction, 'auth.resetCode.askNew'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'auth.resetCode.title'))).toBeTruthy();
        expect(screen.queryByLabelText(said(direction, 'auth.field.newPassword'))).toBeNull();
      },
    );
    expect(getSession()).toEqual({ kind: 'signed-out' });
  });

  it('keeps the permit in memory only: no store, no route, no pending address holds it', async () => {
    permitted();
    await renderIn('rtl', <ResetPassword />);
    await verify('123456');
    await screen.findByLabelText(ar('auth.field.newPassword'));
    expect([...keptSecurely.values()]).not.toContain(PERMIT);
    expect(mockApi.sessions.current()).toBeNull();
    expect(JSON.stringify(mockNavigate.mock.calls)).not.toContain(PERMIT);
    expect(JSON.stringify(getPendingEmail())).not.toContain(PERMIT);
  });

  it('asks for a new code from the code page, counting the wait from its answer (T194)', async () => {
    setPendingEmail('amal@example.com', undefined, addSeconds(NOW, 0));
    mockApi.api.auth.email.requestPasswordReset.mutate.mockResolvedValue({
      retryAfterSeconds: 110,
    });
    await renderIn('rtl', <ResetPassword />);
    await fireEvent.press(screen.getByRole('link', { name: ar('auth.otp.resend') }));
    expect(
      await screen.findByText(ar('auth.otp.resendIn', { time: formatCountdown(110, 'ar') })),
    ).toBeTruthy();
    expect(mockApi.api.auth.email.requestPasswordReset.mutate).toHaveBeenCalledWith({
      email: 'amal@example.com',
    });
  });
});

// 002:T232 (diff A G1–G4; frames st1 «شاشة الدخول», st2 «الدخول: حركة الشعار», st4, st5, st7, st8,
// st11, st12, st13 in docs/design/redesign/app.js): the welcome's full logo, centred at 150 and drawn
// in as it opens, the tagline centred at title-3 and the three lines (the first icon gold, the other
// two grey); the pages with a back arrow carry their title in the bar and the lede under it; the
// sign-in's title centred at title-3 in an empty bar, its error a banner above the fields; the
// code's «تغيير البريد» on the resend line; the sign-up's «لديك حساب؟ الدخول» in the body.
describe('the sign-in pages as drawn (T232)', () => {
  /** Every host node under `node`. */
  const hostsIn = (node: { readonly children: readonly unknown[] }) => {
    const found: { type: unknown; props: Record<string, unknown> }[] = [];
    const walk = (child: unknown) => {
      if (child === null || typeof child !== 'object') return;
      const host = child as (typeof found)[number] & { children?: readonly unknown[] };
      found.push(host);
      for (const next of host.children ?? []) walk(next);
    };
    for (const child of node.children) walk(child);
    return found;
  };
  /** The colour the icon of the welcome's line `text` is drawn in. */
  const lineIconColour = (text: string) => {
    let line = screen.getByText(text).parent;
    while (line !== null && styleOf(line)['flexDirection'] !== 'row') line = line.parent;
    if (line === null) throw new Error(`no line holds ${text}`);
    return hostsIn(line).find((host) => host.type === 'RNSVGSvgView')?.props['stroke'];
  };
  /** True when the text `text` sits inside the page's scrolling body, not its footer. */
  const inBody = (text: string) => {
    let node = screen.getByText(text, { exact: false }).parent;
    while (node !== null && node.type !== 'RCTScrollView') node = node.parent;
    return node !== null;
  };
  /** The title in the bar: a header at the headline's size, drawn once. */
  const titleInBar = (title: string) => {
    const header = screen.getByRole('header', { name: title });
    expect(styleOf(within(header).getByText(title))['fontSize']).toBe(
      designTokens.text.headline.size,
    );
    expect(screen.getAllByText(title)).toHaveLength(1);
  };

  it('draws the welcome: the logo centred at 150, drawn in, the tagline at title-3 and three lines (st1, st2)', async () => {
    await inBothDirections(
      () => <Welcome />,
      (_rendered, direction) => {
        const logo = screen.getByTestId('welcome-logo');
        expect(styleOf(logo)['alignSelf']).toBe('center');
        const drawn = hostsIn(logo);
        // The logo's box (1600 across) at 150, drawn in through its masks.
        expect(
          drawn.some(
            (host) =>
              host.type === 'RNSVGSvgView' &&
              host.props['vbWidth'] === 1600 &&
              host.props['bbWidth'] === 150,
          ),
        ).toBe(true);
        expect(drawn.some((host) => host.type === 'RNSVGMask')).toBe(true);
        expect(styleOf(screen.getByText(said(direction, 'auth.welcome.tagline')))).toMatchObject({
          fontSize: designTokens.text['title-3'].size,
          textAlign: 'center',
        });
        expect(screen.getByText(said(direction, 'auth.welcome.feature.tracks'))).toBeTruthy();
        expect(lineIconColour(said(direction, 'auth.welcome.feature.isnad'))).toBe(
          colour('light', 'accent-text'),
        );
        for (const key of ['auth.welcome.feature.gender', 'auth.welcome.feature.tracks'] as const) {
          expect(lineIconColour(said(direction, key))).toBe(colour('light', 'text-muted'));
        }
      },
    );
  });

  it('centres «الدخول بالبريد» at title-3 under an empty bar (st4)', async () => {
    await inBothDirections(
      () => <EmailSignIn />,
      (_rendered, direction) => {
        const title = said(direction, 'auth.emailSignIn.title');
        expect(styleOf(screen.getByText(title))).toMatchObject({
          fontSize: designTokens.text['title-3'].size,
          textAlign: 'center',
        });
      },
    );
  });

  it('says a wrong email or password in a banner above the fields, no field reddened (st5)', async () => {
    mockApi.api.auth.email.signIn.mutate.mockRejectedValue(apiError('SIGN_IN_FAILED'));
    const rendered = await renderIn('rtl', <EmailSignIn />);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.email')), 'a@example.com');
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.password')), 'wrong pass');
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.emailSignIn.signIn') }));
    const sentence = ar('auth.emailSignIn.error.invalidCredentials');
    expect(await screen.findByText(sentence)).toBeTruthy();
    const page = JSON.stringify(rendered.toJSON());
    expect(page.indexOf(sentence)).toBeLessThan(page.indexOf(ar('auth.field.email')));
    // The banner's own edge, the light red one (T260), is the only red one.
    const edges = nodesOf(rendered).map((node) => styleOf(node)['borderColor']);
    expect(edges.filter((edge) => edge === colour('light', 'danger-border'))).toHaveLength(1);
    expect(edges).not.toContain(colour('light', 'danger'));
  });

  it('puts the title in the bar, the lede under it: forgot, recovery code, new password (st7, st8, st11)', async () => {
    mockApi.api.auth.email.verifyResetCode.mutate.mockResolvedValue({ resetToken: 'permit-1' });
    setPendingEmail('amal@example.com', undefined, addSeconds(new Date(), 120));
    await inBothDirections(
      () => <ForgotPassword />,
      (_rendered, direction) => {
        titleInBar(said(direction, 'auth.forgotPassword.title'));
        expect(screen.getByText(said(direction, 'auth.forgotPassword.lede'))).toBeTruthy();
      },
    );
    await renderIn('rtl', <ResetPassword />);
    titleInBar(ar('auth.resetCode.title'));
    await fireEvent.changeText(screen.getByTestId('otp-input'), '123456');
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.resetCode.verify') }));
    await screen.findByText(ar('auth.newPassword.lede'));
    titleInBar(ar('auth.resetPassword.title'));
  });

  it('puts «حساب جديد بالبريد» in the bar and «لديك حساب؟ الدخول» in the body (st12)', async () => {
    await inBothDirections(
      () => <EmailSignUp />,
      (_rendered, direction) => {
        titleInBar(said(direction, 'auth.emailSignUp.title'));
        expect(inBody(said(direction, 'auth.emailSignUp.haveAccount'))).toBe(true);
      },
    );
  });

  it('puts «تأكيد بريدك» in the bar and «تغيير البريد» on the resend line (st13)', async () => {
    setPendingEmail('amal@example.com', 'a long secret', addSeconds(new Date(), 120));
    await inBothDirections(
      () => <Otp />,
      (_rendered, direction) => {
        titleInBar(said(direction, 'auth.otp.title'));
        const change = screen.getByRole('link', { name: said(direction, 'auth.otp.changeEmail') });
        let line = change.parent;
        while (line !== null && styleOf(line)['flexDirection'] !== 'row') line = line.parent;
        if (line === null) throw new Error('no line holds «تغيير البريد»');
        expect(
          within(line).getByText(
            new RegExp(said(direction, 'auth.otp.resendIn', { time: 'X' }).replace('X', '.+')),
          ),
        ).toBeTruthy();
        expect(inBody(said(direction, 'auth.otp.changeEmail'))).toBe(true);
      },
    );
  });
});

// 002:T285 (SRS DEC-190; frames 5 and 6): while one device at a time is on, a right sign-in over an open
// device waits for its answer in a sheet, or is refused in one.
describe('a sign-in the account’s other device holds (002:T285)', () => {
  const wait = () => mockApi.api.auth.signInRequest.wait.mutate;
  const cancel = () => mockApi.api.auth.signInRequest.cancel.mutate;

  beforeEach(() => {
    jest.useFakeTimers({ advanceTimers: true });
    mockOpenUrl.mockReset();
    mockOpenUrl.mockResolvedValue(undefined);
    wait().mockResolvedValue({ outcome: 'waiting', secondsLeft: 50 });
    cancel().mockResolvedValue({});
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const look = () =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(LOOK_EVERY_MS);
    });
  const emailRefused = async (code: string, direction: 'rtl' | 'ltr' = 'rtl') => {
    mockApi.api.auth.email.signIn.mutate.mockRejectedValue(apiError(code));
    await renderIn(direction, <EmailSignIn />);
    await fireEvent.changeText(
      screen.getByLabelText(said(direction, 'auth.field.email')),
      'amal@example.com',
    );
    await fireEvent.changeText(
      screen.getByLabelText(said(direction, 'auth.field.password')),
      'a long secret',
    );
    await fireEvent.press(
      screen.getByRole('button', { name: said(direction, 'auth.emailSignIn.signIn') }),
    );
  };
  const googleRefused = async (code: string, seconds?: number) => {
    mockIdentity.mockResolvedValue({ identityToken: 'google-token' });
    mockApi.api.auth.signInWithProvider.mutate.mockRejectedValue(
      apiError(
        code,
        seconds === undefined ? undefined : [{ path: 'retryAfterSeconds', code: String(seconds) }],
      ),
    );
    await renderIn('rtl', <Welcome />);
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.welcome.google') }));
  };
  const attemptSent = () =>
    (mockApi.api.auth.email.signIn.mutate.mock.calls[0] as [{ attempt: string }])[0].attempt;

  it.each(['rtl', 'ltr'] as const)('says the other device is asked (%s)', async (direction) => {
    await emailRefused('SIGN_IN_WAITING', direction);
    expect(await screen.findByText(said(direction, 'auth.otherDevice.waitingTitle'))).toBeTruthy();
    expect(screen.getByText(said(direction, 'auth.otherDevice.waiting'))).toBeTruthy();
    expect(screen.queryByText(said(direction, 'common.state.actionError'))).toBeNull();
  });

  it('asks after it by the key it signed in with, and goes in once it is allowed', async () => {
    await emailRefused('SIGN_IN_WAITING');
    await screen.findByText(ar('auth.otherDevice.waitingTitle'));
    expect(wait()).not.toHaveBeenCalled();
    await look();
    expect(wait().mock.calls).toEqual([[{ attempt: attemptSent() }]]);
    expect(getSession()).toEqual({ kind: 'signed-out' });
    wait().mockResolvedValue({ outcome: 'session', ...tokens, landing: 'student_home' });
    await look();
    expect(getSession()).toEqual({ kind: 'restoring' });
    expect(mockApi.sessions.current()).toEqual(tokens);
    await look();
    expect(wait()).toHaveBeenCalledTimes(2);
  });

  it('keeps waiting over a look that failed', async () => {
    await emailRefused('SIGN_IN_WAITING');
    await screen.findByText(ar('auth.otherDevice.waitingTitle'));
    wait().mockRejectedValueOnce(new TypeError('Network request failed'));
    await look();
    expect(screen.getByText(ar('auth.otherDevice.waitingTitle'))).toBeTruthy();
    await look();
    expect(wait()).toHaveBeenCalledTimes(2);
  });

  it('«إلغاء» takes the request back and looks no more', async () => {
    await emailRefused('SIGN_IN_WAITING');
    await fireEvent.press(await screen.findByRole('button', { name: ar('common.action.cancel') }));
    expect(cancel().mock.calls).toEqual([[{ attempt: attemptSent() }]]);
    expect(screen.queryByText(ar('auth.otherDevice.waitingTitle'))).toBeNull();
    await look();
    expect(wait()).not.toHaveBeenCalled();
  });

  it('refused, a password account is led to the reset', async () => {
    await emailRefused('SIGN_IN_WAITING');
    await screen.findByText(ar('auth.otherDevice.waitingTitle'));
    wait().mockResolvedValue({ outcome: 'refused', reason: 'declined', retryAfterSeconds: 119 });
    await look();
    expect(screen.getByText(ar('auth.otherDevice.refusedTitle'))).toBeTruthy();
    expect(screen.getByText(ar('auth.otherDevice.refused'))).toBeTruthy();
    expect(
      screen.getByText(said('rtl', 'auth.otherDevice.againMinutes', { count: 2 })),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.otherDevice.reset') }));
    expect(mockNavigate).toHaveBeenCalledWith('/(auth)/forgot-password');
    expect(screen.queryByText(ar('auth.otherDevice.refusedTitle'))).toBeNull();
  });

  it.each([
    [3_600, 'auth.otherDevice.againMinutes', 60],
    [3_601, 'auth.otherDevice.againHours', 2],
    [86_400, 'auth.otherDevice.againHours', 24],
  ] as const)(
    'refused for %d seconds, says it in minutes or in hours',
    async (seconds, key, count) => {
      await googleRefused('SIGN_IN_DECLINED', seconds);
      expect(await screen.findByText(said('rtl', key, { count }))).toBeTruthy();
    },
  );

  it('with no answer, says an open device lets nobody in without a yes, with nothing to reset', async () => {
    await emailRefused('SIGN_IN_WAITING');
    await screen.findByText(ar('auth.otherDevice.waitingTitle'));
    wait().mockResolvedValue({ outcome: 'refused', reason: 'unanswered' });
    await look();
    expect(screen.getByText(ar('auth.otherDevice.unansweredTitle'))).toBeTruthy();
    expect(screen.getByText(ar('auth.otherDevice.unanswered'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: ar('auth.otherDevice.reset') })).toBeNull();
  });

  it('says so at once within the wait after a refusal, a Google account led to the support', async () => {
    await googleRefused('SIGN_IN_DECLINED');
    expect(await screen.findByText(ar('auth.otherDevice.refusedProvider'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: ar('auth.otherDevice.reset') })).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: ar('auth.otherDevice.contactSupport') }),
    );
    await waitFor(() => expect(mockOpenUrl).toHaveBeenCalledWith('mailto:support@ijazah.test'));
  });

  it('says the account is in a lesson, with nothing to reset', async () => {
    await googleRefused('SIGN_IN_IN_LESSON');
    expect(await screen.findByText(ar('auth.otherDevice.inLesson'))).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: ar('auth.otherDevice.contactSupport') }),
    ).toBeNull();
    await fireEvent.press(screen.getAllByRole('button', { name: ar('common.action.close') })[0]!);
    expect(screen.queryByText(ar('auth.otherDevice.inLesson'))).toBeNull();
  });

  it('over with no answer, asks to sign in again on the page itself', async () => {
    await googleRefused('SIGN_IN_WAITING');
    await screen.findByText(ar('auth.otherDevice.waitingTitle'));
    wait().mockResolvedValue({ outcome: 'refused', reason: 'ended' });
    await look();
    expect(screen.queryByText(ar('auth.otherDevice.waitingTitle'))).toBeNull();
    expect(screen.getByText(ar('auth.otherDevice.ended'))).toBeTruthy();
  });

  it('makes a new key for each sign-in', async () => {
    await emailRefused('SIGN_IN_FAILED');
    await screen.findByText(ar('auth.emailSignIn.error.invalidCredentials'));
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.emailSignIn.signIn') }));
    await waitFor(() => expect(mockApi.api.auth.email.signIn.mutate).toHaveBeenCalledTimes(2));
    const [first, second] = mockApi.api.auth.email.signIn.mutate.mock.calls as unknown as [
      [{ attempt: string }],
      [{ attempt: string }],
    ];
    expect(first[0].attempt).not.toBe(second[0].attempt);
  });
});
