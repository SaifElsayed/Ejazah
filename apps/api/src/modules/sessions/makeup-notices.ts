// 004:T111 of specs/004-sessions/tasks.md (SRS DEC-194; the kinds are 005:T053's): how sessions tells a
// make-up and a changed time, by the notifications module's one writer, bound by the composition
// roots as `CancellationNotices` is. Three kinds, each recorded on the transaction that writes its
// event, its payload the ids: `makeup_proposed` (the session owed) to the student once a remedy is
// theirs to choose; `makeup_booked` (the make-up) to both; `session_time_changed` (the session
// changed) to the other party of a postponed assessment, and to both of a session an administrator
// cancels. A remedy handed to a case, and an accepted move (told by its own kind), tell nothing here.
//
// The writer enqueues the push once the transaction has committed, from the after-commit list its
// caller bound to it. A path whose request binds none binds its own (`onceCommitted`): dropped with an
// attempt that rolled back, so neither a retry nor a second run tells twice.
//
// Optional everywhere: with no writer bound nothing is recorded, and nothing else changes.
import type { Transaction } from '../../platform/db/prisma.repository.js';
import {
  type LivePublisher,
  type LivePublishLog,
  onList,
  RequestLive,
  unboundBus,
} from '../../platform/live/live-publisher.js';

export type MakeupNoticeKind = 'makeup_proposed' | 'makeup_booked' | 'session_time_changed';

/** The ids a notice opens its screen by. */
export interface MakeupNoticeIds {
  readonly sessionId: string;
  readonly enrollmentId: string;
}

/** Where the notices are recorded, on their event's transaction (`NotificationWriter`). */
export interface MakeupNotices {
  record(
    tx: Transaction,
    notice: {
      readonly userId: string;
      readonly type: MakeupNoticeKind;
      readonly payload: MakeupNoticeIds;
    },
  ): Promise<unknown>;
}

/** Records one `type` for each of `userIds`; nothing with no writer bound. */
export async function tell(
  notices: MakeupNotices | undefined,
  tx: Transaction,
  userIds: readonly string[],
  type: MakeupNoticeKind,
  payload: MakeupNoticeIds,
): Promise<void> {
  if (notices === undefined) return;
  for (const userId of userIds) await notices.record(tx, { userId, type, payload });
}

/**
 * Runs `run`, whose every transaction binds a fresh after-commit list through the `bound` it is
 * handed; the last attempt's is sent once `run` has resolved, none when it throws. Its events go to
 * `live`, the request's own list, where there is one, else nowhere (the worker has no channel).
 */
export async function onceCommitted<T>(
  log: LivePublishLog,
  run: (bound: <R>(tx: Transaction, work: () => Promise<R>) => Promise<R>) => Promise<T>,
  live?: LivePublisher,
): Promise<T> {
  const bus =
    live === undefined
      ? unboundBus
      : {
          publish: ({ to, event }: Parameters<typeof unboundBus.publish>[0]) =>
            live.afterCommit(to, event),
        };
  let list = new RequestLive(bus, log);
  const done = await run((tx, work) => {
    list = new RequestLive(bus, log);
    return onList(tx, list, work);
  });
  list.flush();
  return done;
}
