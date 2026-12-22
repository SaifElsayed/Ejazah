// 006:T049 (R4; SRS DEC-140; FR-794, FR-801): «ملاحظات التقييم» on the teacher's «تفاصيل الاشتراك» and
// the frame «تعديل ملاحظات التقييم», in Arabic and English: the text, «آخر تعديل», «تعديل الملاحظات»
// in any state, and its sheet, 1 to 1,000 characters and not blank, saved through
// `programme.notes.update` under one key. Hidden by the administration, the teacher is told so with
// no reason, and may write another. While the offer may be written its page (002:T244) is where they are.
import type { MeOutput, ProgrammeGetOutput, TeacherStudentsGetOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate } from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { ProgrammeOfferPage, TeacherAssessmentNotes, TeacherProgrammePanel } from './index';

let mockApi = fakeApi();
let mockKeys = 0;
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() } }));
jest.mock('expo-crypto', () => ({
  randomUUID: () => {
    mockKeys += 1;
    return `notes-key-${mockKeys}`;
  },
}));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const TEXT = 'حفظك ثابت في جزء عمّ.';
/** 23:30 UTC is the next day in Cairo: the teacher's own zone says the date. */
const EDITED = '2026-12-09T23:30:00.000Z';
const notesOf = (of: object = {}) => ({
  text: TEXT,
  track: 'recitation',
  editedAt: EDITED,
  canEdit: true,
  hidden: false,
  ...of,
});
const OFFER = {
  assessmentNotes: TEXT,
  level: TEXT,
  readiness: TEXT,
  expectedLength: TEXT,
  durationMinutes: 60,
  sessionCount: 8,
  total_piasters: 120_000,
  sessionPrice_piasters: 15_000,
  offeredAt: '2026-11-23T16:00:00.000Z',
} as const;
const programme = (of: object = {}): ProgrammeGetOutput =>
  ({
    state: 'active',
    offerDueAt: null,
    payBy: '2026-11-26T16:00:00.000Z',
    offer: OFFER,
    plan: 'in_full',
    monthsPaid: 1,
    monthCount: null,
    nextDueAt: null,
    paused: null,
    renewOpen: false,
    chargePending: false,
    payeePending: false,
    payBlocked: false,
    teacherUnavailable: false,
    card: null,
    stopRequestFrom: null,
    payReminderFrom: null,
    offerTerms: null,
    stopRequestOpen: false,
    assessmentKind: 'paid',
    assessmentPaid_piasters: 10_000,
    notes: notesOf(),
    ...of,
  }) as unknown as ProgrammeGetOutput;
const AWAITING = {
  state: 'awaiting_offer',
  offer: null,
  plan: null,
  payBy: null,
  offerDueAt: '2099-01-01T00:00:00.000Z',
  offerTerms: {
    slotMinutes: 60,
    prices: { m30_piasters: 10_000, m45_piasters: 12_500, m60_piasters: 15_000 },
    maxSessionCount: 4,
    lastNotes: null,
  },
};
const enrollment = {
  enrollmentId: ENROLLMENT_ID,
  summary: {
    subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'القرآن', nameEn: 'Quran' },
    track: 'recitation',
    sessionCount: 8,
    sessionDurationMinutes: 60,
  },
  sessions: [],
  programme: { state: 'active', payBy: null, payReminderFrom: null },
} as unknown as TeacherStudentsGetOutput;

const by = (direction: Direction, arabic: string, english: string) =>
  direction === 'rtl' ? arabic : english;
const plain = (text: string) => unmarked(text).replace(/[⁦⁧]/g, '');
const texts = () =>
  screen.queryAllByText(/./).map((node) => plain([node.props.children].flat().join('')));
const inOrder = (wanted: readonly string[]) => {
  const drawn = texts();
  // From the last one drawn back: the sheet's words stand after the page's.
  const places = wanted.map((text) => drawn.lastIndexOf(text));
  expect(wanted.filter((_text, index) => places[index] === -1)).toEqual([]);
  expect(places).toEqual(places.toSorted((a, b) => a - b));
};
const TITLE = ['ملاحظات التقييم', 'Assessment notes'] as const;
const EDIT = ['تعديل الملاحظات', 'Edit the notes'] as const;
const SAVE = ['حفظ', 'Save'] as const;
const HIDDEN = [
  'أخفت الإدارة هذه الملاحظات عن الطالب. يمكنك كتابة ملاحظات أخرى.',
  'The administration hid these notes from the student. You can write others.',
] as const;
const lastEdit = (direction: Direction) => {
  const date = plain(formatDate(EDITED, CAIRO, direction === 'rtl' ? 'ar' : 'en'));
  return by(direction, `آخر تعديل ${date}`, `Last edited ${date}`);
};

let queries: QueryClient;
let update: jest.Mock<(input: unknown) => Promise<unknown>>;
const panel = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <TeacherProgrammePanel enrollment={enrollment} onWriteOffer={jest.fn()} />
    <TeacherAssessmentNotes enrollment={enrollment} />
  </QueryClientProvider>
);
const teacherOf = (gender: 'male' | 'female') =>
  queries.setQueryData(ME_QUERY_KEY, { gender, timezone: CAIRO } as MeOutput);
const serve = (of: object = {}) => mockApi.api.programme.get.query.mockResolvedValue(programme(of));
const button = (direction: Direction, words: readonly [string, string]) =>
  screen.getByRole('button', { name: by(direction, ...words) });
const open = async (direction: Direction) =>
  fireEvent.press(await screen.findByRole('button', { name: by(direction, ...EDIT) }));
/** The sheet's field: the last of the two so labelled, the page's section being the first. */
const field = () => {
  const last = screen.getAllByLabelText(/^.?(ملاحظات التقييم|Assessment notes)$/).at(-1);
  if (last === undefined) throw new Error('no field');
  return last;
};
const isOff = (direction: Direction) =>
  (button(direction, SAVE).props.accessibilityState as { disabled?: boolean }).disabled === true;

beforeEach(() => {
  mockApi = fakeApi();
  mockKeys = 0;
  update = jest.fn(async () => notesOf());
  Object.assign(mockApi.api.programme, { notes: { update: { mutate: update } } });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  teacherOf('male');
  serve();
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

describe('«ملاحظات التقييم» on the teacher’s page', () => {
  it.each([
    ['male', 'يراها الطالب ولا يعدّلها، وتبقى بينكما إن اشترك معك مرة أخرى.'],
    ['female', 'تراها الطالبة ولا تعدّلها، وتبقى بينكما إن اشتركت معك مرة أخرى.'],
  ] as const)(
    'to a %s teacher: the text, its last edit, the edit and who reads it',
    async (gender, who) => {
      teacherOf(gender);
      await inBothDirections(panel, async (_rendered, direction) => {
        await screen.findByRole('button', { name: by(direction, ...EDIT) });
        inOrder([
          by(direction, ...TITLE),
          TEXT,
          lastEdit(direction),
          by(direction, ...EDIT),
          by(
            direction,
            who,
            'The student sees them and cannot edit them, and they stay between you if the student subscribes with you again.',
          ),
        ]);
        // The offer sent with the same text does not draw it a second time.
        expect(texts().filter((text) => text === TEXT)).toHaveLength(1);
      });
    },
  );

  it('the offer sent keeps its own text once the notes changed since', async () => {
    serve({ offer: { ...OFFER, assessmentNotes: 'نص العرض' } });
    await renderIn('rtl', panel());
    await screen.findByRole('button', { name: EDIT[0] });
    expect(texts()).toEqual(expect.arrayContaining(['نص العرض', TEXT]));
  });

  it('on a closed programme too', async () => {
    serve({ state: 'closed' });
    await renderIn('rtl', panel());
    expect(await screen.findByRole('button', { name: EDIT[0] })).toBeTruthy();
    expect(texts()).toContain(TEXT);
  });

  it.each([null, undefined])('nothing while the pair has none (%s)', async (notes) => {
    serve({ state: 'closed', notes });
    await renderIn('rtl', panel());
    expect(await screen.findByText('منتهٍ')).toBeTruthy();
    expect(screen.queryByText(EDIT[0])).toBeNull();
    expect(texts()).not.toContain(TITLE[0]);
  });

  it('hidden: says the administration hid it, its text still the teacher’s, who may write another', async () => {
    serve({ notes: notesOf({ hidden: true }) });
    await inBothDirections(panel, async (_rendered, direction) => {
      await screen.findByRole('button', { name: by(direction, ...EDIT) });
      expect(texts()).toEqual(expect.arrayContaining([by(direction, ...HIDDEN), TEXT]));
      expect(texts().some((text) => /^(يراها الطالب|The student sees them)/.test(text))).toBe(
        false,
      );
    });
  });
});

describe('«تعديل ملاحظات التقييم» (tnotes)', () => {
  it('opens on the text with the track’s hint and the count', async () => {
    await inBothDirections(panel, async (_rendered, direction) => {
      await open(direction);
      expect(field().props.value).toBe(TEXT);
      inOrder([
        by(direction, 'تعديل ملاحظات التقييم', 'Edit the assessment notes'),
        by(
          direction,
          'مثال: قوة الحفظ وثباته، ونوع الأخطاء الغالبة (نسيان أو تشابه أو تجويد)، وسرعة الاستيعاب، ومقدار التسميع في الحلقة الواحدة.',
          'For example: how strong and steady the memorisation is, the kind of mistakes that come most (forgetting, similar verses or tajweed), how quickly the student takes things in, and how much is recited in one session.',
        ),
        by(direction, 'تظهر هذه الملاحظات للطالب.', 'The student sees these notes.'),
        by(direction, `${TEXT.length} من 1000 حرف`, `${TEXT.length} of 1000 characters`),
        by(direction, ...SAVE),
      ]);
    });
  });

  it('saves the new text, trimmed, then closes and reads the programme again', async () => {
    await renderIn('rtl', panel());
    await open('rtl');
    expect(isOff('rtl')).toBe(true);
    await fireEvent.changeText(field(), '  أتم جزء تبارك ');
    expect(texts()).toContain('13 من 1000 حرف');
    await fireEvent.press(button('rtl', SAVE));
    await waitFor(() => expect(screen.queryByText('تعديل ملاحظات التقييم')).toBeNull());
    expect(update.mock.calls).toEqual([
      [{ enrollmentId: ENROLLMENT_ID, text: 'أتم جزء تبارك', idempotencyKey: 'notes-key-1' }],
    ]);
    expect(mockApi.api.programme.get.query.mock.calls.length).toBeGreaterThan(1);
  });

  it('takes 1,000 characters, and neither 1,001 nor a blank text', async () => {
    await renderIn('rtl', panel());
    await open('rtl');
    await fireEvent.changeText(field(), 'ا'.repeat(1000));
    expect(isOff('rtl')).toBe(false);
    for (const wrong of ['ا'.repeat(1001), '   ', '']) {
      await fireEvent.changeText(field(), wrong);
      expect(isOff('rtl')).toBe(true);
      expect(texts()).toContain('اكتب نصًا من 1 إلى 1000 حرف.');
    }
    expect(update).not.toHaveBeenCalled();
  });

  it('a failed save says so, keeps the text, and is sent again under the same key', async () => {
    update.mockRejectedValueOnce(apiError('INTERNAL', []));
    await renderIn('rtl', panel());
    await open('rtl');
    const before = texts().length;
    await fireEvent.changeText(field(), 'نص جديد');
    await fireEvent.press(button('rtl', SAVE));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(texts().length).toBe(before + 1));
    expect(field().props.value).toBe('نص جديد');
    await fireEvent.press(button('rtl', SAVE));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(2));
    expect(update.mock.calls[1]).toEqual(update.mock.calls[0]);
  });

  // 005:T050 (T043): the two refusals in their words, `chat_blocked` after the student's gender (the
  // pair's, theirs being one while the genders agree); any other cause stays the general failure.
  it.each([
    [
      'gender_mismatch',
      'male',
      'لا يمكن تعديل الملاحظات بعد تصحيح بيانات الحساب، وما كُتب يبقى ظاهرًا.',
    ],
    ['chat_blocked', 'male', 'لا يمكن تعديل الملاحظات ما دام الطالب قد حظرك في الدردشة.'],
    ['chat_blocked', 'female', 'لا يمكن تعديل الملاحظات ما دامت الطالبة قد حظرتك في الدردشة.'],
  ] as const)('a save refused %s (%s) says why', async (cause, gender, words) => {
    teacherOf(gender);
    update.mockRejectedValueOnce(apiError('CONFLICT', [{ path: 'cause', code: cause }]));
    await renderIn('rtl', panel());
    await open('rtl');
    await fireEvent.changeText(field(), 'نص جديد');
    await fireEvent.press(button('rtl', SAVE));
    await waitFor(() => expect(texts()).toContain(words));
    expect(field().props.value).toBe('نص جديد');
  });

  it('a save refused for another cause stays the general failure', async () => {
    update.mockRejectedValueOnce(
      apiError('CONFLICT', [{ path: 'cause', code: 'notes_not_written' }]),
    );
    await renderIn('rtl', panel());
    await open('rtl');
    const before = texts().length;
    await fireEvent.changeText(field(), 'نص جديد');
    await fireEvent.press(button('rtl', SAVE));
    await waitFor(() => expect(texts().length).toBe(before + 1));
    expect(texts()).not.toContain(
      'لا يمكن تعديل الملاحظات بعد تصحيح بيانات الحساب، وما كُتب يبقى ظاهرًا.',
    );
    expect(texts().some((text) => text.includes('حظر'))).toBe(false);
  });

  it('hidden: the sheet says the administration hid it in place of «تظهر هذه الملاحظات للطالب»', async () => {
    serve({ notes: notesOf({ hidden: true }) });
    await renderIn('rtl', panel());
    await open('rtl');
    expect(texts()).not.toContain('تظهر هذه الملاحظات للطالب.');
    expect(texts().filter((text) => text === HIDDEN[0])).toHaveLength(2);
  });
});

describe('the offer’s page (006:T049; 002:T244)', () => {
  const page = (): ReactElement => (
    <QueryClientProvider client={queries}>
      <ProgrammeOfferPage enrollment={enrollment} header={null} onDone={jest.fn()} />
    </QueryClientProvider>
  );

  it('is told the notes are hidden, and is the one place they are written while it is open', async () => {
    serve({ ...AWAITING, notes: notesOf({ hidden: true }) });
    await renderIn('rtl', page());
    expect(await screen.findByText('إرسال العرض')).toBeTruthy();
    expect(texts().filter((text) => text === HIDDEN[0])).toHaveLength(1);
    expect(screen.queryByText(EDIT[0])).toBeNull();
    await cleanup();
    queries.clear();
    teacherOf('male');
    serve(AWAITING);
    await renderIn('rtl', page());
    expect(await screen.findByText('إرسال العرض')).toBeTruthy();
    expect(texts()).not.toContain(HIDDEN[0]);
    expect(screen.queryByText(EDIT[0])).toBeNull();
    await cleanup();
    queries.clear();
    teacherOf('male');
    serve({ ...AWAITING, notes: notesOf() });
    await renderIn('rtl', panel());
    expect(await screen.findByText('كتابة العرض')).toBeTruthy();
    expect(screen.queryByText(EDIT[0])).toBeNull();
  });
});
