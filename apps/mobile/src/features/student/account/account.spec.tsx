// T052 (FR-131, FR-AUTH-5, FR-AUTH-10, FR-GENDER-5, FR-AUTH-7): the student's account tab against
// the board, from `account.me`. The language switches in place and on the account, the zone row
// says the city (003:T136: never «من الجهاز»), the gender is read only, and sign-out
// asks first, then revokes the device's session and lands on the welcome screen. Since B16 (T084)
// the profile row opens the profile editor and the danger row the deletion; the notifications wait
// for their phase.
//
// R2 T210 (SRS DEC-134; FR-202 as amended; frame «حسابي»): the tab is rebuilt from its frame: the
// name and the address; «الحساب» (the profile, «إجازاتي», which moved inside the tab, and «إعدادات
// الحساب», where the sign-in methods, the birth date, the gender and the deletion went); «التطبيق»
// (the language, the appearance, the zone); «المساعدة» («تواصل مع الدعم», a mail to the support
// address, the Terms and the privacy policy); then «تسجيل الخروج».
import type { MeOutput } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { getSession, setSession } from '../../../lib/session';
import { apiError, fakeApi, tokens } from '../../shared/__tests__/api-double';
import { StudentAccount, StudentAccountSettings } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (route: unknown) => mockNavigate(route) },
}));
const mockOpen = jest.fn(async (_url: string) => true);
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpen(url) }));

// The tab leads to the deletion, whose proof loads the providers' native modules (T084); the
// sign-out signs the provider out too (B50 T148).
const mockSignOutProviders = jest.fn<() => Promise<void>>();
jest.mock('../../shared/auth/providers', () => ({
  nativeIdentity: jest.fn(),
  signOutProviders: () => mockSignOutProviders(),
}));

let mockDeviceZone: string | null = 'Africa/Cairo';
jest.mock('../../../lib/time-zone', () => ({ deviceTimeZone: () => mockDeviceZone }));

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: 'أمل حسن',
  email: 'amal@example.com',
  gender: 'female',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: 'Africa/Cairo',
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
};

const said = (direction: 'rtl' | 'ltr', key: MessageKey, values?: Record<string, string>) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const ar = (key: MessageKey, values?: Record<string, string>) => translate('ar', key, values);

function withAccount(account: MeOutput | null = me) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (account !== null) {
    queries.setQueryData(ME_QUERY_KEY, account);
    mockApi.api.account.me.query.mockResolvedValue(account);
  }
  return () => (
    <QueryClientProvider client={queries}>
      <StudentAccount />
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  mockApi = fakeApi();
  mockApi.api.account.me.query.mockResolvedValue(me);
  await mockApi.sessions.store.write(tokens);
  mockNavigate.mockReset();
  mockOpen.mockReset().mockResolvedValue(true);
  mockDeviceZone = 'Africa/Cairo';
  mockSignOutProviders.mockReset().mockResolvedValue(undefined);
  setSession({ kind: 'signed-in', landing: 'student_home' });
});

describe('StudentAccount', () => {
  // 002:T266 (PR #185 r1 m4): the trial's mark is the last thing on «حسابي» (002:T260).
  it('ends with «نسخة تجريبية» while the payments are trials, and has none in live', async () => {
    const config = await mockApi.value.client.publicConfig();
    const label = translate('ar', 'money.testMode.label');
    mockApi.api.platform.publicConfig.query.mockResolvedValue({ ...config, paymentMode: 'test' });
    const trial = await renderIn('rtl', withAccount()());
    expect(await screen.findByText(label)).toBeTruthy();
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn.indexOf(label)).toBeGreaterThan(drawn.indexOf(translate('ar', 'account.signOut')));
    await trial.unmount();
    mockApi.api.platform.publicConfig.query.mockReset();
    mockApi.api.platform.publicConfig.query.mockResolvedValue({ ...config, paymentMode: 'live' });
    await renderIn('rtl', withAccount()());
    await waitFor(() => expect(mockApi.api.platform.publicConfig.query).toHaveBeenCalled());
    expect(screen.queryByText(label)).toBeNull();
  });

  it('draws «حسابي» from its frame: the name, then «الحساب», «التطبيق», «المساعدة» and sign-out (R2 T210)', async () => {
    await inBothDirections(withAccount(), (_rendered, direction) => {
      // In English the page and its first group are both "Account".
      expect(
        screen.getAllByRole('header', { name: said(direction, 'account.title') }).length,
      ).toBeGreaterThan(0);
      expect(screen.getByText('أمل حسن')).toBeTruthy();
      // An address is an isolated left-to-right run inside the sentence's direction.
      expect(screen.getByText(/amal@example.com/)).toBeTruthy();
      const city = direction === 'rtl' ? 'القاهرة' : 'Cairo';
      // 003:T136 (36; frame «حسابي»): the city alone, never «من الجهاز», the device's own zone too.
      expect(screen.getByText(city)).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'account.timeZoneFromDevice', { city })),
      ).toBeNull();
      const drawn = JSON.stringify(screen.toJSON());
      const order = [
        'account.groups.account',
        'account.profile',
        'student.credentials.title',
        'account.settings.title',
        'account.groups.app',
        'account.language',
        'account.appearance.title',
        'account.timeZone',
        'account.groups.help',
        'account.restricted.contactSupport',
        'account.terms',
        'account.privacy',
        'account.signOut',
      ] as const;
      const at = order.map((key) => drawn.indexOf(said(direction, key)));
      expect(at.every((index) => index >= 0)).toBe(true);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
      // What moved to «إعدادات الحساب» is no longer on the tab, nor the frame's dropped caption.
      expect(screen.queryByText(said(direction, 'account.providers.google'))).toBeNull();
      expect(screen.queryByText(said(direction, 'account.genders.female'))).toBeNull();
      expect(screen.queryByText(said(direction, 'account.deleteAccount'))).toBeNull();
      expect(screen.queryByText(/2026/)).toBeNull();
      expect(screen.getByText(said(direction, 'account.terms'))).toBeTruthy();
      // R3 T185: the privacy policy's row, right after the Terms'.
      expect(screen.getByText(said(direction, 'account.privacy'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.signOut'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.profile'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.profileValue'))).toBeTruthy();
      // The notifications row lands with its phase, so it is not drawn yet.
      expect(screen.queryByText(said(direction, 'account.notifications'))).toBeNull();
    });
  });

  it('opens the profile editor, «إجازاتي» and «إعدادات الحساب» (R2 T210)', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.profile')) }));
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('student.credentials.title')) }),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('account.settings.title')) }),
    );
    expect(mockNavigate.mock.calls).toEqual([
      ['/(student)/account/profile'],
      ['/(student)/certificates'],
      ['/(student)/account/settings'],
    ]);
  });

  it('writes to the support address from «تواصل مع الدعم» (R2 T210)', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('account.restricted.contactSupport')) }),
    );
    await waitFor(() => expect(mockOpen).toHaveBeenCalledWith('mailto:support@ijazah.test'));
  });

  it('says so in place when the support address cannot be read (R2 T210)', async () => {
    mockApi.value.client.publicConfig.mockRejectedValueOnce(apiError('INTERNAL'));
    await renderIn('rtl', withAccount()());
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('account.restricted.contactSupport')) }),
    );
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(mockOpen).not.toHaveBeenCalled();
  });

  it('names a zone chosen by hand without «من الجهاز»', async () => {
    await renderIn('rtl', withAccount({ ...me, timezone: 'Asia/Riyadh' })());
    expect(screen.getByText('الرياض')).toBeTruthy();
    expect(screen.queryByText(ar('account.timeZoneFromDevice', { city: 'الرياض' }))).toBeNull();
  });

  // 002:T234 (frame st110): «اللغة» pushes its own page, where the choice is made (settings.spec.tsx).
  it('opens «اللغة» as its own page (FR-131, T201, 002:T234)', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.language')) }));
    expect(mockNavigate.mock.calls).toEqual([['/language']]);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
  });

  it('opens the time-zone picker and the Terms', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.timeZone')) }));
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.terms')) }));
    expect(mockNavigate.mock.calls).toEqual([['/time-zone'], ['/terms']]);
  });

  it('opens the privacy policy from its row (R3 T185)', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.privacy')) }));
    expect(mockNavigate.mock.calls).toEqual([['/privacy']]);
  });

  it('asks before signing out, then revokes the session and lands on the welcome screen', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.signOut')) }));
    expect(await screen.findByText(ar('account.signOutSheet.title'))).toBeTruthy();
    expect(screen.getByText(ar('account.signOutSheet.text'))).toBeTruthy();
    await fireEvent.press(
      screen.getAllByRole('button', { name: ar('account.signOutSheet.confirm') }).at(-1)!,
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    // With a body: tRPC 11.19's server cannot read a mutation sent without one (T099).
    expect(mockApi.api.auth.signOut.mutate).toHaveBeenCalledWith({});
    expect(mockApi.sessions.current()).toBeNull();
  });

  it('signs the device out even when the server cannot be reached', async () => {
    mockApi.api.auth.signOut.mutate.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.signOut')) }));
    await fireEvent.press(
      (await screen.findAllByRole('button', { name: ar('account.signOutSheet.confirm') })).at(-1)!,
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    expect(mockApi.sessions.current()).toBeNull();
  });

  async function signOutThroughTheSheet() {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.signOut')) }));
    await fireEvent.press(
      (await screen.findAllByRole('button', { name: ar('account.signOutSheet.confirm') })).at(-1)!,
    );
  }

  it('signs the device out of the sign-in provider too (B50 T148)', async () => {
    await signOutThroughTheSheet();
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    await waitFor(() => expect(mockSignOutProviders).toHaveBeenCalledTimes(1));
  });

  it('signs out even when the provider sign-out fails (B50 T148)', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockSignOutProviders.mockRejectedValue(new Error('the provider failed'));
    await signOutThroughTheSheet();
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    expect(mockApi.sessions.current()).toBeNull();
    jest.restoreAllMocks();
  });

  it('never waits on the provider sign-out (B50 T148)', async () => {
    mockSignOutProviders.mockReturnValue(new Promise<void>(() => undefined));
    await signOutThroughTheSheet();
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    expect(mockApi.sessions.current()).toBeNull();
  });

  it('says the sentence of the method the account signs in with', async () => {
    await renderIn('rtl', withAccount({ ...me, signInMethod: 'email' })());
    await fireEvent.press(screen.getByRole('button', { name: new RegExp(ar('account.signOut')) }));
    expect(await screen.findByText(ar('account.signOutSheet.textEmail'))).toBeTruthy();
  });

  it('says a failed read with a retry', async () => {
    mockApi.api.account.me.query.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', withAccount(null)());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    mockApi.api.account.me.query.mockResolvedValue(me);
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.retry') }));
    expect(await screen.findByText('أمل حسن')).toBeTruthy();
  });
});

describe('StudentAccountSettings (R2 T210)', () => {
  it('opens the student’s deletion from «حذف الحساب»', async () => {
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queries.setQueryData(ME_QUERY_KEY, me);
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <StudentAccountSettings />
      </QueryClientProvider>,
    );
    expect(screen.getByRole('header', { name: ar('account.settings.title') })).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('account.deleteAccount')) }),
    );
    expect(mockNavigate.mock.calls).toEqual([['/(student)/account/delete']]);
  });
});
