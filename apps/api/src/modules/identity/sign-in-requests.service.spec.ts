// 002:T285 (SRS DEC-190; FR-135 as amended; the owner, 2026-12-23 and 24): the open device is asked before
// a sign-in on another ends it. What the service decides, over the store in memory and sessions of
// the spec's own; the same through the real sessions and both ways to sign in is
// `sign-in-requests.flow.spec.ts`.
import { addSeconds } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import { hashLookupToken } from '../../platform/crypto/hashing.js';
import { MemorySignInRequests } from '../../platform/redis/__fixtures__/sign-in-requests.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { SignInRequestsService, UNBOUND_OPEN_DEVICES } from './sign-in-requests.service.js';

const USER = '0199d0a0-0000-7000-8000-0000000285a1';
const OTHER = '0199d0a0-0000-7000-8000-0000000285a2';
const FIRST = '0199d0a0-0000-7000-8000-0000000285c1';
const TABLET = '0199d0a0-0000-7000-8000-0000000285c2';
const NEW = '0199d0a0-0000-7000-8000-0000000285c9';
const ATTEMPT = 'a'.repeat(64);
const LATER = 'b'.repeat(64);

function fixture({ on = 1, bus = true }: { on?: 0 | 1; bus?: boolean } = {}) {
  let now = new Date('2026-12-24T18:00:00.000Z');
  const values: Record<string, number> = {
    one_device_enabled: on,
    sign_in_approval_seconds: 60,
    sign_in_declined_wait_minutes: 5,
  };
  const reads: string[] = [];
  const settings: SettingsReader = {
    read: async (key, schema) => {
      reads.push(key);
      return schema.parse(values[key]);
    },
    changedAt: async () => now,
  };
  const live = new Set([FIRST]);
  const open = new Set([FIRST]);
  const lessons = new Set<string>();
  const issued: { userId: string; liveThen: readonly string[] }[] = [];
  const state = { refusesEntry: false };
  const sent: unknown[] = [];
  const infos: Record<string, unknown>[] = [];
  const warned: unknown[] = [];
  const requests = new MemorySignInRequests(() => now.getTime());
  const service = new SignInRequestsService({
    settings,
    sessions: {
      liveOf: async (userId) => (userId === USER ? [...live] : []),
      issueAfterAsking: async (userId, liveThen) => {
        if (state.refusesEntry) return null;
        issued.push({ userId, liveThen });
        live.clear();
        live.add(NEW);
        return { accessToken: 'access', refreshToken: 'refresh' };
      },
      landing: async () => 'student_home',
    },
    openDevices: {
      requests,
      openSessionsOf: () => [...open],
      inLesson: async (userId) => lessons.has(userId),
    },
    live: {
      publish: (message) => {
        if (!bus) throw new Error('no bus');
        sent.push(message);
      },
    },
    log: {
      info: ((fields: Record<string, unknown>) => void infos.push(fields)) as never,
      warn: (fields: unknown) => void warned.push(fields),
    },
    now: () => now,
  });
  const caller = { userId: USER, sessionId: FIRST };
  return {
    service,
    requests,
    live,
    open,
    lessons,
    issued,
    state,
    sent,
    infos,
    warned,
    reads,
    caller,
    values,
    advance: (seconds: number) => {
      now = new Date(addSeconds(now, seconds));
    },
    /** A proven sign-in that is asked about, and the request the open device then reads. */
    asked: async (attempt = ATTEMPT) => {
      await expect(service.admit(USER, attempt)).rejects.toMatchObject({ code: 'SIGN_IN_WAITING' });
      const request = await service.pending(USER, FIRST);
      if (request === null) throw new Error('nothing was asked');
      return request;
    },
  };
}

const SIGNAL = { to: [USER], event: { type: 'signInRequest' } };
const ENTRY = {
  outcome: 'session',
  accessToken: 'access',
  refreshToken: 'refresh',
  landing: 'student_home',
};

describe('whether a proven sign-in is let in at once', () => {
  it('off, as it ships: at once, with nothing read but the switch', async () => {
    const f = fixture({ on: 0 });
    await expect(f.service.admit(USER, ATTEMPT)).resolves.toBeUndefined();
    expect(f.reads).toEqual(['one_device_enabled']);
    expect(f.sent).toEqual([]);
    expect(f.infos).toEqual([]);
  });

  it('on, with no live session or none whose app is open: at once', async () => {
    const f = fixture();
    await expect(f.service.admit(OTHER, ATTEMPT)).resolves.toBeUndefined();
    f.open.clear();
    await expect(f.service.admit(USER, ATTEMPT)).resolves.toBeUndefined();
    // A stream still open of a session already ended asks nobody.
    f.open.add(TABLET);
    await expect(f.service.admit(USER, ATTEMPT)).resolves.toBeUndefined();
    expect(f.sent).toEqual([]);
  });

  it('on, with no app open but the account in a lesson: refused with a code of its own, asking nobody', async () => {
    const f = fixture();
    f.open.clear();
    f.lessons.add(USER);
    await expect(f.service.admit(USER, ATTEMPT)).rejects.toMatchObject({
      code: 'SIGN_IN_IN_LESSON',
    });
    expect(await f.requests.ofUser(USER)).toBeNull();
    expect(f.infos).toEqual([{ userId: USER, reason: 'sign_in_in_lesson' }]);
  });

  it('on, over an open app: it waits, the open sessions are asked and signalled, and the key is kept hashed', async () => {
    const f = fixture();
    f.live.add(TABLET);
    const request = await f.asked();
    expect(request).toEqual({
      requestId: expect.any(String),
      secondsLeft: 60,
      inLesson: false,
    });
    expect(f.sent).toEqual([SIGNAL]);
    expect(await f.requests.ofUser(USER)).toMatchObject({
      attemptHash: hashLookupToken(ATTEMPT),
      sessionIds: [FIRST],
      liveIds: [FIRST, TABLET],
      status: 'waiting',
    });
    expect(f.infos).toEqual([
      {
        userId: USER,
        requestId: request.requestId,
        asked: 1,
        replaced: false,
        reason: 'sign_in_waiting',
      },
    ]);
    // The signed-in tablet whose app was closed was not asked, and reads nothing.
    expect(await f.service.pending(USER, TABLET)).toBeNull();
    expect(JSON.stringify([f.infos, f.sent])).not.toContain(ATTEMPT);
  });

  it('a build that sends no key is refused the same way, with nobody asked', async () => {
    const f = fixture();
    await expect(f.service.admit(USER)).rejects.toMatchObject({ code: 'SIGN_IN_WAITING' });
    expect(await f.requests.ofUser(USER)).toBeNull();
    expect(f.sent).toEqual([]);
    expect(f.infos).toEqual([{ userId: USER, reason: 'sign_in_without_attempt' }]);
  });

  it('a signal that fails loses the hint only', async () => {
    const f = fixture({ bus: false });
    await expect(f.service.admit(USER, ATTEMPT)).rejects.toMatchObject({ code: 'SIGN_IN_WAITING' });
    expect(f.warned).toEqual([{ eventType: 'signInRequest', errorName: 'Error' }]);
    expect(await f.service.pending(USER, FIRST)).not.toBeNull();
  });

  it('nothing bound: over a live session it fails closed while the switch is on, and off it is not reached', async () => {
    const f = fixture();
    const build = (on: number) =>
      new SignInRequestsService({
        settings: {
          read: async (_key, schema) => schema.parse(on),
          changedAt: async () => null as never,
        },
        sessions: {
          liveOf: async () => [FIRST],
          issueAfterAsking: async () => null,
          landing: async () => 'student_home',
        },
        openDevices: UNBOUND_OPEN_DEVICES,
        log: { info: (() => undefined) as never, warn: () => undefined },
      });
    await expect(build(1).admit(USER, ATTEMPT)).rejects.toThrow('Nothing is bound');
    await expect(build(0).admit(USER, ATTEMPT)).resolves.toBeUndefined();
    expect(f.issued).toEqual([]);
  });
});

describe('the answer', () => {
  it('yes: the waiting phone’s next look goes in, once', async () => {
    const f = fixture();
    const { requestId } = await f.asked();
    f.advance(12);
    expect(await f.service.wait(ATTEMPT)).toEqual({ outcome: 'waiting', secondsLeft: 48 });
    expect(await f.service.answer(f.caller, { requestId, allow: true })).toEqual({ counted: true });
    expect(f.sent).toEqual([SIGNAL, SIGNAL]);
    expect(await f.service.pending(USER, FIRST)).toBeNull();
    const looks = await Promise.all([f.service.wait(ATTEMPT), f.service.wait(ATTEMPT)]);
    expect(looks).toContainEqual(ENTRY);
    expect(looks).toContainEqual({ outcome: 'refused', reason: 'ended' });
    expect(f.issued).toEqual([{ userId: USER, liveThen: [FIRST] }]);
    expect(f.infos.map(({ reason }) => reason)).toEqual([
      'sign_in_waiting',
      'sign_in_answered_yes',
      'sign_in_allowed',
    ]);
  });

  it('no: the waiting phone is refused, and so is another sign-in, unasked, until the wait ends', async () => {
    const f = fixture();
    const { requestId } = await f.asked();
    expect(await f.service.answer(f.caller, { requestId, allow: false })).toEqual({
      counted: true,
    });
    const refused = { outcome: 'refused', reason: 'declined' };
    expect(await f.service.wait(ATTEMPT)).toEqual(refused);
    // A lost answer is asked for again.
    expect(await f.service.wait(ATTEMPT)).toEqual(refused);
    f.advance(5 * 60 - 1);
    await expect(f.service.admit(USER, LATER)).rejects.toMatchObject({ code: 'SIGN_IN_DECLINED' });
    expect(f.infos.at(-1)).toEqual({ userId: USER, reason: 'sign_in_declined_wait' });
    f.advance(1);
    await expect(f.service.admit(USER, LATER)).rejects.toMatchObject({ code: 'SIGN_IN_WAITING' });
    expect(f.issued).toEqual([]);
  });

  it('no, from a device that has since left: the account’s sign-ins are held no longer', async () => {
    const f = fixture();
    const { requestId } = await f.asked();
    await f.service.answer(f.caller, { requestId, allow: false });
    f.live.clear();
    await expect(f.service.admit(USER, LATER)).resolves.toBeUndefined();
    // Nor while another device of the account is signed in: that one is asked.
    f.live.add(TABLET);
    f.open.add(TABLET);
    await expect(f.service.admit(USER, LATER)).rejects.toMatchObject({ code: 'SIGN_IN_WAITING' });
  });

  it('counts once, and never late, for another request, or from a session that was not asked', async () => {
    const f = fixture();
    const { requestId } = await f.asked();
    const late = { counted: false };
    expect(
      await f.service.answer({ userId: USER, sessionId: TABLET }, { requestId, allow: true }),
    ).toEqual(late);
    expect(
      await f.service.answer({ userId: OTHER, sessionId: FIRST }, { requestId, allow: true }),
    ).toEqual(late);
    expect(await f.service.answer(f.caller, { requestId: NEW, allow: true })).toEqual(late);
    const both = await Promise.all([
      f.service.answer(f.caller, { requestId, allow: false }),
      f.service.answer(f.caller, { requestId, allow: true }),
    ]);
    expect(both).toEqual([{ counted: true }, { counted: false }]);
    expect(await f.service.wait(ATTEMPT)).toEqual({ outcome: 'refused', reason: 'declined' });

    const g = fixture();
    const other = await g.asked();
    g.advance(60);
    expect(await g.service.pending(USER, FIRST)).toBeNull();
    expect(await g.service.answer(g.caller, { requestId: other.requestId, allow: false })).toEqual(
      late,
    );
    expect(g.infos.at(-1)).toMatchObject({ sessionId: FIRST, reason: 'sign_in_answered_late' });
    expect(await g.service.wait(ATTEMPT)).toEqual(ENTRY);
  });
});

describe('no answer', () => {
  it('at the end: the waiting phone goes in', async () => {
    const f = fixture();
    await f.asked();
    f.advance(59);
    expect(await f.service.wait(ATTEMPT)).toEqual({ outcome: 'waiting', secondsLeft: 1 });
    f.advance(1);
    expect(await f.service.wait(ATTEMPT)).toEqual(ENTRY);
    expect(f.infos.at(-1)).toMatchObject({ reason: 'sign_in_unanswered' });
  });

  it('at the end, in a lesson: refused, and the open device’s question closes', async () => {
    const f = fixture();
    const request = await f.asked();
    expect(request.inLesson).toBe(false);
    // The lesson began while the question was open.
    f.lessons.add(USER);
    expect((await f.service.pending(USER, FIRST))?.inLesson).toBe(true);
    f.advance(60);
    expect(await f.service.wait(ATTEMPT)).toEqual({ outcome: 'refused', reason: 'in_lesson' });
    expect(f.issued).toEqual([]);
    expect(f.sent).toEqual([SIGNAL, SIGNAL]);
    expect(f.infos.at(-1)).toMatchObject({ reason: 'sign_in_unanswered_in_lesson' });
  });

  it('a yes given in a lesson goes in', async () => {
    const f = fixture();
    f.lessons.add(USER);
    const { requestId, inLesson } = await f.asked();
    expect(inLesson).toBe(true);
    await f.service.answer(f.caller, { requestId, allow: true });
    expect(await f.service.wait(ATTEMPT)).toEqual(ENTRY);
  });

  it('when every device asked has left meanwhile: it goes in without waiting the rest', async () => {
    const f = fixture();
    f.lessons.add(USER);
    await f.asked();
    f.live.clear();
    expect(await f.service.wait(ATTEMPT)).toEqual(ENTRY);
  });

  it('when they have left but the account is in a lesson on one that was not open: refused', async () => {
    const f = fixture();
    f.live.add(TABLET);
    f.lessons.add(USER);
    await f.asked();
    f.live.delete(FIRST);
    expect(await f.service.wait(ATTEMPT)).toEqual({ outcome: 'refused', reason: 'in_lesson' });
  });

  it('past its stay, or with a key that never waited: over, as one answer', async () => {
    const f = fixture();
    await f.asked();
    f.advance(120);
    const over = { outcome: 'refused', reason: 'ended' };
    expect(await f.service.wait(ATTEMPT)).toEqual(over);
    expect(await f.service.wait(LATER)).toEqual(over);
    expect(f.issued).toEqual([]);
  });
});

describe('what comes in between', () => {
  it('a later sign-in takes the place of the earlier one, whose phone is told it is over', async () => {
    const f = fixture();
    const first = await f.asked();
    const second = await f.asked(LATER);
    expect(second.requestId).not.toBe(first.requestId);
    expect(f.infos.at(-1)).toMatchObject({ replaced: true });
    expect(await f.service.answer(f.caller, { requestId: first.requestId, allow: true })).toEqual({
      counted: false,
    });
    expect(await f.service.wait(ATTEMPT)).toEqual({ outcome: 'refused', reason: 'ended' });
    expect(await f.service.wait(LATER)).toMatchObject({ outcome: 'waiting' });
  });

  it('a reset, a ban or another entry meanwhile: the sessions refuse the entry, and it is over', async () => {
    const f = fixture();
    const { requestId } = await f.asked();
    await f.service.answer(f.caller, { requestId, allow: true });
    f.state.refusesEntry = true;
    expect(await f.service.wait(ATTEMPT)).toEqual({ outcome: 'refused', reason: 'ended' });
    expect(f.infos.at(-1)).toMatchObject({ reason: 'sign_in_ended_meanwhile' });
  });

  it('cancelled by the waiting phone: nobody is asked any more, and a second cancel does nothing', async () => {
    const f = fixture();
    await f.asked();
    await f.service.cancel(LATER);
    expect(await f.service.pending(USER, FIRST)).not.toBeNull();
    await f.service.cancel(ATTEMPT);
    expect(await f.service.pending(USER, FIRST)).toBeNull();
    expect(f.sent).toEqual([SIGNAL, SIGNAL]);
    expect(f.infos.at(-1)).toMatchObject({ reason: 'sign_in_cancelled' });
    await f.service.cancel(ATTEMPT);
    expect(f.sent).toHaveLength(2);
    expect(await f.service.wait(ATTEMPT)).toEqual({ outcome: 'refused', reason: 'ended' });
  });

  it('cancelled after a refusal: it stays refused', async () => {
    const f = fixture();
    const { requestId } = await f.asked();
    await f.service.answer(f.caller, { requestId, allow: false });
    await f.service.cancel(ATTEMPT);
    expect(await f.service.wait(ATTEMPT)).toEqual({ outcome: 'refused', reason: 'declined' });
  });

  it('the switch turned off meanwhile: the open device is asked no more, and the one waiting is not stranded', async () => {
    const f = fixture();
    await f.asked();
    f.values.one_device_enabled = 0;
    expect(await f.service.pending(USER, FIRST)).toBeNull();
    f.advance(60);
    expect(await f.service.wait(ATTEMPT)).toEqual(ENTRY);
  });
});
