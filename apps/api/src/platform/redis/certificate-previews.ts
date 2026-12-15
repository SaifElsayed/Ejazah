// 005:T036 (SRS DEC-141; FR-603, FR-IJAZAH-15 as amended; the owner's approval of 2026-12-15, option
// A): where the ijazah request's preview waits while the worker draws it. The worker alone renders
// (R-API-13, FR-606), so the read asks here, queues the drawing and looks for its picture; nothing is
// written to the database or to storage.
//
// WHAT REDIS HOLDS, for one teacher and one enrollment, each key gone at the ask's own end
// (`PREVIEW_LIFE_MS` after it was made), whatever happens to either process:
//   - the ask: a random token and the completion date. One at a time, so a second ask of the same date
//     joins the one being drawn, and an ask of another date, or one made once the first was drawn,
//     takes its place, so no read is answered with another date's picture or with one already shown;
//   - how many reads wait for that token. The last to leave, answered or not, removes every key at
//     once, so the next look draws the rows as they then are;
//   - the picture, under the token, encrypted with the kernel's column key and bound to the token; or
//     the word that it could not be drawn. Kept only while a read still waits.
//
// Each change is one script, which Redis runs alone, so two reads or a read and the worker never
// interleave. The token stays on the server: a read answers the picture, never a key.
//
// The connection opens lazily with one retry a command, as the single-use marks' does, so a read
// falls back to the text promptly while Redis is down.
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';

import type { ColumnCipher } from '../crypto/encryption.js';

// Four named constants under R-MONEY-12's exception (the constitution, amended 2026-12-15), not settings.

/**
 * How long a read waits for its picture. Fixed: a longer wait set from the panel would pass the time
 * the phone or the proxy holds a request, and the Teacher would meet an error in place of the text.
 */
export const PREVIEW_WAIT_MS = 10_000;

/**
 * How long an ask and its picture live. Fixed: the picture holds names, so nothing may make it stay;
 * it is only longer than the wait, so a joined read still finds it.
 */
export const PREVIEW_LIFE_MS = 60_000;

/**
 * How often a waiting read looks. Fixed: a drawing takes about a third of a second, so a longer step
 * would show, and a shorter one set from the panel would hammer Redis.
 */
export const PREVIEW_POLL_MS = 250;

/**
 * How many reads of one process wait at once. Fixed: it protects the API's memory and its open
 * requests. One CPU draws about three a second, so the eighth is answered in some 2.5 s, inside the
 * wait; past it the Teacher reads the text at once.
 */
export const PREVIEW_WAITING_MAX = 8;

/** Whose preview: one is drawn at a time for the pair. */
export interface PreviewOwner {
  readonly teacherUserId: string;
  readonly enrollmentId: string;
}

/** An ask for a drawing, live until `expiresAt` (Unix milliseconds). */
export interface PreviewAsk {
  readonly token: string;
  readonly completionDate: string;
  readonly expiresAt: number;
}

/** What became of a drawing: its pages, each a PNG in base64; or that it failed. */
export type PreviewOutcome =
  { readonly kind: 'drawn'; readonly pages: readonly string[] } | { readonly kind: 'failed' };

export interface CertificatePreviews {
  /** Joins the pair's ask of this date while it is being drawn; otherwise replaces it. */
  ask(owner: PreviewOwner, completionDate: string): Promise<PreviewAsk>;
  /** The pair's ask still to be drawn; null when it lapsed, was left by its readers or was drawn. */
  pending(owner: PreviewOwner): Promise<PreviewAsk | null>;
  /** Keeps the outcome until the ask's end, while a read waits for it; false when none does. */
  finish(ask: PreviewAsk, outcome: PreviewOutcome): Promise<boolean>;
  /** The ask's outcome; `replaced` once another date took its place; null while it is drawn. */
  outcomeOf(
    owner: PreviewOwner,
    ask: PreviewAsk,
  ): Promise<PreviewOutcome | { readonly kind: 'replaced' } | null>;
  /** One read waits no more; the last removes the ask and its picture. */
  leave(owner: PreviewOwner, ask: PreviewAsk): Promise<void>;
}

/** The commands the store sends, and the client's close. */
export interface PreviewCommands {
  eval(script: string, keys: number, ...values: (string | number | Buffer)[]): Promise<unknown>;
  get(key: string): Promise<string | null>;
  getBuffer(key: string): Promise<Buffer | null>;
  exists(key: string): Promise<number>;
  disconnect(): void;
}

const PREFIX = 'ijazah:certificate-preview';
const COLUMN = 'certificate_previews.pages';
/** An outcome that is no picture: shorter than any value the cipher writes. */
const FAILED = Buffer.from('failed', 'utf8');

const askKey = ({ teacherUserId, enrollmentId }: PreviewOwner): string =>
  `${PREFIX}:ask:${teacherUserId}:${enrollmentId}`;
const waitingKey = (token: string): string => `${PREFIX}:waiting:${token}`;
const picture = (token: string): string => `${PREFIX}:picture:${token}`;

const stored = ({ token, completionDate, expiresAt }: PreviewAsk): string =>
  `${token}|${completionDate}|${String(expiresAt)}`;

function askOf(value: string): PreviewAsk {
  const [token = '', completionDate = '', expiresAt = ''] = value.split('|');
  return { token, completionDate, expiresAt: Number(expiresAt) };
}

/** KEYS the ask; ARGV the new ask, its token, its date, its end, the waiting and picture prefixes. */
const ASK = `
local held = redis.call('GET', KEYS[1])
if held then
  local token, date = string.match(held, '^([^|]*)|([^|]*)|')
  if date == ARGV[3] and redis.call('EXISTS', ARGV[6] .. token) == 0
     and redis.call('EXISTS', ARGV[5] .. token) == 1 then
    redis.call('INCR', ARGV[5] .. token)
    return held
  end
end
redis.call('SET', KEYS[1], ARGV[1], 'PXAT', ARGV[4])
redis.call('SET', ARGV[5] .. ARGV[2], 1, 'PXAT', ARGV[4])
return ARGV[1]`;

/** KEYS the waiting count and the picture; ARGV the value and the ask's end. */
const FINISH = `
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
redis.call('SET', KEYS[2], ARGV[1], 'PXAT', ARGV[2])
return 1`;

/** KEYS the waiting count, the picture and the ask; ARGV the ask as stored. */
const LEAVE = `
if redis.call('EXISTS', KEYS[1]) == 1 and redis.call('DECR', KEYS[1]) > 0 then return 0 end
redis.call('DEL', KEYS[1], KEYS[2])
if redis.call('GET', KEYS[3]) == ARGV[1] then redis.call('DEL', KEYS[3]) end
return 1`;

export class RedisCertificatePreviews implements CertificatePreviews {
  readonly #redis: PreviewCommands;
  readonly #cipher: Pick<ColumnCipher, 'encrypt' | 'decrypt'>;
  readonly #now: () => number;

  constructor(
    redis: PreviewCommands,
    cipher: Pick<ColumnCipher, 'encrypt' | 'decrypt'>,
    now: () => number = Date.now,
  ) {
    this.#redis = redis;
    this.#cipher = cipher;
    this.#now = now;
  }

  async ask(owner: PreviewOwner, completionDate: string): Promise<PreviewAsk> {
    const fresh = { token: randomUUID(), completionDate, expiresAt: this.#now() + PREVIEW_LIFE_MS };
    const held = await this.#redis.eval(
      ASK,
      1,
      askKey(owner),
      stored(fresh),
      fresh.token,
      completionDate,
      fresh.expiresAt,
      waitingKey(''),
      picture(''),
    );
    return askOf(String(held));
  }

  async pending(owner: PreviewOwner): Promise<PreviewAsk | null> {
    const held = await this.#redis.get(askKey(owner));
    if (held === null) return null;
    const ask = askOf(held);
    return (await this.#redis.exists(picture(ask.token))) === 1 ? null : ask;
  }

  async finish(ask: PreviewAsk, outcome: PreviewOutcome): Promise<boolean> {
    const value =
      outcome.kind === 'failed'
        ? FAILED
        : this.#cipher.encrypt(JSON.stringify(outcome.pages), COLUMN, ask.token);
    const kept = await this.#redis.eval(
      FINISH,
      2,
      waitingKey(ask.token),
      picture(ask.token),
      value,
      ask.expiresAt,
    );
    return kept === 1;
  }

  async outcomeOf(
    owner: PreviewOwner,
    ask: PreviewAsk,
  ): Promise<PreviewOutcome | { readonly kind: 'replaced' } | null> {
    const held = await this.#redis.getBuffer(picture(ask.token));
    if (held !== null) {
      if (held.equals(FAILED)) return { kind: 'failed' };
      const pages = JSON.parse(this.#cipher.decrypt(held, COLUMN, ask.token)) as readonly string[];
      return { kind: 'drawn', pages };
    }
    const current = await this.#redis.get(askKey(owner));
    return current === stored(ask) ? null : { kind: 'replaced' };
  }

  async leave(owner: PreviewOwner, ask: PreviewAsk): Promise<void> {
    await this.#redis.eval(
      LEAVE,
      3,
      waitingKey(ask.token),
      picture(ask.token),
      askKey(owner),
      stored(ask),
    );
  }

  /** Closes the client, for the process's stop; a command after it fails. */
  close(): void {
    this.#redis.disconnect();
  }
}

/** The process's previews, over the Redis at `redisUrl`. */
export function createRedisCertificatePreviews({
  redisUrl,
  cipher,
  onError,
}: {
  readonly redisUrl: string;
  readonly cipher: Pick<ColumnCipher, 'encrypt' | 'decrypt'>;
  /** Told when the connection fails; the read answers no picture. */
  readonly onError: (error: unknown) => void;
}): RedisCertificatePreviews {
  const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  redis.on('error', onError);
  return new RedisCertificatePreviews(redis, cipher);
}
