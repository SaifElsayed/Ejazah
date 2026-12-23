// R2 T210 (SRS DEC-134; FR-202 as amended; frame «إعدادات الحساب»; the owner's Q1 (أ) of
// 2026-12-13): «إعدادات الحساب», which both account tabs open. It holds what moved from the profile
// and the tab: «طريقة الدخول», one row for each way the account signs in (`account.me`'s
// `signInMethods`, falling back on `signInMethod` when an older server sends no list), the date of
// birth and the gender, read only, the note that support changes them, and «حذف الحساب» apart.
import type { MeOutput } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { setSession } from '../../../lib/session';
import { fakeApi } from '../__tests__/api-double';
import { AccountSettingsScreen, signInMethodsOf } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000003',
  role: 'student',
  displayName: 'يوسف أحمد',
  email: 'yousef@example.com',
  gender: 'male',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: 'Africa/Cairo',
  signInMethod: 'email',
  signInMethods: ['email', 'google'],
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
};

const said = (direction: 'rtl' | 'ltr', key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);
const ar = (key: MessageKey) => translate('ar', key);

const onLeave = jest.fn();
const onDelete = jest.fn();

function withAccount(account: MeOutput) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, account);
  mockApi.api.account.me.query.mockResolvedValue(account);
  return () => (
    <QueryClientProvider client={queries}>
      <AccountSettingsScreen onLeave={onLeave} onDelete={onDelete} />
    </QueryClientProvider>
  );
}

/** The rows labelled «طريقة الدخول». */
const methodRows = (direction: 'rtl' | 'ltr') =>
  screen.queryAllByText(said(direction, 'account.signInMethod'));

beforeEach(() => {
  mockApi = fakeApi();
  onLeave.mockReset();
  onDelete.mockReset();
  setSession({ kind: 'signed-in', landing: 'student_home' });
});

describe('«إعدادات الحساب» (R2 T210)', () => {
  it('draws two methods as two rows, the birth date, the gender, the note and the deletion', async () => {
    await inBothDirections(withAccount(me), (_rendered, direction) => {
      expect(
        screen.getByRole('header', { name: said(direction, 'account.settings.title') }),
      ).toBeTruthy();
      expect(methodRows(direction)).toHaveLength(2);
      expect(screen.getByText(said(direction, 'account.providers.email'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.providers.google'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.settings.birthDate'))).toBeTruthy();
      expect(
        screen.getByText(direction === 'rtl' ? '12 مارس 2004' : 'March 12, 2004'),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.gender'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.genders.male'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.settings.lockedNote'))).toBeTruthy();
      // Deep review 3, L7-10: support cannot change the birth date, so the line does not say it can.
      expect(said(direction, 'account.settings.lockedNote')).not.toMatch(/الميلاد|birth/);
      expect(
        screen.getByRole('button', { name: new RegExp(said(direction, 'account.deleteAccount')) }),
      ).toBeTruthy();
    });
  });

  it('draws one method as one row', async () => {
    await renderIn(
      'rtl',
      withAccount({ ...me, signInMethod: 'google', signInMethods: ['google'] })(),
    );
    expect(methodRows('rtl')).toHaveLength(1);
    expect(screen.getByText(ar('account.providers.google'))).toBeTruthy();
    expect(screen.queryByText(ar('account.providers.email'))).toBeNull();
  });

  it('falls back on signInMethod alone when an older server sends no list', async () => {
    const { signInMethods: _none, ...older } = me;
    await renderIn('rtl', withAccount({ ...older, signInMethod: 'apple' })());
    expect(methodRows('rtl')).toHaveLength(1);
    expect(screen.getByText(ar('account.providers.apple'))).toBeTruthy();
  });

  it('opens the deletion from «حذف الحساب», and goes back', async () => {
    await renderIn('rtl', withAccount(me)());
    await fireEvent.press(
      screen.getByRole('button', { name: new RegExp(ar('account.deleteAccount')) }),
    );
    expect(onDelete).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: ar('common.a11y.back') }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});

describe('signInMethodsOf (R2 T210)', () => {
  it('answers the list the server sends', () => {
    expect(signInMethodsOf({ signInMethod: 'email', signInMethods: ['email', 'google'] })).toEqual([
      'email',
      'google',
    ]);
  });

  it('falls back on signInMethod when no list, or an empty one, is sent', () => {
    expect(signInMethodsOf({ signInMethod: 'google' })).toEqual(['google']);
    expect(signInMethodsOf({ signInMethod: 'apple', signInMethods: [] })).toEqual(['apple']);
  });
});
