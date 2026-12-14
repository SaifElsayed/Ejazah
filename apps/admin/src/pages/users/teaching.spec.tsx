// R3 integration, the owner's «Approve all six» item 4 (002:T209, 003:T135; FR-ADMIN-19 as
// amended): a teacher's record on `/users?user=` shows the tracks the teacher is shown on and each
// ijazah by its riwaya of the list («إجازة برواية …», or that none is set on an old row) with its
// status, as `users.get` answers them, in both languages; a student's record shows neither.
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { inBothLocales, mutation, query, renderApp } from '../../test/app-harness';

afterEach(() => {
  setLocale('ar');
});

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);

const STUDENT = '0193a6f0-0000-7000-8000-0000000209b1';
const TEACHER = '0193a6f0-0000-7000-8000-0000000209b2';
const ADMIN = '0193a6f0-0000-7000-8000-0000000209b5';
const HAFS = {
  id: '0193a6f0-0000-7000-8000-0000000209a1',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
};

const base = {
  gender: 'female',
  isMinor: false,
  accountStatus: 'active',
  cancellationRequests: { total: 0, recent: 0 },
  enrollmentsSlotHeldUntil: null,
  banRestoreWindowDays: 14,
} as const;

const studentRecord = {
  ...base,
  userId: STUDENT,
  profile: {
    displayName: 'مريم علي',
    email: null,
    joinedAt: '2026-09-01T09:00:00.000Z',
    deleted: false,
  },
  role: 'student',
  verificationStatus: null,
} as const;

const teacherRecord = {
  ...base,
  userId: TEACHER,
  profile: {
    displayName: 'Sarah Adel',
    email: 'sarah@example.test',
    joinedAt: '2026-09-15T09:00:00.000Z',
    deleted: false,
    teacher: { bio: 'تحفّظ القرآن', qualification: 'إجازة' },
  },
  role: 'teacher',
  verificationStatus: 'approved',
  repeatedAbsences: [],
  tracks: ['ijazah_track', 'recitation'],
  ijazahs: [
    { credentialId: '0193a6f0-0000-7000-8000-0000000209c1', riwaya: HAFS, status: 'approved' },
    { credentialId: '0193a6f0-0000-7000-8000-0000000209c2', status: 'needs_document' },
  ],
} as const;

function open(record: unknown, at: string) {
  const api = {
    users: { list: query(), get: query() },
    home: { summary: query() },
    auth: { me: query() },
    chatBlocks: { ofUser: query(), ofEnrollment: query(), lift: mutation() },
  };
  api.chatBlocks.ofUser.query.mockResolvedValue({ blocks: [] });
  api.users.list.query.mockResolvedValue({ items: [] });
  api.users.get.query.mockResolvedValue(record);
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: ADMIN, displayName: 'سارة عادل', email: 'a@b.c' });
  return renderApp({ at, session: { token: 't', step: 'verified' }, api });
}

async function recordOf(t: (key: MessageKey) => string) {
  return within(await screen.findByRole('complementary', { name: t('admin.users.detail.a11y') }));
}

describe('AdminUsers: a teacher’s tracks and ijazahs (R3, item 4)', () => {
  it('shows the tracks shown and each ijazah by its riwaya with its status, in both languages', async () => {
    await inBothLocales(
      () => open(teacherRecord, `/users?user=${TEACHER}`),
      async (t, locale) => {
        const panel = await recordOf(t);
        const section = within(
          await panel.findByRole('region', { name: t('admin.users.record.teaching') }),
        );
        expect(section.getByText(t('admin.applications.detail.track.ijazahTrack'))).toBeTruthy();
        expect(section.getByText(t('admin.applications.detail.track.recitation'))).toBeTruthy();
        expect(section.getByText(t('admin.users.record.tracksNote'))).toBeTruthy();
        const items = section.getAllByRole('listitem');
        expect(items).toHaveLength(2);
        const [listed, unlisted] = items.map((item) => within(item));
        expect(
          listed?.getByText(
            t('admin.payments.detail.packageName.riwaya', {
              riwaya: locale === 'ar' ? HAFS.nameAr : HAFS.nameEn,
            }),
          ),
        ).toBeTruthy();
        expect(listed?.getByText(t('admin.status.credential.verified'))).toBeTruthy();
        expect(unlisted?.getByText(t('admin.users.record.ijazahUnlisted'))).toBeTruthy();
        expect(unlisted?.getByText(t('admin.status.credential.anotherFileNeeded'))).toBeTruthy();
      },
    );
  });

  it('says a teacher shown on no track and holding no ijazah has none of either', async () => {
    open({ ...teacherRecord, tracks: [], ijazahs: [] }, `/users?user=${TEACHER}`);
    const panel = await recordOf(ar);
    const section = within(
      await panel.findByRole('region', { name: ar('admin.users.record.teaching') }),
    );
    expect(section.getByText(ar('admin.users.record.noTracks'))).toBeTruthy();
    expect(section.getByText(ar('admin.users.record.noIjazahs'))).toBeTruthy();
  });

  it('shows a student’s record neither', async () => {
    open(studentRecord, `/users?user=${STUDENT}`);
    const panel = await recordOf(ar);
    expect(await panel.findByText(ar('admin.users.detail.profile'))).toBeTruthy();
    expect(panel.queryByRole('region', { name: ar('admin.users.record.teaching') })).toBeNull();
    expect(panel.queryByText(ar('admin.users.record.noTracks'))).toBeNull();
  });
});
