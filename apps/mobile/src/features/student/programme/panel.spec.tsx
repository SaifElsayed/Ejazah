// 006:T019 (FR-706, FR-706b, FR-710, FR-713, FR-713a, FR-715, FR-716, FR-726, FR-BOOK-19): the
// student's programme on the enrollment's page, in Arabic and English, read from `programme.get`.
// The offer with its total, its months and its deadline as a date and a time; «pay in full» or
// «pay monthly», the consent line on «monthly» only, unticked; the cancellation behind a dialog.
// While the teacher's payment details are unverified (`payeePending`) the line and no pay button;
// while an administrator decides (`payBlocked`) its line, no pay button, the cancellation kept. A
// running programme: the months paid and the next due; «renew now» with no card, «pay now» and
// «change card» with one, from `renewOpen`, «change card» behind the same consent line, unticked and
// required (PR #161 r1 Follow-up 1 (a)); none while `payeePending` or `chargePending`, each with
// its line; the automatic renewal's off row only while a card is saved, behind a dialog. Paused
// since when; the teacher unavailable. Each payment opens the gateway's hosted page through the
// checkout's `hosted.ts`, and once it closes the student stays on the page, read again, never sent to
// `processing` or its «payment success» (Q-A1 (a), R-HONEST-1). The cancellation is worded as declining
// the offer; refused `payment_processing`, it says so. An enrollment that is no programme (NOT_FOUND)
// shows none of it. After lane s's contract (B-P4, Q-3 (a), Q-5 (b), Q-4 (a)): the panel hangs on the
// enrollment's `programme` marker, and an enrollment without one reads no `programme.get`; the
// reminder «ادفع قبل {date} {time}» shows from the marker's `payReminderFrom` while `offered`, never
// with no instant or before it; a programme of more than 51 sessions is drawn.
import {
  AUTO_RENEW_CONSENT_VERSION,
  enrollmentsGetOutput,
  type EnrollmentsGetOutput,
  type ListedSession,
  type MeOutput,
  type ProgrammeGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import {
  formatDate,
  formatMoney,
  formatNumber,
  formatTime,
  formatWallClock,
  formatWeekday,
  formatWeekdayDate,
} from '../../../lib/formatters';
import { pricingRefusalKey } from '../../../lib/play-country';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { EnrollmentDetail } from '../enrollments';

let mockApi = fakeApi();
// 006:T035 follow-up (B-FA lane p, 2026-12-02): the screen asks for pushes once the enrollment is read
// (`useAskForPush`), and the real binding's first `require('expo-notifications')` held this file's first
// render about 1.2 s (122 ms with the stand-in), past `findByText`'s 1 s. Pushes are not under test here.
jest.mock('../../shared/push/binding', () => {
  const actual = jest.requireActual<typeof import('../../shared/push/binding')>(
    '../../shared/push/binding',
  );
  return { ...actual, pushBinding: actual.standInPush };
});
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const mockRouter = { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() };
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockRouter.push(route),
    navigate: (route: unknown) => mockRouter.navigate(route),
    replace: (route: unknown) => mockRouter.replace(route),
    back: () => mockRouter.back(),
  },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));
const mockOpenAuth = jest.fn(async (_url: string, _back: string) => ({ type: 'cancel' }));
jest.mock('expo-web-browser', () => ({
  openAuthSessionAsync: (url: string, back: string) => mockOpenAuth(url, back),
}));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `programme-key-${++mockKey}` }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const TEACHER = 'الشيخ أحمد المصري';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const CHECKOUT_URL = 'https://pay.ijazah.test/checkout/p1';

const assessment: ListedSession = {
  sessionId: '0193a6f0-0000-7000-8000-000000000501',
  sequenceNumber: 1,
  localDate: '2026-11-19',
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt: '2026-11-19T18:00:00.000Z',
  endsAt: '2026-11-19T18:30:00.000Z',
  status: 'done',
  pendingCancellation: false,
  disputed: false,
};

/** The programme's enrollment, `ijazah_track`, confirmed on its assessment. */
const detail: EnrollmentsGetOutput = {
  enrollmentId: ENROLLMENT_ID,
  teacher: {
    teacherId: '0193a6f0-0000-7000-8000-0000000000d1',
    displayName: TEACHER,
    displayNameOrNull: TEACHER,
    deleted: false,
  },
  summary: { subject: QURAN, track: 'ijazah_track', sessionCount: 1, sessionDurationMinutes: 30 },
  status: 'confirmed',
  paused: false,
  last: assessment,
  upcoming: 0,
  completed: 1,
  remaining: 0,
  sessions: [assessment],
  complaintOpen: false,
  ijazahRequest: null,
  programme: { state: 'active', payBy: null, payReminderFrom: null },
};

/** An ijazah-track enrollment that is no programme: no marker (a pre-switch package). */
const { programme: _marker, ...notAProgramme } = detail;

const OFFER = {
  // 006:T046 (FR-795, FR-797): the notes; the deprecated three carry text of their own here, so the
  // screens are seen to read `assessmentNotes`.
  assessmentNotes: 'حافظ لعشرة أجزاء، وجاهز للإجازة بعد المراجعة',
  level: 'نص قديم مهمل',
  readiness: 'نص قديم مهمل',
  expectedLength: 'نص قديم مهمل',
  durationMinutes: 60,
  sessionCount: 40,
  total_piasters: 1_000_000,
  sessionPrice_piasters: 25_000,
  offeredAt: '2026-11-23T16:00:00.000Z',
} as const;
const CARD = { last4: '4242', brand: 'Visa' } as const;
/** Thursday 18:00 in Cairo: the offer of Monday 18:00 plus its 72 hours (006:T035). */
const PAY_BY = '2026-11-26T16:00:00.000Z';
const NEXT_DUE = '2026-12-21T18:00:00.000Z';
const SINCE = '2026-12-21T18:00:00.000Z';

function programme(of: Partial<ProgrammeGetOutput> = {}): ProgrammeGetOutput {
  return {
    state: 'active',
    offerDueAt: '2026-11-20T18:30:00.000Z',
    payBy: PAY_BY,
    offer: OFFER,
    plan: 'monthly',
    monthsPaid: 2,
    monthCount: 10,
    nextDueAt: NEXT_DUE,
    paused: null,
    renewOpen: false,
    chargePending: false,
    payeePending: false,
    payBlocked: false,
    teacherUnavailable: false,
    card: null,
    stopRequestFrom: null,
    payReminderFrom: null,
    // B-P4 round 2 (Q-B2 (a), Q-B3 (a); rule d): the teacher's two fields, none to the student.
    offerTerms: null,
    stopRequestOpen: false,
    ...of,
  };
}
const offered = (of: Partial<ProgrammeGetOutput> = {}) =>
  programme({ state: 'offered', plan: null, monthsPaid: 0, nextDueAt: null, ...of });

const me = { userId: '0193a6f0-0000-7000-8000-000000000001', timezone: CAIRO } as MeOutput;
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const when = (direction: Direction, instant: string) =>
  said(direction, 'common.format.dateTime', {
    date: formatWeekdayDate(instant, CAIRO, localeOf(direction)),
    time: formatTime(instant, CAIRO, localeOf(direction)),
  });
const button = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });
const get = () => mockApi.api.programme.get.query;
/** The hosted page opened, and `programme.get` was read after it closed. */
const readAfterTheHostedPage = () => {
  const opened = mockOpenAuth.mock.invocationCallOrder.at(-1);
  const read = get().mock.invocationCallOrder.at(-1);
  return opened !== undefined && read !== undefined && read > opened;
};

let queries: QueryClient;
const ui = () => (
  <QueryClientProvider client={queries}>
    <EnrollmentDetail />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockKey = 0;
  for (const call of Object.values(mockRouter)) call.mockReset();
  mockOpenAuth.mockClear();
  Object.assign(mockApi.api.account, {
    pushToken: { register: { mutate: jest.fn(async () => undefined) } },
  });
  mockApi.api.enrollments.get.query.mockResolvedValue(detail);
  mockApi.api.programme.pay.mutate.mockResolvedValue({ checkoutUrl: CHECKOUT_URL });
  mockApi.api.programme.renew.mutate.mockResolvedValue({ checkoutUrl: CHECKOUT_URL });
  mockApi.api.programme.autoRenewOff.mutate.mockResolvedValue({ ok: true });
  mockApi.api.programme.cancel.mutate.mockResolvedValue({ ok: true });
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  onlineManager.setOnline(true);
  queries.clear();
});

/** One weekly time of the enrollment, as `programme.timeRequests.get` answers it. */
const oneWeeklyTime = () =>
  Object.assign(mockApi.api.programme, {
    timeRequests: {
      get: {
        query: jest.fn(async () => ({
          open: null,
          nextAllowedAt: null,
          times: [
            {
              slotId: '0193a6f0-0000-7000-8000-000000000801',
              dayOfWeek: 0,
              startTimeLocal: '20:00',
              position: 1,
              heldUntil: null,
            },
          ],
        })),
      },
    },
  });
/** 006:T075: Egypt's amounts as served, in pounds, its own currency. */
const egp = (minor: number) => ({ currency: 'EGP' as const, amount_minor: minor });
const pounds = (amount: number, locale: 'ar' | 'en') => formatMoney(egp(amount), locale);
/** 10,000 less the 500 paid, by ten months of 950, as Egypt's offer is quoted. */
const QUOTED = {
  ...OFFER,
  price: {
    unit: egp(25_000),
    total: egp(1_000_000),
    assessmentPaid: egp(50_000),
    rest: egp(950_000),
    months: { count: 10, month: egp(95_000), last: egp(95_000), total: egp(950_000) },
  },
};
/** 006:T051: an offer whose amounts are known, 9,500 over forty sessions once a week: 950 a month. */
const withAmounts = () => {
  oneWeeklyTime();
  get().mockResolvedValue(offered({ assessmentPaid_piasters: 50_000, offer: QUOTED }));
};
const CONSENTS = {
  autoRenew: {
    textVersion: AUTO_RENEW_CONSENT_VERSION,
    amount: { currency: 'EGP', amount_minor: 95_000 },
  },
  terms: { termsVersion: '2026-10' },
} as const;
const bothTicks = async () => {
  await waitFor(() => expect(screen.queryAllByRole('checkbox')).toHaveLength(2));
  return screen.getAllByRole('checkbox');
};
const payButton = (direction: Direction, amount: number) =>
  screen.queryByRole('button', {
    name: said(direction, 'programme.student.pay.amount', {
      amount: pounds(amount, localeOf(direction)),
    }),
  });

/**
 * The panel has drawn: its title; or, 002:T237, the offer's own page (`soffer`), titled in its bar,
 * which the details open in place of the panel while an offer waits.
 */
const shown = async (direction: Direction) =>
  waitFor(() =>
    expect(
      screen.queryAllByRole('header', {
        name: said(direction, 'programme.student.title', { track: 'ijazah_track' }),
      }).length +
        screen.queryAllByRole('header', {
          name: said(direction, 'programme.student.offer.title', { gender: 'male' }),
        }).length +
        // 002:T266 (PR #185 r1 m7): «الدفع الشهري» stands with no heading over it.
        screen.queryAllByRole('header', {
          name: said(direction, 'programme.student.monthly.title'),
        }).length,
    ).toBeGreaterThan(0),
  );

describe('the offer (FR-706, FR-710, FR-713)', () => {
  // 006:T050's R2 frame (rule d): the rows «مدة الحلقة» and «عدد الحلقات» in place of the package line,
  // no months row, and the deadline as a date and a time in its line.
  it('shows the offer: its texts, sessions, total, months and the deadline as a date and a time', async () => {
    const unpaid = { ...QUOTED.price, assessmentPaid: egp(0), rest: egp(1_000_000) };
    const { months: _months, ...inFull } = unpaid;
    get().mockResolvedValue(offered({ offer: { ...OFFER, price: inFull } }));
    await inBothDirections(ui, async (_rendered, direction) => {
      const locale = localeOf(direction);
      await shown(direction);
      // 002:T237: the offer's own page names it in its bar and draws no state badge (`soffer`).
      expect(
        screen.getByRole('header', {
          name: said(direction, 'programme.student.offer.title', { gender: 'male' }),
        }),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'programme.student.state.offered'))).toBeNull();
      // 006:T046 (FR-795): the notes under their label; the deprecated words never shown.
      expect(screen.getByText(said(direction, 'programme.student.offer.notes'))).toBeTruthy();
      expect(screen.getByText(OFFER.assessmentNotes)).toBeTruthy();
      expect(screen.queryByText(OFFER.level)).toBeNull();
      expect(
        screen.getByText(said(direction, 'common.format.duration', { minutes: 60 })),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'common.format.sessions', { count: 40 })),
      ).toBeTruthy();
      expect(screen.getByText(pounds(1_000_000, locale))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'programme.student.offer.deadline', { when: when(direction, PAY_BY) }),
        ),
      ).toBeTruthy();
      // 006:T075: the quoted rest on the button.
      expect(payButton(direction, 1_000_000)).toBeTruthy();
      expect(button(direction, 'programme.student.cancel.action')).toBeTruthy();
    });
  });

  // 006:T051 (rule d): the consent is two ticks, drawn once the month's amount is known (the fee paid
  // and the weekly times, here one); their words and their rule are `auto-renew-consent.spec.tsx`'s.
  it('no tick on in full; «monthly» shows both unticked', async () => {
    withAmounts();
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.queryAllByRole('checkbox')).toEqual([]);
      await fireEvent.press(
        screen.getByRole('radio', { name: said(direction, 'programme.student.pay.planMonthly') }),
      );
      await bothTicks();
      for (const tick of screen.getAllByRole('checkbox')) {
        expect(tick.props.accessibilityState).toMatchObject({ checked: false });
      }
      expect(payButton(direction, 95_000)).toBeTruthy();
      expect(payButton(direction, 950_000)).toBeNull();
    });
  });

  it('pays monthly with the consent given, opens the hosted page, then stays here and reads again', async () => {
    withAmounts();
    await renderIn('rtl', ui());
    await shown('rtl');
    await fireEvent.press(
      screen.getByRole('radio', { name: ar('programme.student.pay.planMonthly') }),
    );
    for (const tick of await bothTicks()) await fireEvent.press(tick);
    await fireEvent.press(payButton('rtl', 95_000)!);
    await waitFor(() => expect(readAfterTheHostedPage()).toBe(true));
    expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      plan: 'monthly',
      saveCard: true,
      consents: CONSENTS,
      // 006:T060: the quoted offer's total as shown.
      quotedTotal: egp(1_000_000),
      idempotencyKey: 'programme-key-1',
    });
    expect(mockOpenAuth).toHaveBeenCalledWith(CHECKOUT_URL, 'ijazah://checkout/return');
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('monthly with the box left unticked sends saveCard: false (renewed by hand)', async () => {
    get().mockResolvedValue(offered());
    await renderIn('rtl', ui());
    await shown('rtl');
    await fireEvent.press(
      screen.getByRole('radio', { name: ar('programme.student.pay.planMonthly') }),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: ar('programme.student.pay.monthly') }),
    );
    await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalled());
    expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ plan: 'monthly', saveCard: false }),
    );
  });

  it('in full sends saveCard: false, even after both were ticked on «monthly»', async () => {
    withAmounts();
    await renderIn('rtl', ui());
    await shown('rtl');
    await fireEvent.press(
      screen.getByRole('radio', { name: ar('programme.student.pay.planMonthly') }),
    );
    for (const tick of await bothTicks()) await fireEvent.press(tick);
    await fireEvent.press(
      screen.getByRole('radio', { name: ar('programme.student.pay.planInFull') }),
    );
    await fireEvent.press(payButton('rtl', 950_000)!);
    await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalled());
    expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ plan: 'in_full', saveCard: false }),
    );
  });

  // 006:T030 (B-FA; SRS DEC-116, FR-753; ERD §15 rule 92): a recitation offer has no months
  // (`monthCount` null, `programmes.service.ts:801`) and is paid in full only (`in_full_only`).
  it('a recitation offer (no months) offers «pay in full» alone: no plan choice, no months row', async () => {
    get().mockResolvedValue(offered({ monthCount: null }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.queryAllByRole('radio')).toHaveLength(0);
      // 006:T050's R2 frame (rule d): no plan field, the renewal line in its place.
      expect(screen.queryByText(said(direction, 'programme.student.pay.plan'))).toBeNull();
      expect(button(direction, 'programme.student.pay.monthly')).toBeNull();
      expect(button(direction, 'programme.student.pay.inFull')).toBeTruthy();
    });
    await renderIn('rtl', ui());
    await shown('rtl');
    await fireEvent.press(screen.getByRole('button', { name: ar('programme.student.pay.inFull') }));
    await waitFor(() => expect(mockApi.api.programme.pay.mutate).toHaveBeenCalled());
    expect(mockApi.api.programme.pay.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ plan: 'in_full', saveCard: false }),
    );
  });

  it('no pay button while payeePending: the line, the cancellation kept', async () => {
    get().mockResolvedValue(offered({ payeePending: true }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(said(direction, 'programme.student.payeePending'))).toBeTruthy();
      expect(button(direction, 'programme.student.pay.inFull')).toBeNull();
      expect(button(direction, 'programme.student.pay.monthly')).toBeNull();
      expect(screen.queryByRole('radio')).toBeNull();
      expect(button(direction, 'programme.student.cancel.action')).toBeTruthy();
    });
  });

  it('no pay button while payBlocked: the administration’s line, the cancellation kept', async () => {
    get().mockResolvedValue(offered({ payBlocked: true }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(said(direction, 'programme.student.payBlocked'))).toBeTruthy();
      expect(button(direction, 'programme.student.pay.inFull')).toBeNull();
      expect(button(direction, 'programme.student.pay.monthly')).toBeNull();
      expect(button(direction, 'programme.student.cancel.action')).toBeTruthy();
    });
  });

  it('cancels behind a dialog that says the fee is kept', async () => {
    get().mockResolvedValue(offered({ payBlocked: true }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'programme.student.cancel.action') }),
      );
      expect(
        screen.getByText(said(direction, 'programme.student.cancel.dialog.text')),
      ).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', {
          name: said(direction, 'programme.student.cancel.dialog.confirm'),
        }),
      );
      await waitFor(() => expect(mockApi.api.programme.cancel.mutate).toHaveBeenCalled());
    });
    expect(mockApi.api.programme.cancel.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      idempotencyKey: expect.stringMatching(/^programme-key-/),
    });
  });

  it('a declining refused payment_processing says the payment is being confirmed, not the generic error', async () => {
    get().mockResolvedValue(offered());
    mockApi.api.programme.cancel.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'cause', code: 'payment_processing' }]),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'programme.student.cancel.action') }),
      );
      await fireEvent.press(
        screen.getByRole('button', {
          name: said(direction, 'programme.student.cancel.dialog.confirm'),
        }),
      );
      expect(
        await screen.findByText(said(direction, 'programme.student.cancel.paymentProcessing')),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'common.state.actionError'))).toBeNull();
    });
  });

  it('another refusal of the declining is the generic error', async () => {
    get().mockResolvedValue(offered());
    mockApi.api.programme.cancel.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'cause', code: 'assessment_not_settled' }]),
    );
    await renderIn('rtl', ui());
    await shown('rtl');
    await fireEvent.press(
      screen.getByRole('button', { name: ar('programme.student.cancel.action') }),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: ar('programme.student.cancel.dialog.confirm') }),
    );
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(screen.queryByText(ar('programme.student.cancel.paymentProcessing'))).toBeNull();
  });

  it('PREVIOUS_CHECKOUT goes to the previous checkout; another refusal is said in place', async () => {
    get().mockResolvedValue(offered());
    mockApi.api.programme.pay.mutate.mockRejectedValueOnce(apiError('PREVIOUS_CHECKOUT'));
    mockApi.api.programme.pay.mutate.mockRejectedValueOnce(
      apiError('CONFLICT', [{ path: 'cause', code: 'pay_by_passed' }]),
    );
    await renderIn('rtl', ui());
    await shown('rtl');
    const pay = () =>
      fireEvent.press(screen.getByRole('button', { name: ar('programme.student.pay.inFull') }));
    await pay();
    await waitFor(() =>
      expect(mockRouter.push).toHaveBeenCalledWith('/(student)/checkout/previous'),
    );
    await pay();
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(mockOpenAuth).not.toHaveBeenCalled();
  });
});

describe('a payment refused for the country or its currency (PR #176 r1 Major 3)', () => {
  const REFUSALS = [
    'country_off',
    'rate_missing',
    'country_unknown',
    'currency_not_chargeable',
  ] as const;

  it.each(REFUSALS)('says why, on pay and on renew: %s', async (code) => {
    const refusal = apiError('CONFLICT', [{ path: 'cause', code }]);
    const words = ar(pricingRefusalKey(code));
    get().mockResolvedValue(offered());
    mockApi.api.programme.pay.mutate.mockRejectedValue(refusal);
    const view = await renderIn('rtl', ui());
    await shown('rtl');
    await fireEvent.press(screen.getByRole('button', { name: ar('programme.student.pay.inFull') }));
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByText(ar('common.state.actionError'))).toBeNull();
    await view.unmount();

    queries.removeQueries({ queryKey: ['student'] });
    get().mockResolvedValue(programme({ renewOpen: true, card: CARD }));
    mockApi.api.programme.renew.mutate.mockRejectedValue(refusal);
    await renderIn('rtl', ui());
    await shown('rtl');
    await fireEvent.press(
      screen.getByRole('button', { name: ar('programme.student.renew.payNow') }),
    );
    expect(await screen.findByText(words)).toBeTruthy();
    expect(screen.queryByText(ar('common.state.actionError'))).toBeNull();
  });
});

describe('a running programme (FR-713a, FR-715, FR-716, FR-726)', () => {
  // 006:T050's R2 frame «الدفع الشهري» (rule d): the months paid and the next month as rows, the
  // next month by its date.
  it('the months paid and the next due as a date and a time', async () => {
    get().mockResolvedValue(programme());
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      // 002:T266 (PR #185 r1 m7): titled once, by «الدفع الشهري» alone.
      expect(screen.queryByText(said(direction, 'programme.student.state.active'))).toBeNull();
      expect(screen.getByText(said(direction, 'programme.student.monthly.title'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'programme.student.monthly.paid'))).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'common.format.progress', { done: 2, total: 10 })),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'programme.student.monthly.due', {
            date: formatDate(NEXT_DUE, CAIRO, localeOf(direction)),
          }),
        ),
      ).toBeTruthy();
      // No offer part once paid.
      expect(button(direction, 'programme.student.pay.inFull')).toBeNull();
      expect(button(direction, 'programme.student.cancel.action')).toBeNull();
    });
  });

  it('«renew now» with no card saved, sent without saving one', async () => {
    get().mockResolvedValue(programme({ renewOpen: true }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(button(direction, 'programme.student.renew.now')).toBeTruthy();
      expect(button(direction, 'programme.student.renew.payNow')).toBeNull();
      expect(button(direction, 'programme.student.renew.changeCard')).toBeNull();
    });
    await renderIn('rtl', ui());
    await shown('rtl');
    await fireEvent.press(screen.getByRole('button', { name: ar('programme.student.renew.now') }));
    await waitFor(() => expect(readAfterTheHostedPage()).toBe(true));
    expect(mockApi.api.programme.renew.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      saveCard: false,
      idempotencyKey: 'programme-key-1',
    });
    expect(mockOpenAuth).toHaveBeenCalledWith(CHECKOUT_URL, 'ijazah://checkout/return');
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('«pay now» and «change card» with a card saved; change card saves the new one', async () => {
    get().mockResolvedValue(programme({ renewOpen: true, card: CARD }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(button(direction, 'programme.student.renew.payNow')).toBeTruthy();
      expect(button(direction, 'programme.student.renew.changeCard')).toBeTruthy();
      expect(button(direction, 'programme.student.renew.now')).toBeNull();
    });
    // 006:T051 (rule d): the two ticks, with the month's amount.
    oneWeeklyTime();
    get().mockResolvedValue(
      programme({ renewOpen: true, card: CARD, assessmentPaid_piasters: 50_000, offer: QUOTED }),
    );
    queries.removeQueries({ queryKey: ['student'] });
    await renderIn('rtl', ui());
    await shown('rtl');
    // 006:T050's rest (rule d): «change card» opens its sheet, the consent and «continue» in it.
    await fireEvent.press(
      screen.getByRole('button', { name: ar('programme.student.renew.changeCard') }),
    );
    for (const tick of await bothTicks()) await fireEvent.press(tick);
    await fireEvent.press(
      screen.getByRole('button', { name: ar('programme.student.renew.continue') }),
    );
    await waitFor(() => expect(readAfterTheHostedPage()).toBe(true));
    expect(mockApi.api.programme.renew.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      saveCard: true,
      consents: CONSENTS,
      idempotencyKey: 'programme-key-1',
    });
  });

  // PR #161 r1 Follow-up 1 (a): FR-713's consent line before the new card is saved.
  it('«change card» shows both ticks unticked; unticked, it sends nothing, and «pay now» needs no tick', async () => {
    oneWeeklyTime();
    get().mockResolvedValue(
      programme({ renewOpen: true, card: CARD, assessmentPaid_piasters: 50_000, offer: QUOTED }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      await fireEvent.press(
        screen.getByRole('button', {
          name: said(direction, 'programme.student.renew.changeCard'),
        }),
      );
      for (const tick of await bothTicks()) {
        expect(tick.props.accessibilityState).toMatchObject({ checked: false });
      }
    });
    await renderIn('rtl', ui());
    await shown('rtl');
    await fireEvent.press(
      screen.getByRole('button', { name: ar('programme.student.renew.changeCard') }),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: ar('programme.student.renew.continue') }),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: ar('programme.student.renew.payNow') }),
    );
    await waitFor(() => expect(readAfterTheHostedPage()).toBe(true));
    expect(mockApi.api.programme.renew.mutate).toHaveBeenCalledTimes(1);
    expect(mockApi.api.programme.renew.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      saveCard: false,
      idempotencyKey: 'programme-key-1',
    });
  });

  it('no pay now or change card while payeePending: the line instead', async () => {
    get().mockResolvedValue(programme({ renewOpen: true, card: CARD, payeePending: true }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(said(direction, 'programme.student.payeePending'))).toBeTruthy();
      expect(button(direction, 'programme.student.renew.payNow')).toBeNull();
      expect(button(direction, 'programme.student.renew.changeCard')).toBeNull();
      expect(button(direction, 'programme.student.renew.now')).toBeNull();
    });
  });

  it('no renewal while chargePending: the line that this month’s charge is under way', async () => {
    get().mockResolvedValue(programme({ renewOpen: true, card: CARD, chargePending: true }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(said(direction, 'programme.student.chargePending'))).toBeTruthy();
      expect(button(direction, 'programme.student.renew.payNow')).toBeNull();
      expect(button(direction, 'programme.student.renew.changeCard')).toBeNull();
    });
  });

  // 006:T050's R2 frame «إيقاف التجديد التلقائي» (rule d): the saved card as a row; «إيقاف» and its
  // dialog as before (no charge line: the owner's word of 2026-12-13 under 006:T051).
  it('the automatic renewal: the card by its brand and last four, turned off behind a sheet', async () => {
    get().mockResolvedValue(programme({ card: CARD }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(said(direction, 'programme.student.monthly.card'))).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('link', { name: said(direction, 'programme.student.autoRenew.off') }),
      );
      expect(
        screen.getByText(said(direction, 'programme.student.autoRenew.dialog.text')),
      ).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', {
          name: said(direction, 'programme.student.autoRenew.dialog.confirm'),
        }),
      );
      await waitFor(() => expect(mockApi.api.programme.autoRenewOff.mutate).toHaveBeenCalled());
    });
    expect(mockApi.api.programme.autoRenewOff.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      idempotencyKey: expect.stringMatching(/^programme-key-/),
    });
  });

  it('no off row without a card', async () => {
    get().mockResolvedValue(programme({ card: null }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(
        screen.queryByRole('link', { name: said(direction, 'programme.student.autoRenew.off') }),
      ).toBeNull();
    });
  });

  it('paused: the line with since when, and the renewal', async () => {
    get().mockResolvedValue(
      programme({ state: 'paused', paused: { since: SINCE }, renewOpen: true }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(said(direction, 'programme.student.state.paused'))).toBeTruthy();
      // 006:T050's R2 frame «متوقف حتى الدفع» (rule d): since its date.
      expect(
        screen.getByText(
          said(direction, 'programme.student.paused', {
            date: formatDate(SINCE, CAIRO, localeOf(direction)),
          }),
        ),
      ).toBeTruthy();
      expect(button(direction, 'programme.student.renew.now')).toBeTruthy();
    });
  });

  // 002:T256 (the phones day, 2026-12-06): a recitation enrollment was titled by the ijazah.
  it('is titled by the enrollment’s own track', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue({
      ...detail,
      summary: { ...detail.summary, track: 'recitation' },
    });
    // 002:T266 (m7): paused, whose line keeps the heading over it.
    get().mockResolvedValue(programme({ state: 'paused', paused: { since: SINCE } }));
    await inBothDirections(ui, async (_rendered, direction) => {
      const title = (track: string) => said(direction, 'programme.student.title', { track });
      expect(await screen.findByRole('header', { name: title('recitation') })).toBeTruthy();
      expect(screen.queryByRole('header', { name: title('ijazah_track') })).toBeNull();
    });
  });

  // 006:T076 (T073): a pause because the student's currency cannot be charged says why, in place of
  // the pause's line; any other pause reads as above.
  it('paused for the currency: why, not the pause’s line', async () => {
    get().mockResolvedValue(
      programme({
        state: 'paused',
        paused: { since: SINCE, cause: 'currency_not_chargeable' },
        renewOpen: true,
      }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(said(direction, 'programme.student.pausedCurrency'))).toBeTruthy();
      expect(
        screen.queryByText(
          said(direction, 'programme.student.paused', {
            date: formatDate(SINCE, CAIRO, localeOf(direction)),
          }),
        ),
      ).toBeNull();
    });
  });

  it('the teacher unavailable (FR-BOOK-19)', async () => {
    get().mockResolvedValue(programme({ teacherUnavailable: true }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(
        screen.getByText(said(direction, 'programme.student.unavailable', { gender: 'male' })),
      ).toBeTruthy();
    });
  });
});

describe('an enrollment that is not a programme', () => {
  it('no programme panel on a non-programme enrollment: no marker, programme.get never read', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(notAProgramme);
    get().mockResolvedValue(programme());
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(TEACHER)).toBeTruthy();
      expect(
        screen.queryByRole('header', {
          name: said(direction, 'programme.student.title', { track: 'ijazah_track' }),
        }),
      ).toBeNull();
    });
    expect(get()).not.toHaveBeenCalled();
  });
});

describe('the reminder before the 72 hours end (FR-708, SRS DEC-114)', () => {
  /** The phone's clock is real here: an instant long past, and one far ahead. */
  const PAST = '2026-01-01T00:00:00.000Z';
  const FUTURE = '2099-01-01T00:00:00.000Z';
  const reminder = (direction: Direction) =>
    said(direction, 'programme.student.payReminder', {
      date: formatWeekdayDate(PAY_BY, CAIRO, localeOf(direction)),
      time: formatTime(PAY_BY, CAIRO, localeOf(direction)),
    });
  const withMarker = (payReminderFrom: string | null, state: 'offered' | 'active' = 'offered') =>
    mockApi.api.enrollments.get.query.mockResolvedValue({
      ...detail,
      programme: { state, payBy: PAY_BY, payReminderFrom },
    });

  it('from payReminderFrom on: «pay before» with payBy as a date and a time', async () => {
    withMarker(PAST);
    get().mockResolvedValue(offered({ payReminderFrom: PAST }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(reminder(direction))).toBeTruthy();
    });
  });

  it('no line when payReminderFrom is null', async () => {
    withMarker(null);
    get().mockResolvedValue(offered());
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.queryByText(reminder(direction))).toBeNull();
    });
  });

  it('no line when payReminderFrom is in the future', async () => {
    withMarker(FUTURE);
    get().mockResolvedValue(offered({ payReminderFrom: FUTURE }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.queryByText(reminder(direction))).toBeNull();
    });
  });
});

describe('a programme of more than 51 sessions (Q-4 (a))', () => {
  it('an answer with 61 sessions is a valid enrollment, drawn with its count and its programme', async () => {
    const long = enrollmentsGetOutput.parse({
      ...detail,
      summary: { ...detail.summary, sessionCount: 61, sessionDurationMinutes: 60 },
    });
    mockApi.api.enrollments.get.query.mockResolvedValue(long);
    get().mockResolvedValue(programme({ offer: { ...OFFER, sessionCount: 60 }, monthCount: 15 }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(
        screen.getByText(
          said(direction, 'common.format.packageFull', {
            // 003:T135 (rule d): named by its track, the package naming no listed riwaya here.
            subject: said(direction, 'student.discovery.tabs.ijazahTrack'),
            count: 61,
            minutes: 60,
          }),
        ),
      ).toBeTruthy();
      // 006:T050's R2 frame (rule d): the months paid as a row.
      expect(
        screen.getByText(said(direction, 'common.format.progress', { done: 2, total: 15 })),
      ).toBeTruthy();
    });
  });
});

// 006:T043 round 4 (Q-f4, owner-decisions §H 63; §H 45, §H 54 to §H 56): the offer as the student
// reads it says each time the teacher swapped, «تم تبديل [old] بـ [new]» (`offer.swaps`), and how an
// ijazah offer's sessions split into months by the enrollment's weekly times N
// (`programme.timeRequests.get` `times`, the current ones): ⌈count ÷ 4N⌉ months of 4N, the last the
// remainder. The money of each month waits for the assessment fee (Q-f3).
describe('the offer’s weekly times (006:T043; Q-f4)', () => {
  const weekly = (id: string, dayOfWeek: number, startTimeLocal = '20:00') => ({
    slotId: `0193a6f0-0000-7000-8000-0000000008${id}`,
    dayOfWeek,
    startTimeLocal,
    durationMinutes: 60,
  });
  const sunday = weekly('01', 0);
  const tuesday = weekly('02', 2);
  const thursday = weekly('03', 4);
  const friday = weekly('12', 5, '18:00');
  const timesOf = (...times: readonly ReturnType<typeof weekly>[]) =>
    Object.assign(mockApi.api.programme, {
      timeRequests: {
        get: {
          query: jest.fn(async () => ({
            open: null,
            nextAllowedAt: null,
            times: times.map(({ slotId, dayOfWeek, startTimeLocal }, index) => ({
              slotId,
              dayOfWeek,
              startTimeLocal,
              position: index + 1,
              heldUntil: null,
            })),
          })),
        },
      },
    });
  /** 006:T050's R2 frame (rule d): the months show under «طريقة الدفع» › «شهريًا» only. */
  const monthly = async (direction: Direction) =>
    fireEvent.press(
      await screen.findByRole('radio', {
        name: said(direction, 'programme.student.pay.planMonthly'),
      }),
    );
  const labelOf = (direction: Direction, of: { dayOfWeek: number; startTimeLocal: string }) =>
    said(direction, 'common.format.dateTime', {
      date: formatWeekday(of.dayOfWeek, localeOf(direction)),
      time: formatWallClock(of.startTimeLocal, localeOf(direction)),
    });

  // 006:T075 (T067's app side): an offer from before the quotes has no amount in the student's
  // currency, so none is drawn, never its pounds; its months stay offered, their sessions shown.
  it('an offer with no quote draws no amount, its months’ sessions kept', async () => {
    timesOf(sunday, tuesday, thursday);
    get().mockResolvedValue(offered({ monthCount: 4, assessmentPaid_piasters: 50_000 }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await monthly(direction);
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.offer.monthsFull', { months: 3, sessions: 12 }),
        ),
      ).toBeTruthy();
      expect(JSON.stringify(screen.toJSON())).not.toMatch(/ج\.م|EGP/);
    });
  });

  it('each swap «تم تبديل [old] بـ [new]»', async () => {
    timesOf(sunday, friday);
    get().mockResolvedValue(
      offered({ offer: { ...OFFER, swaps: [{ from: thursday, to: friday }] } }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.studentOffer.swapped', {
            old: labelOf(direction, thursday),
            new: labelOf(direction, friday),
          }),
        ),
      ).toBeTruthy();
    });
  });

  it('forty sessions on three times: three months of twelve, then a last of four', async () => {
    timesOf(sunday, tuesday, thursday);
    get().mockResolvedValue(offered({ monthCount: 4 }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      await monthly(direction);
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.offer.monthsFull', { months: 3, sessions: 12 }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'weeklyTimes.offer.monthsLast', { sessions: 4 })),
      ).toBeTruthy();
    });
  });

  it('forty sessions on two times: five months of eight, no last month', async () => {
    timesOf(sunday, tuesday);
    get().mockResolvedValue(offered({ monthCount: 5 }));
    await renderIn('rtl', ui());
    await monthly('rtl');
    expect(
      await screen.findByText(ar('weeklyTimes.offer.monthsFull', { months: 5, sessions: 8 })),
    ).toBeTruthy();
    expect(screen.queryByText(ar('weeklyTimes.offer.monthsLast', { sessions: 8 }))).toBeNull();
  });

  it('no split while the times are unread, and none on a recitation offer', async () => {
    get().mockResolvedValue(offered());
    await renderIn('rtl', ui());
    await shown('rtl');
    await monthly('rtl');
    expect(
      screen.queryByText(ar('weeklyTimes.offer.monthsFull', { months: 10, sessions: 4 })),
    ).toBeNull();
    await cleanup();
    queries.clear();
    queries.setQueryData(ME_QUERY_KEY, me);
    timesOf(sunday);
    get().mockResolvedValue(offered({ monthCount: null }));
    await renderIn('rtl', ui());
    await shown('rtl');
    await waitFor(() =>
      expect(
        (mockApi.api.programme as unknown as { timeRequests: { get: { query: jest.Mock } } })
          .timeRequests.get.query,
      ).toHaveBeenCalled(),
    );
    expect(
      screen.queryByText(ar('weeklyTimes.offer.monthsFull', { months: 10, sessions: 4 })),
    ).toBeNull();
  });

  // Q-f3 (§B 7, §H 55): each month's amount beside its line, of the rest (the total less the
  // assessment as paid, `assessmentPaid_piasters`): 10,000 with a 500 fee over 40 sessions on three
  // times is 2,850 a month, then 950. Unknown (null, a paid assessment not yet processed; or an older
  // server), the amounts hide and the sessions stay. 006:T075: the amounts as Egypt's offer is quoted.
  it('each month’s amount of the rest: 2,850, then 950', async () => {
    timesOf(sunday, tuesday, thursday);
    const months = { count: 4, month: egp(285_000), last: egp(95_000), total: egp(950_000) };
    get().mockResolvedValue(
      offered({
        monthCount: 4,
        assessmentPaid_piasters: 50_000,
        offer: { ...QUOTED, price: { ...QUOTED.price, months } },
      }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      const locale = localeOf(direction);
      await monthly(direction);
      expect(
        await screen.findByText(
          said(direction, 'weeklyTimes.offer.monthsFull', { months: 3, sessions: 12 }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(pounds(285_000, locale))).toBeTruthy();
      expect(screen.getByText(pounds(95_000, locale))).toBeTruthy();
    });
  });

  it.each<[string, Partial<ProgrammeGetOutput>]>([
    ['null', { assessmentPaid_piasters: null }],
    ['absent', {}],
  ])('no amounts while the fee as paid is %s, the sessions kept', async (_case, paid) => {
    timesOf(sunday, tuesday, thursday);
    get().mockResolvedValue(offered({ monthCount: 4, ...paid }));
    await renderIn('rtl', ui());
    await monthly('rtl');
    expect(
      await screen.findByText(ar('weeklyTimes.offer.monthsFull', { months: 3, sessions: 12 })),
    ).toBeTruthy();
    expect(screen.getByText(ar('weeklyTimes.offer.monthsLast', { sessions: 4 }))).toBeTruthy();
    // Neither the rest's months nor the whole total's (no fee taken as 0).
    for (const amount of [285_000, 95_000, 300_000, 100_000]) {
      expect(screen.queryByText(pounds(amount, 'ar'))).toBeNull();
    }
  });
});
