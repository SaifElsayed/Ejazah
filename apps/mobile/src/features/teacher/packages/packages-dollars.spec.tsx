// 006:T058 (FR-804, FR-704a; SRS DEC-148): the teacher's dollar prices on his phone, at ADR 0031's
// worked rates (50 EGP and 3.75 SAR to the dollar, a 70 % share). Each price typed is in dollars, with
// its equivalent in the currency of the teacher's own country and what a session brings him in pounds:
// one line for every student, and one for each country whose discount he shares. A package of before
// the dollars says so on its card and opens with its prices empty. The sentences are the owner's, read
// here as written.
import type { PackagePricing, TeacherPackage, TeacherProgrammePackage } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { renderIn } from '../../../design/primitives/__tests__/harness';
import { translate } from '../../../i18n';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { PackageEditor, Packages } from './index';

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
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'package-key-0193a6f0-2' }));

const dollars: TeacherProgrammePackage = {
  id: '0193a6f0-0000-7000-8000-0000000000d1',
  subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'القرآن', nameEn: 'Quran' },
  track: 'recitation',
  isProgramme: true,
  usdPrices: { m30_usd_cents: 400, m45_usd_cents: 500, m60_usd_cents: 650 },
  prices: { m30_piasters: 20_000, m45_piasters: 25_000, m60_piasters: 32_500 },
  isActive: true,
  activeEnrollmentCount: 0,
  frozen: false,
};
const { usdPrices: _usd, ...before } = dollars;
/** One of before the dollars: inactive, its EGP prices alone. */
const old: TeacherPackage = {
  ...before,
  id: '0193a6f0-0000-7000-8000-0000000000d2',
  isActive: false,
};

const EGYPT: PackagePricing = {
  egp_rate_e8: 5_000_000_000,
  own: { currency: 'EGP', rate_e8: 5_000_000_000 },
  sharedDiscounts: [{ countryCode: 'EG', percent: 50 }],
};
const SAUDI: PackagePricing = { ...EGYPT, own: { currency: 'SAR', rate_e8: 375_000_000 } };

const ar = (key: Parameters<typeof translate>[1], values?: Parameters<typeof translate>[2]) =>
  translate('ar', key, values);
/** The text without the marks that set a value apart in a right-to-left sentence. */
const PLAIN = { normalizer: (text: string) => text.replace(/[⁦-⁩]/g, '').trim() };
const linesOf = (minutes: number) => within(screen.getByTestId(`length-price-${minutes}`));
const field = (minutes: number) =>
  screen.getByLabelText(ar('programme.teacher.package.price', { minutes }));
const saveButton = () => screen.getByRole('button', { name: ar('teacher.packages.editor.save') });
const OLD_LINE = 'اكتب أسعار الباقة بالدولار لتظهر للطلاب من جديد';

let queries: QueryClient;
const draw = (ui: 'editor' | 'tab') =>
  renderIn(
    'rtl',
    <QueryClientProvider client={queries}>
      {ui === 'editor' ? <PackageEditor /> : <Packages />}
    </QueryClientProvider>,
  );
const listed = (packages: readonly TeacherPackage[], pricing?: PackagePricing) =>
  mockApi.api.teacher.packages.list.query.mockResolvedValue({
    published: true,
    packages: [...packages],
    ...(pricing === undefined ? {} : { pricing }),
  });

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.teacher.packages.averagePrice.query.mockResolvedValue({});
  mockApi.api.teacher.packages.update.mutate.mockResolvedValue(dollars);
  mockNavigate.mockReset();
  mockParams = { id: dollars.id };
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe('a price typed in dollars (FR-804)', () => {
  it('shows $5 as «≈ 250 ج.م» in Egypt, its share 175 and 87.50 from a student in Egypt, whose discount is shared', async () => {
    listed([dollars], EGYPT);
    await draw('editor');
    expect(await screen.findByText('السعر بالدولار')).toBeTruthy();
    expect(field(45).props.value).toBe('5');
    expect(field(60).props.value).toBe('6.50');
    const lines = linesOf(45);
    expect(lines.getByText('≈ 250 ج.م بسعر اليوم', PLAIN)).toBeTruthy();
    expect(await lines.findByText('نصيبك من الحلقة: نحو 175 جنيه', PLAIN)).toBeTruthy();
    expect(lines.getByText('من طالب في مصر: نحو 87.50 جنيه', PLAIN)).toBeTruthy();
  });

  it('shows it as «≈ 18.75 ر.س» in Saudi Arabia, the share still in pounds', async () => {
    listed([dollars], SAUDI);
    await draw('editor');
    await screen.findByTestId('length-price-45');
    expect(linesOf(45).getByText('≈ 18.75 ر.س بسعر اليوم', PLAIN)).toBeTruthy();
    expect(await linesOf(45).findByText('نصيبك من الحلقة: نحو 175 جنيه', PLAIN)).toBeTruthy();
  });

  it('shows the one share line alone while no discount is shared', async () => {
    listed([dollars], { ...EGYPT, sharedDiscounts: [] });
    await draw('editor');
    await screen.findByTestId('length-price-45');
    expect(await linesOf(45).findByText('نصيبك من الحلقة: نحو 175 جنيه', PLAIN)).toBeTruthy();
    expect(screen.queryByText(/من طالب في/)).toBeNull();
  });

  it('follows what is typed, an Arabic keyboard’s digits too', async () => {
    listed([dollars], EGYPT);
    await draw('editor');
    await screen.findByTestId('length-price-30');
    await fireEvent.changeText(field(30), '٥');
    expect(linesOf(30).getByText('≈ 250 ج.م بسعر اليوم', PLAIN)).toBeTruthy();
  });

  it('draws no equivalent and no share while the pound has no rate', async () => {
    listed([old]);
    mockParams = { id: old.id };
    await draw('editor');
    await screen.findByTestId('length-price-45');
    await fireEvent.changeText(field(45), '5');
    expect(screen.queryByText(/≈|نصيبك/)).toBeNull();
  });

  it('refuses $5.005 and 0 under the field, and sends whole cents', async () => {
    listed([dollars], EGYPT);
    await draw('editor');
    await screen.findByTestId('length-price-45');
    for (const wrong of ['5.005', '0']) {
      await fireEvent.changeText(field(45), wrong);
      expect(
        linesOf(45).getByText(
          'اكتب سعرًا بالدولار أكبر من صفر، وبرقمين على الأكثر بعد العلامة العشرية.',
        ),
      ).toBeTruthy();
      expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    }
    // PR #176 r1 Minor 6: the most is 100 dollars.
    await fireEvent.changeText(field(45), '100.01');
    expect(linesOf(45).getByText('أقصى سعر للحلقة 100 دولار.', PLAIN)).toBeTruthy();
    expect(linesOf(45).queryByText(/≈|نصيبك/)).toBeNull();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(field(45), '100');
    expect(linesOf(45).queryByText(/أقصى سعر/)).toBeNull();
    expect(saveButton().props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.changeText(field(45), '5.25');
    await fireEvent.press(saveButton());
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith({
        packageId: dollars.id,
        usdPrices: { m30_usd_cents: 400, m45_usd_cents: 525, m60_usd_cents: 650 },
      }),
    );
  });

  it('shows the other teachers’ average in dollars with its equivalent (FR-704a)', async () => {
    listed([dollars], SAUDI);
    mockApi.api.teacher.packages.averagePrice.query.mockResolvedValue({
      averagePerSession_usd_cents: 500,
      averageEquivalent: { currency: 'SAR', amount_minor: 1_875 },
      averagePerSession_piasters: 25_000,
    });
    await draw('editor');
    await screen.findByTestId('length-price-45');
    expect(
      await linesOf(45).findByText('متوسط الشيوخ 5 دولار، أي نحو 18.75 ر.س', PLAIN),
    ).toBeTruthy();
  });
});

describe('a package on the tab (FR-804)', () => {
  it('shows its three prices in dollars', async () => {
    listed([dollars], EGYPT);
    await draw('tab');
    for (const price of ['4 دولار', '5 دولار', '6.50 دولار']) {
      expect(await screen.findByText(price, PLAIN)).toBeTruthy();
    }
    expect(screen.queryByText(/ج\.م/)).toBeNull();
  });
});

describe('a package of before the dollars (FR-804)', () => {
  it('says to type its prices in dollars, shows no price, and cannot be shown to students from its menu', async () => {
    listed([old], EGYPT);
    await draw('tab');
    expect(await screen.findByText(OLD_LINE)).toBeTruthy();
    expect(screen.queryByText(/ج\.م|دولار$/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /خيارات|الباقة/ }));
    const show = await screen.findByRole('menuitem', { name: ar('teacher.packages.activate') });
    expect(show.props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('opens with its prices empty, and saving them makes it active again', async () => {
    listed([old], EGYPT);
    mockParams = { id: old.id };
    await draw('editor');
    expect(await screen.findByText(OLD_LINE)).toBeTruthy();
    for (const [minutes, text] of [
      [30, '4'],
      [45, '5'],
      [60, '6'],
    ] as const) {
      expect(field(minutes).props.value).toBe('');
      await fireEvent.changeText(field(minutes), text);
    }
    await fireEvent.press(saveButton());
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith({
        packageId: old.id,
        usdPrices: { m30_usd_cents: 400, m45_usd_cents: 500, m60_usd_cents: 600 },
        isActive: true,
      }),
    );
  });

  it('keeps it hidden on saving while its track’s creation is off, and says the line of a race', async () => {
    listed([old], EGYPT);
    mockParams = { id: old.id };
    const config = await mockApi.value.client.publicConfig();
    mockApi.value.client.publicConfig.mockResolvedValue({
      ...config,
      packageCreation: { ijazah: true, recitation: false },
    });
    mockApi.api.teacher.packages.update.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'isActive', code: 'package_creation_off' }]),
    );
    await draw('editor');
    await screen.findByTestId('length-price-45');
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalledTimes(2));
    for (const minutes of [30, 45, 60]) await fireEvent.changeText(field(minutes), '5');
    await fireEvent.press(saveButton());
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith({
        packageId: old.id,
        usdPrices: { m30_usd_cents: 500, m45_usd_cents: 500, m60_usd_cents: 500 },
      }),
    );
    expect(await screen.findByText(ar('teacher.packages.creationOff.recitation'))).toBeTruthy();
  });
});
