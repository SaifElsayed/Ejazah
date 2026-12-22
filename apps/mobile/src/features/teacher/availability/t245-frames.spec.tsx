// 002:T245 (diff E G1–G4; frames te47–te51, te84): «مواعيدي» in the new look.
//   - «أساسي» and «تعويض», two tabs with their counts; «محجوز n» and «متاح n» over the week; «اليوم»
//     under today's name; the stopped times folded under one row; no city; «موعد» floats;
//   - «تعويض»: each time on two lines over what they are for and the minimum;
//   - «موعد جديد»: one sheet, «نوع الموعد» on the tab's kind; under the minimum «أساسي» is refused in
//     words and the sheet stays on «تعويض»;
//   - the edit sheet's «حفظ» and grey «إيقاف الحجز» in one row;
//   - stopping a booked time names the student and the last day; without them, neither.
import type { MakeupTime, TeacherSlot } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import {
  colour,
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { tokens } from '../../../design/tokens';
import { translate } from '../../../i18n';
import { fakeApi } from '../../shared/__tests__/api-double';
import { SlotDisableSheet } from './components/SlotDisableSheet';
import { Availability } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn() } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'time-key-1' }));

const CAIRO = 'Africa/Cairo';
const id = (n: number) => `0193a6f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const slot = (
  n: number,
  dayOfWeek: number,
  startTimeLocal: string,
  state: TeacherSlot['state'],
): TeacherSlot => ({
  id: id(n),
  dayOfWeek,
  startTimeLocal,
  durationMinutes: 45,
  timezone: CAIRO,
  isActive: state !== 'disabled',
  state,
});
const SAT_FREE = slot(1, 6, '10:00', 'free');
const SAT_BOOKED: TeacherSlot = {
  ...slot(2, 6, '18:00', 'booked'),
  booking: { student: { displayNameOrNull: 'يوسف أحمد', deleted: false }, until: '2026-12-26' },
};
const WED_BOOKED = slot(3, 3, '16:00', 'booked');
const TUE_STOPPED = slot(4, 2, '11:00', 'disabled');

const makeup = (
  n: number,
  dayOfWeek: number,
  startTimeLocal: string,
  nextBooked: string | null = null,
): MakeupTime => ({
  id: id(100 + n),
  dayOfWeek,
  startTimeLocal,
  durationMinutes: 45,
  timezone: CAIRO,
  nextBooked,
});
const MON20 = makeup(1, 1, '20:00', '2026-12-14');
const THU17 = makeup(2, 4, '17:00');

function listed(slots: readonly TeacherSlot[], times: readonly MakeupTime[] = [MON20, THU17]) {
  mockApi.api.teacher.slots.list.query.mockResolvedValue({
    published: true,
    timezone: CAIRO,
    slots: [...slots],
  });
  mockApi.api.teacher.makeupTimes.list.query.mockResolvedValue({
    times: [...times],
    minimum: 2,
    published: true,
  });
}

let queries: QueryClient;
const within = (ui: () => React.JSX.Element) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);
const page = within(() => <Availability />);
const textsOf = (rendered: Parameters<typeof nodesOf>[0]) =>
  nodesOf(rendered).flatMap(({ children }) =>
    (children ?? []).flatMap((child) => (typeof child === 'string' ? [unmarked(child)] : [])),
  );
const press = (label: string) => fireEvent.press(screen.getByText(label));

beforeEach(() => {
  // Wednesday 2026-12-09 in Cairo.
  jest.useFakeTimers({ now: new Date('2026-12-09T12:00:00Z') });
  mockApi = fakeApi();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => {
  queries.clear();
  jest.useRealTimers();
});

describe('«مواعيدي» (te47)', () => {
  it('the header with no city, the tabs with their counts, the two counts, the week and the button', async () => {
    listed([SAT_FREE, SAT_BOOKED, WED_BOOKED, TUE_STOPPED]);
    await inBothDirections(page, async (_rendered, direction) => {
      const locale = direction === 'rtl' ? 'ar' : 'en';
      expect(
        await screen.findByText(translate(locale, 'teacher.availability.subtitle')),
      ).toBeTruthy();
      expect(screen.getAllByRole('tab')).toHaveLength(2);
      expect(
        styleOf(
          screen.getByRole('button', { name: translate(locale, 'teacher.availability.addSlot') }),
        ),
      ).toMatchObject({
        position: 'absolute',
        end: tokens.space['4'],
      });
    });
    const rendered = await renderIn('rtl', page());
    expect(await screen.findByText('تتكرر كل أسبوع')).toBeTruthy();
    const texts = textsOf(rendered);
    expect(texts.some((text) => text.includes('القاهرة'))).toBe(false);
    // The active times, then the make-up times.
    expect(texts.slice(texts.indexOf('أساسي'), texts.indexOf('أساسي') + 4)).toEqual([
      'أساسي',
      '3',
      'تعويض',
      '2',
    ]);
    expect(texts).toEqual(expect.arrayContaining(['محجوز 2', 'متاح 1']));
    // «اليوم» once, under Wednesday.
    expect(texts.filter((text) => text === 'اليوم')).toHaveLength(1);
    expect(texts.indexOf('اليوم')).toBe(texts.indexOf('الأربعاء') + 1);
    expect(texts).toContain('الأحد، الاثنين، الثلاثاء، الخميس، الجمعة: لا مواعيد');
  });

  it('the stopped times stay folded under their row until it is pressed', async () => {
    listed([SAT_FREE, TUE_STOPPED]);
    const rendered = await renderIn('rtl', page());
    const row = await screen.findByText('مواعيد موقوف حجزها');
    expect(textsOf(rendered).some((text) => text.startsWith('11:00'))).toBe(false);
    await fireEvent.press(row);
    expect(textsOf(rendered).some((text) => text.startsWith('11:00'))).toBe(true);
    await press('مواعيد موقوف حجزها');
    expect(textsOf(rendered).some((text) => text.startsWith('11:00'))).toBe(false);
  });

  it('no such row while nothing is stopped', async () => {
    listed([SAT_FREE]);
    await renderIn('rtl', page());
    expect(await screen.findByText('تتكرر كل أسبوع')).toBeTruthy();
    expect(screen.queryByText('مواعيد موقوف حجزها')).toBeNull();
  });

  it('the booked count wears a booked slot’s colours, in dark too', async () => {
    for (const scheme of ['light', 'dark'] as const) {
      listed([SAT_BOOKED]);
      const rendered = await renderIn('rtl', page(), scheme);
      const text = await screen.findByText(
        translate('ar', 'teacher.availability.legend.booked', { count: 1 }),
      );
      expect(styleOf(text.parent!)['backgroundColor']).toBe(colour(scheme, 'primary-subtle'));
      await rendered.unmount();
    }
  });

  it('te51: with no slot, the tabs over «لا مواعيد بعد», and the button', async () => {
    listed([]);
    const rendered = await renderIn('rtl', page());
    expect(await screen.findByText('لا مواعيد بعد')).toBeTruthy();
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'موعد' })).toBeTruthy();
    expect(textsOf(rendered).some((text) => text.startsWith('محجوز'))).toBe(false);
  });
});

describe('«تعويض» (te48, te85)', () => {
  it('each time on two lines, the booked one’s date, and the short caption; no delete at the minimum', async () => {
    listed([SAT_FREE]);
    const rendered = await renderIn('rtl', page());
    await fireEvent.press(await screen.findByText('تعويض'));
    const texts = textsOf(rendered);
    const at = texts.indexOf('الاثنين 8:00 م');
    expect(texts.slice(at, at + 3)).toEqual([
      'الاثنين 8:00 م',
      '45 دقيقة',
      'محجوز في 14 ديسمبر 2026',
    ]);
    expect(texts).toContain('الخميس 5:00 م');
    expect(texts).toContain('يحجز منها طلابك حلقات التعويض. أضف موعدين على الأقل.');
    expect(texts.some((text) => text.startsWith('متاح'))).toBe(false);
    expect(
      screen
        .queryAllByRole('button')
        .some((one) => String(one.props['accessibilityLabel']).startsWith('حذف')),
    ).toBe(false);
  });
});

describe('«موعد جديد» (te49)', () => {
  async function choose() {
    await press('اليوم');
    await fireEvent.press(await screen.findByText('الاثنين'));
    await press('يبدأ');
    await fireEvent.press(await screen.findByText('9:00 ص'));
    await fireEvent.press(
      screen.getByRole('radio', {
        name: translate('ar', 'teacher.availability.editor.durationOption', { minutes: 45 }),
      }),
    );
  }

  it('«نوع الموعد» on the tab’s kind; «إضافة الموعد» adds a weekly slot', async () => {
    listed([SAT_FREE]);
    mockApi.api.teacher.slots.create.mutate.mockResolvedValue(slot(9, 1, '09:00', 'free'));
    await renderIn('rtl', page());
    await fireEvent.press(await screen.findByRole('button', { name: 'موعد' }));
    expect(await screen.findByText('نوع الموعد')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'أساسي' }).props['accessibilityState']).toMatchObject({
      checked: true,
    });
    await choose();
    await press('إضافة الموعد');
    await waitFor(() =>
      expect(mockApi.api.teacher.slots.create.mutate).toHaveBeenCalledWith({
        dayOfWeek: 1,
        startTimeLocal: '09:00',
        durationMinutes: 45,
        idempotencyKey: 'time-key-1',
      }),
    );
    expect(mockApi.api.teacher.makeupTimes.create.mutate).not.toHaveBeenCalled();
  });

  it('switched to «تعويض» it adds a make-up time, then shows its tab', async () => {
    listed([SAT_FREE]);
    mockApi.api.teacher.makeupTimes.create.mutate.mockResolvedValue(makeup(3, 1, '09:00'));
    await renderIn('rtl', page());
    await fireEvent.press(await screen.findByRole('button', { name: 'موعد' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'تعويض' }));
    await choose();
    await press('إضافة الموعد');
    await waitFor(() =>
      expect(mockApi.api.teacher.makeupTimes.create.mutate).toHaveBeenCalledTimes(1),
    );
    expect(mockApi.api.teacher.slots.create.mutate).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByText('نوع الموعد')).toBeNull());
    expect(
      screen.getByText('يحجز منها طلابك حلقات التعويض. أضف موعدين على الأقل.', {
        exact: false,
        normalizer: unmarked,
      }),
    ).toBeTruthy();
  });

  it('under the minimum «أساسي» is refused in words, and the sheet stays on «تعويض»', async () => {
    listed([SAT_FREE], [THU17]);
    await renderIn('rtl', page());
    await fireEvent.press(await screen.findByRole('button', { name: 'موعد' }));
    expect(await screen.findByText('أضف مواعيد التعويض أولًا')).toBeTruthy();
    await press('إغلاق');
    const makeupKind = await screen.findByRole('radio', { name: 'تعويض' });
    expect(makeupKind.props['accessibilityState']).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('radio', { name: 'أساسي' }));
    expect(await screen.findByText('أضف مواعيد التعويض أولًا')).toBeTruthy();
  });
});

describe('«تعديل الموعد» (te50)', () => {
  it('«حفظ» and a grey «إيقاف الحجز» in one row', async () => {
    listed([SAT_FREE]);
    await renderIn('rtl', page());
    await fireEvent.press(
      await screen.findByText(
        translate('ar', 'teacher.availability.slot', { time: '10:00 ص', minutes: 45 }),
      ),
    );
    const save = await screen.findByRole('button', { name: 'حفظ' });
    const stop = screen.getByRole('button', { name: 'إيقاف الحجز' });
    expect(save.parent).toBe(stop.parent);
    expect(styleOf(save.parent!)['flexDirection']).toBe('row');
    expect(styleOf(screen.getByText('إيقاف الحجز'))['color']).not.toBe(colour('light', 'danger'));
  });
});

describe('«إيقاف الحجز» on a booked time (te84)', () => {
  const sheet = (of: TeacherSlot) =>
    within(() => <SlotDisableSheet slot={of} onCancel={jest.fn()} onDone={jest.fn()} />);

  it('the two rows, the text with the student and the last day, and a primary button', async () => {
    await inBothDirections(sheet(SAT_BOOKED));
    const rendered = await renderIn('rtl', sheet(SAT_BOOKED)());
    const texts = textsOf(rendered);
    expect(texts).toEqual(
      expect.arrayContaining([
        'إيقاف الحجز على موعد السبت 6:00 م؟',
        'السبت · 6:00 م',
        '45 دقيقة',
        'محجوز',
        'يوسف أحمد · آخر حلقة 26 ديسمبر 2026',
        'لن يحجزه طالب جديد. يوسف أحمد يكمل حلقاته عليه، وآخر حلقة محجوزة عليه الآن في 26 ديسمبر 2026، ويمكنك فتح الحجز عليه متى شئت.',
      ]),
    );
    expect(styleOf(screen.getByRole('button', { name: 'إيقاف الحجز' }))['backgroundColor']).toBe(
      colour('light', 'primary'),
    );
  });

  it('with no booking read (an unpaid one, an older server): neither the row nor a name', async () => {
    const texts = textsOf(await renderIn('rtl', sheet(WED_BOOKED)()));
    expect(texts).not.toContain('محجوز');
    expect(texts).toContain(
      'لن يحجزه طالب جديد. الحلقات المحجوزة عليه تبقى في مواعيدها، ويمكنك فتح الحجز عليه متى شئت.',
    );
  });

  it('a deleted student: «طالب محذوف» in the row, the text with no name', async () => {
    const gone: TeacherSlot = {
      ...SAT_BOOKED,
      booking: { student: { displayNameOrNull: null, deleted: true }, until: '2026-12-26' },
    };
    const texts = textsOf(await renderIn('rtl', sheet(gone)()));
    expect(texts).toContain('طالب محذوف · آخر حلقة 26 ديسمبر 2026');
    expect(texts.some((text) => text.includes('يكمل حلقاته'))).toBe(false);
  });
});
