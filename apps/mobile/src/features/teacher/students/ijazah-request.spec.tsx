// 005:T019 (FR-603, FR-608; contracts/app-surface.md, `teacher.ijazahRequests.preview` and `.send`,
// «Enrollment reads gain», «Live event»): the ijazah request on `TeacherEnrollment`, in both
// languages. An ijazah-track enrollment with no request asks for one; the sheet takes the completion
// date (today unless changed; T038: no language, certificates are Arabic only), previews the
// certificate as it will be filled, sends it keyed and reads the enrollment again; each refusal of
// FR-603 is said in its own words, a missing signature with the way to upload one. The request's
// status: waiting for the student's name, pending, issued with its certificate (opened by its signed
// link, «being prepared» until signed off), rejected with the reason; a live signal of the enrollment
// reads it again.
import type { TeacherStudentsGetOutput } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import {
  colour,
  inBothDirections,
  renderIn,
  styleOf,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatCalendarDate, formatNumber } from '../../../lib/formatters';
import { Rereads } from '../../../lib/live-channel';
import { apiError, fakeApi, type Procedure } from '../../shared/__tests__/api-double';
import { TeacherEnrollment } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const IJAZAH_ID = '0193a6f0-0000-7000-8000-0000000000f1';
const REQUEST_ID = '0193a6f0-0000-7000-8000-0000000000f2';
const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: (route: unknown) => mockPush(route) },
  useLocalSearchParams: () => ({ enrollmentId: ENROLLMENT_ID }),
}));
const mockOpen = jest.fn<(url: string) => Promise<void>>();
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpen(url) }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `request-key-${String(++mockKey)}` }));
// The teacher's today on the device, fixed: the completion date's default and its latest choice.
const TODAY = '2026-11-18';
jest.mock('@ijazah/time/calendar', () => ({
  ...jest.requireActual<object>('@ijazah/time/calendar'),
  calendarDateOfPicked: () => '2026-11-18',
}));

const CAIRO = 'Africa/Cairo';
const QURAN = {
  id: '0193a6f0-0000-7000-8000-0000000000a1',
  nameAr: 'حفظ القرآن',
  nameEn: 'Quran memorization',
};
const SESSION = {
  sessionId: '0193a6f0-0000-7000-8000-000000000501',
  sequenceNumber: 1,
  localDate: '2026-11-11',
  startTimeLocal: '18:00',
  timezone: CAIRO,
  startsAt: '2026-11-11T16:00:00.000Z',
  endsAt: '2026-11-11T16:45:00.000Z',
  status: 'done' as const,
  pendingCancellation: false,
  disputed: false,
};

function enrollment(of: Partial<TeacherStudentsGetOutput> = {}): TeacherStudentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    student: {
      studentId: '0193a6f0-0000-7000-8000-0000000000b9',
      displayName: 'يوسف أحمد',
      displayNameOrNull: 'يوسف أحمد',
      deleted: false,
    },
    summary: { subject: QURAN, track: 'ijazah_track', sessionCount: 1, sessionDurationMinutes: 45 },
    status: 'completed',
    paused: false,
    last: SESSION,
    upcoming: 0,
    completed: 1,
    remaining: 0,
    sessions: [SESSION],
    ijazahRequest: null,
    ...of,
  };
}

const PREVIEW = {
  chain: [['عاصم بن أبي النجود'], ['حفص بن سليمان'], ['أحمد سالم']],
  teacherName: 'أحمد سالم',
  riwaya: 'حفص',
  tariq: 'الشاطبية',
  studentName: 'يوسف أحمد علي',
  dates: { completionDate: '2026-11-11', issueDate: '2026-11-18' },
  // T036: the certificate's own sentences, for the text shown without its picture.
  words: {
    chainLine: '* السند المدون أعلاه متصل من المجيز إلى رسول الله.',
    beforeName: 'أما بعد: فقد قرأ علي / ',
    afterName: ' القرآن الكريم كاملًا غيبًا.',
  },
};
const PAGE = 'cGFnZS0x';

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const statusLine = (direction: Direction, word: MessageKey) =>
  said(direction, 'teacher.enrollment.ijazahRequest.status', { status: said(direction, word) });

let queries: QueryClient;
let preview: Procedure;
let previewImage: jest.Mock<
  (input: unknown, options?: { signal?: AbortSignal }) => Promise<unknown>
>;
let send: Procedure;
let link: Procedure;
const ui = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <TeacherEnrollment />
  </QueryClientProvider>
);
const get = () => mockApi.api.teacher.students.get.query;

beforeEach(() => {
  mockApi = fakeApi();
  preview = jest.fn(async (): Promise<unknown> => PREVIEW);
  // T036: no picture unless a case plants one, so the text's own cases read the text.
  previewImage = jest.fn(async (): Promise<unknown> => ({ pages: null }));
  send = jest.fn(async (): Promise<unknown> => ({ requestId: REQUEST_ID, status: 'pending' }));
  link = jest.fn(async (): Promise<unknown> => ({ link: 'https://files.ijazah.test/i.pdf?s=1' }));
  Object.assign(mockApi.api.teacher, {
    ijazahRequests: {
      preview: { query: preview },
      previewImage: { query: previewImage },
      send: { mutate: send },
    },
  });
  Object.assign(mockApi.api, { certificates: { link: { query: link } } });
  mockPush.mockReset();
  mockOpen.mockReset();
  mockOpen.mockResolvedValue(undefined);
  mockKey = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, {
    userId: '0193a6f0-0000-7000-8000-000000000002',
    timezone: CAIRO,
  });
});

/** Opens the sheet from the enrollment and asks for the preview. */
async function openPreview(direction: Direction): Promise<void> {
  await fireEvent.press(
    await screen.findByText(said(direction, 'teacher.enrollment.ijazah.request')),
  );
  await fireEvent.press(screen.getByText(said(direction, 'teacher.ijazahRequest.preview')));
}

describe('the ijazah request on TeacherEnrollment (FR-603)', () => {
  // T035 (SRS DEC-141; frames «…انتهى، طلب إجازة», «…جارٍ، بلا طلب إجازة»): the request is asked for
  // only once the subscription has ended.
  it('asks for the request on an ended ijazah-track enrollment with none', async () => {
    get().mockResolvedValue(enrollment());
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'teacher.enrollment.ijazah.request')),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'teacher.enrollment.ijazahRequest.endedNote', { gender: 'male' }),
        ),
      ).toBeTruthy();
    });
  });

  it("addresses a woman teacher of her student in the request's note", async () => {
    queries.setQueryData(ME_QUERY_KEY, { gender: 'female', timezone: CAIRO });
    get().mockResolvedValue(enrollment());
    await renderIn('rtl', ui());
    expect(await screen.findByText(/اطلبيها إن رأيتِ أنها أتمّت التسميع عليكِ/u)).toBeTruthy();
  });

  it.each([
    ['with no request', null],
    ['whose request was rejected', { status: 'rejected' as const, reason: 'السند ناقص جيلًا' }],
    [
      'whose ijazah was revoked',
      { status: 'approved' as const, ijazahId: IJAZAH_ID, revoked: true as const },
    ],
  ])('asks for none on a running enrollment %s', async (_name, ijazahRequest) => {
    get().mockResolvedValue(
      enrollment({ status: 'confirmed', next: { ...SESSION, status: 'scheduled' }, ijazahRequest }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(said(direction, 'teacher.enrollment.title'))).toBeTruthy();
      expect((await screen.findAllByText('يوسف أحمد')).length).toBeGreaterThan(0);
      expect(screen.queryByText(said(direction, 'teacher.enrollment.ijazah.request'))).toBeNull();
      // With nothing to say, no empty section stands in its place.
      expect(
        screen.queryAllByText(said(direction, 'teacher.enrollment.ijazah.title')),
      ).toHaveLength(ijazahRequest === null ? 0 : 1);
    });
  });

  it.each(['rtl', 'ltr'] as const)(
    'previews the certificate as it will be filled, sends it keyed and reads the enrollment again (%s)',
    async (direction) => {
      const today = TODAY;
      get()
        .mockResolvedValueOnce(enrollment())
        .mockResolvedValue(enrollment({ ijazahRequest: { status: 'pending' } }));
      await renderIn(direction, ui());
      await fireEvent.press(
        await screen.findByText(said(direction, 'teacher.enrollment.ijazah.request')),
      );
      expect(screen.getByText(formatCalendarDate(today, localeOf(direction)))).toBeTruthy();
      // T038 (SRS DEC-141; FR-LOC-4 as amended): no language choice, the certificate is Arabic.
      expect(screen.queryByText(said(direction, 'account.languages.ar'))).toBeNull();
      expect(screen.queryByText(said(direction, 'account.languages.en'))).toBeNull();
      await fireEvent.press(screen.getByText(said(direction, 'teacher.ijazahRequest.preview')));
      // 003:T136 (rule d): the chain sits behind its row «السند · {n} جيلًا» (the next cases).
      expect(
        await screen.findByText(said(direction, 'common.unit.generations', { count: 3 })),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'teacher.ijazahRequest.riwayaValue', {
            riwaya: 'حفص',
            tariq: 'الشاطبية',
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText('يوسف أحمد علي')).toBeTruthy();
      expect(screen.queryByText(said(direction, 'account.languages.ar'))).toBeNull();
      expect(preview).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        completionDate: today,
      });
      await fireEvent.press(screen.getByText(said(direction, 'teacher.ijazahRequest.send')));
      await waitFor(() =>
        expect(send).toHaveBeenCalledWith({
          enrollmentId: ENROLLMENT_ID,
          completionDate: today,
          idempotencyKey: 'request-key-1',
        }),
      );
      expect(await screen.findByText(statusLine(direction, 'status.ijazah.pending'))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'teacher.ijazahRequest.send'))).toBeNull();
      expect(get()).toHaveBeenCalledTimes(2);
    },
  );

  // 003:T136 (50ب8; frames «طلب إجازة: البيانات», «السند»): the preview's row «السند · {n} جيلًا»
  // (the teacher appended, FR-ISNAD-7) opens the chain page in the sheet: the riwaya and its tariq
  // first, the chain from its origin, the teacher's line in the accent tone with «أنت · يُضاف اسمك
  // عند إصدار الإجازة», the student's with «تُمنح له الإجازة» (لها for a woman teacher's student, the
  // same gender), then the correction line; «رجوع» goes back to the preview.
  describe('the chain page from the request (003:T136)', () => {
    const chainRow = (direction: Direction) =>
      screen.getByRole('button', {
        name: new RegExp(said(direction, 'teacher.ijazahRequest.chain')),
      });

    it('opens the chain from «السند · {n} جيلًا», ending with the teacher and the student, then the correction line', async () => {
      get().mockResolvedValue(enrollment());
      await inBothDirections(ui, async (_rendered, direction) => {
        await openPreview(direction);
        expect(
          await screen.findByText(said(direction, 'common.unit.generations', { count: 3 })),
        ).toBeTruthy();
        expect(screen.queryByText('حفص بن سليمان')).toBeNull();
        await fireEvent.press(chainRow(direction));
        expect(screen.getByText('عاصم بن أبي النجود')).toBeTruthy();
        expect(screen.getByText('حفص بن سليمان')).toBeTruthy();
        const teacherLine = screen.getByText('أحمد سالم');
        expect(styleOf(teacherLine)['color']).toBe(colour('light', 'accent-text'));
        expect(
          screen.getByText(said(direction, 'teacher.ijazahRequest.chainHolderNote')),
        ).toBeTruthy();
        expect(screen.getByText('يوسف أحمد علي')).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'teacher.ijazahRequest.chainRecipientNote', { gender: 'male' }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.ijazahRequest.chainCorrection')),
        ).toBeTruthy();
        // The certificate's rows wait behind the page; «رجوع» brings them back.
        expect(screen.queryByText(said(direction, 'teacher.ijazahRequest.send'))).toBeNull();
        // The page's own «رجوع», the sheet's last (the screen under it has one too).
        await fireEvent.press(
          screen.getAllByRole('button', { name: said(direction, 'common.action.back') }).at(-1)!,
        );
        expect(screen.getByText(said(direction, 'teacher.ijazahRequest.send'))).toBeTruthy();
        expect(screen.queryByText('عاصم بن أبي النجود')).toBeNull();
      });
    });

    it('words the correction line exactly, and puts the riwaya and its tariq before the chain', async () => {
      get().mockResolvedValue(enrollment());
      const rendered = await renderIn('rtl', ui());
      await openPreview('rtl');
      await fireEvent.press(
        await screen.findByRole('button', {
          name: new RegExp(said('rtl', 'teacher.ijazahRequest.chain')),
        }),
      );
      const correction = said('rtl', 'teacher.ijazahRequest.chainCorrection');
      expect(unmarked(correction)).toBe(
        'إن وجدت خطأ في اسم أو ترتيب فراسل الدعم قبل الإرسال؛ الإدارة وحدها تصحّح السند.',
      );
      expect(screen.getByText(correction)).toBeTruthy();
      const texts = JSON.stringify(rendered.toJSON());
      const riwaya = said('rtl', 'teacher.ijazahRequest.riwayaValue', {
        riwaya: 'حفص',
        tariq: 'الشاطبية',
      });
      expect(texts.indexOf(JSON.stringify(riwaya).slice(1, -1))).toBeGreaterThan(-1);
      expect(texts.indexOf(JSON.stringify(riwaya).slice(1, -1))).toBeLessThan(
        texts.indexOf('عاصم بن أبي النجود'),
      );
      expect(texts.indexOf('عاصم بن أبي النجود')).toBeLessThan(texts.indexOf('أحمد سالم'));
      expect(texts.indexOf('أحمد سالم')).toBeLessThan(texts.indexOf('يوسف أحمد علي'));
    });

    it("says «تُمنح لها الإجازة» for a woman teacher's student", async () => {
      get().mockResolvedValue(enrollment());
      queries.setQueryData(ME_QUERY_KEY, {
        userId: '0193a6f0-0000-7000-8000-000000000002',
        timezone: CAIRO,
        gender: 'female',
      });
      await renderIn('rtl', ui());
      await openPreview('rtl');
      await fireEvent.press(
        await screen.findByRole('button', {
          name: new RegExp(said('rtl', 'teacher.ijazahRequest.chain')),
        }),
      );
      expect(
        screen.getByText(
          said('rtl', 'teacher.ijazahRequest.chainRecipientNote', { gender: 'female' }),
        ),
      ).toBeTruthy();
      expect(
        said('rtl', 'teacher.ijazahRequest.chainRecipientNote', { gender: 'female' }),
      ).toContain('تُمنح لها الإجازة');
    });
  });

  it('takes another completion date from the lists', async () => {
    get().mockResolvedValue(enrollment());
    await renderIn('rtl', ui());
    await fireEvent.press(
      await screen.findByText(said('rtl', 'teacher.enrollment.ijazah.request')),
    );
    await fireEvent.press(screen.getByText(formatCalendarDate(TODAY, 'ar')));
    // The lists start at the first session's day: the 11th, the last match being the sheet's.
    await fireEvent.press(screen.getAllByText(formatNumber(11, 'ar')).at(-1)!);
    await fireEvent.press(screen.getByText(said('rtl', 'common.action.done')));
    await fireEvent.press(screen.getByText(said('rtl', 'teacher.ijazahRequest.preview')));
    await waitFor(() =>
      expect(preview).toHaveBeenCalledWith({
        enrollmentId: ENROLLMENT_ID,
        completionDate: '2026-11-11',
      }),
    );
  });

  it.each([
    ['CONFLICT', 'not_active', 'teacher.ijazahRequest.refused.notActive'],
    ['CONFLICT', 'not_ijazah_track', 'teacher.ijazahRequest.refused.notIjazahTrack'],
    ['CONFLICT', 'not_completed', 'teacher.ijazahRequest.refused.notCompleted'],
    ['CONFLICT', 'no_credential', 'teacher.ijazahRequest.refused.noCredential'],
    ['CONFLICT', 'student_barred', 'teacher.ijazahRequest.refused.studentBarred'],
    ['CONFLICT', 'request_open', 'teacher.ijazahRequest.refused.requestOpen'],
    ['CONFLICT', 'already_issued', 'teacher.ijazahRequest.refused.alreadyIssued'],
    ['VALIDATION_FAILED', 'in_future', 'teacher.ijazahRequest.refused.inFuture'],
  ] as const)('says the send refused %s %s in its own words', async (code, reason, key) => {
    get().mockResolvedValue(enrollment());
    send.mockRejectedValue(
      apiError(code, [
        { path: code === 'CONFLICT' ? 'enrollmentId' : 'completionDate', code: reason },
      ]),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      await openPreview(direction);
      await fireEvent.press(await screen.findByText(said(direction, 'teacher.ijazahRequest.send')));
      expect(await screen.findByText(said(direction, key))).toBeTruthy();
    });
  });

  it('says a preview refused in its own words', async () => {
    get().mockResolvedValue(enrollment());
    preview.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'enrollmentId', code: 'no_credential' }]),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      await openPreview(direction);
      expect(
        await screen.findByText(said(direction, 'teacher.ijazahRequest.refused.noCredential')),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'teacher.ijazahRequest.send'))).toBeNull();
    });
  });

  it('says a missing signature with the way to upload one', async () => {
    get().mockResolvedValue(enrollment());
    send.mockRejectedValue(apiError('CONFLICT', [{ path: 'enrollmentId', code: 'no_signature' }]));
    await inBothDirections(ui, async (_rendered, direction) => {
      await openPreview(direction);
      await fireEvent.press(await screen.findByText(said(direction, 'teacher.ijazahRequest.send')));
      expect(
        await screen.findByText(said(direction, 'teacher.ijazahRequest.blocked.title')),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'teacher.ijazahRequest.blocked.text', { student: 'يوسف أحمد' }),
        ),
      ).toBeTruthy();
      mockPush.mockClear();
      await fireEvent.press(
        screen.getByText(said(direction, 'teacher.ijazahRequest.blocked.upload')),
      );
      expect(mockPush).toHaveBeenCalledWith('/(teacher)/account/signature');
    });
  });
});

// T036 (SRS DEC-141; FR-603, FR-IJAZAH-15 as amended; the owner's answer of 2026-12-15: the preview is
// the picture, the text only when it could not be drawn; frames «طلب إجازة: المعاينة»).
describe('the certificate’s picture before the request is sent (T036)', () => {
  const picture = (direction: Direction) =>
    said(direction, 'teacher.ijazahRequest.previewAlt', {
      student: 'يوسف أحمد علي',
      subject: direction === 'rtl' ? QURAN.nameAr : QURAN.nameEn,
      riwaya: 'حفص',
      teacher: 'أحمد سالم',
    });
  const closing = `${PREVIEW.words.beforeName}يوسف أحمد علي${PREVIEW.words.afterName}`;
  /** The send, only when it is held or open as the case says. */
  const sendButton = (direction: Direction, disabled = false) =>
    screen.getByRole('button', {
      name: said(direction, 'teacher.ijazahRequest.send'),
      disabled,
    });
  const loading = (direction: Direction) => said(direction, 'teacher.ijazahRequest.previewLoading');
  /** The answer of `previewImage`, given when the case says. */
  function held() {
    let answer: (value: unknown) => void = () => undefined;
    let refuse: (error: unknown) => void = () => undefined;
    const promise = new Promise<unknown>((resolve, reject) => {
      answer = resolve;
      refuse = reject;
    });
    return { promise, answer, refuse };
  }
  /** The link to «السند» under the picture, and the correction line it comes with. */
  const chainLink = (direction: Direction) =>
    screen.queryByRole('button', { name: said(direction, 'teacher.ijazahRequest.chain') });
  const corrections = (direction: Direction) =>
    screen.queryAllByText(said(direction, 'teacher.ijazahRequest.chainCorrection'));
  /** «رجوع» of the sheet, its last (the screen under it has one too). */
  const back = (direction: Direction) =>
    fireEvent.press(
      screen.getAllByRole('button', { name: said(direction, 'common.action.back') }).at(-1)!,
    );
  function expectNoText(direction: Direction): void {
    expect(screen.queryByText(said(direction, 'teacher.ijazahRequest.riwaya'))).toBeNull();
    expect(screen.queryByText(said(direction, 'common.unit.generations', { count: 3 }))).toBeNull();
    expect(screen.queryByText(PREVIEW.words.chainLine)).toBeNull();
    expect(screen.queryByText(closing)).toBeNull();
  }

  it('loads with no text and no send, then shows the picture alone and sends', async () => {
    get().mockResolvedValue(enrollment());
    await inBothDirections(ui, async (_rendered, direction) => {
      const image = held();
      previewImage.mockReturnValueOnce(image.promise);
      await openPreview(direction);
      expect(await screen.findByText(loading(direction))).toBeTruthy();
      expect(previewImage.mock.lastCall?.[0]).toEqual({
        enrollmentId: ENROLLMENT_ID,
        completionDate: TODAY,
      });
      expectNoText(direction);
      expect(sendButton(direction, true)).toBeTruthy();
      await act(async () => image.answer({ pages: [PAGE, 'cGFnZS0y'] }));
      const pages = screen.getAllByLabelText(picture(direction));
      expect(pages.map((page) => page.props['source'])).toEqual([
        { uri: `data:image/png;base64,${PAGE}` },
        { uri: 'data:image/png;base64,cGFnZS0y' },
      ]);
      expect(screen.queryByText(loading(direction))).toBeNull();
      expect(screen.getByText(said(direction, 'teacher.ijazahRequest.previewNote'))).toBeTruthy();
      expectNoText(direction);
      expect(sendButton(direction)).toBeTruthy();
      send.mockClear();
      await fireEvent.press(sendButton(direction));
      await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    });
  });

  it('opens the picture larger and comes back to it', async () => {
    get().mockResolvedValue(enrollment());
    previewImage.mockResolvedValue({ pages: [PAGE] });
    await renderIn('rtl', ui());
    await openPreview('rtl');
    await fireEvent.press(await screen.findByLabelText(picture('rtl')));
    const large = screen.getByLabelText(picture('rtl'));
    expect(Number(styleOf(large)['width'])).toBeGreaterThan(750);
    expect(screen.queryByText(said('rtl', 'teacher.ijazahRequest.send'))).toBeNull();
    await fireEvent.press(
      screen.getAllByRole('button', { name: said('rtl', 'common.action.back') }).at(-1)!,
    );
    expect(screen.getByLabelText(picture('rtl'))).toBeTruthy();
    expect(sendButton('rtl')).toBeTruthy();
    expect(previewImage).toHaveBeenCalledTimes(1);
  });

  // The owner's answer of 2026-12-15: the correction line under the picture, with a link to «السند».
  it('says under the picture where a wrong name is corrected, and opens «السند» and comes back to the same picture', async () => {
    get().mockResolvedValue(enrollment());
    await inBothDirections(ui, async (_rendered, direction) => {
      const image = held();
      previewImage.mockClear();
      previewImage.mockReturnValueOnce(image.promise);
      await openPreview(direction);
      await screen.findByText(loading(direction));
      expect(corrections(direction)).toHaveLength(0);
      expect(chainLink(direction)).toBeNull();
      await act(async () => image.answer({ pages: [PAGE] }));
      expect(corrections(direction)).toHaveLength(1);
      await fireEvent.press(chainLink(direction)!);
      expect(screen.getByText('عاصم بن أبي النجود')).toBeTruthy();
      expect(corrections(direction)).toHaveLength(1);
      expect(screen.queryByLabelText(picture(direction))).toBeNull();
      await back(direction);
      expect(screen.queryByText('عاصم بن أبي النجود')).toBeNull();
      expect(screen.getByLabelText(picture(direction))).toBeTruthy();
      expect(corrections(direction)).toHaveLength(1);
      expect(sendButton(direction)).toBeTruthy();
      expect(previewImage).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps a request on its way held while «السند» is read', async () => {
    get().mockResolvedValue(enrollment());
    previewImage.mockResolvedValue({ pages: [PAGE] });
    send.mockClear();
    send.mockReturnValueOnce(held().promise);
    await renderIn('rtl', ui());
    await openPreview('rtl');
    await screen.findByLabelText(picture('rtl'));
    await fireEvent.press(sendButton('rtl'));
    expect(chainLink('rtl')).toBeTruthy();
    await fireEvent.press(chainLink('rtl')!);
    await back('rtl');
    expect(screen.getByLabelText(picture('rtl'))).toBeTruthy();
    await fireEvent.press(sendButton('rtl', true));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('shows the text with the certificate’s sentences when it was not drawn, with the send open', async () => {
    get().mockResolvedValue(enrollment());
    await inBothDirections(ui, async (_rendered, direction) => {
      await openPreview(direction);
      expect(await screen.findByText(closing)).toBeTruthy();
      expect(screen.getByText(PREVIEW.words.chainLine)).toBeTruthy();
      expect(screen.getByText(said(direction, 'teacher.ijazahRequest.riwaya'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'common.state.loadError'))).toBeTruthy();
      expect(screen.queryByLabelText(picture(direction))).toBeNull();
      expect(sendButton(direction)).toBeTruthy();
      // The correction line is on the «السند» page alone here, once.
      expect(corrections(direction)).toHaveLength(0);
      await fireEvent.press(
        screen.getByText(said(direction, 'common.unit.generations', { count: 3 })),
      );
      expect(corrections(direction)).toHaveLength(1);
    });
  });

  it('loads the picture again on the retry, and the picture takes the text’s place', async () => {
    get().mockResolvedValue(enrollment());
    await inBothDirections(ui, async (_rendered, direction) => {
      const image = held();
      previewImage.mockRejectedValueOnce(new Error('network')).mockReturnValueOnce(image.promise);
      await openPreview(direction);
      await screen.findByText(closing);
      await fireEvent.press(screen.getByText(said(direction, 'common.action.retry')));
      expect(screen.getByText(loading(direction))).toBeTruthy();
      expectNoText(direction);
      await act(async () => image.answer({ pages: [PAGE] }));
      expect(screen.getByLabelText(picture(direction))).toBeTruthy();
      expectNoText(direction);
      expect(screen.queryByText(said(direction, 'common.state.loadError'))).toBeNull();
    });
  });

  it('says the picture’s refusal in its own words, with no retry', async () => {
    get().mockResolvedValue(enrollment());
    previewImage.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'enrollmentId', code: 'no_signature' }]),
    );
    await renderIn('rtl', ui());
    await openPreview('rtl');
    expect(
      await screen.findByText(said('rtl', 'teacher.ijazahRequest.blocked.title')),
    ).toBeTruthy();
    expect(screen.queryByText(said('rtl', 'common.action.retry'))).toBeNull();
    expect(screen.getByText(closing)).toBeTruthy();
  });

  it('leaves a blank where the student has set no name', async () => {
    get().mockResolvedValue(enrollment());
    preview.mockResolvedValue({ ...PREVIEW, studentName: null });
    await renderIn('rtl', ui());
    await openPreview('rtl');
    expect(
      await screen.findByText(`${PREVIEW.words.beforeName}……${PREVIEW.words.afterName}`),
    ).toBeTruthy();
  });

  it('stops waiting once the teacher goes back, and an answer come late changes nothing', async () => {
    get().mockResolvedValue(enrollment());
    const image = held();
    previewImage.mockReturnValueOnce(image.promise);
    await renderIn('rtl', ui());
    await openPreview('rtl');
    await screen.findByText(loading('rtl'));
    await fireEvent.press(
      screen.getAllByRole('button', { name: said('rtl', 'common.action.back') }).at(-1)!,
    );
    expect(previewImage.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
    // Another look, its own picture still loading, keeps loading when the first answers.
    previewImage.mockReturnValueOnce(held().promise);
    await fireEvent.press(screen.getByText(said('rtl', 'teacher.ijazahRequest.preview')));
    await screen.findByText(loading('rtl'));
    await act(async () => image.answer({ pages: [PAGE] }));
    expect(screen.queryByLabelText(picture('rtl'))).toBeNull();
    expect(screen.getByText(loading('rtl'))).toBeTruthy();
  });

  it('stops waiting when the screen closes', async () => {
    get().mockResolvedValue(enrollment());
    previewImage.mockReturnValueOnce(held().promise);
    const { unmount } = await renderIn('rtl', ui());
    await openPreview('rtl');
    await screen.findByText(loading('rtl'));
    await unmount();
    expect(previewImage.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
  });
});

describe('the ijazah request’s status on TeacherEnrollment (FR-608)', () => {
  it.each([
    ['awaiting_student_name', 'teacher.enrollment.ijazahRequest.awaitingName'],
    ['pending', 'status.ijazah.pending'],
  ] as const)('draws a request %s with its status, and no new request', async (status, word) => {
    get().mockResolvedValue(enrollment({ ijazahRequest: { status } }));
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(statusLine(direction, word))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'teacher.enrollment.ijazah.request'))).toBeNull();
    });
  });

  it('draws an issued request with its certificate, opened by its signed link', async () => {
    get().mockResolvedValue(
      enrollment({ ijazahRequest: { status: 'approved', ijazahId: IJAZAH_ID } }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(statusLine(direction, 'status.ijazah.issued'))).toBeTruthy();
      mockOpen.mockClear();
      await fireEvent.press(screen.getByText(said(direction, 'teacher.enrollment.ijazah.view')));
      await waitFor(() =>
        expect(mockOpen).toHaveBeenCalledWith('https://files.ijazah.test/i.pdf?s=1'),
      );
    });
    expect(link).toHaveBeenCalledWith({ ijazahId: IJAZAH_ID });
  });

  it('says an issued certificate not yet signed off is being prepared', async () => {
    get().mockResolvedValue(
      enrollment({ ijazahRequest: { status: 'approved', ijazahId: IJAZAH_ID } }),
    );
    link.mockRejectedValue(apiError('CONFLICT', [{ path: 'ijazahId', code: 'not_ready' }]));
    await inBothDirections(ui, async (_rendered, direction) => {
      await fireEvent.press(
        await screen.findByText(said(direction, 'teacher.enrollment.ijazah.view')),
      );
      expect(
        await screen.findByText(said(direction, 'teacher.enrollment.ijazahRequest.preparing')),
      ).toBeTruthy();
      expect(mockOpen).not.toHaveBeenCalled();
    });
  });

  it('draws a rejected request with its reason, and asks for a new one', async () => {
    get().mockResolvedValue(
      enrollment({ ijazahRequest: { status: 'rejected', reason: 'السند ناقص جيلًا' } }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(await screen.findByText(statusLine(direction, 'status.ijazah.rejected'))).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'teacher.enrollment.ijazahRequest.rejectedReason', {
            reason: 'السند ناقص جيلًا',
          }),
        ),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'teacher.enrollment.ijazah.request'))).toBeTruthy();
    });
  });

  it('reads the enrollment again on a live signal and draws the new status', async () => {
    get()
      .mockResolvedValueOnce(enrollment({ ijazahRequest: { status: 'awaiting_student_name' } }))
      .mockResolvedValue(enrollment({ ijazahRequest: { status: 'pending' } }));
    await renderIn('rtl', ui());
    expect(
      await screen.findByText(statusLine('rtl', 'teacher.enrollment.ijazahRequest.awaitingName')),
    ).toBeTruthy();
    const rereads = new Rereads(queries);
    await act(async () => {
      rereads.signal({ type: 'enrollment', enrollmentId: ENROLLMENT_ID });
    });
    expect(await screen.findByText(statusLine('rtl', 'status.ijazah.pending'))).toBeTruthy();
    expect(get()).toHaveBeenCalledTimes(2);
    rereads.dispose();
  });
});
