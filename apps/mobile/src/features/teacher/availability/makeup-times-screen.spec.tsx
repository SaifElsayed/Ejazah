// 003:T132 (SRS DEC-111, FR-PROFILE-4 as amended; B-MK's conflict check §2.5, Q-7 (a), Q-11 (a);
// phones-day.md steps 1 to 5): the availability's «تعويض» tab (002:T245), beside the weekly
// times, in both languages. Each kept time listed (day, start, length), Saturday first; the line that
// the minimum is needed before package times; the warning while fewer than the minimum, gone once it
// is met, and on home's empty day too, leading to the availability; add (day, start, 30/45/60) keyed;
// delete through a confirm sheet; a booked time's next date with no delete; the weekly «موعد» refused
// in its words while fewer, and `teacher.slots.create`'s `makeup_times_required` said in place; each
// refusal of the make-up times in its words.
// 003:T143 (the notes item 50غ (3); the owner's C4 (أ), 2026-12-13): at the minimum no delete is
// offered, since no time may be deleted there; above it each free time has its delete. The server's
// `makeup_times_minimum` refusal stays. Rule d: the cases that press a delete keep three times.
import type { MakeupTime, TeacherSlot } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, wordsOf } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import {
  formatCalendarDay,
  formatCalendarWeekdayDate,
  formatWallClock,
  formatWeekday,
} from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { TeacherHomeEmpty } from '../home/screens/TeacherHomeEmpty';
import { Availability } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    navigate: (route: unknown) => mockNavigate(route),
  },
}));

let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `makeup-key-${++mockKey}` }));

const ZONE = 'Africa/Cairo';

function makeupTime(
  id: string,
  dayOfWeek: number,
  startTimeLocal: string,
  durationMinutes: 30 | 45 | 60,
  nextBooked: string | null = null,
): MakeupTime {
  return {
    id: `0193a6f0-0000-7000-8000-0000000002${id}`,
    dayOfWeek,
    startTimeLocal,
    durationMinutes,
    timezone: ZONE,
    nextBooked,
  };
}

// The conflict check's example: times Wed 20:00 and Sat 16:00; Sat 16:00 booked on Sat 12/5.
const WED20 = makeupTime('01', 3, '20:00', 45);
const SAT16 = makeupTime('02', 6, '16:00', 60, '2026-12-05');
const SUN18 = makeupTime('03', 0, '18:00', 30);

const SAT_FREE: TeacherSlot = {
  id: '0193a6f0-0000-7000-8000-000000000302',
  dayOfWeek: 6,
  startTimeLocal: '11:00',
  durationMinutes: 60,
  timezone: ZONE,
  isActive: true,
  state: 'free',
};

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);
const day = (direction: Direction, dayOfWeek: number) =>
  formatWeekday(dayOfWeek, localeOf(direction));
const time = (direction: Direction, start: string) => formatWallClock(start, localeOf(direction));
const line = (direction: Direction, of: MakeupTime) =>
  said(direction, 'common.format.weekdayTime', {
    weekday: day(direction, of.dayOfWeek),
    time: time(direction, of.startTimeLocal),
  });
/** 002:T245: the make-up times are under the second tab, «تعويض». */
const openTab = async (direction: Direction) =>
  fireEvent.press(await screen.findByText(said(direction, 'teacher.availability.tabs.makeup')));
/** «موعد», then «تعويض» for the kind. */
async function openNew(direction: Direction) {
  await openTab(direction);
  await fireEvent.press(
    screen.getByRole('button', { name: said(direction, 'teacher.availability.addSlot') }),
  );
  expect(await screen.findByText(said(direction, 'teacher.availability.editor.kind'))).toBeTruthy();
}
/** The sheet's day and start, each a row that opens its choices. */
async function pickTime(direction: Direction, dayOfWeek: number, start: string) {
  await fireEvent.press(screen.getByText(said(direction, 'teacher.availability.editor.day')));
  await fireEvent.press(await screen.findByText(day(direction, dayOfWeek)));
  await fireEvent.press(screen.getByText(said(direction, 'teacher.availability.editor.starts')));
  await fireEvent.press(await screen.findByText(time(direction, start)));
}
const deleteName = (direction: Direction, of: MakeupTime) =>
  said(direction, 'teacher.makeupTimes.a11y.delete', {
    day: day(direction, of.dayOfWeek),
    time: time(direction, of.startTimeLocal),
  });

let queries: QueryClient;
const withQueries = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);

function listed(slots: readonly TeacherSlot[]) {
  mockApi.api.teacher.slots.list.query.mockResolvedValue({
    published: true,
    timezone: ZONE,
    slots,
  });
}

function kept(times: readonly MakeupTime[], minimum = 2) {
  mockApi.api.teacher.makeupTimes.list.query.mockResolvedValue({
    times,
    minimum,
    published: true,
  });
}

beforeEach(() => {
  mockApi = fakeApi();
  mockKey = 0;
  mockNavigate.mockReset();
  onlineManager.setOnline(true);
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe('The make-up times', () => {
  it('lists each kept time under its own tab, Saturday first, with the line of the minimum', async () => {
    listed([SAT_FREE]);
    kept([WED20, SAT16, SUN18]);
    await inBothDirections(
      withQueries(() => <Availability />),
      async (rendered, direction) => {
        await openTab(direction);
        for (const of of [WED20, SAT16, SUN18])
          expect(screen.getByText(line(direction, of))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.makeupTimes.line', { count: 2 })),
        ).toBeTruthy();
        const drawn = wordsOf(rendered);
        const at = (text: string) => drawn.indexOf(text);
        // Saturday, Sunday, Wednesday; no weekly time under this tab.
        expect(at(line(direction, SAT16))).toBeLessThan(at(line(direction, SUN18)));
        expect(at(line(direction, SUN18))).toBeLessThan(at(line(direction, WED20)));
        const weekly = said(direction, 'teacher.availability.slot', {
          time: time(direction, SAT_FREE.startTimeLocal),
          minutes: SAT_FREE.durationMinutes,
        });
        expect(at(weekly)).toBe(-1);
      },
    );
  });

  it('offers no delete at the minimum: two times, none; three, each free one (003:T143)', async () => {
    listed([SAT_FREE]);
    for (const direction of ['rtl', 'ltr'] as const) {
      kept([WED20, SUN18]);
      queries.clear();
      await renderIn(direction, withQueries(() => <Availability />)());
      await openTab(direction);
      expect(await screen.findByText(line(direction, WED20))).toBeTruthy();
      expect(screen.getByText(line(direction, SUN18))).toBeTruthy();
      expect(screen.queryByRole('button', { name: deleteName(direction, WED20) })).toBeNull();
      expect(screen.queryByRole('button', { name: deleteName(direction, SUN18) })).toBeNull();
      await screen.unmount();

      kept([WED20, SAT16, SUN18]);
      queries.clear();
      await renderIn(direction, withQueries(() => <Availability />)());
      await openTab(direction);
      expect(await screen.findByText(line(direction, WED20))).toBeTruthy();
      expect(screen.getByRole('button', { name: deleteName(direction, WED20) })).toBeTruthy();
      expect(screen.getByRole('button', { name: deleteName(direction, SUN18) })).toBeTruthy();
      expect(screen.queryByRole('button', { name: deleteName(direction, SAT16) })).toBeNull();
      await screen.unmount();
    }
  });

  it('offers no delete at a minimum the server reads as three, with three kept', async () => {
    listed([SAT_FREE]);
    kept([WED20, SAT16, SUN18], 3);
    await renderIn('rtl', withQueries(() => <Availability />)());
    await openTab('rtl');
    expect(await screen.findByText(line('rtl', WED20))).toBeTruthy();
    expect(screen.queryByRole('button', { name: deleteName('rtl', WED20) })).toBeNull();
    expect(screen.queryByRole('button', { name: deleteName('rtl', SUN18) })).toBeNull();
  });

  it('shows a booked time with its next booked date and offers no delete on it', async () => {
    listed([SAT_FREE]);
    kept([WED20, SAT16, SUN18]);
    await inBothDirections(
      withQueries(() => <Availability />),
      async (_rendered, direction) => {
        await openTab(direction);
        expect(await screen.findByText(line(direction, SAT16))).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'teacher.makeupTimes.bookedOn', {
              date: formatCalendarDay('2026-12-05', localeOf(direction)),
            }),
          ),
        ).toBeTruthy();
        expect(screen.queryByRole('button', { name: deleteName(direction, SAT16) })).toBeNull();
        expect(screen.getByRole('button', { name: deleteName(direction, WED20) })).toBeTruthy();
      },
    );
  });

  it('warns a new teacher over the empty week, and says there is none under their tab', async () => {
    listed([]);
    kept([]);
    await inBothDirections(
      withQueries(() => <Availability />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.makeupTimes.warning', { count: 2 })),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.availability.empty.title'))).toBeTruthy();
        await openTab(direction);
        expect(
          screen.getByText(said(direction, 'teacher.makeupTimes.warning', { count: 2 })),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.makeupTimes.empty'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.makeupTimes.line', { count: 2 })),
        ).toBeTruthy();
        expect(screen.queryByText(said(direction, 'teacher.availability.empty.title'))).toBeNull();
      },
    );
  });

  it('warns only while fewer than the minimum are kept', async () => {
    for (const [times, minimum, missing] of [
      [[WED20], 2, 1],
      [[WED20, SAT16], 2, 0],
      [[WED20, SAT16, SUN18], 2, 0],
      [[WED20, SAT16], 3, 1],
    ] as const) {
      listed([SAT_FREE]);
      kept(times, minimum);
      await renderIn('rtl', withQueries(() => <Availability />)());
      await openTab('rtl');
      expect(await screen.findByText(line('rtl', WED20))).toBeTruthy();
      const warning = ar('teacher.makeupTimes.warning', { count: missing });
      if (missing === 0) {
        expect(screen.queryByText(warning)).toBeNull();
        expect(screen.queryByText(ar('teacher.makeupTimes.warning', { count: 0 }))).toBeNull();
      } else expect(screen.getByText(warning)).toBeTruthy();
      await screen.unmount();
      queries.clear();
    }
  });

  it('adds a make-up time of a day, a start and 45 minutes, keyed, then reads the times again', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      mockApi = fakeApi();
      mockKey = 0;
      queries.clear();
      listed([]);
      kept([]);
      await renderIn(direction, withQueries(() => <Availability />)());
      await openNew(direction);
      const save = () =>
        screen.getByRole('button', { name: said(direction, 'teacher.availability.editor.add') });
      expect(save().props['accessibilityState']).toMatchObject({ disabled: true });
      await pickTime(direction, 3, '20:00');
      for (const minutes of [30, 45, 60]) {
        expect(
          screen.getByRole('radio', {
            name: said(direction, 'teacher.availability.editor.durationOption', { minutes }),
          }),
        ).toBeTruthy();
      }
      await fireEvent.press(
        screen.getByRole('radio', {
          name: said(direction, 'teacher.availability.editor.durationOption', { minutes: 45 }),
        }),
      );
      mockApi.api.teacher.makeupTimes.create.mutate.mockResolvedValue(WED20);
      kept([WED20]);
      await fireEvent.press(save());
      await waitFor(() =>
        expect(mockApi.api.teacher.makeupTimes.create.mutate).toHaveBeenCalledWith({
          dayOfWeek: 3,
          startTimeLocal: '20:00',
          durationMinutes: 45,
          idempotencyKey: 'makeup-key-1',
        }),
      );
      expect(await screen.findByText(line(direction, WED20))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'teacher.availability.editor.kind'))).toBeNull();
      expect(mockApi.api.teacher.makeupTimes.list.query).toHaveBeenCalledTimes(2);
      expect(mockApi.api.teacher.slots.create.mutate).not.toHaveBeenCalled();
      await screen.unmount();
    }
  });

  it('says SLOT_OVERLAP on an add in its words and keeps the editor open', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      queries.clear();
      listed([SAT_FREE]);
      kept([]);
      mockApi.api.teacher.makeupTimes.create.mutate.mockRejectedValue(apiError('SLOT_OVERLAP'));
      await renderIn(direction, withQueries(() => <Availability />)());
      await openNew(direction);
      await pickTime(direction, 6, '11:00');
      await fireEvent.press(
        screen.getByRole('radio', {
          name: said(direction, 'teacher.availability.editor.durationOption', { minutes: 30 }),
        }),
      );
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'teacher.availability.editor.add') }),
      );
      expect(
        await screen.findByText(said(direction, 'teacher.makeupTimes.editor.error.overlap')),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'teacher.availability.editor.kind'))).toBeTruthy();
      await screen.unmount();
    }
  });

  it('deletes a free time through the confirm sheet; cancel sends nothing', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      mockApi = fakeApi();
      queries.clear();
      listed([SAT_FREE]);
      kept([WED20, SAT16, SUN18]);
      mockApi.api.teacher.makeupTimes.delete.mutate.mockResolvedValue({});
      await renderIn(direction, withQueries(() => <Availability />)());
      await openTab(direction);
      const title = said(direction, 'teacher.makeupTimes.deleteSheet.title', {
        day: day(direction, 3),
        time: time(direction, '20:00'),
      });
      await fireEvent.press(
        await screen.findByRole('button', { name: deleteName(direction, WED20) }),
      );
      expect(await screen.findByRole('header', { name: title })).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'teacher.makeupTimes.deleteSheet.text')),
      ).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'common.action.cancel') }),
      );
      await waitFor(() => expect(screen.queryByText(title)).toBeNull());
      expect(mockApi.api.teacher.makeupTimes.delete.mutate).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByRole('button', { name: deleteName(direction, WED20) }));
      await screen.findByText(title);
      kept([SAT16, SUN18]);
      await fireEvent.press(
        screen.getByRole('button', {
          name: said(direction, 'teacher.makeupTimes.deleteSheet.confirm'),
        }),
      );
      await waitFor(() =>
        expect(mockApi.api.teacher.makeupTimes.delete.mutate).toHaveBeenCalledWith({
          id: WED20.id,
        }),
      );
      await waitFor(() => expect(screen.queryByText(line(direction, WED20))).toBeNull());
      expect(screen.queryByText(title)).toBeNull();
      await screen.unmount();
    }
  });

  it('says each refusal of a delete in its words, in the sheet, and reads the times again', async () => {
    const refusals = [
      [
        apiError('CONFLICT', [{ path: 'cause', code: 'makeup_time_booked' }]),
        'teacher.makeupTimes.refused.booked',
        undefined,
      ],
      [
        apiError('CONFLICT', [{ path: 'cause', code: 'makeup_times_minimum' }]),
        'teacher.makeupTimes.refused.minimum',
        { count: 2 },
      ],
      [apiError('NOT_FOUND'), 'teacher.makeupTimes.refused.notFound', undefined],
    ] as const;
    for (const direction of ['rtl', 'ltr'] as const) {
      for (const [refusal, words, values] of refusals) {
        mockApi = fakeApi();
        queries.clear();
        listed([SAT_FREE]);
        kept([WED20, SAT16, SUN18]);
        mockApi.api.teacher.makeupTimes.delete.mutate.mockRejectedValue(refusal);
        await renderIn(direction, withQueries(() => <Availability />)());
        await openTab(direction);
        await fireEvent.press(
          await screen.findByRole('button', { name: deleteName(direction, WED20) }),
        );
        await fireEvent.press(
          await screen.findByRole('button', {
            name: said(direction, 'teacher.makeupTimes.deleteSheet.confirm'),
          }),
        );
        expect(await screen.findByText(said(direction, words, values))).toBeTruthy();
        expect(mockApi.api.teacher.makeupTimes.list.query).toHaveBeenCalledTimes(2);
        await screen.unmount();
      }
    }
  });

  it('says any other failure of a delete as the generic one', async () => {
    listed([SAT_FREE]);
    kept([WED20, SAT16, SUN18]);
    mockApi.api.teacher.makeupTimes.delete.mutate.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', withQueries(() => <Availability />)());
    await openTab('rtl');
    await fireEvent.press(await screen.findByRole('button', { name: deleteName('rtl', WED20) }));
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.makeupTimes.deleteSheet.confirm') }),
    );
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
  });
});

describe('The weekly «موعد» and the minimum', () => {
  it('refuses a weekly add in its words while fewer than the minimum are kept, and sends nothing', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      for (const times of [[], [WED20]] as const) {
        mockApi = fakeApi();
        queries.clear();
        listed(times.length === 0 ? [] : [SAT_FREE]);
        kept(times);
        await renderIn(direction, withQueries(() => <Availability />)());
        await fireEvent.press(
          await screen.findByRole('button', {
            name: said(direction, 'teacher.availability.addSlot'),
          }),
        );
        expect(
          await screen.findByText(said(direction, 'teacher.makeupTimes.required.title')),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.makeupTimes.required.text'))).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'teacher.availability.editor.newTitle')),
        ).toBeNull();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'common.action.close') }),
        );
        await waitFor(() =>
          expect(
            screen.queryByText(said(direction, 'teacher.makeupTimes.required.title')),
          ).toBeNull(),
        );
        expect(mockApi.api.teacher.slots.create.mutate).not.toHaveBeenCalled();
        await screen.unmount();
      }
    }
  });

  it('opens the weekly editor once the minimum is kept', async () => {
    listed([SAT_FREE]);
    kept([WED20, SUN18]);
    await renderIn('ltr', withQueries(() => <Availability />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: said('ltr', 'teacher.availability.addSlot') }),
    );
    expect(
      await screen.findByText(said('ltr', 'teacher.availability.editor.newTitle')),
    ).toBeTruthy();
    expect(screen.queryByText(said('ltr', 'teacher.makeupTimes.required.title'))).toBeNull();
  });

  it('says makeup_times_required in place when the server refuses the weekly save, and reads the times again', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      mockApi = fakeApi();
      queries.clear();
      listed([SAT_FREE]);
      // The list read before another device deleted one: the server's count decides.
      kept([WED20, SUN18]);
      mockApi.api.teacher.slots.create.mutate.mockRejectedValue(
        apiError('CONFLICT', [{ path: 'cause', code: 'makeup_times_required' }]),
      );
      await renderIn(direction, withQueries(() => <Availability />)());
      await fireEvent.press(
        await screen.findByRole('button', {
          name: said(direction, 'teacher.availability.addSlot'),
        }),
      );
      expect(
        await screen.findByText(said(direction, 'teacher.availability.editor.kind')),
      ).toBeTruthy();
      await pickTime(direction, 1, '09:00');
      await fireEvent.press(
        screen.getByRole('radio', {
          name: said(direction, 'teacher.availability.editor.durationOption', { minutes: 60 }),
        }),
      );
      kept([WED20]);
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'teacher.availability.editor.add') }),
      );
      expect(
        await screen.findAllByText(
          said(direction, 'teacher.makeupTimes.required.length', { minutes: 60 }),
        ),
      ).toHaveLength(1);
      expect(
        screen.getByText(said(direction, 'teacher.availability.editor.newTitle')),
      ).toBeTruthy();
      expect(
        await screen.findByText(said(direction, 'teacher.makeupTimes.warning', { count: 1 })),
      ).toBeTruthy();
      await screen.unmount();
    }
  });
});

// 003:T156 (SRS DEC-195): the weekly time stands; the page says it has too few make-up times its length.
describe('A weekly time longer than the make-up times', () => {
  it('has its quiet line while the minimum is kept, and none once enough are as long', async () => {
    listed([SAT_FREE]);
    for (const direction of ['rtl', 'ltr'] as const) {
      kept([WED20, SAT16, SUN18]);
      queries.clear();
      await renderIn(direction, withQueries(() => <Availability />)());
      expect(
        await screen.findByText(
          said(direction, 'teacher.makeupTimes.shortWarning', { minutes: 60 }),
        ),
      ).toBeTruthy();
      await screen.unmount();
      kept([{ ...WED20, durationMinutes: 60 }, SAT16]);
      queries.clear();
      await renderIn(direction, withQueries(() => <Availability />)());
      expect(
        await screen.findByText(said(direction, 'teacher.availability.tabs.makeup')),
      ).toBeTruthy();
      expect(
        screen.queryByText(said(direction, 'teacher.makeupTimes.shortWarning', { minutes: 60 })),
      ).toBeNull();
      await screen.unmount();
    }
  });
});

describe("Home's empty day", () => {
  const today = { localDate: '2026-11-30', timezone: ZONE, sessions: [] };

  it('warns while fewer than the minimum are kept and leads to the availability', async () => {
    kept([WED20]);
    await inBothDirections(
      withQueries(() => <TeacherHomeEmpty day={today} />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.makeupTimes.homeWarning', { count: 1 })),
        ).toBeTruthy();
      },
    );
    await renderIn('rtl', withQueries(() => <TeacherHomeEmpty day={today} />)());
    await fireEvent.press(
      await screen.findByText(ar('teacher.makeupTimes.homeWarning', { count: 1 })),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/(tabs)/availability');
    await waitFor(() => expect(queries.isFetching()).toBe(0));
  });

  it('draws no warning once the minimum is kept', async () => {
    kept([WED20, SUN18]);
    await renderIn('rtl', withQueries(() => <TeacherHomeEmpty day={today} />)());
    // 003:T139 (rule d): the empty day's line under the greeting.
    expect(
      await screen.findByText(
        ar('teacher.today.dateEmpty', { date: formatCalendarWeekdayDate('2026-11-30', 'ar') }),
      ),
    ).toBeTruthy();
    await waitFor(() =>
      expect(mockApi.api.teacher.makeupTimes.list.query).toHaveBeenCalledTimes(1),
    );
    await waitFor(() => expect(queries.isFetching()).toBe(0));
    expect(screen.queryByText(ar('teacher.makeupTimes.homeWarning', { count: 0 }))).toBeNull();
    expect(screen.queryByText(ar('teacher.makeupTimes.homeWarning', { count: 1 }))).toBeNull();
  });
});
