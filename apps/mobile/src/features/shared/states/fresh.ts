// T050 (FR-383; the owner's decision of 2026-11-04, the lesson of T086): whether a screen's read
// has answered since the screen opened. React Query's `isFetchedAfterMount` turns true after a
// failed read too, so a screen that decides on it decides on the cached answer; this counts the
// answers the cache stored instead (`dataUpdateCount`), which only a read that succeeded raises.
// A screen draws its data once this is true, and its retry state when the read failed before it
// (`failedSinceMount`).
//
// T086 (the note under it): B31 wrote two of these, and every screen now uses this one. The other
// (`teacher/read-since-mount.ts`, gone) let the last read decide alone, so a read that failed after a
// good one took the good answer away: on a payment screen, which reads again while it is open, that
// would put the retry state in place of a payment under way. Here an answer read since the screen
// opened stays, and the next answer replaces it.
import { hashKey, type QueryKey, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

/**
 * True once the query under `queryKey` has stored an answer since the calling screen mounted, or
 * since the key changed (a list's search): each key has a count of its own.
 */
export function useAnsweredSinceMount(
  result: { readonly dataUpdatedAt: number },
  queryKey: QueryKey,
): boolean {
  const queries = useQueryClient();
  const key = hashKey(queryKey);
  const answers = queries.getQueryState(queryKey)?.dataUpdateCount ?? 0;
  const [opened, setOpened] = useState({ key, answers });
  if (opened.key !== key) {
    setOpened({ key, answers });
    return false;
  }
  // `dataUpdatedAt` is read so that an answer equal to the cached one still draws the screen
  // again (the result's tracked properties).
  return result.dataUpdatedAt > 0 && answers > opened.answers;
}

/**
 * True when the read the screen made on opening failed and none has answered since, whatever an
 * earlier visit cached: the retry state. A failure cached before it opened is not its own.
 */
export function failedSinceMount(
  result: { readonly isError: boolean; readonly isFetchedAfterMount: boolean },
  answered: boolean,
): boolean {
  // `isFetchedAfterMount` is read first, so that the first answer draws the screen again even when it
  // equals the cached one and its time (the result's tracked properties).
  return result.isFetchedAfterMount && result.isError && !answered;
}
