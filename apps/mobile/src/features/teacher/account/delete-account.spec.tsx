// T084 (FR-140, FR-141, ADR 0015 D1, D3, D4): the teacher's deletion against DeleteAccountTeacher
// and DeleteAccountTeacherSheet, in both languages. The screen says only what this phase makes true
// (no student, session, package, slot or signature exists yet, R-HONEST): the personal data and the
// documents and payout reference go, the activity log stays without them. The word gates the
// button; the sheet proves the teacher by their method and, once deleted, signs the device out.
import type { DeletionCheckOutput, MeOutput } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { formatFullDate } from '../../../lib/formatters';
import { getSession, setSession } from '../../../lib/session';
import { apiError, fakeApi, tokens } from '../../shared/__tests__/api-double';
import { DeleteAccountTeacher } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
    canGoBack: () => false,
  },
}));

const mockIdentity = jest.fn<(provider: string, nonce: string) => Promise<unknown>>();
jest.mock('../../shared/auth/providers', () => ({
  nativeIdentity: (provider: string, nonce: string) => mockIdentity(provider, nonce),
}));
jest.mock('../../shared/auth/dev-sign-in', () => ({
  ...jest.requireActual<typeof import('../../shared/auth/dev-sign-in')>(
    '../../shared/auth/dev-sign-in',
  ),
  devSignInEnabled: () => false,
}));

const mockOpen = jest.fn<(url: string) => Promise<true>>();
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpen(url) }));

let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `deletion-key-${++mockKey}` }));

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000002',
  role: 'teacher',
  displayName: 'أحمد سالم',
  email: 'ahmed@example.com',
  gender: 'male',
  dateOfBirth: '1980-01-01',
  preferredLanguage: 'ar',
  timezone: 'Africa/Cairo',
  signInMethod: 'google',
  memberSince: '2026-01-10T09:00:00Z',
  accountStatus: 'active',
  landing: 'teacher_home',
  teacher: {
    applicationStatus: 'approved',
    verificationStatus: 'approved',
    payout: { configured: true, verified: true },
  },
};

const said = (direction: 'rtl' | 'ltr', key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);
const ar = (key: MessageKey) => translate('ar', key);

/** T080: the line the screen drew before (`teacher.deleteAccount.honest.deletedDocuments`, removed). */
const DELETED_DOCUMENTS = {
  rtl: 'وثائق طلبك وإجازاتك المرفوعة ومرجع حساب الاستلام',
  ltr: 'Your application’s documents, your uploaded ijazahs and your payout account’s reference',
} as const;

/** 002:T234: the erase day the pre-check answers unless a case says otherwise. */
const ERASES_AT = '2027-01-11T08:00:00.000Z';
const OPEN: DeletionCheckOutput = { refusal: null, erasesAt: ERASES_AT };

/** The screen over `account`, the pre-check answering `check` (002:T234; null: no answer planted). */
function withAccount(account: MeOutput = me, check: DeletionCheckOutput | null = OPEN) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, account);
  mockApi.api.account.me.query.mockResolvedValue(account);
  if (check !== null) {
    queries.setQueryData(['account', 'deletionCheck'], check);
    mockApi.api.account.deletionCheck.query.mockResolvedValue(check);
  }
  return () => (
    <QueryClientProvider client={queries}>
      <DeleteAccountTeacher />
    </QueryClientProvider>
  );
}

const submit = (direction: 'rtl' | 'ltr' = 'rtl') =>
  screen.getByRole('button', { name: said(direction, 'teacher.deleteAccount.delete') });

beforeEach(async () => {
  mockApi = fakeApi();
  await mockApi.sessions.store.write(tokens);
  mockNavigate.mockReset();
  mockIdentity.mockReset();
  mockOpen.mockReset();
  mockKey = 0;
  mockApi.api.auth.providerNonce.mutate.mockResolvedValue({
    nonce: 'nonce-7',
    expiresAt: '2026-10-26T10:05:00Z',
  });
  mockIdentity.mockResolvedValue({ identityToken: 'id-token-7' });
  setSession({ kind: 'signed-in', landing: 'teacher_home' });
});

describe('DeleteAccountTeacher', () => {
  // R1 T206 (SRS DEC-136; frame «حذف الحساب»): two lines, that the account closes now and is erased
  // when the grace ends, with no number of days, then the word and the new sign-in; the final
  // banner and the deleted and kept lists are gone (rule d: T080's lines of before refused here).
  it('says in two lines that the account closes now and is erased after the grace, then asks the word (R1 T206)', async () => {
    await inBothDirections(withAccount(), (_rendered, direction) => {
      // The title and the danger button say the same words.
      expect(screen.getAllByText(said(direction, 'teacher.deleteAccount.title'))).toHaveLength(2);
      // 002:T234: the erase day is the server's (`account.deletionCheck`), in the account's zone.
      const locale = direction === 'rtl' ? 'ar' : 'en';
      const date = formatFullDate(ERASES_AT, me.timezone, locale);
      expect(
        screen.getByText(translate(locale, 'account.delete.grace.closesOn', { date })),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.delete.grace.cancelBeforeDay'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.delete.grace.reauthHint'))).toBeTruthy();
      // T080 of specs/004-sessions (Q-F): no «deleted documents» line for any teacher.
      expect(screen.queryByText(DELETED_DOCUMENTS[direction])).toBeNull();
      expect(screen.queryByText(/وثائق طلبك|application’s documents/)).toBeNull();
      for (const later of [
        'account.delete.honest.final',
        'teacher.deleteAccount.deletedTitle',
        'account.delete.deletedItems.personal',
        'teacher.deleteAccount.keptTitle',
        'account.delete.honest.kept',
        'teacher.deleteAccount.confirmHint',
        'teacher.deleteAccount.warning',
        'teacher.deleteAccount.deletedIdentity',
        'teacher.deleteAccount.deletedProfile',
        'teacher.deleteAccount.keptIjazahs',
        'teacher.deleteAccount.keptRecords',
      ] as const) {
        expect(screen.queryByText(said(direction, later))).toBeNull();
      }
    });
  });

  it('keeps the button disabled until the word is typed', async () => {
    await renderIn('rtl', withAccount()());
    expect(submit().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(
      screen.getByLabelText(ar('teacher.deleteAccount.confirmLabel')),
      'حذف',
    );
    expect(submit().props.accessibilityState).toMatchObject({ disabled: false });
  });

  // 002:T234 (E's te70): no «إلغاء» on the page; the back arrow goes to the account tab when there
  // is nothing to go back to.
  it('draws no «إلغاء», and the back arrow goes to the account tab when there is nothing to go back to (002:T234)', async () => {
    await renderIn('rtl', withAccount()());
    expect(screen.queryByRole('button', { name: ar('account.delete.cancel') })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: ar('common.a11y.back') }));
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/(tabs)/account');
  });
});

// 002:T234 (E's te70, te71): the teacher's page reads the pre-check as the student's does; the count
// sentence of the ongoing enrollments adds «مع طلابك», and an undecided ijazah request blocks too.
describe('the teacher’s deletion page as drawn (002:T234)', () => {
  it('names the erase day and links the privacy policy when nothing refuses', async () => {
    await renderIn('rtl', withAccount()());
    const date = formatFullDate(ERASES_AT, me.timezone, 'ar');
    expect(
      await screen.findByText(translate('ar', 'account.delete.grace.closesOn', { date })),
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: ar('account.privacy') })).toBeTruthy();
  });

  it('blocks the page with five ongoing enrollments «مع طلابك», before any typing', async () => {
    const check: DeletionCheckOutput = {
      refusal: { cause: 'active_enrollments', count: 5 },
      erasesAt: ERASES_AT,
    };
    await inBothDirections(withAccount(me, check), async (_rendered, direction) => {
      const locale = direction === 'rtl' ? 'ar' : 'en';
      expect(
        await screen.findByText(
          translate(locale, 'account.delete.blocked.activeEnrollmentsTeacher', { count: 5 }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByRole('header', { name: said(direction, 'account.delete.blocked.title') }),
      ).toBeTruthy();
      expect(screen.queryByLabelText(said(direction, 'teacher.deleteAccount.confirmLabel'))).toBeNull();
    });
    expect(translate('ar', 'account.delete.blocked.activeEnrollmentsTeacher', { count: 5 })).toMatch(
      /مع طلابك\.$/,
    );
  });

  it('blocks the page with an undecided ijazah request', async () => {
    const check: DeletionCheckOutput = {
      refusal: { cause: 'pending_ijazah_requests', count: 1 },
      erasesAt: ERASES_AT,
    };
    await renderIn('rtl', withAccount(me, check)());
    expect(
      await screen.findByText(
        translate('ar', 'account.delete.blocked.pendingIjazahRequests', { count: 1 }),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(translate('ar', 'account.delete.blocked.pendingIjazahRequestsHint', { count: 1 })),
    ).toBeTruthy();
    // «رجوع» names the back arrow too; the footer's is the last.
    await fireEvent.press(screen.getAllByRole('button', { name: ar('common.action.back') }).at(-1)!);
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/(tabs)/account');
  });
});

describe('DeleteAccountTeacherSheet', () => {
  async function openSheet() {
    await fireEvent.changeText(
      screen.getByLabelText(ar('teacher.deleteAccount.confirmLabel')),
      'حذف',
    );
    await fireEvent.press(submit());
  }

  // R1 T206: the sheet says the account closes now and the deletion can be cancelled meanwhile.
  it('asks once more, saying the account closes now until the grace ends, with the button of the method', async () => {
    await renderIn('rtl', withAccount()());
    await openSheet();
    expect(await screen.findByText(ar('account.delete.grace.sheetTitle'))).toBeTruthy();
    expect(screen.getByText(ar('account.delete.grace.sheetText'))).toBeTruthy();
    expect(screen.queryByText(ar('account.delete.honest.sheetText'))).toBeNull();
    expect(screen.queryByText(ar('teacher.deleteAccount.sheet.text'))).toBeNull();
    expect(
      screen.getByRole('button', { name: ar('teacher.deleteAccount.sheet.confirmGoogle') }),
    ).toBeTruthy();
  });

  it('proves the teacher through Google, deletes, and signs the device out', async () => {
    await renderIn('rtl', withAccount()());
    await openSheet();
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.deleteAccount.sheet.confirmGoogle') }),
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    expect(mockIdentity).toHaveBeenCalledWith('google', 'nonce-7');
    expect(mockApi.api.account.delete.mutate).toHaveBeenCalledWith({
      confirmation: 'حذف',
      reauth: { kind: 'provider', identityToken: 'id-token-7', nonce: 'nonce-7' },
      idempotencyKey: 'deletion-key-1',
    });
    expect(mockApi.sessions.current()).toBeNull();
  });

  // T080 of specs/004-sessions (FR-511; SRS FR-AUTH-14 as amended): the teacher's refusal for an
  // ongoing enrollment, with the support link in place of the confirm button.
  it.each(['rtl', 'ltr'] as const)(
    'says an ongoing enrollment’s refusal with the support link in place of the confirm button (%s)',
    async (direction) => {
      mockApi.api.account.delete.mutate.mockRejectedValueOnce(
        apiError('CONFLICT', [{ path: 'cause', code: 'active_enrollments' }]),
      );
      await renderIn(direction, withAccount()());
      await fireEvent.changeText(
        screen.getByLabelText(said(direction, 'teacher.deleteAccount.confirmLabel')),
        direction === 'rtl' ? 'حذف' : 'delete',
      );
      await fireEvent.press(submit(direction));
      const confirm = said(direction, 'teacher.deleteAccount.sheet.confirmGoogle');
      await fireEvent.press(await screen.findByRole('button', { name: confirm }));
      expect(
        await screen.findByText(said(direction, 'account.delete.refused.activeEnrollments')),
      ).toBeTruthy();
      expect(screen.queryByRole('button', { name: confirm })).toBeNull();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'account.restricted.contactSupport') }),
      );
      await waitFor(() => expect(mockOpen).toHaveBeenCalledWith('mailto:support@ijazah.test'));
      expect(getSession()).toEqual({ kind: 'signed-in', landing: 'teacher_home' });
    },
  );

  it('proves an email teacher by the password and says a wrong one in place', async () => {
    mockApi.api.account.delete.mutate.mockRejectedValueOnce(apiError('SIGN_IN_FAILED'));
    await renderIn('rtl', withAccount({ ...me, signInMethod: 'email' })());
    await openSheet();
    await fireEvent.changeText(
      await screen.findByLabelText(ar('auth.field.password')),
      'not the secret',
    );
    await fireEvent.press(
      screen.getByRole('button', { name: ar('teacher.deleteAccount.sheet.confirmEmail') }),
    );
    expect(await screen.findByText(ar('account.delete.sheet.passwordFailed'))).toBeTruthy();
    expect(mockApi.api.account.delete.mutate).toHaveBeenCalledWith({
      confirmation: 'حذف',
      reauth: { kind: 'password', password: 'not the secret' },
      idempotencyKey: 'deletion-key-1',
    });
    expect(getSession()).toEqual({ kind: 'signed-in', landing: 'teacher_home' });
  });
});
