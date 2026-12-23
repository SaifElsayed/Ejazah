// T052 (FR-PROFILE-6, FR-131, FR-AUTH-7): the teacher's account tab against the board: the sign-out
// in the header, the name with the approved badge, and the same settings as the student's. The
// teaching list holds «إجازاتي» since B11b (T059), with the count waiting for review, and «حساب
// الاستلام» since B15 (T078), with «موثّق» once verified; the profile and signature come with their
// phases. The danger row «حذف الحساب» opens the deletion since B16 (T084).
//
// T115 (a): the payout row's badge is each state of `teacher.payout.get`, as PayoutSetup reads it.
//
// T158: «الملف العام» leads the teaching list to the public profile, where the display name is
// edited.
//
// 003:T105 (DEC-89): «مستحقاتي» directly under «حساب الاستلام», for an approved teacher only.
// 005:T019 (FR-601): «صورة التوقيع» leads to the signature screen, for an approved teacher.
//
// R2 T211 (SRS DEC-134; FR-202 as amended; frame «حسابي» (المعلم)): the tab is rebuilt from its
// frame: the name alone; «التدريس» («الملف العام», «باقاتي», which moved here from the tab bar,
// «إجازاتي», then for an approved teacher «حساب الاستلام» and «صورة التوقيع»); then the shared
// groups, «الحساب» holding «إعدادات الحساب» (the sign-in methods, the gender, the deletion), and
// «تسجيل الخروج» at the foot. «مستحقاتي» is a tab now, not a row.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { getSession, setSession } from '../../../lib/session';
import { fakeApi, livePayments, tokens } from '../../shared/__tests__/api-double';
import { TeacherAccount, TeacherAccountSettings } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (route: unknown) => mockPush(route) } }));
jest.mock('../../../lib/time-zone', () => ({ deviceTimeZone: () => 'Africa/Cairo' }));
// The tab leads to the deletion, whose proof loads the providers' native modules (T084); the
// sign-out signs the provider out too (B50 T148).
const mockSignOutProviders = jest.fn<() => Promise<void>>();
jest.mock('../../shared/auth/providers', () => ({
  nativeIdentity: jest.fn(),
  signOutProviders: () => mockSignOutProviders(),
}));

const me = {
  userId: '0193a6f0-0000-7000-8000-000000000002',
  role: 'teacher' as const,
  displayName: 'أحمد سالم',
  email: 'ahmed@example.com',
  gender: 'male' as const,
  dateOfBirth: '1980-01-01',
  preferredLanguage: 'ar' as const,
  timezone: 'Africa/Cairo',
  signInMethod: 'apple' as const,
  memberSince: '2026-01-10T09:00:00Z',
  accountStatus: 'active' as const,
  landing: 'teacher_home' as const,
  teacher: {
    applicationStatus: 'approved' as const,
    verificationStatus: 'approved' as const,
    payout: { configured: true, verified: true },
  },
};

const said = (direction: 'rtl' | 'ltr', key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);

function withAccount(payout = me.teacher.payout) {
  const account = { ...me, teacher: { ...me.teacher, payout } };
  mockApi.api.account.me.query.mockResolvedValue(account);
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, account);
  return () => (
    <QueryClientProvider client={queries}>
      <TeacherAccount />
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  mockApi = fakeApi();
  livePayments(mockApi);
  mockApi.api.account.me.query.mockResolvedValue(me);
  await mockApi.sessions.store.write(tokens);
  mockSignOutProviders.mockReset().mockResolvedValue(undefined);
  setSession({ kind: 'signed-in', landing: 'teacher_home' });
});

describe('TeacherAccount', () => {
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

  it('draws «حسابي» from its frame: the name, «التدريس», then the shared groups and sign-out (R2 T211)', async () => {
    await inBothDirections(withAccount(), async (_rendered, direction) => {
      await screen.findByText(said(direction, 'teacher.account.payout'));
      // In English the page and its first group are both "Account".
      expect(
        screen.getAllByRole('header', { name: said(direction, 'teacher.account.title') }).length,
      ).toBeGreaterThan(0);
      expect(screen.getByText(/أحمد سالم/)).toBeTruthy();
      const drawn = JSON.stringify(screen.toJSON());
      const order = [
        'teacher.account.teaching',
        'teacher.account.profile',
        'teacher.packages.title',
        'teacher.account.credentials',
        'teacher.account.payout',
        'teacher.account.signature',
        'account.settings.title',
        'account.language',
        'account.restricted.contactSupport',
        'account.privacy',
        'account.signOut',
      ] as const;
      const at = order.map((key) => drawn.indexOf(said(direction, key)));
      expect(at.every((index) => index >= 0)).toBe(true);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
      // The frame drops the badge; what moved to «إعدادات الحساب» and «مستحقاتي», a tab now, are
      // no longer rows of the tab, and sign-out is a row, not a header button.
      expect(screen.queryByText(said(direction, 'status.application.approved'))).toBeNull();
      expect(screen.queryByText(said(direction, 'account.providers.apple'))).toBeNull();
      expect(screen.queryByText(said(direction, 'account.genders.male'))).toBeNull();
      expect(screen.queryByText(said(direction, 'teacher.account.deleteAccount'))).toBeNull();
      expect(screen.queryByText(said(direction, 'money.dues.row'))).toBeNull();
      expect(
        screen.getAllByRole('button', { name: said(direction, 'common.action.signOut') }),
      ).toHaveLength(1);
    });
  });

  // PR #185 r1, M16.
  it('titles the name once, whether or not it is written with its title', async () => {
    for (const displayName of ['أحمد سالم', 'الشيخ أحمد سالم']) {
      const Account = withAccount();
      const client = mockApi.api.account.me.query;
      client.mockResolvedValue({ ...me, displayName });
      await renderIn('rtl', Account());
      expect(await screen.findByText(/^\W*الشيخ \W*أحمد سالم\W*$/u)).toBeTruthy();
      expect(screen.queryByText(/الشيخ \W*الشيخ/u)).toBeNull();
      await cleanup();
    }
  });

  it('opens «باقاتي» and «إعدادات الحساب» (R2 T211)', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByText(translate('ar', 'teacher.packages.title')));
    await fireEvent.press(screen.getByText(translate('ar', 'account.settings.title')));
    expect(mockPush.mock.calls).toEqual([['/(teacher)/packages'], ['/(teacher)/account/settings']]);
  });

  it('opens the signature screen from «صورة التوقيع» (005:T019)', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByText(translate('ar', 'teacher.account.signature')));
    expect(mockPush).toHaveBeenCalledWith('/(teacher)/account/signature');
  });

  it('leads the teaching list with «الملف العام», and opens the profile (T158)', async () => {
    await inBothDirections(withAccount(), (_rendered, direction) => {
      expect(screen.getByText(said(direction, 'teacher.account.profile'))).toBeTruthy();
      // The hint names only what the profile edits, not the subjects (the owner's decision of
      // 2026-11-02, B26).
      expect(screen.getByText(said(direction, 'teacher.account.profileHint'))).toBeTruthy();
    });
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByText(translate('ar', 'teacher.account.profile')));
    expect(mockPush).toHaveBeenCalledWith('/(teacher)/profile');
  });

  it('lists «إجازاتي» under teaching with the count waiting for review, and opens it', async () => {
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([
      {
        credentialId: 'c1',
        subject: { id: 's1', nameAr: 'أ', nameEn: 'A' },
        status: 'approved',
        submittedAt: '2026-10-01T09:00:00Z',
        document: {},
      },
      {
        credentialId: 'c2',
        subject: { id: 's2', nameAr: 'ب', nameEn: 'B' },
        status: 'pending',
        submittedAt: '2026-10-02T09:00:00Z',
        document: {},
      },
      {
        credentialId: 'c3',
        subject: { id: 's3', nameAr: 'ج', nameEn: 'C' },
        status: 'pending',
        submittedAt: '2026-10-03T09:00:00Z',
        document: {},
      },
    ]);
    await inBothDirections(withAccount(), async (_rendered, direction) => {
      expect(screen.getByText(said(direction, 'teacher.account.teaching'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'teacher.account.credentials'))).toBeTruthy();
      expect(
        await screen.findByText(
          translate(direction === 'rtl' ? 'ar' : 'en', 'teacher.account.credentialsPending', {
            count: 2,
          }),
        ),
      ).toBeTruthy();
    });
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByText(translate('ar', 'teacher.account.credentials')));
    expect(mockPush).toHaveBeenCalledWith('/(teacher)/credentials');
  });

  it('lists «حساب الاستلام» under teaching, «موثّق» once verified, and opens the payout (T078)', async () => {
    mockApi.api.teacher.payout.get.query.mockResolvedValue({ state: 'verified' });
    await inBothDirections(withAccount(), async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'teacher.account.payout'))).toBeTruthy();
      expect(await screen.findByText(said(direction, 'status.payout.verified'))).toBeTruthy();
    });
    await renderIn('rtl', withAccount()());
    await fireEvent.press(await screen.findByText(translate('ar', 'teacher.account.payout')));
    expect(mockPush).toHaveBeenCalledWith('/(teacher)/payout');
  });

  // T255 (SRS DEC-169): with trial payments no gateway can take an account, so the row is not there.
  it('has no payout row with trial payments, and never asks for its state', async () => {
    mockApi = fakeApi();
    await inBothDirections(withAccount(), async (_rendered, direction) => {
      await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
      expect(screen.getByText(said(direction, 'teacher.account.signature'))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'teacher.account.payout'))).toBeNull();
    });
    expect(mockApi.api.teacher.payout.get.query).not.toHaveBeenCalled();
  });

  it.each([
    ['pending_verification', 'status.payout.verifying'],
    ['rejected', 'status.payout.rejected'],
  ] as const)(
    'draws the %s payout as the payout screen reads it, whatever account.me says (T115)',
    async (state, badge) => {
      // `account.me` reads a rejection with no reason as pending; the row follows the payout's own state.
      mockApi.api.teacher.payout.get.query.mockResolvedValue({ state });
      await inBothDirections(
        withAccount({ configured: true, verified: false }),
        async (_rendered, direction) => {
          expect(await screen.findByText(said(direction, badge))).toBeTruthy();
          expect(screen.queryByText(said(direction, 'status.payout.verified'))).toBeNull();
        },
      );
      expect(mockApi.api.teacher.payout.get.query).toHaveBeenCalled();
    },
  );

  it('draws no badge on the payout row while no account is configured (T115)', async () => {
    mockApi.api.teacher.payout.get.query.mockResolvedValue({ state: 'not_configured' });
    await inBothDirections(
      withAccount({ configured: false, verified: false }),
      async (_rendered, direction) => {
        await waitFor(() => expect(mockApi.api.teacher.payout.get.query).toHaveBeenCalled());
        expect(screen.getByText(said(direction, 'teacher.account.payout'))).toBeTruthy();
        for (const badge of [
          'status.payout.verified',
          'status.payout.verifying',
          'status.payout.rejected',
        ] as const) {
          expect(screen.queryByText(said(direction, badge))).toBeNull();
        }
      },
    );
  });

  it('shows no payout or signature row to a teacher not yet approved', async () => {
    const pending = {
      ...me,
      teacher: { ...me.teacher, applicationStatus: 'submitted', verificationStatus: 'pending' },
    };
    mockApi.api.account.me.query.mockResolvedValue(pending);
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queries.setQueryData(ME_QUERY_KEY, pending);
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <TeacherAccount />
      </QueryClientProvider>,
    );
    expect(screen.getByText(translate('ar', 'teacher.account.credentials'))).toBeTruthy();
    expect(screen.getByText(translate('ar', 'teacher.packages.title'))).toBeTruthy();
    expect(screen.queryByText(translate('ar', 'teacher.account.payout'))).toBeNull();
    expect(screen.queryByText(translate('ar', 'teacher.account.signature'))).toBeNull();
  });

  it('opens the teacher’s deletion from «إعدادات الحساب» (R2 T211)', async () => {
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queries.setQueryData(ME_QUERY_KEY, me);
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <TeacherAccountSettings />
      </QueryClientProvider>,
    );
    expect(
      screen.getByRole('header', { name: translate('ar', 'account.settings.title') }),
    ).toBeTruthy();
    expect(screen.getByText(translate('ar', 'account.providers.apple'))).toBeTruthy();
    await fireEvent.press(screen.getByText(translate('ar', 'account.deleteAccount')));
    expect(mockPush).toHaveBeenCalledWith('/(teacher)/account/delete');
  });

  it('signs out from «تسجيل الخروج», after the sheet', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(
      screen.getByRole('button', { name: translate('ar', 'common.action.signOut') }),
    );
    expect(await screen.findByText(translate('ar', 'account.signOutSheet.textApple'))).toBeTruthy();
    await fireEvent.press(
      screen
        .getAllByRole('button', { name: translate('ar', 'account.signOutSheet.confirm') })
        .at(-1)!,
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
  });

  async function signOutThroughTheSheet() {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(
      screen.getByRole('button', { name: translate('ar', 'common.action.signOut') }),
    );
    await fireEvent.press(
      (
        await screen.findAllByRole('button', {
          name: translate('ar', 'account.signOutSheet.confirm'),
        })
      ).at(-1)!,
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
});
