// 006:T065 (FR-804, FR-817; SRS DEC-149; ADR 0031 D2): a user's country on their record. None set: the
// section says whose country is used and offers to set one. One set: which, by whom, when and why, to
// change or to clear. Each act asks for its reason and says its refusal in place.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { inBothLocales, mutation, query, refusal, type Translate } from '../../test/app-harness';
import { renderPiece } from '../_shared/piece-harness';
import { PricingCountrySection } from './PricingCountrySection';

afterEach(() => setLocale('ar'));

const ar: Translate = (key, values) => translate('ar', key, values);
const USER = '0199d0a0-0000-7000-8000-0000000cb001';
const ADMIN = '0193a6f0-0000-7000-8000-0000000000f1';
const KEY: unknown = expect.stringMatching(/^[0-9a-f-]{36}$/);
const REASON = 'حساب المتجر من بلد آخر';

const given = {
  code: 'SA',
  adminId: ADMIN,
  adminName: 'سارة عادل',
  setAt: '2026-12-10T09:00:00.000Z',
  reason: 'يقيم في السعودية',
};

function fakeApi(country: typeof given | null) {
  const api = {
    pricingCountries: {
      list: query(),
      ofUser: query(),
      setForUser: mutation(),
      liftForUser: mutation(),
    },
  };
  const row = { enabled: true, refusal: null, lastChange: null };
  api.pricingCountries.list.query.mockResolvedValue({
    items: [
      { code: 'EG', currency: 'EGP', ...row },
      { code: 'SA', currency: 'SAR', ...row },
    ],
  });
  api.pricingCountries.ofUser.query.mockResolvedValue({ userId: USER, country });
  api.pricingCountries.setForUser.mutate.mockResolvedValue(undefined);
  api.pricingCountries.liftForUser.mutate.mockResolvedValue(undefined);
  return api;
}

function open(country: typeof given | null, api = fakeApi(country)) {
  return { ...renderPiece(() => <PricingCountrySection userId={USER} />, api), api };
}

async function dialog(title: string) {
  const heading = await screen.findByRole('heading', { level: 2, name: title });
  return within(heading.closest('section.dialog') as HTMLElement);
}

const words = (name: string) => ar(`admin.users.pricingCountry.${name}` as MessageKey);

describe('006:T065 a user’s country', () => {
  it('none set: says whose country is used, explains itself and offers to set one', async () => {
    await inBothLocales(
      () => open(null),
      async (t) => {
        expect(await screen.findByText(t('admin.users.pricingCountry.none'))).toBeTruthy();
        expect(
          screen.getByRole('button', { name: t('admin.users.pricingCountry.set.action') }),
        ).toBeTruthy();
        expect(
          screen.queryByRole('button', { name: t('admin.users.pricingCountry.lift.action') }),
        ).toBeNull();
        fireEvent.click(
          screen.getByRole('button', {
            name: t('admin.settings.explainButton.a11y', {
              setting: t('admin.users.pricingCountry.title'),
            }),
          }),
        );
        const [first] = t('admin.users.pricingCountry.explain').split('\n');
        expect(await screen.findByText(first as string, { exact: false })).toBeTruthy();
      },
    );
  });

  it('one set: which, by whom and why', async () => {
    await inBothLocales(
      () => open(given),
      async (t) => {
        expect(await screen.findByText(t('admin.pricing.countryNames.SA'))).toBeTruthy();
        expect(screen.getByText(/سارة عادل/)).toBeTruthy();
        expect(screen.getByText(given.reason)).toBeTruthy();
        expect(
          screen.getByRole('button', { name: t('admin.users.pricingCountry.set.change') }),
        ).toBeTruthy();
      },
    );
  });

  it('sets one, not before a country is chosen and a reason written, then reads it again', async () => {
    const { api } = open(null);
    fireEvent.click(await screen.findByRole('button', { name: words('set.action') }));
    const box = await dialog(words('set.title'));
    const confirm = box.getByRole<HTMLButtonElement>('button', { name: words('set.confirm') });
    fireEvent.change(box.getByLabelText(words('reason')), { target: { value: REASON } });
    expect(confirm.disabled).toBe(true);
    fireEvent.click(await box.findByRole('radio', { name: ar('admin.pricing.countryNames.SA') }));
    fireEvent.click(confirm);
    await waitFor(() => expect(api.pricingCountries.ofUser.query).toHaveBeenCalledTimes(2));
    expect(api.pricingCountries.setForUser.mutate).toHaveBeenCalledExactlyOnceWith({
      targetUserId: USER,
      code: 'SA',
      reason: REASON,
      idempotencyKey: KEY,
    });
  });

  it('clears one with a reason, and says in place that another administrator was first', async () => {
    const api = fakeApi(given);
    api.pricingCountries.liftForUser.mutate.mockRejectedValue(
      refusal('CONFLICT', [{ path: 'cause', code: 'user_country_not_set' }]),
    );
    open(given, api);
    fireEvent.click(await screen.findByRole('button', { name: words('lift.action') }));
    const box = await dialog(words('lift.title'));
    fireEvent.change(box.getByLabelText(words('reason')), { target: { value: REASON } });
    fireEvent.click(box.getByRole('button', { name: words('lift.confirm') }));
    expect(await box.findByText(words('refused.user_country_not_set'))).toBeTruthy();
    expect(api.pricingCountries.liftForUser.mutate).toHaveBeenCalledExactlyOnceWith({
      targetUserId: USER,
      reason: REASON,
      idempotencyKey: KEY,
    });
  });
});
