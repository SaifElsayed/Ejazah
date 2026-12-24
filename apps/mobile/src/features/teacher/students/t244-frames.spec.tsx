// 002:T244 (diff D #22, #24, #26, #28, #33): «تفاصيل الاشتراك» of the teacher as drawn (te25, te35, te36:
// the card, its order, the ended state) and «عرض البرنامج» as its own page (te27 to te34): the sticky
// «إرسال العرض», the student's times as rows, the count, and the way in and out of it.
import type {
  ListedSession,
  MeOutput,
  ProgrammeGetOutput,
  SessionStatus,
  TeacherStudentsGetOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ReactElement } from 'react';

import { colour, renderIn, styleOf, unmarked } from '../../../design/primitives/__tests__/harness';
import { ME_QUERY_KEY } from '../../../lib/account';
import { fakeApi } from '../../shared/__tests__/api-double';
import { TeacherEnrollment } from './screens/TeacherEnrollment';
import { TeacherOffer } from './screens/TeacherOffer';

const mockPush = jest.fn();
const mockDismissTo = jest.fn();
let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockPush(route),
    dismissTo: (route: unknown) => mockDismissTo(route),
    back: jest.fn(),
  },
  useLocalSearchParams: () => ({ enrollmentId: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'offer-key' }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const STUDENT = 'زياد سامي';

/** A session of December 2026 at 20:00 in Cairo, stored as number `n`. */
function held(n: number, day: string, status: SessionStatus): ListedSession {
  return {
    sessionId: `0193a6f0-0000-7000-8000-0000000005${String(n).padStart(2, '0')}`,
    sequenceNumber: n,
    localDate: day,
    startTimeLocal: '20:00',
    timezone: CAIRO,
    startsAt: `${day}T18:00:00.000Z`,
    endsAt: `${day}T18:45:00.000Z`,
    status,
    pendingCancellation: false,
    disputed: false,
  };
}
const DONE = [
  held(1, '2026-12-01', 'done'),
  held(2, '2026-12-05', 'done'),
  held(3, '2026-12-08', 'done'),
];
const AHEAD = [held(4, '2026-12-12', 'scheduled'), held(5, '2026-12-26', 'scheduled')];

function enrollment(of: Partial<TeacherStudentsGetOutput> = {}): TeacherStudentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    student: {
      studentId: '0193a6f0-0000-7000-8000-0000000000b9',
      displayName: STUDENT,
      displayNameOrNull: STUDENT,
      deleted: false,
    },
    summary: {
      subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ', nameEn: 'Hifz' },
      track: 'recitation',
      sessionCount: 8,
      sessionDurationMinutes: 45,
    },
    status: 'confirmed',
    paused: false,
    next: AHEAD[0],
    last: AHEAD[1]!,
    upcoming: 2,
    completed: 3,
    remaining: 5,
    sessions: [...DONE, ...AHEAD],
    ijazahRequest: null,
    programme: { state: 'active', payBy: null, payReminderFrom: null },
    ...of,
  } as TeacherStudentsGetOutput;
}
const ended = () =>
  enrollment({
    summary: { ...enrollment().summary, track: 'ijazah_track', sessionCount: 24 },
    status: 'completed',
    next: undefined,
    last: DONE[2]!,
    upcoming: 0,
    completed: 24,
    remaining: 0,
    sessions: DONE,
  });

const weekly = (
  n: number,
  dayOfWeek: number,
  startTimeLocal: string,
  heldUntil: string | null,
) => ({
  slotId: `0193a6f0-0000-7000-8000-00000000080${n}`,
  dayOfWeek,
  startTimeLocal,
  durationMinutes: 30,
  heldUntil,
});
const NOTES = 'حفظك ثابت في جزء عمّ';
const TERMS = {
  slotMinutes: 30,
  prices: { m30_piasters: 16_000, m45_piasters: 21_000, m60_piasters: 26_000 },
  times: [
    { ...weekly(1, 6, '10:00', null), stretches: [stretch(45, 15), stretch(60, 30)] },
    { ...weekly(2, 2, '16:00', null), stretches: [stretch(45, 15), stretch(60, 30)] },
  ],
  freeTimes: [{ ...weekly(3, 3, '16:00', null), stretches: [stretch(45, 15), stretch(60, 30)] }],
};
function stretch(durationMinutes: 45 | 60, addedMinutes: number) {
  return { durationMinutes, addedMinutes, free: true, blockedBy: null };
}
function programme(of: object = {}): ProgrammeGetOutput {
  return {
    state: 'active',
    offerDueAt: null,
    payBy: null,
    offer: null,
    plan: 'monthly',
    monthsPaid: 2,
    monthCount: 3,
    nextDueAt: '2026-12-14T17:30:00.000Z',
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
    notes: {
      text: NOTES,
      editedAt: '2026-12-01T10:00:00.000Z',
      canEdit: true,
      hidden: false,
      track: 'recitation',
    },
    ...of,
  } as ProgrammeGetOutput;
}
/** 006:T079 (SRS DEC-183): an administrator set the offer a limit. */
const LIMITED = { offerClosesAt: '2026-12-13T08:00:00.000Z' };
const awaiting = (of: object = {}) =>
  programme({
    state: 'awaiting_offer',
    offerDueAt: '2026-12-13T08:00:00.000Z',
    monthsPaid: 0,
    monthCount: null,
    nextDueAt: null,
    offerTerms: TERMS,
    ...of,
  });

const texts = () =>
  screen
    .queryAllByText(/./)
    .map((node) => unmarked([node.props.children].flat().join('')).replace(/[⁦-⁩]/g, ''));
const inOrder = (wanted: readonly string[]) => {
  const drawn = texts();
  const places = wanted.map((text) => drawn.indexOf(text));
  expect(wanted.filter((_text, index) => places[index] === -1)).toEqual([]);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
};
const button = (name: string) => screen.getByRole('button', { name });
const off = (name: string) =>
  (button(name).props.accessibilityState as { disabled?: boolean } | undefined)?.disabled === true;

let queries: QueryClient;
const within = (ui: ReactElement) => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);
const get = () => mockApi.api.teacher.students.get.query;
const read = () => mockApi.api.programme.get.query;
const offer = () => mockApi.api.programme.offer.mutate;
const times = (list: readonly ReturnType<typeof weekly>[]) =>
  Object.assign(mockApi.api.programme, {
    timeRequests: {
      get: {
        query: async () => ({ open: null, times: list, nextAllowedAt: null, lastSwap: null }),
      },
      nextMonth: { query: async () => ({ removed: [] }) },
    },
  });

beforeEach(() => {
  mockApi = fakeApi();
  mockPush.mockReset();
  mockDismissTo.mockReset();
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, { gender: 'male', timezone: CAIRO } as MeOutput);
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('«تفاصيل الاشتراك» while it runs (te25, te35)', () => {
  beforeEach(() => {
    get().mockResolvedValue(enrollment());
    read().mockResolvedValue(programme());
    times([
      weekly(1, 6, '18:00', null),
      weekly(2, 2, '20:00', null),
      // A replaced time held until the change is not one of his weekly times.
      weekly(3, 4, '09:00', '2026-12-20T00:00:00.000Z'),
    ]);
  });

  it('lists every weekly time, what was held and the last date, with the track’s badge alone', async () => {
    await renderIn('rtl', within(<TeacherEnrollment />));
    await waitFor(() => expect(texts()).toContain('السبت 6:00 م والثلاثاء 8:00 م'));
    expect(texts()).toContain('تمت 3 من 8');
    expect(texts()).toContain('حتى 26 ديسمبر');
    expect(texts()).toContain('مسار الحفظ');
    expect(texts()).not.toContain('جارٍ');
  });

  it('stands in the frame’s order: the buttons in the card, the notes, «الحلقات القادمة», the renewal last', async () => {
    read().mockResolvedValue(programme({ renewalEnabled: true }));
    await renderIn('rtl', within(<TeacherEnrollment />));
    await screen.findByText(NOTES);
    inOrder([
      STUDENT,
      'تمت 3 من 8',
      'المحادثة',
      'تغيير الموعد',
      'ملاحظات التقييم',
      'الحلقات القادمة',
      'كل الحلقات',
      'تجديد الباقة',
    ]);
  });

  it('says «متوقف مؤقتًا» in place of the track while paused, with no bar (te81)', async () => {
    get().mockResolvedValue(enrollment({ paused: true, sessions: [], next: undefined }));
    read().mockResolvedValue(
      programme({ state: 'paused', paused: { since: '2026-12-01T08:00:00.000Z' } }),
    );
    await renderIn('rtl', within(<TeacherEnrollment />));
    await screen.findByText(STUDENT);
    expect(texts()).toContain('متوقف مؤقتًا');
    // 002:T256: the programme's card alone is titled by the track.
    expect(texts().filter((text) => text === 'مسار الحفظ')).toHaveLength(1);
    expect(texts().some((text) => text.startsWith('تمت '))).toBe(false);
  });
});

describe('«تفاصيل الاشتراك» once ended (te36)', () => {
  it('says «انتهى» with what was held and the last day, the chat alone, the request with his name, and the count', async () => {
    get().mockResolvedValue(ended());
    read().mockResolvedValue(programme({ state: 'closed' }));
    await renderIn('rtl', within(<TeacherEnrollment />));
    await screen.findByText(NOTES);
    inOrder([
      'انتهى',
      'تمت 24 من 24 حلقة · آخرها 8 ديسمبر',
      `طلب إجازة ل${STUDENT}`,
      'ملاحظات التقييم',
      'كل الحلقات',
      '3',
    ]);
    expect(texts()).not.toContain('مكتمل');
    expect(screen.queryByText(/تغيير الموعد/)).toBeNull();
    expect(texts().some((text) => text.startsWith('حتى '))).toBe(false);
  });

  it('keeps the word of an enrollment the administration ended', async () => {
    get().mockResolvedValue({ ...ended(), status: 'cancelled' });
    read().mockResolvedValue(programme({ state: 'closed' }));
    await renderIn('rtl', within(<TeacherEnrollment />));
    await screen.findByText(STUDENT);
    expect(texts()).toContain('ملغى');
    expect(texts()).not.toContain('انتهى');
  });
});

describe('the way to «عرض البرنامج»', () => {
  it('the programme’s card says until when and opens the page; it holds no field', async () => {
    get().mockResolvedValue(enrollment());
    read().mockResolvedValue(awaiting(LIMITED));
    await renderIn('rtl', within(<TeacherEnrollment />));
    await fireEvent.press(await screen.findByRole('button', { name: 'كتابة العرض' }));
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/(teacher)/students/[enrollmentId]/offer',
      params: { enrollmentId: ENROLLMENT_ID },
    });
    expect(texts()).toContain('أرسل العرض قبل الأحد، 13 ديسمبر · 10:00 ص');
    expect(screen.queryByText('إرسال العرض')).toBeNull();
    expect(screen.queryByLabelText('ملاحظات التقييم')).toBeNull();
  });

  // 006:T079 (SRS DEC-183).
  it.each([
    ['before it is late, no line', '2026-12-13T07:59:59.000Z', false],
    ['once it is late, that it may still be sent', '2026-12-13T08:00:01.000Z', true],
  ] as const)('an open time, %s: the card opens the page', async (_name, now, late) => {
    jest.useFakeTimers({ now: new Date(now) });
    get().mockResolvedValue(enrollment());
    read().mockResolvedValue(awaiting());
    await renderIn('rtl', within(<TeacherEnrollment />));
    await screen.findByRole('button', { name: 'كتابة العرض' });
    expect(texts().some((text) => text.startsWith('أرسل العرض قبل'))).toBe(false);
    expect(texts().includes('تأخّر العرض، والطالب في انتظاره. يمكنك إرساله الآن.')).toBe(late);
    jest.useRealTimers();
  });

  it('the card opens nothing once the terms are gone', async () => {
    get().mockResolvedValue(enrollment());
    read().mockResolvedValue(awaiting({ offerTerms: null }));
    await renderIn('rtl', within(<TeacherEnrollment />));
    await waitFor(() => expect(texts()).toContain('بانتظار عرضك'));
    expect(screen.queryByText('كتابة العرض')).toBeNull();
  });

  it('is a route of its own, drawn without the tabs', () => {
    const app = path.resolve(__dirname, '../../../app/(teacher)');
    const route = readFileSync(path.join(app, 'students/[enrollmentId]/offer.tsx'), 'utf8');
    expect(route).toContain("from '../../../../features/teacher/students';");
    expect(readFileSync(path.join(app, '_layout.tsx'), 'utf8')).toContain(
      "'students/[enrollmentId]/offer'",
    );
  });
});

describe('«عرض البرنامج» (te27, te29, te31, te34)', () => {
  beforeEach(() => {
    get().mockResolvedValue(
      enrollment({ summary: { ...enrollment().summary, track: 'ijazah_track' } }),
    );
    read().mockResolvedValue(awaiting());
  });
  const page = async () => {
    await renderIn('rtl', within(<TeacherOffer />));
    await screen.findByRole('button', { name: 'إرسال العرض' });
  };

  it('is titled, with the deadline in the warning tone and each time a row of its length', async () => {
    read().mockResolvedValue(awaiting(LIMITED));
    await page();
    expect(screen.getByRole('header', { name: 'عرض الاشتراك' })).toBeTruthy();
    inOrder([
      'عرض الاشتراك',
      'اكتب للطالب ملاحظات التقييم، واختر مدة الحلقة وعدد الحلقات.',
      'أرسل العرض قبل الأحد، 13 ديسمبر · 10:00 ص',
      'مواعيد الطالب',
      'السبت · 10:00 ص',
      '30 دقيقة',
      'تبديل',
      'إزالة',
      'الثلاثاء · 4:00 م',
      'مدة الحلقة',
      'عدد الحلقات',
      'إرسال العرض',
    ]);
    expect(styleOf(screen.getAllByText('تبديل')[0]!)['color']).toBe(
      colour('light', 'primary-strong'),
    );
    expect(styleOf(screen.getAllByText('إزالة')[0]!)['color']).toBe(colour('light', 'danger'));
  });

  it('counts by the stepper, from a month of his times', async () => {
    await page();
    const count = () => screen.getByLabelText('عدد الحلقات').props.value;
    expect(count()).toBe('8');
    await fireEvent.press(button('أكثر'));
    expect(count()).toBe('9');
    await fireEvent.changeText(screen.getByLabelText('عدد الحلقات'), '٢٤');
    expect(count()).toBe('24');
  });

  it('stretched: each row its range, and the hint names the time reserved and its new length', async () => {
    await page();
    await fireEvent.press(screen.getByRole('radio', { name: /60/ }));
    expect(texts()).toContain('السبت · 10:00 ص – 11:00 ص');
    expect(texts().filter((text) => text === 'يمتد 30 دقيقة، ووقتك بعده فارغ')).toHaveLength(2);
    expect(texts()).toContain(
      'الموعد المحجوز 30 دقيقة، ويمتد إلى 60 لأن وقتك بعده فارغ. يُحجز الوقت الزائد للطالب، ويراه في العرض قبل الدفع.',
    );
  });

  it('a time removed says so with «تراجع», and the last one kept cannot go', async () => {
    await page();
    await fireEvent.press(screen.getAllByRole('button', { name: 'إزالة' })[0]!);
    expect(texts()).toContain('أُزيل من العرض');
    expect(off('إزالة')).toBe(true);
    await fireEvent.press(button('إزالة'));
    expect(screen.getAllByText('أُزيل من العرض')).toHaveLength(1);
    await fireEvent.press(button('تراجع'));
    expect(screen.queryByText('أُزيل من العرض')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'إزالة' })).toHaveLength(2);
  });

  it('on «مسار الحفظ» the lede names no count and the count is a row', async () => {
    get().mockResolvedValue(enrollment());
    await page();
    expect(texts()).toContain('اكتب للطالب ملاحظات التقييم، واختر مدة الحلقة.');
    inOrder(['مدة الحلقة', 'عدد الحلقات', '8 · 4 لكل موعد في الشهر']);
    expect(screen.queryByLabelText('عدد الحلقات')).toBeNull();
  });

  it('once sent, returns to the enrollment', async () => {
    offer().mockImplementation(async () => {
      read().mockResolvedValue(programme({ state: 'offered' }));
      return { total_piasters: 1, sessionPrice_piasters: 1, monthCount: 1 };
    });
    await page();
    await fireEvent.changeText(screen.getByLabelText('ملاحظات التقييم'), NOTES);
    expect(mockDismissTo).not.toHaveBeenCalled();
    await fireEvent.press(button('إرسال العرض'));
    await waitFor(() =>
      expect(mockDismissTo).toHaveBeenCalledWith({
        pathname: '/(teacher)/students/[enrollmentId]',
        params: { enrollmentId: ENROLLMENT_ID },
      }),
    );
    expect(offer()).toHaveBeenCalledTimes(1);
  });

  it('refused, stays with the refusal and what he wrote', async () => {
    offer().mockRejectedValue(new Error('down'));
    await page();
    await fireEvent.changeText(screen.getByLabelText('ملاحظات التقييم'), NOTES);
    await fireEvent.press(button('إرسال العرض'));
    await waitFor(() => expect(offer()).toHaveBeenCalledTimes(1));
    expect(screen.getByLabelText('ملاحظات التقييم').props.value).toBe(NOTES);
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it('opened from an old link with no offer to write, returns to the enrollment', async () => {
    read().mockResolvedValue(programme({ state: 'offered' }));
    await renderIn('rtl', within(<TeacherOffer />));
    await waitFor(() => expect(mockDismissTo).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('إرسال العرض')).toBeNull();
  });

  it('a cached answer from before the assessment does not send him back', async () => {
    queries.setQueryData(
      ['teacher', 'programme', ENROLLMENT_ID],
      awaiting({ offerDueAt: null, offerTerms: null }),
    );
    await page();
    expect(mockDismissTo).not.toHaveBeenCalled();
  });

  it('says the load error with a retry when the read fails', async () => {
    read().mockRejectedValue(new Error('down'));
    await renderIn('rtl', within(<TeacherOffer />));
    await waitFor(() => expect(button('إعادة المحاولة')).toBeTruthy());
    read().mockResolvedValue(awaiting());
    await fireEvent.press(button('إعادة المحاولة'));
    expect(await screen.findByRole('button', { name: 'إرسال العرض' })).toBeTruthy();
  });
});
