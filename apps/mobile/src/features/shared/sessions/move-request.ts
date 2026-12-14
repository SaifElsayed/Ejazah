// 004:T090 of specs/004-sessions (SRS DEC-132; FR-456, FR-515 as amended; §3.14's
// `move_request_enabled`): what the move request reads besides `sessions.get`. The switch, from
// `platform.publicConfig`'s `moveRequest`: on unless the server says off, so an older server that does
// not answer it keeps the action (as `useChatAttachmentsOn` reads its switch); off hides the action on
// both phones while a request already sent still shows. And `sessions.cancellation.moveOptions`: the
// free times the student picks from (none for the teacher), whether one is free at all, and the two
// numbers the sheet's line says; read again each time the control or the answer shows it, its key
// holding the session's id so a refusal's read-again (`keyHoldsAny`) reads it too. Display only: the
// server decides (`CONFLICT` with its cause, `SLOT_NOT_OFFERED`).
import type {
  MakeupOption,
  PublicConfig,
  SessionsCancellationMoveOptionsOutput,
} from '@ijazah/contracts';
import { useQuery } from '@tanstack/react-query';

import { useApi } from '../../../lib/api';

/** The new time a move names: a make-up time and its local date, never an instant (R-TIME-6). */
export type MoveTime = Pick<MakeupOption, 'makeupTimeId' | 'localDate'>;

/** Whether the move request is offered: the switch, on unless the server says off. */
export function useMoveRequestOn(): boolean {
  const { client } = useApi();
  const config = useQuery<PublicConfig>({
    queryKey: ['platform', 'publicConfig'],
    queryFn: () => client.publicConfig(),
  });
  return config.data?.moveRequest !== false;
}

export const moveOptionsQueryKey = (sessionId: string) =>
  ['sessions', 'cancellation', 'moveOptions', sessionId] as const;

/** `sessions.cancellation.moveOptions` for `sessionId`, read again each time it is shown. */
export function useMoveOptions(sessionId: string, enabled = true) {
  const { client } = useApi();
  return useQuery<SessionsCancellationMoveOptionsOutput>({
    queryKey: moveOptionsQueryKey(sessionId),
    queryFn: () => client.api.sessions.cancellation.moveOptions.query({ sessionId }),
    refetchOnMount: 'always',
    enabled,
  });
}
