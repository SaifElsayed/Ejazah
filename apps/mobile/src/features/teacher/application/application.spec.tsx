// T058 (FR-150, FR-152, FR-155): the application against the boards, in both languages. The three
// steps (the subjects and the qualification; the identity document; one ijazah per subject, sent
// only when every subject has one), the upload of each PDF as it is picked, the first application
// keyed and a reapplication not; the status in each drawn state (in review with its timeline, a
// document asked for, rejected with the way to reapply, approved once, then the payout since B15);
// and the resubmission of what a reviewer asked for. Each ijazah upload sits under its subject's
// name (T110).
//
// 002:T209 (FR-150 as amended, SRS DEC-131): the first step asks the tracks, not the subjects; the
// identity is one upload, «وثيقة هويتك», with its note; with مسار الحفظ alone the ijazah step is
// skipped and the documents step sends; with مسار الإجازة at least one ijazah is required, each a
// riwaya of the list with one PDF, the add hidden at `ijazahsMax`.
//
// T098 (App Store 5.1.1(v)): with the tabs closed, an applicant deletes from the status (in review,
// a document asked for, rejected) and from the request for a document: «حذف الحساب» at the foot
// opens the teacher's deletion; the approved screen leads to the tabs, whose account has its own.
import { QUALIFICATION_MAX_LENGTH } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import {
  inBothDirections,
  nodesOf,
  renderIn,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { formatFullDate, formatNumber } from '../../../lib/formatters';
import { apiError, fakeApi, livePayments } from '../../shared/__tests__/api-double';
import { APPLICATION_QUERY_KEY } from './api';
import { getApplication, startApplication, updateApplication } from './draft';
import {
  ApplicationMoreInfo,
  ApplicationStatus,
  ApplyDocuments,
  ApplyIjazah,
  ApplySubjects,
  ApprovedOnce,
} from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
let mockCanGoBack = false;
let mockCanDismiss = false;
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
    canGoBack: () => mockCanGoBack,
    canDismiss: () => mockCanDismiss,
    dismissAll: () => mockNavigate('dismissAll'),
  },
  Redirect: ({ href }: { href: string }) => {
    mockNavigate(href);
    return null;
  },
}));

jest.mock('expo-crypto', () => ({ randomUUID: () => 'apply-0193a6f0-0000-7000-8000' }));

type Picked = { uri: string; name: string; sizeBytes: number } | null;
const mockPick = jest.fn<() => Promise<Picked>>();
jest.mock('../../../lib/files', () => ({ pickPdf: () => mockPick() }));

jest.mock('../../../lib/time-zone', () => ({ deviceTimeZone: () => 'Africa/Cairo' }));

const QURAN = {
  id: '0193a6f0-0000-7000-8000-0000000000a1',
  nameAr: 'حفظ القرآن',
  nameEn: 'Quran memorization',
};
const TAJWEED = {
  id: '0193a6f0-0000-7000-8000-0000000000a2',
  nameAr: 'التجويد',
  nameEn: 'Tajweed',
};
// 002:T209: two riwayat of the seeded list, as `teacher.credentials.riwayat` answers them.
const HAFS = {
  id: '0193a6f0-0000-7000-8000-0000000000b1',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
  readingAr: 'قراءة عاصم',
  readingEn: 'Asim',
};
const SHUBA = {
  id: '0193a6f0-0000-7000-8000-0000000000b2',
  nameAr: 'شعبة عن عاصم',
  nameEn: 'Shuba from Asim',
  readingAr: 'قراءة عاصم',
  readingEn: 'Asim',
};
const mockRiwayat = jest.fn<() => Promise<unknown>>();
const SUBMITTED = '2026-10-21T09:00:00.000Z';
const DECIDED = '2026-10-23T12:30:00.000Z';

const me = {
  userId: '0193a6f0-0000-7000-8000-000000000002',
  role: 'teacher' as const,
  displayName: 'سارة عادل',
  email: 'sara@example.com',
  gender: 'female' as const,
  dateOfBirth: '1988-05-02',
  preferredLanguage: 'ar' as const,
  timezone: 'Africa/Cairo',
  signInMethod: 'google' as const,
  memberSince: '2026-10-20T09:00:00Z',
  accountStatus: 'active' as const,
  landing: 'teacher_application' as const,
  teacher: {
    applicationStatus: 'in_review' as const,
    verificationStatus: 'pending' as const,
    payout: { configured: false, verified: false },
  },
};

const said = (
  direction: 'rtl' | 'ltr',
  key: MessageKey,
  values?: Record<string, string | number>,
) => translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);
/** T260: the riwaya is a list's row, named by its label and what is chosen. */
const RIWAYA_ROW = new RegExp(ar('teacher.application.ijazahs.riwaya'));

let queries: QueryClient;
const withQueries = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);

const pdf = (name: string, sizeBytes = 2_516_582) => ({ uri: `file:///${name}`, name, sizeBytes });

/** The rendered text, unmarked, in the order it is drawn (T162: a reason sits with its field). */
const textsOf = (rendered: Parameters<typeof nodesOf>[0]) =>
  nodesOf(rendered).flatMap(({ children }) =>
    (children ?? []).flatMap((child) => (typeof child === 'string' ? [unmarked(child)] : [])),
  );

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.catalog.subjects.list.query.mockResolvedValue([QURAN, TAJWEED]);
  mockApi.api.account.me.query.mockResolvedValue(me);
  mockRiwayat.mockReset();
  mockRiwayat.mockResolvedValue({ riwayat: [HAFS, SHUBA], ijazahsMax: 10 });
  Object.assign(mockApi.api.teacher.credentials, { riwayat: { query: mockRiwayat } });
  mockNavigate.mockReset();
  mockCanGoBack = false;
  mockPick.mockReset();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
  startApplication('submit');
});

// 002:T209 (FR-150 as amended, SRS DEC-131): the tracks step replaces the subjects step.
describe('ApplySubjects, the tracks step (002:T209)', () => {
  it('draws step 1, «ما المسارات التي تدرّسها؟» with both tracks, and the qualification field', async () => {
    await inBothDirections(
      withQueries(() => <ApplySubjects />),
      async (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'teacher.application.tracks.label'))).toBeTruthy();
        expect(
          screen.getAllByText(said(direction, 'teacher.application.steps.tracks')).length,
        ).toBeGreaterThan(0);
        expect(
          screen.getByText(said(direction, 'teacher.application.tracks.ijazahTrack')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.application.tracks.recitation')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.application.tracks.qualificationLabel')),
        ).toBeTruthy();
      },
    );
  });

  // Deep review 3, L7-11.
  it('says the qualification’s limit under it once it is passed, spaces around it aside', async () => {
    const said500 = ar('teacher.profile.qualificationTooLong', { max: QUALIFICATION_MAX_LENGTH });
    updateApplication({
      tracks: ['recitation'],
      qualification: ` ${'أ'.repeat(QUALIFICATION_MAX_LENGTH)} `,
    });
    await renderIn('rtl', withQueries(() => <ApplySubjects />)());
    expect(screen.queryByText(said500)).toBeNull();
    await act(async () =>
      updateApplication({ qualification: 'أ'.repeat(QUALIFICATION_MAX_LENGTH + 1) }),
    );
    expect(screen.getByText(said500)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: ar('teacher.application.tracks.next') }).props
        .accessibilityState,
    ).toMatchObject({ disabled: true });
  });

  it('goes on only once a track is chosen and the qualification written, holding the tracks in order', async () => {
    await renderIn('rtl', withQueries(() => <ApplySubjects />)());
    const next = () => screen.getByRole('button', { name: ar('teacher.application.tracks.next') });
    await fireEvent.changeText(screen.getByDisplayValue(''), 'إجازة في رواية حفص عن عاصم');
    await fireEvent.press(next());
    expect(mockNavigate).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText(ar('teacher.application.tracks.recitation')));
    await fireEvent.press(screen.getByText(ar('teacher.application.tracks.ijazahTrack')));
    expect(getApplication().tracks).toEqual(['ijazah_track', 'recitation']);
    await fireEvent.press(screen.getByText(ar('teacher.application.tracks.ijazahTrack')));
    expect(getApplication().tracks).toEqual(['recitation']);
    await fireEvent.press(next());
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/documents');
    expect(getApplication()).toMatchObject({
      tracks: ['recitation'],
      qualification: 'إجازة في رواية حفص عن عاصم',
    });
  });
});

describe('ApplyDocuments', () => {
  function chosen(tracks: readonly ('ijazah_track' | 'recitation')[]) {
    updateApplication({ tracks, qualification: 'إجازة في رواية حفص' });
  }

  it('asks one identity upload, «وثيقة هويتك», with its note and no choice of type (002:T209)', async () => {
    chosen(['ijazah_track']);
    await inBothDirections(
      withQueries(() => <ApplyDocuments />),
      async (_rendered, direction) => {
        expect(
          screen.getByText(said(direction, 'teacher.application.documents.identityUpload')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.application.documents.identityNote')),
        ).toBeTruthy();
        expect(screen.queryByRole('radio')).toBeNull();
        expect(screen.queryByRole('tab')).toBeNull();
      },
    );
  });

  it('uploads the identity PDF as it is picked and, with مسار الإجازة, goes on to the ijazah step', async () => {
    chosen(['ijazah_track', 'recitation']);
    mockPick.mockResolvedValue(pdf('national-id.pdf'));
    await renderIn('rtl', withQueries(() => <ApplyDocuments />)());
    await fireEvent.press(screen.getByText(ar('teacher.application.documents.identityUpload')));
    // 002:T243 (te5): the file's name and size on the row's one line.
    expect(
      await screen.findByText(
        ar('common.file.nameAndSize', {
          name: 'national-id.pdf',
          size: ar('common.file.sizeMb', { size: formatNumber(2.4, 'ar') }),
        }),
      ),
    ).toBeTruthy();
    expect(mockApi.value.client.uploadDocument).toHaveBeenCalledWith(
      'identity',
      expect.objectContaining({ name: 'national-id.pdf' }),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: ar('teacher.application.documents.next') }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/ijazahs');
    expect(mockApi.api.teacher.application.submit.mutate).not.toHaveBeenCalled();
  });

  it('with مسار الحفظ alone skips the ijazah step: two steps, and the application is sent from here with no ijazah', async () => {
    chosen(['recitation']);
    mockPick.mockResolvedValue(pdf('id.pdf'));
    await renderIn('rtl', withQueries(() => <ApplyDocuments />)());
    expect(screen.queryByText(ar('teacher.application.steps.ijazahs'))).toBeNull();
    expect(
      screen.queryByRole('button', { name: ar('teacher.application.documents.next') }),
    ).toBeNull();
    await fireEvent.press(screen.getByText(ar('teacher.application.documents.identityUpload')));
    await screen.findByText('id.pdf', { exact: false });
    await fireEvent.press(
      screen.getByRole('button', { name: ar('teacher.application.ijazahs.submit') }),
    );
    await waitFor(() =>
      expect(mockApi.api.teacher.application.submit.mutate).toHaveBeenCalledWith({
        tracks: ['recitation'],
        qualificationSummary: 'إجازة في رواية حفص',
        identityDocument: expect.objectContaining({
          documentId: '0193a6f0-0000-7000-8000-000000000001',
        }),
        idempotencyKey: 'apply-0193a6f0-0000-7000-8000',
      }),
    );
    expect(mockApi.api.teacher.application.submit.mutate.mock.calls[0]?.[0]).not.toHaveProperty(
      'credentials',
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/status'));
    expect(mockNavigate).not.toHaveBeenCalledWith('/(teacher)/application/ijazahs');
  });

  // Deep review 3, L7-1: the limit is the setting's, named on the row and checked before the upload.
  it('names the limit, and refuses a larger PDF before sending it', async () => {
    const limit = 5 * 1024 * 1024;
    const config = await mockApi.value.client.publicConfig();
    mockApi.value.client.publicConfig.mockResolvedValue({ ...config, uploadMaxBytes: limit });
    chosen(['ijazah_track']);
    mockPick.mockResolvedValue(pdf('id.pdf', limit + 1));
    await renderIn('rtl', withQueries(() => <ApplyDocuments />)());
    const hint = ar('common.file.pdfUpTo', {
      size: ar('common.file.sizeMb', { size: formatNumber(5, 'ar') }),
    });
    expect(await screen.findByText(hint)).toBeTruthy();
    const upload = () => screen.getByText(ar('teacher.application.documents.identityUpload'));
    await fireEvent.press(upload());
    expect(await screen.findByText(ar('chat.thread.tooLarge'))).toBeTruthy();
    expect(mockApi.value.client.uploadDocument).not.toHaveBeenCalled();
    expect(getApplication().identity).toBeUndefined();

    mockPick.mockResolvedValue(pdf('id.pdf', limit));
    await fireEvent.press(upload());
    await waitFor(() => expect(getApplication().identity).toBeDefined());
  });

  it.each([
    ['PAYLOAD_TOO_LARGE', 'chat.thread.tooLarge'],
    ['VALIDATION_FAILED', 'common.file.notPdf'],
  ] as const)('says the server’s %s in its own words (L7-1)', async (code, key) => {
    chosen(['ijazah_track']);
    mockPick.mockResolvedValue(pdf('id.pdf'));
    mockApi.value.client.uploadDocument.mockRejectedValueOnce(apiError(code));
    await renderIn('rtl', withQueries(() => <ApplyDocuments />)());
    await fireEvent.press(screen.getByText(ar('teacher.application.documents.identityUpload')));
    expect(await screen.findByText(ar(key))).toBeTruthy();
    expect(getApplication().identity).toBeUndefined();
  });

  it('waits for the identity PDF, and says so in place when the upload is refused', async () => {
    chosen(['ijazah_track']);
    mockPick.mockResolvedValue(pdf('id.pdf'));
    mockApi.value.client.uploadDocument.mockRejectedValueOnce(apiError('INTERNAL'));
    await renderIn('rtl', withQueries(() => <ApplyDocuments />)());
    await fireEvent.press(
      screen.getByRole('button', { name: ar('teacher.application.documents.next') }),
    );
    expect(mockNavigate).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText(ar('teacher.application.documents.identityUpload')));
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(getApplication().identity).toBeUndefined();
  });
});

describe('ApplyIjazah (002:T209: the ijazahs by riwaya, up to the cap)', () => {
  const IDENTITY = {
    documentId: '0193a6f0-0000-7000-8000-0000000000d1',
    name: 'id.pdf',
    sizeBytes: 1000,
  };
  const held = (riwaya: typeof HAFS, n: number) => ({
    riwayaId: riwaya.id,
    file: {
      documentId: `0193a6f0-0000-7000-8000-0000000000e${n}`,
      name: `${n}.pdf`,
      sizeBytes: 1000,
    },
  });

  function ready(
    tracks: readonly ('ijazah_track' | 'recitation')[] = ['ijazah_track', 'recitation'],
    mode: 'submit' | 'reapply' = 'submit',
  ) {
    startApplication(mode);
    updateApplication({ tracks, qualification: 'إجازة في رواية حفص', identity: IDENTITY });
  }

  it('waits for at least one ijazah with مسار الإجازة, then sends each by its riwaya, keyed', async () => {
    ready();
    mockPick.mockResolvedValueOnce(pdf('hafs.pdf'));
    await renderIn('rtl', withQueries(() => <ApplyIjazah />)());
    const send = () =>
      screen.getByRole('button', { name: ar('teacher.application.ijazahs.submit') });
    expect(await screen.findByText(ar('teacher.application.ijazahs.oneForBoth'))).toBeTruthy();
    await fireEvent.press(send());
    expect(mockApi.api.teacher.application.submit.mutate).not.toHaveBeenCalled();

    await fireEvent.press(await screen.findByRole('button', { name: RIWAYA_ROW }));
    await fireEvent.press(await screen.findByText(HAFS.nameAr));
    await fireEvent.press(screen.getByText(ar('teacher.application.ijazahs.uploadIn')));
    expect(
      await screen.findByText(ar('teacher.application.ijazahs.item', { riwaya: HAFS.nameAr })),
    ).toBeTruthy();
    await fireEvent.press(send());
    await waitFor(() =>
      expect(mockApi.api.teacher.application.submit.mutate).toHaveBeenCalledWith({
        tracks: ['ijazah_track', 'recitation'],
        qualificationSummary: 'إجازة في رواية حفص',
        identityDocument: expect.objectContaining({ documentId: IDENTITY.documentId }),
        credentials: [{ riwayaId: HAFS.id, documentId: '0193a6f0-0000-7000-8000-000000000001' }],
        idempotencyKey: 'apply-0193a6f0-0000-7000-8000',
      }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/status'));
    expect(getApplication().ijazahs).toEqual([]);
  });

  it('offers the riwayat of the list in the picker, and no upload before a riwaya is chosen', async () => {
    ready(['ijazah_track']);
    await renderIn('rtl', withQueries(() => <ApplyIjazah />)());
    await fireEvent.press(await screen.findByRole('button', { name: RIWAYA_ROW }));
    expect(await screen.findByText(HAFS.nameAr)).toBeTruthy();
    expect(screen.getByText(SHUBA.nameAr)).toBeTruthy();
    expect(screen.queryByText(ar('teacher.application.ijazahs.uploadIn'))).toBeNull();
    expect(screen.queryByText(ar('teacher.application.ijazahs.oneForBoth'))).toBeNull();
    await fireEvent.press(screen.getByText(SHUBA.nameAr));
    expect(screen.getByText(ar('teacher.application.ijazahs.uploadIn'))).toBeTruthy();
  });

  it('hides the add at the cap (`ijazahsMax`) and shows it one below', async () => {
    // Planted read, so the very first drawing already knows the cap; a fresh read says the same.
    mockRiwayat.mockResolvedValue({ riwayat: [HAFS, SHUBA], ijazahsMax: 3 });
    queries.setQueryData(['teacher', 'credentials', 'riwayat'], {
      riwayat: [HAFS, SHUBA],
      ijazahsMax: 3,
    });
    ready(['ijazah_track']);
    updateApplication({ ijazahs: [held(HAFS, 1), held(SHUBA, 2), held(HAFS, 3)] });
    await renderIn('rtl', withQueries(() => <ApplyIjazah />)());
    expect(
      await screen.findAllByText(ar('teacher.application.ijazahs.item', { riwaya: HAFS.nameAr })),
    ).toHaveLength(2);
    expect(screen.queryByRole('button', { name: RIWAYA_ROW })).toBeNull();

    await fireEvent.press(screen.getAllByRole('button', { name: ar('common.action.delete') })[0]!);
    expect(getApplication().ijazahs).toHaveLength(2);
    expect(await screen.findByRole('button', { name: RIWAYA_ROW })).toBeTruthy();
  });

  it('reapplies after a rejection through `reapply`, with no key', async () => {
    ready(['ijazah_track'], 'reapply');
    updateApplication({ ijazahs: [held(HAFS, 1)] });
    await renderIn('rtl', withQueries(() => <ApplyIjazah />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.application.ijazahs.submit') }),
    );
    await waitFor(() => expect(mockApi.api.teacher.application.reapply.mutate).toHaveBeenCalled());
    expect(mockApi.api.teacher.application.reapply.mutate.mock.calls[0]?.[0]).not.toHaveProperty(
      'idempotencyKey',
    );
    expect(mockApi.api.teacher.application.submit.mutate).not.toHaveBeenCalled();
  });

  it('keeps the draft and says so when the application is refused', async () => {
    ready(['ijazah_track']);
    updateApplication({ ijazahs: [held(HAFS, 1)] });
    mockApi.api.teacher.application.submit.mutate.mockRejectedValueOnce(apiError('INTERNAL'));
    await renderIn('rtl', withQueries(() => <ApplyIjazah />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.application.ijazahs.submit') }),
    );
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(getApplication().ijazahs).toHaveLength(1);
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe('ApplicationStatus (FR-152)', () => {
  function status(answer: Record<string, unknown>) {
    mockApi.api.teacher.application.get.query.mockResolvedValue({
      callRecorded: false,
      approvedShown: false,
      ...answer,
    });
  }
  const dated = (direction: 'rtl' | 'ltr', instant: string) =>
    formatFullDate(instant, 'Africa/Cairo', direction === 'rtl' ? 'ar' : 'en');

  it('draws in review: received, and the timeline with the submission and the subject count', async () => {
    status({ status: 'in_review', submittedAt: SUBMITTED, subjectCount: 2 });
    await inBothDirections(
      withQueries(() => <ApplicationStatus />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.application.status.receivedTitle')),
        ).toBeTruthy();
        // 002:T243 (te9): the title and its line, no badge.
        expect(screen.queryByText(said(direction, 'status.application.pending'))).toBeNull();
        expect(
          screen.getByText(
            said(direction, 'teacher.application.status.timeline.submittedMeta', {
              date: dated(direction, SUBMITTED),
              count: 2,
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.application.status.timeline.call')),
        ).toBeTruthy();
        // R3 integration, the owner's «Approve all six» item 5 (002:T209): the count is of the
        // ijazahs sent, never of subjects.
        // The English count is isolated (U+2068 2 U+2069) before the word.
        const counted = direction === 'rtl' ? /· إجازتان$/ : /2\u2069 ijazahs$/;
        expect(screen.getByText(counted)).toBeTruthy();
      },
    );
  });

  it('shows a document asked for as a row that opens the request', async () => {
    status({
      status: 'needs_document',
      submittedAt: SUBMITTED,
      subjectCount: 2,
      note: 'نسخة أوضح',
      decidedAt: DECIDED,
    });
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(await screen.findByText(ar('teacher.application.status.moreInfoCard')));
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/more-info');
  });

  it('draws rejected with the reviewer’s note and its date, and starts a reapplication', async () => {
    status({
      status: 'rejected',
      submittedAt: SUBMITTED,
      subjectCount: 2,
      note: 'الوثائق لا تطابق الاسم',
      decidedAt: DECIDED,
    });
    await inBothDirections(
      withQueries(() => <ApplicationStatus />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.application.rejected.heading')),
        ).toBeTruthy();
        expect(screen.getByText('الوثائق لا تطابق الاسم')).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'common.reviewTeam.fromOn', { date: dated(direction, DECIDED) }),
          ),
        ).toBeTruthy();
      },
    );
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(await screen.findByText(ar('teacher.application.rejected.applyAgain')));
    expect(getApplication().mode).toBe('reapply');
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/subjects');
  });

  it('draws approved once: the three next steps, payout and packages linked, «إعداد حساب الاستلام» marks it shown and opens the payout (T078)', async () => {
    livePayments(mockApi);
    status({
      status: 'approved',
      submittedAt: SUBMITTED,
      subjectCount: 2,
      callRecorded: true,
      decidedAt: DECIDED,
    });
    await inBothDirections(
      withQueries(() => <ApplicationStatus />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.application.approved.title')),
        ).toBeTruthy();
        expect(
          await screen.findByText(said(direction, 'teacher.application.approved.payout')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.application.approved.profile')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.application.approved.packages')),
        ).toBeTruthy();
        // The payout button since B15 (T078); the profile's waits for its screen (Phase 2).
        expect(
          screen.getByRole('button', {
            name: said(direction, 'teacher.application.approved.setupPayout'),
          }),
        ).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'teacher.application.approved.profileFirst')),
        ).toBeNull();
        expect(screen.queryByText(said(direction, 'common.action.continue'))).toBeNull();
      },
    );
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.application.approved.setupPayout') }),
    );
    await waitFor(() =>
      expect(mockApi.api.teacher.application.markApprovedShown.mutate).toHaveBeenCalledWith({}),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/payout'));

    mockNavigate.mockReset();
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(await screen.findByText(ar('teacher.application.approved.packages')));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/packages'));
    mockNavigate.mockReset();
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(await screen.findByText(ar('teacher.application.approved.payout')));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/payout'));
    // 002:T266 (PR #185 r1 m14): «أكمل ملفك العام» opens the profile.
    mockNavigate.mockReset();
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(await screen.findByText(ar('teacher.application.approved.profile')));
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/profile'));
  });

  // T255 (SRS DEC-169): with trial payments no gateway can take an account, so nothing asks for one.
  it('with trial payments names no payout: the profile first, then the packages', async () => {
    status({ status: 'approved', submittedAt: SUBMITTED, subjectCount: 2, callRecorded: true });
    await inBothDirections(
      withQueries(() => <ApplicationStatus />),
      async (_rendered, direction) => {
        expect(
          await screen.findByRole('button', {
            name: said(direction, 'teacher.application.approved.profileFirst'),
          }),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.application.approved.packages')),
        ).toBeTruthy();
        for (const key of ['payout', 'payoutHint', 'packagesHint', 'setupPayout'] as const) {
          expect(
            screen.queryByText(said(direction, `teacher.application.approved.${key}`)),
          ).toBeNull();
        }
      },
    );
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.application.approved.profileFirst') }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/profile'));
  });

  // The phones day, 2.17 (2026-12-06): approved with the application's steps still under the screen,
  // «رجوع» from the payout led to them and stayed there.
  it('leaves the application behind: what it opens stands over the tabs, whatever was under it', async () => {
    livePayments(mockApi);
    mockCanDismiss = true;
    status({ status: 'approved', submittedAt: SUBMITTED, subjectCount: 2, callRecorded: true });
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.application.approved.setupPayout') }),
    );
    await waitFor(() =>
      expect(mockNavigate.mock.calls).toEqual([
        ['dismissAll'],
        ['/(teacher)/(tabs)'],
        ['/(teacher)/payout'],
      ]),
    );
    mockCanDismiss = false;
    mockNavigate.mockReset();
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(await screen.findByText(ar('teacher.application.approved.packages')));
    // «باقاتي» is a page over the tabs too (T257), so its «رجوع» leads to them.
    await waitFor(() =>
      expect(mockNavigate.mock.calls).toEqual([['/(teacher)/(tabs)'], ['/(teacher)/packages']]),
    );
  });

  it('sends a person with no application to its first step', async () => {
    status({ status: 'not_started' });
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/subjects'),
    );
  });

  it('shows the identity request above the status while the account is under one (T074)', async () => {
    status({ status: 'in_review', submittedAt: SUBMITTED, subjectCount: 1 });
    queries.setQueryData(ME_QUERY_KEY, { ...me, accountStatus: 'verification_required' });
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(await screen.findByText(ar('account.verifyIdentity.card.title')));
    expect(mockNavigate).toHaveBeenCalledWith('/verify-identity');
  });

  it('says so and offers a retry when the status cannot be read', async () => {
    mockApi.api.teacher.application.get.query.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
  });
});

describe('ApprovedOnce', () => {
  it('opens the approved screen for an approved teacher who has not seen it, and nothing once seen', async () => {
    queries.setQueryData(ME_QUERY_KEY, {
      ...me,
      landing: 'teacher_home',
      teacher: { ...me.teacher, applicationStatus: 'approved', verificationStatus: 'approved' },
    });
    mockApi.api.teacher.application.get.query.mockResolvedValue({
      status: 'approved',
      callRecorded: true,
      approvedShown: false,
    });
    await renderIn('rtl', withQueries(() => <ApprovedOnce />)());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/status'));

    mockNavigate.mockReset();
    mockApi.api.teacher.application.get.query.mockResolvedValue({
      status: 'approved',
      callRecorded: true,
      approvedShown: true,
    });
    queries.setQueryData(APPLICATION_QUERY_KEY, {
      status: 'approved',
      callRecorded: true,
      approvedShown: true,
    });
    await renderIn('rtl', withQueries(() => <ApprovedOnce />)());
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});

describe('ApplicationMoreInfo (FR-152)', () => {
  const waiting = {
    credentialId: '0193a6f0-0000-7000-8000-0000000000c1',
    subject: QURAN,
    status: 'needs_document',
    submittedAt: SUBMITTED,
    note: 'الملف غير واضح',
    document: { sizeBytes: 1000 },
  };
  const fine = {
    ...waiting,
    credentialId: '0193a6f0-0000-7000-8000-0000000000c2',
    subject: TAJWEED,
    status: 'pending',
    note: undefined,
  };

  beforeEach(() => {
    mockApi.api.teacher.application.get.query.mockResolvedValue({
      status: 'needs_document',
      submittedAt: SUBMITTED,
      subjectCount: 2,
      note: 'نحتاج نسخة أوضح من إجازة الحفظ',
      decidedAt: DECIDED,
      callRecorded: false,
      approvedShown: false,
    });
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([waiting, fine]);
  });

  it('draws the note with its date and one replacement per credential asked for', async () => {
    await inBothDirections(
      withQueries(() => <ApplicationMoreInfo />),
      async (_rendered, direction) => {
        expect(await screen.findByText('نحتاج نسخة أوضح من إجازة الحفظ')).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.application.moreInfo.heading')),
        ).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'teacher.application.ijazahs.upload', {
              subject: direction === 'rtl' ? QURAN.nameAr : QURAN.nameEn,
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.queryByText(
            said(direction, 'teacher.application.ijazahs.upload', {
              subject: direction === 'rtl' ? TAJWEED.nameAr : TAJWEED.nameEn,
            }),
          ),
        ).toBeNull();
      },
    );
  });

  // R3 integration, the owner's «Approve all six» item 5 (002:T209, FR-153 as amended): an asked
  // ijazah is named by its riwaya of the list, «رفع إجازة برواية …», never by its subject.
  it('names an asked ijazah by its riwaya of the list, never its subject', async () => {
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([
      { ...waiting, listedRiwaya: { id: HAFS.id, nameAr: HAFS.nameAr, nameEn: HAFS.nameEn } },
      fine,
    ]);
    await inBothDirections(
      withQueries(() => <ApplicationMoreInfo />),
      async (_rendered, direction) => {
        expect(await screen.findByText('نحتاج نسخة أوضح من إجازة الحفظ')).toBeTruthy();
        expect(
          screen.queryByText(
            said(direction, 'teacher.application.ijazahs.upload', {
              subject: direction === 'rtl' ? QURAN.nameAr : QURAN.nameEn,
            }),
          ),
        ).toBeNull();
        expect(
          screen.getByText(
            said(direction, 'teacher.application.moreInfo.uploadIjazah', {
              riwaya: direction === 'rtl' ? HAFS.nameAr : HAFS.nameEn,
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  // PR #174 r1 C2 (002:T209, FR-VERIFY-1 as amended): the identity document asked again is the one
  // upload «وثيقة هويتك» with the note of what the PDF holds, as the application draws it; never the
  // card's two faces alone.
  it('asks the identity document as «وثيقة هويتك» with its note, never the card’s faces alone', async () => {
    await inBothDirections(
      withQueries(() => <ApplicationMoreInfo />),
      async (_rendered, direction) => {
        expect(await screen.findByText('نحتاج نسخة أوضح من إجازة الحفظ')).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.application.documents.identityUpload')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.application.documents.identityNote')),
        ).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'teacher.application.documents.identityHint')),
        ).toBeNull();
      },
    );
  });

  it('goes back to the status when the guard opened it with nothing to go back to', async () => {
    await renderIn('rtl', withQueries(() => <ApplicationMoreInfo />)());
    await screen.findByText('نحتاج نسخة أوضح من إجازة الحفظ');
    await fireEvent.press(screen.getByRole('button', { name: ar('common.a11y.back') }));
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/status');
  });

  it('goes back the way it came when the status screen pushed it', async () => {
    mockCanGoBack = true;
    await renderIn('rtl', withQueries(() => <ApplicationMoreInfo />)());
    await screen.findByText('نحتاج نسخة أوضح من إجازة الحفظ');
    await fireEvent.press(screen.getByRole('button', { name: ar('common.a11y.back') }));
    expect(mockNavigate).toHaveBeenCalledWith('back');
    expect(mockNavigate).not.toHaveBeenCalledWith('/(teacher)/application/status');
  });

  it('resubmits once every asked-for PDF is replaced, and returns to the status', async () => {
    mockPick.mockResolvedValue(pdf('hifz-clear.pdf'));
    await renderIn('rtl', withQueries(() => <ApplicationMoreInfo />)());
    const resubmit = () =>
      screen.getByRole('button', { name: ar('teacher.application.moreInfo.resubmit') });
    await screen.findByText('نحتاج نسخة أوضح من إجازة الحفظ');
    await fireEvent.press(resubmit());
    expect(mockApi.api.teacher.application.resubmit.mutate).not.toHaveBeenCalled();
    await fireEvent.press(
      screen.getByText(ar('teacher.application.ijazahs.upload', { subject: QURAN.nameAr })),
    );
    await screen.findByText('hifz-clear.pdf', { exact: false });
    await fireEvent.press(resubmit());
    await waitFor(() =>
      expect(mockApi.api.teacher.application.resubmit.mutate).toHaveBeenCalledWith({
        credentials: [
          {
            credentialId: waiting.credentialId,
            documentId: '0193a6f0-0000-7000-8000-000000000001',
          },
        ],
      }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/status'));
  });

  // T162: the application keeps its first note (T155), so each asked ijazah carries its own reason.
  it('shows each asked credential’s reason with its field, and keeps it once replaced', async () => {
    const hifz = { ...waiting, note: 'الصفحة الثانية ناقصة' };
    const tajweed = {
      ...waiting,
      credentialId: '0193a6f0-0000-7000-8000-0000000000c3',
      subject: TAJWEED,
      note: 'الختم غير ظاهر',
    };
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([hifz, tajweed]);
    const label = (direction: 'rtl' | 'ltr', subject: typeof QURAN) =>
      unmarked(
        said(direction, 'teacher.application.ijazahs.upload', {
          subject: direction === 'rtl' ? subject.nameAr : subject.nameEn,
        }),
      );
    await inBothDirections(
      withQueries(() => <ApplicationMoreInfo />),
      async (rendered, direction) => {
        await screen.findByText('نحتاج نسخة أوضح من إجازة الحفظ');
        const texts = textsOf(rendered);
        const at = (text: string) => texts.indexOf(text);
        expect(at(label(direction, QURAN))).toBeGreaterThan(-1);
        expect(at(hifz.note)).toBeGreaterThan(at(label(direction, QURAN)));
        expect(at(label(direction, TAJWEED))).toBeGreaterThan(at(hifz.note));
        expect(at(tajweed.note)).toBeGreaterThan(at(label(direction, TAJWEED)));
      },
    );
    mockPick.mockResolvedValue(pdf('hifz-clear.pdf'));
    await renderIn('rtl', withQueries(() => <ApplicationMoreInfo />)());
    await fireEvent.press(
      await screen.findByText(ar('teacher.application.ijazahs.upload', { subject: QURAN.nameAr })),
    );
    await screen.findByText('hifz-clear.pdf', { exact: false });
    expect(screen.getByText(hifz.note)).toBeTruthy();
    expect(screen.getByText(tajweed.note)).toBeTruthy();
  });
});

describe('the deletion with the tabs closed (T098)', () => {
  const DELETE = 'teacher.account.deleteAccount';
  const answers = {
    in_review: { status: 'in_review', submittedAt: SUBMITTED, subjectCount: 2 },
    needs_document: {
      status: 'needs_document',
      submittedAt: SUBMITTED,
      subjectCount: 2,
      note: 'نسخة أوضح',
      decidedAt: DECIDED,
    },
    rejected: {
      status: 'rejected',
      submittedAt: SUBMITTED,
      subjectCount: 2,
      note: 'الوثائق لا تطابق الاسم',
      decidedAt: DECIDED,
    },
  } as const;

  function status(answer: Record<string, unknown>) {
    mockApi.api.teacher.application.get.query.mockResolvedValue({
      callRecorded: false,
      approvedShown: false,
      ...answer,
    });
  }

  for (const [state, answer] of Object.entries(answers)) {
    it(`offers «حذف الحساب» on the status ${state}, opening the teacher's deletion`, async () => {
      status(answer);
      await inBothDirections(
        withQueries(() => <ApplicationStatus />),
        async (_rendered, direction) => {
          expect(await screen.findByRole('button', { name: said(direction, DELETE) })).toBeTruthy();
        },
      );
      await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
      await fireEvent.press(await screen.findByRole('button', { name: ar(DELETE) }));
      expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/account/delete');
      expect(mockNavigate).not.toHaveBeenCalledWith('/(student)/account/delete');
    });
  }

  it('offers none on the approved screen, which leads to the tabs and their account', async () => {
    status({ status: 'approved', submittedAt: SUBMITTED, subjectCount: 2, callRecorded: true });
    await inBothDirections(
      withQueries(() => <ApplicationStatus />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.application.approved.title')),
        ).toBeTruthy();
        expect(screen.queryByRole('button', { name: said(direction, DELETE) })).toBeNull();
      },
    );
  });

  it('offers none while the status is not read yet', async () => {
    mockApi.api.teacher.application.get.query.mockReturnValue(new Promise(() => undefined));
    await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    expect(screen.queryByRole('button', { name: ar(DELETE) })).toBeNull();
  });

  it("offers «حذف الحساب» on the request for a document, opening the teacher's deletion", async () => {
    status(answers.needs_document);
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([]);
    await inBothDirections(
      withQueries(() => <ApplicationMoreInfo />),
      async (_rendered, direction) => {
        expect(await screen.findByRole('button', { name: said(direction, DELETE) })).toBeTruthy();
      },
    );
    await renderIn('rtl', withQueries(() => <ApplicationMoreInfo />)());
    await fireEvent.press(await screen.findByRole('button', { name: ar(DELETE) }));
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/account/delete');
    expect(mockApi.api.teacher.application.resubmit.mutate).not.toHaveBeenCalled();
  });
});
