// T073 (FR-176): the home's summary and the signed-in administrator, through TanStack Query (research
// R-113). The summary is one `home.read` shared with the queues' counts and the sidebar (one cache
// key), the administrator one `auth.read` kept for the session.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useAdmin } from '../../lib/admin-context';

/** Read again by the pricing acts: the home counts the exchange rates (006:T065); by every queue's
 *  acts too, whose counts the side list shows (L7-4 of the third review). */
export const HOME = ['home', 'summary'] as const;
const FRESH_MS = 30_000;
/** How often the side list's counts are read again while the panel is used (L7-4). */
export const HOME_REREAD_MS = 5 * 60_000;
/** What says somebody is at the panel. */
const USED = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;

export function useHomeSummary() {
  const { client } = useAdmin();
  return useQuery({
    queryKey: HOME,
    queryFn: () => client.api.home.summary.query(),
    staleTime: FRESH_MS,
  });
}

/**
 * L7-4: reads the counts again every `HOME_REREAD_MS` while the tab is seen and the panel was used
 * since the last time. An unattended panel sends nothing: a request restarts the server's idle limit
 * (`admin_session_idle_minutes`), so a read on a timer alone would keep it signed in.
 */
export function useHomeReread(): void {
  const queries = useQueryClient();
  useEffect(() => {
    let used = false;
    const use = () => {
      used = true;
    };
    const timer = setInterval(() => {
      if (!used || document.visibilityState === 'hidden') return;
      used = false;
      void queries.invalidateQueries({ queryKey: HOME });
    }, HOME_REREAD_MS);
    for (const event of USED) window.addEventListener(event, use, { passive: true });
    return () => {
      clearInterval(timer);
      for (const event of USED) window.removeEventListener(event, use);
    };
  }, [queries]);
}

export function useMe() {
  const { client } = useAdmin();
  return useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => client.api.auth.me.query(),
    staleTime: Infinity,
  });
}
