// 002:T209 (Q-A2 (a)): the application's detail shows the tracks the applicant chose, as
// `applications.get` answers them, in both languages, with the line saying what they decide; an
// older answer with no tracks still shows the subjects as before.
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { setLocale, translate, type MessageKey } from '../../i18n';
import { inBothLocales, mutation, query, renderApp } from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const A = '0193a6f0-0000-7000-8000-00000000000a';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };

const row = {
  teacherUserId: A,
  displayName: 'الشيخ ياسر حمدي',
  email: 'yasser@example.com',
  gender: 'male',
  isMinor: false,
  subjects: [QURAN],
  submittedAt: '2026-10-14T09:00:00.000Z',
  status: 'in_review',
} as const;

function detailOf(more: Record<string, unknown>) {
  return {
    ...row,
    qualificationSummary: 'إجازة في حفظ القرآن بالسند المتصل.',
    timezoneCity: 'Africa/Cairo',
    accountStatus: 'active',
    identityDocument: {
      documentId: '0193a6f0-0000-7000-8000-0000000000d0',
      type: 'national_id',
      uploadedAt: row.submittedAt,
    },
    credentials: [
      {
        credentialId: '0193a6f0-0000-7000-8000-0000000000c0',
        subject: QURAN,
        status: 'pending',
        documentId: '0193a6f0-0000-7000-8000-0000000000e0',
      },
    ],
    call: {},
    history: [],
    banRestoreWindowDays: 14,
    ...more,
  };
}

function open(detail: Record<string, unknown>, rows: readonly unknown[] = [row]) {
  const api = {
    applications: {
      list: query(),
      get: query(),
      recordCall: mutation(),
      approve: mutation(),
      reject: mutation(),
      requestInfo: mutation(),
      ban: mutation(),
    },
    home: { summary: query() },
  };
  api.applications.list.query.mockResolvedValue({ rows, total: rows.length, pageSize: 25 });
  api.applications.get.query.mockResolvedValue(detail);
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 1, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  return renderApp({
    at: `/applications?teacher=${A}`,
    session: { token: 't', step: 'verified' },
    api,
  });
}

const ar = (key: MessageKey) => translate('ar', key);

async function aside() {
  return within(
    await screen.findByRole('complementary', { name: ar('admin.applications.detail.a11y') }),
  );
}

describe('the application’s tracks (002:T209)', () => {
  it('shows both tracks chosen, with the line saying what they decide, in both languages', async () => {
    await inBothLocales(
      () => open(detailOf({ tracks: ['ijazah_track', 'recitation'] })),
      async (t) => {
        const detail = within(
          await screen.findByRole('complementary', { name: t('admin.applications.detail.a11y') }),
        );
        expect(await detail.findByText(t('admin.applications.detail.tracks'))).toBeTruthy();
        expect(detail.getByText(t('admin.applications.detail.track.ijazahTrack'))).toBeTruthy();
        expect(detail.getByText(t('admin.applications.detail.track.recitation'))).toBeTruthy();
        expect(detail.getByText(t('admin.applications.detail.tracksHint'))).toBeTruthy();
        // The tracks take the subjects' place.
        expect(detail.queryByText(t('admin.applications.detail.subjects'))).toBeNull();
      },
    );
  });

  it('shows مسار الحفظ alone when the applicant chose it alone', async () => {
    open(detailOf({ tracks: ['recitation'] }));
    const detail = await aside();
    expect(await detail.findByText(ar('admin.applications.detail.track.recitation'))).toBeTruthy();
    expect(detail.queryByText(ar('admin.applications.detail.track.ijazahTrack'))).toBeNull();
  });

  it('shows the subjects as before when the answer carries no tracks', async () => {
    open(detailOf({}));
    const detail = await aside();
    expect(await detail.findByText(ar('admin.applications.detail.subjects'))).toBeTruthy();
    expect(detail.queryByText(ar('admin.applications.detail.tracks'))).toBeNull();
  });
});

// 002:T225 (P2-8): the decision dialog names what the applicant chose, as the page behind it does.
describe('the decision dialog’s subtitle (002:T225)', () => {
  const subtitleNaming = async (named: string) => {
    const detail = await aside();
    fireEvent.click(
      await detail.findByRole('button', { name: ar('admin.applications.detail.reject') }),
    );
    const dialog = within(await screen.findByRole('dialog'));
    return dialog.getByText((text) => text.includes(named) && text.includes(' · '));
  };

  it('names the tracks', async () => {
    open(detailOf({ tracks: ['ijazah_track', 'recitation'] }));
    const both = [
      ar('admin.applications.detail.track.ijazahTrack'),
      ar('admin.applications.detail.track.recitation'),
    ].join('، ');
    expect(await subtitleNaming(both)).toBeTruthy();
  });

  it('names the subjects when the answer carries no tracks', async () => {
    open(detailOf({}));
    expect(await subtitleNaming(QURAN.nameAr)).toBeTruthy();
  });
});

// 002:T209 (Q-A2-3): each ijazah named by its riwaya of the list, the subject only on an old row.
describe('each ijazah’s riwaya (002:T209, Q-A2-3)', () => {
  const WARSH = {
    id: '0193a6f0-0000-7000-8000-0000000000f2',
    nameAr: 'ورش عن نافع',
    nameEn: 'Warsh from Nafi',
  };
  const credentials = [
    {
      credentialId: '0193a6f0-0000-7000-8000-0000000000c1',
      subject: QURAN,
      status: 'pending',
      documentId: '0193a6f0-0000-7000-8000-0000000000e1',
      listedRiwaya: WARSH,
    },
    {
      credentialId: '0193a6f0-0000-7000-8000-0000000000c2',
      subject: QURAN,
      status: 'pending',
      documentId: '0193a6f0-0000-7000-8000-0000000000e2',
    },
  ];

  it('labels an ijazah «إجازة برواية …», an old unlinked one by its subject, in both languages', async () => {
    await inBothLocales(
      () => open(detailOf({ credentials })),
      async (t, locale) => {
        const detail = within(
          await screen.findByRole('complementary', { name: t('admin.applications.detail.a11y') }),
        );
        expect(
          await detail.findByText(
            t('admin.applications.detail.credentialFileRiwaya', {
              riwaya: locale === 'ar' ? WARSH.nameAr : WARSH.nameEn,
            }),
          ),
        ).toBeTruthy();
        expect(
          detail.getByText(
            t('admin.applications.detail.credentialFile', {
              subject: locale === 'ar' ? QURAN.nameAr : QURAN.nameEn,
            }),
          ),
        ).toBeTruthy();
      },
    );
  });
});

// R3 integration, the owner's «Approve all six» item 5 (002:T209, Q-A2 (a)): the queue's column
// shows the tracks each applicant chose in the subjects' place (an older row with none, its
// subjects); the credentials' heading says one file per ijazah, never per subject.
describe('the queue’s tracks and the credentials’ heading (R3, item 5)', () => {
  it('heads the column «المسارات» and lists each row’s tracks, never its subjects, in both languages', async () => {
    await inBothLocales(
      () => open(detailOf({}), [{ ...row, tracks: ['ijazah_track', 'recitation'] }]),
      async (t, locale) => {
        expect(
          await screen.findByRole('columnheader', { name: t('admin.applications.columns.tracks') }),
        ).toBeTruthy();
        const table = within(screen.getByRole('table'));
        expect(
          table.getByText(
            [
              t('admin.applications.detail.track.ijazahTrack'),
              t('admin.applications.detail.track.recitation'),
            ].join(locale === 'ar' ? '، ' : ', '),
          ),
        ).toBeTruthy();
        expect(table.queryByText(locale === 'ar' ? QURAN.nameAr : QURAN.nameEn)).toBeNull();
      },
    );
  });

  it('lists an older row’s subjects when it carries no tracks', async () => {
    open(detailOf({}));
    const table = within(await screen.findByRole('table'));
    expect(await table.findByText(QURAN.nameAr)).toBeTruthy();
  });

  it('heads the ijazahs «ملف لكل إجازة», naming no subject, in both languages', async () => {
    expect(translate('ar', 'admin.applications.detail.credentials')).toBe(
      'الإجازات · ملف لكل إجازة',
    );
    expect(translate('en', 'admin.applications.detail.credentials')).toBe(
      'Ijazahs · one PDF per ijazah',
    );
    open(detailOf({}));
    const detail = await aside();
    expect(await detail.findByText(ar('admin.applications.detail.credentials'))).toBeTruthy();
  });
});

// 002:T215 (V1, DEC-131): a teacher of the recitation track needs no ijazah, as the server rules
// (`application-review.service.ts`, `approve`); an undecided one still blocks him.
describe('«اعتماد» and the tracks (002:T215)', () => {
  const call = { completedOn: '2026-10-15', outcome: 'suitable', notes: 'حوار جيد' };
  const ijazah = (status: 'pending' | 'rejected') => ({
    credentialId: '0193a6f0-0000-7000-8000-0000000000c0',
    subject: QURAN,
    status,
    documentId: '0193a6f0-0000-7000-8000-0000000000e0',
  });
  const REASONS = [
    'admin.applications.blocked.callNotRecorded',
    'admin.applications.blocked.credentialUndecided',
    'admin.applications.blocked.noneApproved',
  ] as const;

  it.each([
    ['recitation alone, no ijazah', ['recitation'], [], null],
    [
      'both tracks, the ijazah rejected',
      ['ijazah_track', 'recitation'],
      [ijazah('rejected')],
      null,
    ],
    [
      'both tracks, the ijazah undecided',
      ['ijazah_track', 'recitation'],
      [ijazah('pending')],
      'admin.applications.blocked.credentialUndecided',
    ],
    [
      'the ijazah track alone, the ijazah rejected',
      ['ijazah_track'],
      [ijazah('rejected')],
      'admin.applications.blocked.noneApproved',
    ],
    [
      'an older answer with no tracks, no ijazah',
      undefined,
      [],
      'admin.applications.blocked.noneApproved',
    ],
  ] as const)('%s', async (_name, tracks, credentials, blocked) => {
    open(detailOf({ ...(tracks === undefined ? {} : { tracks }), credentials, call }));
    const detail = await aside();
    const approve = (await detail.findByRole('button', {
      name: ar('admin.applications.detail.approve'),
    })) as HTMLButtonElement;
    expect(approve.disabled).toBe(blocked !== null);
    for (const reason of REASONS) {
      expect(detail.queryAllByText(ar(reason)).length > 0).toBe(reason === blocked);
    }
  });
});
