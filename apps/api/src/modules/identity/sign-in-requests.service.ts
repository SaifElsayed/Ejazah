// 002:T285 (SRS DEC-190; FR-135 as amended; the owner, 2026-12-23: «لما حد تاني يخش الجهاز اللي فاتح
// الاول ميتقفلش علطول … موافق ولا لا»; and 2026-12-24: «لو هو جوه بس عشان محدش يطلعه»): THE OPEN DEVICE
// IS ASKED. Only while one device at a time is on (`one_device_enabled`, T284); off, nothing here reads
// or writes a thing.
//
// WHO IS ASKED. A sign-in whose password or provider identity is proven, to an account with a live
// session, asks before it is issued (`admit`): the devices whose app is open now, those holding an open
// live stream of a live session. No push is ever sent. None open: it goes in as T284 has it, the last
// sign-in winning; but not while the account is in a lesson's room, whose device is then no open one
// (`SIGN_IN_IN_LESSON`). A password reset asks nobody and ends every session, and a new account has
// nobody to ask: neither comes here.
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
// a session that was asked. «No» refuses the waiting sign-in, and every other one unasked for
// `sign_in_declined_wait_minutes`, only while the session that refused is live: a password reset or
// its own sign-out ends that too, so no one is held out of their account by a device that is gone.
//
// THE ENTRY is the waiting phone's own look (`wait`): allowed, or unanswered at the end, it is issued a
// session and the others end, as T284 has it; unanswered while the account is in a lesson, it is
// refused (`in_lesson`), so nobody is taken out of a lesson without a yes. When every device asked has
// signed out meanwhile there is nobody left to wait for, and it goes in then. The store gives a
// request's end to one look only, and the session is written under the account's lock, which first
// reads the account again (`SessionService.issueAfterAsking`): a reset, a ban, a deletion, an
// administrator's sign-out or another device's sign-in in between leaves it `ended`.
//
// A Google identity that would be linked to a password account (R1 T207) is linked at the next Google
// sign-in, not by the one that waited.
//
// WHAT THIS CANNOT SEE. The open streams are this process's own, as the live bus is; and a phone that
// lost its network silently still counts as open until its stream ends, so the second then waits the
// whole time and goes in.
//
// Every refusal and every answer writes one line of ids with its reason; never the key or a token.
import { randomUUID } from 'node:crypto';

import type { SignInRequest, SignInWaitOutput, SignInWaitRefusal } from '@ijazah/contracts';
import { addMinutes, addSeconds } from '@ijazah/time';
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
/** SRS §3.14, DEC-190: how long after its refusal another sign-in is refused unasked. */
export const SIGN_IN_DECLINED_WAIT_SETTING = 'sign_in_declined_wait_minutes';

const positiveWhole = z.int().positive();

/** What the question needs of the process: bound by `main.ts`. */
export interface OpenDevices {
  readonly requests: SignInRequests;
  /** The sign-in sessions of a person whose app is open now (`LiveRegistry.openSessionsOf`). */
  readonly openSessionsOf: (userId: string) => readonly string[];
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
    refusedBy: unbound,
  },
  openSessionsOf: unbound,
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
    const refusedBy = await openDevices.requests.refusedBy(userId);
    if (refusedBy !== null && live.includes(refusedBy)) {
      throw this.#refusal('SIGN_IN_DECLINED', { userId, reason: 'sign_in_declined_wait' });
    }
    const open = openDevices.openSessionsOf(userId).filter((sessionId) => live.includes(sessionId));
    if (open.length === 0) {
      if (!(await openDevices.inLesson(userId))) return;
      throw this.#refusal('SIGN_IN_IN_LESSON', { userId, reason: 'sign_in_in_lesson' });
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
    if (claim === 'declined') return refused('declined');
    if (claim === 'gone') return refused('ended');
    // With no session left at all, a `joined` still recorded is of a phone that signed out.
    if (claim === 'unanswered' && live.length > 0 && (await openDevices.inLesson(userId))) {
      this.#signal(userId);
      this.#told({ userId, requestId, reason: 'sign_in_unanswered_in_lesson' });
      return refused('in_lesson');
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
      inLesson: await openDevices.inLesson(userId),
    };
  }

  /** The open device's answer; whether it counted. */
  async answer(
    { userId, sessionId }: { readonly userId: string; readonly sessionId: string },
    { requestId, allow }: { readonly requestId: string; readonly allow: boolean },
  ): Promise<{ readonly counted: boolean }> {
    const { settings, openDevices } = this.#dependencies;
    const minutes = await settings.read(SIGN_IN_DECLINED_WAIT_SETTING, positiveWhole);
    const now = this.#now();
    const counted = await openDevices.requests.answer({
      userId,
      requestId,
      sessionId,
      allow,
      at: now.getTime(),
      refusedUntil: new Date(addMinutes(now, minutes)).getTime(),
    });
    const given = allow ? 'sign_in_answered_yes' : 'sign_in_answered_no';
    this.#told({ userId, requestId, sessionId, reason: counted ? given : 'sign_in_answered_late' });
    // Every other open device of the account stops asking.
    if (counted) this.#signal(userId);
    return { counted };
  }

  #refusal(code: ErrorCode, fields: Readonly<Record<string, unknown>>): DomainError {
    this.#dependencies.log.info(fields, 'A sign-in was not let in while a device is signed in');
    return markRefusalLogged(new DomainError(code));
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

const refused = (reason: SignInWaitRefusal): SignInWaitOutput => ({ outcome: 'refused', reason });
