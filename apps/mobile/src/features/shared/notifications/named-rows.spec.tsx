// 002:T248 (diff D Q2; frames te20, te21, st20 «الإشعارات»; SRS DEC-163): a row of the centre with the
// other party's name and the times, built from what `notifications.list` answers: each kind for both
// readers, the reminder by the time left and then by its date, «رُدّ قبل…» and «ادفع قبل…» only while
// open, a deleted person, a withheld name, and the fixed words for a row that names no one.
import type { NotificationItem } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, screen } from '@testing-library/react-native';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { fakeApi } from '../__tests__/api-double';
import { NotificationCentre } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-notifications', () => ({ getPermissionsAsync: async () => ({ granted: true }) }));
jest.mock('../push', () => ({ useAskForPush: () => undefined }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));

const SUBJECT = {
  id: '0193a6f0-0000-7000-8000-0000000000a1',
  nameAr: 'التجويد',
  nameEn: 'Tajweed',
};
const TEACHER = {
  role: 'teacher',
  displayNameOrNull: 'أحمد المصري',
  deleted: false,
  gender: 'male',
} as const;
const STUDENT = {
  role: 'student',
  displayNameOrNull: 'زياد سامي',
  deleted: false,
  gender: 'male',
} as const;
const ANSWERED = '2026-12-10T13:45:00.000Z';

const item = (kind: string, over: Partial<NotificationItem>): NotificationItem => ({
  notificationId: '0193a6f0-0000-7000-8000-000000000001',
  kind,
  group: 'today',
  read: false,
  createdAt: ANSWERED,
  sessionId: '0193a6f0-0000-7000-8000-0000000000d1',
  enrollmentId: '0193a6f0-0000-7000-8000-0000000000e1',
  track: 'recitation',
  subject: SUBJECT,
  ...over,
});

let queries: QueryClient;
const centre = () => (
  <QueryClientProvider client={queries}>
    <NotificationCentre viewer="teacher" targets={{ session: '/(teacher)/sessions/[id]' }} />
  </QueryClientProvider>
);
const answers = (row: NotificationItem, answeredAt = ANSWERED) =>
  mockApi.api.notifications.list.query.mockResolvedValue({
    items: [row],
    timezone: 'Africa/Cairo',
    answeredAt,
  });
const texts = () => screen.queryAllByText(/./).map((node) => unmarked(String(node.props.children)));
/** The row's title and its second line, in Arabic unless `direction` says English. */
const read = async (
  row: NotificationItem,
  answeredAt?: string,
  direction: 'rtl' | 'ltr' = 'rtl',
): Promise<[string, string]> => {
  const today = direction === 'rtl' ? 'اليوم' : 'Today';
  answers(row, answeredAt);
  await renderIn(direction, centre());
  await screen.findByText(today);
  const all = texts();
  const at = all.indexOf(today) + 1;
  await cleanup();
  queries.clear();
  return [all[at]!, all[at + 1]!];
};

beforeEach(() => {
  mockApi = fakeApi();
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(async () => {
  await cleanup();
  jest.useRealTimers();
  queries.clear();
});

describe('the reminder (002:T248)', () => {
  const at = (startsAt: string, scheduled = true) => ({ session: { startsAt, scheduled } });

  it('te20: «حلقتك بعد 15 دقيقة» over the student, the track and the time', async () => {
    expect(
      await read(item('session_reminder', { person: STUDENT, ...at('2026-12-10T14:00:00.000Z') })),
    ).toEqual(['حلقتك بعد 15 دقيقة', 'زياد سامي · مسار الحفظ · 4:00 م']);
  });

  it('later on the day in hours, on the next day «غدًا», further in days', async () => {
    const title = async (startsAt: string) =>
      (await read(item('session_reminder', { person: STUDENT, ...at(startsAt) })))[0];
    expect(await title('2026-12-10T17:45:00.000Z')).toBe('حلقتك بعد 4 ساعات');
    expect(await title('2026-12-11T13:45:00.000Z')).toBe('تذكير: حلقتك غدًا');
    expect(await title('2026-12-13T13:45:00.000Z')).toBe('حلقتك بعد 3 أيام');
  });

  it('minutes stay minutes over midnight', async () => {
    expect(
      (
        await read(
          item('session_reminder', { person: STUDENT, ...at('2026-12-10T22:05:00.000Z') }),
          '2026-12-10T21:50:00.000Z',
        )
      )[0],
    ).toBe('حلقتك بعد 15 دقيقة');
  });

  it('st20: a student reads the date, the time and the titled teacher', async () => {
    expect(
      await read(item('session_reminder', { person: TEACHER, ...at('2026-12-11T16:00:00.000Z') })),
    ).toEqual(['تذكير: حلقتك غدًا', 'الجمعة، 11 ديسمبر · 6:00 م · الشيخ أحمد المصري']);
  });

  it('once its time came, or once it is no longer planned: «تذكير بحلقتك» with its date', async () => {
    const past = item('session_reminder', {
      person: STUDENT,
      ...at('2026-12-10T14:00:00.000Z'),
    });
    const dated = ['تذكير بحلقتك', 'زياد سامي · مسار الحفظ · الخميس، 10 ديسمبر · 4:00 م'];
    expect(await read(past, '2026-12-11T09:00:00.000Z')).toEqual(dated);
    expect(
      await read(
        item('session_reminder', { person: STUDENT, ...at('2026-12-10T14:00:00.000Z', false) }),
      ),
    ).toEqual(dated);
  });

  it('a page left open counts on, and turns to the date when the time comes', async () => {
    jest.useFakeTimers({ now: new Date('2030-01-01T00:00:00.000Z') });
    answers(item('session_reminder', { person: STUDENT, ...at('2026-12-10T14:00:00.000Z') }));
    await renderIn('rtl', centre());
    await act(async () => void (await jest.advanceTimersByTimeAsync(100)));
    expect(texts()).toContain('حلقتك بعد 15 دقيقة');
    await act(async () => void (await jest.advanceTimersByTimeAsync(5 * 60_000)));
    expect(texts()).toContain('حلقتك بعد 10 دقائق');
    await act(async () => void (await jest.advanceTimersByTimeAsync(11 * 60_000)));
    expect(texts()).toContain('تذكير بحلقتك');
  });
});

describe('a move request (002:T248)', () => {
  const from = '2026-12-10T19:00:00.000Z';
  const to = '2026-12-14T18:00:00.000Z';
  const OTHER = { ...STUDENT, displayNameOrNull: 'مالك إبراهيم' };

  it('te20: «طلب نقل من …» with both times and «رُدّ قبل…»', async () => {
    const row = item('cancellation_requested', {
      person: OTHER,
      move: { from, to, answerBy: '2026-12-11T07:00:00.000Z' },
    });
    expect(await read(row)).toEqual([
      'طلب نقل من مالك إبراهيم',
      'حلقة الخميس، 10 ديسمبر 9:00 م إلى الاثنين، 14 ديسمبر 8:00 م · رُدّ قبل الجمعة، 11 ديسمبر 9:00 ص',
    ]);
  });

  it('no «رُدّ قبل…» once it is not served, nor once its time passed; no new time while none is picked', async () => {
    const [, answered] = await read(
      item('cancellation_requested', { person: OTHER, move: { from, to } }),
    );
    expect(answered).toBe('حلقة الخميس، 10 ديسمبر 9:00 م إلى الاثنين، 14 ديسمبر 8:00 م');
    const [, over] = await read(
      item('cancellation_requested', { person: OTHER, move: { from, to, answerBy: ANSWERED } }),
    );
    expect(over).toBe(answered);
    const [title, open] = await read(
      item('cancellation_requested', { person: TEACHER, move: { from } }),
    );
    expect(title).toBe('طلب نقل من الشيخ أحمد المصري');
    expect(open).toBe('حلقة الخميس، 10 ديسمبر 9:00 م');
  });

  it('the answer names who and the times; a declined one says it stands only while it does', async () => {
    expect(
      await read(item('cancellation_request_accepted', { person: TEACHER, move: { from, to } })),
    ).toEqual([
      'قُبل طلب النقل',
      'الشيخ أحمد المصري · حلقة الخميس، 10 ديسمبر 9:00 م إلى الاثنين، 14 ديسمبر 8:00 م',
    ]);
    const declined = (scheduled: boolean) =>
      read(
        item('cancellation_request_declined', {
          person: TEACHER,
          session: { startsAt: from, scheduled },
          move: { from, to },
        }),
      );
    expect(await declined(true)).toEqual([
      'رُفض طلب النقل',
      'الشيخ أحمد المصري · حلقة الخميس، 10 ديسمبر 9:00 م باقية في موعدها',
    ]);
    expect((await declined(false))[1]).toBe('الشيخ أحمد المصري · حلقة الخميس، 10 ديسمبر 9:00 م');
  });
});

describe('the payments, the offer and the name (002:T248)', () => {
  const first = '2026-12-12T16:00:00.000Z';

  it('st20: the paid package by its track, its count and its weekly time, or its first session', async () => {
    const paid = (purchase: NotificationItem['purchase']) =>
      read(item('payment_confirmed', { person: TEACHER, purchase }));
    expect(await paid({ sessionCount: 8, weeklyTimes: 1, firstSessionStartsAt: first })).toEqual([
      'تم تأكيد الدفع',
      'مسار الحفظ · 8 حلقات · كل يوم السبت 6:00 م من 12 ديسمبر',
    ]);
    expect((await paid({ sessionCount: 8, weeklyTimes: 2, firstSessionStartsAt: first }))[1]).toBe(
      'مسار الحفظ · 8 حلقات · أول حلقة السبت، 12 ديسمبر 6:00 م',
    );
    expect((await paid({ sessionCount: 8, weeklyTimes: 1 }))[1]).toBe('مسار الحفظ · 8 حلقات');
    expect((await paid(undefined))[1]).toBe('الشيخ أحمد المصري · مسار الحفظ');
  });

  it('st20: the offer, named by the teacher’s gender, with «ادفع قبل…» while it is open', async () => {
    const offer = (over: Partial<NotificationItem>) =>
      read(item('programme_offer_received', { person: TEACHER, ...over }));
    expect(await offer({ payBy: '2026-12-15T10:00:00.000Z' })).toEqual([
      'وصلك عرض الشيخ',
      'الشيخ أحمد المصري · ادفع قبل 15 ديسمبر 12:00 م',
    ]);
    expect((await offer({}))[1]).toBe('الشيخ أحمد المصري · مسار الحفظ');
    expect((await offer({ payBy: ANSWERED }))[1]).toBe('الشيخ أحمد المصري · مسار الحفظ');
    expect(
      (
        await offer({
          person: { ...TEACHER, displayNameOrNull: 'هدى سالم', gender: 'female' },
        })
      )[0],
    ).toBe('وصلك عرض المعلمة');
  });

  // 006:T079 (SRS DEC-183): the teacher's two while an offer is awaited.
  it('the offer to write, and the reminder once it is late, name the student', async () => {
    for (const [kind, title] of [
      ['programme_offer_requested', 'حان وقت إرسال العرض'],
      ['programme_offer_late', 'تأخّر إرسال العرض'],
    ] as const) {
      expect(await read(item(kind, { person: STUDENT }))).toEqual([
        title,
        'زياد سامي · اكتب العرض وأرسله.',
      ]);
    }
  });

  // 005:T053 (SRS DEC-194): a make-up to choose, one booked, and a session postponed or cancelled.
  it('a make-up and a changed session name the other party and the session’s own time', async () => {
    const session = { startsAt: '2026-12-12T16:00:00.000Z', scheduled: false };
    for (const [kind, title] of [
      ['makeup_proposed', 'حلقة تعويضية في انتظار اختيار موعدها'],
      ['makeup_booked', 'حُجز موعد حلقة تعويضية'],
      ['session_time_changed', 'تغيير في موعد إحدى حلقاتك'],
    ] as const) {
      expect(await read(item(kind, { person: TEACHER, session }))).toEqual([
        title,
        'الشيخ أحمد المصري · السبت، 12 ديسمبر · 6:00 م',
      ]);
    }
    expect((await read(item('makeup_booked', { person: TEACHER })))[1]).toBe(
      'الموعد وتفاصيله في التطبيق.',
    );
  });

  // 005:T054 (SRS DEC-201): a renewal is paid before its end; a request names who sent it.
  it('an opened renewal names the teacher and «ادفع قبل…» while it is open', async () => {
    const renewal = (payBy?: string) =>
      item('renewal_opened', { person: TEACHER, ...(payBy === undefined ? {} : { payBy }) });
    expect(await read(renewal('2026-12-15T10:00:00.000Z'))).toEqual([
      'تجديد الباقة متاح الآن',
      'الشيخ أحمد المصري · ادفع قبل 15 ديسمبر 12:00 م',
    ]);
    expect((await read(renewal()))[1]).toBe('الشيخ أحمد المصري · مسار الحفظ');
    expect((await read(renewal('2026-12-15T10:00:00.000Z'), undefined, 'ltr'))[0]).toBe(
      'Your renewal is open',
    );
  });

  it('a weekly-time request names who sent it, to either reader', async () => {
    const asked = (person: NotificationItem['person']) => item('time_request_received', { person });
    expect(await read(asked(STUDENT))).toEqual([
      'طلب تغيير في المواعيد الأسبوعية',
      'زياد سامي · مسار الحفظ',
    ]);
    expect((await read(asked(TEACHER)))[1]).toBe('الشيخ أحمد المصري · مسار الحفظ');
    expect((await read(asked(TEACHER), undefined, 'ltr'))[0]).toBe(
      'A request to change a weekly time',
    );
  });

  it('a payment that failed or ran out, and the certificate’s name', async () => {
    expect(
      await read(item('payment_failed', { person: TEACHER, payBy: '2026-12-10T14:20:00.000Z' })),
    ).toEqual(['لم يتم الدفع', 'الشيخ أحمد المصري · ادفع قبل 10 ديسمبر 4:20 م']);
    expect(await read(item('payment_failed', { person: TEACHER }))).toEqual([
      'لم يتم الدفع',
      'الشيخ أحمد المصري · مسار الحفظ',
    ]);
    expect(await read(item('payment_expired', { person: TEACHER }))).toEqual([
      'انتهت مهلة الدفع',
      'الشيخ أحمد المصري · مسار الحفظ',
    ]);
    expect(await read(item('certificate_name_requested', { person: TEACHER }))).toEqual([
      'اسمك في الشهادة',
      'الشيخ أحمد المصري · اكتب اسمك كما تريده في الشهادة.',
    ]);
  });
});

describe('who the row names (002:T248)', () => {
  const move = { from: '2026-12-10T19:00:00.000Z' };
  const titleOf = async (person: NotificationItem['person']) =>
    (await read(item('cancellation_requested', { person, move })))[0];

  it('a deleted person by his role, and a withheld name', async () => {
    expect(await titleOf({ role: 'student', displayNameOrNull: null, deleted: true })).toBe(
      'طلب نقل من طالب محذوف',
    );
    expect(await titleOf({ role: 'teacher', displayNameOrNull: null, deleted: true })).toBe(
      'طلب نقل من معلم محذوف',
    );
    expect(
      await read(
        item('cancellation_requested', {
          person: { role: 'teacher', displayNameOrNull: null, deleted: false },
          move,
        }),
      ),
    ).toEqual(['طلب نقل حلقة', 'الاسم غير متاح · حلقة الخميس، 10 ديسمبر 9:00 م']);
  });

  it('an older server’s row, or one with no time, keeps the fixed words', async () => {
    const fixed = ['تذكير بحلقتك', 'موعد حلقتك يقترب، والدخول إليها من التطبيق.'];
    expect(await read(item('session_reminder', {}))).toEqual(fixed);
    expect(await read(item('session_reminder', { person: STUDENT }))).toEqual(fixed);
    expect((await read(item('cancellation_requested', { person: STUDENT })))[0]).toBe(
      'طلب نقل حلقة',
    );
    expect((await read(item('ijazah_issued', { person: STUDENT })))[0]).toBe('إشعار جديد');
  });

  it('draws in both directions', async () => {
    answers(
      item('session_reminder', {
        person: STUDENT,
        session: { startsAt: '2026-12-10T14:00:00.000Z', scheduled: true },
      }),
    );
    await inBothDirections(centre, async (_rendered, direction) => {
      await screen.findByText(direction === 'rtl' ? 'اليوم' : 'Today');
      expect(texts()).toContain(
        direction === 'rtl' ? 'حلقتك بعد 15 دقيقة' : 'Your session is in 15 minutes',
      );
    });
  });
});
