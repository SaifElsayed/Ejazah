// L7-4 of the third review: the side list's counts come from the one `home.summary` read, so every act
// on a queue marks it stale (a count stayed until the panel was reloaded), and a panel left open reads
// it again every few minutes while the tab is seen and used. An unattended panel sends nothing: a
// request would restart the server's idle limit and keep it signed in.
import { piasters } from '@ijazah/money';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminProvider } from '../../lib/admin-context';
import type { AdminClient } from '../../lib/client';
import { createSessionStore } from '../../lib/session';
import { useCasesRefresh } from '../cases/queries';
import { useResolve as useResolveDispute, useRevise } from '../disputes/queries';
import { useGenderActions } from '../gender/queries';
import { useRecordOutage } from '../outages/queries';
import { useAddExcused, useCancelExcused, useMarkPaid, useUnmarkPaid } from '../payouts/queries';
import { useProgrammeActions } from '../programmes/queries';
import { useReportActions } from '../reports/queries';
import { useRereadReview } from '../review/queries';
import { useRereadMonitor } from '../sessions/queries';
import { useRereadUsers } from '../users/queries';
import { HOME, HOME_REREAD_MS, useHomeReread } from './queries';

const ID = '0193a6f0-0000-7000-8000-000000000001';

/** A client that answers every procedure, and a cache holding a fresh home summary. */
function world() {
  const call = async () => ({});
  const api: unknown = new Proxy(() => undefined, {
    get: (target, key) =>
      key === 'then' ? undefined : key === 'mutate' ? call : key === 'query' ? call : api,
  });
  // Kept for as long as the case runs: the default would drop it at the very minute of the wait.
  const queries = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, gcTime: Infinity } },
  });
  queries.setQueryData(HOME, { waiting: {} });
  const client: AdminClient = {
    api: api as AdminClient['api'],
    untyped: {} as AdminClient['untyped'],
    signOut: async () => undefined,
  };
  const sessions = createSessionStore(() => window.sessionStorage);
  const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <QueryClientProvider client={queries}>
      <AdminProvider services={{ client, sessions }}>{children}</AdminProvider>
    </QueryClientProvider>
  );
  const stale = () => queries.getQueryState(HOME)?.isInvalidated;
  return { queries, wrapper, stale };
}

type Act = () => unknown;
/** Each act that adds to a count of the side list or takes from it, as its page's hook runs it. */
const ACTS: readonly (readonly [string, () => Act])[] = [
  ['a case closed, or a complaint decided', useCasesRefresh],
  [
    'a dispute ruled',
    () => {
      const { mutateAsync } = useResolveDispute();
      return () => mutateAsync({} as never);
    },
  ],
  [
    'a ruling revised',
    () => {
      const { mutateAsync } = useRevise(ID, 'key');
      return () => mutateAsync({} as never);
    },
  ],
  ['a lesson’s review settled', useRereadReview],
  [
    'a report resolved',
    () => {
      const { resolve } = useReportActions();
      return () => resolve(ID, 'dismissed', 'x', 'key');
    },
  ],
  [
    'a gender flag raised',
    () => {
      const { raise } = useGenderActions();
      return () => raise(ID, 'x', undefined, 'key');
    },
  ],
  [
    'a programme’s request decided',
    () => {
      const { decide } = useProgrammeActions();
      return () => decide({} as never);
    },
  ],
  [
    'a release marked paid',
    () => {
      const { mutateAsync } = useMarkPaid({ releaseId: ID, amount_piasters: piasters(1) }, 'key');
      return () => mutateAsync();
    },
  ],
  [
    'a release unmarked',
    () => {
      const { mutateAsync } = useUnmarkPaid(ID, 'key');
      return () => mutateAsync('x');
    },
  ],
  [
    'an excused release added',
    () => {
      const { mutateAsync } = useAddExcused(ID, 'key');
      return () => mutateAsync({} as never);
    },
  ],
  [
    'an excused release cancelled',
    () => {
      const { mutateAsync } = useCancelExcused(ID, 'key');
      return () => mutateAsync('x');
    },
  ],
  ['an act on /sessions', useRereadMonitor],
  ['an act on a user’s record', useRereadUsers],
  [
    'an outage recorded',
    () => {
      const { mutateAsync } = useRecordOutage();
      return () => mutateAsync({} as never);
    },
  ],
];

describe('the side list’s counts after an act (L7-4)', () => {
  it.each(ACTS)('%s reads the counts again', async (_act, useAct) => {
    const { wrapper, stale } = world();
    const { result } = renderHook(useAct, { wrapper });
    expect(stale()).toBe(false);
    await act(async () => {
      await result.current();
    });
    expect(stale()).toBe(true);
  });
});

describe('the side list’s counts on a panel left open (L7-4)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const pass = () => vi.advanceTimersByTime(HOME_REREAD_MS);

  it('reads them again after the wait where the panel was used', () => {
    const { wrapper, stale } = world();
    renderHook(() => useHomeReread(), { wrapper });
    window.dispatchEvent(new Event('pointermove'));
    vi.advanceTimersByTime(HOME_REREAD_MS - 1);
    expect(stale()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(stale()).toBe(true);
  });

  it('sends nothing for a panel nobody touches, or one touched before the last read only', () => {
    const { queries, wrapper, stale } = world();
    renderHook(() => useHomeReread(), { wrapper });
    pass();
    expect(stale()).toBe(false);
    window.dispatchEvent(new Event('keydown'));
    pass();
    expect(stale()).toBe(true);
    queries.setQueryData(HOME, { waiting: {} });
    pass();
    expect(stale()).toBe(false);
  });

  it('waits while the tab is hidden, and reads once it is seen again', () => {
    const { wrapper, stale } = world();
    renderHook(() => useHomeReread(), { wrapper });
    window.dispatchEvent(new Event('pointerdown'));
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    pass();
    expect(stale()).toBe(false);
    visibility.mockReturnValue('visible');
    pass();
    expect(stale()).toBe(true);
  });

  it('stops with the page', () => {
    const { wrapper, stale } = world();
    const { unmount } = renderHook(() => useHomeReread(), { wrapper });
    window.dispatchEvent(new Event('pointermove'));
    unmount();
    pass();
    expect(stale()).toBe(false);
  });
});
