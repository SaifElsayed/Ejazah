// 006:T043 (B-MW lane f; SRS DEC-123 to DEC-125; FR-774 to FR-786, FR-790; owner-decisions §C2, §C3,
// §E 30, §E 32, §G 35): the student's time requests on the enrollment screen, in Arabic and English.
// The open request: his own waiting until when, edit and withdraw within the grace minutes, the edit's
// times with his own faded; the teacher's, accept and refuse; a proposed time gone, «الموعد لم يعد
// متاحًا»; the rate limit's line. The «الشهر القادم» section: the times that renew and the price in
// numbers; the removal a quiet link, never a button; the reduced line and its take-back; a lowered
// cap's choice; an add request from the next month's options; the count's wait fading the buttons.
import type {
  ListedSession,
  TimeRequestGetOutput,
  TimeRequestNextMonthOutput,
  TimeRequestView,
} from '@ijazah/contracts';
import { timeRequestNextLeavingInput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { addSeconds } from '@ijazah/time';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { Text } from '../../../design/primitives';
import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import {
  formatDate,
  formatMoney,
  formatTime,
  formatWallClock,
  formatEachWeekday,
  formatWeekday,
} from '../../../lib/formatters';
import { apiError, fakeApi, type Procedure } from '../../shared/__tests__/api-double';
import { EnrollmentTimes } from './components/EnrollmentTimes';
import { NextMonthSection } from './components/NextMonthSection';
import { TimeRequestCard } from './components/TimeRequestCard';
import { useWeeklyChangeOpen, WeeklyChangeSheet } from './components/WeeklyChangeSheet';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `request-key-${String(++mockKey)}` }));

const ZONE = 'Africa/Cairo';
const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const REQUEST_ID = '0193a6f0-0000-7000-8000-0000000000f1';
const time = (id: string, dayOfWeek: number, startTimeLocal = '20:00') => ({
  slotId: `0193a6f0-0000-7000-8000-0000000008${id}`,
  dayOfWeek,
  startTimeLocal,
});
const sunday = time('01', 0);
const tuesday = time('02', 2);
const thursday = time('03', 4);
const monday = time('11', 1);
const friday = time('12', 5);
const DUE = '2026-12-10T18:00:00.000Z';
const WAIT = '2026-12-20T10:00:00.000Z';
const FAR = '2099-01-01T00:00:00.000Z';
const PAST = '2026-01-01T00:00:00.000Z';
/** The grace ends nine and a half minutes from now: «خلال 10 دقائق». */
const GRACE_LEFT_SECONDS = 570;
const SOON = addSeconds(new Date(), GRACE_LEFT_SECONDS);

type Requests = Record<
  | 'get'
  | 'nextMonth'
  | 'options'
  | 'nextOptions'
  | 'send'
  | 'edit'
  | 'withdraw'
  | 'accept'
  | 'refuse'
  | 'sendNext'
  | 'nextLeaving',
  { query: Procedure; mutate: Procedure }
>;
let requests: Requests;

function request(of: Partial<TimeRequestView> = {}): TimeRequestView {
  return {
    id: REQUEST_ID,
    enrollmentId: ENROLLMENT_ID,
    kind: 'swap',
    sentBy: 'student',
    state: 'open',
    replaced: tuesday,
    proposed: monday,
    answerDueAt: DUE,
    pausedAt: null,
    graceEndsAt: FAR,
    createdAt: PAST,
    closedAt: null,
    proposedActive: true,
    ...of,
  };
}
const got = (of: Partial<TimeRequestGetOutput> = {}): TimeRequestGetOutput => ({
  open: null,
  nextAllowedAt: null,
  ...of,
});
const section = (of: Partial<TimeRequestNextMonthOutput> = {}): TimeRequestNextMonthOutput => ({
  shown: true,
  sendable: true,
  opensAt: PAST,
  cutoffAt: FAR,
  times: [sunday, tuesday, thursday],
  cap: 7,
  cut: [],
  leaving: [],
  // 006:T075: Egypt's amounts as served, in pounds, its own currency.
  current: {
    sessionCount: 8,
    total_piasters: 80_000,
    total: { currency: 'EGP', amount_minor: 80_000 },
  },
  next: {
    sessionCount: 12,
    sessionPrice_piasters: 10_000,
    total_piasters: 120_000,
    unit: { currency: 'EGP', amount_minor: 10_000 },
    total: { currency: 'EGP', amount_minor: 120_000 },
  },
  ...of,
});

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const labelOf = (direction: Direction, of: { dayOfWeek: number; startTimeLocal: string }) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekday(of.dayOfWeek, localeOf(direction)),
    time: formatWallClock(of.startTimeLocal, localeOf(direction)),
  });
/** 002:T238: a weekly time as the change sheet's rows write it, «السبت 6:00 م». */
const weekLabel = (direction: Direction, of: { dayOfWeek: number; startTimeLocal: string }) =>
  said(direction, 'common.format.weekdayTime', {
    weekday: formatWeekday(of.dayOfWeek, localeOf(direction)),
    time: formatWallClock(of.startTimeLocal, localeOf(direction)),
  });
/** 002:T288: the days that share an hour, on one line. */
const daysLine = (direction: Direction, days: readonly { dayOfWeek: number }[], hour: string) =>
  // 002:T266 (P91): both on one clock, so no city.
  said(direction, 'common.time.weeklySlot', {
    weekday: days
      .map(({ dayOfWeek }) => formatEachWeekday(dayOfWeek, localeOf(direction)))
      .reduce((first, next) => said(direction, 'common.time.daysLast', { first, next })),
    time: formatWallClock(hour, localeOf(direction)),
  });
const button = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });

let queries: QueryClient;
const card = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <TimeRequestCard enrollmentId={ENROLLMENT_ID} zone={ZONE} name="الشيخ أحمد" />
  </QueryClientProvider>
);
const timesPart = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <EnrollmentTimes
      enrollmentId={ENROLLMENT_ID}
      zone={ZONE}
      clock={undefined}
      sessions={[]}
      fallback={null}
    />
  </QueryClientProvider>
);
/** 002:T238: «تغيير الموعد الأسبوعي», the swap's own sheet. */
const changeSheet = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <WeeklyChangeSheet enrollmentId={ENROLLMENT_ID} zone={ZONE} onClose={() => undefined} />
  </QueryClientProvider>
);
function OpenProbe() {
  return <Text>{String(useWeeklyChangeOpen(ENROLLMENT_ID))}</Text>;
}
/** Picks the time replaced, then the new one, in the sheet. */
async function swapIn(replaced: typeof sunday, proposed: typeof sunday): Promise<void> {
  await fireEvent.press(await screen.findByText(weekLabel('rtl', replaced)));
  await fireEvent.press(await screen.findByText(weekLabel('rtl', proposed)));
  await act(async () => {
    await fireEvent.press(screen.getByRole('button', { name: ar('weeklyTimes.change.send') }));
  });
}
/** The four switches as `platform.publicConfig` answers them, each on unless named. */
const switches = (of: Partial<Record<'multiple' | 'add' | 'swap' | 'remove', boolean>>) => {
  const base = mockApi.value.client.publicConfig.getMockImplementation();
  mockApi.value.client.publicConfig.mockImplementation(async () => ({
    ...(await base!()),
    weeklyTimes: { multiple: true, add: true, swap: true, remove: true, ...of },
  }));
};
const current = (
  of: { slotId: string; dayOfWeek: number; startTimeLocal: string },
  position: number,
) => ({
  ...of,
  position,
  heldUntil: null,
});
const next = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <NextMonthSection enrollmentId={ENROLLMENT_ID} zone={ZONE} />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockKey = 0;
  const procedure = () =>
    ({
      query: jest.fn(async () => undefined),
      mutate: jest.fn(async () => undefined),
    }) as unknown as { query: Procedure; mutate: Procedure };
  requests = {
    get: procedure(),
    nextMonth: procedure(),
    options: procedure(),
    nextOptions: procedure(),
    send: procedure(),
    edit: procedure(),
    withdraw: procedure(),
    accept: procedure(),
    refuse: procedure(),
    sendNext: procedure(),
    nextLeaving: procedure(),
  };
  Object.assign(mockApi.api.programme, { timeRequests: requests });
  requests.get.query.mockResolvedValue(got());
  requests.nextMonth.query.mockResolvedValue(section({ shown: false }));
  for (const write of [
    'send',
    'edit',
    'withdraw',
    'accept',
    'refuse',
    'sendNext',
    'nextLeaving',
  ] as const) {
    requests[write].mutate.mockResolvedValue({ request: request() });
  }
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('the open request (006:T043; FR-782, §E 32)', () => {
  it('his own: what it asks, waiting until when, the grace line, edit and withdraw, no answer', async () => {
    requests.get.query.mockResolvedValue(got({ open: request({ graceEndsAt: SOON }) }));
    await inBothDirections(card, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'weeklyTimes.request.title'))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.request.swap', {
            old: labelOf(direction, tuesday),
            new: labelOf(direction, monday),
          }),
        ),
      ).toBeTruthy();
      const until = said(direction, 'common.format.dateTime', {
        date: formatDate(DUE, ZONE, localeOf(direction)),
        time: formatTime(DUE, ZONE, localeOf(direction)),
      });
      expect(
        screen.getByText(said(direction, 'weeklyTimes.request.waitingUntil', { when: until })),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'weeklyTimes.request.grace', { count: 10 })),
      ).toBeTruthy();
      expect(button(direction, 'weeklyTimes.request.edit')).toBeTruthy();
      expect(button(direction, 'weeklyTimes.request.withdraw')).toBeTruthy();
      expect(button(direction, 'weeklyTimes.request.accept')).toBeNull();
      expect(button(direction, 'weeklyTimes.request.refuse')).toBeNull();
    });
  });

  it('after the grace minutes: withdraw alone, no edit', async () => {
    requests.get.query.mockResolvedValue(got({ open: request({ graceEndsAt: PAST }) }));
    await renderIn('rtl', card());
    expect(await screen.findByText(ar('weeklyTimes.request.title'))).toBeTruthy();
    expect(button('rtl', 'weeklyTimes.request.edit')).toBeNull();
    expect(button('rtl', 'weeklyTimes.request.withdraw')).toBeTruthy();
  });

  it('withdraws keyed; a rate-limited answer says «حاولت عدة مرات، حاول بعد قليل»', async () => {
    requests.get.query.mockResolvedValue(got({ open: request() }));
    requests.withdraw.mutate.mockRejectedValueOnce(apiError('RATE_LIMITED'));
    await renderIn('rtl', card());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.request.withdraw') }),
    );
    expect(await screen.findByText(ar('weeklyTimes.request.rateLimited'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar('weeklyTimes.request.withdraw') }));
    await waitFor(() => expect(requests.withdraw.mutate).toHaveBeenCalledTimes(2));
    expect(requests.withdraw.mutate.mock.calls.map(([input]) => input)).toEqual([
      { requestId: REQUEST_ID, idempotencyKey: 'request-key-1' },
      { requestId: REQUEST_ID, idempotencyKey: 'request-key-1' },
    ]);
  });

  it('edits within the grace: the swap’s times, his own faded and untappable, another chosen', async () => {
    requests.get.query.mockResolvedValue(got({ open: request() }));
    requests.options.query.mockResolvedValue({
      times: [
        { ...sunday, own: true },
        { ...friday, own: false },
      ],
    });
    await renderIn('rtl', card());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.request.edit') }),
    );
    const own = await screen.findByRole('button', {
      name: ar('weeklyTimes.request.own', { slot: labelOf('rtl', sunday) }),
    });
    expect(own.props.accessibilityState).toMatchObject({ disabled: true });
    expect(requests.options.query).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      replacedSlotId: tuesday.slotId,
    });
    await fireEvent.press(screen.getByRole('button', { name: labelOf('rtl', friday) }));
    await waitFor(() =>
      expect(requests.edit.mutate).toHaveBeenCalledWith({
        requestId: REQUEST_ID,
        proposedSlotId: friday.slotId,
        idempotencyKey: 'request-key-1',
      }),
    );
  });

  // 002:T238 (st81): the teacher's request opens its answer sheet, «قبول التغيير» / «رفض، يبقى …».
  it('the teacher’s: accept and refuse in its sheet, no withdraw; accept sends keyed', async () => {
    requests.get.query.mockResolvedValue(got({ open: request({ sentBy: 'teacher' }) }));
    await inBothDirections(card, async (_rendered, direction) => {
      await fireEvent.press(await screen.findByText(said(direction, 'weeklyTimes.request.title')));
      expect(
        await screen.findByRole('button', { name: said(direction, 'weeklyTimes.answer.accept') }),
      ).toBeTruthy();
      expect(button(direction, 'weeklyTimes.answer.refuse')).toBeTruthy();
      expect(button(direction, 'weeklyTimes.request.withdraw')).toBeNull();
    });
    await renderIn('rtl', card());
    await fireEvent.press(await screen.findByText(ar('weeklyTimes.request.title')));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.answer.accept') }),
    );
    await waitFor(() =>
      expect(requests.accept.mutate).toHaveBeenCalledWith({
        requestId: REQUEST_ID,
        idempotencyKey: 'request-key-1',
      }),
    );
  });

  it('a proposed time no longer active: «الموعد لم يعد متاحًا», accept off', async () => {
    requests.get.query.mockResolvedValue(
      got({ open: request({ sentBy: 'teacher', proposedActive: false }) }),
    );
    await renderIn('rtl', card());
    await fireEvent.press(await screen.findByText(ar('weeklyTimes.request.title')));
    expect(await screen.findByText(ar('weeklyTimes.request.unavailable'))).toBeTruthy();
    expect(button('rtl', 'weeklyTimes.answer.accept')?.props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });

  it('nothing while no request is open', async () => {
    await renderIn('rtl', card());
    await waitFor(() => expect(requests.get.query).toHaveBeenCalled());
    expect(screen.queryByText(ar('weeklyTimes.request.title'))).toBeNull();
  });
});

describe('«الشهر القادم» (006:T043; FR-778 to FR-781, §C2)', () => {
  it('nothing while the server does not show it', async () => {
    await renderIn('rtl', next());
    await waitFor(() => expect(requests.nextMonth.query).toHaveBeenCalled());
    expect(screen.queryByText(ar('weeklyTimes.nextMonth.title'))).toBeNull();
  });

  it('the times that renew and the price in numbers; the removal a quiet link, never a button', async () => {
    requests.nextMonth.query.mockResolvedValue(section());
    await inBothDirections(next, async (_rendered, direction) => {
      const locale = localeOf(direction);
      expect(await screen.findByText(said(direction, 'weeklyTimes.nextMonth.title'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'weeklyTimes.nextMonth.renewing'))).toBeTruthy();
      for (const one of [sunday, tuesday, thursday]) {
        expect(screen.getByText(labelOf(direction, one))).toBeTruthy();
      }
      // 006:T050's rest (rule d): the one price line is rows, this month, the price, the next.
      for (const [count, total] of [
        [8, 80_000],
        [12, 120_000],
      ] as const) {
        expect(
          screen.getByText(
            said(direction, 'weeklyTimes.nextMonth.monthAmount', {
              count,
              total: formatMoney({ currency: 'EGP', amount_minor: total }, locale),
            }),
          ),
        ).toBeTruthy();
      }
      expect(
        screen.getByText(formatMoney({ currency: 'EGP', amount_minor: 10_000 }, locale)),
      ).toBeTruthy();
      const reduce = said(direction, 'weeklyTimes.nextMonth.reduce');
      expect(screen.getByRole('link', { name: reduce })).toBeTruthy();
      expect(screen.queryByRole('button', { name: reduce })).toBeNull();
    });
  });

  it('the removal: marks the times that leave, at least one kept, sent with no request', async () => {
    requests.nextMonth.query.mockResolvedValue(section());
    await renderIn('rtl', next());
    await fireEvent.press(
      await screen.findByRole('link', { name: ar('weeklyTimes.nextMonth.reduce') }),
    );
    expect(screen.getByText(ar('weeklyTimes.nextMonth.reduceTitle'))).toBeTruthy();
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', thursday) }));
    await fireEvent.press(
      screen.getByRole('button', { name: ar('weeklyTimes.nextMonth.reduceConfirm') }),
    );
    await waitFor(() =>
      expect(requests.nextLeaving.mutate).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        leavingSlotIds: [thursday.slotId],
        idempotencyKey: 'request-key-1',
      }),
    );
    expect(requests.sendNext.mutate).not.toHaveBeenCalled();
  });

  it('once removed: «أزلت من مواعيدك … فأصبح عددها 2 بدل 3» and a quiet link to take it back', async () => {
    requests.nextMonth.query.mockResolvedValue(
      section({ times: [sunday, tuesday], leaving: [thursday.slotId] }),
    );
    await renderIn('rtl', next());
    expect(
      await screen.findByText(ar('weeklyTimes.nextMonth.reduced', { from: 3, to: 2 })),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('link', { name: ar('weeklyTimes.nextMonth.undo') }));
    await waitFor(() =>
      expect(requests.nextLeaving.mutate).toHaveBeenCalledWith(
        expect.objectContaining({ leavingSlotIds: [] }),
      ),
    );
  });

  it('a lowered cap: its line, and the times he keeps chosen, the rest leaving (§D 26)', async () => {
    requests.nextMonth.query.mockResolvedValue(section({ cap: 2 }));
    await renderIn('rtl', next());
    expect(
      await screen.findByText(ar('weeklyTimes.nextMonth.capLowered', { cap: 2 })),
    ).toBeTruthy();
    expect(button('rtl', 'weeklyTimes.nextMonth.add')).toBeNull();
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', sunday) }));
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', thursday) }));
    await fireEvent.press(
      screen.getByRole('button', { name: ar('weeklyTimes.nextMonth.keepConfirm') }),
    );
    await waitFor(() =>
      expect(requests.nextLeaving.mutate).toHaveBeenCalledWith(
        expect.objectContaining({ leavingSlotIds: [tuesday.slotId] }),
      ),
    );
  });

  // Lane e2's `nextLeaving` (time-requests.service.ts) takes the WHOLE set of current times leaving and
  // marks exactly it, so a time already leaving and left out would be taken back. Under a lowered cap
  // the kept choice therefore sends the times already leaving with those not kept.
  it('a lowered cap with a time already leaving: the whole set sent, in the contract’s shape', async () => {
    requests.nextMonth.query.mockResolvedValue(
      section({
        times: [sunday, tuesday, thursday],
        cap: 2,
        cut: [thursday.slotId],
        leaving: [monday.slotId],
      }),
    );
    await renderIn('rtl', next());
    await fireEvent.press(await screen.findByRole('checkbox', { name: labelOf('rtl', sunday) }));
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', tuesday) }));
    await fireEvent.press(
      screen.getByRole('button', { name: ar('weeklyTimes.nextMonth.keepConfirm') }),
    );
    await waitFor(() => expect(requests.nextLeaving.mutate).toHaveBeenCalledTimes(1));
    const [sent] = requests.nextLeaving.mutate.mock.calls[0] as [object];
    expect(sent).toEqual({
      enrollmentId: ENROLLMENT_ID,
      leavingSlotIds: [monday.slotId, thursday.slotId],
      idempotencyKey: 'request-key-1',
    });
    // The contract's strict shape (the double's key is shorter than a real one, so a real-length key).
    const real = { ...sent, idempotencyKey: 'request-key-0000001' };
    expect(timeRequestNextLeavingInput.safeParse(real).success).toBe(true);
  });

  it('an add: the next month’s times, his own faded, one chosen and sent as a request', async () => {
    requests.nextMonth.query.mockResolvedValue(section());
    requests.nextOptions.query.mockResolvedValue({
      times: [
        { ...sunday, own: true },
        { ...friday, own: false },
      ],
    });
    await renderIn('rtl', next());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.nextMonth.add') }),
    );
    expect(
      (
        await screen.findByRole('button', {
          name: ar('weeklyTimes.request.own', { slot: labelOf('rtl', sunday) }),
        })
      ).props.accessibilityState,
    ).toMatchObject({ disabled: true });
    expect(requests.nextOptions.query).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      kind: 'next_add',
    });
    await fireEvent.press(screen.getByRole('button', { name: labelOf('rtl', friday) }));
    await waitFor(() =>
      expect(requests.sendNext.mutate).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        kind: 'next_add',
        proposedSlotId: friday.slotId,
        idempotencyKey: 'request-key-1',
      }),
    );
  });

  // L6-4 (deep review 3): pressed on a weak network, the button did nothing and said nothing.
  it('the times for an add cannot be read: said, and read again on the press', async () => {
    requests.nextMonth.query.mockResolvedValue(section());
    requests.nextOptions.query.mockRejectedValueOnce(apiError('INTERNAL'));
    requests.nextOptions.query.mockResolvedValue({ times: [{ ...friday, own: false }] });
    await renderIn('rtl', next());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.nextMonth.add') }),
    );
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    await fireEvent.press(screen.getByText(ar('common.action.retry')));
    expect(await screen.findByRole('button', { name: labelOf('rtl', friday) })).toBeTruthy();
    expect(screen.queryByText(ar('common.state.loadError'))).toBeNull();
  });

  it('the times for an edit cannot be read: said, and read again on the press', async () => {
    requests.get.query.mockResolvedValue(got({ open: request() }));
    requests.options.query.mockRejectedValueOnce(apiError('INTERNAL'));
    requests.options.query.mockResolvedValue({ times: [{ ...friday, own: false }] });
    await renderIn('rtl', card());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.request.edit') }),
    );
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    await fireEvent.press(screen.getByText(ar('common.action.retry')));
    expect(await screen.findByRole('button', { name: labelOf('rtl', friday) })).toBeTruthy();
  });

  it('a swap: the time replaced first, then the options for it', async () => {
    requests.nextMonth.query.mockResolvedValue(section());
    requests.nextOptions.query.mockResolvedValue({ times: [{ ...friday, own: false }] });
    await renderIn('rtl', next());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.nextMonth.swap') }),
    );
    expect(screen.getByText(ar('weeklyTimes.nextMonth.chooseReplaced'))).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: labelOf('rtl', tuesday) }).at(-1)!);
    await fireEvent.press(await screen.findByRole('button', { name: labelOf('rtl', friday) }));
    await waitFor(() =>
      expect(requests.sendNext.mutate).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'next_swap',
          replacedSlotId: tuesday.slotId,
          proposedSlotId: friday.slotId,
        }),
      ),
    );
  });

  it('past his count: the buttons faded with «يمكنك إرسال طلب جديد بعد [التاريخ]»', async () => {
    requests.nextMonth.query.mockResolvedValue(section());
    requests.get.query.mockResolvedValue(got({ nextAllowedAt: WAIT }));
    await inBothDirections(next, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.request.nextAllowed', {
            date: formatDate(WAIT, ZONE, localeOf(direction)),
          }),
        ),
      ).toBeTruthy();
      expect(
        button(direction, 'weeklyTimes.nextMonth.add')?.props.accessibilityState,
      ).toMatchObject({
        disabled: true,
      });
      expect(
        button(direction, 'weeklyTimes.nextMonth.swap')?.props.accessibilityState,
      ).toMatchObject({
        disabled: true,
      });
    });
  });

  it('no add or swap while a request is open, or past the cut-off', async () => {
    requests.nextMonth.query.mockResolvedValue(section());
    requests.get.query.mockResolvedValue(got({ open: request() }));
    await renderIn('rtl', next());
    expect(await screen.findByText(ar('weeklyTimes.nextMonth.title'))).toBeTruthy();
    expect(button('rtl', 'weeklyTimes.nextMonth.add')).toBeNull();
    await cleanup();
    requests.get.query.mockResolvedValue(got());
    requests.nextMonth.query.mockResolvedValue(section({ sendable: false }));
    queries.clear();
    await renderIn('rtl', next());
    expect(await screen.findByText(ar('weeklyTimes.nextMonth.title'))).toBeTruthy();
    expect(button('rtl', 'weeklyTimes.nextMonth.add')).toBeNull();
  });

  it('a rate-limited send says «حاولت عدة مرات، حاول بعد قليل»', async () => {
    requests.nextMonth.query.mockResolvedValue(section());
    requests.nextOptions.query.mockResolvedValue({ times: [{ ...friday, own: false }] });
    requests.sendNext.mutate.mockRejectedValueOnce(apiError('RATE_LIMITED'));
    await renderIn('rtl', next());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.nextMonth.add') }),
    );
    await fireEvent.press(await screen.findByRole('button', { name: labelOf('rtl', friday) }));
    expect(await screen.findByText(ar('weeklyTimes.request.rateLimited'))).toBeTruthy();
  });
});

// 006:T043 round 4 (lane h's reads; owner-decisions §H 63): the enrollment's current times from
// `programme.timeRequests.get` `times` (a replaced one still held, `heldUntil` set, is not one of
// them), each as the weekly line; the mid-subscription swap (`programme.timeRequests.send`): the
// time replaced first, then the options for it, sent keyed; hidden while a request is open, outside
// a subscription, and while `platform.publicConfig.weeklyTimes.swap` is off (Q-f5: off = hidden).
describe('the enrollment’s times and the swap (006:T043; Q-f1, Q-f5)', () => {
  const withTimes = () =>
    requests.get.query.mockResolvedValue(
      got({
        times: [
          current(sunday, 1),
          current(thursday, 2),
          { ...tuesday, position: 3, heldUntil: DUE },
        ],
      }),
    );

  it('the current times on the weekly line; the replaced one still held is not', async () => {
    withTimes();
    await inBothDirections(
      () => timesPart(),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(daysLine(direction, [sunday, thursday], sunday.startTimeLocal)),
        ).toBeTruthy();
        expect(
          screen.queryByText(
            new RegExp(formatEachWeekday(tuesday.dayOfWeek, localeOf(direction)), 'u'),
          ),
        ).toBeNull();
      },
    );
  });

  // 002:T288 (the owner, 2026-12-24): four days at one hour take one line, not four.
  it('days that share an hour are on one line, Saturday first; another hour has its own', async () => {
    const at = (dayOfWeek: number, startTimeLocal: string, position: number) => ({
      ...current(sunday, position),
      slotId: `0193a6f0-0000-7000-8000-0000000009${String(position).padStart(2, '0')}`,
      dayOfWeek,
      startTimeLocal,
    });
    requests.get.query.mockResolvedValue(
      got({ times: [at(4, '19:30', 1), at(6, '19:30', 2), at(2, '17:00', 3), at(0, '19:30', 4)] }),
    );
    const lines = {
      rtl: ['كل يوم سبت وأحد وخميس 7:30 م', 'كل يوم ثلاثاء 5:00 م'],
      ltr: ['every Saturday, Sunday and Thursday 7:30 PM', 'every Tuesday 5:00 PM'],
    };
    await inBothDirections(
      () => timesPart(),
      async (_rendered, direction) => {
        expect(
          (await screen.findAllByText(/كل يوم|every/)).map((line) =>
            unmarked(String(line.props['children'])).replace(/\s/gu, ' '),
          ),
        ).toEqual(lines[direction]);
      },
    );
  });

  // 002:T238 (st77): the swap moved to «تغيير الموعد الأسبوعي», its own sheet.
  it('the swap: the time replaced first, then its options, his own left out, one sent keyed', async () => {
    withTimes();
    requests.options.query.mockResolvedValue({
      times: [
        { ...sunday, own: true },
        { ...friday, own: false },
      ],
    });
    await renderIn('rtl', changeSheet());
    expect(await screen.findByText(ar('weeklyTimes.change.stepOld'))).toBeTruthy();
    await fireEvent.press(await screen.findByText(weekLabel('rtl', thursday)));
    await waitFor(() =>
      expect(requests.options.query).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        replacedSlotId: thursday.slotId,
      }),
    );
    expect(await screen.findByText(weekLabel('rtl', friday))).toBeTruthy();
    expect(screen.getAllByText(weekLabel('rtl', sunday))).toHaveLength(1);
    await swapIn(thursday, friday);
    expect(requests.send.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      replacedSlotId: thursday.slotId,
      proposedSlotId: friday.slotId,
      idempotencyKey: 'request-key-1',
    });
  });

  it('a refused swap in its words: the time taken «الموعد لم يعد متاحًا»', async () => {
    withTimes();
    requests.options.query.mockResolvedValue({ times: [{ ...friday, own: false }] });
    requests.send.mutate.mockRejectedValueOnce(apiError('SLOT_TAKEN'));
    await renderIn('rtl', changeSheet());
    await swapIn(thursday, friday);
    expect(await screen.findByText(ar('weeklyTimes.request.unavailable'))).toBeTruthy();
  });

  it.each<[string, () => void]>([
    ['the swap switch off', () => switches({ swap: false })],
    [
      'a request open',
      () =>
        requests.get.query.mockResolvedValue(got({ open: request(), times: [current(sunday, 1)] })),
    ],
  ])('no swap with %s', async (_case, arrange) => {
    withTimes();
    arrange();
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <OpenProbe />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(requests.get.query).toHaveBeenCalled());
    // The switch is read after the first draw: its answer is waited for.
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
    expect(await screen.findByText('false')).toBeTruthy();
  });

  it('a swap may be asked with the switch on and no request open', async () => {
    withTimes();
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <OpenProbe />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('true')).toBeTruthy();
  });

  it('past his count: no send, with «يمكنك إرسال طلب جديد بعد [التاريخ]»', async () => {
    requests.get.query.mockResolvedValue(got({ nextAllowedAt: WAIT, times: [current(sunday, 1)] }));
    await renderIn('rtl', changeSheet());
    expect(
      await screen.findByText(
        ar('weeklyTimes.request.nextAllowed', { date: formatDate(WAIT, ZONE, 'ar') }),
      ),
    ).toBeTruthy();
    expect(button('rtl', 'weeklyTimes.change.send')?.props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });

  it('an older server with no `times`: the screen’s own weekly line', async () => {
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <EnrollmentTimes
          enrollmentId={ENROLLMENT_ID}
          zone={ZONE}
          clock={undefined}
          sessions={[]}
          fallback={<FallbackLine />}
        />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('the weekly line')).toBeTruthy();
    expect(button('rtl', 'weeklyTimes.nextMonth.swap')).toBeNull();
  });
});

function FallbackLine() {
  return <Text>the weekly line</Text>;
}

// Q-f5 (owner-decisions §H 63: off = hidden): each of «الشهر القادم»'s actions hides while its
// switch is off; the server refuses it as well (`feature_off`), said in its words.
describe('«الشهر القادم» and the switches (006:T043; Q-f5)', () => {
  it.each<[string, 'add' | 'swap' | 'remove', MessageKey, 'button' | 'link']>([
    ['add', 'add', 'weeklyTimes.nextMonth.add', 'button'],
    ['swap', 'swap', 'weeklyTimes.nextMonth.swap', 'button'],
    ['remove', 'remove', 'weeklyTimes.nextMonth.reduce', 'link'],
  ])('the %s switch off hides its action', async (_name, off, key, role) => {
    requests.nextMonth.query.mockResolvedValue(section());
    await renderIn('rtl', next());
    expect(await screen.findByRole(role, { name: ar(key) })).toBeTruthy();
    await cleanup();
    queries.clear();
    switches({ [off]: false });
    await renderIn('rtl', next());
    expect(await screen.findByText(ar('weeklyTimes.nextMonth.title'))).toBeTruthy();
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole(role, { name: ar(key) })).toBeNull());
  });

  it('the remove switch off hides the take-back too', async () => {
    switches({ remove: false });
    requests.nextMonth.query.mockResolvedValue(
      section({ times: [sunday, tuesday], leaving: [thursday.slotId] }),
    );
    await renderIn('rtl', next());
    expect(await screen.findByText(ar('weeklyTimes.nextMonth.title'))).toBeTruthy();
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: ar('weeklyTimes.nextMonth.undo') })).toBeNull(),
    );
  });
});

// Finding 3 (a1), owner-decisions §H 65, §H 66 and §H 69: a time that exists only next month (one an
// accepted add or swap brought, `nextMonth.times[i].acceptedChange`) may be removed too, and that is
// final; before «تأكيد الإزالة» an add's time says line 1 and a swap's new time line 8 with its old
// time. §H 71: under line 1, adding it again takes a new request, with the requests left
// (`get.requests`) or, with none left, the date of the next (`nextAllowedAt`).
describe('removing a time that exists only next month (finding 3 (a1); §H 66, §H 69, §H 71)', () => {
  const ADD_ID = '0193a6f0-0000-7000-8000-0000000000f2';
  const SWAP_ID = '0193a6f0-0000-7000-8000-0000000000f3';
  const added = {
    ...monday,
    acceptedChange: { kind: 'next_add' as const, requestId: ADD_ID, replaced: null },
  };
  const swappedIn = {
    ...friday,
    acceptedChange: { kind: 'next_swap' as const, requestId: SWAP_ID, replaced: thursday },
  };
  const final = (direction: Direction = 'rtl') =>
    said(direction, 'weeklyTimes.nextMonth.nextOnlyFinal');
  const finalSwap = (direction: Direction = 'rtl') =>
    said(direction, 'weeklyTimes.nextMonth.nextOnlyFinalSwap', {
      old: labelOf(direction, thursday),
    });
  /** `get.requests`: the requests left of the total. */
  const counted = (left: number, total: number) => ({ left, total });
  // 006:T050's rest (rule d): the teacher named by the student's gender, male while it is unread.
  const gender = 'male';
  const reduce = async () =>
    fireEvent.press(await screen.findByRole('link', { name: ar('weeklyTimes.nextMonth.reduce') }));
  beforeEach(() => {
    requests.get.query.mockResolvedValue(
      got({ times: [current(sunday, 1), current(tuesday, 2)], requests: counted(1, 2) }),
    );
  });

  it('line 1 once an added time is marked, none for a current one', async () => {
    requests.nextMonth.query.mockResolvedValue(section({ times: [sunday, tuesday, added] }));
    await renderIn('rtl', next());
    await reduce();
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', tuesday) }));
    expect(screen.queryByText(final())).toBeNull();
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', monday) }));
    expect(await screen.findByText(final())).toBeTruthy();
    expect(screen.queryByText(finalSwap())).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: ar('weeklyTimes.nextMonth.reduceConfirm') }),
    );
    await waitFor(() =>
      expect(requests.nextLeaving.mutate).toHaveBeenCalledWith(
        expect.objectContaining({ leavingSlotIds: [tuesday.slotId, monday.slotId] }),
      ),
    );
  });

  it('line 8 with the old time once a swap’s new time is marked, and not line 1', async () => {
    requests.nextMonth.query.mockResolvedValue(section({ times: [sunday, tuesday, swappedIn] }));
    await inBothDirections(next, async (_rendered, direction) => {
      await fireEvent.press(
        await screen.findByRole('link', { name: said(direction, 'weeklyTimes.nextMonth.reduce') }),
      );
      await fireEvent.press(screen.getByRole('checkbox', { name: labelOf(direction, friday) }));
      expect(await screen.findByText(finalSwap(direction))).toBeTruthy();
      expect(screen.queryByText(final(direction))).toBeNull();
    });
  });

  it('under a lowered cap, an added time left unkept says it too', async () => {
    requests.nextMonth.query.mockResolvedValue(
      section({ times: [sunday, tuesday, added], cap: 2 }),
    );
    await renderIn('rtl', next());
    await fireEvent.press(await screen.findByRole('checkbox', { name: labelOf('rtl', sunday) }));
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', monday) }));
    expect(screen.queryByText(final())).toBeNull();
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', monday) }));
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', tuesday) }));
    expect(await screen.findByText(final())).toBeTruthy();
  });

  it('adding it again: the requests left of the total', async () => {
    requests.nextMonth.query.mockResolvedValue(section({ times: [sunday, tuesday, added] }));
    await inBothDirections(next, async (_rendered, direction) => {
      await fireEvent.press(
        await screen.findByRole('link', { name: said(direction, 'weeklyTimes.nextMonth.reduce') }),
      );
      await fireEvent.press(screen.getByRole('checkbox', { name: labelOf(direction, monday) }));
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.nextMonth.addAgain', { ...counted(1, 2), gender }),
        ),
      ).toBeTruthy();
    });
  });

  it('adding it again with none left: after the date of the next', async () => {
    requests.get.query.mockResolvedValue(
      got({
        times: [current(sunday, 1), current(tuesday, 2)],
        nextAllowedAt: WAIT,
        requests: counted(0, 2),
      }),
    );
    requests.nextMonth.query.mockResolvedValue(section({ times: [sunday, tuesday, added] }));
    await renderIn('rtl', next());
    await reduce();
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', monday) }));
    expect(
      await screen.findByText(
        ar('weeklyTimes.nextMonth.addAgainWait', { date: formatDate(WAIT, ZONE, 'ar'), gender }),
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/المتبقي لك/)).toBeNull();
  });

  it('no add-again line on a swap’s new time, nor from a server that sends no count', async () => {
    requests.nextMonth.query.mockResolvedValue(section({ times: [sunday, tuesday, swappedIn] }));
    await renderIn('rtl', next());
    await reduce();
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', friday) }));
    expect(await screen.findByText(finalSwap())).toBeTruthy();
    expect(screen.queryByText(/إذا أردت إضافته/)).toBeNull();
    await cleanup();
    queries.clear();
    requests.get.query.mockResolvedValue(got({ times: [current(sunday, 1), current(tuesday, 2)] }));
    requests.nextMonth.query.mockResolvedValue(section({ times: [sunday, tuesday, added] }));
    await renderIn('rtl', next());
    await reduce();
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', monday) }));
    expect(await screen.findByText(final())).toBeTruthy();
    expect(screen.queryByText(/إذا أردت إضافته/)).toBeNull();
  });
});

// §H 67, §H 70 (R1 to R6): an accepted next-month swap not undone (`nextMonth.returnable`) offers
// «الرجوع إلى [القديم]» as the main action, before the quiet «إزالة موعد»; the confirm says what it
// does (R2) and sends a keyed `next_return`. Its refusals: the old time gone (R5); a removal while
// the return is open (R6). Once the teacher accepts, the undone swap reads R4.
describe('the return to the old time (006:T043; §H 67, §H 70)', () => {
  const SWAP_ID = '0193a6f0-0000-7000-8000-0000000000f3';
  const swappedIn = {
    ...friday,
    acceptedChange: { kind: 'next_swap' as const, requestId: SWAP_ID, replaced: thursday },
  };
  const returnable = [{ requestId: SWAP_ID, from: thursday, to: friday }];
  const withReturn = () =>
    requests.nextMonth.query.mockResolvedValue(section({ times: [sunday, swappedIn], returnable }));
  const returnTo = (direction: Direction) =>
    said(direction, 'weeklyTimes.nextMonth.returnTo', { old: labelOf(direction, thursday) });
  const confirm = async () => {
    await fireEvent.press(await screen.findByRole('button', { name: returnTo('rtl') }));
    expect(
      screen.getByText(
        ar('weeklyTimes.nextMonth.returnNote', {
          old: labelOf('rtl', thursday),
          new: labelOf('rtl', friday),
          gender: 'male',
        }),
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.confirm') }));
  };

  it('«الرجوع إلى [القديم]» first, the main action, and «إزالة موعد» after it', async () => {
    withReturn();
    await inBothDirections(next, async (rendered, direction) => {
      const back = await screen.findByRole('button', { name: returnTo(direction) });
      expect(back).toBeTruthy();
      const remove = screen.getByRole('link', {
        name: said(direction, 'weeklyTimes.nextMonth.reduce'),
      });
      expect(remove).toBeTruthy();
      const tree = JSON.stringify(rendered.toJSON());
      expect(tree.indexOf(returnTo(direction))).toBeLessThan(
        tree.indexOf(said(direction, 'weeklyTimes.nextMonth.reduce')),
      );
    });
  });

  it('the confirm says what it does, then sends a keyed return to the old time', async () => {
    withReturn();
    await renderIn('rtl', next());
    await confirm();
    await waitFor(() =>
      expect(requests.sendNext.mutate).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        kind: 'next_return',
        returnsRequestId: SWAP_ID,
        proposedSlotId: thursday.slotId,
        idempotencyKey: 'request-key-1',
      }),
    );
  });

  it('the old time gone: R5 with the old time', async () => {
    withReturn();
    requests.sendNext.mutate.mockRejectedValueOnce(
      apiError('CONFLICT', [{ path: 'cause', code: 'swap_time_not_offered' }]),
    );
    await renderIn('rtl', next());
    await confirm();
    expect(
      await screen.findByText(
        ar('weeklyTimes.nextMonth.returnOldGone', {
          old: labelOf('rtl', thursday),
          gender: 'male',
        }),
      ),
    ).toBeTruthy();
  });

  it('a removal while the return is open: R6', async () => {
    requests.nextMonth.query.mockResolvedValue(
      section({ times: [sunday, tuesday, swappedIn], returnable }),
    );
    requests.nextLeaving.mutate.mockRejectedValueOnce(
      apiError('CONFLICT', [{ path: 'cause', code: 'time_request_open' }]),
    );
    await renderIn('rtl', next());
    await fireEvent.press(
      await screen.findByRole('link', { name: ar('weeklyTimes.nextMonth.reduce') }),
    );
    await fireEvent.press(screen.getByRole('checkbox', { name: labelOf('rtl', friday) }));
    await fireEvent.press(
      screen.getByRole('button', { name: ar('weeklyTimes.nextMonth.reduceConfirm') }),
    );
    expect(await screen.findByText(ar('weeklyTimes.nextMonth.returnOpen'))).toBeTruthy();
  });

  it('none while a request is open or the swap switch is off', async () => {
    withReturn();
    requests.get.query.mockResolvedValue(got({ open: request() }));
    await renderIn('rtl', next());
    expect(await screen.findByText(ar('weeklyTimes.nextMonth.title'))).toBeTruthy();
    expect(screen.queryByRole('button', { name: returnTo('rtl') })).toBeNull();
    await cleanup();
    queries.clear();
    requests.get.query.mockResolvedValue(got());
    switches({ swap: false });
    await renderIn('rtl', next());
    expect(await screen.findByText(ar('weeklyTimes.nextMonth.title'))).toBeTruthy();
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: returnTo('rtl') })).toBeNull();
  });

  it('accepted: R4 in place of the undone swap’s line', async () => {
    requests.nextMonth.query.mockResolvedValue(
      section({
        undone: [
          {
            requestId: SWAP_ID,
            kind: 'next_swap',
            replaced: thursday,
            proposed: friday,
            undoneAt: PAST,
            cause: 'returned_by_request',
          },
        ],
      }),
    );
    await inBothDirections(next, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.nextMonth.returnAccepted', {
            old: labelOf(direction, thursday),
            new: labelOf(direction, friday),
            gender: 'male',
          }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(/ولن يعود|won’t come back/)).toBeNull();
    });
  });

  it('the open return reads R3, and it has no edit', async () => {
    requests.get.query.mockResolvedValue(
      got({
        open: request({ kind: 'next_return', replaced: null, proposed: thursday, freed: friday }),
      }),
    );
    await inBothDirections(card, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.nextMonth.returnLine', {
            old: labelOf(direction, thursday),
            new: labelOf(direction, friday),
          }),
        ),
      ).toBeTruthy();
      expect(button(direction, 'weeklyTimes.request.edit')).toBeNull();
      expect(button(direction, 'weeklyTimes.request.withdraw')).toBeTruthy();
    });
  });
});

// 006:T043 round 5 (owner-decisions §H 66; lane h's Q-h3 (b)): after an accepted swap, the first
// session at the new time, «أول حصة على الموعد الجديد: [التاريخ والوقت]» in the student's zone, from
// `lastSwap.appliesFrom` while it is still to come; nothing when it is null (the subscription ends
// first) or once it has begun.
describe('the swap’s first session at the new time (006:T043; §H 66)', () => {
  const lastSwap = (appliesFrom: string | null) => ({
    requestId: REQUEST_ID,
    from: tuesday,
    to: monday,
    acceptedAt: PAST,
    appliesFrom,
  });
  const firstLine = (direction: Direction, instant: string) =>
    said(direction, 'weeklyTimes.request.firstOnNew', {
      date: said(direction, 'common.format.dateTime', {
        date: formatDate(instant, ZONE, localeOf(direction)),
        time: formatTime(instant, ZONE, localeOf(direction)),
      }),
    });

  it('shows the first session at the new time while it is to come', async () => {
    requests.get.query.mockResolvedValue(
      got({ times: [current(sunday, 1), current(monday, 2)], lastSwap: lastSwap(FAR) }),
    );
    await inBothDirections(
      () => timesPart(),
      async (_rendered, direction) => {
        expect(await screen.findByText(firstLine(direction, FAR))).toBeTruthy();
      },
    );
  });

  it.each<[string, string | null]>([
    ['null', null],
    ['begun', PAST],
  ])('nothing with appliesFrom %s', async (_case, appliesFrom) => {
    requests.get.query.mockResolvedValue(
      got({ times: [current(sunday, 1), current(monday, 2)], lastSwap: lastSwap(appliesFrom) }),
    );
    await renderIn('rtl', timesPart());
    expect(
      await screen.findByText(daysLine('rtl', [sunday, monday], sunday.startTimeLocal)),
    ).toBeTruthy();
    expect(screen.queryByText(firstLine('rtl', PAST))).toBeNull();
    expect(screen.queryByText(/أول حلقة على الموعد الجديد/)).toBeNull();
  });
});

// §H 68 (strings 3 and 4 of strings-r4.md): a session still on a replaced time after an accepted swap
// says so; it is found as `sessionOn` finds a weekly time's, by weekday and wall clock in its zone.
describe('a session still on the replaced time (006:T043; §H 68)', () => {
  // Tuesday 15 and Monday 14 December 2026, 20:00 in Cairo.
  const onOld: ListedSession = {
    sessionId: '0193a6f0-0000-7000-8000-000000000701',
    sequenceNumber: 3,
    localDate: '2026-12-15',
    startTimeLocal: '20:00',
    timezone: ZONE,
    startsAt: '2026-12-15T18:00:00.000Z',
    endsAt: '2026-12-15T18:30:00.000Z',
    status: 'scheduled',
    pendingCancellation: false,
    disputed: false,
  };
  const onNew: ListedSession = {
    ...onOld,
    sessionId: '0193a6f0-0000-7000-8000-000000000702',
    sequenceNumber: 2,
    localDate: '2026-12-14',
    startsAt: '2026-12-14T18:00:00.000Z',
    endsAt: '2026-12-14T18:30:00.000Z',
  };
  const whenOf = (direction: Direction, session: ListedSession) =>
    said(direction, 'common.format.dateTime', {
      date: formatDate(session.startsAt, ZONE, localeOf(direction)),
      time: formatTime(session.startsAt, ZONE, localeOf(direction)),
    });
  const part = (): ReactElement => (
    <QueryClientProvider client={queries}>
      <EnrollmentTimes
        enrollmentId={ENROLLMENT_ID}
        zone={ZONE}
        clock={onNew}
        sessions={[onNew, onOld]}
        fallback={null}
      />
    </QueryClientProvider>
  );

  it('marks the session on the replaced time still held, and not the one on the new time', async () => {
    requests.get.query.mockResolvedValue(
      got({
        times: [
          current(sunday, 1),
          current(monday, 2),
          { ...tuesday, position: 3, heldUntil: DUE },
        ],
      }),
    );
    await inBothDirections(part, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'weeklyTimes.request.oldTimeSession')),
      ).toBeTruthy();
      expect(
        screen.getAllByText(said(direction, 'weeklyTimes.request.oldTimeSession')),
      ).toHaveLength(1);
      expect(screen.getByText(whenOf(direction, onOld))).toBeTruthy();
      expect(screen.queryByText(whenOf(direction, onNew))).toBeNull();
    });
  });

  it('marks nothing while no replaced time is held', async () => {
    requests.get.query.mockResolvedValue(got({ times: [current(sunday, 1), current(tuesday, 2)] }));
    await renderIn('rtl', part());
    await waitFor(() => expect(requests.get.query).toHaveBeenCalled());
    expect(await screen.findAllByText(/كل يوم/)).not.toHaveLength(0);
    expect(screen.queryByText(ar('weeklyTimes.request.oldTimeSession'))).toBeNull();
  });
});

// §H 68 (string 4) and §H 69 (string 5): each next-month change the student undid says so, an add
// and a swap each in its words.
describe('an undone next-month change (006:T043; §H 68, §H 69)', () => {
  const undone = (kind: 'next_add' | 'next_swap') => ({
    requestId: REQUEST_ID,
    kind,
    replaced: kind === 'next_add' ? null : thursday,
    proposed: monday,
    undoneAt: PAST,
    cause: 'removed_by_student' as const,
  });

  it('«أزلت [الموعد] من الشهر القادم، فأُلغيت إضافته.» for an undone add', async () => {
    requests.nextMonth.query.mockResolvedValue(section({ undone: [undone('next_add')] }));
    await inBothDirections(next, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.nextMonth.undoneAdd', { new: labelOf(direction, monday) }),
        ),
      ).toBeTruthy();
    });
  });

  // §H 69 (string 5): «أزلت [الجديد] من الشهر القادم، ولن يعود [القديم] الذي بدّلته به.»
  it('the undone swap with the time it replaced', async () => {
    requests.nextMonth.query.mockResolvedValue(section({ undone: [undone('next_swap')] }));
    await inBothDirections(next, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.nextMonth.undoneSwap', {
            new: labelOf(direction, monday),
            old: labelOf(direction, thursday),
          }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(/فأُلغيت إضافته|so its addition was cancelled/)).toBeNull();
    });
  });

  it('nothing with none undone', async () => {
    requests.nextMonth.query.mockResolvedValue(section({ undone: [] }));
    await renderIn('rtl', next());
    expect(await screen.findByText(ar('weeklyTimes.nextMonth.title'))).toBeTruthy();
    expect(screen.queryByText(/من الشهر القادم/)).toBeNull();
  });
});

// PR #167 r1 Major 1 (§H 67): a time the student swapped away stays leaving once he removed the swap's
// new time (`undone`, `removed_by_student`); only the teacher's return request brings it back. So the
// take-back never offers it again: with nothing else leaving there is no take-back, and with other
// times leaving it sends the swapped-away ones kept in the set; the reduced line counts only the times
// that can come back.
describe('a swapped-away time stays leaving (PR #167 r1 Major 1)', () => {
  const swappedAway = {
    requestId: REQUEST_ID,
    kind: 'next_swap' as const,
    replaced: thursday,
    proposed: friday,
    undoneAt: PAST,
    cause: 'removed_by_student' as const,
  };
  const undoLink = () => screen.queryByRole('link', { name: ar('weeklyTimes.nextMonth.undo') });

  it('no take-back when only the swapped-away time leaves', async () => {
    requests.nextMonth.query.mockResolvedValue(
      section({ times: [sunday, tuesday], leaving: [thursday.slotId], undone: [swappedAway] }),
    );
    await renderIn('rtl', next());
    expect(
      await screen.findByText(
        ar('weeklyTimes.nextMonth.undoneSwap', {
          new: labelOf('rtl', friday),
          old: labelOf('rtl', thursday),
        }),
      ),
    ).toBeTruthy();
    expect(undoLink()).toBeNull();
    expect(screen.queryByText(/أصبح عددها|فأصبح/)).toBeNull();
  });

  it('with another time leaving, the take-back keeps the swapped-away one in the set', async () => {
    requests.nextMonth.query.mockResolvedValue(
      section({
        times: [sunday],
        leaving: [thursday.slotId, tuesday.slotId],
        undone: [swappedAway],
      }),
    );
    await inBothDirections(next, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.nextMonth.reduced', { from: 2, to: 1 }),
        ),
      ).toBeTruthy();
    });
    await cleanup();
    queries.clear();
    await renderIn('rtl', next());
    await waitFor(() => expect(undoLink()).toBeTruthy());
    await fireEvent.press(undoLink()!);
    await waitFor(() =>
      expect(requests.nextLeaving.mutate).toHaveBeenCalledWith(
        expect.objectContaining({ leavingSlotIds: [thursday.slotId] }),
      ),
    );
  });
});

// PR #167 r1 Minor 1 (§H 77): a swap of a time an accepted next-month swap already replaces is
// refused `open_matter`; sending it or editing to it says so in its words.
describe('a swap of a time swapped next month (PR #167 r1 Minor 1; §H 77)', () => {
  const refused = () => apiError('CONFLICT', [{ path: 'cause', code: 'open_matter' }]);
  const words = () => ar('weeklyTimes.request.nextSwapAccepted');

  it('sending it', async () => {
    requests.get.query.mockResolvedValue(
      got({ times: [current(sunday, 1), current(thursday, 2)] }),
    );
    requests.options.query.mockResolvedValue({ times: [{ ...friday, own: false }] });
    requests.send.mutate.mockRejectedValueOnce(refused());
    await renderIn('rtl', changeSheet());
    await swapIn(thursday, friday);
    expect(await screen.findByText(words())).toBeTruthy();
  });

  it('editing to it', async () => {
    requests.get.query.mockResolvedValue(got({ open: request() }));
    requests.options.query.mockResolvedValue({ times: [{ ...friday, own: false }] });
    requests.edit.mutate.mockRejectedValueOnce(refused());
    await renderIn('rtl', card());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('weeklyTimes.request.edit') }),
    );
    await fireEvent.press(await screen.findByRole('button', { name: labelOf('rtl', friday) }));
    expect(await screen.findByText(words())).toBeTruthy();
  });
});
