// T086 (the owner's decision of 2026-12-08, the note under T086): what a screen decides on is only
// what it read since it opened (`fresh.ts`). React Query sets `isFetchedAfterMount` after a failed read
// too, so the answer an earlier visit cached is never taken for this one's. A key that changes while
// the screen is open (a search) is counted from when it changed.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { failedSinceMount, useAnsweredSinceMount } from './fresh';

let queries: QueryClient;
let reads: Record<string, () => Promise<string>>;

beforeEach(() => {
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  reads = {};
});
afterEach(() => queries.clear());

const wrapper = ({ children }: { readonly children: ReactNode }) => (
  <QueryClientProvider client={queries}>{children}</QueryClientProvider>
);

const answers = (value: string) => () => Promise.resolve(value);
const fails = () => Promise.reject(new Error('the read failed'));
const onTheWay = () => new Promise<string>(() => undefined);

/** A screen reading `of`, and what it may decide on. */
function useScreen({ of }: { readonly of: string }) {
  const query = useQuery({ queryKey: [of], queryFn: () => (reads[of] ?? onTheWay)() });
  const answered = useAnsweredSinceMount(query, [of]);
  return { answered, failed: failedSinceMount(query, answered), data: query.data };
}

const open = (of: string) => renderHook(useScreen, { wrapper, initialProps: { of } });

const WAITING = { answered: false, failed: false };
const FAILED = { answered: false, failed: true };
const READ = { answered: true, failed: false };

describe('what a screen read since it opened (T086)', () => {
  it('waits while the read made on opening has not come back, whatever is cached', async () => {
    queries.setQueryData(['a'], 'earlier');
    const { result } = await open('a');
    expect(result.current).toEqual({ ...WAITING, data: 'earlier' });
  });

  it('failed when the read made on opening failed, though an earlier answer is cached', async () => {
    queries.setQueryData(['a'], 'earlier');
    reads['a'] = fails;
    const { result } = await open('a');
    await waitFor(() => expect(result.current).toEqual({ ...FAILED, data: 'earlier' }));
  });

  it('keeps waiting on an error cached before it opened while its own read is on the way', async () => {
    queries.setQueryData(['a'], 'earlier');
    await queries.prefetchQuery({ queryKey: ['a'], queryFn: fails, retry: false });
    expect(queries.getQueryState(['a'])?.status).toBe('error');
    const { result } = await open('a');
    expect(result.current).toEqual({ ...WAITING, data: 'earlier' });
  });

  it('decides on an answer read since it opened, equal to the cached one or not', async () => {
    queries.setQueryData(['a'], 'earlier');
    reads['a'] = answers('earlier');
    const { result } = await open('a');
    await waitFor(() => expect(result.current).toEqual({ ...READ, data: 'earlier' }));
  });

  it('decides on one equal to the cached one and stored in the same millisecond', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    try {
      queries.setQueryData(['a'], 'earlier');
      reads['a'] = answers('earlier');
      const { result } = await open('a');
      await waitFor(() => expect(result.current).toEqual({ ...READ, data: 'earlier' }));
    } finally {
      clock.mockRestore();
    }
  });

  it('keeps that answer when a later read fails', async () => {
    reads['a'] = answers('now');
    const { result } = await open('a');
    await waitFor(() => expect(result.current).toEqual({ ...READ, data: 'now' }));
    reads['a'] = fails;
    await act(async () => {
      await queries.refetchQueries({ queryKey: ['a'] });
      // React Query draws its result on the next timer.
      await new Promise((drawn) => setTimeout(drawn, 0));
    });
    expect(queries.getQueryState(['a'])?.status).toBe('error');
    expect(result.current).toEqual({ ...READ, data: 'now' });
  });
});

describe('a key that changes while the screen is open (T086)', () => {
  it('decides on the new key’s first answer, though the old one was read more often', async () => {
    queries.setQueryData(['a'], 'earlier');
    queries.setQueryData(['a'], 'earlier');
    reads = { a: answers('a now'), b: answers('b now') };
    const { result, rerender } = await open('a');
    await waitFor(() => expect(result.current).toEqual({ ...READ, data: 'a now' }));
    await rerender({ of: 'b' });
    await waitFor(() => expect(result.current).toEqual({ ...READ, data: 'b now' }));
  });

  it('does not decide on what the new key had cached before', async () => {
    queries.setQueryData(['b'], 'earlier');
    queries.setQueryData(['b'], 'earlier');
    reads['a'] = answers('a now');
    const { result, rerender } = await open('a');
    await waitFor(() => expect(result.current).toEqual({ ...READ, data: 'a now' }));
    await rerender({ of: 'b' });
    expect(result.current).toEqual({ ...WAITING, data: 'earlier' });
  });

  it('back on the first key, decides once it is read again', async () => {
    reads = { a: answers('a now'), b: answers('b now') };
    const { result, rerender } = await open('a');
    await waitFor(() => expect(result.current).toEqual({ ...READ, data: 'a now' }));
    await rerender({ of: 'b' });
    await waitFor(() => expect(result.current).toEqual({ ...READ, data: 'b now' }));
    reads['a'] = answers('a again');
    await rerender({ of: 'a' });
    await waitFor(() => expect(result.current).toEqual({ ...READ, data: 'a again' }));
  });
});
