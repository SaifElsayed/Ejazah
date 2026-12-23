// 002:T267 (PR #185 r1 m9): a quick second press on a row opens its page once.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (href: unknown) => mockPush(href) } }));

// The suite's set-up replaces the module for every other spec.
const { openPage } = jest.requireActual<typeof import('./navigate')>('./navigate');

const enrollment = (id: string) => ({
  pathname: '/(student)/enrollments/[id]' as const,
  params: { id },
});

let now = Date.now();
beforeEach(() => {
  // Each case starts an hour after the one before, past any press of its.
  now += 3_600_000;
  jest.useFakeTimers({ now });
  mockPush.mockClear();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('openPage', () => {
  it('opens the page of a double press once', () => {
    openPage(enrollment('a'));
    jest.advanceTimersByTime(250);
    openPage(enrollment('a'));
    expect(mockPush.mock.calls).toEqual([[enrollment('a')]]);
  });

  it('opens another page at once, and the same one again after a moment', () => {
    openPage(enrollment('a'));
    openPage(enrollment('b'));
    openPage('/terms');
    expect(mockPush).toHaveBeenCalledTimes(3);
    jest.advanceTimersByTime(1_000);
    openPage('/terms');
    expect(mockPush).toHaveBeenCalledTimes(4);
  });
});
