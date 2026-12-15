// 006:T049 (R4; SRS DEC-140; FR-795, FR-796 as amended, FR-801; the owner's «أ» of 2026-12-15): the
// notes field of `OfferForm` rendered by itself, in Arabic and English. Each track's example ends
// with the amount recited in one session; opened on the pair's earlier notes, a line says where they
// come from, and none when there are none; notes the administration hid are not there, and a line
// says why the field is empty and that others may be written.
import type { ProgrammeOfferTerms } from '@ijazah/contracts';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import { formatWallClock, formatWeekday } from '../../../lib/formatters';
import { OfferForm } from './components/OfferForm';
import { apiError } from '../../shared/__tests__/api-double';
import type { OfferTerms } from './api';

afterEach(cleanup);

const said = (
  direction: Direction,
  key: MessageKey,
  values?: Readonly<Record<string, string | number>>,
) => translate(direction === 'rtl' ? 'ar' : 'en', key, values);

const TERMS: ProgrammeOfferTerms = {
  slotMinutes: 60,
  prices: { m30_piasters: 16_000, m45_piasters: 21_000, m60_piasters: 26_000 },
};
const LAST = 'يحفظ نصف القرآن، ويحتاج إلى ضبط المدود';

const form = (
  over: {
    readonly terms?: Partial<ProgrammeOfferTerms>;
    readonly track?: 'recitation' | 'ijazah_track';
    readonly notesHidden?: boolean;
  } = {},
) => (
  <OfferForm
    terms={{ ...TERMS, ...over.terms }}
    track={over.track ?? 'ijazah_track'}
    assessmentPaid={null}
    offerDueAt={null}
    when={(instant) => instant}
    onSend={jest.fn(async () => undefined)}
    {...(over.notesHidden === undefined ? {} : { notesHidden: over.notesHidden })}
  />
);

describe('the offer’s notes field (006:T049)', () => {
  it.each([
    [
      'ijazah_track',
      'مثال: مستوى الإتقان، وسلامة المخارج والصفات، وضبط أحكام التجويد، وطلاقة التسميع، ومقدار التسميع في الحلقة الواحدة.',
    ],
    [
      'recitation',
      'مثال: قوة الحفظ وثباته، ونوع الأخطاء الغالبة (نسيان أو تشابه أو تجويد)، وسرعة الاستيعاب، ومقدار التسميع في الحلقة الواحدة.',
    ],
  ] as const)('ends the %s example with the amount recited in one session', async (track, hint) => {
    const key =
      `programme.teacher.offer.notesHint${track === 'recitation' ? 'Recitation' : 'Ijazah'}` as const;
    expect(unmarked(translate('ar', key))).toBe(hint);
    expect(translate('en', key)).toMatch(/how much is recited in one session\.$/);
    await inBothDirections(
      () => form({ track }),
      async (_rendered, direction) => {
        expect(screen.getByText(said(direction, key))).toBeTruthy();
      },
    );
  });

  it('opened on the pair’s earlier notes, says where they come from', async () => {
    await inBothDirections(
      () => form({ terms: { lastNotes: LAST } }),
      async (_rendered, direction) => {
        expect(screen.getByDisplayValue(LAST)).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'programme.teacher.offer.notesFromBefore')),
        ).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'programme.teacher.offer.notesHidden')),
        ).toBeNull();
      },
    );
    expect(unmarked(translate('ar', 'programme.teacher.offer.notesFromBefore'))).toBe(
      'من اشتراككما السابق. عدّلها إن تغيّر شيء.',
    );
  });

  it.each([
    ['null', { lastNotes: null }],
    ['absent', {}],
  ])('says nothing of an earlier subscription when the last notes are %s', async (_name, terms) => {
    await renderIn('rtl', form({ terms }));
    expect(screen.queryByText(said('rtl', 'programme.teacher.offer.notesFromBefore'))).toBeNull();
    expect(screen.queryByText(said('rtl', 'programme.teacher.offer.notesHidden'))).toBeNull();
  });

  it('with the earlier notes hidden, opens empty and says the administration hid them', async () => {
    await inBothDirections(
      () => form({ terms: { lastNotes: null }, notesHidden: true }),
      async (_rendered, direction) => {
        expect(
          screen.getByLabelText(said(direction, 'programme.teacher.offer.notes')).props.value,
        ).toBe('');
        expect(
          screen.getByText(said(direction, 'programme.teacher.offer.notesHidden')),
        ).toBeTruthy();
      },
    );
    expect(unmarked(translate('ar', 'programme.teacher.offer.notesHidden'))).toBe(
      'أخفت الإدارة هذه الملاحظات عن الطالب. يمكنك كتابة ملاحظات أخرى.',
    );
  });
});

// 006:T048 (R4; SRS DEC-139; FR-799, FR-800): a length longer than a time of the student's: each time
// says whether it stretches, the length says which one does not, «تبديل» lists the teacher's free
// times that hold the length by themselves or stretched, and the offer is sent once every time does.
describe('the offer’s longer length over the student’s times (006:T048)', () => {
  const id = (n: number) => `0193a6f0-0000-7000-8000-00000000080${n}`;
  type Stretch = NonNullable<
    NonNullable<ProgrammeOfferTerms['times']>[number]['stretches']
  >[number];
  const free = (durationMinutes: 45 | 60): Stretch => ({
    durationMinutes,
    addedMinutes: durationMinutes - 30,
    free: true,
    blockedBy: null,
  });
  const busy = (durationMinutes: 45 | 60, blockedBy: Stretch['blockedBy'] = null): Stretch => ({
    ...free(durationMinutes),
    free: false,
    blockedBy,
  });
  const time = (
    n: number,
    dayOfWeek: number,
    startTimeLocal: string,
    stretches?: readonly Stretch[],
    durationMinutes = 30,
  ) => ({
    slotId: id(n),
    dayOfWeek,
    startTimeLocal,
    durationMinutes,
    ...(stretches === undefined ? {} : { stretches: [...stretches] }),
  });
  const HAMZA = { studentName: 'حمزة عادل', dayOfWeek: 2, startTimeLocal: '16:30' };
  const saturday = time(1, 6, '10:00', [free(45), free(60)]);
  const tuesday = time(2, 2, '16:00', [free(45), busy(60, HAMZA)]);
  const wednesday = time(3, 3, '16:00', [free(45), free(60)]);
  const thursday = time(4, 4, '19:00', [], 60);
  const monday = time(5, 1, '12:00', [free(45), busy(60)]);
  const saturdayLate = time(6, 6, '20:00', [free(45), free(60)]);
  const STRETCHED: Partial<ProgrammeOfferTerms> = {
    slotMinutes: 30,
    times: [saturday, tuesday],
    freeTimes: [wednesday, thursday, monday, saturdayLate],
  };

  const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
  const day = (direction: Direction, dayOfWeek: number) =>
    formatWeekday(dayOfWeek, localeOf(direction));
  const clock = (direction: Direction, at: string) => formatWallClock(at, localeOf(direction));
  const label = (direction: Direction, dayOfWeek: number, from: string, to?: string) =>
    said(direction, 'common.format.dateTime', {
      date: day(direction, dayOfWeek),
      time:
        to === undefined
          ? clock(direction, from)
          : said(direction, 'common.time.range', {
              start: clock(direction, from),
              end: clock(direction, to),
            }),
    });
  const lengthOf = (direction: Direction, minutes: number) =>
    screen.getByRole('radio', {
      name: said(direction, 'teacher.packages.editor.durationOption', { minutes }),
    });
  const sendOf = (direction: Direction) =>
    screen.getByRole('button', { name: said(direction, 'programme.teacher.offer.send') });
  const disabled = (direction: Direction) =>
    sendOf(direction).props.accessibilityState?.disabled === true;
  const fill = async (direction: Direction) => {
    await fireEvent.changeText(
      screen.getByLabelText(said(direction, 'programme.teacher.offer.notes')),
      LAST,
    );
    await fireEvent.changeText(
      screen.getByLabelText(said(direction, 'programme.teacher.offer.sessionCount')),
      '24',
    );
  };
  const stretched = (
    terms: Partial<ProgrammeOfferTerms> = STRETCHED,
    onSend: (sent: OfferTerms) => Promise<unknown> = async () => undefined,
  ) => (
    <OfferForm
      terms={{ ...TERMS, ...terms }}
      track="ijazah_track"
      assessmentPaid={null}
      offerDueAt={null}
      when={(instant) => instant}
      onSend={onSend}
    />
  );

  it('gives the three lengths, and says what a longer one does before one is chosen', async () => {
    await inBothDirections(
      () => stretched(),
      async (_rendered, direction) => {
        for (const minutes of [30, 45, 60]) expect(lengthOf(direction, minutes)).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'weeklyTimes.offer.stretchHint', { minutes: 30 })),
        ).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'weeklyTimes.offer.stretches', { added: 15 })),
        ).toBeNull();
      },
    );
  });

  it('shows each time stretched to its new end while all are free, and sends the length', async () => {
    await inBothDirections(
      () => stretched(),
      async (_rendered, direction) => {
        await fireEvent.press(lengthOf(direction, 45));
        expect(
          screen.getByRole('button', { name: label(direction, 6, '10:00', '10:45') }),
        ).toBeTruthy();
        expect(
          screen.getByRole('button', { name: label(direction, 2, '16:00', '16:45') }),
        ).toBeTruthy();
        expect(
          screen.getAllByText(said(direction, 'weeklyTimes.offer.stretches', { added: 15 })),
        ).toHaveLength(2);
        expect(screen.getByText(said(direction, 'weeklyTimes.offer.stretchNote'))).toBeTruthy();
      },
    );
    const onSend = jest.fn(async (_sent: OfferTerms) => undefined);
    await renderIn('rtl', stretched(STRETCHED, onSend));
    await fireEvent.press(lengthOf('rtl', 45));
    await fill('rtl');
    await fireEvent.press(sendOf('rtl'));
    await waitFor(() =>
      expect(onSend).toHaveBeenCalledWith({
        assessmentNotes: LAST,
        durationMinutes: 45,
        sessionCount: 24,
      }),
    );
    expect(unmarked(translate('ar', 'weeklyTimes.offer.stretches', { added: 30 }))).toBe(
      'يمتد 30 دقيقة، ووقتك بعده فارغ',
    );
  });

  it('a time that cannot stretch says whose halaqa follows, the length says which time, and nothing is sent', async () => {
    await inBothDirections(
      () => stretched(),
      async (_rendered, direction) => {
        await fill(direction);
        expect(disabled(direction)).toBe(false);
        await fireEvent.press(lengthOf(direction, 60));
        expect(
          screen.getByText(
            said(direction, 'weeklyTimes.offer.stretchBlockedBy', {
              name: 'حمزة عادل',
              time: clock(direction, '16:30'),
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'weeklyTimes.offer.lengthBlocked', {
              minutes: 60,
              day: day(direction, 2),
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getAllByText(said(direction, 'weeklyTimes.offer.stretches', { added: 30 })),
        ).toHaveLength(1);
        expect(disabled(direction)).toBe(true);
      },
    );
    expect(
      unmarked(
        translate('ar', 'weeklyTimes.offer.lengthBlocked', { minutes: 60, day: 'الثلاثاء' }),
      ),
    ).toBe(
      'لا يمكن 60 دقيقة: موعد الثلاثاء لا يمتد. اختر مدة أقصر، أو بدّل موعد الثلاثاء بموعد آخر فارغ لديك.',
    );
    expect(
      unmarked(
        translate('ar', 'weeklyTimes.offer.stretchBlockedBy', {
          name: 'حمزة عادل',
          time: '4:30 م',
        }),
      ),
    ).toBe('لا يمتد: لديك حلقة مع حمزة عادل 4:30 م');
  });

  it('names nobody when the server gives no name', async () => {
    await inBothDirections(
      () => stretched({ ...STRETCHED, times: [monday] }),
      async (_rendered, direction) => {
        await fireEvent.press(lengthOf(direction, 60));
        expect(screen.getByText(said(direction, 'weeklyTimes.offer.stretchBlocked'))).toBeTruthy();
      },
    );
  });

  it('«تبديل» lists the free times that hold the length, on no other time’s day; the swap opens the sending', async () => {
    const onSend = jest.fn(async (_sent: OfferTerms) => undefined);
    await inBothDirections(
      () => stretched(STRETCHED, onSend),
      async (_rendered, direction) => {
        await fill(direction);
        await fireEvent.press(lengthOf(direction, 60));
        await fireEvent.press(
          screen.getAllByRole('button', { name: said(direction, 'weeklyTimes.offer.swap') })[1]!,
        );
        expect(
          screen.getByText(
            said(direction, 'weeklyTimes.offer.swapTitle', {
              day: day(direction, 2),
              time: clock(direction, '16:00'),
            }),
          ),
        ).toBeTruthy();
        const stretchedWednesday = label(direction, 3, '16:00', '17:00');
        expect(screen.getByText(stretchedWednesday)).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'weeklyTimes.offer.swapStretches', { minutes: 30, added: 30 }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(label(direction, 4, '19:00'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'weeklyTimes.offer.swapHolds', { minutes: 60 })),
        ).toBeTruthy();
        // Monday cannot stretch to an hour, and Saturday is the student's other time's day.
        expect(screen.queryByText(new RegExp(day(direction, 1)))).toBeNull();
        expect(screen.queryByText(label(direction, 6, '20:00', '21:00'))).toBeNull();

        await fireEvent.press(screen.getByText(stretchedWednesday));
        expect(
          screen.getByText(
            said(direction, 'weeklyTimes.offer.swappedStretched', {
              new: stretchedWednesday,
              old: label(direction, 2, '16:00'),
              added: 30,
            }),
          ),
        ).toBeTruthy();
        expect(disabled(direction)).toBe(false);
        await fireEvent.press(sendOf(direction));
        await waitFor(() =>
          expect(onSend).toHaveBeenLastCalledWith({
            assessmentNotes: LAST,
            durationMinutes: 60,
            sessionCount: 24,
            swappedTimes: [{ fromSlotId: tuesday.slotId, toSlotId: wednesday.slotId }],
          }),
        );
      },
    );
  });

  it('a time removed no longer blocks the length', async () => {
    await renderIn('rtl', stretched());
    await fill('rtl');
    await fireEvent.press(lengthOf('rtl', 60));
    await fireEvent.press(
      screen.getAllByRole('button', { name: said('rtl', 'weeklyTimes.offer.remove') })[1]!,
    );
    expect(disabled('rtl')).toBe(false);
  });

  it('says the server’s refusal of a time another took meanwhile, by its day', async () => {
    const onSend = jest.fn(async (_sent: OfferTerms) => {
      throw apiError('CONFLICT', [
        { path: 'cause', code: 'time_cannot_stretch' },
        { path: 'slotId', code: saturday.slotId },
      ]);
    });
    await renderIn('rtl', stretched(STRETCHED, onSend));
    await fill('rtl');
    await fireEvent.press(lengthOf('rtl', 45));
    await fireEvent.press(sendOf('rtl'));
    expect(
      await screen.findByText(
        said('rtl', 'weeklyTimes.offer.lengthBlocked', { minutes: 45, day: day('rtl', 6) }),
      ),
    ).toBeTruthy();
  });

  it('the switch off (no stretches answered): only the lengths that fit, as before', async () => {
    const plain = ({ stretches: _none, ...rest }: ReturnType<typeof time>) => rest;
    await renderIn(
      'rtl',
      stretched({
        slotMinutes: 30,
        times: [plain(saturday), plain(tuesday)],
        freeTimes: [plain(wednesday)],
      }),
    );
    expect(lengthOf('rtl', 30)).toBeTruthy();
    expect(
      screen.queryByRole('radio', {
        name: said('rtl', 'teacher.packages.editor.durationOption', { minutes: 45 }),
      }),
    ).toBeNull();
    expect(screen.getByText(said('rtl', 'programme.teacher.offer.durationHint'))).toBeTruthy();
  });
});
