// 006:T050's R2 frames (the owner's «موافق» on the second review, 2026-12-13; the decision under T050):
// the teacher's programme drawn to the frames' layout (`tenrp`), from served data only, in Arabic and
// English. «برنامج الإجازة: الدفع الشهري»: the section «الدفع الشهري», «الأشهر المدفوعة» and «الشهر
// التالي مستحق». «الطالب متأخر»: the banner, and before the stop button's instant the line that the
// stop may be asked from it. «طلب الإيقاف»: the button from that instant. «الطلب عند الإدارة»: the row
// «طلب إيقاف البرنامج» with «بانتظار قرار الإدارة». The sent offer: the student's rows, «مدة الحلقة»,
// «عدد الحلقات», «سعر الحلقة», «الإجمالي».
import type { MeOutput, ProgrammeGetOutput, TeacherStudentsGetOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters } from '@ijazah/money';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, unmarked } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate, formatPounds } from '../../../lib/formatters';
import { fakeApi } from '../../shared/__tests__/api-double';
import { TeacherProgrammePanel } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ enrollmentId: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
/** The phone's clock is real here: an instant long past, and one far ahead. */
const PAST = '2026-01-01T00:00:00.000Z';
const FUTURE = '2099-01-01T00:00:00.000Z';
const NEXT_DUE = '2026-12-14T17:30:00.000Z';
const SINCE = '2026-12-14T17:30:00.000Z';

const OFFER = {
  assessmentNotes: 'حافظ لعشرة أجزاء، وجاهز للإجازة بعد المراجعة',
  // The deprecated three are served strings (006:T046) and are never drawn.
  level: 'نص قديم مهمل',
  readiness: 'نص قديم مهمل',
  expectedLength: 'نص قديم مهمل',
  durationMinutes: 60,
  sessionCount: 40,
  total_piasters: 1_000_000,
  sessionPrice_piasters: 25_000,
  offeredAt: '2026-11-23T16:00:00.000Z',
} as const;

const enrollment = {
  enrollmentId: ENROLLMENT_ID,
  summary: {
    subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' },
    track: 'ijazah_track',
    sessionCount: 41,
    sessionDurationMinutes: 60,
  },
  sessions: [],
  programme: { state: 'active', payBy: null, payReminderFrom: null },
} as unknown as TeacherStudentsGetOutput;

function programme(of: Partial<ProgrammeGetOutput> = {}): ProgrammeGetOutput {
  return {
    state: 'active',
    offerDueAt: null,
    payBy: '2026-11-26T16:00:00.000Z',
    offer: OFFER,
    plan: 'monthly',
    monthsPaid: 2,
    monthCount: 3,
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
    offerTerms: null,
    stopRequestOpen: false,
    ...of,
  };
}
const paused = (of: Partial<ProgrammeGetOutput> = {}) =>
  programme({ state: 'paused', paused: { since: SINCE }, stopRequestFrom: FUTURE, ...of });

const me = { userId: '0193a6f0-0000-7000-8000-000000000002', timezone: CAIRO } as MeOutput;
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const dateOf = (direction: Direction, instant: string) =>
  formatDate(instant, CAIRO, localeOf(direction));
const pounds = (direction: Direction, amount: number) =>
  formatPounds(piasters(amount), localeOf(direction));
/** Each of `wanted` is drawn, in this order. */
function inOrder(wanted: readonly string[]): void {
  const drawn = screen.queryAllByText(/./).map((node) => unmarked(String(node.props.children)));
  const places = wanted.map((text) => drawn.indexOf(unmarked(text)));
  expect(places.every((place) => place >= 0)).toBe(true);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
}

let queries: QueryClient;
const ui = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <TeacherProgrammePanel enrollment={enrollment} onWriteOffer={jest.fn()} />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('«برنامج الإجازة» on the teacher’s page (tenrp; 006:T050 R2)', () => {
  it('draws «الدفع الشهري»: the months paid and the next month due', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(programme());
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByRole('header', {
          name: said(direction, 'programme.teacher.monthly.title'),
        }),
      ).toBeTruthy();
      inOrder([
        said(direction, 'programme.teacher.monthly.title'),
        said(direction, 'programme.teacher.monthly.paid'),
        said(direction, 'common.format.progress', { done: 2, total: 3 }),
        said(direction, 'programme.teacher.monthly.next'),
        dateOf(direction, NEXT_DUE),
      ]);
      // 002:T266 (PR #185 r1 m7): no heading of the track and badge with nothing under it.
      expect(
        screen.queryByText(said(direction, 'programme.teacher.title', { track: 'ijazah_track' })),
      ).toBeNull();
    });
  });

  // FR-726 holds over the frame, which hides the next due while paused: the teacher sees it.
  it('draws «الطالب متأخر»: the banner, the next due kept, and before the stop’s instant the line saying when', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(paused());
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(
          said(direction, 'programme.teacher.lateSince', { date: dateOf(direction, SINCE) }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'programme.teacher.monthly.next'))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'programme.teacher.stop.from', { date: dateOf(direction, FUTURE) }),
        ),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'programme.teacher.stop.action'))).toBeNull();
    });
  });

  it('draws «طلب الإيقاف»: from the stop’s instant the button, and no line saying when', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(paused({ stopRequestFrom: PAST }));
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'programme.teacher.stop.action')),
      ).toBeTruthy();
      expect(
        screen.queryByText(
          said(direction, 'programme.teacher.stop.from', { date: dateOf(direction, PAST) }),
        ),
      ).toBeNull();
      expect(
        screen.getByText(
          said(direction, 'programme.teacher.lateSince', { date: dateOf(direction, SINCE) }),
        ),
      ).toBeTruthy();
    });
  });

  it('asks for the stop’s reason with the frame’s text under the field, once (002:T266, m17)', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(paused({ stopRequestFrom: PAST }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await fireEvent.press(
        await screen.findByRole('button', {
          name: said(direction, 'programme.teacher.stop.action'),
        }),
      );
      expect(screen.getAllByText(said(direction, 'programme.teacher.stop.text'))).toHaveLength(1);
      expect(
        screen.getByRole('button', { name: said(direction, 'programme.teacher.stop.send') }),
      ).toBeTruthy();
      expect(
        screen.getByRole('button', { name: said(direction, 'programme.teacher.stop.back') }),
      ).toBeTruthy();
    });
  });

  it('draws «الطلب عند الإدارة»: the row «طلب إيقاف البرنامج» with «بانتظار قرار الإدارة»', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(
      paused({ stopRequestFrom: PAST, stopRequestOpen: true }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'programme.teacher.stop.waiting')),
      ).toBeTruthy();
      inOrder([
        said(direction, 'programme.teacher.stop.action'),
        said(direction, 'programme.teacher.stop.waiting'),
      ]);
    });
  });

  it('draws the sent offer by the student’s rows: length, count, price per session, total', async () => {
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ state: 'offered', monthsPaid: 0, nextDueAt: null }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'programme.teacher.sent.sessionPrice')),
      ).toBeTruthy();
      // 002:T266 (PR #185 r1 m7): the offer's rows under its title, the notes after them.
      inOrder([
        said(direction, 'programme.teacher.sent.title'),
        said(direction, 'programme.teacher.offer.duration'),
        said(direction, 'common.format.duration', { minutes: 60 }),
        said(direction, 'programme.teacher.offer.sessionCount'),
        said(direction, 'common.format.sessions', { count: 40 }),
        said(direction, 'programme.teacher.sent.sessionPrice'),
        pounds(direction, 25_000),
        said(direction, 'programme.teacher.offer.total'),
        pounds(direction, 1_000_000),
        said(direction, 'programme.teacher.offer.notes'),
        OFFER.assessmentNotes,
      ]);
    });
  });
});
