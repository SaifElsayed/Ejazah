// 006:T048 (R4; SRS DEC-139; FR-799): the frame «عرض الشيخ: الموعد امتدّ إلى ساعة», in Arabic and English,
// from `programme.get`'s `offer.times`: each weekly time with its new end where it stretched, the line
// saying so, and the price of that length, whose total is what the checkout charges. Nothing is added
// where no time stretched, nor from a server that sends no times.
// 006:T049 (FR-795, FR-801): the offer without its «ملاحظات التقييم» while the administration hides them.
import type { MeOutput, ProgrammeGetOutput, ProgrammeOffer } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters, programmeOfferAmounts, shareLeft, toPlainNumber } from '@ijazah/money';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatWallClock, formatWeekday } from '../../../lib/formatters';
import { fakeApi } from '../../shared/__tests__/api-double';
import { quoteServed } from './__tests__/egypt-quote';
import { ProgrammePanel } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));
jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'offer-times-key' }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const NOTES = 'تسميعك سليم في أغلبه.';

type Time = NonNullable<ProgrammeOffer['times']>[number];
const time = (
  n: number,
  dayOfWeek: number,
  startTimeLocal: string,
  of: Partial<Time> = {},
): Time => ({
  slotId: `0193a6f0-0000-7000-8000-00000000080${n}`,
  dayOfWeek,
  startTimeLocal,
  durationMinutes: 30,
  stretchedMinutes: 30,
  swappedFrom: null,
  ...of,
});
const saturday = time(1, 6, '10:00');
const tuesday = time(2, 2, '16:00');
const thursday = time(3, 4, '23:30');

/** 40 sessions of 60 minutes at 300 pounds: 12,000, of which the assessment paid 500. */
const OFFER = {
  assessmentNotes: NOTES,
  level: NOTES,
  readiness: NOTES,
  expectedLength: NOTES,
  durationMinutes: 60,
  sessionCount: 40,
  total_piasters: 1_200_000,
  sessionPrice_piasters: 30_000,
  offeredAt: '2026-11-23T16:00:00.000Z',
} as const;

const by = (direction: Direction, arabic: string, english: string) =>
  direction === 'rtl' ? arabic : english;
const plain = (text: string) => unmarked(text).replace(/[⁦⁧]/g, '');
const texts = () =>
  screen.queryAllByText(/./).map((node) => plain([node.props.children].flat().join('')));
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const label = (direction: Direction, dayOfWeek: number, from: string, to?: string) => {
  const clock = (at: string) => formatWallClock(at, localeOf(direction));
  const hours = to === undefined ? clock(from) : `${clock(from)} – ${clock(to)}`;
  return plain(`${formatWeekday(dayOfWeek, localeOf(direction))} · ${hours}`);
};

let queries: QueryClient;
// 006:T075: the offer served as Egypt's is quoted, in pounds (`__tests__/egypt-quote.ts`).
const panel = (): ReactElement => {
  quoteServed(mockApi.api.programme.get.query, 2);
  return (
    <QueryClientProvider client={queries}>
      <ProgrammePanel
        track="ijazah_track"
        enrollmentId={ENROLLMENT_ID}
        programme={{ state: 'offered', payBy: null, payReminderFrom: null }}
        zone={CAIRO}
        weeklyTimes={2}
      />
    </QueryClientProvider>
  );
};
const serve = (
  offer: Partial<ProgrammeOffer>,
  assessmentKind: ProgrammeGetOutput['assessmentKind'] = 'paid',
) =>
  mockApi.api.programme.get.query.mockResolvedValue({
    state: 'offered',
    offerDueAt: null,
    payBy: '2026-11-26T16:00:00.000Z',
    offer: { ...OFFER, ...offer },
    plan: null,
    monthsPaid: 0,
    monthCount: 5,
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
    assessmentKind,
    assessmentPaid_piasters: assessmentKind === 'paid' ? 50_000 : 0,
  } as unknown as ProgrammeGetOutput);

beforeEach(() => {
  mockApi = fakeApi();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, { gender: 'male', timezone: CAIRO } as MeOutput);
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('«عرض الشيخ: الموعد امتدّ إلى ساعة» (soffer)', () => {
  it('each time with its new end, the line, and the hour’s price: 40 × 300 less 500 is the checkout’s 11,500', async () => {
    // What the server prices and charges: `programmeOfferAmounts`, then `checkout.service.ts`' rest.
    const { total_piasters } = programmeOfferAmounts(piasters(30_000), 40, 2);
    expect(toPlainNumber(total_piasters)).toBe(OFFER.total_piasters);
    expect(toPlainNumber(shareLeft(total_piasters, [], piasters(50_000)))).toBe(1_150_000);
    serve({ times: [saturday, tuesday] });
    await inBothDirections(panel, async (_rendered, direction) => {
      expect(
        await screen.findByText(by(direction, 'سعر الحلقة', 'Price per session')),
      ).toBeTruthy();
      const wanted = [
        by(direction, 'ملاحظات التقييم', 'Assessment notes'),
        by(direction, 'مواعيدك الأسبوعية', 'Your weekly times'),
        label(direction, 6, '10:00', '11:00'),
        label(direction, 2, '16:00', '17:00'),
        by(
          direction,
          'امتدّ موعداك من نصف ساعة إلى ساعة كما اتفقتما في التقييم.',
          'Your weekly times were extended from half an hour to an hour, as you agreed in the assessment.',
        ),
        by(direction, '60 دقيقة', '60 minutes'),
        by(direction, '40 حلقة', '40 sessions'),
        by(direction, '300 ج.م', '300 Egyptian pounds'),
        by(direction, '− 500 ج.م', '− 500 Egyptian pounds'),
        by(direction, '11,500 ج.م', '11,500 Egyptian pounds'),
        by(direction, 'ادفع 11,500 ج.م', 'Pay 11,500 Egyptian pounds'),
      ];
      const drawn = texts();
      const places = wanted.map((text) => drawn.indexOf(text));
      expect(wanted.filter((_text, index) => places[index] === -1)).toEqual([]);
      expect(places).toEqual(places.toSorted((a, b) => a - b));
    });
  });

  it.each([
    [
      'one time, half an hour to 45 minutes, past midnight',
      { times: [time(3, 4, '23:30', { stretchedMinutes: 15 })], durationMinutes: 45 },
      [4, '23:30', '00:15'],
      'امتدّ موعدك من نصف ساعة إلى 45 دقيقة كما اتفقتما في التقييم.',
      'Your weekly time was extended from half an hour to 45 minutes, as you agreed in the assessment.',
    ],
    [
      'one of two, the other as it was',
      { times: [saturday, { ...tuesday, durationMinutes: 60, stretchedMinutes: null }] },
      [2, '16:00'],
      'امتدّ موعدك من نصف ساعة إلى ساعة كما اتفقتما في التقييم.',
      'Your weekly time was extended from half an hour to an hour, as you agreed in the assessment.',
    ],
    [
      'three times',
      { times: [saturday, tuesday, thursday] },
      [4, '23:30', '00:30'],
      'امتدّت مواعيدك من نصف ساعة إلى ساعة كما اتفقتما في التقييم.',
      'Your weekly times were extended from half an hour to an hour, as you agreed in the assessment.',
    ],
    [
      'two of different lengths, no one length said',
      { times: [saturday, { ...tuesday, durationMinutes: 45, stretchedMinutes: 15 }] },
      [2, '16:00', '17:00'],
      'امتدّ موعداك إلى ساعة كما اتفقتما في التقييم.',
      'Your weekly times were extended to an hour, as you agreed in the assessment.',
    ],
  ] as const)('%s', async (_name, offer, shown, arabic, english) => {
    serve(offer as unknown as Partial<ProgrammeOffer>);
    await inBothDirections(panel, async (_rendered, direction) => {
      expect(
        await screen.findByText(by(direction, 'سعر الحلقة', 'Price per session')),
      ).toBeTruthy();
      const [dayOfWeek, from, to] = shown as readonly [number, string, string?];
      expect(texts()).toContain(label(direction, dayOfWeek, from, to));
      expect(texts()).toContain(by(direction, arabic, english));
    });
  });

  it('booked again with no assessment, the line names none', async () => {
    serve({ times: [saturday, tuesday] }, 'none');
    await renderIn('rtl', panel());
    expect(await screen.findByText('سعر الحلقة')).toBeTruthy();
    expect(texts()).toContain('امتدّ موعداك من نصف ساعة إلى ساعة.');
  });

  it('a swapped time that stretched keeps the line of its swap', async () => {
    const from = { ...thursday, durationMinutes: 60 };
    serve({
      times: [saturday, { ...tuesday, swappedFrom: from }],
      swaps: [{ from, to: tuesday }],
    } as unknown as Partial<ProgrammeOffer>);
    await renderIn('rtl', panel());
    expect(await screen.findByText('سعر الحلقة')).toBeTruthy();
    expect(texts()).toContain(label('rtl', 2, '16:00', '17:00'));
    expect(texts().some((text) => text.startsWith('تم تبديل'))).toBe(true);
  });

  it.each([
    ['no time stretched', [{ ...saturday, stretchedMinutes: null }]],
    ['an older server sends none', undefined],
  ])('nothing is added: %s', async (_name, times) => {
    serve(times === undefined ? {} : { times });
    await renderIn('rtl', panel());
    expect(await screen.findByText('سعر الحلقة')).toBeTruthy();
    expect(texts()).not.toContain('مواعيدك الأسبوعية');
    expect(texts().some((text) => text.startsWith('امتدّ'))).toBe(false);
  });
});

describe('the offer while the administration hides its notes (006:T049)', () => {
  it('has no notes section, and never the mark in their place', async () => {
    serve({
      assessmentNotes: '—',
      level: '—',
      readiness: '—',
      expectedLength: '—',
      notesWithheld: true,
    });
    await inBothDirections(panel, async (_rendered, direction) => {
      expect(
        await screen.findByText(by(direction, 'سعر الحلقة', 'Price per session')),
      ).toBeTruthy();
      expect(texts()).not.toContain(by(direction, 'ملاحظات التقييم', 'Assessment notes'));
      expect(texts()).not.toContain('—');
    });
  });
});
