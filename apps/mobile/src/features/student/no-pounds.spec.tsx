// 006:T075 (T067's app side; the owner's decision of 2026-12-16): no pounds to a student outside
// Egypt. Where the server answers no price in the student's own currency, the price is not drawn,
// never the pounds the published `_piasters` fields carry: the checkout's summary, the card on
// discovery, a package of the shape before and a programme package on the profile. A price answered
// in pounds (Egypt) is drawn as before. The programme's panel and the next month's section: their
// own specs (`programme/panel.spec.tsx`, `enrollments/next-month-frame.spec.tsx`).
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type {
  CheckoutSummary,
  DiscoveryCard,
  DiscoveryFixedPackage,
  DiscoveryProgrammePackage,
} from '@ijazah/contracts';
import { render, screen } from '@testing-library/react-native';

import { setLocale, translate } from '../../i18n';
import { formatMoney } from '../../lib/formatters';
import { summaryPrice } from './checkout/price';
import { ProfilePackage } from './discovery/components/ProfilePackage';
import { TeacherCard } from './discovery/components/TeacherCard';
import { ProgrammePackage } from './programme/components/ProgrammePackage';

// The free allowance is read for a programme package; none here.
jest.mock('./booking/api', () => ({ useFreeStatus: () => ({ data: undefined }) }));
// 002:T235: the card titles the teacher by the account's gender; no account read here, so no title.
jest.mock('../../lib/account', () => ({
  ...jest.requireActual<object>('../../lib/account'),
  useMe: () => ({ data: undefined }),
}));

const POUND = /ج\.م|EGP/;
const drawn = () => JSON.stringify(screen.toJSON());

const QURAN = {
  id: '0193a6f0-0000-7000-8000-0000000000a1',
  nameAr: 'حفظ القرآن',
  nameEn: 'Quran memorization',
};

const summary: CheckoutSummary = {
  teacher: { teacherId: '0193a6f0-0000-7000-8000-0000000000c1', displayName: 'أمينة' },
  subject: QURAN,
  track: 'recitation',
  sessionCount: 1,
  sessionDurationMinutes: 30,
  price_piasters: 50_000,
};

const card: DiscoveryCard = {
  teacherId: '0193a6f0-0000-7000-8000-0000000000c1',
  displayName: 'أمينة',
  subjects: [QURAN],
  tracks: ['recitation'],
  riwayat: [],
  bioExcerpt: 'أدرّس الحفظ',
  reviewCount: 0,
  lowestPerSession_piasters: 15_000,
};

const fixed: DiscoveryFixedPackage = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b1',
  subject: QURAN,
  track: 'recitation',
  sessionCount: 8,
  sessionDurationMinutes: 30,
  price_piasters: 120_000,
  perSession_piasters: 15_000,
};

const programme: DiscoveryProgrammePackage = {
  packageId: '0193a6f0-0000-7000-8000-0000000000b9',
  subject: QURAN,
  track: 'recitation',
  isProgramme: true,
  prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
  priceRange: { lowest_piasters: 15_000, highest_piasters: 25_000 },
  assessmentPrice_piasters: 50_000,
};

const riyals = (minor: number) => ({ price: { currency: 'SAR' as const, amount_minor: minor } });
const pounds = (minor: number) => ({ price: { currency: 'EGP' as const, amount_minor: minor } });

beforeEach(() => setLocale('ar'));

describe('the checkout summary’s price (006:T075)', () => {
  it('draws none where the summary has no price in the student’s currency', async () => {
    expect(summaryPrice(summary, 'ar')).toBeNull();
    expect(summaryPrice(summary, 'en')).toBeNull();
  });

  it('draws the student’s own currency, and Egypt’s pounds as before', async () => {
    expect(summaryPrice({ ...summary, price: riyals(3_000).price }, 'ar')).not.toMatch(POUND);
    expect(summaryPrice({ ...summary, price: pounds(50_000).price }, 'ar')).toMatch(/ج\.م/);
  });
});

describe('discovery’s card (006:T075)', () => {
  it('draws no price where the cheapest is not answered in the student’s currency', async () => {
    await render(<TeacherCard card={card} zone="Asia/Riyadh" onPress={() => undefined} />);
    expect(drawn()).not.toMatch(POUND);
    expect(screen.queryByText(/^من /)).toBeNull();
  });

  it('draws a Saudi student’s riyals, and an Egyptian’s pounds as before', async () => {
    await render(
      <TeacherCard
        card={{ ...card, lowestPerSession: riyals(3_000) }}
        zone="Asia/Riyadh"
        onPress={() => undefined}
      />,
    );
    expect(drawn()).toMatch(/ر\.س/);
    expect(drawn()).not.toMatch(POUND);
    await screen.unmount();
    await render(
      <TeacherCard
        card={{ ...card, lowestPerSession: pounds(15_000) }}
        zone="Africa/Cairo"
        onPress={() => undefined}
      />,
    );
    expect(drawn()).toMatch(/ج\.م/);
  });
});

describe('the profile’s packages (006:T075)', () => {
  it('draws no price on a package of the shape before, priced in pounds alone', async () => {
    await render(<ProfilePackage item={fixed} selected={false} onPress={() => undefined} />);
    expect(drawn()).not.toMatch(POUND);
  });

  // The integration's word (2026-12-18): Egypt's package of the shape before, priced as served.
  it('draws Egypt’s package of the shape before at its price and a session’s, as served', async () => {
    const priced = { ...fixed, price: pounds(120_000), perSession: pounds(15_000) };
    await render(<ProfilePackage item={priced} selected={false} onPress={() => undefined} />);
    expect(screen.getByText(formatMoney(pounds(120_000).price, 'ar'))).toBeTruthy();
    expect(
      screen.getByText(
        translate('ar', 'student.teacherProfile.pricePerSession', {
          price: formatMoney(pounds(15_000).price, 'ar'),
        }),
      ),
    ).toBeTruthy();
  });

  it('draws no range or fee on a programme package with none in the student’s currency', async () => {
    await render(<ProgrammePackage item={programme} selected={false} onPress={() => undefined} />);
    expect(drawn()).not.toMatch(POUND);
  });

  it('draws a Saudi student’s riyals, and an Egyptian’s pounds as before', async () => {
    const inRiyals = {
      ...programme,
      sessionPriceRange: { lowest: riyals(3_000), highest: riyals(5_000) },
      assessmentPrice: riyals(10_000),
    };
    await render(<ProgrammePackage item={inRiyals} selected={false} onPress={() => undefined} />);
    expect(drawn()).toMatch(/ر\.س/);
    expect(drawn()).not.toMatch(POUND);
    await screen.unmount();
    const inPounds = {
      ...programme,
      sessionPriceRange: { lowest: pounds(15_000), highest: pounds(25_000) },
      assessmentPrice: pounds(50_000),
    };
    await render(<ProgrammePackage item={inPounds} selected={false} onPress={() => undefined} />);
    expect(drawn()).toMatch(/ج\.م/);
  });
});
