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

import { inBothDirections, renderIn, styleOf } from '../../../design/primitives/__tests__/harness';
import { tokens } from '../../../design/tokens';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { formatFullDate } from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { AddSubject, Credential, TeacherCredentials } from './index';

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
  // 002:T240 (diff E G8; frame te66; rule d on the cards' cases): one list of rows, each an icon, the
  // name over its line and, but on an approved one, its status; the chain and the PDF on its own page.
  it('names each ijazah by its listed riwaya: the approved one with its tariq, its day and its chain’s length, the waiting ones with theirs', async () => {
    await inBothDirections(
      withQueries(() => <TeacherCredentials />),
      async (_rendered, direction) => {
        const locale = direction === 'rtl' ? 'ar' : 'en';
        expect(await screen.findByText(byRiwaya(direction, HAFS))).toBeTruthy();
        expect(screen.getByText(byRiwaya(direction, SHUBA))).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'teacher.credentials.approvedLine', {
              tariq: said(direction, 'teacher.credentials.tariqLine', { tariq: 'الشاطبية' }),
              verified: said(direction, 'teacher.credentials.verifiedOn', {
                date: formatFullDate(REVIEWED, 'Africa/Cairo', locale),
                count: 9,
              }),
            }),
          ),
        ).toBeTruthy();
        expect(screen.queryByText(said(direction, 'status.credential.approved'))).toBeNull();
        expect(screen.getByText(said(direction, 'status.credential.pending'))).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'teacher.credentials.submittedOn', {
              date: formatFullDate(SENT, 'Africa/Cairo', locale),
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.credentials.needsFile'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.credentials.credential.heading')),
        ).toBeTruthy();
        // An old credential the administration has not linked yet keeps its subject's name.
        expect(screen.getByText(named(direction, QIRAAT))).toBeTruthy();
        expect(screen.queryByText(named(direction, QURAN))).toBeNull();
        // Neither the chain nor a file is drawn here.
        expect(screen.queryByText('جيل 1')).toBeNull();
        expect(
          screen.queryByRole('button', {
            name: said(direction, 'teacher.credentials.a11y.openFile'),
          }),
        ).toBeNull();
      },
    );
  });

  it.each([
    ['approved', approved],
    ['pending', pending],
    ['waiting on a document', waiting],
    ['rejected', rejected],
  ] as const)('opens the page of an ijazah %s', async (_name, credential) => {
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([credential]);
    await renderIn('rtl', withQueries(() => <TeacherCredentials />)());
    const name =
      credential === waiting
        ? QIRAAT.nameAr
        : byRiwaya('rtl', credential === approved ? HAFS : SHUBA);
    await fireEvent.press(await screen.findByText(name));
    expect(mockNavigate).toHaveBeenCalledWith({
      pathname: '/(teacher)/credentials/[id]',
      params: { id: credential.credentialId },
    });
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

  it('opens «إضافة إجازة» from the floating «إجازة»', async () => {
    await renderIn('rtl', withQueries(() => <TeacherCredentials />)());
    const add = await screen.findByRole('button', { name: 'إجازة' });
    expect(styleOf(add)).toMatchObject({
      position: 'absolute',
      end: tokens.space['4'],
      bottom: tokens.space['4'],
    });
    await fireEvent.press(add);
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
    expect(screen.queryByRole('button', { name: ar('teacher.credentials.fab') })).toBeNull();
    await waitFor(() => expect(mockApi.api.teacher.credentials.list.query).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: ar('teacher.credentials.fab') })).toBeNull();
  });

  it('shows «إضافة إجازة» one below the cap', async () => {
    mockRiwayat.mockResolvedValue({ riwayat: [HAFS, SHUBA], ijazahsMax: 3 });
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([approved, pending, rejected]);
    await renderIn('rtl', withQueries(() => <TeacherCredentials />)());
    expect(await screen.findByRole('button', { name: ar('teacher.credentials.fab') })).toBeTruthy();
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
        // te66: «متاح», and no «مُجاز» (v1.1).
        expect(
          screen.getAllByText(said(direction, 'teacher.credentials.trackAvailable')),
        ).toHaveLength(2);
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

// 002:T240 (the owner's «موافق عالكل», 2026-12-22): a row's page, the chain and the PDF as the card drew.
describe('Credential, the page of one ijazah', () => {
  it('draws the approved ijazah’s chain with its holder, and its file', async () => {
    mockParams = { id: approved.credentialId };
    await inBothDirections(
      withQueries(() => <Credential />),
      async (_rendered, direction) => {
        expect(await screen.findByText('جيل 1')).toBeTruthy();
        // Nine generations and the holder: 10 lines, none folded (003:T136's `Chain`).
        expect(screen.getByText('جيل 9')).toBeTruthy();
        expect(screen.getByText('سارة عادل')).toBeTruthy();
        expect(screen.getAllByText(byRiwaya(direction, HAFS)).length).toBeGreaterThan(0);
        expect(screen.getByText(said(direction, 'status.credential.approved'))).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'teacher.credentials.fileName', { subject: named(direction, HAFS) }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('opens the approved PDF through a signed link', async () => {
    mockParams = { id: approved.credentialId };
    mockApi.api.teacher.credentials.documentLink.query.mockResolvedValue({
      url: 'https://storage.test/one.pdf?sig=1',
      expiresAt: '2026-10-21T09:05:00Z',
    });
    await renderIn('rtl', withQueries(() => <Credential />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.credentials.a11y.openFile') }),
    );
    await waitFor(() =>
      expect(mockOpenUrl).toHaveBeenCalledWith('https://storage.test/one.pdf?sig=1'),
    );
    expect(mockApi.api.teacher.credentials.documentLink.query).toHaveBeenCalledWith({
      credentialId: approved.credentialId,
    });
  });

  it('draws one in review with its file and no way to open it', async () => {
    mockParams = { id: pending.credentialId };
    await renderIn('rtl', withQueries(() => <Credential />)());
    expect(await screen.findByText(ar('status.credential.pending'))).toBeTruthy();
    expect(
      screen.getByText(ar('teacher.credentials.fileName', { subject: SHUBA.nameAr })),
    ).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: ar('teacher.credentials.a11y.openFile') }),
    ).toBeNull();
  });

  it('draws a rejected one with the reviewer’s reason', async () => {
    mockParams = { id: rejected.credentialId };
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([rejected]);
    await renderIn('rtl', withQueries(() => <Credential />)());
    expect(await screen.findByText('لا تطابق الاسم')).toBeTruthy();
  });
});

// 002:T240 (te89): «طلب المشرف ملفًا آخر», the file uploaded first and then sent.
describe('Credential waiting on another file', () => {
  const submit = (direction: 'rtl' | 'ltr', disabled: boolean) =>
    screen.findByRole('button', {
      name: said(direction, 'teacher.credentials.add.submit'),
      disabled,
    });

  it('draws the request with the reviewer’s note, uploads the PDF, and sends it only when asked', async () => {
    mockParams = { id: waiting.credentialId };
    mockPick.mockResolvedValue({ uri: 'file:///clear.pdf', name: 'clear.pdf', sizeBytes: 3000 });
    const replace = mockApi.api.teacher.credentials.replaceDocument.mutate;
    await inBothDirections(
      withQueries(() => <Credential />),
      async (_rendered, direction) => {
        replace.mockClear();
        mockNavigate.mockClear();
        const name = said(direction, 'teacher.credentials.credential.title', {
          subject: named(direction, QIRAAT),
        });
        expect(await screen.findAllByText(name)).toHaveLength(2);
        for (const key of [
          'teacher.credentials.title',
          'teacher.credentials.credential.heading',
          'teacher.credentials.credential.note',
          'teacher.credentials.credential.uploadTitle',
          'teacher.credentials.credential.backToReview',
        ] as const) {
          expect(screen.getByText(said(direction, key))).toBeTruthy();
        }
        expect(screen.getByText('الملف غير واضح')).toBeTruthy();
        expect(await submit(direction, true)).toBeTruthy();

        await fireEvent.press(screen.getByRole('button', { name }));
        const send = await submit(direction, false);
        expect(mockApi.value.client.uploadDocument).toHaveBeenCalledWith(
          'credential',
          expect.objectContaining({ name: 'clear.pdf' }),
        );
        expect(replace).not.toHaveBeenCalled();

        await fireEvent.press(send);
        await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
        expect(replace).toHaveBeenCalledTimes(1);
        expect(replace).toHaveBeenCalledWith({
          credentialId: waiting.credentialId,
          documentId: expect.any(String),
        });
      },
    );
  });

  it('says a refused send, and keeps the file', async () => {
    mockParams = { id: waiting.credentialId };
    mockPick.mockResolvedValue({ uri: 'file:///clear.pdf', name: 'clear.pdf', sizeBytes: 3000 });
    mockApi.api.teacher.credentials.replaceDocument.mutate.mockRejectedValueOnce(
      apiError('CONFLICT'),
    );
    await renderIn('rtl', withQueries(() => <Credential />)());
    await fireEvent.press(
      await screen.findByRole('button', {
        name: ar('teacher.credentials.credential.title', { subject: QIRAAT.nameAr }),
      }),
    );
    await fireEvent.press(await submit('rtl', false));
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalledWith('back');
    expect(await submit('rtl', false)).toBeTruthy();
  });

  // R3 integration, the owner's «Approve all six» item 5 (002:T209, FR-153 as amended).
  it('names the asked ijazah by the riwaya of the list, never its subject', async () => {
    mockParams = { id: waiting.credentialId };
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([
      approved,
      { ...waiting, listedRiwaya: listed(HAFS) },
    ]);
    await inBothDirections(
      withQueries(() => <Credential />),
      async (_rendered, direction) => {
        expect(await screen.findAllByText(byRiwaya(direction, HAFS))).toHaveLength(2);
        expect(screen.queryByText(new RegExp(named(direction, QIRAAT)))).toBeNull();
      },
    );
  });

  // 002:T154: an id the teacher's list does not hold (an old link) is said, never a skeleton forever.
  it('says the credential could not be read when the list does not hold it, and reads it again', async () => {
    mockParams = { id: '0193a6f0-0000-7000-8000-0000000000ff' };
    await renderIn('rtl', withQueries(() => <Credential />)());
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
      screen.getByRole('button', { name: new RegExp(ar('teacher.credentials.add.riwaya')) }),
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
    await screen.findByText(/shuba\.pdf/);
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
      await screen.findByRole('button', { name: new RegExp(ar('teacher.credentials.add.riwaya')) }),
    );
    await fireEvent.press(await screen.findByText(HAFS.nameAr));
    await fireEvent.press(screen.getByText(ar('teacher.credentials.add.yourIjazah')));
    await screen.findByText(/q\.pdf/);
    await fireEvent.press(
      screen.getByRole('button', { name: ar('teacher.credentials.add.submit') }),
    );
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalledWith('back');
  });
});
