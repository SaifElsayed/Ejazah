// 006:T050, the display part (R2; the decision under T050, the owner's Q2 (أ) of 2026-12-13): the
// teacher's offer on the student's page, in Arabic and English. With the assessment paid
// (`assessmentPaid_piasters` > 0), «دفعت في التقييم − {المبلغ}» before the total, and the total after
// it is the checkout's rest (the offer's total less the assessment as paid, `checkout.service.ts:206`,
// `packages/money`'s `shareLeft`); no line with a free assessment (0) nor an unknown one (null), the
// total as served. On a recitation offer (`monthCount` null) only, «هذا الشهر الأول، ويتجدد كل شهر
// بسعره وقتها.».
import type { EnrollmentProgramme, ProgrammeGetOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters, shareLeft, toPlainNumber } from '@ijazah/money';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import { formatMoney } from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { quoteServed } from './__tests__/egypt-quote';
import { ProgrammePanel } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const PAY_BY = '2026-11-26T16:00:00.000Z';
const TOTAL = 1_000_000;
const FEE = 50_000;

const OFFER = {
  assessmentNotes: 'حافظ لعشرة أجزاء، وجاهز للإجازة بعد المراجعة',
  level: null,
  readiness: null,
  expectedLength: null,
  durationMinutes: 60,
  sessionCount: 40,
  total_piasters: TOTAL,
  sessionPrice_piasters: 25_000,
  offeredAt: '2026-11-23T16:00:00.000Z',
};

function offered(of: Partial<ProgrammeGetOutput> = {}): ProgrammeGetOutput {
  return {
    state: 'offered',
    offerDueAt: '2026-11-20T18:30:00.000Z',
    payBy: PAY_BY,
    offer: OFFER,
    plan: null,
    monthsPaid: 0,
    monthCount: 10,
    nextDueAt: null,
    paused: null,
    renewOpen: false,
    chargePending: false,
    payeePending: false,
    payBlocked: false,
    teacherUnavailable: false,
    card: null,
    stopRequestFrom: null,
    payReminderFrom: null,
    offerTerms: null,
    stopRequestOpen: false,
    ...of,
  } as ProgrammeGetOutput;
}

const marker: EnrollmentProgramme = { state: 'offered', payBy: PAY_BY, payReminderFrom: null };
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const pounds = (direction: Direction, amount: number) =>
  formatMoney({ currency: 'EGP', amount_minor: amount }, localeOf(direction));

let queries: QueryClient;
// 006:T075: the offer served as Egypt's is quoted, in pounds (`__tests__/egypt-quote.ts`).
const ui = () => {
  quoteServed(mockApi.api.programme.get.query);
  return (
    <QueryClientProvider client={queries}>
      <ProgrammePanel
        track="ijazah_track"
        enrollmentId={ENROLLMENT_ID}
        programme={marker}
        zone={CAIRO}
      />
    </QueryClientProvider>
  );
};

beforeEach(() => {
  mockApi = fakeApi();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('the offer’s «دفعت في التقييم» line (006:T050, R2)', () => {
  it('says what the assessment paid before the total, and the total after it is the checkout’s rest', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(offered({ assessmentPaid_piasters: FEE }));
    const rest_piasters = shareLeft(piasters(TOTAL), [], piasters(FEE));
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'programme.student.offer.assessmentPaid')),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'programme.student.offer.assessmentPaidValue', {
            amount: pounds(direction, FEE),
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(pounds(direction, toPlainNumber(rest_piasters)))).toBeTruthy();
      expect(screen.queryByText(pounds(direction, TOTAL))).toBeNull();
    });
  });

  it('draws no line with a free assessment, the total as served', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(offered({ assessmentPaid_piasters: 0 }));
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(pounds(direction, TOTAL))).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'programme.student.offer.assessmentPaid')),
      ).toBeNull();
    });
  });

  // 006:T075: unknown, the offer has no quote, so no total either, never its pounds.
  it('draws no line while what the assessment paid is unknown, nor a total', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(offered({ assessmentPaid_piasters: null }));
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'programme.student.offer.sessionCount')),
      ).toBeTruthy();
      expect(screen.queryByText(/ج\.م|Egyptian pounds/)).toBeNull();
      expect(
        screen.queryByText(said(direction, 'programme.student.offer.assessmentPaid')),
      ).toBeNull();
    });
  });
});

describe('the offer in the student’s own currency (006:T060, FR-808)', () => {
  const riyals = (halalas: number) => ({ currency: 'SAR' as const, amount_minor: halalas });
  const price = {
    unit: riyals(1_900),
    total: riyals(76_000),
    assessmentPaid: riyals(1_200),
    rest: riyals(74_800),
  };

  it('draws the session, what the assessment paid and the rest in it, and no pounds', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(
      offered({ assessmentPaid_piasters: FEE, offer: { ...offered().offer!, price } }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      const locale = localeOf(direction);
      expect(await screen.findByText(formatMoney(price.unit, locale))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'programme.student.offer.assessmentPaidValue', {
            amount: formatMoney(price.assessmentPaid, locale),
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(formatMoney(price.rest, locale))).toBeTruthy();
      expect(screen.queryByText(/ج\.م|EGP/)).toBeNull();
    });
  });

  it('pays with the total it shows, and says a changed price in place', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(
      offered({ assessmentPaid_piasters: FEE, offer: { ...offered().offer!, price } }),
    );
    mockApi.api.programme.pay.mutate.mockRejectedValue(apiError('SUMMARY_CHANGED'));
    await renderIn('rtl', ui());
    await fireEvent.press(
      await screen.findByText(
        said('rtl', 'programme.student.pay.amount', {
          amount: formatMoney(price.rest, 'ar'),
        }),
      ),
    );
    expect(await screen.findByText(said('rtl', 'student.checkout.summaryChanged'))).toBeTruthy();
    expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ plan: 'in_full', quotedTotal: price.total }),
    );
  });
});

describe('the recitation offer’s renewal line (006:T050, R2)', () => {
  it('says the first month renews at its price of the time, on a recitation offer', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(offered({ monthCount: null }));
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'programme.student.offer.recitationRenews')),
      ).toBeTruthy();
    });
  });

  it('says nothing of it on an ijazah offer', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(
      offered({ monthCount: 10, assessmentPaid_piasters: 0 }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(pounds(direction, TOTAL))).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'programme.student.offer.recitationRenews')),
      ).toBeNull();
    });
  });
});
