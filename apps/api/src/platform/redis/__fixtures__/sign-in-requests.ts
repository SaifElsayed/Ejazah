// 002:T285: the waiting sign-ins in memory, for identity's specs and nothing else: the store's own
// rules (one request for an account, a later one in place of an earlier, one answer, one entry, all of
// it gone after its stay), on the spec's own clock; and those rules as cases, which the stand-in and a
// real Redis are both held to.
import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import {
  assertAsk,
  REQUEST_SLACK_MS,
  type SignInAnswer,
  type RefusalEnds,
  type SignInAsk,
  type SignInClaim,
  type SignInRefusal,
  type SignInRequestRecord,
  type SignInRequests,
} from '../sign-in-requests.js';

export class MemorySignInRequests implements SignInRequests {
  readonly #now: () => number;
  readonly #requests = new Map<string, SignInRequestRecord>();
  readonly #ways = new Map<string, { readonly userId: string; readonly until: number }>();
  readonly #refusals = new Map<
    string,
    SignInRefusal & { readonly count: 1 | 2 | 3; readonly forgottenAt: number }
  >();

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  #held(userId: string): SignInRequestRecord | null {
    const held = this.#requests.get(userId);
    if (held === undefined) return null;
    if (this.#now() < held.endsAt + REQUEST_SLACK_MS) return held;
    this.#requests.delete(userId);
    return null;
  }

  async ask(ask: SignInAsk): Promise<{ readonly replaced: boolean }> {
    assertAsk(ask);
    const replaced = this.#held(ask.userId) !== null;
    this.#requests.set(ask.userId, { ...ask, status: 'waiting' });
    this.#ways.set(ask.attemptHash, { userId: ask.userId, until: ask.endsAt + REQUEST_SLACK_MS });
    return { replaced };
  }

  async ofUser(userId: string): Promise<SignInRequestRecord | null> {
    return this.#held(userId);
  }

  async ofAttempt(attemptHash: string): Promise<SignInRequestRecord | null> {
    const way = this.#ways.get(attemptHash);
    if (way === undefined || this.#now() >= way.until) return null;
    const held = this.#held(way.userId);
    return held?.attemptHash === attemptHash ? held : null;
  }

  async answer(answer: SignInAnswer): Promise<boolean> {
    const held = this.#held(answer.userId);
    if (
      held === null ||
      held.requestId !== answer.requestId ||
      held.status !== 'waiting' ||
      answer.at >= held.endsAt ||
      !held.sessionIds.includes(answer.sessionId)
    ) {
      return false;
    }
    this.#requests.set(answer.userId, { ...held, status: answer.allow ? 'allowed' : 'declined' });
    if (!answer.allow) {
      const { userId, sessionId, heldUntil } = answer;
      const before = this.#refusals.get(userId);
      const again =
        before?.sessionId === sessionId && this.#now() < before.forgottenAt ? before.count : 0;
      const count = again === 0 ? 1 : again === 1 ? 2 : 3;
      const until = heldUntil[count - 1] ?? 0;
      this.#refusals.set(userId, {
        sessionId,
        count,
        until,
        forgottenAt: Math.max(until, heldUntil[2]),
      });
    }
    return true;
  }

  async claim(
    { userId, requestId }: Pick<SignInAsk, 'userId' | 'requestId'>,
    at: number,
    early = false,
  ): Promise<SignInClaim> {
    const held = this.#held(userId);
    if (held?.requestId !== requestId) return 'gone';
    if (held.status === 'declined') return 'declined';
    if (held.status === 'waiting' && !early && at < held.endsAt) return 'waiting';
    this.#requests.delete(userId);
    return held.status === 'allowed' ? 'allowed' : 'unanswered';
  }

  async withdraw({ userId, requestId }: Pick<SignInAsk, 'userId' | 'requestId'>): Promise<boolean> {
    if (this.#held(userId)?.requestId !== requestId) return false;
    return this.#requests.delete(userId);
  }

  async lastRefusal(userId: string): Promise<SignInRefusal | null> {
    const refusal = this.#refusals.get(userId);
    if (refusal === undefined || this.#now() >= refusal.forgottenAt) return null;
    return { sessionId: refusal.sessionId, until: refusal.until };
  }
}

/** A store under test, its clock in Unix milliseconds, and the way past an instant of it. */
export interface SignInRequestsUnderTest {
  readonly requests: SignInRequests;
  readonly now: () => number;
  /** Waits until the store holds nothing that lapses at `instant`. */
  past(instant: number): Promise<void>;
}

/** The store's rules as cases, so the stand-in and a real Redis are held to the same ones. */
export function signInRequestRules(make: () => Promise<SignInRequestsUnderTest>): void {
  const MINUTE_MS = 60_000;
  const askAt = (now: number, given: Partial<SignInAsk> = {}): SignInAsk => {
    const sessionIds = [randomUUID(), randomUUID()];
    return {
      requestId: randomUUID(),
      userId: randomUUID(),
      attemptHash: randomUUID().replaceAll('-', ''),
      sessionIds,
      liveIds: [...sessionIds, randomUUID()],
      endsAt: now + MINUTE_MS,
      ...given,
    };
  };
  const WAITS: RefusalEnds = [2 * MINUTE_MS, 5 * MINUTE_MS, 24 * 60 * MINUTE_MS];
  const answerTo = (
    ask: SignInAsk,
    { waits = WAITS, ...given }: Partial<SignInAnswer> & { readonly waits?: RefusalEnds } = {},
  ): SignInAnswer => {
    const at = given.at ?? ask.endsAt - 1;
    return {
      userId: ask.userId,
      requestId: ask.requestId,
      sessionId: ask.sessionIds[0] ?? '',
      allow: true,
      at,
      heldUntil: [at + waits[0], at + waits[1], at + waits[2]],
      ...given,
    };
  };

  it('keeps one request for an account, found by the account and by the phone’s own key', async () => {
    const { requests, now } = await make();
    const ask = askAt(now());
    expect(await requests.ofUser(ask.userId)).toBeNull();
    expect(await requests.ask(ask)).toEqual({ replaced: false });
    expect(await requests.ofUser(ask.userId)).toEqual({ ...ask, status: 'waiting' });
    expect(await requests.ofAttempt(ask.attemptHash)).toEqual({ ...ask, status: 'waiting' });
    expect(await requests.ofAttempt('another')).toBeNull();
    expect(await requests.claim(ask, now())).toBe('waiting');
  });

  it('puts a later sign-in in place of an earlier one, whose phone then finds nothing', async () => {
    const { requests, now } = await make();
    const first = askAt(now());
    await requests.ask(first);
    const second = askAt(now(), { userId: first.userId });
    expect(await requests.ask(second)).toEqual({ replaced: true });
    expect(await requests.ofAttempt(first.attemptHash)).toBeNull();
    expect(await requests.claim(first, first.endsAt)).toBe('gone');
    expect(await requests.answer(answerTo(first))).toBe(false);
    expect(await requests.withdraw(first)).toBe(false);
    expect((await requests.ofAttempt(second.attemptHash))?.requestId).toBe(second.requestId);
  });

  it('counts one answer, and of two looks at an allowed request lets one in', async () => {
    const { requests, now } = await make();
    const ask = askAt(now());
    await requests.ask(ask);
    const answers = await Promise.all([
      requests.answer(answerTo(ask)),
      requests.answer(answerTo(ask, { sessionId: ask.sessionIds[1] ?? '' })),
    ]);
    expect(answers.filter(Boolean)).toHaveLength(1);
    // A refusal after the yes changes nothing.
    expect(await requests.answer(answerTo(ask, { allow: false }))).toBe(false);
    const looks = await Promise.all([
      requests.claim(ask, now()),
      requests.claim(ask, now()),
      requests.claim(ask, now()),
    ]);
    expect([...looks].sort()).toEqual(['allowed', 'gone', 'gone']);
    expect(await requests.ofUser(ask.userId)).toBeNull();
    expect(await requests.lastRefusal(ask.userId)).toBeNull();
  });

  it('keeps a refusal for every look, with the session that refused and the end of its wait', async () => {
    const { requests, now } = await make();
    const ask = askAt(now());
    await requests.ask(ask);
    const [, by = ''] = ask.sessionIds;
    const at = now();
    expect(await requests.answer(answerTo(ask, { sessionId: by, allow: false, at }))).toBe(true);
    expect(await requests.claim(ask, now())).toBe('declined');
    expect(await requests.claim(ask, ask.endsAt)).toBe('declined');
    expect(await requests.lastRefusal(ask.userId)).toEqual({
      sessionId: by,
      until: at + 2 * MINUTE_MS,
    });
  });

  it('waits longer after each refusal in a row by one session, the third and every one after it alike', async () => {
    const { requests, now } = await make();
    const first = askAt(now());
    const refused = async (sessionId: string) => {
      const ask = askAt(now(), { userId: first.userId, sessionIds: [sessionId] });
      await requests.ask(ask);
      const at = now();
      await requests.answer(answerTo(ask, { allow: false, at }));
      const until = (await requests.lastRefusal(first.userId))?.until ?? 0;
      return (until - at) / MINUTE_MS;
    };
    const [one = '', other = ''] = first.sessionIds;
    expect([await refused(one), await refused(one), await refused(one)]).toEqual([2, 5, 24 * 60]);
    expect(await refused(one)).toBe(24 * 60);
    // Another session is another device's: the count starts again.
    expect(await refused(other)).toBe(2);
  });

  it('forgets the refusals once the third wait passes with none, never before the wait it gave', async () => {
    const { requests, now, past } = await make();
    const refusedFor = async (userId: string, sessionId: string, waits: RefusalEnds) => {
      const ask = askAt(now(), { userId, sessionIds: [sessionId] });
      await requests.ask(ask);
      const at = now();
      await requests.answer(answerTo(ask, { allow: false, at, waits }));
      return { at, until: (await requests.lastRefusal(userId))?.until };
    };
    const [user, session, long] = [randomUUID(), randomUUID(), randomUUID()];
    const kept = await refusedFor(long, session, [5_000, 5_000, 500]);
    const { at, until } = await refusedFor(user, session, [500, 700, 1_500]);
    expect(until).toBe(at + 500);
    await past(at + 1_500);
    expect(await requests.lastRefusal(user)).toBeNull();
    expect(await requests.lastRefusal(long)).toEqual({
      sessionId: session,
      until: kept.at + 5_000,
    });
    const again = await refusedFor(user, session, [500, 700, 1_500]);
    expect(again.until).toBe(again.at + 500);
  });

  it('counts no answer at its end, from a session that was not asked, or to another request', async () => {
    const { requests, now } = await make();
    const ask = askAt(now());
    await requests.ask(ask);
    expect(await requests.answer(answerTo(ask, { at: ask.endsAt }))).toBe(false);
    expect(await requests.answer(answerTo(ask, { sessionId: randomUUID() }))).toBe(false);
    // A part of an asked id is no asked id.
    const part = (ask.sessionIds[0] ?? '').slice(1);
    expect(await requests.answer(answerTo(ask, { sessionId: part }))).toBe(false);
    expect(await requests.answer(answerTo(ask, { requestId: randomUUID() }))).toBe(false);
    expect((await requests.ofUser(ask.userId))?.status).toBe('waiting');
  });

  it('is unanswered from its end on, once; and before it when nobody is left to answer', async () => {
    const { requests, now } = await make();
    const ask = askAt(now());
    await requests.ask(ask);
    expect(await requests.claim(ask, ask.endsAt - 1)).toBe('waiting');
    expect(await requests.claim(ask, ask.endsAt)).toBe('unanswered');
    expect(await requests.claim(ask, ask.endsAt)).toBe('gone');
    const early = askAt(now());
    await requests.ask(early);
    expect(await requests.claim(early, now(), true)).toBe('unanswered');
  });

  it('is gone once taken back, and only by its own id', async () => {
    const { requests, now } = await make();
    const ask = askAt(now());
    await requests.ask(ask);
    expect(await requests.withdraw({ ...ask, requestId: randomUUID() })).toBe(false);
    expect(await requests.withdraw(ask)).toBe(true);
    expect(await requests.withdraw(ask)).toBe(false);
    expect(await requests.ofUser(ask.userId)).toBeNull();
    expect(await requests.claim(ask, now())).toBe('gone');
  });

  it('lapses by itself after its stay, and keeps one account’s apart from another’s', async () => {
    const { requests, now, past } = await make();
    // Ended long enough ago that its stay is over in a moment.
    const old = askAt(now(), { endsAt: now() - REQUEST_SLACK_MS + 1_500 });
    const other = askAt(now());
    await requests.ask(old);
    await requests.ask(other);
    expect(await requests.ofUser(old.userId)).not.toBeNull();
    await past(old.endsAt + REQUEST_SLACK_MS);
    expect(await requests.ofUser(old.userId)).toBeNull();
    expect(await requests.ofAttempt(old.attemptHash)).toBeNull();
    expect((await requests.ofUser(other.userId))?.requestId).toBe(other.requestId);
  });
}
