// 002:T280: pulling a page down reads what is on the screen again, under the platform's circle, and
// only on the pages that say so.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { RefreshControl, type RefreshControlProps, Text } from 'react-native';

import { renderIn } from '../../../design/primitives/__tests__/harness';
import { StackScreen, TabScreen } from '.';

const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
afterEach(async () => {
  await act(() => onlineManager.setOnline(true));
  queries.clear();
});

/** The test preset's control draws nothing of its props and keeps the last one drawn. */
const drawn = RefreshControl as unknown as {
  latestRef: { readonly props: RefreshControlProps } | null;
};
beforeEach(() => {
  drawn.latestRef = null;
});
const turning = () => drawn.latestRef?.props.refreshing;
const pullDown = () => act(() => drawn.latestRef?.props.onRefresh?.());

/** A read answered when `answer` is called, on the page `frame` draws. */
async function page(frame: (body: ReactElement) => ReactElement) {
  const waiting: (() => void)[] = [];
  const queryFn = jest.fn(
    () => new Promise<string>((resolve) => waiting.push(() => resolve('answer'))),
  );
  function Body() {
    return <Text>{useQuery({ queryKey: ['page'], queryFn }).data ?? 'waiting'}</Text>;
  }
  await renderIn(
    'rtl',
    <QueryClientProvider client={queries}>{frame(<Body />)}</QueryClientProvider>,
  );
  const answer = () => act(async () => waiting.splice(0).forEach((done) => done()));
  await answer();
  return { queryFn, answer };
}

describe('PullDown', () => {
  it.each([
    [
      'a tab root',
      (body: ReactElement) => (
        <TabScreen pull header={null}>
          {body}
        </TabScreen>
      ),
    ],
    [
      'a pushed page',
      (body: ReactElement) => (
        <StackScreen pull header={null}>
          {body}
        </StackScreen>
      ),
    ],
  ])('%s: reads the page again, turning until it has answered', async (_name, frame) => {
    const { queryFn, answer } = await page(frame);
    expect(turning()).toBe(false);
    await pullDown();
    expect(turning()).toBe(true);
    expect(queryFn).toHaveBeenCalledTimes(2);
    await answer();
    expect(turning()).toBe(false);
  });

  it('stops turning when a read fails', async () => {
    const { queryFn } = await page((body) => (
      <TabScreen pull header={null}>
        {body}
      </TabScreen>
    ));
    queryFn.mockRejectedValueOnce(new Error('the server is away'));
    await pullDown();
    expect(queryFn).toHaveBeenCalledTimes(2);
    expect(turning()).toBe(false);
  });

  it('never turns with no connection, and the read it waits for comes with the connection', async () => {
    const { queryFn, answer } = await page((body) => (
      <TabScreen pull header={null}>
        {body}
      </TabScreen>
    ));
    await act(() => onlineManager.setOnline(false));
    await pullDown();
    expect(turning()).toBe(false);
    expect(queryFn).toHaveBeenCalledTimes(1);
    await act(() => onlineManager.setOnline(true));
    expect(queryFn).toHaveBeenCalledTimes(2);
    await answer();
    expect(turning()).toBe(false);
  });

  it('a page that does not ask for it has none', async () => {
    await page((body) => <StackScreen header={null}>{body}</StackScreen>);
    expect(drawn.latestRef).toBeNull();
  });
});
