// T018 of specs/004-sessions (FR-434; contracts/app-surface.md, "`sessions`"): the session as both
// participants read it, `sessions.get`, once into the query cache: the pre-session screen draws it,
// and the room (T019) names the counterparty from the same answer. The routes of both roles are the
// role feature's (`features/student/sessions/`, `features/teacher/sessions/`).
// 004:T105 (decision 6; M6): a session whose room ended before it settled, read again (`useSettling`).
import { type PublicConfig, type SessionsGetOutput, sessionsGetInput } from '@ijazah/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { useApi } from '../../../lib/api';

export const sessionQueryKey = (sessionId: string) => ['sessions', 'get', sessionId] as const;

/** Whether `sessionId` can name a session at all (the procedure's own input). */
export function isSessionId(sessionId: string): boolean {
  return sessionsGetInput.safeParse({ sessionId }).success;
}

/** `sessions.get` for `sessionId`; idle when the link names no session. */
export function useSessionRead(sessionId: string) {
  const { client } = useApi();
  return useQuery<SessionsGetOutput>({
    queryKey: sessionQueryKey(sessionId),
    queryFn: () => client.api.sessions.get.query({ sessionId }),
    enabled: isSessionId(sessionId),
  });
}

/**
 * 004:T093 (SRS DEC-144, FR-517): `room_end_warning_minutes` from `platform.publicConfig`, the minutes
 * before the end in which the room's timer warns; undefined until it is read (no warning).
 */
export function useRoomEndWarning(): number | undefined {
  const { client } = useApi();
  const config = useQuery<PublicConfig>({
    queryKey: ['platform', 'publicConfig'],
    queryFn: () => client.publicConfig(),
  });
  return config.data?.roomEndWarningMinutes;
}

/**
 * 004:T105: how often a session whose room ended is read again until it settles. The app's own
 * constant: no setting holds it (the checkout's `confirmingPollSeconds` is the payment's).
 */
export const SETTLING_READ_EVERY_MS = 15_000;
/** 004:T105: how long it is read so; then the page goes by its status, whatever it is. */
export const SETTLING_WINDOW_MS = 10 * 60_000;

/**
 * 004:T105 (decision 6; M6): a session still `scheduled` on its past page, its room having ended
 * before it settled. `sessions.get` is read again every `SETTLING_READ_EVERY_MS`, and on the live
 * signal (the key holds the session's id), for up to `SETTLING_WINDOW_MS`; each answer that it
 * settled calls `onSettled` (the page reads its list again). True while it is read so.
 */
export function useSettling(sessionId: string, unsettled: boolean, onSettled: () => void): boolean {
  const { client } = useApi();
  const [over, setOver] = useState(false);
  useEffect(() => {
    if (!unsettled) return undefined;
    const timer = setTimeout(() => setOver(true), SETTLING_WINDOW_MS);
    return () => clearTimeout(timer);
  }, [unsettled]);
  const waiting = unsettled && !over;
  const read = useQuery<SessionsGetOutput>({
    queryKey: sessionQueryKey(sessionId),
    queryFn: () => client.api.sessions.get.query({ sessionId }),
    enabled: waiting && isSessionId(sessionId),
    refetchInterval: SETTLING_READ_EVERY_MS,
  });
  const settled = read.data !== undefined && read.data.status !== 'scheduled';
  useEffect(() => {
    if (waiting && settled) onSettled();
  }, [waiting, settled, read.dataUpdatedAt]);
  return waiting;
}
