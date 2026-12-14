// T059 (FR-153, FR-ISNAD-1, FR-ISNAD-5, FR-PROFILE-11): the teacher's credentials against the
// boards, in both languages. One card per credential: the subject, the status, the transcription
// and the chain read-only on an approved one (the middle folded when long, the holder last), the
// date sent on a waiting one, the PDF row named after its subject; a credential waiting on a
// document opens its request, whose new PDF is sent with `replaceDocument`; a subject is added by
// choosing it (the subjects already held disabled with their status) and uploading its PDF. A
// rejected credential shows the reviewer's reason (T110).
//
// 002:T209 (FR-153 as amended): «إجازاتي» names each ijazah by its listed riwaya; «إضافة إجازة» takes a
// riwaya of the list and one PDF, and is hidden once the held ijazahs reach `ijazahsMax`.
//
// 002:T209 (the owner's «Approve all six», 1, 2026-12-14): beside the ijazahs, «مساراتك» lists the
// tracks `teacher.profile.get` answers (مسار الإجازة, then مسار الحفظ); with none, or an older server
// that sends no `tracks`, no heading is drawn.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { formatFullDate } from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { AddSubject, CredentialNeedsDocument, TeacherCredentials } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
  },
  useLocalSearchParams: () => mockParams,
}));

const mockOpenUrl = jest.fn(async (_url: string) => true);
jest.mock('expo-linking', () => ({ openURL: (url: string) => mockOpenUrl(url) }));

type Picked = { uri: string; name: string; sizeBytes: number } | null;
const mockPick = jest.fn<() => Promise<Picked>>();
jest.mock('../../../lib/files', () => ({ pickPdf: () => mockPick() }));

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
const QIRAAT = { id: '0193a6f0-0000-7000-8000-0000000000a3', nameAr: 'القراءات', nameEn: 'Qiraat' };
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
const listed = ({ id, nameAr, nameEn }: typeof HAFS) => ({ id, nameAr, nameEn });
const mockRiwayat = jest.fn<() => Promise<unknown>>();
const SENT = '2026-10-21T09:00:00.000Z';
const REVIEWED = '2026-10-22T10:15:00.000Z';

const generations = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    position: index + 1,
    names: [`جيل ${index + 1}`],
  }));

const approved = {
  credentialId: '0193a6f0-0000-7000-8000-0000000000c1',
  subject: QURAN,
  status: 'approved',
  submittedAt: SENT,
  reviewedAt: REVIEWED,
  holderName: 'سارة عادل',
  riwaya: 'حفص عن عاصم',
  tariq: 'الشاطبية',
  chain: generations(9),
  document: { sizeBytes: 2_516_582 },
  listedRiwaya: listed(HAFS),
};
const pending = {
  credentialId: '0193a6f0-0000-7000-8000-0000000000c2',
  subject: TAJWEED,
  status: 'pending',
  submittedAt: SENT,
  document: {},
  listedRiwaya: listed(SHUBA),
};
const waiting = {
  credentialId: '0193a6f0-0000-7000-8000-0000000000c3',
  subject: QIRAAT,
  status: 'needs_document',
  submittedAt: SENT,
  reviewedAt: REVIEWED,
  note: 'الملف غير واضح',
  document: { sizeBytes: 1000 },
};
const rejected = {
  credentialId: '0193a6f0-0000-7000-8000-0000000000c4',
  subject: TAJWEED,
  status: 'rejected',
  submittedAt: SENT,
  reviewedAt: REVIEWED,
  note: 'لا تطابق الاسم',
  document: { sizeBytes: 1000 },
  listedRiwaya: listed(SHUBA),
};

/** 002:T209: `teacher.profile.get` as it answers; `tracks` planted by the cases that read it. */
const profile = {
  displayName: 'سارة عادل',
  bio: '',
  qualificationSummary: 'إجازة في حفظ القرآن',
  gender: 'female' as const,
  published: true,
};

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
  landing: 'teacher_home' as const,
  teacher: {
    applicationStatus: 'approved' as const,
    verificationStatus: 'approved' as const,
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
const named = (direction: 'rtl' | 'ltr', subject: { nameAr: string; nameEn: string }) =>
  direction === 'rtl' ? subject.nameAr : subject.nameEn;
/** «إجازة برواية …», how «إجازاتي» names an ijazah by its listed riwaya (002:T209). */
const byRiwaya = (direction: 'rtl' | 'ltr', riwaya: typeof HAFS) =>
  said(direction, 'common.format.ijazahIn', { riwaya: named(direction, riwaya) });

let queries: QueryClient;
const withQueries = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.teacher.credentials.list.query.mockResolvedValue([approved, pending, waiting]);
  mockApi.api.catalog.subjects.list.query.mockResolvedValue([QURAN, TAJWEED, QIRAAT]);
  mockApi.api.teacher.profile.get.query.mockResolvedValue(profile);
  mockRiwayat.mockReset();
  mockRiwayat.mockResolvedValue({ riwayat: [HAFS, SHUBA], ijazahsMax: 10 });
  Object.assign(mockApi.api.teacher.credentials, { riwayat: { query: mockRiwayat } });
  mockNavigate.mockReset();
  mockPick.mockReset();
  mockOpenUrl.mockClear();
  mockParams = {};
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

describe('TeacherCredentials', () => {
  it('names each ijazah by its listed riwaya: the approved one with its tariq and its chain, the waiting ones with their date (002:T209)', async () => {
    await inBothDirections(
      withQueries(() => <TeacherCredentials />),
      async (_rendered, direction) => {
        expect(await screen.findByText(byRiwaya(direction, HAFS))).toBeTruthy();
        expect(screen.getByText(byRiwaya(direction, SHUBA))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.credentials.tariqLine', { tariq: 'الشاطبية' })),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'status.credential.approved'))).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'teacher.credentials.verifiedOn', {
              date: formatFullDate(REVIEWED, 'Africa/Cairo', direction === 'rtl' ? 'ar' : 'en'),
              count: 9,
            }),
          ),
        ).toBeTruthy();
        // Nine generations and the holder: 10 lines, none folded (003:T136's `Chain` folds past
        // 6 + 4 + 1; rule d).
        expect(screen.getByText('جيل 1')).toBeTruthy();
        expect(screen.getByText('جيل 5')).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'teacher.credentials.chainShowMore', { count: 1 })),
        ).toBeNull();
        expect(screen.getByText('جيل 9')).toBeTruthy();
        expect(screen.getByText('سارة عادل')).toBeTruthy();

        expect(screen.getByText(said(direction, 'status.credential.pending'))).toBeTruthy();
        expect(
          screen.getAllByText(
            said(direction, 'teacher.credentials.submittedOn', {
              date: formatFullDate(SENT, 'Africa/Cairo', direction === 'rtl' ? 'ar' : 'en'),
            }),
          ).length,
        ).toBeGreaterThan(0);
        expect(
          screen.getByText(
            said(direction, 'teacher.credentials.fileName', { subject: named(direction, SHUBA) }),
          ),
        ).toBeTruthy();
        // An old credential the administration has not linked yet keeps its subject's name.
        expect(screen.getByText(named(direction, QIRAAT))).toBeTruthy();
        // The subject is no longer an ijazah's name once it has a riwaya.
        expect(screen.queryByText(named(direction, QURAN))).toBeNull();
      },
    );
  });

  it('shows a rejected credential with the reviewer’s reason (T110)', async () => {
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([approved, rejected]);
    await inBothDirections(
      withQueries(() => <TeacherCredentials />),
      async (_rendered, direction) => {
        expect(await screen.findByText(byRiwaya(direction, SHUBA))).toBeTruthy();
        expect(screen.getByText(said(direction, 'status.credential.rejected'))).toBeTruthy();
        expect(screen.getByText('لا تطابق الاسم')).toBeTruthy();
      },
    );
  });

  it('opens a credential waiting on a document, and «إضافة إجازة»', async () => {
    await renderIn('rtl', withQueries(() => <TeacherCredentials />)());
    await fireEvent.press(await screen.findByText(ar('status.credential.needsDocument')));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(teacher)/credentials/[id]',
      params: { id: waiting.credentialId },
    });
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.credentials.addIjazah') }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/credentials/add');
  });

  it('hides «إضافة إجازة» at the cap (`ijazahsMax`), a rejected ijazah not counted (002:T209)', async () => {
    // Planted read, so the very first drawing already knows the cap; a fresh read says the same.
    mockRiwayat.mockResolvedValue({ riwayat: [HAFS, SHUBA], ijazahsMax: 3 });
    queries.setQueryData(['teacher', 'credentials', 'riwayat'], {
      riwayat: [HAFS, SHUBA],
      ijazahsMax: 3,
    });
    queries.setQueryData(['teacher', 'credentials'], [approved, pending, waiting]);
    await renderIn('rtl', withQueries(() => <TeacherCredentials />)());
    expect(await screen.findByText(byRiwaya('rtl', HAFS))).toBeTruthy();
    expect(screen.queryByRole('button', { name: ar('teacher.credentials.addIjazah') })).toBeNull();
    await waitFor(() => expect(mockApi.api.teacher.credentials.list.query).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: ar('teacher.credentials.addIjazah') })).toBeNull();
  });

  it('shows «إضافة إجازة» one below the cap', async () => {
    mockRiwayat.mockResolvedValue({ riwayat: [HAFS, SHUBA], ijazahsMax: 3 });
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([approved, pending, rejected]);
    await renderIn('rtl', withQueries(() => <TeacherCredentials />)());
    expect(
      await screen.findByRole('button', { name: ar('teacher.credentials.addIjazah') }),
    ).toBeTruthy();
  });

  it('opens the approved PDF through a signed link', async () => {
    mockApi.api.teacher.credentials.documentLink.query.mockResolvedValue({
      url: 'https://storage.test/one.pdf?sig=1',
      expiresAt: '2026-10-21T09:05:00Z',
    });
    await renderIn('rtl', withQueries(() => <TeacherCredentials />)());
    await fireEvent.press(
      (await screen.findAllByRole('button', { name: ar('teacher.credentials.a11y.openFile') }))[0]!,
    );
    await waitFor(() =>
      expect(mockOpenUrl).toHaveBeenCalledWith('https://storage.test/one.pdf?sig=1'),
    );
    expect(mockApi.api.teacher.credentials.documentLink.query).toHaveBeenCalledWith({
      credentialId: approved.credentialId,
    });
  });

  it('says so and offers a retry when the list cannot be read', async () => {
    mockApi.api.teacher.credentials.list.query.mockRejectedValue(apiError('INTERNAL'));
    await renderIn('rtl', withQueries(() => <TeacherCredentials />)());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
  });
});

describe('«مساراتك» on «إجازاتي» (002:T209)', () => {
  const tracksTitle = (direction: 'rtl' | 'ltr') =>
    said(direction, 'teacher.credentials.tracksTitle');
  const ijazahTrack = (direction: 'rtl' | 'ltr') =>
    said(direction, 'teacher.application.tracks.ijazahTrack');
  const recitation = (direction: 'rtl' | 'ltr') =>
    said(direction, 'teacher.application.tracks.recitation');

  it('lists both tracks under «مساراتك», مسار الإجازة first', async () => {
    mockApi.api.teacher.profile.get.query.mockResolvedValue({
      ...profile,
      tracks: ['recitation', 'ijazah_track'],
    });
    await inBothDirections(
      withQueries(() => <TeacherCredentials />),
      async (_rendered, direction) => {
        expect(await screen.findByRole('header', { name: tracksTitle(direction) })).toBeTruthy();
        const names = [ijazahTrack(direction), recitation(direction)];
        const drawn = screen
          .getAllByText(new RegExp(`^(${names.join('|')})$`))
          .map((node) => node.props.children as string);
        expect(drawn).toEqual(names);
      },
    );
  });

  it('lists the one track the teacher is shown on', async () => {
    mockApi.api.teacher.profile.get.query.mockResolvedValue({ ...profile, tracks: ['recitation'] });
    await renderIn('rtl', withQueries(() => <TeacherCredentials />)());
    expect(await screen.findByRole('header', { name: tracksTitle('rtl') })).toBeTruthy();
    expect(screen.getByText(recitation('rtl'))).toBeTruthy();
    expect(screen.queryByText(ijazahTrack('rtl'))).toBeNull();
  });

  for (const [when, answer] of [
    ['with no track', { ...profile, tracks: [] }],
    ['when the server sends none', profile],
  ] as const) {
    it(`draws no «مساراتك» ${when}`, async () => {
      mockApi.api.teacher.profile.get.query.mockResolvedValue(answer);
      await renderIn('rtl', withQueries(() => <TeacherCredentials />)());
      expect(await screen.findByText(byRiwaya('rtl', HAFS))).toBeTruthy();
      await waitFor(() =>
        expect(queries.getQueryState(['teacher', 'profile'])?.status).toBe('success'),
      );
      expect(screen.queryByText(tracksTitle('rtl'))).toBeNull();
      expect(screen.queryByText(recitation('rtl'))).toBeNull();
      expect(screen.queryByText(ijazahTrack('rtl'))).toBeNull();
    });
  }
});

describe('CredentialNeedsDocument', () => {
  it('draws the request with the reviewer’s note and the current file, and sends a new PDF', async () => {
    mockParams = { id: waiting.credentialId };
    mockPick.mockResolvedValue({ uri: 'file:///clear.pdf', name: 'clear.pdf', sizeBytes: 3000 });
    await inBothDirections(
      withQueries(() => <CredentialNeedsDocument />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'teacher.credentials.credential.title', {
              subject: named(direction, QIRAAT),
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText('الملف غير واضح')).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.credentials.credential.currentFile')),
        ).toBeTruthy();
      },
    );
    await renderIn('rtl', withQueries(() => <CredentialNeedsDocument />)());
    await fireEvent.press(
      await screen.findByRole('button', {
        name: ar('teacher.credentials.credential.uploadAnother'),
      }),
    );
    await waitFor(() =>
      expect(mockApi.api.teacher.credentials.replaceDocument.mutate).toHaveBeenCalledWith({
        credentialId: waiting.credentialId,
        documentId: '0193a6f0-0000-7000-8000-000000000001',
      }),
    );
    expect(mockApi.value.client.uploadDocument).toHaveBeenCalledWith(
      'credential',
      expect.objectContaining({ name: 'clear.pdf' }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
  });

  // R3 integration, the owner's «Approve all six» item 5 (002:T209, FR-153 as amended): the request
  // names the ijazah «إجازة برواية …» by its riwaya of the list, its file the same way, never the subject.
  it('names the asked ijazah and its file by the riwaya of the list, never its subject', async () => {
    mockParams = { id: waiting.credentialId };
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([
      approved,
      { ...waiting, listedRiwaya: listed(HAFS) },
    ]);
    await inBothDirections(
      withQueries(() => <CredentialNeedsDocument />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(
            said(direction, 'teacher.credentials.fileName', { subject: named(direction, HAFS) }),
          ),
        ).toBeTruthy();
        expect(screen.queryByText(new RegExp(named(direction, QIRAAT)))).toBeNull();
        expect(screen.getByText(byRiwaya(direction, HAFS))).toBeTruthy();
      },
    );
  });

  // 002:T154: an id the teacher's list does not hold (an old link) is said, never a skeleton forever.
  it('says the credential could not be read when the list does not hold it, and reads it again', async () => {
    mockParams = { id: '0193a6f0-0000-7000-8000-0000000000ff' };
    await renderIn('rtl', withQueries(() => <CredentialNeedsDocument />)());
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    const before = mockApi.api.teacher.credentials.list.query.mock.calls.length;
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.retry') }));
    await waitFor(() =>
      expect(mockApi.api.teacher.credentials.list.query.mock.calls.length).toBe(before + 1),
    );
  });
});

describe('AddSubject, «إضافة إجازة» by riwaya (002:T209)', () => {
  it('offers the riwayat of the list, asks no PDF before a riwaya, and sends the riwaya with its PDF', async () => {
    mockPick.mockResolvedValue({ uri: 'file:///shuba.pdf', name: 'shuba.pdf', sizeBytes: 4000 });
    await renderIn('rtl', withQueries(() => <AddSubject />)());
    const send = () => screen.getByRole('button', { name: ar('teacher.credentials.add.submit') });
    expect(await screen.findByText(ar('teacher.credentials.add.note'))).toBeTruthy();
    expect(screen.getByText(ar('teacher.credentials.add.title'))).toBeTruthy();
    expect(screen.queryByText(ar('teacher.credentials.add.yourIjazah'))).toBeNull();

    await fireEvent.press(
      screen.getByRole('button', { name: ar('teacher.credentials.add.riwaya') }),
    );
    expect(
      await screen.findByPlaceholderText(ar('teacher.credentials.add.picker.search')),
    ).toBeTruthy();
    expect(screen.getByText(HAFS.nameAr)).toBeTruthy();
    // A riwaya already held is offered again: a second ijazah in it is taken (F2).
    await fireEvent.press(screen.getByText(SHUBA.nameAr));

    await fireEvent.press(send());
    expect(mockApi.api.teacher.credentials.add.mutate).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText(ar('teacher.credentials.add.yourIjazah')));
    await screen.findByText('shuba.pdf');
    await fireEvent.press(send());
    await waitFor(() =>
      expect(mockApi.api.teacher.credentials.add.mutate).toHaveBeenCalledWith({
        riwayaId: SHUBA.id,
        documentId: '0193a6f0-0000-7000-8000-000000000001',
      }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
  });

  it('says so when the ijazah is refused, and stays', async () => {
    mockPick.mockResolvedValue({ uri: 'file:///q.pdf', name: 'q.pdf', sizeBytes: 4000 });
    mockApi.api.teacher.credentials.add.mutate.mockRejectedValueOnce(apiError('CONFLICT'));
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([]);
    await renderIn('rtl', withQueries(() => <AddSubject />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.credentials.add.riwaya') }),
    );
    await fireEvent.press(await screen.findByText(HAFS.nameAr));
    await fireEvent.press(screen.getByText(ar('teacher.credentials.add.yourIjazah')));
    await screen.findByText('q.pdf');
    await fireEvent.press(
      screen.getByRole('button', { name: ar('teacher.credentials.add.submit') }),
    );
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalledWith('back');
  });
});
