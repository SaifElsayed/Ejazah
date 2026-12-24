// 006:T020 (FR-705, FR-706b, FR-723, FR-726; SRS DEC-112; B-P4's conflict check, Q-2 (a), Q-3 (a)):
// the teacher's programme on `TeacherEnrollment`, in Arabic and English, read from `programme.get`
// only for an enrollment the read marks as a programme. After the delivered assessment, while
// awaiting the offer: the offer form (006:T046: the assessment notes, 1 to 1,000, at the end; the session
// length; the count 1 to 200), its deadline as a date and a time, the total and the months as
// `packages/money` computes them from the teacher's price for the length; the offer sent keyed, each
// refusal in its own words. Never the form before the assessment is delivered or once the offer is
// sent. Once offered, the offer as sent; while `payBlocked`, the administration's line. While it
// runs, the months paid and the next due; while paused, «late since». The stop request only from the
// server's `stopRequestFrom` on (none while it is null, none before it, the button drawn when the
// instant comes on an open screen): a reason form (1 to 500), `programme.request` kind `stop`, each
// refusal in its own words. No refusal button and no hint anywhere (SRS DEC-112).
// B-P4 round 2 (Q-B2 (a), Q-B3 (a)): the form only while the server answers its terms (`offerTerms`,
// null once the deadline passed); only the lengths that fit the reserved weekly time (`slotMinutes`);
// the total from the programme package's prices the server answers (`offerTerms.prices`), not the
// teacher's package list; while a stop request is open, «طلبك بانتظار قرار الإدارة» and no button.
import type {
  MeOutput,
  ProgrammeGetOutput,
  TeacherPackage,
  TeacherStudentsGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters } from '@ijazah/money';
import { addSeconds } from '@ijazah/time';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import {
  inBothDirections,
  nodesOf,
  renderIn,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import {
  formatDate,
  formatNumber,
  formatPoundAmount,
  formatPounds,
  formatTime,
  formatWallClock,
  formatWeekday,
  formatWeekdayDate,
} from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { TeacherEnrollment, TeacherOffer } from '../students';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), dismissTo: jest.fn() },
  useLocalSearchParams: () => ({ enrollmentId: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));
jest.mock('expo-linking', () => ({ openURL: jest.fn(async () => undefined) }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `programme-key-${++mockKey}` }));

const CAIRO = 'Africa/Cairo';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const STUDENT = 'يوسف أحمد';
/** The phone's clock is real here: an instant long past, and one far ahead. */
const PAST = '2026-01-01T00:00:00.000Z';
const FUTURE = '2099-01-01T00:00:00.000Z';
const OFFER_DUE = '2026-11-20T18:30:00.000Z';
const PAY_BY = '2026-11-25T16:00:00.000Z';
const NEXT_DUE = '2026-12-21T18:00:00.000Z';
const SINCE = '2026-12-21T18:00:00.000Z';

const assessment = {
  sessionId: '0193a6f0-0000-7000-8000-000000000501',
  sequenceNumber: 1,
  localDate: '2026-11-19',
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt: '2026-11-19T18:00:00.000Z',
  endsAt: '2026-11-19T18:30:00.000Z',
  status: 'done' as const,
  pendingCancellation: false,
  disputed: false,
};

function enrollment(of: Partial<TeacherStudentsGetOutput> = {}): TeacherStudentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    student: {
      studentId: '0193a6f0-0000-7000-8000-0000000000b9',
      displayName: STUDENT,
      displayNameOrNull: STUDENT,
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
    ijazahRequest: null,
    programme: { state: 'awaiting_offer', payBy: null, payReminderFrom: null },
    ...of,
  };
}
/** An ijazah-track enrollment that is no programme: no marker. */
const { programme: _marker, ...notAProgramme } = enrollment();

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

/**
 * The terms the server answers while the offer is open: a 60-minute weekly time, and prices other
 * than the package list's, so the total is seen to come from these.
 */
const TERMS = {
  slotMinutes: 60,
  prices: { m30_piasters: 16_000, m45_piasters: 21_000, m60_piasters: 26_000 },
} as const;

function programme(of: Partial<ProgrammeGetOutput> = {}): ProgrammeGetOutput {
  return {
    state: 'awaiting_offer',
    offerDueAt: OFFER_DUE,
    payBy: null,
    offer: null,
    plan: null,
    monthsPaid: 0,
    monthCount: null,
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
    offerTerms: TERMS,
    stopRequestOpen: false,
    ...of,
  };
}
const offered = (of: Partial<ProgrammeGetOutput> = {}) =>
  programme({
    state: 'offered',
    offer: OFFER,
    payBy: PAY_BY,
    monthCount: 10,
    offerTerms: null,
    ...of,
  });
const paused = (of: Partial<ProgrammeGetOutput> = {}) =>
  programme({
    state: 'paused',
    offer: OFFER,
    payBy: PAY_BY,
    plan: 'monthly',
    monthsPaid: 2,
    monthCount: 10,
    nextDueAt: NEXT_DUE,
    paused: { since: SINCE },
    offerTerms: null,
    ...of,
  });

const programmePackage: TeacherPackage = {
  id: '0193a6f0-0000-7000-8000-0000000000c1',
  subject: QURAN,
  track: 'ijazah_track',
  isProgramme: true,
  prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
  isActive: true,
  activeEnrollmentCount: 1,
  frozen: true,
};

const me = { userId: '0193a6f0-0000-7000-8000-000000000002', timezone: CAIRO } as MeOutput;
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
const typeIn = async (direction: Direction, label: MessageKey, text: string) =>
  fireEvent.changeText(screen.getByLabelText(said(direction, label)), text);
const get = () => mockApi.api.programme.get.query;
const offer = () => mockApi.api.programme.offer.mutate;
const request = () => mockApi.api.programme.request.mutate;

let queries: QueryClient;
const ui = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <TeacherEnrollment />
  </QueryClientProvider>
);

/** 002:T244: «عرض البرنامج», the offer's own page. */
const page = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <TeacherOffer />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockKey = 0;
  mockApi.api.teacher.students.get.query.mockResolvedValue(enrollment());
  mockApi.api.teacher.packages.list.query.mockResolvedValue({
    published: true,
    packages: [programmePackage],
  });
  offer().mockResolvedValue({
    total_piasters: 1_000_000,
    sessionPrice_piasters: 25_000,
    monthCount: 10,
  });
  request().mockResolvedValue({ requestId: '0193a6f0-0000-7000-8000-0000000000f9' });
  Object.assign(mockApi.api.teacher, {
    ijazahRequests: { preview: { query: jest.fn() }, send: { mutate: jest.fn() } },
  });
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

/** The offer's page has drawn: its button. */
const opened = async (direction: Direction) =>
  expect(
    await screen.findByRole('button', { name: said(direction, 'programme.teacher.offer.send') }),
  ).toBeTruthy();

/** The panel has drawn: its title. */
const shown = async (direction: Direction) =>
  // 002:T266 (PR #185 r1 m7): «الدفع الشهري» and «العرض المرسَل» stand with no heading over them.
  waitFor(() =>
    expect(
      [
        said(direction, 'programme.teacher.title', { track: 'ijazah_track' }),
        said(direction, 'programme.teacher.monthly.title'),
        said(direction, 'programme.teacher.sent.title'),
      ].flatMap((name) => screen.queryAllByRole('header', { name })).length,
    ).toBeGreaterThan(0),
  );

/** Every word the screen draws or reads out (texts and accessibility labels), its marks taken out. */
const everyWord = (rendered: Parameters<typeof nodesOf>[0]): string[] =>
  nodesOf(rendered)
    .flatMap((node) => [
      ...(node.children ?? []).filter((child): child is string => typeof child === 'string'),
      ...(typeof node.props['accessibilityLabel'] === 'string'
        ? [node.props['accessibilityLabel']]
        : []),
    ])
    .map(unmarked);

/** Words a refusal button or hint would carry (SRS DEC-112: none in the app). */
const REFUSAL_WORDS = /رفض|رافض|يرفض|refus|declin|reject|الدعم|support/i;

describe('the marker (Q-3 (a))', () => {
  it('no programme panel on an enrollment without the marker: programme.get is never read', async () => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(notAProgramme);
    get().mockResolvedValue(programme());
    await renderIn('rtl', ui());
    expect(await screen.findByText(STUDENT)).toBeTruthy();
    expect(
      screen.queryByRole('header', {
        name: ar('programme.teacher.title', { track: 'ijazah_track' }),
      }),
    ).toBeNull();
    expect(get()).not.toHaveBeenCalled();
  });
});

describe('the offer (FR-705)', () => {
  it('shows the form after the delivered assessment: its fields and the limit as a date and a time', async () => {
    get().mockResolvedValue(programme({ offerClosesAt: OFFER_DUE }));
    await inBothDirections(page, async (_rendered, direction) => {
      await opened(direction);
      expect(screen.getByText(said(direction, 'programme.teacher.offer.title'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'programme.teacher.offer.lede'))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'programme.teacher.offer.dueBy', { when: when(direction, OFFER_DUE) }),
        ),
      ).toBeTruthy();
      for (const label of [
        'programme.teacher.offer.notes',
        'programme.teacher.offer.sessionCount',
      ] as const) {
        expect(screen.getByLabelText(said(direction, label))).toBeTruthy();
      }
      for (const minutes of [30, 45, 60]) {
        expect(
          screen.getByRole('radio', {
            name: said(direction, 'common.format.duration', { minutes }),
          }),
        ).toBeTruthy();
      }
      expect(button(direction, 'programme.teacher.offer.send')).toBeTruthy();
    });
  });

  // 006:T079 (SRS DEC-183).
  it('late with no limit: says the student is waiting and that it may be sent now, with no instant', async () => {
    get().mockResolvedValue(programme());
    await inBothDirections(page, async (_rendered, direction) => {
      await opened(direction);
      expect(screen.getByText(said(direction, 'programme.teacher.offer.stillOpen'))).toBeTruthy();
      expect(
        screen.queryByText(
          said(direction, 'programme.teacher.offer.dueBy', { when: when(direction, OFFER_DUE) }),
        ),
      ).toBeNull();
      expect(button(direction, 'programme.teacher.offer.send')).toBeTruthy();
    });
  });

  it('shows the total and the months as packages/money computes them, from the terms’ price for the length', async () => {
    get().mockResolvedValue(programme());
    await inBothDirections(page, async (_rendered, direction) => {
      const locale = localeOf(direction);
      await opened(direction);
      await fireEvent.press(
        screen.getByRole('radio', {
          name: said(direction, 'common.format.duration', { minutes: 60 }),
        }),
      );
      await typeIn(direction, 'programme.teacher.offer.sessionCount', '42');
      expect(screen.getByText(formatPounds(piasters(1_092_000), locale))).toBeTruthy();
      expect(screen.getByText(formatNumber(11, locale))).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('radio', {
          name: said(direction, 'common.format.duration', { minutes: 30 }),
        }),
      );
      expect(screen.getByText(formatPounds(piasters(672_000), locale))).toBeTruthy();
    });
  });

  // 006:T035 (B-FA; FR-765; the owner's «موافق» on the line, 2026-12-02): a recitation offer is at most a
  // month, `offerTerms.maxSessionCount` (4 for one weekly time): the line under the count before any
  // press, a count above it held at it (002:T244's stepper); the ijazah track's 200 draws no line.
  describe('the count’s cap (maxSessionCount)', () => {
    const capped = (maxSessionCount: number) =>
      programme({ offerTerms: { ...TERMS, maxSessionCount } });
    const fill = async (direction: Direction, count: string) => {
      await typeIn(direction, 'programme.teacher.offer.notes', OFFER.assessmentNotes);
      await typeIn(direction, 'programme.teacher.offer.sessionCount', count);
    };
    const sendOf = (direction: Direction) =>
      screen.getByRole('button', { name: said(direction, 'programme.teacher.offer.send') });

    it('recitation (4): the line before any press; 5 held at 4, which sends', async () => {
      get().mockResolvedValue(capped(4));
      await inBothDirections(page, async (_rendered, direction) => {
        await opened(direction);
        expect(
          screen.getByText(said(direction, 'programme.teacher.offer.monthCap', { max: 4 })),
        ).toBeTruthy();
        await fill(direction, '5');
        expect(
          screen.getByLabelText(said(direction, 'programme.teacher.offer.sessionCount')).props
            .value,
        ).toBe('4');
        expect(sendOf(direction).props.accessibilityState?.disabled).not.toBe(true);
      });
      expect(offer()).not.toHaveBeenCalled();
    });

    it('the line reads exactly the owner’s words at 4', () => {
      expect(unmarked(ar('programme.teacher.offer.monthCap', { max: 4 }))).toMatch(
        /^الحد الأقصى (4|٤) حلقات، أي شهر واحد.$/,
      );
    });

    it('a race: refused recitation_sessions_above_month, said in its line', async () => {
      get().mockResolvedValue(capped(4));
      offer().mockRejectedValue(
        apiError('CONFLICT', [{ path: 'cause', code: 'recitation_sessions_above_month' }]),
      );
      await renderIn('rtl', page());
      await opened('rtl');
      await fill('rtl', '4');
      await fireEvent.press(sendOf('rtl'));
      expect(
        await screen.findByText(
          ar('programme.teacher.offer.refusal.recitation_sessions_above_month'),
        ),
      ).toBeTruthy();
    });

    it('absent, or the ijazah track’s 200: no line, today’s bounds', async () => {
      for (const read of [programme(), capped(200)]) {
        get().mockResolvedValue(read);
        const rendered = await renderIn('rtl', page());
        await opened('rtl');
        expect(screen.queryByText(/أي شهر واحد/)).toBeNull();
        await fill('rtl', '42');
        expect(sendOf('rtl').props.accessibilityState?.disabled).not.toBe(true);
        await rendered.unmount();
      }
    });
  });

  it('offers only the lengths that fit the reserved weekly time', async () => {
    get().mockResolvedValue(programme({ offerTerms: { ...TERMS, slotMinutes: 45 } }));
    await inBothDirections(page, async (_rendered, direction) => {
      await opened(direction);
      const option = (minutes: number) =>
        screen.queryByRole('radio', {
          name: said(direction, 'common.format.duration', { minutes }),
        });
      expect(option(30)).toBeTruthy();
      expect(option(45)).toBeTruthy();
      expect(option(60)).toBeNull();
    });
  });

  // Deep review 3, L10-2: while the field is empty the form still holds the number before it.
  it('«إرسال العرض» is off while the count is empty, and on again once it is written or left', async () => {
    get().mockResolvedValue(programme());
    await renderIn('rtl', page());
    await opened('rtl');
    await typeIn('rtl', 'programme.teacher.offer.notes', OFFER.assessmentNotes);
    const field = () => screen.getByLabelText(ar('programme.teacher.offer.sessionCount'));
    const off = () =>
      button('rtl', 'programme.teacher.offer.send')?.props.accessibilityState?.disabled === true;
    expect(off()).toBe(false);
    await fireEvent.changeText(field(), '');
    expect(field().props.value).toBe('');
    expect(off()).toBe(true);
    await fireEvent.changeText(field(), '2');
    expect(off()).toBe(false);
    await fireEvent.changeText(field(), '24');
    expect(field().props.value).toBe('24');
    await fireEvent.changeText(field(), '');
    await fireEvent(field(), 'blur');
    expect(field().props.value).toBe('24');
    expect(off()).toBe(false);
  });

  // Deep review 3, L7-7.
  it('the deadline passed: one line in place of the form, that the administration decides', async () => {
    get().mockResolvedValue(programme({ offerTerms: null }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(said(direction, 'programme.teacher.offer.late'))).toBeTruthy();
      expect(button(direction, 'programme.teacher.offer.write')).toBeNull();
    });
  });

  it('no such line while the offer may be written, before the assessment, or once it is sent', async () => {
    for (const read of [
      programme(),
      programme({ offerDueAt: null, offerTerms: null }),
      programme({ offerDueAt: FUTURE, offerTerms: null }),
      offered(),
    ]) {
      get().mockResolvedValue(read);
      const rendered = await renderIn('rtl', ui());
      await shown('rtl');
      expect(screen.queryByText(ar('programme.teacher.offer.late'))).toBeNull();
      await rendered.unmount();
      queries.removeQueries({ queryKey: ['teacher'] });
    }
  });

  it('no offer form while the server answers no terms (the deadline passed)', async () => {
    get().mockResolvedValue(programme({ offerTerms: null }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(
        screen.getByText(said(direction, 'programme.teacher.state.awaiting_offer')),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'programme.teacher.offer.title'))).toBeNull();
      expect(button(direction, 'programme.teacher.offer.send')).toBeNull();
    });
  });

  it('sends the offer keyed, with the texts trimmed, and reads the enrollment again', async () => {
    get().mockResolvedValue(programme());
    await renderIn('rtl', page());
    await opened('rtl');
    await typeIn('rtl', 'programme.teacher.offer.notes', `  ${OFFER.assessmentNotes} `);
    await fireEvent.press(
      screen.getByRole('radio', {
        name: ar('common.format.duration', { minutes: 60 }),
      }),
    );
    await typeIn('rtl', 'programme.teacher.offer.sessionCount', '٤٠');
    const reads = get().mock.calls.length;
    await fireEvent.press(screen.getByRole('button', { name: ar('programme.teacher.offer.send') }));
    await waitFor(() =>
      expect(offer()).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        assessmentNotes: OFFER.assessmentNotes,
        durationMinutes: 60,
        sessionCount: 40,
        idempotencyKey: 'programme-key-1',
      }),
    );
    await waitFor(() => expect(get().mock.calls.length).toBeGreaterThan(reads));
  });

  it('cannot send with a blank text, and holds the count inside 1 to 200', async () => {
    get().mockResolvedValue(programme());
    await renderIn('rtl', page());
    await opened('rtl');
    await typeIn('rtl', 'programme.teacher.offer.notes', '   ');
    await typeIn('rtl', 'programme.teacher.offer.sessionCount', '40');
    const send = () => screen.getByRole('button', { name: ar('programme.teacher.offer.send') });
    expect(send().props.accessibilityState).toMatchObject({ disabled: true });
    await typeIn('rtl', 'programme.teacher.offer.notes', OFFER.assessmentNotes);
    await typeIn('rtl', 'programme.teacher.offer.sessionCount', '201');
    expect(screen.getByLabelText(ar('programme.teacher.offer.sessionCount')).props.value).toBe(
      '200',
    );
    await typeIn('rtl', 'programme.teacher.offer.sessionCount', '0');
    expect(screen.getByLabelText(ar('programme.teacher.offer.sessionCount')).props.value).toBe('1');
    expect(send().props.accessibilityState).not.toMatchObject({ disabled: true });
  });

  it('says each refusal of programme.offer in its own words', async () => {
    get().mockResolvedValue(programme());
    const words: Record<string, string> = {
      assessment_not_delivered: ar('programme.teacher.offer.refusal.assessment_not_delivered'),
      not_awaiting_offer: ar('programme.teacher.offer.refusal.not_awaiting_offer'),
      offer_due_passed: ar('programme.teacher.offer.refusal.offer_due_passed'),
      length_exceeds_slot: ar('programme.teacher.offer.refusal.length_exceeds_slot'),
      count_out_of_bounds: ar('programme.teacher.offer.countError', { min: 1, max: 200 }),
      teacher_not_active: ar('programme.teacher.offer.refusal.teacher_not_active'),
    };
    for (const [cause, line] of Object.entries(words)) {
      offer().mockRejectedValueOnce(apiError('CONFLICT', [{ path: 'cause', code: cause }]));
      const rendered = await renderIn('rtl', page());
      await opened('rtl');
      await typeIn('rtl', 'programme.teacher.offer.notes', OFFER.assessmentNotes);
      await typeIn('rtl', 'programme.teacher.offer.sessionCount', '40');
      await fireEvent.press(
        screen.getByRole('button', { name: ar('programme.teacher.offer.send') }),
      );
      expect(await screen.findByText(line)).toBeTruthy();
      await rendered.unmount();
    }
  });

  it('no offer form before the assessment is delivered', async () => {
    get().mockResolvedValue(programme({ offerDueAt: null }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(
        screen.getByText(said(direction, 'programme.teacher.state.awaiting_offer')),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'programme.teacher.offer.title'))).toBeNull();
      expect(button(direction, 'programme.teacher.offer.send')).toBeNull();
    });
  });

  it('no offer form when not awaiting_offer: the offer as sent, its total, months and the student’s deadline', async () => {
    get().mockResolvedValue(offered());
    await inBothDirections(ui, async (_rendered, direction) => {
      const locale = localeOf(direction);
      await shown(direction);
      expect(screen.queryByText(said(direction, 'programme.teacher.offer.title'))).toBeNull();
      expect(button(direction, 'programme.teacher.offer.send')).toBeNull();
      // 002:T266 (PR #185 r1 m7): titled once, by «العرض المرسَل» alone.
      expect(screen.queryByText(said(direction, 'programme.teacher.state.offered'))).toBeNull();
      expect(screen.getByText(said(direction, 'programme.teacher.sent.title'))).toBeTruthy();
      // 006:T046 (FR-795): the notes under their label; the deprecated words never shown.
      expect(screen.getByText(said(direction, 'programme.teacher.offer.notes'))).toBeTruthy();
      expect(screen.getByText(OFFER.assessmentNotes)).toBeTruthy();
      expect(screen.queryByText(OFFER.level)).toBeNull();
      // 006:T050's R2 frame (rule d): the length and the count as rows, as the student reads them.
      expect(
        screen.getByText(said(direction, 'common.format.duration', { minutes: 60 })),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'common.format.sessions', { count: 40 })),
      ).toBeTruthy();
      expect(screen.getByText(formatPounds(piasters(1_000_000), locale))).toBeTruthy();
      expect(screen.getByText(formatNumber(10, locale))).toBeTruthy();
      expect(screen.getByText(when(direction, PAY_BY))).toBeTruthy();
    });
  });

  it('the offer as sent with an expected share: its two lines, no total and no session price (PR #176 r1 Minor 8)', async () => {
    const sent = offered();
    get().mockResolvedValue({
      ...sent,
      offer: {
        ...sent.offer!,
        expectedShare_piasters: 698_134,
        total_piasters: 698_134,
        sessionPrice_piasters: 17_454,
      },
    });
    await inBothDirections(ui, async (_rendered, direction) => {
      const locale = localeOf(direction);
      await shown(direction);
      expect(
        screen.getByText(
          said(direction, 'programme.teacher.offer.expectedShare', {
            amount: formatPoundAmount(piasters(698_134), locale),
          }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'programme.teacher.offer.expectedShareNote')),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'programme.teacher.offer.total'))).toBeNull();
      expect(screen.queryByText(said(direction, 'programme.teacher.sent.sessionPrice'))).toBeNull();
      expect(screen.queryByText(formatPounds(piasters(698_134), locale))).toBeNull();
    });
  });

  it('while payBlocked: the line that the offer is with the administration', async () => {
    get().mockResolvedValue(offered({ payBlocked: true }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(said(direction, 'programme.teacher.payBlocked'))).toBeTruthy();
    });
  });

  it('no payBlocked line while the administration is not deciding', async () => {
    get().mockResolvedValue(offered());
    await renderIn('rtl', ui());
    await shown('rtl');
    expect(screen.queryByText(ar('programme.teacher.payBlocked'))).toBeNull();
  });
});

describe('a running programme (FR-726)', () => {
  it('shows the months paid and the next due; paused, «late since» when', async () => {
    get().mockResolvedValue(paused());
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(screen.getByText(said(direction, 'programme.teacher.state.paused'))).toBeTruthy();
      // 006:T050's R2 frame «الطالب متأخر» (rule d): the months as rows, the dates as dates.
      expect(
        screen.getByText(said(direction, 'common.format.progress', { done: 2, total: 10 })),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'programme.teacher.monthly.next'))).toBeTruthy();
      expect(screen.getByText(formatDate(NEXT_DUE, CAIRO, localeOf(direction)))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'programme.teacher.lateSince', {
            date: formatDate(SINCE, CAIRO, localeOf(direction)),
          }),
        ),
      ).toBeTruthy();
    });
  });

  it('no «late since» while active', async () => {
    get().mockResolvedValue(paused({ state: 'active', paused: null }));
    await renderIn('rtl', ui());
    await shown('rtl');
    // 006:T050's R2 frame (rule d): the months as a row, the date as a date.
    expect(screen.getByText(ar('common.format.progress', { done: 2, total: 10 }))).toBeTruthy();
    expect(
      screen.queryByText(
        ar('programme.teacher.lateSince', { date: formatDate(SINCE, CAIRO, 'ar') }),
      ),
    ).toBeNull();
  });
});

describe('the stop request (FR-723, SRS DEC-112, Q-2 (a))', () => {
  it('no stop button while a stop request is open: the line that it awaits the administration', async () => {
    get().mockResolvedValue(paused({ stopRequestFrom: PAST, stopRequestOpen: true }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      // 006:T050's R2 frame «الطلب عند الإدارة» (rule d): the row's badge.
      expect(screen.getByText(said(direction, 'programme.teacher.stop.waiting'))).toBeTruthy();
      expect(button(direction, 'programme.teacher.stop.action')).toBeNull();
    });
  });

  it('no stop line while no stop request is open', async () => {
    get().mockResolvedValue(paused({ stopRequestFrom: PAST }));
    await renderIn('rtl', ui());
    await shown('rtl');
    expect(screen.queryByText(ar('programme.teacher.stop.waiting'))).toBeNull();
    expect(button('rtl', 'programme.teacher.stop.action')).toBeTruthy();
  });

  it('no stop button when stopRequestFrom is null', async () => {
    get().mockResolvedValue(paused({ stopRequestFrom: null }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(button(direction, 'programme.teacher.stop.action')).toBeNull();
    });
  });

  it('no stop button before stopRequestFrom', async () => {
    get().mockResolvedValue(paused({ stopRequestFrom: FUTURE }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      expect(button(direction, 'programme.teacher.stop.action')).toBeNull();
    });
  });

  it('draws the button when stopRequestFrom comes on an open screen', async () => {
    get().mockResolvedValue(paused({ stopRequestFrom: addSeconds(new Date(), 2) }));
    await renderIn('rtl', ui());
    await shown('rtl');
    expect(button('rtl', 'programme.teacher.stop.action')).toBeNull();
    expect(
      await screen.findByRole(
        'button',
        { name: ar('programme.teacher.stop.action') },
        { timeout: 4_000 },
      ),
    ).toBeTruthy();
  });

  it('from stopRequestFrom on: the button opens the reason form, sends kind stop keyed, and says it was sent', async () => {
    get().mockResolvedValue(paused({ stopRequestFrom: PAST }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await shown(direction);
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'programme.teacher.stop.action') }),
      );
      expect(screen.getByText(said(direction, 'programme.teacher.stop.text'))).toBeTruthy();
      const send = screen.getByRole('button', {
        name: said(direction, 'programme.teacher.stop.send'),
      });
      expect(send.props.accessibilityState).toMatchObject({ disabled: true });
      await typeIn(direction, 'programme.teacher.stop.reason', 'الطالب متأخر منذ أسبوعين');
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'programme.teacher.stop.send') }),
      );
      // 006:T050's R2 frame (rule d): once sent, the row with «بانتظار قرار الإدارة».
      expect(
        await screen.findByText(said(direction, 'programme.teacher.stop.waiting')),
      ).toBeTruthy();
    });
    expect(request()).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT_ID,
      kind: 'stop',
      reason: 'الطالب متأخر منذ أسبوعين',
      idempotencyKey: expect.stringMatching(/^programme-key-/),
    });
  });

  it('says each refusal of the stop request in its own words', async () => {
    get().mockResolvedValue(paused({ stopRequestFrom: PAST }));
    for (const cause of ['too_early', 'request_open', 'not_paused'] as const) {
      request().mockRejectedValueOnce(apiError('CONFLICT', [{ path: 'cause', code: cause }]));
      const rendered = await renderIn('rtl', ui());
      await shown('rtl');
      await fireEvent.press(
        screen.getByRole('button', { name: ar('programme.teacher.stop.action') }),
      );
      await typeIn('rtl', 'programme.teacher.stop.reason', 'سبب');
      await fireEvent.press(
        screen.getByRole('button', { name: ar('programme.teacher.stop.send') }),
      );
      expect(await screen.findByText(ar(`programme.teacher.stop.refusal.${cause}`))).toBeTruthy();
      await rendered.unmount();
    }
  });
});

describe('no refusal (SRS DEC-112)', () => {
  it('no refusal button or hint, in any state of the programme', async () => {
    for (const read of [
      programme(),
      programme({ offerDueAt: null }),
      offered(),
      offered({ payBlocked: true }),
      paused({ stopRequestFrom: PAST }),
      paused({ stopRequestFrom: PAST, stopRequestOpen: true }),
      paused({ state: 'active', paused: null }),
    ]) {
      get().mockResolvedValue(read);
      await inBothDirections(ui, async (rendered, direction) => {
        await shown(direction);
        expect(everyWord(rendered).filter((text) => REFUSAL_WORDS.test(text))).toEqual([]);
      });
    }
    for (const [input] of request().mock.calls) {
      expect(input).toMatchObject({ kind: 'stop' });
    }
  });
});

// 006:T044 (B-MW lane f; SRS DEC-121, DEC-122; FR-771, FR-772; owner-decisions §A 2, §H 45, §H 54
// to §H 58): the offer's weekly times kept, removed or swapped; the preference, the length alone;
// the recitation count fixed at 4 × N; the ijazah count's months split live; the new refusals.
describe('the offer’s weekly times (006:T044)', () => {
  const weekly = (id: string, dayOfWeek: number, startTimeLocal = '20:00') => ({
    slotId: `0193a6f0-0000-7000-8000-0000000007${id}`,
    dayOfWeek,
    startTimeLocal,
    durationMinutes: 60,
  });
  const sunday = weekly('01', 0);
  const tuesday = weekly('02', 2);
  const thursday = weekly('03', 4);
  const monday = weekly('11', 1);
  const tuesdayEarly = weekly('12', 2, '18:00');
  const friday = weekly('13', 5);
  const WEEKLY_TERMS = {
    ...TERMS,
    times: [sunday, tuesday, thursday],
    freeTimes: [monday, tuesdayEarly, friday],
    preferences: { durationMinutes: 45 as const },
  };
  const withTimes = (track: 'recitation' | 'ijazah_track' = 'ijazah_track') => {
    mockApi.api.teacher.students.get.query.mockResolvedValue(
      enrollment({
        summary: { subject: QURAN, track, sessionCount: 1, sessionDurationMinutes: 30 },
      }),
    );
    get().mockResolvedValue(programme({ offerTerms: WEEKLY_TERMS }));
  };
  const labelOf = (direction: Direction, time: { dayOfWeek: number; startTimeLocal: string }) =>
    said(direction, 'common.format.dateTime', {
      date: formatWeekday(time.dayOfWeek, localeOf(direction)),
      time: formatWallClock(time.startTimeLocal, localeOf(direction)),
    });
  const fill = async (direction: Direction, count?: string) => {
    await typeIn(direction, 'programme.teacher.offer.notes', OFFER.assessmentNotes);
    if (count !== undefined) await typeIn(direction, 'programme.teacher.offer.sessionCount', count);
  };
  const sendOf = (direction: Direction) =>
    screen.getByRole('button', { name: said(direction, 'programme.teacher.offer.send') });
  const removeButtons = (direction: Direction) =>
    screen.getAllByRole('button', { name: said(direction, 'weeklyTimes.offer.remove') });
  const swapButtons = (direction: Direction) =>
    screen.getAllByRole('button', { name: said(direction, 'weeklyTimes.offer.swap') });
  /** 006:T048 (rule d; the owner's answer 3 of 2026-12-15): a press selects, the button swaps. */
  const confirmOf = (direction: Direction, time: { dayOfWeek: number; startTimeLocal: string }) =>
    screen.getByRole('button', {
      name: said(direction, 'weeklyTimes.offer.swapConfirm', {
        day: formatWeekday(time.dayOfWeek, localeOf(direction)),
        time: formatWallClock(time.startTimeLocal, localeOf(direction)),
      }),
    });

  it('lists the student’s times, each with remove and swap, and the preferred length alone', async () => {
    withTimes();
    await inBothDirections(page, async (_rendered, direction) => {
      await opened(direction);
      expect(screen.getByText(said(direction, 'weeklyTimes.offer.times'))).toBeTruthy();
      for (const time of [sunday, tuesday, thursday]) {
        expect(screen.getByText(labelOf(direction, time))).toBeTruthy();
      }
      expect(removeButtons(direction)).toHaveLength(3);
      expect(swapButtons(direction)).toHaveLength(3);
      expect(
        screen.getByText(said(direction, 'weeklyTimes.offer.preference', { minutes: 45 })),
      ).toBeTruthy();
    });
  });

  it('sends a removed time as removedSlotIds; the last kept time cannot be removed', async () => {
    withTimes();
    await renderIn('rtl', page());
    await opened('rtl');
    await fireEvent.press(removeButtons('rtl')[0]!);
    await fireEvent.press(removeButtons('rtl')[0]!);
    expect(removeButtons('rtl')[0]!.props.accessibilityState).toMatchObject({ disabled: true });
    await fill('rtl', '40');
    await fireEvent.press(sendOf('rtl'));
    await waitFor(() =>
      expect(offer()).toHaveBeenCalledWith(
        expect.objectContaining({ removedSlotIds: [sunday.slotId, tuesday.slotId] }),
      ),
    );
    expect(offer().mock.calls[0]?.[0]).not.toHaveProperty('swappedTimes');
  });

  it('swaps a time to a free one on no other kept day, says so, and sends swappedTimes (§H 45)', async () => {
    withTimes();
    await inBothDirections(page, async (_rendered, direction) => {
      await opened(direction);
      await fireEvent.press(swapButtons(direction)[0]!);
      // 006:T048 (rule d; FR-800): the free times open in a sheet named for the time swapped.
      expect(
        screen.getByText(said(direction, 'weeklyTimes.offer.swapLede', { minutes: 30 })),
      ).toBeTruthy();
      expect(screen.getByText(labelOf(direction, monday))).toBeTruthy();
      expect(screen.getByText(labelOf(direction, friday))).toBeTruthy();
      // Tuesday is another kept time's day: never offered for Sunday.
      expect(screen.queryByText(labelOf(direction, tuesdayEarly))).toBeNull();
      await fireEvent.press(screen.getByText(labelOf(direction, monday)));
      await fireEvent.press(confirmOf(direction, monday));
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.offer.swapped', {
            old: labelOf(direction, sunday),
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(labelOf(direction, monday))).toBeTruthy();
    });
    await renderIn('rtl', page());
    await opened('rtl');
    await fireEvent.press(swapButtons('rtl')[0]!);
    await fireEvent.press(screen.getByText(labelOf('rtl', monday)));
    await fireEvent.press(confirmOf('rtl', monday));
    await fill('rtl', '40');
    await fireEvent.press(sendOf('rtl'));
    await waitFor(() =>
      expect(offer()).toHaveBeenCalledWith(
        expect.objectContaining({
          swappedTimes: [{ fromSlotId: sunday.slotId, toSlotId: monday.slotId }],
        }),
      ),
    );
  });

  it('recitation: the count is not chosen, 4 × N said and sent; a removal makes it 4 × 2 (§H 54)', async () => {
    withTimes('recitation');
    await inBothDirections(page, async (_rendered, direction) => {
      await opened(direction);
      expect(
        screen.queryByLabelText(said(direction, 'programme.teacher.offer.sessionCount')),
      ).toBeNull();
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.offer.recitationCount', { count: 12, perTime: 4 }),
        ),
      ).toBeTruthy();
    });
    await renderIn('rtl', page());
    await opened('rtl');
    await fireEvent.press(removeButtons('rtl')[2]!);
    expect(
      screen.getByText(ar('weeklyTimes.offer.recitationCount', { count: 8, perTime: 4 })),
    ).toBeTruthy();
    await fill('rtl');
    await fireEvent.press(sendOf('rtl'));
    await waitFor(() =>
      expect(offer()).toHaveBeenCalledWith(
        expect.objectContaining({ sessionCount: 8, removedSlotIds: [thursday.slotId] }),
      ),
    );
  });

  it('ijazah: 40 sessions on 3 times split live into 3 months of 12 and a last of 4 (§H 56)', async () => {
    withTimes();
    await inBothDirections(page, async (_rendered, direction) => {
      await opened(direction);
      await typeIn(direction, 'programme.teacher.offer.sessionCount', '40');
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.offer.monthsFull', { months: 3, sessions: 12 }),
        ),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'weeklyTimes.offer.monthsLast', { sessions: 4 })),
      ).toBeTruthy();
      expect(screen.getByText(formatNumber(4, localeOf(direction)))).toBeTruthy();
      await fireEvent.press(removeButtons(direction)[0]!);
      expect(
        screen.getByText(
          said(direction, 'weeklyTimes.offer.monthsFull', { months: 5, sessions: 8 }),
        ),
      ).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'weeklyTimes.offer.monthsLast', { sessions: 4 })),
      ).toBeNull();
    });
  });

  // §H 56 (round 8): each month's amount beside its line, of the rest (the total less the assessment
  // as paid, `programme.get`'s `assessmentPaid_piasters`), live as the count and the times change:
  // 40 sessions of 30 minutes at 160 are 6,400; less a 400 fee, 6,000, so 1,800 a month of 12 and 600
  // for the last 4; on two times, 1,200 a month of 8. Unknown (null) or absent, the amounts hide.
  it('each month’s amount of the rest, live as the count and the times change', async () => {
    withTimes();
    get().mockResolvedValue(
      programme({ offerTerms: WEEKLY_TERMS, assessmentPaid_piasters: 40_000 }),
    );
    await inBothDirections(page, async (_rendered, direction) => {
      const locale = localeOf(direction);
      await opened(direction);
      await typeIn(direction, 'programme.teacher.offer.sessionCount', '40');
      expect(await screen.findByText(formatPounds(piasters(180_000), locale))).toBeTruthy();
      expect(screen.getByText(formatPounds(piasters(60_000), locale))).toBeTruthy();
      await fireEvent.press(removeButtons(direction)[0]!);
      expect(await screen.findByText(formatPounds(piasters(120_000), locale))).toBeTruthy();
      expect(screen.queryByText(formatPounds(piasters(180_000), locale))).toBeNull();
    });
  });

  it.each<[string, Partial<ProgrammeGetOutput>]>([
    ['null', { assessmentPaid_piasters: null }],
    ['absent', {}],
  ])('no amounts while the fee as paid is %s, the sessions kept', async (_case, paid) => {
    withTimes();
    get().mockResolvedValue(programme({ offerTerms: WEEKLY_TERMS, ...paid }));
    await renderIn('rtl', page());
    await opened('rtl');
    await typeIn('rtl', 'programme.teacher.offer.sessionCount', '40');
    expect(
      screen.getByText(ar('weeklyTimes.offer.monthsFull', { months: 3, sessions: 12 })),
    ).toBeTruthy();
    // Neither the rest's months nor the whole total's (no fee taken as 0).
    for (const amount of [180_000, 60_000, 192_000, 64_000]) {
      expect(screen.queryByText(formatPounds(piasters(amount), 'ar'))).toBeNull();
    }
  });

  it('says each new refusal in its words', async () => {
    withTimes();
    const words: [Error, string][] = [
      ...(
        [
          'time_not_held',
          'times_all_removed',
          'swap_time_not_offered',
          'weekly_times_same_day',
          'weekly_times_mixed_zones',
        ] as const
      ).map((cause): [Error, string] => [
        apiError('CONFLICT', [{ path: 'cause', code: cause }]),
        ar(`weeklyTimes.offer.refusal.${cause}`),
      ]),
      [
        apiError('SLOT_TAKEN', [{ path: 'slotId', code: monday.slotId }]),
        ar('weeklyTimes.offer.refusal.slotTaken'),
      ],
    ];
    for (const [refusal, line] of words) {
      offer().mockRejectedValueOnce(refusal);
      const rendered = await renderIn('rtl', page());
      await opened('rtl');
      await fill('rtl', '40');
      await fireEvent.press(sendOf('rtl'));
      expect(await screen.findByText(line)).toBeTruthy();
      await rendered.unmount();
    }
  });
});

// 006:T046 (SRS DEC-128; FR-794, FR-796; owner-decisions §I 47, §I 51): one field, «ملاحظات التقييم»,
// its example by the track and the line that the student reads it; 1 to 1,000 characters; on a
// programme booked again, prefilled with the pair's last notes on the track and editable.
describe('the offer’s assessment notes (006:T046)', () => {
  const onTrack = (track: 'recitation' | 'ijazah_track') =>
    mockApi.api.teacher.students.get.query.mockResolvedValue(
      enrollment({
        summary: { subject: QURAN, track, sessionCount: 1, sessionDurationMinutes: 30 },
      }),
    );

  it('shows the one field with the ijazah track’s example and the line that the student reads it', async () => {
    get().mockResolvedValue(programme());
    await inBothDirections(page, async (_rendered, direction) => {
      await opened(direction);
      expect(screen.getByLabelText(said(direction, 'programme.teacher.offer.notes'))).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'programme.teacher.offer.notesHintIjazah'), {
          exact: false,
        }),
      ).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'programme.teacher.offer.notesHintRecitation')),
      ).toBeNull();
      // T260: one hint, the example then who reads it.
      expect(
        screen.getByText(said(direction, 'programme.teacher.offer.notesShown'), { exact: false }),
      ).toBeTruthy();
    });
  });

  it('shows the recitation track’s example on a recitation programme', async () => {
    onTrack('recitation');
    get().mockResolvedValue(programme());
    await inBothDirections(page, async (_rendered, direction) => {
      await opened(direction);
      expect(
        screen.getByText(said(direction, 'programme.teacher.offer.notesHintRecitation'), {
          exact: false,
        }),
      ).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'programme.teacher.offer.notesHintIjazah')),
      ).toBeNull();
    });
  });

  it('takes 1,000 characters and refuses 1,001 in the field, nothing sendable', async () => {
    get().mockResolvedValue(programme());
    await renderIn('rtl', page());
    await opened('rtl');
    await typeIn('rtl', 'programme.teacher.offer.sessionCount', '40');
    const send = () => screen.getByRole('button', { name: ar('programme.teacher.offer.send') });
    await typeIn('rtl', 'programme.teacher.offer.notes', 'ا'.repeat(1001));
    expect(screen.getByText(ar('programme.teacher.offer.textError', { max: 1000 }))).toBeTruthy();
    expect(send().props.accessibilityState).toMatchObject({ disabled: true });
    await typeIn('rtl', 'programme.teacher.offer.notes', 'ا'.repeat(1000));
    expect(screen.queryByText(ar('programme.teacher.offer.textError', { max: 1000 }))).toBeNull();
    expect(send().props.accessibilityState).not.toMatchObject({ disabled: true });
  });

  it('opens on the pair’s last notes on a programme booked again, and sends them as edited', async () => {
    const last = 'يحفظ نصف القرآن، ويحتاج إلى ضبط المدود';
    get().mockResolvedValue(programme({ offerTerms: { ...TERMS, lastNotes: last } }));
    await renderIn('rtl', page());
    await opened('rtl');
    expect(screen.getByLabelText(ar('programme.teacher.offer.notes')).props.value).toBe(last);
    await typeIn('rtl', 'programme.teacher.offer.notes', `${last}، وأتم المراجعة`);
    await typeIn('rtl', 'programme.teacher.offer.sessionCount', '40');
    await fireEvent.press(screen.getByRole('button', { name: ar('programme.teacher.offer.send') }));
    await waitFor(() =>
      expect(offer()).toHaveBeenCalledWith(
        expect.objectContaining({ assessmentNotes: `${last}، وأتم المراجعة` }),
      ),
    );
  });

  it('opens empty when there are no last notes', async () => {
    get().mockResolvedValue(programme({ offerTerms: { ...TERMS, lastNotes: null } }));
    await renderIn('rtl', page());
    await opened('rtl');
    expect(screen.getByLabelText(ar('programme.teacher.offer.notes')).props.value).toBe('');
  });
});
