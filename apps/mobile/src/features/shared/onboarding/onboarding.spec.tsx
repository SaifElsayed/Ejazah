// T051 (FR-124 to FR-127): the onboarding against the boards, in both languages. Role, then the
// profile (Terms unchecked and «متابعة» disabled until ticked; the email and code only for a
// provider identity with no verified address), the time-zone picker over the city list, the Terms
// as served content (until R1 T208 opened it in a browser tab, `src/__tests__/legal-pages.spec.tsx`),
// and the confirmation sheet whose confirm creates the account in one call to
// `onboarding.complete` and lands the person through the guard.
//
// T097 (FR-155): `complete` refused with `ACCOUNT_RESTRICTED` (the identifiers of a banned person's
// deleted account) lands on the signed-out banned state and forgets the draft, storing no session.
//
// R3 T185: the Terms sentence names the privacy policy too, each a link in one template (ق3 (a″)),
// and the privacy policy is served content as the Terms are.
//
// R3 T189: a minor's guardian agreement, one more checkbox under the Terms, asked under 18 only.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { latestBirthDateOn, localDateIn } from '@ijazah/time';
import { calendarDateOfPicked } from '@ijazah/time/calendar';
import { timeZoneCities } from '@ijazah/time/cities';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import {
  colour,
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
} from '../../../design/primitives/__tests__/harness';
import { tokens as designTokens } from '../../../design/tokens';
import { type MessageKey, setLocale, translate } from '../../../i18n';
import { formatCountdown, nameOrder } from '../../../lib/formatters';
import { getSession, setSession } from '../../../lib/session';
import { apiError, fakeApi, tokens } from '../__tests__/api-double';
import { DateSheet } from './components/DateSheet';
import { clearDraft, getDraft, startOnboarding, updateDraft } from './draft';
import { OnboardProfile, Role, TimeZonePicker } from './index';
import { isMinorToday, latestBirthDateNow } from './screens/OnboardProfile';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({
  ...jest.requireActual<typeof import('../../../lib/api')>('../../../lib/api'),
  useApi: () => mockApi.value,
}));

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
    dismissTo: (route: unknown) => mockNavigate(route),
  },
  Redirect: ({ href }: { href: string }) => {
    mockNavigate(href);
    return null;
  },
}));

// The native provider modules are not part of these screens.
jest.mock('../auth/providers', () => ({ nativeIdentity: jest.fn() }));

let mockDeviceZone: string | null = 'Africa/Cairo';
jest.mock('../../../lib/time-zone', () => ({ deviceTimeZone: () => mockDeviceZone }));

// The real order of names, counted: the picker builds one per language (T104).
const actualFormatters =
  jest.requireActual<typeof import('../../../lib/formatters')>('../../../lib/formatters');
jest.mock('../../../lib/formatters', () => {
  const actual =
    jest.requireActual<typeof import('../../../lib/formatters')>('../../../lib/formatters');
  return { ...actual, nameOrder: jest.fn(actual.nameOrder) };
});

const said = (direction: 'rtl' | 'ltr', key: MessageKey, values?: Record<string, string>) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const ar = (key: MessageKey, values?: Record<string, string>) => translate('ar', key, values);

/** R2 T213 (FR-207): the sheet pulled down 400 px, taken at 10, and the 0.4 s after it. */
async function pullSheet() {
  await act(() => {
    fireGestureHandler(getByGestureTestId('sheet-pull'), [
      { state: State.BEGAN, translationY: 0, velocityY: 0 },
      { state: State.ACTIVE, translationY: 0, velocityY: 0 },
      { translationY: 10, velocityY: 0 },
      { translationY: 410, velocityY: 0 },
    ]);
  });
  await act(async () => {
    jest.advanceTimersByTime(400);
    await Promise.resolve();
  });
}

/** The list holding `text`, scrolled to `y` when given, then touched. */
async function touchScrolled(text: string, y?: number) {
  let list = screen.getByText(text).parent;
  while (list !== null && list.type !== 'RCTScrollView') list = list.parent;
  if (list === null) throw new Error(`no list holds ${text}`);
  if (y !== undefined) {
    await fireEvent.scroll(list, {
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: 360, height: 2000 },
        layoutMeasurement: { width: 360, height: 600 },
      },
    });
  }
  // The sheet sees the touch on its way in, before the list does.
  await fireEvent(list, 'touchStartCapture');
  await fireEvent(list, 'touchStart');
}

/** Opens the date-of-birth picker's choices in order (day, month, year), then Done. */
async function pickDate(choices: readonly string[], done: string) {
  for (const name of choices) await fireEvent.press(screen.getByRole('button', { name }));
  await fireEvent.press(screen.getByRole('button', { name: done }));
}

const withQueries = (ui: ReactElement) => (
  <QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>
);

function startAs(identity: 'email' | 'provider', emailVerified = true) {
  startOnboarding({
    onboardingToken: 'onboarding-1',
    identity,
    emailVerified,
    email: emailVerified ? 'amal@example.com' : undefined,
    displayName: 'أمل',
    ...(identity === 'email' ? { password: 'a long secret' } : {}),
    timezone: 'Africa/Cairo',
  });
}

beforeEach(() => {
  mockApi = fakeApi();
  mockNavigate.mockReset();
  mockDeviceZone = 'Africa/Cairo';
  setSession({ kind: 'signed-out' });
  startAs('provider');
});

describe('Role', () => {
  it('draws the question and the two roles with their hints', async () => {
    await inBothDirections(
      () => <Role />,
      (_rendered, direction) => {
        // 002:T232: no step indicator names it again.
        expect(screen.getAllByText(said(direction, 'onboarding.role.title'))).toHaveLength(1);
        expect(screen.getByText(said(direction, 'onboarding.role.lede'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'onboarding.role.studentHint'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'onboarding.role.teacherHint'))).toBeTruthy();
      },
    );
  });

  // R1 T202 (FR-129 as amended): «طالب» is chosen first; the other card takes the choice.
  it('chooses «طالب» first, and «متابعة» opens the profile with the role chosen (T202, T232)', async () => {
    const card = (key: MessageKey) =>
      screen.getByRole('radio', { name: new RegExp(`^${ar(key)}`) });
    const next = () => screen.getByRole('button', { name: ar('common.action.continue') });
    await renderIn('rtl', <Role />);
    expect(card('onboarding.role.student').props['accessibilityState']).toMatchObject({
      checked: true,
    });
    expect(card('onboarding.role.teacher').props['accessibilityState']).toMatchObject({
      checked: false,
    });
    expect(next().props['accessibilityState']?.disabled).not.toBe(true);
    await fireEvent.press(next());
    expect(getDraft()?.role).toBe('student');
    expect(mockNavigate).toHaveBeenLastCalledWith('/(auth)/profile');
    await fireEvent.press(card('onboarding.role.teacher'));
    expect(card('onboarding.role.student').props['accessibilityState']).toMatchObject({
      checked: false,
    });
    await fireEvent.press(next());
    expect(getDraft()?.role).toBe('teacher');
  });

  // R1 T202 (frame «اختيار الدور»): the chosen card is filled green, its words in the colour on it.
  it('fills the chosen card green, its words on it, and moves the fill with the choice (T202)', async () => {
    const card = (key: MessageKey) =>
      screen.getByRole('radio', { name: new RegExp(`^${ar(key)}`) });
    const words = (key: MessageKey) => styleOf(screen.getByText(ar(key)))['color'];
    const green = colour('light', 'primary');
    await renderIn('rtl', <Role />);
    expect(styleOf(card('onboarding.role.student'))['backgroundColor']).toBe(green);
    expect(words('onboarding.role.student')).toBe(colour('light', 'on-primary'));
    expect(words('onboarding.role.studentHint')).toBe(colour('light', 'on-primary'));
    expect(styleOf(card('onboarding.role.teacher'))['backgroundColor']).toBe(
      colour('light', 'surface-raised'),
    );
    expect(words('onboarding.role.teacherHint')).toBe(colour('light', 'text-muted'));
    await fireEvent.press(card('onboarding.role.teacher'));
    expect(styleOf(card('onboarding.role.teacher'))['backgroundColor']).toBe(green);
    expect(words('onboarding.role.teacher')).toBe(colour('light', 'on-primary'));
    expect(styleOf(card('onboarding.role.student'))['backgroundColor']).toBe(
      colour('light', 'surface-raised'),
    );
    expect(words('onboarding.role.student')).toBe(colour('light', 'text'));
  });

  it('sends a person with no onboarding under way back to the welcome screen', async () => {
    clearDraft();
    await renderIn('rtl', <Role />);
    expect(mockNavigate).toHaveBeenCalledWith('/(auth)/welcome');
  });
});

describe('OnboardProfile', () => {
  const fillProfile = async () => {
    await fireEvent.press(screen.getByRole('radio', { name: ar('common.gender.female') }));
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('onboarding.profile.dateOfBirth')) }),
    );
    await pickDate(['12', 'مارس', '2004'], ar('common.action.done'));
  };

  it('draws the fields, the zone from the device as a city, and the Terms unchecked', async () => {
    updateDraft({ role: 'student' });
    await inBothDirections(
      () => <OnboardProfile />,
      (_rendered, direction) => {
        expect(screen.getAllByText(said(direction, 'onboarding.profile.title'))).toHaveLength(1);
        expect(
          screen.getByLabelText(said(direction, 'onboarding.profile.displayName')),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'onboarding.profile.genderHint'))).toBeTruthy();
        const city = direction === 'rtl' ? 'القاهرة' : 'Cairo';
        expect(
          screen.getByText(said(direction, 'onboarding.profile.timeZoneFromDevice', { city })),
        ).toBeTruthy();
        expect(screen.getByRole('checkbox').props['accessibilityState']).toMatchObject({
          checked: false,
        });
        expect(
          screen.getByRole('button', { name: said(direction, 'common.action.continue') }).props[
            'accessibilityState'
          ],
        ).toMatchObject({ disabled: true });
        // A verified address needs no email field.
        expect(screen.queryByLabelText(said(direction, 'auth.field.email'))).toBeNull();
      },
    );
  });

  // T109: Android's own picker took no locale, so it showed English, left to right, in the
  // system's colour; the picker is the app's, three lists side by side in one sheet.
  it('picks the date of birth in a sheet of its own: day, month and year (T109)', async () => {
    updateDraft({ role: 'student' });
    await renderIn('rtl', <OnboardProfile />);
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('onboarding.profile.dateOfBirth')) }),
    );
    expect(screen.getByLabelText(ar('onboarding.profile.birthDay'))).toBeTruthy();
    expect(screen.getByLabelText(ar('onboarding.profile.birthMonth'))).toBeTruthy();
    expect(screen.getByLabelText(ar('onboarding.profile.birthYear'))).toBeTruthy();
    // It opens on 1 January 2000 until a date is chosen; 31 February is moved to 29 in 2000 and to
    // 28 in 2001.
    await fireEvent.press(screen.getByRole('button', { name: '31' }));
    await fireEvent.press(screen.getByRole('button', { name: 'فبراير' }));
    expect(screen.queryByRole('button', { name: '30' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '2001' }));
    expect(screen.queryByRole('button', { name: '29' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.done') }));
    expect(getDraft()?.dateOfBirth).toBe('2001-02-28');
    expect(
      within(
        screen.getByRole('button', { name: new RegExp(ar('onboarding.profile.dateOfBirth')) }),
      ).getByText('28 فبراير 2001'),
    ).toBeTruthy();
    // Closed without Done, the choice is not kept.
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('onboarding.profile.dateOfBirth')) }),
    );
    await fireEvent.press(screen.getByRole('button', { name: '1990' }));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.a11y.close') }));
    expect(getDraft()?.dateOfBirth).toBe('2001-02-28');
  });

  it('asks the city when the device is on UTC, which no person lives by', async () => {
    updateDraft({ role: 'student', timezone: null });
    await renderIn('rtl', <OnboardProfile />);
    expect(screen.getByText(ar('onboarding.profile.chooseTimeZone'))).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('onboarding.profile.timeZone')) }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/time-zone');
  });

  it('opens the Terms from the sentence', async () => {
    updateDraft({ role: 'student' });
    await renderIn('rtl', <OnboardProfile />);
    await fireEvent.press(screen.getByRole('link', { name: ar('onboarding.profile.termsLink') }));
    expect(mockNavigate).toHaveBeenCalledWith('/terms');
  });

  it("splits the Terms sentence around its link with no stray isolate (T109's device check)", async () => {
    updateDraft({ role: 'student' });
    await renderIn('ltr', <OnboardProfile />);
    // One running text, whole and with no mark (T260).
    expect(screen.getByText(/^I agree to the /)).toBeTruthy();
    expect(screen.queryByText('\u2069')).toBeNull();
  });

  it('names the Terms and the privacy policy in the one box, each a link (R3 T185, \u06423 (a\u2033))', async () => {
    updateDraft({ role: 'student' });
    await inBothDirections(
      () => <OnboardProfile />,
      (_rendered, direction) => {
        expect(screen.getAllByRole('checkbox')).toHaveLength(1);
        expect(
          screen.getByRole('link', { name: said(direction, 'onboarding.profile.termsLink') }),
        ).toBeTruthy();
        expect(
          screen.getByRole('link', { name: said(direction, 'onboarding.profile.privacyLink') }),
        ).toBeTruthy();
        // One running text (T260), its pieces whole and with no mark: one template, two places.
        expect(
          screen.getByText(
            direction === 'rtl' ? /^أوافق على .+ و.+/ : /^I agree to the .+ and the .+/,
          ),
        ).toBeTruthy();
        expect(screen.queryByText('\u2069')).toBeNull();
      },
    );
  });

  it('opens the privacy policy from the same sentence (R3 T185)', async () => {
    updateDraft({ role: 'student' });
    await renderIn('rtl', <OnboardProfile />);
    await fireEvent.press(screen.getByRole('link', { name: ar('onboarding.profile.privacyLink') }));
    expect(mockNavigate.mock.calls).toEqual([['/privacy']]);
  });

  it('confirms the student and creates the account in one call, then lands it', async () => {
    updateDraft({ role: 'student' });
    mockApi.api.onboarding.complete.mutate.mockResolvedValue({
      ...tokens,
      landing: 'student_home',
    });
    await renderIn('rtl', <OnboardProfile />);
    await fillProfile();
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    expect(await screen.findByText(ar('onboarding.confirm.title'))).toBeTruthy();
    expect(screen.getByText(ar('onboarding.confirm.warning'))).toBeTruthy();
    // The gender on the sheet, beside the segmented the profile shows it in.
    expect(screen.getAllByText(ar('common.gender.female'))).toHaveLength(2);
    await fireEvent.press(
      screen.getByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
    expect(mockApi.api.onboarding.complete.mutate).toHaveBeenCalledWith({
      onboardingToken: 'onboarding-1',
      role: 'student',
      displayName: 'أمل',
      gender: 'female',
      dateOfBirth: '2004-03-12',
      timezone: 'Africa/Cairo',
      termsVersion: '2026-10',
    });
    expect(mockApi.sessions.current()).toEqual(tokens);
    expect(getDraft()).toBeNull();
    // Created in Arabic, the language it was made in: nothing to set.
    expect(mockApi.api.account.setLanguage.mutate).not.toHaveBeenCalled();
    // The device's own zone: the launch report keeps following the device.
    expect(mockApi.api.account.setTimezone.mutate).not.toHaveBeenCalled();
  });

  // T200 (the owner's answer (a) of 2026-12-13): the role names the teacher by her gender.
  it.each([
    ['female', 'معلمة'],
    ['male', 'معلم'],
  ] as const)('names a %s teacher «%s» on the confirmation', async (gender, word) => {
    updateDraft({ role: 'teacher' });
    await renderIn('rtl', <OnboardProfile />);
    await fillProfile();
    if (gender === 'male') {
      await fireEvent.press(screen.getByRole('radio', { name: ar('common.gender.male') }));
    }
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    expect(await screen.findByText(ar('onboarding.confirm.title'))).toBeTruthy();
    expect(screen.getByText(word)).toBeTruthy();
  });

  // Review of B10b, round 1, finding 1: `complete` stamps no override, so a city chosen on this
  // step would be replaced by the device's at the launch report unless it is kept as the choice.
  it('keeps a city chosen on the step as the manual choice, before the account lands', async () => {
    updateDraft({ role: 'student', timezone: 'Asia/Riyadh' });
    mockApi.api.onboarding.complete.mutate.mockResolvedValue({
      ...tokens,
      landing: 'student_home',
    });
    let landedWhenSet: unknown = null;
    mockApi.api.account.setTimezone.mutate.mockImplementation(async () => {
      landedWhenSet = getSession();
      return undefined;
    });
    await renderIn('rtl', <OnboardProfile />);
    await fillProfile();
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
    expect(mockApi.api.account.setTimezone.mutate).toHaveBeenCalledWith({
      timezone: 'Asia/Riyadh',
    });
    expect(landedWhenSet).toEqual({ kind: 'signed-out' });
  });

  it('sends the email account its password, and keeps an English choice on the account', async () => {
    startAs('email');
    updateDraft({ role: 'teacher' });
    mockApi.api.onboarding.complete.mutate.mockResolvedValue({
      ...tokens,
      landing: 'teacher_application',
    });
    await renderIn('ltr', <OnboardProfile />);
    const en = (key: MessageKey) => translate('en', key);
    await fireEvent.press(screen.getByRole('radio', { name: en('common.gender.male') }));
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(en('onboarding.profile.dateOfBirth')) }),
    );
    await pickDate(['12', 'March', '2004'], en('common.action.done'));
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: en('common.action.continue') }));
    await fireEvent.press(
      await screen.findByRole('button', { name: en('onboarding.confirm.confirmTeacher') }),
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
    expect(mockApi.api.onboarding.complete.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'teacher', gender: 'male', password: 'a long secret' }),
    );
    expect(mockApi.api.account.setLanguage.mutate).toHaveBeenCalledWith({ language: 'en' });
    setLocale('ar');
  });

  it('proves the address of a provider identity that reported none verified (FR-122)', async () => {
    startAs('provider', false);
    updateDraft({ role: 'student' });
    mockApi.api.onboarding.complete.mutate.mockResolvedValue({
      ...tokens,
      landing: 'student_home',
    });
    await renderIn('rtl', <OnboardProfile />);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.email')), 'amal@example.com');
    await fireEvent.press(screen.getByRole('button', { name: ar('auth.emailSignUp.sendCode') }));
    await waitFor(() =>
      expect(mockApi.api.onboarding.requestEmailCode.mutate).toHaveBeenCalledWith({
        onboardingToken: 'onboarding-1',
        email: 'amal@example.com',
      }),
    );
    await fireEvent.changeText(await screen.findByTestId('otp-input'), '654321');
    await fillProfile();
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
    expect(mockApi.api.onboarding.complete.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'amal@example.com', emailCode: '654321' }),
    );
  });

  // R1 T194 and T203: the email step counts the wait its request answered and offers a resend
  // after it; a wrong code reads «الرمز غير صحيح.» and the boxes never turn red; the last attempt's
  // wait holds the step until a new code is asked.
  describe('the email step’s code (T194, T203)', () => {
    beforeEach(() => {
      jest.useFakeTimers({ now: new Date('2026-12-13T10:00:00.000Z'), advanceTimers: true });
      startAs('provider', false);
      updateDraft({ role: 'student' });
    });
    afterEach(() => {
      jest.useRealTimers();
    });

    const time = (seconds: number, direction: 'rtl' | 'ltr' = 'rtl') =>
      formatCountdown(seconds, direction === 'rtl' ? 'ar' : 'en');
    const sendCode = async (direction: 'rtl' | 'ltr' = 'rtl') => {
      await fireEvent.changeText(
        screen.getByLabelText(said(direction, 'auth.field.email')),
        'amal@example.com',
      );
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'auth.emailSignUp.sendCode') }),
      );
    };
    const create = async (code: string) => {
      await fireEvent.changeText(await screen.findByTestId('otp-input'), code);
      await fillProfile();
      await fireEvent.press(screen.getByRole('checkbox'));
      await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
      await fireEvent.press(
        await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
      );
    };
    const boxes = (rendered: Awaited<ReturnType<typeof renderIn>>) =>
      nodesOf(rendered).filter(
        (node) =>
          styleOf(node)['height'] === designTokens.size['otp-height'] &&
          styleOf(node)['borderWidth'] !== undefined,
      );

    it('counts the wait down from the seconds the request answered, then offers a resend', async () => {
      mockApi.api.onboarding.requestEmailCode.mutate.mockResolvedValue({ retryAfterSeconds: 95 });
      await inBothDirections(
        () => <OnboardProfile />,
        async (_rendered, direction) => {
          await sendCode(direction);
          expect(
            await screen.findByText(
              said(direction, 'auth.otp.resendIn', { time: time(95, direction) }),
            ),
          ).toBeTruthy();
          expect(
            screen.queryByRole('link', { name: said(direction, 'auth.otp.resend') }),
          ).toBeNull();
        },
      );
      await renderIn('rtl', <OnboardProfile />);
      await sendCode();
      await screen.findByTestId('otp-input');
      await act(() => jest.advanceTimersByTime(95_000));
      mockApi.api.onboarding.requestEmailCode.mutate.mockResolvedValue({ retryAfterSeconds: 110 });
      await fireEvent.press(screen.getByRole('link', { name: ar('auth.otp.resend') }));
      expect(await screen.findByText(ar('auth.otp.resendIn', { time: time(110) }))).toBeTruthy();
      expect(mockApi.api.onboarding.requestEmailCode.mutate).toHaveBeenLastCalledWith({
        onboardingToken: 'onboarding-1',
        email: 'amal@example.com',
      });
    });

    it('says a wrong code at the creation as «الرمز غير صحيح.», no box red', async () => {
      mockApi.api.onboarding.complete.mutate.mockRejectedValue(apiError('CODE_INVALID'));
      const rendered = await renderIn('rtl', <OnboardProfile />);
      await sendCode();
      await create('654321');
      expect(await screen.findByText(ar('auth.code.wrong'))).toBeTruthy();
      expect(boxes(rendered)).toHaveLength(6);
      for (const box of boxes(rendered)) {
        expect(styleOf(box)['borderColor']).not.toBe(colour('light', 'danger'));
      }
    });

    it('after the last attempt shows the wait from CODE_INVALID and holds «متابعة»', async () => {
      mockApi.api.onboarding.complete.mutate.mockRejectedValue(
        apiError('CODE_INVALID', [{ path: 'retryAfterSeconds', code: '900' }]),
      );
      await renderIn('rtl', <OnboardProfile />);
      await sendCode();
      await create('654321');
      expect(await screen.findByText(ar('auth.code.waitNew', { time: time(900) }))).toBeTruthy();
      expect(screen.queryByText(ar('auth.code.wrong'))).toBeNull();
      expect(
        screen.getByRole('button', { name: ar('common.action.continue') }).props[
          'accessibilityState'
        ],
      ).toMatchObject({ disabled: true });
    });

    it('counts a refused request down from RATE_LIMITED’s seconds, the send held meanwhile', async () => {
      mockApi.api.onboarding.requestEmailCode.mutate.mockRejectedValue(
        apiError('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '75' }]),
      );
      await renderIn('rtl', <OnboardProfile />);
      await sendCode();
      expect(await screen.findByText(ar('auth.code.waitNew', { time: time(75) }))).toBeTruthy();
      expect(
        screen.getByRole('button', { name: ar('auth.emailSignUp.sendCode') }).props[
          'accessibilityState'
        ],
      ).toMatchObject({ disabled: true });
    });
  });

  it('lands a creation refused as banned on the signed-out banned state (T097)', async () => {
    startAs('email');
    updateDraft({ role: 'student' });
    mockApi.api.onboarding.complete.mutate.mockRejectedValue(apiError('ACCOUNT_RESTRICTED'));
    await renderIn('rtl', <OnboardProfile />);
    await fillProfile();
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(auth)/banned'));
    expect(screen.queryByText(ar('common.state.actionError'))).toBeNull();
    expect(getSession()).toEqual({ kind: 'signed-out' });
    expect(mockApi.sessions.current()).toBeNull();
    // The token and the password go with the draft.
    expect(getDraft()).toBeNull();
  });

  // T137 (the owner's decision of 2026-11-01): the sign-up step checks the password, so this guard
  // should never refuse; if it does, the person goes back to the field that can act on it.
  it('leads a password refused as breached back to the sign-up field, forgetting the draft', async () => {
    startAs('email');
    updateDraft({ role: 'student' });
    mockApi.api.onboarding.complete.mutate.mockRejectedValue(apiError('PASSWORD_WEAK'));
    await renderIn('rtl', <OnboardProfile />);
    await fillProfile();
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
    );
    await waitFor(() =>
      expect(mockNavigate.mock.calls[0]).toEqual([
        { pathname: '/(auth)/email-sign-up', params: { problem: 'password_weak' } },
      ]),
    );
    expect(screen.queryByText(ar('auth.password.weak'))).toBeNull();
    expect(getSession()).toEqual({ kind: 'signed-out' });
    expect(mockApi.sessions.current()).toBeNull();
    // The token and the refused password go with the draft.
    expect(getDraft()).toBeNull();
  });

  // R1 T207 (the owner's Q3 (a) of 2026-12-13, «برضو نص عربي»): `onboarding.complete` on an address
  // an account came to hold meanwhile answers ONBOARDING_TOKEN_INVALID and names no method; the
  // phone forgets the draft and starts over on the welcome screen, which says «تعذّر إتمام
  // التسجيل. ابدأ من جديد.» (`Welcome`'s case in auth.spec.tsx).
  it('starts over on the welcome screen when the creation answers ONBOARDING_TOKEN_INVALID (T207)', async () => {
    startAs('email');
    updateDraft({ role: 'student' });
    mockApi.api.onboarding.complete.mutate.mockRejectedValue(apiError('ONBOARDING_TOKEN_INVALID'));
    await renderIn('rtl', <OnboardProfile />);
    await fillProfile();
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
    );
    await waitFor(() =>
      expect(mockNavigate.mock.calls[0]).toEqual([
        { pathname: '/(auth)/welcome', params: { problem: 'onboarding_restart' } },
      ]),
    );
    expect(screen.queryByText(ar('common.state.actionError'))).toBeNull();
    expect(getSession()).toEqual({ kind: 'signed-out' });
    expect(mockApi.sessions.current()).toBeNull();
    // The spent token and the password go with the draft.
    expect(getDraft()).toBeNull();
  });

  // R1 T207: the conflict sheet is gone, so an older server's EMAIL_IN_USE_BY_OTHER_METHOD is any
  // failed creation, its method never said.
  it.each(['email', 'google', 'apple'])(
    'names no method when an older server answers EMAIL_IN_USE_BY_OTHER_METHOD (%s) (T207)',
    async (method) => {
      updateDraft({ role: 'student' });
      mockApi.api.onboarding.complete.mutate.mockRejectedValue(
        apiError('EMAIL_IN_USE_BY_OTHER_METHOD', [{ path: 'email', code: method }]),
      );
      await renderIn('rtl', <OnboardProfile />);
      await fillProfile();
      await fireEvent.press(screen.getByRole('checkbox'));
      await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
      await fireEvent.press(
        await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
      );
      expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
      // The removed sheet's title and its «… مسجّل بـ…» sentences.
      expect(screen.queryByText('هذا البريد له حساب بالفعل')).toBeNull();
      expect(screen.queryByText(/مسجّل|Google|Apple|كلمة المرور/)).toBeNull();
      expect(getDraft()).not.toBeNull();
    },
  );

  it('says a failed creation on the sheet and creates nothing', async () => {
    updateDraft({ role: 'student' });
    mockApi.api.onboarding.complete.mutate.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', <OnboardProfile />);
    await fillProfile();
    await fireEvent.press(screen.getByRole('checkbox'));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
    );
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(getSession()).toEqual({ kind: 'signed-out' });
    expect(mockApi.sessions.current()).toBeNull();
    expect(mockNavigate).not.toHaveBeenCalledWith('/(auth)/banned');
    expect(getDraft()).not.toBeNull();
  });
});

// R3 T189 (SRS FR-AUTH-4 as amended by DEC-109): a person under 18 today, in the zone the step
// holds, ticks that a parent or guardian agrees. The clock is 2026-10-20 08:00 UTC, 11:00 in Cairo:
// a person born on 2008-10-21 is 17, one born on 2008-10-20 is 18 that day.
describe('OnboardProfile, a minor’s guardian agreement (T189)', () => {
  // PR #163 r1 Minor 2: the age is read during render; a failure of the time library (a zone it
  // cannot resolve, a clock that is no instant) answers «not a minor», so the step draws and the
  // server's refusal shows the checkbox, never the crash screen.
  it('reads no minor when the time cannot be read', () => {
    const minor = { dateOfBirth: '2010-01-01' };
    const now = new Date('2026-10-20T08:00:00.000Z');
    expect(isMinorToday({ ...minor, timezone: 'Africa/Cairo' }, now)).toBe(true);
    expect(isMinorToday({ ...minor, timezone: 'Africa/Not_A_City' }, now)).toBe(false);
    expect(isMinorToday({ ...minor, timezone: 'Africa/Cairo' }, new Date(Number.NaN))).toBe(false);
  });

  const MINOR = '2008-10-21';
  const EIGHTEEN_TODAY = '2008-10-20';
  const guardian = (direction: 'rtl' | 'ltr' = 'rtl') =>
    screen.queryByRole('checkbox', { name: said(direction, 'onboarding.profile.guardianAgree') });
  const continueState = () =>
    screen.getByRole('button', { name: ar('common.action.continue') }).props['accessibilityState'];

  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-10-20T08:00:00.000Z'), advanceTimers: true });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('asks a minor over the Terms, unticked, and holds «متابعة» until it is ticked', async () => {
    updateDraft({ role: 'student', gender: 'female', dateOfBirth: MINOR, termsAccepted: true });
    await inBothDirections(
      () => <OnboardProfile />,
      (_rendered, direction) => {
        const checkboxes = screen.getAllByRole('checkbox');
        expect(checkboxes).toHaveLength(2);
        expect(checkboxes[0]).toBe(guardian(direction));
        expect(guardian(direction)?.props['accessibilityState']).toMatchObject({ checked: false });
      },
    );
    await renderIn('rtl', <OnboardProfile />);
    expect(continueState()).toMatchObject({ disabled: true });
    await fireEvent.press(guardian() as never);
    expect(guardian()?.props['accessibilityState']).toMatchObject({ checked: true });
    expect(continueState()).toMatchObject({ disabled: false });
  });

  it('never asks a person who is 18 on the birthday itself', async () => {
    updateDraft({
      role: 'student',
      gender: 'female',
      dateOfBirth: EIGHTEEN_TODAY,
      termsAccepted: true,
    });
    await renderIn('rtl', <OnboardProfile />);
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
    expect(guardian()).toBeNull();
    expect(continueState()).toMatchObject({ disabled: false });
  });

  it('hides it and clears the tick when the date becomes an adult’s', async () => {
    updateDraft({ role: 'student', gender: 'female', dateOfBirth: MINOR, termsAccepted: true });
    await renderIn('rtl', <OnboardProfile />);
    await fireEvent.press(guardian() as never);
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('onboarding.profile.dateOfBirth')) }),
    );
    await pickDate(['12', 'مارس', '2004'], ar('common.action.done'));
    expect(guardian()).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('onboarding.profile.dateOfBirth')) }),
    );
    await pickDate(['21', 'أكتوبر', '2008'], ar('common.action.done'));
    expect(getDraft()?.dateOfBirth).toBe(MINOR);
    expect(guardian()?.props['accessibilityState']).toMatchObject({ checked: false });
    expect(continueState()).toMatchObject({ disabled: true });
  });

  it('sends `guardianAgreed: true` with the ticked agreement', async () => {
    updateDraft({ role: 'student', gender: 'female', dateOfBirth: MINOR, termsAccepted: true });
    mockApi.api.onboarding.complete.mutate.mockResolvedValue({
      ...tokens,
      landing: 'student_home',
    });
    await renderIn('rtl', <OnboardProfile />);
    await fireEvent.press(guardian() as never);
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'restoring' }));
    expect(mockApi.api.onboarding.complete.mutate).toHaveBeenCalledWith({
      onboardingToken: 'onboarding-1',
      role: 'student',
      displayName: 'أمل',
      gender: 'female',
      dateOfBirth: MINOR,
      timezone: 'Africa/Cairo',
      termsVersion: '2026-10',
      guardianAgreed: true,
    });
  });

  it('shows a refusal for want of it on the checkbox, unticked, with the form’s error', async () => {
    updateDraft({
      role: 'student',
      gender: 'female',
      dateOfBirth: EIGHTEEN_TODAY,
      termsAccepted: true,
    });
    mockApi.api.onboarding.complete.mutate.mockRejectedValue(
      apiError('VALIDATION_FAILED', [{ path: 'guardianAgreed', code: 'required' }]),
    );
    await renderIn('rtl', <OnboardProfile />);
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
    );
    expect(await screen.findByText(ar('onboarding.profile.guardianRequired'))).toBeTruthy();
    expect(screen.queryByText(ar('common.state.actionError'))).toBeNull();
    expect(screen.queryByText(ar('onboarding.confirm.title'))).toBeNull();
    expect(guardian()?.props['accessibilityState']).toMatchObject({ checked: false });
    expect(continueState()).toMatchObject({ disabled: true });
    await fireEvent.press(guardian() as never);
    expect(screen.queryByText(ar('onboarding.profile.guardianRequired'))).toBeNull();
    expect(continueState()).toMatchObject({ disabled: false });
    expect(getDraft()).not.toBeNull();
  });
});

// R1 T204 (SRS DEC-135; FR-AUTH-4 as amended): the youngest admitted is 13. The picker's last date
// is today, in the person's zone, 13 years back (`latestBirthDateOn` of `@ijazah/time`, the day the
// server checks), and a server refusal of a younger date reads as any invalid input, with no age.
describe('the date of birth ends 13 years back (T204)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });
  const openPicker = async () => {
    await renderIn('rtl', <OnboardProfile />);
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('onboarding.profile.dateOfBirth')) }),
    );
  };

  it('offers 13 December 2013 on 13 December 2026, and nothing after it', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-13T10:00:00.000Z'), advanceTimers: true });
    updateDraft({ role: 'student' });
    await openPicker();
    expect(screen.getByRole('button', { name: '2013' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '2014' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '2013' }));
    await fireEvent.press(screen.getByRole('button', { name: 'ديسمبر' }));
    expect(screen.getByRole('button', { name: '13' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '14' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: '13' }));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.done') }));
    expect(getDraft()?.dateOfBirth).toBe('2013-12-13');
  });

  it('counts the day in the person’s zone: Auckland’s 14 December starts before UTC’s and Cairo’s', async () => {
    jest.useFakeTimers({ now: new Date('2026-12-13T12:00:00.000Z'), advanceTimers: true });
    updateDraft({ role: 'student', timezone: 'Pacific/Auckland' });
    await openPicker();
    await fireEvent.press(screen.getByRole('button', { name: '2013' }));
    await fireEvent.press(screen.getByRole('button', { name: 'ديسمبر' }));
    expect(screen.getByRole('button', { name: '14' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '15' })).toBeNull();
  });

  it('reads the phone’s own day when the zone cannot be read', () => {
    const now = new Date('2026-12-13T12:00:00.000Z');
    const phoneDay = latestBirthDateOn(calendarDateOfPicked(now));
    expect(latestBirthDateNow('Pacific/Auckland', now)).toBe(
      latestBirthDateOn(localDateIn(now, 'Pacific/Auckland')),
    );
    expect(latestBirthDateNow(null, now)).toBe(phoneDay);
    expect(latestBirthDateNow('Pacific/Not_A_City', now)).toBe(phoneDay);
  });

  it('says a refused date of birth as any invalid input, with no word on age', async () => {
    updateDraft({
      role: 'student',
      gender: 'female',
      dateOfBirth: '1990-04-12',
      termsAccepted: true,
    });
    mockApi.api.onboarding.complete.mutate.mockRejectedValue(
      apiError('VALIDATION_FAILED', [{ path: 'dateOfBirth', code: 'under_minimum_age' }]),
    );
    await renderIn('rtl', <OnboardProfile />);
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.continue') }));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('onboarding.confirm.confirmStudent') }),
    );
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(screen.queryByText(/13|عمر|سنّ|السن|age/i)).toBeNull();
    expect(getSession()).toEqual({ kind: 'signed-out' });
  });
});

describe('DateSheet (T109)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('draws the day, month and year columns in the language, the chosen date marked (T232: a wheel)', async () => {
    await inBothDirections(
      () => (
        <DateSheet
          title={ar('onboarding.profile.dateOfBirth')}
          initial="2004-03-12"
          earliest="1900-01-01"
          latest="2026-10-28"
          onDone={() => undefined}
          onClose={() => undefined}
        />
      ),
      (_rendered, direction) => {
        expect(screen.getByText(ar('onboarding.profile.dateOfBirth'))).toBeTruthy();
        expect(screen.getByLabelText(said(direction, 'onboarding.profile.birthDay'))).toBeTruthy();
        expect(
          screen.getByLabelText(said(direction, 'onboarding.profile.birthMonth')),
        ).toBeTruthy();
        expect(screen.getByLabelText(said(direction, 'onboarding.profile.birthYear'))).toBeTruthy();
        const [march, april] = direction === 'rtl' ? ['مارس', 'أبريل'] : ['March', 'April'];
        const weight = (name: string) => styleOf(screen.getByText(name))['fontWeight'];
        for (const chosen of ['12', march, '2004']) {
          expect(weight(chosen)).toBe(designTokens.font.weight.bold);
        }
        expect(weight(april)).toBe(designTokens.font.weight.regular);
        // From the first year to this one, and no later.
        expect(screen.getByRole('button', { name: '1900' })).toBeTruthy();
        expect(screen.getByRole('button', { name: '2026' })).toBeTruthy();
        expect(screen.queryByRole('button', { name: '2027' })).toBeNull();
      },
    );
  });

  it("gives the month's names nearly twice a number's room (T109's device check; T232: `.dobw`)", async () => {
    await renderIn(
      'ltr',
      <DateSheet
        title={ar('onboarding.profile.dateOfBirth')}
        initial="2004-09-12"
        earliest="1900-01-01"
        latest="2026-10-28"
        onDone={() => undefined}
        onClose={() => undefined}
      />,
    );
    /** The flex of the column named `name`. */
    const share = (name: string) => styleOf(screen.getByLabelText(name))['flex'];
    expect(share('Day')).toBe(1);
    expect(share('Month')).toBe(1.8);
    expect(share('Year')).toBe(1);
  });

  // R2 T213, PR #173 r1 Major 2 (FR-207): the lists open scrolled to the chosen date; a pull over a
  // list scrolled down scrolls it, and only a pull over a list at its top closes the sheet.
  it('leaves a pull over a scrolled list to the list, and closes on one over a list at its top', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const onClose = jest.fn();
    await inBothDirections(
      () => (
        <DateSheet
          title={ar('onboarding.profile.dateOfBirth')}
          initial="2004-03-12"
          earliest="1900-01-01"
          latest="2026-10-28"
          onDone={() => undefined}
          onClose={onClose}
        />
      ),
      async () => {
        await touchScrolled('2004', 600);
        await pullSheet();
        expect(onClose).not.toHaveBeenCalled();
        await touchScrolled('12');
        await pullSheet();
        expect(onClose).toHaveBeenCalledTimes(1);
        onClose.mockReset();
      },
    );
  });

  // PR #173 r2 Major 1: the lists open placed on the chosen date, scrolled with no touch; a pull
  // that starts on the title, on no list, is the sheet's and closes it.
  it('closes on a pull from its title while its lists open scrolled to the chosen date', async () => {
    jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick'] });
    const onClose = jest.fn();
    await inBothDirections(
      () => (
        <DateSheet
          title={ar('onboarding.profile.dateOfBirth')}
          initial="2004-03-12"
          earliest="1900-01-01"
          latest="2026-10-28"
          onDone={() => undefined}
          onClose={onClose}
        />
      ),
      async () => {
        for (const [text, y] of [
          ['12', 440],
          ['2004', 4000],
        ] as const) {
          let list = screen.getByText(text).parent;
          while (list !== null && list.type !== 'RCTScrollView') list = list.parent;
          if (list === null) throw new Error(`no list holds ${text}`);
          await fireEvent.scroll(list, {
            nativeEvent: {
              contentOffset: { x: 0, y },
              contentSize: { width: 360, height: 6000 },
              layoutMeasurement: { width: 360, height: 600 },
            },
          });
        }
        await fireEvent(
          screen.getByText(ar('onboarding.profile.dateOfBirth')),
          'touchStartCapture',
        );
        await pullSheet();
        expect(onClose).toHaveBeenCalledTimes(1);
        onClose.mockReset();
      },
    );
  });
});

describe('TimeZonePicker', () => {
  it('draws the search, the device row and the other cities in the language', async () => {
    await inBothDirections(
      () => withQueries(<TimeZonePicker />),
      (_rendered, direction) => {
        const city = direction === 'rtl' ? 'القاهرة' : 'Cairo';
        expect(screen.getByText(said(direction, 'onboarding.timeZone.title'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'onboarding.timeZone.useDevice', { city })),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'onboarding.timeZone.otherCities'))).toBeTruthy();
      },
    );
  });

  it('finds a city by its name, says when none matches, and keeps the choice in the draft', async () => {
    await renderIn('rtl', withQueries(<TimeZonePicker />));
    await fireEvent.changeText(
      screen.getByPlaceholderText(ar('onboarding.timeZone.searchPlaceholder')),
      'زمبابوي-لا',
    );
    expect(screen.getByText(ar('onboarding.timeZone.noMatch'))).toBeTruthy();
    await fireEvent.changeText(
      screen.getByPlaceholderText(ar('onboarding.timeZone.searchPlaceholder')),
      'الرياض',
    );
    await fireEvent.press(screen.getByRole('radio', { name: /^الرياض/ }));
    expect(getDraft()?.timezone).toBe('Asia/Riyadh');
    expect(mockNavigate).toHaveBeenCalledWith('back');
    expect(mockApi.api.account.setTimezone.mutate).not.toHaveBeenCalled();
  });

  it("sets a signed-in person's zone on the account (the manual override)", async () => {
    setSession({ kind: 'signed-in', landing: 'student_home' });
    await renderIn('ltr', withQueries(<TimeZonePicker />));
    await fireEvent.changeText(
      screen.getByPlaceholderText(translate('en', 'onboarding.timeZone.searchPlaceholder')),
      'Dubai',
    );
    await fireEvent.press(screen.getByRole('radio', { name: /^Dubai/ }));
    await waitFor(() =>
      expect(mockApi.api.account.setTimezone.mutate).toHaveBeenCalledWith({
        timezone: 'Asia/Dubai',
      }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('back');
    setLocale('ar');
  });

  // T104: the 418 cities sorted by `localeCompare` froze the phone's JavaScript thread for 5.4 s
  // on Hermes, so the picker drew seconds after it opened. One `Intl.Collator` per language sorts
  // them once; a search filters the sorted list and never sorts again.
  const cityNames = (): string[] =>
    screen
      .getAllByRole('radio')
      .map((radio) => String(within(radio).getAllByText(/\S/)[0]?.props.children));
  const sortedIn = (locale: 'ar' | 'en'): string[] =>
    timeZoneCities.map((city) => city[locale]).sort(actualFormatters.nameOrder(locale));

  it('lists the cities in the order of each language (T104)', async () => {
    for (const direction of ['ltr', 'rtl'] as const) {
      const locale = direction === 'rtl' ? 'ar' : 'en';
      const rendered = await renderIn(direction, withQueries(<TimeZonePicker />));
      const listed = cityNames().filter((name) => timeZoneCities.some((c) => c[locale] === name));
      expect(listed.length).toBeGreaterThan(1);
      expect(listed).toEqual(sortedIn(locale).slice(0, listed.length));
      await rendered.unmount();
    }
  });

  it('sorts with one collator per language, never `localeCompare`, and not again on a search (T104)', async () => {
    const compare = jest.spyOn(String.prototype, 'localeCompare');
    const collators = jest.mocked(nameOrder);
    collators.mockClear();
    await renderIn('ltr', withQueries(<TimeZonePicker />));
    for (const typed of ['D', 'Du', 'Dub']) {
      await fireEvent.changeText(
        screen.getByPlaceholderText(translate('en', 'onboarding.timeZone.searchPlaceholder')),
        typed,
      );
    }
    expect(compare).not.toHaveBeenCalled();
    expect(collators).toHaveBeenCalledTimes(1);
    expect(collators).toHaveBeenCalledWith('en');
    compare.mockRestore();
  });

  it('sorts again in the new language when the language changes (T104)', async () => {
    await renderIn('ltr', withQueries(<TimeZonePicker />));
    expect(cityNames()).toContain(sortedIn('en')[0]);
    await act(() => setLocale('ar'));
    const listed = cityNames().filter((name) => timeZoneCities.some((c) => c.ar === name));
    expect(listed).toEqual(sortedIn('ar').slice(0, listed.length));
    expect(listed[0]).toBe(sortedIn('ar')[0]);
  });
});

// 002:T232 (diff A G3, G5, G6; frames st18 «اختيار الدور», st19 «بياناتك», st21 «اختيار تاريخ الميلاد
// (آخر سنة 2013)»): no step indicator; the role's question at title-2 under an empty bar, its
// icons `graduation-cap` and `presentation` bare, and «متابعة»; the profile's title in the bar and
// its date of birth and zone as two chevron rows of one list; the date as a wheel of three columns
// with no headers, the chosen row in the centre band.
describe('the onboarding as drawn (T232)', () => {
  const ROW = designTokens.size.row;
  /** The Lucide drawings (`lucide-<name>`) under `node`, in order. */
  const drawingsIn = (node: { readonly children: readonly unknown[] }) => {
    const found: string[] = [];
    const walk = (child: unknown) => {
      if (child === null || typeof child !== 'object') return;
      const host = child as { props?: Record<string, unknown>; children?: readonly unknown[] };
      const named = host.props?.['className'];
      if (typeof named === 'string') {
        found.push(...named.split(' ').filter((part) => part.startsWith('lucide-')));
      }
      for (const next of host.children ?? []) walk(next);
    };
    for (const child of node.children) walk(child);
    return found;
  };
  const titleInBar = (title: string) => {
    const header = screen.getByRole('header', { name: title });
    expect(styleOf(within(header).getByText(title))['fontSize']).toBe(
      designTokens.text.headline.size,
    );
    expect(screen.getAllByText(title)).toHaveLength(1);
  };

  it('asks the role at title-2 with no steps, bare icons and «متابعة» (st18)', async () => {
    await inBothDirections(
      () => <Role />,
      (_rendered, direction) => {
        expect(screen.queryByRole('progressbar')).toBeNull();
        const title = said(direction, 'onboarding.role.title');
        expect(screen.getAllByText(title)).toHaveLength(1);
        expect(styleOf(screen.getByText(title))['fontSize']).toBe(
          designTokens.text['title-2'].size,
        );
        for (const [key, icon] of [
          ['onboarding.role.student', 'lucide-graduation-cap'],
          ['onboarding.role.teacher', 'lucide-presentation'],
        ] as const) {
          const card = screen.getByRole('radio', { name: new RegExp(`^${said(direction, key)}`) });
          expect(drawingsIn(card)).toContain(icon);
          // Bare: nothing inside the card holding the icon is filled (no tile).
          const filled: unknown[] = [];
          const walk = (child: unknown) => {
            if (child === null || typeof child !== 'object') return;
            const host = child as Parameters<typeof drawingsIn>[0] & { props?: object };
            const fill =
              host.props === undefined ? undefined : styleOf(host as never)['backgroundColor'];
            if (fill !== undefined && fill !== 'transparent' && drawingsIn(host).includes(icon)) {
              filled.push(host);
            }
            for (const next of host.children ?? []) walk(next);
          };
          for (const child of card.children) walk(child);
          expect(filled).toHaveLength(0);
        }
        expect(
          screen.getByRole('button', { name: said(direction, 'common.action.continue') }),
        ).toBeTruthy();
      },
    );
  });

  it('puts «بياناتك» in the bar, and the date of birth and the zone in one list of chevron rows (st19)', async () => {
    updateDraft({ role: 'student', dateOfBirth: '2004-03-12' });
    await inBothDirections(
      () => <OnboardProfile />,
      (_rendered, direction) => {
        expect(screen.queryByRole('progressbar')).toBeNull();
        titleInBar(said(direction, 'onboarding.profile.title'));
        const city = direction === 'rtl' ? 'القاهرة' : 'Cairo';
        const zone = said(direction, 'onboarding.profile.timeZoneFromDevice', { city });
        const rows = [
          screen.getByRole('button', {
            name: new RegExp(said(direction, 'onboarding.profile.dateOfBirth')),
          }),
          screen.getByRole('button', {
            name: new RegExp(said(direction, 'onboarding.profile.timeZone')),
          }),
        ];
        expect(within(rows[1] as (typeof rows)[number]).getByText(zone)).toBeTruthy();
        for (const row of rows) {
          expect(drawingsIn(row).filter((name) => name.startsWith('lucide-chevron'))).toEqual([
            'lucide-chevron-right',
          ]);
        }
        expect(
          screen.queryByRole('link', { name: said(direction, 'common.action.change') }),
        ).toBeNull();
      },
    );
    await renderIn('rtl', <OnboardProfile />);
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('onboarding.profile.timeZone')) }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/time-zone');
  });

  it('draws the date as a wheel: three columns, no headers, the chosen row in the centre band (st21)', async () => {
    await inBothDirections(
      () => (
        <DateSheet
          title={ar('onboarding.profile.dateOfBirth')}
          initial="2004-03-12"
          earliest="1900-01-01"
          latest="2026-10-28"
          onDone={() => undefined}
          onClose={() => undefined}
        />
      ),
      (_rendered, direction) => {
        expect(screen.queryByText(said(direction, 'onboarding.profile.birthDay'))).toBeNull();
        expect(screen.queryByText(said(direction, 'onboarding.profile.birthMonth'))).toBeNull();
        expect(screen.queryByText(said(direction, 'onboarding.profile.birthYear'))).toBeNull();
        const bands = screen.getAllByTestId('wheel-band');
        expect(bands).toHaveLength(3);
        for (const band of bands) {
          expect(styleOf(band)).toMatchObject({
            height: ROW,
            top: 2 * ROW,
            backgroundColor: colour('light', 'surface-raised'),
          });
        }
        const march = direction === 'rtl' ? 'مارس' : 'March';
        const april = direction === 'rtl' ? 'أبريل' : 'April';
        for (const chosen of ['12', march, '2004']) {
          expect(styleOf(screen.getByText(chosen))['color']).toBe(colour('light', 'text'));
        }
        expect(styleOf(screen.getByText(april))['color']).toBe(colour('light', 'text-muted'));
      },
    );
  });

  it('chooses the row a column comes to rest on', async () => {
    const onDone = jest.fn();
    await renderIn(
      'ltr',
      <DateSheet
        title={ar('onboarding.profile.dateOfBirth')}
        initial="2004-03-12"
        earliest="1900-01-01"
        latest="2026-10-28"
        onDone={onDone}
        onClose={() => undefined}
      />,
    );
    let wheel = screen.getByText('March').parent;
    while (wheel !== null && wheel.type !== 'RCTScrollView') wheel = wheel.parent;
    if (wheel === null) throw new Error('no wheel holds March');
    await fireEvent(wheel, 'momentumScrollEnd', {
      nativeEvent: { contentOffset: { x: 0, y: 4 * ROW } },
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    expect(onDone).toHaveBeenCalledWith('2004-05-12');
  });
});
