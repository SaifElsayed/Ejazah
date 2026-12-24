// 002:T285 (SRS DEC-190; FR-135 as amended; the owner, 2026-12-23 and 24): where a sign-in waits for
// the account's open device to answer, while one device at a time is on. Kept in Redis and nowhere
// else: it lives a minute, and losing it costs a person one more sign-in.
//
// WHAT REDIS HOLDS, for one account:
//   - the request (a hash): its id, the hash of the waiting phone's own key, the sessions asked, every
//     session live then, its end, and `waiting`, `allowed` or `declined`. One at a time: a later sign-in takes the place of
//     an earlier one, whose phone then finds nothing;
//   - the way from that key's hash to the account, for the waiting phone, which names no account;
//   - after a refusal, the session that refused, the end of the wait after it, and which refusal in a row
//     it was: the first, the second and the third each wait their own time (the owner, 2026-12-24:
//     «يطلب تاني بعد دقيقتين ولو اترفض بعد خمس دقايق ولو اترفض تاني خلاص بيستنى 24 ساعة»). A
//     refusal by another session starts the count again, so any entry does; so does the third wait's
//     length with no refusal, after which the key lapses.
// The request and its way outlive the request's end by `REQUEST_SLACK_MS`, so the phone's next look
// still finds what became of it; then both lapse by themselves.
//
// ONE ANSWER, ONE ENTRY. Each change is one script, which Redis runs alone. An answer counts only while
// the request waits, before its end, and from a session that was asked. `claim` takes an allowed or an
// unanswered request away as it says which, so of two looks at one request exactly one goes in; a
// refused one stays, saying so to every look. The instants are the caller's, one clock's.
//
// No token is here: the phone's key is stored as its SHA-256, and the ids name no one outside. The
// connection opens lazily with one retry a command, as the single-use marks' does: while Redis is down
// a sign-in that would have to ask fails, and lets nobody in unasked.
import { Redis } from 'ioredis';

/**
 * How long a request stays after its end. Fixed: the waiting phone looks every few seconds, and a
 * phone locked meanwhile finds what became of its sign-in for one more minute; a longer stay set from
 * the panel would let a sign-in nobody watches any more go in.
 */
export const REQUEST_SLACK_MS = 60_000;

/** A sign-in waiting for the account's open devices, as it is put up. */
export interface SignInAsk {
  readonly requestId: string;
  readonly userId: string;
  /** The hash of the waiting phone's own key. */
  readonly attemptHash: string;
  /** The sessions asked, those whose app was open: at least one, whose answers alone count. */
  readonly sessionIds: readonly string[];
  /** Every session of the account live then, those asked among them. */
  readonly liveIds: readonly string[];
  /** Its end, Unix milliseconds. */
  readonly endsAt: number;
}

/** The same with what became of it. */
export interface SignInRequestRecord extends SignInAsk {
  readonly status: 'waiting' | 'allowed' | 'declined';
}

/** A session's answer to the request it was shown. */
export interface SignInAnswer {
  readonly userId: string;
  readonly requestId: string;
  readonly sessionId: string;
  readonly allow: boolean;
  readonly at: number;
  /** Until when a refusal holds the account's sign-ins, by which one in a row it is. */
  readonly heldUntil: RefusalEnds;
}

/** The end of the wait after a first, a second and a third refusal in a row, Unix milliseconds. */
export type RefusalEnds = readonly [first: number, second: number, third: number];

/** The last refusal: who refused, and until when it holds the account's sign-ins, Unix milliseconds. */
export interface SignInRefusal {
  readonly sessionId: string;
  readonly until: number;
}

/** What a look at a request finds: `gone` when it is over, or another took its place. */
export type SignInClaim = 'waiting' | 'allowed' | 'unanswered' | 'declined' | 'gone';

export interface SignInRequests {
  /** Puts `ask` up in place of the account's earlier request; whether there was one. */
  ask(ask: SignInAsk): Promise<{ readonly replaced: boolean }>;
  /** The account's request, whatever became of it. */
  ofUser(userId: string): Promise<SignInRequestRecord | null>;
  /** The request the phone holding this key waits on; null once another took its place. */
  ofAttempt(attemptHash: string): Promise<SignInRequestRecord | null>;
  /** Records an answer; false unless the request still waits, before its end, on that session. */
  answer(answer: SignInAnswer): Promise<boolean>;
  /**
   * What became of `request` at `at`, taking it away when it is allowed or unanswered; `early` ends
   * the wait now, for a request with nobody left to answer it.
   */
  claim(
    request: Pick<SignInAsk, 'userId' | 'requestId'>,
    at: number,
    early?: boolean,
  ): Promise<SignInClaim>;
  /** Takes `request` away; whether it was still there. */
  withdraw(request: Pick<SignInAsk, 'userId' | 'requestId'>): Promise<boolean>;
  /** The account's last refusal, its wait over or not; null once it is forgotten. */
  lastRefusal(userId: string): Promise<SignInRefusal | null>;
}

/** The commands the store sends, and the client's close. */
export interface SignInRequestCommands {
  eval(script: string, keys: number, ...values: (string | number)[]): Promise<unknown>;
  get(key: string): Promise<string | null>;
  hgetall(key: string): Promise<Record<string, string>>;
  disconnect(): void;
}

const PREFIX = 'ijazah:sign-in-request';
const requestKey = (userId: string): string => `${PREFIX}:of:${userId}`;
const attemptKey = (attemptHash: string): string => `${PREFIX}:attempt:${attemptHash}`;
const refusedKey = (userId: string): string => `${PREFIX}:refused:${userId}`;
/** Between the ids of the sessions asked; no id holds one. */
const SEPARATOR = ',';

/**
 * KEYS the request, the way to it; ARGV its id, its account, its key's hash, the sessions asked, those
 * live, its end and its stay's.
 */
const ASK = `
local replaced = redis.call('EXISTS', KEYS[1])
redis.call('DEL', KEYS[1])
redis.call('HSET', KEYS[1], 'requestId', ARGV[1], 'userId', ARGV[2], 'attemptHash', ARGV[3],
  'sessionIds', ARGV[4], 'liveIds', ARGV[5], 'endsAt', ARGV[6], 'status', 'waiting')
redis.call('PEXPIREAT', KEYS[1], ARGV[7])
redis.call('SET', KEYS[2], ARGV[2], 'PXAT', ARGV[7])
return replaced`;

/** KEYS the request, the refusal; ARGV its id, the session, the answer, now, the three ends. */
const ANSWER = `
local held = redis.call('HMGET', KEYS[1], 'requestId', 'status', 'endsAt', 'sessionIds')
if held[1] ~= ARGV[1] or held[2] ~= 'waiting' or tonumber(ARGV[4]) >= tonumber(held[3]) then
  return 0
end
if not string.find('${SEPARATOR}' .. held[4] .. '${SEPARATOR}',
    '${SEPARATOR}' .. ARGV[2] .. '${SEPARATOR}', 1, true) then
  return 0
end
redis.call('HSET', KEYS[1], 'status', ARGV[3])
if ARGV[3] == 'declined' then
  local before = redis.call('HMGET', KEYS[2], 'sessionId', 'count')
  local count = 1
  if before[1] == ARGV[2] then count = math.min(tonumber(before[2]) + 1, 3) end
  local held = ARGV[4 + count]
  redis.call('HSET', KEYS[2], 'sessionId', ARGV[2], 'count', count, 'until', held)
  redis.call('PEXPIREAT', KEYS[2], tonumber(held) > tonumber(ARGV[7]) and held or ARGV[7])
end
return 1`;

/** KEYS the request; ARGV its id, now, 1 to end the wait now. */
const CLAIM = `
local held = redis.call('HMGET', KEYS[1], 'requestId', 'status', 'endsAt')
if held[1] ~= ARGV[1] then return 'gone' end
if held[2] == 'declined' then return 'declined' end
if held[2] == 'waiting' and ARGV[3] ~= '1' and tonumber(ARGV[2]) < tonumber(held[3]) then
  return 'waiting'
end
redis.call('DEL', KEYS[1])
if held[2] == 'allowed' then return 'allowed' end
return 'unanswered'`;

/** KEYS the request; ARGV its id. */
const WITHDRAW = `
if redis.call('HGET', KEYS[1], 'requestId') ~= ARGV[1] then return 0 end
return redis.call('DEL', KEYS[1])`;

/** Refuses an ask no answer could count for. */
export function assertAsk({ sessionIds, endsAt }: SignInAsk): void {
  if (sessionIds.length === 0) throw new RangeError('A sign-in asks at least one session.');
  if (!Number.isSafeInteger(endsAt)) throw new RangeError('A sign-in waits until an instant.');
}

function recordOf(held: Readonly<Record<string, string>>): SignInRequestRecord | null {
  const { requestId, userId, attemptHash, sessionIds, liveIds, endsAt, status } = held;
  if (
    requestId === undefined ||
    userId === undefined ||
    attemptHash === undefined ||
    sessionIds === undefined ||
    liveIds === undefined ||
    (status !== 'waiting' && status !== 'allowed' && status !== 'declined')
  ) {
    return null;
  }
  return {
    requestId,
    userId,
    attemptHash,
    sessionIds: sessionIds.split(SEPARATOR),
    liveIds: liveIds.split(SEPARATOR),
    endsAt: Number(endsAt),
    status,
  };
}

export class RedisSignInRequests implements SignInRequests {
  readonly #redis: SignInRequestCommands;

  constructor(redis: SignInRequestCommands) {
    this.#redis = redis;
  }

  async ask(ask: SignInAsk): Promise<{ readonly replaced: boolean }> {
    assertAsk(ask);
    const replaced = await this.#redis.eval(
      ASK,
      2,
      requestKey(ask.userId),
      attemptKey(ask.attemptHash),
      ask.requestId,
      ask.userId,
      ask.attemptHash,
      ask.sessionIds.join(SEPARATOR),
      ask.liveIds.join(SEPARATOR),
      ask.endsAt,
      ask.endsAt + REQUEST_SLACK_MS,
    );
    return { replaced: replaced === 1 };
  }

  async ofUser(userId: string): Promise<SignInRequestRecord | null> {
    return recordOf(await this.#redis.hgetall(requestKey(userId)));
  }

  async ofAttempt(attemptHash: string): Promise<SignInRequestRecord | null> {
    const userId = await this.#redis.get(attemptKey(attemptHash));
    if (userId === null) return null;
    const held = await this.ofUser(userId);
    return held?.attemptHash === attemptHash ? held : null;
  }

  async answer(answer: SignInAnswer): Promise<boolean> {
    const counted = await this.#redis.eval(
      ANSWER,
      2,
      requestKey(answer.userId),
      refusedKey(answer.userId),
      answer.requestId,
      answer.sessionId,
      answer.allow ? 'allowed' : 'declined',
      answer.at,
      ...answer.heldUntil,
    );
    return counted === 1;
  }

  async claim(
    { userId, requestId }: Pick<SignInAsk, 'userId' | 'requestId'>,
    at: number,
    early = false,
  ): Promise<SignInClaim> {
    const claimed = await this.#redis.eval(
      CLAIM,
      1,
      requestKey(userId),
      requestId,
      at,
      early ? '1' : '0',
    );
    return claimed as SignInClaim;
  }

  async withdraw({ userId, requestId }: Pick<SignInAsk, 'userId' | 'requestId'>): Promise<boolean> {
    return (await this.#redis.eval(WITHDRAW, 1, requestKey(userId), requestId)) === 1;
  }

  async lastRefusal(userId: string): Promise<SignInRefusal | null> {
    const { sessionId, until } = await this.#redis.hgetall(refusedKey(userId));
    return sessionId === undefined ? null : { sessionId, until: Number(until) };
  }

  /** Closes the client, for the process's stop; a command after it fails. */
  close(): void {
    this.#redis.disconnect();
  }
}

/** The process's waiting sign-ins, over the Redis at `redisUrl`. */
export function createRedisSignInRequests({
  redisUrl,
  onError,
}: {
  readonly redisUrl: string;
  /** Told when the connection fails; the command still fails, so a request is refused. */
  readonly onError: (error: unknown) => void;
}): RedisSignInRequests {
  const redis = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  redis.on('error', onError);
  return new RedisSignInRequests(redis);
}
