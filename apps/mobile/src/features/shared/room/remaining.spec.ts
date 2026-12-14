// 004:T093 (SRS DEC-144; FR-SESS-21 as amended; 004 FR-517): the room's top line, from the session's
// scheduled end and `room_end_warning_minutes`: «متبقي {n} دقيقة», the minutes rounded up, until the
// last `room_end_warning_minutes`, then «تنتهي الحلقة بعد {m:ss}»: the warning at 5:00 before the end
// and not at 5:01; none while the setting is unread; 0 is no warning. Read through `secondsUntil`
// (R-TIME-1), drawn again every second.
import { addSeconds } from '@ijazah/time';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';

import { remainingLineAt, useRemaining } from './remaining';

const END = '2026-12-12T16:45:00.000Z';
const before = (seconds: number) => new Date(addSeconds(new Date(END), -seconds));

describe('remainingLineAt (004:T093)', () => {
  it('is the warning at 5:00 before the end, with its seconds', () => {
    expect(remainingLineAt(END, before(300), 5)).toEqual({ kind: 'warning', seconds: 300 });
    expect(remainingLineAt(END, before(299), 5)).toEqual({ kind: 'warning', seconds: 299 });
  });

  it('is not the warning at 5:01 before the end: the minutes, rounded up', () => {
    expect(remainingLineAt(END, before(301), 5)).toEqual({ kind: 'minutes', minutes: 6 });
    expect(remainingLineAt(END, before(32 * 60), 5)).toEqual({ kind: 'minutes', minutes: 32 });
  });

  it('never warns while the setting is unread, or at 0', () => {
    expect(remainingLineAt(END, before(60), undefined)).toEqual({ kind: 'minutes', minutes: 1 });
    expect(remainingLineAt(END, before(60), 0)).toEqual({ kind: 'minutes', minutes: 1 });
  });

  it('stops at 0:00 at the end and after it', () => {
    expect(remainingLineAt(END, before(0), 5)).toEqual({ kind: 'warning', seconds: 0 });
    expect(remainingLineAt(END, before(-30), 5)).toEqual({ kind: 'warning', seconds: 0 });
  });
});

describe('useRemaining (004:T093)', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: before(302) });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('turns into the warning when the clock reaches 5:00 before the end', async () => {
    const { result } = await renderHook(() => useRemaining(END, 5));
    expect(result.current).toEqual({ kind: 'minutes', minutes: 6 });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(2_000);
    });
    expect(result.current).toEqual({ kind: 'warning', seconds: 300 });
  });

  it('is nothing before the session is read', async () => {
    const { result } = await renderHook(() => useRemaining(undefined, 5));
    expect(result.current).toBeUndefined();
  });
});
