// 006:T049 (R4; SRS DEC-140; FR-795, FR-796 as amended, FR-801; the owner's «أ» of 2026-12-15): the
// notes field of `OfferForm` rendered by itself, in Arabic and English. Each track's example ends
// with the amount recited in one session; opened on the pair's earlier notes, a line says where they
// come from, and none when there are none; notes the administration hid are not there, and a line
// says why the field is empty and that others may be written.
// The owner's answers of 2026-12-15 (R4, the fourteen questions, 3 and 7): a swap is confirmed by a
// button, as the frame; a rest that does not split by months shows none, and the months' amounts are
// those of the student's own payment.
import type { ProgrammeOfferTerms } from '@ijazah/contracts';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { piasters } from '@ijazah/money';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import { formatPounds, formatWallClock, formatWeekday } from '../../../lib/formatters';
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
    readonly assessmentPaid?: number;
  } = {},
) => (
  <OfferForm
    header={null}
    terms={{ ...TERMS, ...over.terms }}
    track={over.track ?? 'ijazah_track'}
    assessmentPaid={over.assessmentPaid ?? null}
    offerDueAt={null}
    when={(instant) => instant}
    onSend={jest.fn(async () => undefined)}
    {...(over.notesHidden === undefined ? {} : { notesHidden: over.notesHidden })}
  />
);

describe('the teacher’s expected share (006:T060, FR-808)', () => {
  const expectedShares = {
    session30_piasters: 7_000,
    session45_piasters: 8_750,
    session60_piasters: 10_500,
    assessmentPaid_piasters: 5_250,
  };

  it('shows the share of the count and that it may differ, and no amount of the student’s', async () => {
    await inBothDirections(
      () => form({ terms: { expectedShares }, assessmentPaid: 7_500 }),
      async (_rendered, direction) => {
        await fireEvent.changeText(
          screen.getByLabelText(said(direction, 'programme.teacher.offer.sessionCount')),
          '40',
        );
        // 40 × 70.00 less 52.50.
        expect(
          screen.getByText(
            said(direction, 'programme.teacher.offer.expectedShare', { amount: '2,747.50' }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'programme.teacher.offer.expectedShareNote')),
        ).toBeTruthy();
        expect(screen.queryByText(said(direction, 'programme.teacher.offer.total'))).toBeNull();
        // The one amount drawn is the share itself (its unit «ج.م» as elsewhere, 002:T265).
        expect(screen.queryAllByText(/ج\.م/)).toHaveLength(direction === 'rtl' ? 1 : 0);
        expect(screen.queryAllByText(/EGP/)).toHaveLength(direction === 'rtl' ? 0 : 1);
      },
    );
    expect(
      unmarked(translate('ar', 'programme.teacher.offer.expectedShare', { amount: '700' })),
    ).toBe('نصيبك المتوقع: 700 ج.م');
    expect(unmarked(translate('ar', 'programme.teacher.offer.expectedShareNote'))).toBe(
      'قد يختلف قليلًا حسب المبلغ الذي يصل',
    );
  });

  it('shows the total as before where the server answers no share', async () => {
    await renderIn('rtl', form({}));
    await fireEvent.changeText(
      screen.getByLabelText(said('rtl', 'programme.teacher.offer.sessionCount')),
      '40',
    );
    expect(screen.getByText(said('rtl', 'programme.teacher.offer.total'))).toBeTruthy();
    expect(screen.queryByText(said('rtl', 'programme.teacher.offer.expectedShareNote'))).toBeNull();
  });
});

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
        expect(screen.getByText(said(direction, key), { exact: false })).toBeTruthy();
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
      name: said(direction, 'common.format.duration', { minutes }),
    });
  const confirmOf = (direction: Direction, dayOfWeek: number, start: string) =>
    screen.getByRole('button', {
      name: said(direction, 'weeklyTimes.offer.swapConfirm', {
        day: day(direction, dayOfWeek),
        time: clock(direction, start),
      }),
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
      header={null}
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
        expect(screen.getByText(label(direction, 6, '10:00', '10:45'))).toBeTruthy();
        expect(screen.getByText(label(direction, 2, '16:00', '16:45'))).toBeTruthy();
        expect(
          screen.getAllByText(said(direction, 'weeklyTimes.offer.stretches', { added: 15 })),
        ).toHaveLength(2);
        expect(
          screen.getByText(
            said(direction, 'weeklyTimes.offer.stretchNote', { reserved: 30, minutes: 45 }),
          ),
        ).toBeTruthy();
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
        await fireEvent.press(confirmOf(direction, 3, '16:00'));
        expect(
          screen.getByText(
            said(direction, 'weeklyTimes.offer.swappedStretched', {
              old: label(direction, 2, '16:00'),
              added: 30,
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(stretchedWednesday)).toBeTruthy();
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

  // The owner's answer 3 of 2026-12-15, the frame «تبديل الموعد».
  const openSwap = async (direction: Direction, at: number) => {
    const [...buttons] = screen.getAllByRole('button', {
      name: said(direction, 'weeklyTimes.offer.swap'),
    });
    await fireEvent.press(buttons[at]!);
  };
  const choiceOf = (direction: Direction, words: string) =>
    screen.getByRole('radio', {
      name: new RegExp(words.replace(/\u00a0/g, ' ').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    });
  const checked = (direction: Direction, words: string) =>
    choiceOf(direction, words).props.accessibilityState?.checked === true;
  const swapLine = (
    direction: Direction,
    others: 'none' | 'one' | 'more',
    dayOfWeek = 6,
    minutes = 60,
  ) =>
    said(direction, 'weeklyTimes.offer.swapHidden', {
      minutes,
      others,
      day: day(direction, dayOfWeek),
    });

  it('a press selects and swaps nothing; the button, off until then, does the swap; «تراجع» undoes it', async () => {
    await inBothDirections(
      () => stretched(),
      async (_rendered, direction) => {
        await fireEvent.press(lengthOf(direction, 60));
        await openSwap(direction, 1);
        const wednesdayLabel = label(direction, 3, '16:00', '17:00');
        const thursdayLabel = label(direction, 4, '19:00');
        const swapped = () =>
          screen.queryByText(
            said(direction, 'weeklyTimes.offer.swapped', {
              old: label(direction, 2, '16:00'),
            }),
          );
        // Nothing selected: the button names no time yet and is off.
        const off = screen
          .getAllByRole('button', { name: said(direction, 'weeklyTimes.offer.swap') })
          .filter((one) => one.props.accessibilityState?.disabled === true);
        expect(off).toHaveLength(1);
        await fireEvent.press(off[0]!);
        expect(checked(direction, thursdayLabel)).toBe(false);

        await fireEvent.press(choiceOf(direction, wednesdayLabel));
        expect(checked(direction, wednesdayLabel)).toBe(true);
        expect(confirmOf(direction, 3, '16:00').props.accessibilityState?.disabled).not.toBe(true);
        await fireEvent.press(choiceOf(direction, thursdayLabel));
        expect(checked(direction, thursdayLabel)).toBe(true);
        expect(checked(direction, wednesdayLabel)).toBe(false);
        expect(swapped()).toBeNull();

        await fireEvent.press(confirmOf(direction, 4, '19:00'));
        expect(swapped()).toBeTruthy();
        expect(screen.getByText(thursdayLabel)).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'weeklyTimes.offer.swapLede', { minutes: 60 })),
        ).toBeNull();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'weeklyTimes.offer.undo') }),
        );
        expect(swapped()).toBeNull();
        expect(
          screen.getAllByRole('button', { name: said(direction, 'weeklyTimes.offer.swap') }),
        ).toHaveLength(2);
      },
    );
    expect(
      unmarked(
        translate('ar', 'weeklyTimes.offer.swapConfirm', { day: 'الأربعاء', time: '4:00 م' }),
      ),
    ).toBe('تبديل إلى الأربعاء 4:00 م');
  });

  it('the sheet closed with a time only selected changes nothing, and opens again with none', async () => {
    const onSend = jest.fn(async (_sent: OfferTerms) => undefined);
    await renderIn('rtl', stretched(STRETCHED, onSend));
    await fill('rtl');
    await openSwap('rtl', 1);
    await fireEvent.press(choiceOf('rtl', label('rtl', 3, '16:00')));
    await fireEvent.press(screen.getByLabelText(said('rtl', 'common.a11y.close')));
    expect(screen.queryByText(swapLine('rtl', 'one', 6, 30))).toBeNull();
    expect(
      screen.queryByRole('button', { name: said('rtl', 'weeklyTimes.offer.undo') }),
    ).toBeNull();
    await openSwap('rtl', 1);
    expect(checked('rtl', label('rtl', 3, '16:00'))).toBe(false);
    await fireEvent.press(screen.getByLabelText(said('rtl', 'common.a11y.close')));
    await fireEvent.press(sendOf('rtl'));
    await waitFor(() => expect(onSend).toHaveBeenCalledTimes(1));
    expect(onSend.mock.calls[0]?.[0]).not.toHaveProperty('swappedTimes');
  });

  it('the line under the list says what is not there: too short, and the day of his other time', async () => {
    await inBothDirections(
      () => stretched(),
      async (_rendered, direction) => {
        await fireEvent.press(lengthOf(direction, 60));
        await openSwap(direction, 1);
        expect(screen.getByText(swapLine(direction, 'one'))).toBeTruthy();
      },
    );
    // One weekly time: no other day to name. Three: the other days, unnamed.
    await renderIn('rtl', stretched({ ...STRETCHED, times: [tuesday] }));
    await openSwap('rtl', 0);
    expect(screen.getByText(swapLine('rtl', 'none', 6, 30))).toBeTruthy();
    await cleanup();
    await renderIn('rtl', stretched({ ...STRETCHED, times: [saturday, tuesday, monday] }));
    await openSwap('rtl', 1);
    expect(screen.getByText(swapLine('rtl', 'more', 6, 30))).toBeTruthy();
    const words = (others: string) =>
      unmarked(
        translate('ar', 'weeklyTimes.offer.swapHidden', { minutes: 60, others, day: 'السبت' }),
      );
    expect(words('one')).toBe(
      'لا يظهر هنا موعد لا يتسع لحلقة 60 دقيقة، ولا موعد في يوم السبت لأن فيه موعد الطالب الآخر.',
    );
    expect(words('none')).toBe('لا يظهر هنا موعد لا يتسع لحلقة 60 دقيقة.');
  });

  it('with no free time that fits, the sheet says so, with no line and no button', async () => {
    await renderIn('rtl', stretched({ ...STRETCHED, freeTimes: [monday] }));
    await fireEvent.press(lengthOf('rtl', 60));
    await openSwap('rtl', 1);
    expect(screen.getByText(said('rtl', 'weeklyTimes.request.noOptions'))).toBeTruthy();
    expect(screen.queryByText(swapLine('rtl', 'one'))).toBeNull();
    expect(
      screen.getAllByRole('button', { name: said('rtl', 'weeklyTimes.offer.swap') }),
    ).toHaveLength(2);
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
        name: said('rtl', 'common.format.duration', { minutes: 45 }),
      }),
    ).toBeNull();
    expect(screen.getByText(said('rtl', 'programme.teacher.offer.durationHint'))).toBeTruthy();
  });
});

// 006:T051 (the owner's answer 7 of 2026-12-15): the months' amounts are those the student pays, a
// session rounded up, and a rest too small to split is paid in full only. The two role trees never
// import each other (R-MOBILE-1), so the worked cases are shared by their numbers: each is also the
// student's own in `features/student/programme/auto-renew-consent.spec.tsx`, or `packages/money`'s.
describe('the offer’s months, as the student pays them (006:T051)', () => {
  const ONE_TIME = [
    {
      slotId: '0193a6f0-0000-7000-8000-000000000801',
      dayOfWeek: 2,
      startTimeLocal: '16:00',
      durationMinutes: 60,
    },
  ];
  /** The form with `sessionCount` typed, at `price` a session, `paid` for the assessment. */
  const typed = async (
    direction: Direction,
    { price, sessionCount, paid }: Readonly<Record<'price' | 'sessionCount' | 'paid', number>>,
  ) => {
    await renderIn(
      direction,
      form({
        terms: {
          prices: { m30_piasters: price, m45_piasters: price, m60_piasters: price },
          times: ONE_TIME,
          freeTimes: [],
        },
        assessmentPaid: paid,
      }),
    );
    await fireEvent.changeText(
      screen.getByLabelText(said(direction, 'programme.teacher.offer.sessionCount')),
      String(sessionCount),
    );
  };
  const pounds = (direction: Direction, amount: number) =>
    formatPounds(piasters(amount), direction === 'rtl' ? 'ar' : 'en');

  // The student's button and first tick say 952.40 for the first. The package's case is the one a
  // session rounded half up would get wrong: 236.11 and a ninth, so 236.12, 944.48 a month of 4.
  it.each([
    // 42 at 250 are 10,500; less 500, 10,000: 238.10 a session, 10 x 952.40, and 476 for the last 2.
    ['10,000 over 42', { price: 25_000, sessionCount: 42, paid: 50_000 }, 10, 95_240, 47_600],
    // 36 at 250 are 9,000; less 500, 8,500: 8 x 944.48 are 7,555.84, and the ninth takes 944.16.
    ['8,500 over 36', { price: 25_000, sessionCount: 36, paid: 50_000 }, 8, 94_448, 94_416],
    // 197 at 2.50 are 492.50; less 108.33, 384.17: 49 x 7.84, and 0.01 left, the least that splits.
    ['384.17 over 197', { price: 250, sessionCount: 197, paid: 10_833 }, 49, 784, 1],
  ] as const)(
    '%s: each month’s amount, the sum the rest',
    async (_words, offer, months, each, last) => {
      expect(months * each + last).toBe(offer.price * offer.sessionCount - offer.paid);
      for (const direction of ['rtl', 'ltr'] as const) {
        await typed(direction, offer);
        expect(screen.getByText(pounds(direction, each))).toBeTruthy();
        if (offer.sessionCount !== 36)
          expect(screen.getByText(pounds(direction, last))).toBeTruthy();
        expect(screen.getByText(said(direction, 'programme.teacher.offer.months'))).toBeTruthy();
        await cleanup();
      }
    },
  );

  // 21 sessions at 50 are 1,050; a fee of 1,046 leaves 4 pounds, 0.20 a session: five months of 0.80
  // take it all and leave the sixth nothing. The student is asked 4 in full, with no «شهريًا».
  it('a rest too small to split, 4 over 21: no months, the total kept', async () => {
    for (const direction of ['rtl', 'ltr'] as const) {
      await typed(direction, { price: 5_000, sessionCount: 21, paid: 104_600 });
      expect(screen.getByText(pounds(direction, 105_000))).toBeTruthy();
      expect(
        screen.queryByText(
          said(direction, 'weeklyTimes.offer.monthsFull', { months: 5, sessions: 4 }),
        ),
      ).toBeNull();
      expect(
        screen.queryByText(said(direction, 'weeklyTimes.offer.monthsLast', { sessions: 1 })),
      ).toBeNull();
      expect(screen.queryByText(said(direction, 'programme.teacher.offer.months'))).toBeNull();
      await cleanup();
    }
  });
});
