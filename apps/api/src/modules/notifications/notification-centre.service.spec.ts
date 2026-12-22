// T029 of specs/005-certification (FR-NOTIF-2, FR-632; SRS DEC-142): the notification centre's rules
// over a scripted store: the switch on every call, the page and what a row says, the groups at the
// exact midnights of the viewer’s zone that bound them, and the two marks. The queries themselves
// are `tests/db-integrity/notification-centre.spec.ts`'s.
import { addHours } from '@ijazah/time';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { CentreRow } from './notification-centre.repository.js';
import {
  type CentreLog,
  createCentre,
  groupOf,
  type NotificationCentre,
  NOTIFICATION_CENTRE_SETTING,
  type NotificationCentreStore,
} from './notification-centre.service.js';

const USER = '0199f6a0-0000-7000-8000-0000000000a1';
const ENROLLMENT = '0199f6a0-0000-7000-8000-00000000e001';
const SESSION = '0199f6a0-0000-7000-8000-00000000d001';
/** Tuesday 15 December 2026, noon in Cairo. */
const NOW = new Date('2026-12-15T10:00:00.000Z');
const CAIRO = 'Africa/Cairo';
const caller = { userId: USER };

function idOf(index: number): string {
  return `0199f6a0-0000-7000-8000-${String(index).padStart(12, '0')}`;
}

function rowOf(index: number, changes: Partial<CentreRow> = {}): CentreRow {
  return {
    id: idOf(index),
    kind: 'session_reminder',
    payload: { enrollment_id: ENROLLMENT, session_id: SESSION },
    readAt: null,
    createdAt: new Date('2026-12-15T08:00:00.000Z'),
    ...changes,
  };
}

let lines: { fields: Readonly<Record<string, unknown>>; message: string }[];
const log: CentreLog = { info: (fields, message) => void lines.push({ fields, message }) };

beforeEach(() => {
  lines = [];
});

function centreOver(changes: Partial<NotificationCentreStore> = {}, stored: unknown = 1) {
  const store = {
    centrePage: vi.fn(async () => [] as readonly CentreRow[]),
    unreadOf: vi.fn(async () => 0),
    readAtOf: vi.fn(async (): Promise<Date | null | undefined> => undefined),
    markOneRead: vi.fn(async () => undefined),
    markAllReadOf: vi.fn(async () => 0),
    timezoneOf: vi.fn(async (): Promise<string | null> => CAIRO),
    clock: vi.fn(async () => NOW),
    detailsOf: vi.fn(async (): ReturnType<NotificationCentreStore['detailsOf']> => new Map()),
    ...changes,
  };
  const read = vi.fn(async (key: string, schema: { parse(value: unknown): unknown }) => {
    if (key !== NOTIFICATION_CENTRE_SETTING) throw new Error(`unexpected setting ${key}`);
    return schema.parse(stored);
  });
  const run = vi.fn((work: (tx: Transaction) => Promise<unknown>) => work({} as Transaction));
  const centre = createCentre({
    transactions: { run } as never,
    settings: { read } as unknown as SettingsReader,
    store,
  });
  return { centre, store, read, run };
}

const CALLS: readonly (readonly [string, (centre: NotificationCentre) => Promise<unknown>])[] = [
  ['list', (centre) => centre.list(caller, {}, log)],
  ['unreadCount', (centre) => centre.unreadCount(caller, log)],
  ['markRead', (centre) => centre.markRead(caller, { notificationId: idOf(1) }, log)],
  ['markAllRead', (centre) => centre.markAllRead(caller, log)],
];

describe('the switch `notification_centre_enabled` (005:T029)', () => {
  it.each(CALLS)('off refuses %s, reads and writes nothing, one log line', async (name, call) => {
    const { centre, store, run } = centreOver({}, 0);

    await expect(call(centre)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: [{ path: 'cause', code: 'feature_off' }],
    });

    expect(run).not.toHaveBeenCalled();
    for (const query of Object.values(store)) expect(query).not.toHaveBeenCalled();
    expect(lines).toHaveLength(1);
    expect(lines[0]?.fields).toEqual({
      userId: USER,
      operation: `notifications.${name}`,
      errorCode: 'CONFLICT',
      reason: 'feature_off',
    });
  });

  it('is read on every call, so a change takes effect at the next one', async () => {
    const { centre, read } = centreOver();
    await centre.unreadCount(caller, log);
    await centre.unreadCount(caller, log);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('a value it does not know fails closed', async () => {
    const { centre, store } = centreOver({}, 'on');
    await expect(centre.unreadCount(caller, log)).rejects.toThrow();
    expect(store.unreadOf).not.toHaveBeenCalled();
  });
});

describe('notifications.list (005:T029)', () => {
  it('answers 20 of the caller’s rows and the cursor of the rest', async () => {
    const rows = Array.from({ length: 21 }, (_, index) => rowOf(100 - index));
    const { centre, store } = centreOver({ centrePage: vi.fn(async () => rows) });

    const page = await centre.list(caller, { cursor: idOf(200) }, log);

    expect(store.centrePage).toHaveBeenCalledWith(expect.anything(), {
      userId: USER,
      cursor: idOf(200),
      take: 21,
    });
    expect(page.items.map((item) => item.notificationId)).toEqual(
      rows.slice(0, 20).map((row) => row.id),
    );
    expect(page.nextCursor).toBe(idOf(81));
    expect(page.timezone).toBe(CAIRO);
    expect(page.answeredAt).toBe(NOW.toISOString());
  });

  it('names no cursor when exactly 20 are left', async () => {
    const rows = Array.from({ length: 20 }, (_, index) => rowOf(100 - index));
    const { centre } = centreOver({ centrePage: vi.fn(async () => rows) });

    const page = await centre.list(caller, {}, log);

    expect(page.items).toHaveLength(20);
    expect(page).not.toHaveProperty('nextCursor');
  });

  it('says a row’s kind, group, state, instant and ids, and nothing else of the payload', async () => {
    const readAt = new Date('2026-12-15T09:00:00.000Z');
    const { centre } = centreOver({
      centrePage: vi.fn(async () => [
        rowOf(3, { readAt }),
        rowOf(2, {
          kind: 'a_kind_of_v2',
          payload: { enrollment_id: 'أحمد علي', text: 'كلام من المحادثة', student_name: 'أحمد' },
          createdAt: new Date('2026-12-13T08:00:00.000Z'),
        }),
        rowOf(1, { payload: null, createdAt: new Date('2026-12-01T08:00:00.000Z') }),
      ]),
    });

    const { items } = await centre.list(caller, {}, log);

    expect(items).toEqual([
      {
        notificationId: idOf(3),
        kind: 'session_reminder',
        group: 'today',
        read: true,
        createdAt: '2026-12-15T08:00:00.000Z',
        enrollmentId: ENROLLMENT,
        sessionId: SESSION,
      },
      {
        notificationId: idOf(2),
        kind: 'a_kind_of_v2',
        group: 'last_7_days',
        read: false,
        createdAt: '2026-12-13T08:00:00.000Z',
      },
      {
        notificationId: idOf(1),
        kind: 'session_reminder',
        group: 'earlier',
        read: false,
        createdAt: '2026-12-01T08:00:00.000Z',
      },
    ]);
  });

  // 002:T248 (SRS DEC-163): the names and times are the port's, asked once a page.
  it('asks once for the page’s names and times by its rows’ ids, and answers each row its own', async () => {
    const person = { role: 'student', displayNameOrNull: 'زياد سامي', deleted: false } as const;
    const session = { startsAt: '2026-12-15T14:00:00.000Z', scheduled: true };
    const rows = [
      rowOf(22),
      rowOf(21, {
        kind: 'payment_confirmed',
        payload: { enrollment_id: ENROLLMENT, student_name: 'أحمد' },
      }),
      ...Array.from({ length: 19 }, (_, index) => rowOf(20 - index)),
    ];
    const { centre, store } = centreOver({
      centrePage: vi.fn(async () => rows),
      detailsOf: vi.fn(async () => new Map([[idOf(22), { person, session }]])),
    });

    const { items } = await centre.list(caller, {}, log);

    expect(store.detailsOf).toHaveBeenCalledTimes(1);
    const [, viewer, asked, now] = vi.mocked(store.detailsOf).mock.calls[0] ?? [];
    expect([viewer, now, asked?.length]).toEqual([USER, NOW, 20]);
    const createdAt = new Date('2026-12-15T08:00:00.000Z');
    expect(asked?.slice(0, 2)).toEqual([
      {
        notificationId: idOf(22),
        kind: 'session_reminder',
        createdAt,
        enrollmentId: ENROLLMENT,
        sessionId: SESSION,
      },
      {
        notificationId: idOf(21),
        kind: 'payment_confirmed',
        createdAt,
        enrollmentId: ENROLLMENT,
        sessionId: undefined,
      },
    ]);
    expect(items[0]).toMatchObject({ notificationId: idOf(22), person, session });
    expect(items[1]).toEqual({
      notificationId: idOf(21),
      kind: 'payment_confirmed',
      group: 'today',
      read: false,
      createdAt: createdAt.toISOString(),
      enrollmentId: ENROLLMENT,
    });
    expect(lines).toEqual([]);
  });

  it('refuses an account that is gone', async () => {
    const { centre } = centreOver({ timezoneOf: vi.fn(async () => null) });
    await expect(centre.list(caller, {}, log)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(lines).toHaveLength(1);
  });
});

describe('the groups, in the viewer’s own zone (005:T029)', () => {
  const groupAt = (createdAt: string, now: Date = NOW, zone = CAIRO) =>
    groupOf(new Date(createdAt), now, zone);

  it.each([
    ['today’s midnight', '2026-12-14T22:00:00.000Z', 'today'],
    ['the millisecond before it', '2026-12-14T21:59:59.999Z', 'last_7_days'],
    ['yesterday', '2026-12-14T10:00:00.000Z', 'last_7_days'],
    ['6 days ago', '2026-12-09T10:00:00.000Z', 'last_7_days'],
    ['the midnight that starts the 6th day before', '2026-12-08T22:00:00.000Z', 'last_7_days'],
    ['the millisecond before it', '2026-12-08T21:59:59.999Z', 'earlier'],
    ['7 days ago', '2026-12-08T10:00:00.000Z', 'earlier'],
    ['an instant a moment ahead of the clock', '2026-12-15T10:00:00.500Z', 'today'],
  ])('%s', (_name, createdAt, group) => {
    expect(groupAt(createdAt)).toBe(group);
  });

  it.each([
    '2026-12-12T21:30:00.000Z',
    '2026-12-13T21:30:00.000Z',
    '2026-12-15T21:30:00.000Z',
    '2026-12-18T21:30:00.000Z',
  ])(
    'at %s, whatever the weekday, today and the 6 days before it are 7 days of 24 hours',
    (instant) => {
      const now = new Date(instant);
      const groups = Array.from({ length: 10 * 24 }, (_, hour) =>
        groupOf(new Date(addHours(now, -hour)), now, CAIRO),
      );
      expect(groups.filter((group) => group === 'today')).toHaveLength(24);
      expect(groups.filter((group) => group === 'last_7_days')).toHaveLength(6 * 24);
      expect(groups.slice(7 * 24)).toEqual(Array.from({ length: 3 * 24 }, () => 'earlier'));
    },
  );

  it('one instant falls in each viewer’s own day', () => {
    const at = '2026-12-14T23:00:00.000Z';
    expect(groupAt(at, NOW, CAIRO)).toBe('today');
    expect(groupAt(at, NOW, 'America/New_York')).toBe('last_7_days');
  });

  it('a day whose midnight the clock change skipped starts at its first instant', () => {
    const now = new Date('2026-04-24T09:00:00.000Z');
    expect(groupAt('2026-04-23T22:00:00.000Z', now)).toBe('today');
    expect(groupAt('2026-04-23T21:59:59.999Z', now)).toBe('last_7_days');
  });
});

describe('the unread count and the marks (005:T029)', () => {
  it('answers the caller’s own count', async () => {
    const { centre, store } = centreOver({ unreadOf: vi.fn(async () => 7) });
    await expect(centre.unreadCount(caller, log)).resolves.toEqual({ unread: 7 });
    expect(store.unreadOf).toHaveBeenCalledWith(expect.anything(), USER);
  });

  it('marks the caller’s row at the database’s clock and answers its instant', async () => {
    const { centre, store } = centreOver({ readAtOf: vi.fn(async () => NOW) });

    await expect(centre.markRead(caller, { notificationId: idOf(1) }, log)).resolves.toEqual({
      notificationId: idOf(1),
      readAt: NOW.toISOString(),
    });

    expect(store.markOneRead).toHaveBeenCalledWith(expect.anything(), USER, idOf(1), NOW);
    expect(lines).toEqual([]);
  });

  it('answers the first instant of a row already read', async () => {
    const first = new Date('2026-12-14T08:00:00.000Z');
    const { centre } = centreOver({ readAtOf: vi.fn(async () => first) });
    await expect(centre.markRead(caller, { notificationId: idOf(1) }, log)).resolves.toMatchObject({
      readAt: first.toISOString(),
    });
  });

  it('refuses a row that is not the caller’s as one that does not exist, one log line', async () => {
    const { centre } = centreOver();

    await expect(centre.markRead(caller, { notificationId: idOf(9) }, log)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    expect(lines.map((line) => line.fields)).toEqual([
      {
        userId: USER,
        notificationId: idOf(9),
        operation: 'notifications.markRead',
        errorCode: 'NOT_FOUND',
        reason: 'not_found',
      },
    ]);
  });

  it('marks every unread row of the caller and answers how many', async () => {
    const { centre, store } = centreOver({ markAllReadOf: vi.fn(async () => 3) });
    await expect(centre.markAllRead(caller, log)).resolves.toEqual({ marked: 3 });
    expect(store.markAllReadOf).toHaveBeenCalledWith(expect.anything(), USER, NOW);
  });
});
