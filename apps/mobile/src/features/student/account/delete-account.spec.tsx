// T084 (FR-140, FR-141, ADR 0015 D1, D4): the student's deletion against DeleteAccount and
// DeleteAccountSheet, in both languages. The screen says what is deleted, what is kept and what
// happens to the enrollments, only as far as this phase makes it true (no enrollment, session,
// payment or ijazah exists yet, R-HONEST); the button waits for the typed word in either language;
// the sheet proves the person by their sign-in method (a fresh provider token over a minted nonce,
// or the password), sends `account.delete` keyed once per attempt, says a refusal in place, and on
// success forgets the session as sign-out does, so the guard lands on the welcome screen.
// 002:T234: the page reads the pre-check first: the erase day, the kept-data line, or the page blocked.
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
import { DeleteAccount } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
    canGoBack: () => true,
  },
}));

const mockIdentity = jest.fn<(provider: string, nonce: string) => Promise<unknown>>();
const mockSignOutProviders = jest.fn<() => Promise<void>>();
jest.mock('../../shared/auth/providers', () => ({
  nativeIdentity: (provider: string, nonce: string) => mockIdentity(provider, nonce),
  signOutProviders: () => mockSignOutProviders(),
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

const said = (direction: 'rtl' | 'ltr', key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);
const ar = (key: MessageKey) => translate('ar', key);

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
      <DeleteAccount />
    </QueryClientProvider>
  );
}

const submit = (direction: 'rtl' | 'ltr' = 'rtl') =>
  screen.getByRole('button', { name: said(direction, 'account.delete.submit') });

async function typeWord(word: string, direction: 'rtl' | 'ltr' = 'rtl') {
  await fireEvent.changeText(
    screen.getByLabelText(said(direction, 'account.delete.confirmLabel')),
    word,
  );
}

/** Types the word, opens the sheet, and presses its confirmation for `method`. */
async function confirmWith(label: MessageKey) {
  await typeWord('حذف');
  await fireEvent.press(submit());
  await fireEvent.press(await screen.findByRole('button', { name: ar(label) }));
}

beforeEach(async () => {
  mockApi = fakeApi();
  await mockApi.sessions.store.write(tokens);
  mockNavigate.mockReset();
  mockIdentity.mockReset();
  mockSignOutProviders.mockReset().mockResolvedValue(undefined);
  mockOpen.mockReset();
  mockKey = 0;
  mockApi.api.auth.providerNonce.mutate.mockResolvedValue({
    nonce: 'nonce-1',
    expiresAt: '2026-10-26T10:05:00Z',
  });
  mockIdentity.mockResolvedValue({ identityToken: 'id-token-1', email: 'amal@example.com' });
  setSession({ kind: 'signed-in', landing: 'student_home' });
});

describe('DeleteAccount', () => {
  // R1 T206 (SRS DEC-136; frame «حذف الحساب»): two lines, that the account closes now and is erased
  // when the grace ends, with no number of days (the phone has none from the server), then the word
  // and the new sign-in; the final banner and the deleted and kept lists are gone (rule d: T080's
  // lines of before are now refused here).
  it('says in two lines that the account closes now and is erased after the grace, then asks the word (R1 T206)', async () => {
    await inBothDirections(withAccount(), (_rendered, direction) => {
      // The title and the danger button say the same words.
      expect(screen.getAllByText(said(direction, 'account.delete.title'))).toHaveLength(2);
      // 002:T234: the erase day is the server's (`account.deletionCheck`), in the account's zone.
      const locale = direction === 'rtl' ? 'ar' : 'en';
      const date = formatFullDate(ERASES_AT, me.timezone, locale);
      expect(
        screen.getByText(translate(locale, 'account.delete.grace.closesOn', { date })),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.delete.grace.cancelBeforeDay'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.delete.grace.reauthHint'))).toBeTruthy();
      for (const gone of [
        'account.delete.honest.final',
        'account.delete.deleted',
        'account.delete.deletedItems.personal',
        'account.delete.kept',
        'account.delete.honest.kept',
        'account.delete.irreversible',
        'account.delete.deletedItems.chats',
        'account.delete.keptItems.ijazahs',
        'account.delete.keptItems.records',
      ] as const) {
        expect(screen.queryByText(said(direction, gone))).toBeNull();
      }
      expect(screen.queryByText(/ستُلغى جلساتك|sessions will be cancelled/)).toBeNull();
    });
  });

  it('keeps the button disabled until the word is typed, in either language', async () => {
    await inBothDirections(withAccount(), async (_rendered, direction) => {
      expect(submit(direction).props.accessibilityState).toMatchObject({ disabled: true });
      await typeWord('حذ', direction);
      expect(submit(direction).props.accessibilityState).toMatchObject({ disabled: true });
      await typeWord(' حذف ', direction);
      expect(submit(direction).props.accessibilityState).toMatchObject({ disabled: false });
      await typeWord('delete', direction);
      expect(submit(direction).props.accessibilityState).toMatchObject({ disabled: false });
      await typeWord('DELETE', direction);
      expect(submit(direction).props.accessibilityState).toMatchObject({ disabled: false });
    });
  });

  // 002:T234: no «إلغاء» on the page (frame st119: the danger button alone); the back arrow leaves.
  it('draws no «إلغاء» on the page, and leaves by the back arrow (002:T234)', async () => {
    await renderIn('rtl', withAccount()());
    expect(screen.queryByRole('button', { name: ar('account.delete.cancel') })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: ar('common.a11y.back') }));
    expect(mockNavigate).toHaveBeenCalledWith('back');
  });
});

// 002:T234 (frames st119, st121): the page reads `account.deletionCheck` before any typing. No
// refusal: the erase day the server gave, in the account's zone, and the kept-data line with the
// privacy policy's link. A refusal: the page blocked, with the count, «تواصل مع الدعم» and «رجوع».
describe('the deletion page as drawn (002:T234)', () => {
  it('names the erase day the server gave, says to sign in before that day, and links the privacy policy', async () => {
    await inBothDirections(withAccount(), async (_rendered, direction) => {
      const locale = direction === 'rtl' ? 'ar' : 'en';
      const date = formatFullDate(ERASES_AT, me.timezone, locale);
      expect(
        await screen.findByText(translate(locale, 'account.delete.grace.closesOn', { date })),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.delete.grace.cancelBeforeDay'))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'account.delete.grace.closes'))).toBeNull();
      expect(screen.getByRole('link', { name: said(direction, 'account.privacy') })).toBeTruthy();
      expect(screen.getByLabelText(said(direction, 'account.delete.confirmLabel'))).toBeTruthy();
    });
    await renderIn('rtl', withAccount()());
    await fireEvent.press(screen.getByRole('link', { name: ar('account.privacy') }));
    expect(mockNavigate).toHaveBeenCalledWith('/privacy');
  });

  it('blocks the page before any typing when the student has two ongoing enrollments', async () => {
    const check: DeletionCheckOutput = {
      refusal: { cause: 'active_enrollments', count: 2 },
      erasesAt: ERASES_AT,
    };
    await inBothDirections(withAccount(me, check), async (_rendered, direction) => {
      const locale = direction === 'rtl' ? 'ar' : 'en';
      expect(
        await screen.findByRole('header', { name: said(direction, 'account.delete.blocked.title') }),
      ).toBeTruthy();
      expect(
        screen.getByText(translate(locale, 'account.delete.blocked.activeEnrollments', { count: 2 })),
      ).toBeTruthy();
      expect(
        screen.getByText(
          translate(locale, 'account.delete.blocked.activeEnrollmentsHint', { count: 2 }),
        ),
      ).toBeTruthy();
      expect(screen.queryByLabelText(said(direction, 'account.delete.confirmLabel'))).toBeNull();
      expect(
        screen.queryByRole('button', { name: said(direction, 'account.delete.submit') }),
      ).toBeNull();
    });
    expect(translate('ar', 'account.delete.blocked.activeEnrollments', { count: 2 })).toBe(
      'لديك اشتراكان جاريان.',
    );
    await renderIn('rtl', withAccount(me, check)());
    await fireEvent.press(
      screen.getByRole('button', { name: ar('account.restricted.contactSupport') }),
    );
    await waitFor(() => expect(mockOpen).toHaveBeenCalledWith('mailto:support@ijazah.test'));
    // «رجوع» names the back arrow too; the footer's is the last.
    await fireEvent.press(screen.getAllByRole('button', { name: ar('common.action.back') }).at(-1)!);
    expect(mockNavigate).toHaveBeenCalledWith('back');
    expect(mockApi.api.account.delete.mutate).not.toHaveBeenCalled();
  });

  it('keeps the undated lines and the word when the pre-check fails (an older server)', async () => {
    mockApi.api.account.deletionCheck.query.mockRejectedValue(apiError('NOT_FOUND'));
    await renderIn('rtl', withAccount(me, null)());
    expect(await screen.findByText(ar('account.delete.grace.closes'))).toBeTruthy();
    expect(screen.getByText(ar('account.delete.grace.cancelBefore'))).toBeTruthy();
    expect(screen.getByLabelText(ar('account.delete.confirmLabel'))).toBeTruthy();
  });
});

describe('DeleteAccountSheet', () => {
  // R1 T206: the sheet says the account closes now and the deletion can be cancelled meanwhile.
  it('asks once more, saying the account closes now until the grace ends, with the button of the account’s method', async () => {
    await renderIn('rtl', withAccount()());
    await typeWord('حذف');
    await fireEvent.press(submit());
    expect(await screen.findByText(ar('account.delete.grace.sheetTitle'))).toBeTruthy();
    expect(screen.getByText(ar('account.delete.grace.sheetText'))).toBeTruthy();
    expect(screen.queryByText(ar('account.delete.honest.sheetText'))).toBeNull();
    expect(screen.queryByText(ar('account.delete.sheet.text'))).toBeNull();
    expect(
      screen.getByRole('button', { name: ar('account.delete.sheet.confirmGoogle') }),
    ).toBeTruthy();
    expect(mockApi.api.account.delete.mutate).not.toHaveBeenCalled();
  });

  it('proves a Google account by a fresh token over a minted nonce, deletes, and signs the device out', async () => {
    await renderIn('rtl', withAccount()());
    await confirmWith('account.delete.sheet.confirmGoogle');
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    expect(mockIdentity).toHaveBeenCalledWith('google', 'nonce-1');
    // With a body: tRPC 11.19's server cannot read a mutation sent without one (T099).
    expect(mockApi.api.auth.providerNonce.mutate).toHaveBeenCalledWith({});
    expect(mockApi.api.account.delete.mutate).toHaveBeenCalledWith({
      confirmation: 'حذف',
      reauth: { kind: 'provider', identityToken: 'id-token-1', nonce: 'nonce-1' },
      idempotencyKey: 'deletion-key-1',
    });
    expect(mockApi.sessions.current()).toBeNull();
    // The server has revoked every session: nothing is sent after the deletion.
    expect(mockApi.api.auth.signOut.mutate).not.toHaveBeenCalled();
  });

  it('signs the device out of the sign-in provider once deleted, as sign-out does (B50 T148)', async () => {
    await renderIn('rtl', withAccount()());
    await confirmWith('account.delete.sheet.confirmGoogle');
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    await waitFor(() => expect(mockSignOutProviders).toHaveBeenCalledTimes(1));
  });

  it('proves an Apple account through Apple, and sends the English word as the contract spells it', async () => {
    await renderIn('ltr', withAccount({ ...me, signInMethod: 'apple' })());
    await typeWord('delete', 'ltr');
    await fireEvent.press(submit('ltr'));
    await fireEvent.press(
      await screen.findByRole('button', { name: said('ltr', 'account.delete.sheet.confirmApple') }),
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    expect(mockIdentity).toHaveBeenCalledWith('apple', 'nonce-1');
    expect(mockApi.api.account.delete.mutate).toHaveBeenCalledWith({
      confirmation: 'DELETE',
      reauth: { kind: 'provider', identityToken: 'id-token-1', nonce: 'nonce-1' },
      idempotencyKey: 'deletion-key-1',
    });
  });

  it('proves an email account by its password, the button waiting for one', async () => {
    await renderIn('rtl', withAccount({ ...me, signInMethod: 'email' })());
    await typeWord('حذف');
    await fireEvent.press(submit());
    const confirm = await screen.findByRole('button', {
      name: ar('account.delete.sheet.confirmEmail'),
    });
    expect(confirm.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.password')), 'a long secret');
    await fireEvent.press(
      screen.getByRole('button', { name: ar('account.delete.sheet.confirmEmail') }),
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    expect(mockApi.api.auth.providerNonce.mutate).not.toHaveBeenCalled();
    expect(mockApi.api.account.delete.mutate).toHaveBeenCalledWith({
      confirmation: 'حذف',
      reauth: { kind: 'password', password: 'a long secret' },
      idempotencyKey: 'deletion-key-1',
    });
    expect(mockApi.sessions.current()).toBeNull();
  });

  it('does nothing when the person closes the provider’s sheet', async () => {
    mockIdentity.mockResolvedValue(null);
    await renderIn('rtl', withAccount()());
    await confirmWith('account.delete.sheet.confirmGoogle');
    await waitFor(() => expect(mockIdentity).toHaveBeenCalled());
    expect(mockApi.api.account.delete.mutate).not.toHaveBeenCalled();
    expect(getSession()).toEqual({ kind: 'signed-in', landing: 'student_home' });
    expect(screen.getByText(ar('account.delete.grace.sheetTitle'))).toBeTruthy();
  });

  it('says a wrong password in place and keeps the session; the next attempt has its own key', async () => {
    mockApi.api.account.delete.mutate.mockRejectedValueOnce(apiError('SIGN_IN_FAILED'));
    await renderIn('rtl', withAccount({ ...me, signInMethod: 'email' })());
    await typeWord('حذف');
    await fireEvent.press(submit());
    await fireEvent.changeText(
      await screen.findByLabelText(ar('auth.field.password')),
      'not the secret',
    );
    await fireEvent.press(
      screen.getByRole('button', { name: ar('account.delete.sheet.confirmEmail') }),
    );
    expect(await screen.findByText(ar('account.delete.sheet.passwordFailed'))).toBeTruthy();
    expect(getSession()).toEqual({ kind: 'signed-in', landing: 'student_home' });
    expect(mockApi.sessions.current()).toEqual(tokens);
    await fireEvent.changeText(screen.getByLabelText(ar('auth.field.password')), 'a long secret');
    await fireEvent.press(
      screen.getByRole('button', { name: ar('account.delete.sheet.confirmEmail') }),
    );
    await waitFor(() => expect(getSession()).toEqual({ kind: 'signed-out' }));
    expect(
      mockApi.api.account.delete.mutate.mock.calls.map(
        ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
      ),
    ).toEqual(['deletion-key-1', 'deletion-key-2']);
  });

  it('says a provider proof of another identity in place', async () => {
    mockApi.api.account.delete.mutate.mockRejectedValueOnce(apiError('SIGN_IN_FAILED'));
    await renderIn('rtl', withAccount()());
    await confirmWith('account.delete.sheet.confirmGoogle');
    expect(await screen.findByText(ar('account.delete.sheet.providerFailed'))).toBeTruthy();
    expect(getSession()).toEqual({ kind: 'signed-in', landing: 'student_home' });
  });

  // T080 of specs/004-sessions (FR-511; SRS FR-AUTH-14 as amended): a deletion refused for an
  // ongoing enrollment says the line's sentence, naming no count, with the support link in place of
  // the confirm button; nothing else changes and the device stays signed in.
  it.each(['rtl', 'ltr'] as const)(
    'says an ongoing enrollment’s refusal with the support link in place of the confirm button (%s)',
    async (direction) => {
      mockApi.api.account.delete.mutate.mockRejectedValueOnce(
        apiError('CONFLICT', [{ path: 'cause', code: 'active_enrollments' }]),
      );
      await renderIn(direction, withAccount()());
      await typeWord(direction === 'rtl' ? 'حذف' : 'delete', direction);
      await fireEvent.press(submit(direction));
      const confirm = said(direction, 'account.delete.sheet.confirmGoogle');
      await fireEvent.press(await screen.findByRole('button', { name: confirm }));
      expect(
        await screen.findByText(said(direction, 'account.delete.refused.activeEnrollments')),
      ).toBeTruthy();
      expect(screen.queryByRole('button', { name: confirm })).toBeNull();
      expect(screen.queryByText(said(direction, 'common.state.actionError'))).toBeNull();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'account.restricted.contactSupport') }),
      );
      await waitFor(() => expect(mockOpen).toHaveBeenCalledWith('mailto:support@ijazah.test'));
      expect(getSession()).toEqual({ kind: 'signed-in', landing: 'student_home' });
      expect(mockApi.sessions.current()).toEqual(tokens);
    },
  );

  it('keeps the confirm button for a conflict of another cause, said with the generic sentence (T080)', async () => {
    mockApi.api.account.delete.mutate.mockRejectedValueOnce(apiError('CONFLICT'));
    await renderIn('rtl', withAccount()());
    await confirmWith('account.delete.sheet.confirmGoogle');
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(screen.queryByText(ar('account.delete.refused.activeEnrollments'))).toBeNull();
    expect(
      screen.getByRole('button', { name: ar('account.delete.sheet.confirmGoogle') }),
    ).toBeTruthy();
  });

  it('says any other failure with the generic sentence', async () => {
    mockApi.api.account.delete.mutate.mockRejectedValueOnce(apiError('INTERNAL'));
    await renderIn('rtl', withAccount()());
    await confirmWith('account.delete.sheet.confirmGoogle');
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(getSession()).toEqual({ kind: 'signed-in', landing: 'student_home' });
  });
});
