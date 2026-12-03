// 006:T043 (B-MW lane f; SRS DEC-123 to DEC-125; FR-774 to FR-786, FR-790; owner-decisions §C2, §C3,
// §E 30, §E 32, §G 35): the student's time requests on the enrollment screen, in Arabic and English.
// The open request: his own waiting until when, edit and withdraw within the grace minutes, the edit's
// times with his own faded; the teacher's, accept and refuse; a proposed time gone, «الموعد لم يعد
// متاحًا»; the rate limit's line. The «الشهر القادم» section: the times that renew and the price in
// numbers; the removal a quiet link, never a button; the reduced line and its take-back; a lowered
// cap's choice; an add request from the next month's options; the count's wait fading the buttons.
import type {
  TimeRequestGetOutput,
  TimeRequestNextMonthOutput,
  TimeRequestView,
} from '@ijazah/contracts';
import { timeRequestNextLeavingInput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters } from '@ijazah/money';
import { addSeconds } from '@ijazah/time';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import {
  formatDate,
  formatPounds,
  formatTime,
  formatWallClock,
  formatWeekday,
} from '../../../lib/formatters';
import { apiError, fakeApi, type Procedure } from '../../shared/__tests__/api-double';
import { NextMonthSection } from './components/NextMonthSection';
import { TimeRequestCard } from './components/TimeRequestCard';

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
  'get' | 'nextMonth' | 'options' | 'nextOptions' | 'edit' | 'withdraw' | 'accept' | 'refuse' | 'sendNext' | 'nextLeaving',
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
  current: { sessionCount: 8, total_piasters: 80_000 },
  next: { sessionCount: 12, sessionPrice_piasters: 10_000, total_piasters: 120_000 },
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
const button = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });

let queries: QueryClient;
const card = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <TimeRequestCard enrollmentId={ENROLLMENT_ID} zone={ZONE} />
  </QueryClientProvider>
);
const next = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <NextMonthSection enrollmentId={ENROLLMENT_ID} zone={ZONE} />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockKey = 0;
  const procedure = () => ({ query: jest.fn(async () => undefined), mutate: jest.fn(async () => undefined) }) as unknown as { query: Procedure; mutate: Procedure };
  requests = {
    get: procedure(),
    nextMonth: procedure(),
    options: procedure(),
    nextOptions: procedure(),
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
  for (const write of ['edit', 'withdraw', 'accept', 'refuse', 'sendNext', 'nextLeaving'] as const) {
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
      expect(screen.getByText(said(direction, 'weeklyTimes.request.grace', { count: 10 }))).toBeTruthy();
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
    await fireEvent.press(await screen.findByRole('button', { name: ar('weeklyTimes.request.withdraw') }));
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
    await fireEvent.press(await screen.findByRole('button', { name: ar('weeklyTimes.request.edit') }));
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

  it('the teacher’s: accept and refuse, no withdraw; accept sends keyed', async () => {
    requests.get.query.mockResolvedValue(got({ open: request({ sentBy: 'teacher' }) }));
    await inBothDirections(card, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'weeklyTimes.request.title'))).toBeTruthy();
      expect(button(direction, 'weeklyTimes.request.accept')).toBeTruthy();
      expect(button(direction, 'weeklyTimes.request.refuse')).toBeTruthy();
      expect(button(direction, 'weeklyTimes.request.withdraw')).toBeNull();
    });
    await renderIn('rtl', card());
    await fireEvent.press(await screen.findByRole('button', { name: ar('weeklyTimes.request.accept') }));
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
    expect(await screen.findByText(ar('weeklyTimes.request.unavailable'))).toBeTruthy();
    expect(button('rtl', 'weeklyTimes.request.accept')?.props.accessibilityState).toMatchObject({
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
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.nextMonth.price', {
            currentCount: 8,
            price: formatPounds(piasters(10_000), locale),
            currentTotal: formatPounds(piasters(80_000), locale),
            nextCount: 12,
            nextTotal: formatPounds(piasters(120_000), locale),
          }),
        ),
      ).toBeTruthy();
      const reduce = said(direction, 'weeklyTimes.nextMonth.reduce');
      expect(screen.getByRole('link', { name: reduce })).toBeTruthy();
      expect(screen.queryByRole('button', { name: reduce })).toBeNull();
    });
  });

  it('the removal: marks the times that leave, at least one kept, sent with no request', async () => {
    requests.nextMonth.query.mockResolvedValue(section());
    await renderIn('rtl', next());
    await fireEvent.press(await screen.findByRole('link', { name: ar('weeklyTimes.nextMonth.reduce') }));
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
    expect(await screen.findByText(ar('weeklyTimes.nextMonth.capLowered', { cap: 2 }))).toBeTruthy();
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
    await fireEvent.press(await screen.findByRole('button', { name: ar('weeklyTimes.nextMonth.add') }));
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

  it('a swap: the time replaced first, then the options for it', async () => {
    requests.nextMonth.query.mockResolvedValue(section());
    requests.nextOptions.query.mockResolvedValue({ times: [{ ...friday, own: false }] });
    await renderIn('rtl', next());
    await fireEvent.press(await screen.findByRole('button', { name: ar('weeklyTimes.nextMonth.swap') }));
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
      expect(button(direction, 'weeklyTimes.nextMonth.add')?.props.accessibilityState).toMatchObject({
        disabled: true,
      });
      expect(button(direction, 'weeklyTimes.nextMonth.swap')?.props.accessibilityState).toMatchObject({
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
    await fireEvent.press(await screen.findByRole('button', { name: ar('weeklyTimes.nextMonth.add') }));
    await fireEvent.press(await screen.findByRole('button', { name: labelOf('rtl', friday) }));
    expect(await screen.findByText(ar('weeklyTimes.request.rateLimited'))).toBeTruthy();
  });
});
