// T005 of specs/005-certification (FR-620, FR-621; R-405, R-406): the `deliver-notification` job,
// its handler called directly over in-memory stores and the push stand-in (no queue, no database).
// A row is pushed to each of the user's devices with the kind's fixed text in the user's language
// and the ids alone, then marked; a row already pushed is skipped, so a redelivery sends nothing
// more (the double-run assertion, R-API-14); a delivery that reaches no device throws for the
// queue's retries; the tokens the provider no longer accepts are removed through identity's store.
// The push port is a stand-in spelled in this spec (R-API-4). The renderer over the generated
// copy refuses a missing text and one holding an ICU argument.
import { addMinutes } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import { NOTIFICATION_KINDS } from '../modules/notifications/index.js';
import type { NotificationDelivery, NotificationKind } from '../modules/notifications/index.js';
import type {
  PushMessage,
  PushPayload,
  PushPort,
  PushTarget,
} from '../platform/ports/push/push.port.js';
import { StandIn } from '../platform/ports/stand-in.js';
import { copyOf as appCopyOf } from '../platform/web/copy.js';
import {
  deliverNotification,
  PushNotDelivered,
  pushCopyRenderer,
  type PushLanguage,
  type PushRecipient,
  type PushRenderer,
  REMINDER_OFFSETS_SETTING,
  WAITING_PUSH_VALID_SETTINGS,
} from './deliver-notification.js';
import { runOnceAndTwice } from './double-run.js';

const NOTIFICATION = '0199f6a0-0000-7000-8000-00000000c001';
const USER = '0199f6a0-0000-7000-8000-0000000000a1';
const ENROLLMENT = '0199f6a0-0000-7000-8000-00000000e001';
const SESSION = '0199f6a0-0000-7000-8000-00000000f001';
const NOW = new Date('2026-11-17T08:00:00Z');

const phone: PushTarget = { token: 'device-token-phone', platform: 'android' };
const tablet: PushTarget = { token: 'device-token-tablet', platform: 'ios' };

/**
 * The push stand-in's behaviour, spelled here, since a spec may not name an adapter (R-API-4): each
 * call recorded, a failure when told (T122), and the devices the provider no longer accepts.
 */
class SpecPush extends StandIn<PushPort> implements PushPort {
  readonly #stale = new Set<string>();

  deliver(target: PushTarget, payload: PushPayload, message: PushMessage): Promise<void> {
    const failure = this.attempt('deliver', [target, payload, message]);
    return failure === undefined ? Promise.resolve() : Promise.reject(failure);
  }

  findStaleTargets(targets: readonly PushTarget[]): Promise<readonly PushTarget[]> {
    const failure = this.attempt('findStaleTargets', [targets]);
    if (failure !== undefined) return Promise.reject(failure);
    return Promise.resolve(targets.filter((target) => this.#stale.has(target.token)));
  }

  markStale(token: string): void {
    this.#stale.add(token);
  }
}

const render: PushRenderer = (kind, language, gender) => ({
  title: `${language}:${kind}:title${gender === 'female' ? ':female' : ''}`,
  body: `${language}:${kind}:body`,
});

interface Line {
  readonly level: 'info' | 'warn';
  readonly fields: Readonly<Record<string, unknown>>;
}

function worldOf({
  pushedAt = null,
  recipient = { language: 'ar', gender: 'male', targets: [phone, tablet] } as PushRecipient | null,
  exists = true,
  kind = 'session_reminder',
  createdAt = NOW,
  startsAt = NOW,
  offsets = [1440, 120, 15],
}: {
  offsets?: readonly number[];
  kind?: NotificationKind;
  createdAt?: Date;
  /** The session's start; null once it is no longer to be held. */
  startsAt?: Date | null;
  pushedAt?: Date | null;
  recipient?: PushRecipient | null;
  exists?: boolean;
} = {}) {
  const row: { current: NotificationDelivery } = {
    current: {
      id: NOTIFICATION,
      userId: USER,
      kind,
      payload: { enrollmentId: ENROLLMENT, sessionId: SESSION },
      createdAt,
      pushedAt,
    },
  };
  let tokens = recipient === null ? [] : [...recipient.targets];
  const lines: Line[] = [];
  const push = new SpecPush();
  const job = deliverNotification({
    notifications: {
      find: async (id) => (exists && id === NOTIFICATION ? row.current : null),
      markPushed: async (_id, at) => {
        if (row.current.pushedAt === null) row.current = { ...row.current, pushedAt: at };
      },
    },
    recipients: {
      targetsOf: async (userId) =>
        recipient === null || userId !== USER ? null : { ...recipient, targets: tokens },
      removeStale: async (userId, removed) => {
        expect(userId).toBe(USER);
        tokens = tokens.filter((target) => !removed.includes(target.token));
      },
    },
    push,
    render,
    settings: {
      read: async (key, schema) => {
        if (key === REMINDER_OFFSETS_SETTING) return schema.parse(offsets);
        const [joinWindow, wait] = WAITING_PUSH_VALID_SETTINGS;
        if (key !== joinWindow && key !== wait) throw new Error(`unexpected setting ${key}`);
        return schema.parse(key === joinWindow ? 10 : 5);
      },
    },
    sessionStartOf: async (userId, sessionId) =>
      userId === USER && sessionId === SESSION ? startsAt : null,
    log: {
      info: (fields) => void lines.push({ level: 'info', fields }),
      warn: (fields) => void lines.push({ level: 'warn', fields }),
    },
    clock: () => NOW,
  });
  return {
    job,
    push,
    lines,
    row,
    tokens: () => tokens.map((target) => target.token),
    deliveries: () => push.calls.filter((call) => call.operation === 'deliver'),
  };
}

const run = (world: ReturnType<typeof worldOf>) =>
  world.job.handle({ notificationId: NOTIFICATION });

describe('deliver-notification: one delivery (T005, FR-620, FR-621)', () => {
  it("pushes to each device with the kind's text in the user's language and the ids alone, then marks it", async () => {
    const world = worldOf();

    await run(world);

    const message = { title: 'ar:session_reminder:title', body: 'ar:session_reminder:body' };
    const payload = { notificationId: NOTIFICATION, enrollmentId: ENROLLMENT, sessionId: SESSION };
    expect(world.deliveries()).toEqual([
      { operation: 'deliver', args: [phone, payload, message] },
      { operation: 'deliver', args: [tablet, payload, message] },
    ]);
    expect(world.row.current.pushedAt).toEqual(NOW);
  });

  // 005:T053 (SRS DEC-200): the last reminder before a session is sent to wake the phone, and is worth
  // nothing once it began; the earlier ones, and one with no session ahead, are sent as any other push.
  it.each([
    [15, 900],
    [14, 840],
    [16, undefined],
    [120, undefined],
    [0, undefined],
    [-3, undefined],
  ] as const)(
    'a reminder %i minutes before its session is good for %s seconds',
    async (m, left) => {
      const world = worldOf({ startsAt: new Date(addMinutes(NOW, m)) });

      await run(world);

      const { validForSeconds } = world.deliveries()[0]?.args[2] as PushMessage;
      expect(validForSeconds).toBe(left);
    },
  );

  it('a reminder of a session no longer to be held, or with no offset set, is sent as any other', async () => {
    for (const world of [
      worldOf({ startsAt: null }),
      worldOf({ startsAt: new Date(addMinutes(NOW, 5)), offsets: [] }),
    ]) {
      await run(world);
      expect((world.deliveries()[0]?.args[2] as PushMessage).validForSeconds).toBeUndefined();
    }
  });

  it('pushes in English to a user whose language is English', async () => {
    const world = worldOf({ recipient: { language: 'en', gender: 'male', targets: [phone] } });

    await run(world);

    expect(world.deliveries()[0]?.args[2]).toEqual({
      title: 'en:session_reminder:title',
      body: 'en:session_reminder:body',
    });
  });

  it('carries the id alone, and refuses anything that is not one', async () => {
    const { job } = worldOf();
    expect(job.name).toBe('deliver-notification');
    expect(job.schedule).toBeUndefined();
    await expect(job.handle({ notificationId: 'Ahmed Ali' })).rejects.toThrow();
    await expect(job.handle({})).rejects.toThrow();
  });
});

describe('deliver-notification: idempotent on pushed_at (T005, R-API-14)', () => {
  it('pushes once however many times it runs', async () => {
    const { once, twice } = await runOnceAndTwice({
      world: () => worldOf(),
      run,
      observe: (world) => ({
        deliveries: world.deliveries().length,
        pushedAt: world.row.current.pushedAt,
        tokens: world.tokens(),
      }),
    });

    expect(once).toEqual({ deliveries: 2, pushedAt: NOW, tokens: [phone.token, tablet.token] });
    expect(twice).toEqual(once);
  });

  it('skips a row already pushed, sending nothing and logging the id and the reason', async () => {
    const world = worldOf({ pushedAt: new Date('2026-11-17T07:00:00Z') });

    await run(world);

    expect(world.push.calls).toEqual([]);
    expect(world.lines).toEqual([
      { level: 'info', fields: { notificationId: NOTIFICATION, reason: 'already_pushed' } },
    ]);
  });

  it.each([
    [
      'a row that is not there',
      { exists: false },
      { notificationId: NOTIFICATION, reason: 'not_found' },
    ],
    [
      'a deleted user',
      { recipient: null },
      { notificationId: NOTIFICATION, userId: USER, reason: 'recipient_deleted' },
    ],
    [
      'a user with no device',
      { recipient: { language: 'ar', gender: 'male', targets: [] } as PushRecipient },
      { notificationId: NOTIFICATION, userId: USER, reason: 'no_device' },
    ],
  ])('skips %s, logging ids and a reason', async (_case, options, fields) => {
    const world = worldOf(options);

    await run(world);

    expect(world.push.calls).toEqual([]);
    expect(world.lines).toEqual([{ level: 'info', fields }]);
  });
});

describe('deliver-notification: retries (T005, FR-620)', () => {
  it('throws for the queue to retry when no device took the push, leaving pushed_at NULL', async () => {
    const world = worldOf({ recipient: { language: 'ar', gender: 'male', targets: [phone] } });
    world.push.failNext('deliver', new Error('provider unavailable'));

    await expect(run(world)).rejects.toBeInstanceOf(PushNotDelivered);
    expect(world.row.current.pushedAt).toBeNull();
    expect(world.lines).toEqual([
      {
        level: 'warn',
        fields: {
          notificationId: NOTIFICATION,
          userId: USER,
          devices: 1,
          reason: 'not_delivered',
          errorName: 'Error',
        },
      },
    ]);

    await run(world);

    expect(world.deliveries()).toHaveLength(2);
    expect(world.row.current.pushedAt).toEqual(NOW);
  });

  it('marks a push that reached some devices, logging the counts, and is not retried', async () => {
    const world = worldOf();
    world.push.failNext('deliver', new Error('provider unavailable'));

    await run(world);

    expect(world.row.current.pushedAt).toEqual(NOW);
    expect(world.lines).toContainEqual({
      level: 'warn',
      fields: {
        notificationId: NOTIFICATION,
        userId: USER,
        delivered: 1,
        failed: 1,
        reason: 'partly_delivered',
      },
    });
  });
});

describe('deliver-notification: stale tokens (T005, R-405)', () => {
  it('removes the tokens the provider no longer accepts, logging a count and never a token', async () => {
    const world = worldOf();
    world.push.markStale(tablet.token);

    await run(world);

    expect(world.tokens()).toEqual([phone.token]);
    expect(world.lines).toEqual([
      {
        level: 'info',
        fields: {
          notificationId: NOTIFICATION,
          userId: USER,
          removed: 1,
          reason: 'provider_no_longer_accepts',
        },
      },
    ]);
    expect(JSON.stringify(world.lines)).not.toContain('device-token');
  });

  it('keeps the row pushed and the tokens when the provider cannot be asked, logging the reason', async () => {
    const world = worldOf();
    world.push.markStale(tablet.token);
    world.push.failNext('findStaleTargets', new Error('provider unavailable'));

    await run(world);

    expect(world.row.current.pushedAt).toEqual(NOW);
    expect(world.tokens()).toEqual([phone.token, tablet.token]);
    expect(world.lines).toEqual([
      {
        level: 'warn',
        fields: {
          notificationId: NOTIFICATION,
          userId: USER,
          reason: 'stale_check_failed',
          errorName: 'Error',
        },
      },
    ]);
  });
});

// 005:T052 (SRS DEC-192): true only while the other party waits.
describe('deliver-notification: a push that the other party waits (005:T052)', () => {
  const minutesAgo = (minutes: number) => new Date(addMinutes(NOW, -minutes));
  const sent = (world: ReturnType<typeof worldOf>) =>
    world.deliveries().map(({ args }) => args[2] as PushMessage);

  // From the session's start, not from the push's own recording (the review of PR #187, 4): recorded at
  // minute 12, 3 minutes are left of the 15 (004:T110; SRS DEC-193: the last entry that can hold it).
  it.each(['session_teacher_waiting', 'session_student_waiting'] as const)(
    '%s is told to be sent at once and dropped once minute 15 passes',
    async (kind) => {
      const world = worldOf({ kind, startsAt: minutesAgo(12), createdAt: NOW });
      await run(world);
      const message = { title: `ar:${kind}:title`, body: `ar:${kind}:body`, validForSeconds: 180 };
      expect(sent(world)).toEqual([message, message]);
    },
  );

  it('is written to a woman by her own title', async () => {
    const world = worldOf({
      kind: 'session_teacher_waiting',
      recipient: { language: 'en', gender: 'female', targets: [phone] },
    });
    await run(world);
    expect(sent(world)[0]?.title).toBe('en:session_teacher_waiting:title:female');
  });

  it.each([
    ['minute 15 passed: in a retry or a re-send', minutesAgo(15)],
    ['the session is no longer to be held', null],
  ])('is skipped once %s it would no longer be true', async (_name, startsAt) => {
    const world = worldOf({ kind: 'session_teacher_waiting', startsAt, createdAt: minutesAgo(1) });
    await run(world);
    expect(world.deliveries()).toEqual([]);
    expect(world.row.current.pushedAt).toBeNull();
    expect(world.lines).toEqual([
      {
        level: 'info',
        fields: { notificationId: NOTIFICATION, userId: USER, reason: 'no_longer_true' },
      },
    ]);
  });

  it('any other kind is sent with no end, however old', async () => {
    const world = worldOf({ createdAt: minutesAgo(29) });
    await run(world);
    expect(sent(world)[0]).toEqual({
      title: 'ar:session_reminder:title',
      body: 'ar:session_reminder:body',
    });
  });
});

/** A catalogue holding every kind's two texts in both languages, as E2's keys will. */
function copyOf(text: (language: PushLanguage, kind: string, part: string) => string) {
  const of = (language: PushLanguage) => ({
    notifications: {
      push: Object.fromEntries(
        NOTIFICATION_KINDS.map((kind) => [
          kind,
          {
            title: text(language, kind, 'title'),
            titleFemale: text(language, kind, 'titleFemale'),
            body: text(language, kind, 'body'),
          },
        ]),
      ),
    },
  });
  return { ar: of('ar'), en: of('en') };
}

describe('pushCopyRenderer: fixed text only (T005, Q5 (a))', () => {
  const copy = copyOf((language, kind, part) => `${language} ${kind} ${part}`);

  it("renders the nine kinds' titles and bodies in both languages, none holding an ICU argument", () => {
    const renderer = pushCopyRenderer(copy);

    for (const language of ['ar', 'en'] as const) {
      for (const kind of NOTIFICATION_KINDS) {
        const message = renderer(kind, language, 'male');
        expect(message).toEqual({
          title: `${language} ${kind} title`,
          body: `${language} ${kind} body`,
        });
        expect(`${message.title}${message.body}`).not.toMatch(/[{}]/);
      }
    }
  });

  it('gives a woman the waiting pushes’ own title, and every other kind’s one title (005:T052)', () => {
    const renderer = pushCopyRenderer(copy);
    expect(renderer('session_teacher_waiting', 'ar', 'female').title).toBe(
      'ar session_teacher_waiting titleFemale',
    );
    expect(renderer('session_reminder', 'ar', 'female').title).toBe('ar session_reminder title');
  });

  it('the app’s own words name the other party by the title of their gender (005:T052)', () => {
    const renderer = pushCopyRenderer({ ar: appCopyOf('ar'), en: appCopyOf('en') });
    const titles = (['session_teacher_waiting', 'session_student_waiting'] as const).flatMap(
      (kind) =>
        (['male', 'female'] as const).map((gender) =>
          renderer(kind, 'ar', gender).title.replaceAll('\u200f', ''),
        ),
    );
    expect(titles).toEqual([
      'الشيخ في انتظارك',
      'المعلمة في انتظارك',
      'الطالب في انتظارك',
      'الطالبة في انتظارك',
    ]);
  });

  it('refuses a text holding an ICU argument, naming the key and never the text', () => {
    const withArgument = copyOf((language, kind, part) =>
      language === 'en' && kind === 'payment_failed' && part === 'body'
        ? 'Your payment to {name} failed'
        : `${language} ${kind} ${part}`,
    );

    expect(() => pushCopyRenderer(withArgument)).toThrow('notifications.push.payment_failed.body');
    expect(() => pushCopyRenderer(withArgument)).not.toThrow(/Your payment/);
  });

  it('refuses a catalogue missing a text, naming the key', () => {
    const missing = copyOf((language, kind, part) =>
      language === 'ar' && kind === 'session_reminder' && part === 'title'
        ? ''
        : `${language} ${kind} ${part}`,
    );

    expect(() => pushCopyRenderer(missing)).toThrow('notifications.push.session_reminder.title');
    expect(() => pushCopyRenderer({ ar: {}, en: {} })).toThrow(/notifications\.push\./);
  });
});
