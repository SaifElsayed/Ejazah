// 002:T285 (SRS DEC-190; FR-135 as amended; frame 4): the open device's question about a sign-in on
// another: what it says, with the countdown or, in a lesson, that nothing happens unless allowed; its two
// answers; and that it leaves by itself when the request ends, or when it was answered elsewhere.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { renderIn, styleOf, unmarked } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { SIGN_IN_REQUEST_QUERY_KEY } from '../../../lib/live-channel';
import { apiError, fakeApi } from '../__tests__/api-double';
import { SignInRequest } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const REQUEST = '0193a6f0-0000-7000-8000-0000000000b1';
const pending = () => mockApi.api.auth.signInRequest.pending.query;
const answer = () => mockApi.api.auth.signInRequest.answer.mutate;
const asked = (secondsLeft: number, inLesson = false) => ({
  request: { requestId: REQUEST, secondsLeft, inLesson },
});
const said = (direction: 'rtl' | 'ltr', key: MessageKey, values?: MessageValues) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);

let queries = new QueryClient();
const drawn = (direction: 'rtl' | 'ltr' = 'rtl') =>
  renderIn(
    direction,
    <QueryClientProvider client={queries}>
      <SignInRequest />
    </QueryClientProvider>,
  );
const title = (direction: 'rtl' | 'ltr' = 'rtl') => said(direction, 'account.signInRequest.title');
const secondsLater = (count: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(count * 1_000);
  });

beforeEach(() => {
  jest.useFakeTimers({ advanceTimers: true });
  mockApi = fakeApi();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  queries.clear();
  jest.useRealTimers();
});

describe('the question about a sign-in on another device (002:T285)', () => {
  it('shows nothing while nobody asks', async () => {
    await drawn();
    await waitFor(() => expect(pending()).toHaveBeenCalledWith({}));
    expect(screen.queryByText(title())).toBeNull();
  });

  it.each(['rtl', 'ltr'] as const)(
    'says what allowing does and what no answer does, the time strong, with no ✕ (%s)',
    async (direction) => {
      pending().mockResolvedValue(asked(45));
      await drawn(direction);
      expect(await screen.findByText(title(direction))).toBeTruthy();
      expect(screen.getByText(said(direction, 'account.signInRequest.lede'))).toBeTruthy();
      const time = screen.getByText(
        said(direction, 'account.signInRequest.seconds', { count: 45 }),
      );
      expect(styleOf(time)['fontWeight']).toBe('700');
      const buttons = screen
        .getAllByRole('button')
        .map((button) => unmarked(String(button.props['accessibilityLabel'])));
      expect(buttons).toEqual([
        unmarked(said(direction, 'account.signInRequest.allow')),
        unmarked(said(direction, 'account.signInRequest.refuse')),
      ]);
    },
  );

  it('counts down, and leaves when the time ends', async () => {
    pending().mockResolvedValue(asked(5));
    await drawn();
    await screen.findByText(title());
    await secondsLater(2);
    expect(
      screen.getByText(said('rtl', 'account.signInRequest.seconds', { count: 3 })),
    ).toBeTruthy();
    await secondsLater(3);
    expect(screen.queryByText(title())).toBeNull();
    expect(answer()).not.toHaveBeenCalled();
  });

  it('in a lesson, says nobody leaves it unless it is allowed, and names no time', async () => {
    pending().mockResolvedValue(asked(45, true));
    await drawn();
    expect(await screen.findByText(said('rtl', 'account.signInRequest.inLesson'))).toBeTruthy();
    expect(
      screen.queryByText(said('rtl', 'account.signInRequest.seconds', { count: 45 })),
    ).toBeNull();
  });

  it.each([
    ['allow', 'account.signInRequest.allow', true],
    ['refuse', 'account.signInRequest.refuse', false],
  ] as const)('answers %s, once, and leaves', async (_answer, key, allow) => {
    pending().mockResolvedValue(asked(45));
    await drawn();
    await fireEvent.press(await screen.findByRole('button', { name: said('rtl', key) }));
    await waitFor(() => expect(screen.queryByText(title())).toBeNull());
    expect(answer().mock.calls).toEqual([[{ requestId: REQUEST, allow }]]);
  });

  it('stays and says so when the answer could not be sent', async () => {
    pending().mockResolvedValue(asked(45));
    answer().mockRejectedValueOnce(apiError('INTERNAL'));
    await drawn();
    await fireEvent.press(
      await screen.findByRole('button', { name: said('rtl', 'account.signInRequest.refuse') }),
    );
    expect(await screen.findByText(said('rtl', 'common.state.actionError'))).toBeTruthy();
    expect(screen.getByText(title())).toBeTruthy();
  });

  it('leaves once another open device answered, or the other phone cancelled', async () => {
    pending().mockResolvedValue(asked(45));
    await drawn();
    await screen.findByText(title());
    pending().mockResolvedValue({ request: null });
    await act(async () => {
      await queries.invalidateQueries({ queryKey: SIGN_IN_REQUEST_QUERY_KEY });
    });
    await waitFor(() => expect(screen.queryByText(title())).toBeNull());
  });

  it('asks again for a later sign-in, after one was answered', async () => {
    pending().mockResolvedValue(asked(45));
    await drawn();
    await fireEvent.press(
      await screen.findByRole('button', { name: said('rtl', 'account.signInRequest.refuse') }),
    );
    await waitFor(() => expect(screen.queryByText(title())).toBeNull());
    pending().mockResolvedValue({
      request: { ...asked(45).request, requestId: '0193a6f0-0000-7000-8000-0000000000b2' },
    });
    await act(async () => {
      await queries.invalidateQueries({ queryKey: SIGN_IN_REQUEST_QUERY_KEY });
    });
    expect(await screen.findByText(title())).toBeTruthy();
  });
});
