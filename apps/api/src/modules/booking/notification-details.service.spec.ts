// 002:T248 (SRS DEC-163; FR-NOTIF-2 and 005 FR-632 as amended): what each kind of the notification
// centre's rows says, over scripted reads: the other person, the track and subject, the session's
// time, a move request's two times and its deadline, a deadline to pay, and a package bought. The
// queries themselves are `tests/db-integrity/notification-details.spec.ts`'s.
import { describe, expect, it, vi } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { SessionPartyRecord } from '../identity/index.js';
import type { NotifiedMoveRequestRow, NotifiedSessionRow } from '../sessions/index.js';
import type { NotifiedEnrollmentRow } from './notification-details.repository.js';
import {
  createNotificationDetails,
  type NotificationDetailsStore,
  type NotifiedRow,
} from './notification-details.service.js';

const uuid = (tail: string) => `0199f6a0-0000-7000-8000-${tail.padStart(12, '0')}`;
const STUDENT = uuid('a1');
const TEACHER = uuid('a2');
const ENROLLMENT = uuid('e1');
const SESSION = uuid('d1');
const SUBJECT = { id: uuid('b1'), nameAr: 'التجويد', nameEn: 'Tajweed' };
const at = (instant: string) => new Date(instant);
/** Tuesday 8 December 2026, noon in Cairo. */
const NOW = at('2026-12-08T10:00:00.000Z');
const SENT = at('2026-12-08T09:00:00.000Z');
/** `move_request_notice_hours`, as the seed plants it. */
const NOTICE_HOURS = 12;

const session: NotifiedSessionRow = {
  id: SESSION,
  enrollmentId: ENROLLMENT,
  startsAt: at('2026-12-10T19:00:00.000Z'),
  scheduled: true,
};
const enrollment: NotifiedEnrollmentRow = {
  id: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  status: 'confirmed',
  track: 'recitation',
  subjectId: SUBJECT.id,
  sessionCount: 8,
  programme: null,
  heldUntil: null,
  weeklyTimes: 1,
};
const party = (displayName: string, changes: Partial<SessionPartyRecord> = {}) => ({
  gender: 'male' as const,
  accountStatus: 'active' as const,
  teacherApproved: true,
  displayName,
  ...changes,
});
const PARTIES = new Map<string, SessionPartyRecord>([
  [STUDENT, party('مالك إبراهيم', { teacherApproved: false })],
  [TEACHER, party('أحمد المصري')],
]);
/** Monday 14 December, 8:00 pm in Cairo. */
const ASKED = {
  makeupTimeId: uuid('c1'),
  localDate: '2026-12-14',
  startTimeLocal: '20:00:00',
  timezone: 'Africa/Cairo',
} as NonNullable<NotifiedMoveRequestRow['requested']>;
const request = (changes: Partial<NotifiedMoveRequestRow> = {}): NotifiedMoveRequestRow => ({
  sessionId: SESSION,
  requestedByUserId: STUDENT,
  status: 'pending',
  createdAt: SENT,
  requested: ASKED,
  ...changes,
});

const TEACHER_PERSON = {
  role: 'teacher',
  displayNameOrNull: 'أحمد المصري',
  deleted: false,
  gender: 'male',
};
const STUDENT_PERSON = { ...TEACHER_PERSON, role: 'student', displayNameOrNull: 'مالك إبراهيم' };

function row(kind: string, changes: Partial<NotifiedRow> = {}): NotifiedRow {
  return {
    notificationId: uuid('f1'),
    kind,
    createdAt: SENT,
    enrollmentId: ENROLLMENT,
    ...changes,
  };
}
const ofSession = (kind: string, changes: Partial<NotifiedRow> = {}) =>
  row(kind, { sessionId: SESSION, ...changes });

function readerOver(changes: Partial<NotificationDetailsStore> = {}) {
  const store = {
    sessionsOf: vi.fn(async () => [session]),
    enrollmentsOf: vi.fn(async () => [enrollment]),
    partiesOf: vi.fn(async () => PARTIES),
    subjectsOf: vi.fn(async () => new Map([[SUBJECT.id, SUBJECT]])),
    moveRequestsOf: vi.fn(async () => [] as readonly NotifiedMoveRequestRow[]),
    firstSessionsOf: vi.fn(async () => new Map([[ENROLLMENT, at('2026-12-12T16:00:00.000Z')]])),
    ...changes,
  };
  const read = vi.fn(async (key: string, schema: { parse(value: unknown): unknown }) => {
    if (key !== 'move_request_notice_hours') throw new Error(`unexpected setting ${key}`);
    return schema.parse(NOTICE_HOURS);
  });
  const { detailsOf } = createNotificationDetails({
    settings: { read } as unknown as SettingsReader,
    store,
  });
  const details = async (viewer: string, rows: readonly NotifiedRow[], now = NOW) =>
    detailsOf({} as Transaction, viewer, rows, now);
  const one = async (viewer: string, asked: NotifiedRow, now = NOW) =>
    (await details(viewer, [asked], now)).get(asked.notificationId);
  return { store, read, details, one };
}

const TERMS = { track: 'recitation', subject: SUBJECT };
const STARTS = '2026-12-10T19:00:00.000Z';

describe('what each kind says (002:T248)', () => {
  it('session_reminder: the other person, the subject and the session’s time, to either role', async () => {
    const { one } = readerOver();
    const said = { ...TERMS, session: { startsAt: STARTS, scheduled: true } };
    await expect(one(TEACHER, ofSession('session_reminder'))).resolves.toEqual({
      person: STUDENT_PERSON,
      ...said,
    });
    await expect(one(STUDENT, ofSession('session_reminder'))).resolves.toEqual({
      person: TEACHER_PERSON,
      ...said,
    });
  });

  it('a session no longer scheduled says so, so no time left is counted to it', async () => {
    const { one } = readerOver({ sessionsOf: async () => [{ ...session, scheduled: false }] });
    const said = await one(STUDENT, ofSession('session_reminder'));
    expect(said?.session).toEqual({ startsAt: STARTS, scheduled: false });
  });

  it('cancellation_requested: the two times and the reply-before instant while it is open', async () => {
    const { one } = readerOver({ moveRequestsOf: async () => [request()] });
    const said = await one(TEACHER, ofSession('cancellation_requested'));
    expect(said).toMatchObject({
      person: STUDENT_PERSON,
      move: {
        from: STARTS,
        to: '2026-12-14T18:00:00.000Z',
        // 12 hours before the earlier of the two times.
        answerBy: '2026-12-10T07:00:00.000Z',
      },
    });
  });

  it('a teacher’s request names no new time until the student picks one', async () => {
    const { one } = readerOver({
      moveRequestsOf: async () => [request({ requestedByUserId: TEACHER, requested: null })],
    });
    const said = await one(STUDENT, ofSession('cancellation_requested'));
    expect(said?.move).toEqual({ from: STARTS, answerBy: '2026-12-10T07:00:00.000Z' });
  });

  it.each([
    ['answered', { status: 'accepted' }, NOW, true],
    ['declined', { status: 'declined' }, NOW, true],
    ['withdrawn', { status: 'withdrawn' }, NOW, true],
    ['expired', { status: 'expired' }, NOW, true],
    ['at its lapse', {}, at('2026-12-10T07:00:00.000Z'), true],
    ['its session cancelled', {}, NOW, false],
  ] as const)(
    'no reply-before instant once the request is over: %s',
    async (_n, change, now, on) => {
      const { one } = readerOver({
        sessionsOf: async () => [{ ...session, scheduled: on }],
        moveRequestsOf: async () => [request(change)],
      });
      const said = await one(TEACHER, ofSession('cancellation_requested'), now);
      expect(said?.move).toEqual({ from: STARTS, to: '2026-12-14T18:00:00.000Z' });
    },
  );

  it('a millisecond before the lapse the instant is still told', async () => {
    const { one } = readerOver({ moveRequestsOf: async () => [request()] });
    const said = await one(
      TEACHER,
      ofSession('cancellation_requested'),
      at('2026-12-10T06:59:59.999Z'),
    );
    expect(said?.move?.answerBy).toBe('2026-12-10T07:00:00.000Z');
  });

  it.each(['cancellation_request_accepted', 'cancellation_request_declined'])(
    '%s: the viewer’s own request, its two times, no reply asked and no setting read',
    async (kind) => {
      const { one, read } = readerOver({ moveRequestsOf: async () => [request()] });
      const said = await one(STUDENT, ofSession(kind));
      expect(said?.move).toEqual({ from: STARTS, to: '2026-12-14T18:00:00.000Z' });
      expect(read).not.toHaveBeenCalled();
    },
  );

  it('a row is about the request it was written for, not a later one', async () => {
    const later = request({
      createdAt: at('2026-12-08T09:30:00.000Z'),
      requested: { ...ASKED, localDate: '2026-12-15' as typeof ASKED.localDate },
    });
    const mine = request({ requestedByUserId: TEACHER, requested: null });
    const { one } = readerOver({
      moveRequestsOf: async () => [request({ status: 'declined' }), mine, later],
    });
    const said = await one(TEACHER, ofSession('cancellation_requested'));
    expect(said?.move).toEqual({ from: STARTS, to: '2026-12-14T18:00:00.000Z' });
  });

  it('payment_confirmed: a package’s sessions, its weekly times and its first session', async () => {
    const { one } = readerOver();
    await expect(one(STUDENT, row('payment_confirmed'))).resolves.toEqual({
      person: TEACHER_PERSON,
      ...TERMS,
      purchase: {
        sessionCount: 8,
        weeklyTimes: 1,
        firstSessionStartsAt: '2026-12-12T16:00:00.000Z',
      },
    });
  });

  it('payment_confirmed of a programme says no count: its row names no order', async () => {
    const programme = { state: 'active' as const, payByAt: null };
    const { one, store } = readerOver({
      enrollmentsOf: async () => [{ ...enrollment, programme }],
    });
    await expect(one(STUDENT, row('payment_confirmed'))).resolves.toEqual({
      person: TEACHER_PERSON,
      ...TERMS,
    });
    expect(store.firstSessionsOf).toHaveBeenCalledWith(expect.anything(), []);
  });

  const HELD_UNTIL = at('2026-12-08T10:20:00.000Z');
  const PAY_BY = at('2026-12-15T10:00:00.000Z');
  const held = { ...enrollment, status: 'pending_payment', heldUntil: HELD_UNTIL };
  const offered = { ...enrollment, programme: { state: 'offered' as const, payByAt: PAY_BY } };

  it('payment_failed: pay before the hold ends, or before the offer’s', async () => {
    const waiting = readerOver({ enrollmentsOf: async () => [held] });
    await expect(waiting.one(STUDENT, row('payment_failed'))).resolves.toEqual({
      person: TEACHER_PERSON,
      ...TERMS,
      payBy: HELD_UNTIL.toISOString(),
    });
    const rest = readerOver({ enrollmentsOf: async () => [offered] });
    await expect(rest.one(STUDENT, row('payment_failed'))).resolves.toMatchObject({
      payBy: PAY_BY.toISOString(),
    });
  });

  it('programme_offer_received: the teacher, and pay before while the offer stands', async () => {
    const { one } = readerOver({ enrollmentsOf: async () => [offered] });
    await expect(one(STUDENT, row('programme_offer_received'))).resolves.toEqual({
      person: TEACHER_PERSON,
      ...TERMS,
      payBy: PAY_BY.toISOString(),
    });
  });

  it.each<[string, NotifiedEnrollmentRow, Date]>([
    ['the offer’s time has come', offered, PAY_BY],
    ['the hold’s time has come', held, HELD_UNTIL],
    ['the hold is released', { ...held, heldUntil: null }, NOW],
    ['it was paid', { ...enrollment, programme: { state: 'active', payByAt: PAY_BY } }, NOW],
    ['the offered enrollment has ended', { ...offered, status: 'cancelled' }, NOW],
    ['the checkout has ended', { ...held, status: 'cancelled' }, NOW],
  ])('no pay-before once %s', async (_name, read, now) => {
    const { one } = readerOver({ enrollmentsOf: async () => [read] });
    for (const kind of ['payment_failed', 'programme_offer_received', 'renewal_opened']) {
      const said = await one(STUDENT, row(kind), now);
      expect(said?.person).toEqual(TEACHER_PERSON);
      expect(said).not.toHaveProperty('payBy');
    }
  });

  // 005:T054 (SRS DEC-201): a renewal is paid before its own end, as an offer's rest.
  it('renewal_opened: the teacher, the subject and pay before', async () => {
    const { one } = readerOver({ enrollmentsOf: async () => [offered] });
    await expect(one(STUDENT, row('renewal_opened'))).resolves.toEqual({
      person: TEACHER_PERSON,
      ...TERMS,
      payBy: PAY_BY.toISOString(),
    });
  });

  // 005:T054: the request's other party, to either side.
  it('time_request_received: the other party and the subject only, to each', async () => {
    const { one } = readerOver({});
    const kind = 'time_request_received';
    await expect(one(TEACHER, row(kind))).resolves.toEqual({ person: STUDENT_PERSON, ...TERMS });
    await expect(one(STUDENT, row(kind))).resolves.toEqual({ person: TEACHER_PERSON, ...TERMS });
  });

  it.each(['suspended', 'banned'] as const)('no pay-before to a teacher %s', async (standing) => {
    const { one } = readerOver({
      enrollmentsOf: async () => [offered],
      partiesOf: async () =>
        new Map([...PARTIES, [TEACHER, party('أحمد المصري', { accountStatus: standing })]]),
    });
    const said = await one(STUDENT, row('programme_offer_received'));
    expect(said).not.toHaveProperty('payBy');
  });

  // 006:T079 (SRS DEC-183): the teacher's two name the student, and say nothing of a report.
  it.each(['programme_offer_requested', 'programme_offer_late'])(
    '%s: the student and the subject only, to the teacher',
    async (kind) => {
      const { one } = readerOver({});
      await expect(one(TEACHER, row(kind))).resolves.toEqual({ person: STUDENT_PERSON, ...TERMS });
    },
  );

  it.each(['payment_expired', 'certificate_name_requested'])(
    '%s: the teacher and the subject only',
    async (kind) => {
      const { one } = readerOver({ enrollmentsOf: async () => [offered] });
      await expect(one(STUDENT, row(kind))).resolves.toEqual({ person: TEACHER_PERSON, ...TERMS });
    },
  );
});

describe('whose name is told (002:T248; R-GENDER-2)', () => {
  it('a deleted person is marked, with no name and no gender', async () => {
    const only = (id: string) => async () => new Map([...PARTIES].filter(([key]) => key === id));
    const byTeacher = readerOver({ partiesOf: only(TEACHER) });
    const toTeacher = await byTeacher.one(TEACHER, ofSession('session_reminder'));
    expect(toTeacher?.person).toEqual({ role: 'student', displayNameOrNull: null, deleted: true });
    const byStudent = readerOver({ partiesOf: only(STUDENT) });
    const toStudent = await byStudent.one(STUDENT, ofSession('session_reminder'));
    expect(toStudent?.person).toEqual({ role: 'teacher', displayNameOrNull: null, deleted: true });
  });

  it('a person of the other gender after a correction has no name and is not deleted', async () => {
    const { one } = readerOver({
      partiesOf: async () => new Map([...PARTIES, [STUDENT, party('مالك', { gender: 'female' })]]),
    });
    const said = await one(TEACHER, ofSession('session_reminder'));
    expect(said?.person).toEqual({ role: 'student', displayNameOrNull: null, deleted: false });
  });

  it('ids the viewer is no party of say nothing', async () => {
    const { details, store } = readerOver({
      sessionsOf: vi.fn(async () => []),
      enrollmentsOf: vi.fn(async () => []),
    });
    await expect(details(STUDENT, [ofSession('session_reminder')])).resolves.toEqual(new Map());
    expect(store.sessionsOf).toHaveBeenCalledWith(expect.anything(), STUDENT, [SESSION]);
    expect(store.enrollmentsOf).toHaveBeenCalledWith(expect.anything(), STUDENT, [ENROLLMENT]);
    expect(store.partiesOf).not.toHaveBeenCalled();
  });

  it('a kind this release does not know says nothing and reads nothing', async () => {
    const { details, store } = readerOver();
    await expect(details(STUDENT, [ofSession('a_kind_of_v2')])).resolves.toEqual(new Map());
    for (const query of Object.values(store)) expect(query).not.toHaveBeenCalled();
  });

  it('a row with no id says nothing', async () => {
    const { details } = readerOver({ sessionsOf: async () => [], enrollmentsOf: async () => [] });
    await expect(
      details(STUDENT, [row('payment_confirmed', { enrollmentId: undefined })]),
    ).resolves.toEqual(new Map());
  });

  it('a page of 20 rows is read once, whatever its length', async () => {
    const { details, store, read } = readerOver({ moveRequestsOf: vi.fn(async () => [request()]) });
    const kinds = ['session_reminder', 'cancellation_requested', 'payment_confirmed'];
    const rows = Array.from({ length: 20 }, (_, index) =>
      ofSession(kinds[index % kinds.length] ?? '', { notificationId: uuid(String(index)) }),
    );
    await expect(details(TEACHER, rows)).resolves.toHaveProperty('size', 20);
    for (const query of Object.values(store)) expect(query).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
  });
});
