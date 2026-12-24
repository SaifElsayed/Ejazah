// 006:T049 (R4; SRS DEC-140; FR-795, FR-801): «ملاحظات التقييم» on the student's «تفاصيل الاشتراك», in
// Arabic and English, from `programme.get`'s `notes`: the text, «آخر تعديل», who writes it, and nothing
// to edit; running or ended. Not drawn while there is none or the administration hides it (the server
// answers null), nor twice while the offer on the same page shows the same text.
// 006:T050: «احجز من جديد» on a lapsed offer opens this enrollment's teacher's page.
import type {
  EnrollmentsGetOutput,
  MeOutput,
  ProgrammeGetOutput,
  ProgrammeState,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate } from '../../../lib/formatters';
import { fakeApi } from '../../shared/__tests__/api-double';
import { EnrollmentDetail } from './screens/EnrollmentDetail';

const mockPush = jest.fn();
let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { push: (route: unknown) => mockPush(route), back: jest.fn() },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const TEACHER_ID = '0193a6f0-0000-7000-8000-0000000000d1';
const CAIRO = 'Africa/Cairo';
const TEXT = 'تتم الختمة: ربع حزب في كل حلقة.';
/** 23:30 UTC is the next day in Cairo: the student's own zone says the date. */
const EDITED = '2026-12-09T23:30:00.000Z';
const NOTES = {
  text: TEXT,
  track: 'ijazah_track',
  editedAt: EDITED,
  canEdit: false,
  hidden: false,
};

const detail = (
  state: ProgrammeState,
  status: EnrollmentsGetOutput['status'] = 'confirmed',
): EnrollmentsGetOutput =>
  ({
    enrollmentId: ENROLLMENT_ID,
    teacher: {
      teacherId: TEACHER_ID,
      displayName: 'أحمد المصري',
      displayNameOrNull: 'أحمد المصري',
      deleted: false,
    },
    summary: {
      subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'القرآن', nameEn: 'Quran' },
      track: 'ijazah_track',
      sessionCount: 40,
      sessionDurationMinutes: 60,
    },
    status,
    paused: false,
    upcoming: 0,
    completed: 0,
    remaining: 0,
    sessions: [],
    complaintOpen: false,
    ijazahRequest: null,
    programme: { state, payBy: null, payReminderFrom: null },
  }) as unknown as EnrollmentsGetOutput;

const programme = (of: object = {}): ProgrammeGetOutput =>
  ({
    state: 'active',
    offerDueAt: null,
    payBy: '2026-11-26T16:00:00.000Z',
    offer: null,
    plan: 'in_full',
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
    offerTerms: null,
    stopRequestOpen: false,
    assessmentKind: 'paid',
    assessmentPaid_piasters: 50_000,
    notes: NOTES,
    ...of,
  }) as unknown as ProgrammeGetOutput;
const OFFER = {
  assessmentNotes: TEXT,
  level: TEXT,
  readiness: TEXT,
  expectedLength: TEXT,
  durationMinutes: 60,
  sessionCount: 40,
  total_piasters: 1_000_000,
  sessionPrice_piasters: 25_000,
  offeredAt: '2026-11-23T16:00:00.000Z',
} as const;

const by = (direction: Direction, arabic: string, english: string) =>
  direction === 'rtl' ? arabic : english;
const plain = (text: string) => unmarked(text).replace(/[⁦⁧]/g, '');
const texts = () =>
  screen.queryAllByText(/./).map((node) => plain([node.props.children].flat().join('')));
const TITLE = ['ملاحظات التقييم', 'Assessment notes'] as const;
const lastEdit = (direction: Direction) => {
  const date = plain(formatDate(EDITED, CAIRO, direction === 'rtl' ? 'ar' : 'en'));
  return by(direction, `آخر تعديل ${date}`, `Last edited ${date}`);
};

let queries: QueryClient;
const page = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <EnrollmentDetail />
  </QueryClientProvider>
);
const studentOf = (gender: 'male' | 'female') =>
  queries.setQueryData(ME_QUERY_KEY, { gender, timezone: CAIRO } as MeOutput);

beforeEach(() => {
  mockApi = fakeApi();
  mockPush.mockReset();
  mockApi.api.enrollments.get.query.mockResolvedValue(detail('active'));
  mockApi.api.programme.get.query.mockResolvedValue(programme());
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  studentOf('male');
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('«ملاحظات التقييم» on the student’s details', () => {
  it.each([
    ['male', 'يكتبها الشيخ ويحدّثها متى شاء.', 'Shaykh'],
    ['female', 'تكتبها المعلمة وتحدّثها متى شاءت.', 'Muallimah'],
  ] as const)(
    'to a %s student: the text, its last edit, who writes it, no edit',
    async (gender, who, english) => {
      studentOf(gender);
      await inBothDirections(page, async (_rendered, direction) => {
        // The file's first drawing: on a busy machine it takes longer than the usual second.
        expect(await screen.findByText(TEXT, {}, { timeout: 10_000 })).toBeTruthy();
        const wanted = [
          by(direction, ...TITLE),
          TEXT,
          lastEdit(direction),
          by(direction, who, `The ${english} writes them and updates them at any time.`),
        ];
        const drawn = texts();
        const places = wanted.map((text) => drawn.indexOf(text));
        expect(wanted.filter((_text, index) => places[index] === -1)).toEqual([]);
        expect(places).toEqual(places.toSorted((a, b) => a - b));
        expect(drawn).not.toContain(by(direction, 'تعديل الملاحظات', 'Edit the notes'));
      });
    },
    30_000,
  );

  it('on an ended enrollment too', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail('closed', 'completed'));
    mockApi.api.programme.get.query.mockResolvedValue(programme({ state: 'closed' }));
    await renderIn('rtl', page());
    expect(await screen.findByText(TEXT)).toBeTruthy();
    expect(texts()).toContain(lastEdit('rtl'));
  });

  it.each([null, undefined])('no section at all when the server answers %s', async (notes) => {
    mockApi.api.programme.get.query.mockResolvedValue(programme({ notes }));
    await renderIn('rtl', page());
    await waitFor(() => expect(mockApi.api.programme.get.query).toHaveBeenCalled());
    await waitFor(() => expect(queries.isFetching()).toBe(0));
    // 002:T266 (PR #185 r1 m7): the track once, on the head card; no heading of it over nothing.
    expect(texts().filter((text) => text === 'مسار الإجازة')).toHaveLength(1);
    expect(texts()).not.toContain(TITLE[0]);
    expect(texts().some((text) => text.includes('يكتبها الشيخ'))).toBe(false);
  });

  it('once, in the offer, while the offer shows the same text; both once the teacher changed it since', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail('offered'));
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ state: 'offered', offer: OFFER, monthCount: 10 }),
    );
    await renderIn('rtl', page());
    expect(await screen.findByText('رفض العرض')).toBeTruthy();
    expect(texts().filter((text) => text === TITLE[0])).toHaveLength(1);
    await cleanup();
    queries.clear();
    studentOf('male');
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({
        state: 'offered',
        offer: { ...OFFER, assessmentNotes: 'نص العرض' },
        monthCount: 10,
      }),
    );
    await renderIn('rtl', page());
    expect(await screen.findByText('رفض العرض')).toBeTruthy();
    expect(texts()).toEqual(expect.arrayContaining(['نص العرض', TEXT, lastEdit('rtl')]));
  });
});

describe('the assessment’s fee under review (006:T082, SRS DEC-199)', () => {
  const SUPPORT = 'للاستفسار تواصل مع الدعم';
  const shownFor = async (feeReview: object) => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail('closed', 'cancelled'));
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ state: 'closed', notes: null, ...feeReview }),
    );
    await renderIn('rtl', page());
    await waitFor(() => expect(mockApi.api.programme.get.query).toHaveBeenCalled());
    await waitFor(() => expect(queries.isFetching()).toBe(0));
    return texts();
  };

  it.each([
    ['open', 'تراجع الإدارة ردّ رسوم حلقة التقييم إليك.'],
    ['settled', 'انتهت الإدارة من مراجعة رسوم حلقة التقييم.'],
  ])('%s: says so, with the way to the support', async (feeReview, line) => {
    const drawn = await shownFor({ feeReview });
    expect(drawn).toEqual(expect.arrayContaining([line, SUPPORT]));
  });

  it('nothing where the server says nothing of it', async () => {
    const drawn = await shownFor({});
    expect(drawn).not.toContain(SUPPORT);
    expect(drawn.some((text) => text.includes('رسوم حلقة التقييم'))).toBe(false);
  });
});

describe('«احجز من جديد» on the lapsed offer (006:T050)', () => {
  it('opens the page of this enrollment’s teacher', async () => {
    mockApi.api.enrollments.get.query.mockResolvedValue(detail('closed', 'cancelled'));
    mockApi.api.programme.get.query.mockResolvedValue(
      programme({ state: 'closed', offer: OFFER, offerLapsed: { bookAgainOpen: true } }),
    );
    await renderIn('rtl', page());
    await fireEvent.press(await screen.findByRole('button', { name: 'احجز من جديد' }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(student)/discovery/[teacherId]',
      params: { teacherId: TEACHER_ID },
    });
  });
});
