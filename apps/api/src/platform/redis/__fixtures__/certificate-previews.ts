// 005:T036: the previews in memory, for the preview's specs and the adversarial world and nothing else:
// the store's own rules (one ask for a pair, joined while it is drawn, gone with its last reader, a
// picture kept only while a read waits, everything gone at the ask's end), on the spec's own clock.
import { randomUUID } from 'node:crypto';

import { expect, it } from 'vitest';

import {
  type CertificatePreviews,
  PREVIEW_LIFE_MS,
  type PreviewAsk,
  type PreviewOutcome,
  type PreviewOwner,
} from '../certificate-previews.js';

const pairOf = ({ teacherUserId, enrollmentId }: PreviewOwner): string =>
  `${teacherUserId}:${enrollmentId}`;

export class MemoryCertificatePreviews implements CertificatePreviews {
  readonly #now: () => number;
  readonly #asks = new Map<string, PreviewAsk>();
  readonly #waiting = new Map<string, number>();
  readonly #outcomes = new Map<string, PreviewOutcome>();
  readonly #ends = new Map<string, number>();

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** How many keys are held now, as Redis would count them. */
  get held(): number {
    this.#lapse();
    return this.#asks.size + this.#waiting.size + this.#outcomes.size;
  }

  #lapse(): void {
    const now = this.#now();
    for (const [pair, ask] of this.#asks) if (ask.expiresAt <= now) this.#asks.delete(pair);
    for (const [token, end] of this.#ends) {
      if (end > now) continue;
      this.#ends.delete(token);
      this.#waiting.delete(token);
      this.#outcomes.delete(token);
    }
  }

  async ask(owner: PreviewOwner, completionDate: string): Promise<PreviewAsk> {
    this.#lapse();
    const held = this.#asks.get(pairOf(owner));
    const readers = held === undefined ? undefined : this.#waiting.get(held.token);
    if (
      held !== undefined &&
      readers !== undefined &&
      held.completionDate === completionDate &&
      !this.#outcomes.has(held.token)
    ) {
      this.#waiting.set(held.token, readers + 1);
      return held;
    }
    const ask = { token: randomUUID(), completionDate, expiresAt: this.#now() + PREVIEW_LIFE_MS };
    this.#asks.set(pairOf(owner), ask);
    this.#waiting.set(ask.token, 1);
    this.#ends.set(ask.token, ask.expiresAt);
    return ask;
  }

  async pending(owner: PreviewOwner): Promise<PreviewAsk | null> {
    this.#lapse();
    const ask = this.#asks.get(pairOf(owner));
    return ask === undefined || this.#outcomes.has(ask.token) ? null : ask;
  }

  async finish(ask: PreviewAsk, outcome: PreviewOutcome): Promise<boolean> {
    this.#lapse();
    if (!this.#waiting.has(ask.token)) return false;
    this.#outcomes.set(ask.token, outcome);
    return true;
  }

  async outcomeOf(
    owner: PreviewOwner,
    ask: PreviewAsk,
  ): Promise<PreviewOutcome | { readonly kind: 'replaced' } | null> {
    this.#lapse();
    const outcome = this.#outcomes.get(ask.token);
    if (outcome !== undefined) return outcome;
    return this.#asks.get(pairOf(owner))?.token === ask.token ? null : { kind: 'replaced' };
  }

  async leave(owner: PreviewOwner, ask: PreviewAsk): Promise<void> {
    this.#lapse();
    const readers = this.#waiting.get(ask.token);
    if (readers !== undefined && readers > 1) {
      this.#waiting.set(ask.token, readers - 1);
      return;
    }
    this.#waiting.delete(ask.token);
    this.#outcomes.delete(ask.token);
    this.#ends.delete(ask.token);
    if (this.#asks.get(pairOf(owner))?.token === ask.token) this.#asks.delete(pairOf(owner));
  }
}

/** A store under test, how many keys it holds for these asks, and the way past their end. */
export interface PreviewsUnderTest {
  readonly previews: CertificatePreviews;
  held(owner: PreviewOwner, asks: readonly PreviewAsk[]): Promise<number>;
  pastTheEnd(): Promise<void>;
}

const PAGES = { kind: 'drawn', pages: ['cGFnZQ=='] } as const;

/** The store's rules as cases, so the stand-in and a real Redis are held to the same ones. */
export function previewRules(make: () => Promise<PreviewsUnderTest>): void {
  const pair = (): PreviewOwner => ({ teacherUserId: randomUUID(), enrollmentId: randomUUID() });

  it('joins an ask of the same date while it is being drawn, and answers both reads', async () => {
    const { previews } = await make();
    const owner = pair();
    const first = await previews.ask(owner, '2026-11-01');
    const second = await previews.ask(owner, '2026-11-01');
    expect(second).toEqual(first);
    expect(await previews.pending(owner)).toEqual(first);
    expect(await previews.finish(first, PAGES)).toBe(true);
    expect(await previews.outcomeOf(owner, first)).toEqual(PAGES);
    await previews.leave(owner, first);
    expect(await previews.outcomeOf(owner, second)).toEqual(PAGES);
  });

  it('is gone with its last read, so the next look is a new drawing', async () => {
    const { previews, held } = await make();
    const owner = pair();
    const first = await previews.ask(owner, '2026-11-01');
    await previews.finish(first, PAGES);
    await previews.leave(owner, first);
    expect(await held(owner, [first])).toBe(0);
    const next = await previews.ask(owner, '2026-11-01');
    expect(next.token).not.toBe(first.token);
    expect(await previews.outcomeOf(owner, next)).toBeNull();
  });

  it('never joins one already drawn, even while a read still holds it', async () => {
    const { previews } = await make();
    const owner = pair();
    const first = await previews.ask(owner, '2026-11-01');
    await previews.finish(first, PAGES);
    const next = await previews.ask(owner, '2026-11-01');
    expect(next.token).not.toBe(first.token);
    expect(await previews.outcomeOf(owner, next)).toBeNull();
  });

  it('gives another date its own ask, and the earlier read no picture of it', async () => {
    const { previews } = await make();
    const owner = pair();
    const first = await previews.ask(owner, '2026-11-01');
    const second = await previews.ask(owner, '2026-11-02');
    expect(await previews.pending(owner)).toEqual(second);
    expect(await previews.outcomeOf(owner, first)).toEqual({ kind: 'replaced' });
    await previews.finish(second, PAGES);
    expect(await previews.outcomeOf(owner, first)).toEqual({ kind: 'replaced' });
    // The earlier read leaving takes nothing of the later one's.
    await previews.leave(owner, first);
    expect(await previews.outcomeOf(owner, second)).toEqual(PAGES);
  });

  it('keeps nothing a late drawing brings once its reads have left', async () => {
    const { previews, held } = await make();
    const owner = pair();
    const ask = await previews.ask(owner, '2026-11-01');
    await previews.leave(owner, ask);
    expect(await previews.pending(owner)).toBeNull();
    expect(await previews.finish(ask, PAGES)).toBe(false);
    expect(await held(owner, [ask])).toBe(0);
  });

  it('lets everything lapse at the ask’s end, read or not, and keeps no later drawing', async () => {
    const { previews, held, pastTheEnd } = await make();
    const owner = pair();
    const drawn = await previews.ask(owner, '2026-11-01');
    await previews.finish(drawn, PAGES);
    expect(await held(owner, [drawn])).toBe(3);
    const waiting = pair();
    const undrawn = await previews.ask(waiting, '2026-11-01');
    await pastTheEnd();
    expect(await previews.pending(waiting)).toBeNull();
    expect(await previews.finish(undrawn, PAGES)).toBe(false);
    expect(await held(owner, [drawn])).toBe(0);
    expect(await held(waiting, [undrawn])).toBe(0);
  });

  it('tells a failed drawing apart, and has nothing pending after it', async () => {
    const { previews } = await make();
    const owner = pair();
    const ask = await previews.ask(owner, '2026-11-01');
    await previews.finish(ask, { kind: 'failed' });
    expect(await previews.outcomeOf(owner, ask)).toEqual({ kind: 'failed' });
    expect(await previews.pending(owner)).toBeNull();
  });

  it('keeps one pair’s ask apart from another’s', async () => {
    const { previews } = await make();
    const [one, other] = [pair(), pair()];
    const ask = await previews.ask(one, '2026-11-01');
    expect(await previews.pending(other)).toBeNull();
    expect((await previews.ask(other, '2026-11-01')).token).not.toBe(ask.token);
    expect(await previews.pending(one)).toEqual(ask);
  });
}
