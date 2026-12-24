// 002:T285 (SRS DEC-190; FR-135 as amended; the owner, 2026-12-23: «لما حد تاني يخش الجهاز اللي فاتح
// الاول ميتقفلش علطول … موافق ولا لا»; and 2026-12-24: «لو هو جوه بس عشان محدش يطلعه»): THE OPEN DEVICE
// IS ASKED. Only while one device at a time is on (`one_device_enabled`, T284); off, nothing here reads
// or writes a thing. The rule in one line (the owner, 2026-12-24: «احنا هدفنا الاساسي ان محدش يقطع الحلقة»,
// and of an open app that does not answer: «خليها ميدخلش»): with the app open, a sign-in goes in by a
// yes and by nothing else; with it closed, at once, unless the account is in a lesson.
//
// WHO IS ASKED. A sign-in whose password or provider identity is proven, to an account with a live
// session, asks before it is issued (`admit`): the devices whose app is open now, those holding an open
// live stream of a live session, or coming back to one the server ended (`LiveRegistry.openAmong`). No
// push is ever sent. None open: it goes in as T284 has it, the last sign-in winning; but not while the
// account is in a lesson's room, whose device is then no open one (`SIGN_IN_IN_LESSON`). A password
// reset asks nobody and ends every session, and a new account has nobody to ask: neither comes here.
//
// THE WAIT. The sign-in is refused `SIGN_IN_WAITING` and a request is put up in Redis
// (`platform/redis/sign-in-requests.ts`) for `sign_in_approval_seconds`, in place of any earlier one.
// The phone waiting is known by a key of its own making, 32 random bytes it sent with the sign-in and
// the server keeps hashed, so no token leaves in an error, and nobody without it learns or takes
// anything: `wait` and `cancel` answer an unknown key as they answer one whose request is over. A
// build that sends no key is refused the same way, with nobody asked, since it could not come back.
// Those answers come after the right password or identity only, so a stranger learns nothing new.
//
// THE ANSWER. The open devices are signalled (`signInRequest`, which carries nothing) and read
// `pending`, on the signal and each time their channel starts. One answer counts, before the end, from
// a session that was asked. «No» refuses the waiting sign-in, and every other one unasked for a time
// that grows with each refusal in a row: `sign_in_declined_first_wait_minutes`, then
// `..._second_wait_minutes`, then `..._third_wait_hours`; told with the refusal, as
// `retryAfterSeconds`. It holds only while the session that refused is live and an app is open: a
// password reset or that session's sign-out ends it, and a closed app never holds anyone. The count
// starts again with any entry, which ends that session, and after the third wait's length.
//
// THE ENTRY is the waiting phone's own look (`wait`): allowed, it is issued a session and the others
// end, as T284 has it. Unanswered at the end, it is refused (`unanswered`) while an app of the account is
// open, and may ask again at once; with none open any more it is as if it came then: in, or refused
// while the account is in a lesson (`in_lesson`). When every device asked has signed out meanwhile there
// is nobody left to wait for, and that is looked at then. The store gives a request's end to one look
// only, and the session is written under the account's lock, which first
// reads the account again (`SessionService.issueAfterAsking`): a reset, a ban, a deletion, an
// administrator's sign-out or another device's sign-in in between leaves it `ended`.
//
// A Google identity that would be linked to a password account (R1 T207) is linked at the next Google
// sign-in, not by the one that waited.
//
// WHAT THIS CANNOT SEE. The open streams are this process's own, as the live bus is; and a phone that
// lost its network silently still counts as open until its stream ends, so the second is refused
// meanwhile, and goes in once the stream has ended.
//
// Every refusal and every answer writes one line of ids with its reason; never the key or a token.
import { randomUUID } from 'node:crypto';

import type { SignInRequest, SignInWaitOutput, SignInWaitRefusal } from '@ijazah/contracts';
import { addHours, addMinutes, addSeconds } from '@ijazah/time';
import { secondsUntil } from '@ijazah/time/calendar';
import { z } from 'zod';

import { hashLookupToken } from '../../platform/crypto/hashing.js';
import { DomainError, type ErrorCode } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { LiveBus } from '../../platform/live/live-bus.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { SignInRequests } from '../../platform/redis/sign-in-requests.js';
import { signInApprovalSeconds } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { WarningLog } from './one-time-codes.js';
import { oneDeviceOn, type SessionService } from './session.service.js';

/** SRS §3.14, DEC-190: how long the open device is given to answer. */
export const SIGN_IN_APPROVAL_SETTING = 'sign_in_approval_seconds';
/** SRS §3.14, DEC-190: how long after its first refusal another sign-in is refused unasked. */
export const SIGN_IN_FIRST_WAIT_SETTING = 'sign_in_declined_first_wait_minutes';
/** The same after a second refusal in a row. */
export const SIGN_IN_SECOND_WAIT_SETTING = 'sign_in_declined_second_wait_minutes';
/** The same after a third in a row and every one after it, in hours. */
export const SIGN_IN_THIRD_WAIT_SETTING = 'sign_in_declined_third_wait_hours';

const positiveWhole = z.int().positive();

/** What the question needs of the process: bound by `main.ts`. */
export interface OpenDevices {
  readonly requests: SignInRequests;
  /** Of a person's live sign-in sessions, those whose app is open now (`LiveRegistry.openAmong`). */
  readonly openAmong: (userId: string, live: readonly string[]) => readonly string[];
  /** Whether a person is in a lesson's room now (sessions' `createLessonPresence`). */
  readonly inLesson: (userId: string) => Promise<boolean>;
}

const unbound = (): never => {
  throw new Error('Nothing is bound to ask an account’s open device about a sign-in.');
};

/**
 * A composition that asks nobody (the worker's, a spec's): it fails closed, so while one device at a
 * time is on it issues no session over a live one, rather than ending a device unasked.
 */
export const UNBOUND_OPEN_DEVICES: OpenDevices = {
  requests: {
    ask: unbound,
    ofUser: unbound,
    ofAttempt: unbound,
    answer: unbound,
    claim: unbound,
    withdraw: unbound,
    lastRefusal: unbound,
  },
  openAmong: unbound,
  inLesson: unbound,
};

export interface SignInRequestsDependencies {
  readonly settings: SettingsReader;
  readonly sessions: Pick<SessionService, 'liveOf' | 'issueAfterAsking' | 'landing'>;
  readonly openDevices: OpenDevices;
  readonly live?: Pick<LiveBus, 'publish'> | undefined;
  readonly log: WarningLog & Pick<Logger, 'info'>;
  readonly now?: (() => Date) | undefined;
}

export class SignInRequestsService {
  readonly #dependencies: SignInRequestsDependencies;
  readonly #now: () => Date;

  constructor(dependencies: SignInRequestsDependencies) {
    this.#dependencies = dependencies;
    this.#now = dependencies.now ?? (() => new Date());
  }

  /**
   * Whether a proven sign-in of `userId` may be issued now: it returns when it may, and otherwise
   * throws why not, having asked the open device where there is one.
   */
  async admit(userId: string, attempt?: string): Promise<void> {
    const { settings, sessions, openDevices } = this.#dependencies;
    if (!(await oneDeviceOn(settings))) return;
    const live = await sessions.liveOf(userId);
    if (live.length === 0) return;
    const open = this.#openOf(userId, live);
    if (open.length === 0) {
      if (!(await openDevices.inLesson(userId))) return;
      throw this.#refusal('SIGN_IN_IN_LESSON', { userId, reason: 'sign_in_in_lesson' });
    }
    const held = await this.#heldFor(userId, live);
    if (held > 0) {
      const told = { userId, reason: 'sign_in_declined_wait' };
      throw this.#refusal('SIGN_IN_DECLINED', told, held);
    }
    if (attempt === undefined) {
      throw this.#refusal('SIGN_IN_WAITING', { userId, reason: 'sign_in_without_attempt' });
    }
    const seconds = await settings.read(SIGN_IN_APPROVAL_SETTING, signInApprovalSeconds);
    const requestId = randomUUID();
    const { replaced } = await openDevices.requests.ask({
      requestId,
      userId,
      attemptHash: hashLookupToken(attempt),
      sessionIds: open,
      liveIds: live,
      endsAt: new Date(addSeconds(this.#now(), seconds)).getTime(),
    });
    this.#signal(userId);
    throw this.#refusal('SIGN_IN_WAITING', {
      userId,
      requestId,
      asked: open.length,
      replaced,
      reason: 'sign_in_waiting',
    });
  }

  /** What became of the sign-in that sent `attempt`: waiting, its session, or why there is none. */
  async wait(attempt: string): Promise<SignInWaitOutput> {
    const { sessions, openDevices } = this.#dependencies;
    const request = await openDevices.requests.ofAttempt(hashLookupToken(attempt));
    if (request === null) return refused('ended');
    const { userId, requestId, sessionIds, liveIds, endsAt } = request;
    const live = await sessions.liveOf(userId);
    const left = !sessionIds.some((sessionId) => live.includes(sessionId));
    const now = this.#now();
    const claim = await openDevices.requests.claim(request, now.getTime(), left);
    if (claim === 'waiting') {
      return {
        outcome: 'waiting',
        secondsLeft: secondsUntil(new Date(endsAt).toISOString(), now),
      };
    }
    if (claim === 'declined') {
      const held = await this.#heldFor(userId, live);
      return { ...refused('declined'), ...(held > 0 ? { retryAfterSeconds: held } : {}) };
    }
    if (claim === 'gone') return refused('ended');
    if (claim === 'unanswered') {
      const kept = await this.#keptOut(userId, live);
      if (kept !== null) {
        this.#signal(userId);
        this.#told({ userId, requestId, reason: `sign_in_kept_out_${kept}` });
        return refused(kept);
      }
    }
    const tokens = await sessions.issueAfterAsking(userId, liveIds);
    if (tokens === null) {
      this.#signal(userId);
      this.#told({ userId, requestId, reason: 'sign_in_ended_meanwhile' });
      return refused('ended');
    }
    this.#told({ userId, requestId, reason: `sign_in_${claim}` });
    return { outcome: 'session', ...tokens, landing: await sessions.landing(userId) };
  }

  /** The waiting phone stopped waiting: nobody is asked any more. One already refused stays refused. */
  async cancel(attempt: string): Promise<void> {
    const { requests } = this.#dependencies.openDevices;
    const request = await requests.ofAttempt(hashLookupToken(attempt));
    if (request === null || request.status === 'declined') return;
    if (!(await requests.withdraw(request))) return;
    this.#signal(request.userId);
    this.#told({
      userId: request.userId,
      requestId: request.requestId,
      reason: 'sign_in_cancelled',
    });
  }

  /** The sign-in the session `sessionId` is asked about now, or null. */
  async pending(userId: string, sessionId: string): Promise<SignInRequest | null> {
    const { settings, openDevices } = this.#dependencies;
    if (!(await oneDeviceOn(settings))) return null;
    const request = await openDevices.requests.ofUser(userId);
    if (request?.status !== 'waiting' || !request.sessionIds.includes(sessionId)) return null;
    const secondsLeft = secondsUntil(new Date(request.endsAt).toISOString(), this.#now());
    if (secondsLeft === 0) return null;
    return {
      requestId: request.requestId,
      secondsLeft,
    };
  }

  /** The open device's answer; whether it counted. */
  async answer(
    { userId, sessionId }: { readonly userId: string; readonly sessionId: string },
    { requestId, allow }: { readonly requestId: string; readonly allow: boolean },
  ): Promise<{ readonly counted: boolean }> {
    const { settings, openDevices } = this.#dependencies;
    const first = await settings.read(SIGN_IN_FIRST_WAIT_SETTING, positiveWhole);
    const second = await settings.read(SIGN_IN_SECOND_WAIT_SETTING, positiveWhole);
    const third = await settings.read(SIGN_IN_THIRD_WAIT_SETTING, positiveWhole);
    const now = this.#now();
    const counted = await openDevices.requests.answer({
      userId,
      requestId,
      sessionId,
      allow,
      at: now.getTime(),
      heldUntil: [
        new Date(addMinutes(now, first)).getTime(),
        new Date(addMinutes(now, second)).getTime(),
        new Date(addHours(now, third)).getTime(),
      ],
    });
    const given = allow ? 'sign_in_answered_yes' : 'sign_in_answered_no';
    this.#told({ userId, requestId, sessionId, reason: counted ? given : 'sign_in_answered_late' });
    // Every other open device of the account stops asking.
    if (counted) this.#signal(userId);
    return { counted };
  }

  /** The live sessions whose app is open now. */
  #openOf(userId: string, live: readonly string[]): readonly string[] {
    return this.#dependencies.openDevices.openAmong(userId, live);
  }

  /** The seconds the last refusal still holds the account's sign-ins, 0 when it does not. */
  async #heldFor(userId: string, live: readonly string[]): Promise<number> {
    const last = await this.#dependencies.openDevices.requests.lastRefusal(userId);
    if (last === null || !live.includes(last.sessionId)) return 0;
    return secondsUntil(new Date(last.until).toISOString(), this.#now());
  }

  /** Why a sign-in nobody answered does not go in, or null when nothing keeps it out. */
  async #keptOut(
    userId: string,
    live: readonly string[],
  ): Promise<'unanswered' | 'in_lesson' | null> {
    // With no session left at all, a `joined` still recorded is of a phone that signed out.
    if (live.length === 0) return null;
    if (this.#openOf(userId, live).length > 0) return 'unanswered';
    return (await this.#dependencies.openDevices.inLesson(userId)) ? 'in_lesson' : null;
  }

  #refusal(
    code: ErrorCode,
    fields: Readonly<Record<string, unknown>>,
    retryAfterSeconds?: number,
  ): DomainError {
    this.#dependencies.log.info(fields, 'A sign-in was not let in while a device is signed in');
    const told =
      retryAfterSeconds === undefined
        ? {}
        : { details: [{ path: 'retryAfterSeconds', code: String(retryAfterSeconds) }] };
    return markRefusalLogged(new DomainError(code, undefined, told));
  }

  #told(fields: Readonly<Record<string, unknown>>): void {
    this.#dependencies.log.info(fields, 'A sign-in that waited for the open device');
  }

  /** The account's open devices read `pending` again; a signal that fails is a hint lost, never retried. */
  #signal(userId: string): void {
    try {
      this.#dependencies.live?.publish({ to: [userId], event: { type: 'signInRequest' } });
    } catch (error: unknown) {
      this.#dependencies.log.warn(
        { eventType: 'signInRequest', errorName: error instanceof Error ? error.name : 'unknown' },
        'A live event could not be published; it is not retried',
      );
    }
  }
}

const refused = (reason: SignInWaitRefusal) => ({ outcome: 'refused', reason }) as const;
