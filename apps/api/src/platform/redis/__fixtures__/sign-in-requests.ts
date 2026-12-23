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
  type SignInAsk,
  type SignInClaim,
  type SignInRequestRecord,
  type SignInRequests,
} from '../sign-in-requests.js';

export class MemorySignInRequests implements SignInRequests {
  readonly #now: () => number;
  readonly #requests = new Map<string, SignInRequestRecord>();
  readonly #ways = new Map<string, { readonly userId: string; readonly until: number }>();
  readonly #refusals = new Map<string, { readonly sessionId: string; readonly until: number }>();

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
      this.#refusals.set(answer.userId, {
        sessionId: answer.sessionId,
        until: answer.refusedUntil,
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

  async refusedBy(userId: string): Promise<string | null> {
    const refusal = this.#refusals.get(userId);
    return refusal !== undefined && this.#now() < refusal.until ? refusal.sessionId : null;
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
  const answerTo = (ask: SignInAsk, given: Partial<SignInAnswer> = {}): SignInAnswer => ({
    userId: ask.userId,
    requestId: ask.requestId,
    sessionId: ask.sessionIds[0] ?? '',
    allow: true,
    at: ask.endsAt - 1,
    refusedUntil: ask.endsAt + MINUTE_MS,
    ...given,
  });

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
    expect(await requests.refusedBy(ask.userId)).toBeNull();
  });

  it('keeps a refusal for every look, and the session that refused until its wait ends', async () => {
    const { requests, now, past } = await make();
    const ask = askAt(now());
    await requests.ask(ask);
    const [, by = ''] = ask.sessionIds;
    const refusedUntil = now() + 1_500;
    expect(
      await requests.answer(answerTo(ask, { sessionId: by, allow: false, refusedUntil })),
    ).toBe(true);
    expect(await requests.claim(ask, now())).toBe('declined');
    expect(await requests.claim(ask, ask.endsAt)).toBe('declined');
    expect(await requests.refusedBy(ask.userId)).toBe(by);
    await past(refusedUntil);
    expect(await requests.refusedBy(ask.userId)).toBeNull();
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
