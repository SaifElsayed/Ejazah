// B42, T058 (FR-481, FR-459, FR-486, FR-451, FR-426; SRS FR-ADMIN-4; contracts/admin-surface.md
// "`users`"): `/users`, the user directory, through the router, in both languages. The list newest
// first as the server answers it, searched by the start of a name once the typing stops, in keyset
// pages; each user's name or FR-426's stand-in (a deleted user's role may be null), role and account
// status. A user's record at `?user=` with exactly the contract's fields; a teacher's marked
// enrollments, each linking to `/sessions?enrollment=`; on a student's record the suspend, ban and
// reinstate buttons opening T051's dialogs, by the account status the server answered, and both reads
// again after one is done. None of the board-only behaviour (the note under T058, Q2); no word calls
// a ban final (Q1 (a)). `RATE_LIMITED` says when to try again.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import {
  currentPath,
  inBothLocales,
  mutation,
  query,
  refusal,
  renderApp,
  type Translate,
} from '../../test/app-harness';

afterEach(() => {
  setLocale('ar');
});

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);

const U1 = '0193a6f0-0000-7000-8000-0000000000b1';
const U2 = '0193a6f0-0000-7000-8000-0000000000b2';
const U3 = '0193a6f0-0000-7000-8000-0000000000b3';
const U4 = '0193a6f0-0000-7000-8000-0000000000b4';
const U5 = '0193a6f0-0000-7000-8000-0000000000b5';
const E1 = '0193a6f0-0000-7000-8000-0000000000e1';
const E2 = '0193a6f0-0000-7000-8000-0000000000e2';

const student = {
  userId: U1,
  displayName: 'عبد الله حسن',
  deleted: false,
  role: 'student',
  accountStatus: 'active',
} as const;
const teacher = {
  userId: U2,
  displayName: 'Sarah Adel',
  deleted: false,
  role: 'teacher',
  accountStatus: 'suspended',
} as const;
const deletedStudent = {
  userId: U3,
  displayName: null,
  deleted: true,
  role: 'student',
  accountStatus: 'active',
} as const;
const deletedNoRole = {
  userId: U4,
  displayName: null,
  deleted: true,
  role: null,
  accountStatus: 'active',
} as const;
const noRole = {
  userId: U5,
  displayName: 'Probe',
  deleted: false,
  role: null,
  accountStatus: 'banned',
} as const;

type AccountStatus = 'active' | 'suspended' | 'verification_required' | 'banned';

function studentRecord(accountStatus: AccountStatus = 'active') {
  return {
    userId: U1,
    profile: {
      displayName: 'عبد الله حسن',
      email: 'abdullah@example.test',
      joinedAt: '2026-10-01T09:00:00.000Z',
      deleted: false,
    },
    role: 'student',
    gender: 'male',
    isMinor: true,
    verificationStatus: null,
    accountStatus,
    cancellationRequests: { total: 4, recent: 1 },
    // B42b, T075 (rule d): T072's hold's end and Q-O2 (a)'s days, as `users.get` answers them.
    enrollmentsSlotHeldUntil: null,
    banRestoreWindowDays: 14,
  } as const;
}

/** A deleted student's record: erasure nulled the name, the email and the date of birth (ADR 0015),
 *  so the server's `isMinor` is false, and the account status is the one the row kept. */
const deletedStudentRecord = {
  userId: U3,
  profile: {
    displayName: null,
    email: null,
    joinedAt: '2026-08-01T09:00:00.000Z',
    deleted: true,
  },
  role: 'student',
  gender: 'female',
  isMinor: false,
  verificationStatus: null,
  accountStatus: 'active',
  cancellationRequests: { total: 0, recent: 0 },
  // B42b, T075 (rule d): T072's hold's end and Q-O2 (a)'s days, as `users.get` answers them.
  enrollmentsSlotHeldUntil: null,
  banRestoreWindowDays: 14,
} as const;

const teacherRecord = {
  userId: U2,
  profile: {
    displayName: 'Sarah Adel',
    email: 'sarah@example.test',
    joinedAt: '2026-09-15T09:00:00.000Z',
    deleted: false,
    teacher: { bio: 'تحفّظ القرآن منذ عشرين عامًا', qualification: 'إجازة برواية حفص' },
  },
  role: 'teacher',
  gender: 'female',
  isMinor: false,
  verificationStatus: 'approved',
  accountStatus: 'suspended',
  cancellationRequests: { total: 2, recent: 0 },
  // B42b, T075 (rule d): T072's hold's end and Q-O2 (a)'s days, as `users.get` answers them.
  enrollmentsSlotHeldUntil: null,
  banRestoreWindowDays: 14,
  repeatedAbsences: [
    {
      enrollmentId: E1,
      student: { userId: U1, displayName: 'عبد الله حسن', deleted: false },
      status: 'confirmed',
      teacherNoShows: 5,
    },
    {
      enrollmentId: E2,
      student: { userId: U3, displayName: null, deleted: true },
      status: 'terminated_no_show',
      teacherNoShows: 6,
    },
  ],
} as const;

function fakeApi(studentStatus: AccountStatus = 'active') {
  const api = {
    users: { list: query(), get: query(), photoLink: mutation(), removePhoto: mutation() },
    students: { suspend: mutation(), ban: mutation(), reinstate: mutation() },
    home: { summary: query() },
    auth: { me: query() },
    // R3 004:T094 (Q-E8): the record's chat blocks.
    chatBlocks: { ofUser: query(), ofEnrollment: query(), lift: mutation() },
  };
  api.chatBlocks.ofUser.query.mockResolvedValue({ blocks: [] });
  api.users.list.query.mockImplementation(async (input) => {
    const { cursor } = (input ?? {}) as { cursor?: string };
    if (cursor === U4) return { items: [noRole] };
    return { items: [student, teacher, deletedStudent, deletedNoRole], nextCursor: U4 };
  });
  api.users.get.query.mockImplementation(async (input) => {
    const { targetUserId } = input as { targetUserId: string };
    if (targetUserId === U3) return deletedStudentRecord;
    return targetUserId === U2 ? teacherRecord : studentRecord(studentStatus);
  });
  for (const kind of ['suspend', 'ban', 'reinstate'] as const) {
    api.students[kind].mutate.mockResolvedValue(undefined);
  }
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: U5, displayName: 'سارة عادل', email: 'a@b.c' });
  return api;
}

const verified = { token: 't', step: 'verified' } as const;

function open(api = fakeApi(), at = '/users') {
  return { ...renderApp({ at, session: verified, api }), api };
}

/** The table's row of the cell reading `text`. */
async function rowOf(text: string) {
  const cell = await screen.findByText(text);
  return cell.closest('tr') as HTMLElement;
}

/** The record beside the list. */
async function record(t: (key: MessageKey) => string) {
  return within(await screen.findByRole('complementary', { name: t('admin.users.detail.a11y') }));
}

const STANDING: Readonly<Record<'suspend' | 'ban' | 'reinstate', MessageKey>> = {
  suspend: 'admin.users.detail.suspend',
  ban: 'admin.users.detail.ban',
  reinstate: 'admin.users.reactivate',
};

describe('AdminUsers: the list (FR-481)', () => {
  it('draws each user’s name or stand-in, role and account status, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        expect(await screen.findByText(t('admin.users.directory.lede'))).toBeTruthy();
        const one = within(await rowOf(student.displayName));
        for (const column of ['user', 'role', 'status'] as const) {
          expect(
            screen.getByRole('columnheader', { name: t(`admin.users.columns.${column}`) }),
          ).toBeTruthy();
        }
        expect(one.getByText(t('admin.common.role.student'))).toBeTruthy();
        expect(one.getByText(t('admin.status.account.active'))).toBeTruthy();
        const two = within(await rowOf(teacher.displayName));
        expect(two.getByText(t('admin.common.role.teacher'))).toBeTruthy();
        expect(two.getByText(t('admin.status.account.suspended'))).toBeTruthy();
        // A deleted student reads the student's stand-in; a deleted user with no role, the account's.
        const gone = within(await rowOf(t('admin.shared.party.deletedStudent')));
        expect(gone.getByText(t('admin.common.role.student'))).toBeTruthy();
        const none = within(await rowOf(t('admin.users.directory.deletedAccount')));
        expect(none.getByText(t('admin.users.directory.noRole'))).toBeTruthy();
      },
    );
  });

  it('reads the first page with no search, and pages by the cursor the server wrote', async () => {
    const { api } = open();
    await rowOf(student.displayName);
    expect(api.users.list.query).toHaveBeenLastCalledWith({});
    const pages = screen.getByRole('navigation', { name: ar('admin.common.a11y.pages') });
    fireEvent.click(within(pages).getByRole('button', { name: '2' }));
    const row = within(await rowOf(noRole.displayName));
    expect(api.users.list.query).toHaveBeenLastCalledWith({ cursor: U4 });
    expect(row.getByText(ar('admin.users.directory.noRole'))).toBeTruthy();
    expect(row.getByText(ar('admin.status.account.banned'))).toBeTruthy();
  });

  // The owner's choice of 2026-12-23: the same field finds a person by the start of the address too.
  it('sends the start of an address from the same field, and says so, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        expect(t('admin.users.directory.searchPlaceholder')).toMatch(/البريد|email/);
        expect(t('admin.users.directory.lede')).toMatch(/البريد|email/);
        await rowOf(student.displayName);
        fireEvent.change(
          screen.getByPlaceholderText(t('admin.users.directory.searchPlaceholder')),
          { target: { value: 'Abdullah@ex' } },
        );
        // The list shows no address: the record does.
        expect(screen.queryByText(/example\.test/)).toBeNull();
      },
    );
    const { api } = open();
    await rowOf(student.displayName);
    fireEvent.change(screen.getByPlaceholderText(ar('admin.users.directory.searchPlaceholder')), {
      target: { value: 'Abdullah@ex' },
    });
    await waitFor(() =>
      expect(api.users.list.query).toHaveBeenLastCalledWith({ name: 'Abdullah@ex' }),
    );
  });

  it('sends the start of a name once the typing stops', async () => {
    const { api } = open();
    await rowOf(student.displayName);
    fireEvent.change(screen.getByPlaceholderText(ar('admin.users.directory.searchPlaceholder')), {
      target: { value: ' عبد ' },
    });
    await waitFor(() => expect(api.users.list.query).toHaveBeenLastCalledWith({ name: 'عبد' }));
  });

  it('says when there is no user yet, and when a search finds none', async () => {
    const api = fakeApi();
    api.users.list.query.mockResolvedValue({ items: [] });
    open(api);
    expect(await screen.findByText(ar('admin.users.directory.emptyAll.title'))).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(ar('admin.users.directory.searchPlaceholder')), {
      target: { value: 'zz' },
    });
    expect(await screen.findByText(ar('admin.users.searchEmpty.title'))).toBeTruthy();
    expect(screen.getByText(ar('admin.users.directory.searchEmptyText'))).toBeTruthy();
  });

  it('opens a row’s record at ?user=', async () => {
    const { api } = open();
    fireEvent.click(await rowOf(student.displayName));
    await waitFor(() => expect(currentPath()).toBe(`/users?user=${U1}`));
    await waitFor(() => expect(api.users.get.query).toHaveBeenLastCalledWith({ targetUserId: U1 }));
  });
});

describe('AdminUsers: a user’s record (SRS FR-ADMIN-4)', () => {
  it('draws a student’s record with exactly the contract’s fields, in both languages', async () => {
    await inBothLocales(
      () => open(fakeApi(), `/users?user=${U1}`),
      async (t, locale) => {
        const panel = await record(t);
        expect(await panel.findByText('abdullah@example.test')).toBeTruthy();
        expect(
          panel.getByText(dayMonthYear('2026-10-01T09:00:00.000Z', locale, panelTimeZone())),
        ).toBeTruthy();
        expect(panel.getByText(t('admin.users.record.deleted'))).toBeTruthy();
        expect(panel.getByText(t('admin.common.gender.male'))).toBeTruthy();
        expect(panel.getByText(t('admin.users.detail.minor'))).toBeTruthy();
        expect(panel.getByText(t('admin.users.record.cancellationsTotal'))).toBeTruthy();
        expect(panel.getByText('4')).toBeTruthy();
        expect(panel.getByText('1')).toBeTruthy();
        expect(panel.getAllByText(t('admin.status.account.active')).length).toBeGreaterThan(0);
        // A student has no teacher profile: no verification status, bio or qualification.
        expect(panel.queryByText(t('admin.users.record.verification'))).toBeNull();
        expect(panel.queryByText(t('admin.users.record.bio'))).toBeNull();
      },
    );
  });

  it('draws a teacher’s bio, qualification, verification status and marked enrollments, each linking to /sessions', async () => {
    await inBothLocales(
      () => open(fakeApi(), `/users?user=${U2}`),
      async (t) => {
        const panel = await record(t);
        expect(await panel.findByText(teacherRecord.profile.teacher.bio)).toBeTruthy();
        expect(panel.getByText(teacherRecord.profile.teacher.qualification)).toBeTruthy();
        expect(panel.getByText(t('admin.users.record.verification'))).toBeTruthy();
        expect(panel.getByText(t('admin.users.record.verificationStatus.approved'))).toBeTruthy();
        expect(panel.getByText(t('admin.common.gender.female'))).toBeTruthy();
        const marked = within(
          panel.getByRole('region', { name: t('admin.users.record.repeatedAbsences') }),
        );
        expect(marked.getByText('عبد الله حسن')).toBeTruthy();
        expect(marked.getByText(t('admin.shared.party.deletedStudent'))).toBeTruthy();
        expect(marked.getByText(t('admin.status.enrollment.confirmed'))).toBeTruthy();
        expect(marked.getByText(t('admin.status.enrollment.terminatedNoShow'))).toBeTruthy();
        expect(marked.getByText(t('admin.shared.noShows.count', { count: 5 }))).toBeTruthy();
        expect(marked.getByText(t('admin.shared.noShows.count', { count: 6 }))).toBeTruthy();
        const links = marked.getAllByRole('link', { name: t('admin.users.record.openEnrollment') });
        expect(links.map((link) => link.getAttribute('href'))).toEqual([
          `/sessions?enrollment=${E1}`,
          `/sessions?enrollment=${E2}`,
        ]);
      },
    );
  });

  it('a marked enrollment’s link opens it on /sessions', async () => {
    open(fakeApi(), `/users?user=${U2}`);
    const panel = await record(ar);
    const [first] = await panel.findAllByRole('link', {
      name: ar('admin.users.record.openEnrollment'),
    });
    fireEvent.click(first as HTMLElement);
    await waitFor(() => expect(currentPath()).toBe(`/sessions?enrollment=${E1}`));
  });

  it('says a teacher with no marked enrollment has none', async () => {
    const api = fakeApi();
    api.users.get.query.mockResolvedValue({ ...teacherRecord, repeatedAbsences: [] });
    open(api, `/users?user=${U2}`);
    const panel = await record(ar);
    expect(await panel.findByText(ar('admin.users.record.noRepeatedAbsences'))).toBeTruthy();
  });

  it('a deleted account’s minor row reads «—», a live one’s its yes or no (PR #137 r1, Minor 2)', async () => {
    const minorValue = (panel: ReturnType<typeof within>) =>
      panel.getByText(ar('admin.users.detail.minor')).closest('.kv__item')?.querySelector('dd')
        ?.textContent;
    const live = open(fakeApi(), `/users?user=${U1}`);
    const livePanel = await record(ar);
    expect(await livePanel.findByText('abdullah@example.test')).toBeTruthy();
    expect(minorValue(livePanel)).toBe(ar('admin.common.yes'));
    live.view.unmount();
    open(fakeApi(), `/users?user=${U3}`);
    const gone = await record(ar);
    expect(await gone.findByText(ar('admin.users.record.deleted'))).toBeTruthy();
    expect(minorValue(gone)).toBe(ar('admin.payments.dash'));
  });

  // L7-8 of the third review: a reported teacher's record offered no way to act on the account.
  it('a teacher’s record leads to his page of /applications, where his standing is changed, in both languages', async () => {
    await inBothLocales(
      () => open(fakeApi(), `/users?user=${U2}`),
      async (t) => {
        const panel = await record(t);
        expect(await panel.findByText(t('admin.users.record.teacherPageNote'))).toBeTruthy();
        const link = panel.getByRole('link', { name: t('admin.users.record.teacherPageLink') });
        expect(link.getAttribute('href')).toBe(`/applications?teacher=${U2}`);
      },
    );
  });

  it('leads nowhere from a student’s record, or a deleted teacher’s', async () => {
    const student = open(fakeApi(), `/users?user=${U1}`);
    expect(await (await record(ar)).findByText('abdullah@example.test')).toBeTruthy();
    expect(screen.queryByText(ar('admin.users.record.teacherPageNote'))).toBeNull();
    student.view.unmount();
    const api = fakeApi();
    api.users.get.query.mockResolvedValue({
      ...teacherRecord,
      profile: { ...teacherRecord.profile, displayName: null, email: null, deleted: true },
    });
    open(api, `/users?user=${U2}`);
    expect(await (await record(ar)).findByText(ar('admin.users.record.deleted'))).toBeTruthy();
    expect(screen.queryByText(ar('admin.users.record.teacherPageNote'))).toBeNull();
  });

  it('a teacher’s record has no student standing button', async () => {
    open(fakeApi(), `/users?user=${U2}`);
    const panel = await record(ar);
    expect(await panel.findByText(teacherRecord.profile.teacher.bio)).toBeTruthy();
    for (const kind of ['suspend', 'ban', 'reinstate'] as const) {
      expect(panel.queryByRole('button', { name: ar(STANDING[kind]) })).toBeNull();
    }
  });
});

// R1 T205 (SRS DEC-135, DEC-143; the owner's «موافق» on T205 Q2 (a)): the person's record shows
// each Terms acceptance, its version and its instant in the panel's zone, newest first as the server
// answers them; a record with none says so.
describe('AdminUsers: the record’s Terms acceptances (R1 T205)', () => {
  const ACCEPTANCES = [
    { version: '2026-12', acceptedAt: '2026-12-14T09:30:00.000Z' },
    { version: '2026-10', acceptedAt: '2026-10-01T09:00:00.000Z' },
  ];

  function withAcceptances(termsAcceptances: typeof ACCEPTANCES) {
    const api = fakeApi();
    api.users.get.query.mockResolvedValue({ ...studentRecord(), termsAcceptances });
    return open(api, `/users?user=${U1}`);
  }

  it('lists each version and its instant, newest first, in both languages', async () => {
    await inBothLocales(
      () => withAcceptances(ACCEPTANCES),
      async (t, locale) => {
        const panel = await record(t);
        const region = within(
          await panel.findByRole('region', { name: t('admin.users.record.termsAcceptances') }),
        );
        expect(region.getByText(t('admin.users.record.termsAcceptancesNote'))).toBeTruthy();
        const items = region.getAllByRole('listitem');
        expect(items).toHaveLength(2);
        ACCEPTANCES.forEach(({ version, acceptedAt }, index) => {
          const item = within(items[index] as HTMLElement);
          expect(item.getByText(t('admin.users.record.termsVersion', { version }))).toBeTruthy();
          expect(
            item.getByText(
              t('admin.users.record.termsAcceptedAt', {
                date: dayMonthYear(acceptedAt, locale, panelTimeZone()),
                time: timeOfDay(acceptedAt, locale, panelTimeZone()),
              }),
            ),
          ).toBeTruthy();
        });
      },
    );
  });

  it('says a record with no acceptance has none', async () => {
    withAcceptances([]);
    const panel = await record(ar);
    const region = within(
      await panel.findByRole('region', { name: ar('admin.users.record.termsAcceptances') }),
    );
    expect(region.getByText(ar('admin.users.record.noTermsAcceptances'))).toBeTruthy();
    expect(region.queryAllByRole('listitem')).toEqual([]);
  });
});

// R1 T205 as amended (the reviewer's refinements (2) of 2026-12-13): the record shows when the Terms
// notice was mailed, its version and its instant in the panel's zone, beside the acceptances; none
// mailed, said so.
describe('AdminUsers: the record’s Terms notice mailed (R1 T205 as amended)', () => {
  const NOTICE = { version: '2026-12', mailedAt: '2026-12-13T10:20:01.123Z' };

  function withNotice(termsNotice: typeof NOTICE | null) {
    const api = fakeApi();
    api.users.get.query.mockResolvedValue({
      ...studentRecord(),
      termsAcceptances: [],
      termsNotice,
    });
    return open(api, `/users?user=${U1}`);
  }

  it('shows the version mailed and its instant, in both languages', async () => {
    await inBothLocales(
      () => withNotice(NOTICE),
      async (t, locale) => {
        const panel = await record(t);
        const region = within(
          await panel.findByRole('region', { name: t('admin.users.record.termsAcceptances') }),
        );
        expect(
          region.getByText(
            t('admin.users.record.termsNoticeMailed', {
              version: NOTICE.version,
              date: dayMonthYear(NOTICE.mailedAt, locale, panelTimeZone()),
              time: timeOfDay(NOTICE.mailedAt, locale, panelTimeZone()),
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('says none was mailed, in both languages', async () => {
    await inBothLocales(
      () => withNotice(null),
      async (t) => {
        const panel = await record(t);
        const region = within(
          await panel.findByRole('region', { name: t('admin.users.record.termsAcceptances') }),
        );
        expect(region.getByText(t('admin.users.record.termsNoticeNone'))).toBeTruthy();
      },
    );
  });
});

// R1 T206 (SRS DEC-136; the administrator sees the pending deletion and its date): a record whose
// owner confirmed a deletion shows it, the instant asked and the instant it may be erased, both in
// the panel's zone, with a line on what it means; a record with none shows nothing of it.
describe('AdminUsers: the record’s pending deletion (R1 T206)', () => {
  const PENDING = {
    requestedAt: '2026-12-13T10:00:00.000Z',
    erasesAt: '2027-01-12T10:00:00Z',
  };

  function withPending(pendingDeletion: typeof PENDING | null) {
    const api = fakeApi();
    api.users.get.query.mockResolvedValue({ ...studentRecord(), pendingDeletion });
    return open(api, `/users?user=${U1}`);
  }

  it('shows the instant asked and the instant of the erasure, in both languages', async () => {
    await inBothLocales(
      () => withPending(PENDING),
      async (t, locale) => {
        const panel = await record(t);
        const region = within(
          await panel.findByRole('region', { name: t('admin.users.record.pendingDeletion') }),
        );
        expect(region.getByText(t('admin.users.record.pendingDeletionNote'))).toBeTruthy();
        const at = (instant: string) =>
          t('admin.users.record.pendingDeletionAt', {
            date: dayMonthYear(instant, locale, panelTimeZone()),
            time: timeOfDay(instant, locale, panelTimeZone()),
          });
        expect(region.getByText(t('admin.users.record.deletionRequestedAt'))).toBeTruthy();
        expect(region.getByText(at(PENDING.requestedAt))).toBeTruthy();
        expect(region.getByText(t('admin.users.record.deletionErasesAt'))).toBeTruthy();
        expect(region.getByText(at(PENDING.erasesAt))).toBeTruthy();
      },
    );
  });

  it('shows nothing of it on a record with no deletion pending', async () => {
    withPending(null);
    const panel = await record(ar);
    expect(await panel.findByText(ar('admin.users.record.cancellationsTotal'))).toBeTruthy();
    expect(
      panel.queryByRole('region', { name: ar('admin.users.record.pendingDeletion') }),
    ).toBeNull();
  });
});

// R1 T206 (SRS DEC-136; the administrator can cancel a pending deletion, audited; lane B6's Q2): the
// pending deletion's section has «إلغاء الحذف», which opens a dialog saying what it does, with a
// mandatory reason and the key minted when it opens; once the server cancelled it says so and the
// record and the list are read again. A refusal is said in place: none pending (`CONFLICT`), in its
// own words.
// 005:T042 (V8; FR-602): the student's name on the ijazah, shown and corrected on the record.
describe('AdminUsers: the name on the ijazah (005:T042)', () => {
  const NAME = 'عبد الله حسن';
  const PRINTED = 'عبد الله بن حسن';

  function withName(certificateName: string | null = PRINTED, more: Record<string, unknown> = {}) {
    const base = fakeApi();
    const api = { ...base, users: { ...base.users, setCertificateName: mutation() } };
    api.users.get.query.mockResolvedValue({ ...studentRecord(), certificateName, ...more });
    api.users.setCertificateName.mutate.mockResolvedValue(undefined);
    const { view } = open(api as unknown as ReturnType<typeof fakeApi>, `/users?user=${U1}`);
    return { view, api };
  }

  async function dialogOf(t: Translate) {
    const panel = await record(t);
    fireEvent.click(
      await panel.findByRole('button', { name: t('admin.dialogs.certificateName.button') }),
    );
    const heading = await screen.findByRole('heading', {
      level: 2,
      name: t('admin.dialogs.certificateName.title', { name: NAME }),
    });
    return within(heading.closest('section.dialog') as HTMLElement);
  }

  const fill = (dialog: ReturnType<typeof within>, t: Translate, name: string, reason: string) => {
    fireEvent.change(dialog.getByLabelText(t('admin.dialogs.certificateName.nameLabel')), {
      target: { value: name },
    });
    fireEvent.change(dialog.getByLabelText(t('admin.dialogs.certificateName.reasonLabel')), {
      target: { value: reason },
    });
  };
  const save = (dialog: ReturnType<typeof within>, t: Translate) =>
    dialog.getByRole('button', {
      name: t('admin.dialogs.certificateName.confirm'),
    }) as HTMLButtonElement;

  it('shows the name held, and the dialog says it, its length and what the change prints, in both languages', async () => {
    await inBothLocales(
      () => withName(),
      async (t) => {
        const panel = await record(t);
        expect(await panel.findByText(PRINTED)).toBeTruthy();
        expect(panel.getByText(t('admin.users.record.certificateName'))).toBeTruthy();
        const dialog = await dialogOf(t);
        for (const words of [
          t('admin.dialogs.certificateName.current', { name: PRINTED }),
          t('admin.dialogs.certificateName.nameHint', { min: 2, max: 80 }),
          t('admin.dialogs.certificateName.effects.next'),
          t('admin.dialogs.certificateName.effects.unsigned'),
          t('admin.dialogs.certificateName.effects.signed'),
        ]) {
          expect(dialog.getByText(words)).toBeTruthy();
        }
        expect(save(dialog, t).disabled).toBe(true);
        fill(dialog, t, 'عبد الله بن حسن السيد', '  ');
        expect(save(dialog, t).disabled).toBe(true);
      },
    );
  });

  it('a student with no name yet: said so, and the first one is written here', async () => {
    withName(null);
    const dialog = await dialogOf(ar);
    expect(dialog.getByText(ar('admin.dialogs.certificateName.currentNone'))).toBeTruthy();
  });

  it('sends the person, the trimmed name and reason and a key, once; closes and reads the record and the list again', async () => {
    const { api } = withName();
    const dialog = await dialogOf(ar);
    const reads = api.users.get.query.mock.calls.length;
    const lists = api.users.list.query.mock.calls.length;
    fill(dialog, ar, ' عبد الله بن حسن السيد ', ' طلبه عبر الدعم ');
    fireEvent.click(save(dialog, ar));
    await waitFor(() =>
      expect(api.users.setCertificateName.mutate.mock.calls).toEqual([
        [
          {
            targetUserId: U1,
            name: 'عبد الله بن حسن السيد',
            reason: 'طلبه عبر الدعم',
            idempotencyKey: expect.any(String),
          },
        ],
      ]),
    );
    await waitFor(() => {
      expect(screen.queryByText(ar('admin.dialogs.certificateName.effects.next'))).toBeNull();
      expect(api.users.get.query.mock.calls.length).toBeGreaterThan(reads);
      expect(api.users.list.query.mock.calls.length).toBeGreaterThan(lists);
    });
  });

  it('a name that cannot be printed is said so and not sent', async () => {
    const { api } = withName();
    const dialog = await dialogOf(ar);
    fill(dialog, ar, 'ع', 'سبب');
    fireEvent.click(save(dialog, ar));
    expect(await dialog.findByText(ar('admin.dialogs.certificateName.invalid'))).toBeTruthy();
    expect(api.users.setCertificateName.mutate).not.toHaveBeenCalled();
  });

  it('says a refusal in place, and resends with the same key', async () => {
    const { api } = withName();
    api.users.setCertificateName.mutate.mockRejectedValueOnce(refusal('NOT_FOUND'));
    const dialog = await dialogOf(ar);
    fill(dialog, ar, 'عبد الله السيد', 'سبب');
    fireEvent.click(save(dialog, ar));
    expect(await dialog.findByText(ar('admin.users.lift.refused.notFound'))).toBeTruthy();
    fireEvent.click(save(dialog, ar));
    await waitFor(() => expect(api.users.setCertificateName.mutate).toHaveBeenCalledTimes(2));
    const [first, second] = api.users.setCertificateName.mutate.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(second).toBe(first);
  });

  it.each([U2, U3])('is on no teacher’s and no deleted record: %s', async (userId) => {
    open(fakeApi(), `/users?user=${userId}`);
    const panel = await record(ar);
    expect(await panel.findByText(ar('admin.users.record.deleted'))).toBeTruthy();
    expect(
      panel.queryByRole('button', { name: ar('admin.dialogs.certificateName.button') }),
    ).toBeNull();
    expect(panel.queryByText(ar('admin.users.record.certificateName'))).toBeNull();
  });
});

describe('AdminUsers: the administrator cancels a pending deletion (R1 T206)', () => {
  const PENDING = {
    requestedAt: '2026-12-13T10:00:00.000Z',
    erasesAt: '2027-01-12T10:00:00Z',
  };
  const NAME = 'عبد الله حسن';

  function withPending() {
    const base = fakeApi();
    const api = { ...base, users: { ...base.users, cancelDeletion: mutation() } };
    api.users.get.query.mockResolvedValue({ ...studentRecord(), pendingDeletion: PENDING });
    api.users.cancelDeletion.mutate.mockResolvedValue(undefined);
    const { view } = open(api as unknown as ReturnType<typeof fakeApi>, `/users?user=${U1}`);
    return { view, api };
  }

  async function dialogOf(t: Translate) {
    const panel = await record(t);
    const region = within(
      await panel.findByRole('region', { name: t('admin.users.record.pendingDeletion') }),
    );
    fireEvent.click(
      region.getByRole('button', { name: t('admin.users.record.cancelDeletion.button') }),
    );
    const heading = await screen.findByRole('heading', {
      level: 2,
      name: t('admin.users.record.cancelDeletion.title', { name: NAME }),
    });
    return within(heading.closest('section.dialog') as HTMLElement);
  }

  it('opens on what the cancel does, the reason held mandatory, in both languages', async () => {
    await inBothLocales(
      () => withPending(),
      async (t) => {
        const dialog = await dialogOf(t);
        expect(dialog.getByText(t('admin.users.record.cancelDeletion.effect'))).toBeTruthy();
        const confirm = dialog.getByRole('button', {
          name: t('admin.users.record.cancelDeletion.confirm'),
        });
        expect((confirm as HTMLButtonElement).disabled).toBe(true);
        fireEvent.change(
          dialog.getByLabelText(t('admin.users.record.cancelDeletion.reasonLabel')),
          {
            target: { value: '  ' },
          },
        );
        expect((confirm as HTMLButtonElement).disabled).toBe(true);
      },
    );
  });

  it('sends the person, the trimmed reason and a key; says it is done and reads the record and the list again', async () => {
    const { api } = withPending();
    const dialog = await dialogOf(ar);
    const reads = api.users.get.query.mock.calls.length;
    const lists = api.users.list.query.mock.calls.length;
    fireEvent.change(dialog.getByLabelText(ar('admin.users.record.cancelDeletion.reasonLabel')), {
      target: { value: ' طلب صاحب الحساب عبر الدعم ' },
    });
    fireEvent.click(
      dialog.getByRole('button', { name: ar('admin.users.record.cancelDeletion.confirm') }),
    );
    await waitFor(() =>
      expect(api.users.cancelDeletion.mutate).toHaveBeenCalledWith({
        targetUserId: U1,
        reason: 'طلب صاحب الحساب عبر الدعم',
        idempotencyKey: expect.any(String),
      }),
    );
    expect(await screen.findByText(ar('admin.users.record.cancelDeletion.done'))).toBeTruthy();
    await waitFor(() => {
      expect(api.users.get.query.mock.calls.length).toBeGreaterThan(reads);
      expect(api.users.list.query.mock.calls.length).toBeGreaterThan(lists);
    });
  });

  it('says in place that no deletion is pending, and resends with the same key', async () => {
    const { api } = withPending();
    api.users.cancelDeletion.mutate.mockRejectedValueOnce(
      refusal('CONFLICT', [{ path: 'deletion', code: 'not_pending' }]),
    );
    const dialog = await dialogOf(ar);
    fireEvent.change(dialog.getByLabelText(ar('admin.users.record.cancelDeletion.reasonLabel')), {
      target: { value: 'سبب' },
    });
    const confirm = dialog.getByRole('button', {
      name: ar('admin.users.record.cancelDeletion.confirm'),
    });
    fireEvent.click(confirm);
    expect(
      await dialog.findByText(ar('admin.users.record.cancelDeletion.notPending')),
    ).toBeTruthy();
    fireEvent.click(confirm);
    await waitFor(() => expect(api.users.cancelDeletion.mutate).toHaveBeenCalledTimes(2));
    const [first, second] = api.users.cancelDeletion.mutate.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(second).toBe(first);
  });
});

// R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): the record lists each linked sign-in, its
// provider and the instant it was linked in the panel's zone, each with «إزالة», which opens a dialog
// saying what it does (the person is signed out everywhere; the last way to sign in is never removed),
// with a mandatory reason and the key minted when it opens; once removed it says so and the record and
// the list are read again. The last method's refusal is said in place, in its own words.
describe('AdminUsers: the record’s linked sign-ins (R1 T207)', () => {
  const GOOGLE = {
    identityId: '0199d0a0-0000-7000-8000-0000000207a1',
    provider: 'google',
    linkedAt: '2026-12-13T09:00:00.000Z',
  } as const;
  const APPLE = {
    identityId: '0199d0a0-0000-7000-8000-0000000207a2',
    provider: 'apple',
    linkedAt: '2026-12-14T10:30:00.000Z',
  } as const;
  const NAME = 'عبد الله حسن';

  function withIdentities(signInIdentities: readonly (typeof GOOGLE | typeof APPLE)[]) {
    const base = fakeApi();
    const api = { ...base, users: { ...base.users, removeSignInIdentity: mutation() } };
    api.users.get.query.mockResolvedValue({ ...studentRecord(), signInIdentities });
    api.users.removeSignInIdentity.mutate.mockResolvedValue(undefined);
    const { view } = open(api as unknown as ReturnType<typeof fakeApi>, `/users?user=${U1}`);
    return { view, api };
  }

  async function regionOf(t: Translate) {
    const panel = await record(t);
    return within(
      await panel.findByRole('region', { name: t('admin.users.record.signInIdentities.title') }),
    );
  }

  const providerOf = (t: Translate, provider: 'google' | 'apple') =>
    t(`admin.users.record.signInIdentities.provider.${provider}` as MessageKey);

  async function dialogOf(t: Translate, provider: 'google' | 'apple') {
    const region = await regionOf(t);
    fireEvent.click(
      region.getByRole('button', {
        name: t('admin.users.record.signInIdentities.removeA11y', {
          provider: providerOf(t, provider),
        }),
      }),
    );
    const heading = await screen.findByRole('heading', {
      level: 2,
      name: t('admin.users.record.signInIdentities.dialogTitle', {
        provider: providerOf(t, provider),
        name: NAME,
      }),
    });
    return within(heading.closest('section.dialog') as HTMLElement);
  }

  it('lists each sign-in, its provider and when it was linked, oldest first, in both languages', async () => {
    await inBothLocales(
      () => withIdentities([GOOGLE, APPLE]),
      async (t, locale) => {
        const region = await regionOf(t);
        expect(region.getByText(t('admin.users.record.signInIdentities.note'))).toBeTruthy();
        const items = region.getAllByRole('listitem');
        expect(items).toHaveLength(2);
        [GOOGLE, APPLE].forEach(({ provider, linkedAt }, index) => {
          const item = within(items[index] as HTMLElement);
          expect(item.getByText(providerOf(t, provider))).toBeTruthy();
          expect(
            item.getByText(
              t('admin.users.record.signInIdentities.linkedAt', {
                date: dayMonthYear(linkedAt, locale, panelTimeZone()),
                time: timeOfDay(linkedAt, locale, panelTimeZone()),
              }),
            ),
          ).toBeTruthy();
        });
      },
    );
  });

  it('says a record with no linked sign-in has none, and offers no removal', async () => {
    withIdentities([]);
    const region = await regionOf(ar);
    expect(region.getByText(ar('admin.users.record.signInIdentities.none'))).toBeTruthy();
    expect(region.queryAllByRole('button')).toEqual([]);
  });

  it('opens on what the removal does, the reason held mandatory, in both languages', async () => {
    await inBothLocales(
      () => withIdentities([GOOGLE]),
      async (t) => {
        const dialog = await dialogOf(t, 'google');
        expect(dialog.getByText(t('admin.users.record.signInIdentities.effect'))).toBeTruthy();
        const confirm = dialog.getByRole('button', {
          name: t('admin.users.record.signInIdentities.confirm'),
        });
        expect((confirm as HTMLButtonElement).disabled).toBe(true);
      },
    );
  });

  it('sends the person, the identity, the trimmed reason and a key; says it is done and reads again', async () => {
    const { api } = withIdentities([GOOGLE, APPLE]);
    const dialog = await dialogOf(ar, 'apple');
    const reads = api.users.get.query.mock.calls.length;
    const lists = api.users.list.query.mock.calls.length;
    fireEvent.change(dialog.getByLabelText(ar('admin.users.record.signInIdentities.reasonLabel')), {
      target: { value: ' طلب صاحب الحساب ' },
    });
    fireEvent.click(
      dialog.getByRole('button', { name: ar('admin.users.record.signInIdentities.confirm') }),
    );
    await waitFor(() =>
      expect(api.users.removeSignInIdentity.mutate).toHaveBeenCalledWith({
        targetUserId: U1,
        identityId: APPLE.identityId,
        reason: 'طلب صاحب الحساب',
        idempotencyKey: expect.any(String),
      }),
    );
    expect(await screen.findByText(ar('admin.users.record.signInIdentities.done'))).toBeTruthy();
    await waitFor(() => {
      expect(api.users.get.query.mock.calls.length).toBeGreaterThan(reads);
      expect(api.users.list.query.mock.calls.length).toBeGreaterThan(lists);
    });
  });

  it('says in place that the last way to sign in is never removed, and resends with the same key', async () => {
    const { api } = withIdentities([GOOGLE]);
    api.users.removeSignInIdentity.mutate.mockRejectedValueOnce(
      refusal('CONFLICT', [{ path: 'identityId', code: 'only_sign_in_method' }]),
    );
    const dialog = await dialogOf(ar, 'google');
    fireEvent.change(dialog.getByLabelText(ar('admin.users.record.signInIdentities.reasonLabel')), {
      target: { value: 'سبب' },
    });
    const confirm = dialog.getByRole('button', {
      name: ar('admin.users.record.signInIdentities.confirm'),
    });
    fireEvent.click(confirm);
    expect(
      await dialog.findByText(ar('admin.users.record.signInIdentities.onlyMethod')),
    ).toBeTruthy();
    fireEvent.click(confirm);
    await waitFor(() => expect(api.users.removeSignInIdentity.mutate).toHaveBeenCalledTimes(2));
    const [first, second] = api.users.removeSignInIdentity.mutate.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(second).toBe(first);
  });
});

// 002:T285 (SRS FR-ADMIN-23, DEC-190): every account that is not deleted offers «تسجيل الخروج من كل
// الأجهزة», which says whom it is for, asks for a reason, and is sent once under its key.
describe('AdminUsers: signing a person out of every device (002:T285)', () => {
  const words = (part: string) => `admin.users.record.signOutEverywhere.${part}` as MessageKey;
  const NAME = 'عبد الله حسن';

  function openRecord(userId: string = U1) {
    const base = fakeApi();
    const api = { ...base, users: { ...base.users, signOutEverywhere: mutation() } };
    api.users.signOutEverywhere.mutate.mockResolvedValue(undefined);
    const { view } = open(api as unknown as ReturnType<typeof fakeApi>, `/users?user=${userId}`);
    return { view, api };
  }

  async function dialogOf(t: Translate = ar) {
    const panel = await record(t);
    fireEvent.click(await panel.findByRole('button', { name: t(words('button')) }));
    const heading = await screen.findByRole('heading', {
      level: 2,
      name: t(words('dialogTitle'), { name: NAME }),
    });
    return within(heading.closest('section.dialog') as HTMLElement);
  }

  it('says whom it is for and what it does, the reason held mandatory, in both languages', async () => {
    await inBothLocales(
      () => openRecord(),
      async (t) => {
        const panel = await record(t);
        expect(await panel.findByText(t(words('note')))).toBeTruthy();
        const dialog = await dialogOf(t);
        expect(dialog.getByText(t(words('effect')))).toBeTruthy();
        const confirm = dialog.getByRole('button', { name: t(words('confirm')) });
        expect((confirm as HTMLButtonElement).disabled).toBe(true);
      },
    );
  });

  it('sends the person, the trimmed reason and a key, says it is done and reads again', async () => {
    const { api } = openRecord();
    const dialog = await dialogOf();
    const reads = api.users.get.query.mock.calls.length;
    fireEvent.change(dialog.getByLabelText(ar(words('reasonLabel'))), {
      target: { value: ' رُفض دخوله من جهاز آخر ' },
    });
    fireEvent.click(dialog.getByRole('button', { name: ar(words('confirm')) }));
    await waitFor(() =>
      expect(api.users.signOutEverywhere.mutate).toHaveBeenCalledWith({
        targetUserId: U1,
        reason: 'رُفض دخوله من جهاز آخر',
        idempotencyKey: expect.any(String),
      }),
    );
    expect(await screen.findByText(ar(words('done')))).toBeTruthy();
    await waitFor(() => expect(api.users.get.query.mock.calls.length).toBeGreaterThan(reads));
  });

  it('is offered on a teacher’s record, and not on a deleted account’s', async () => {
    const teacherView = openRecord(U2);
    expect(
      await (await record(ar)).findByRole('button', { name: ar(words('button')) }),
    ).toBeTruthy();
    teacherView.view.unmount();
    openRecord(U3);
    const panel = await record(ar);
    expect(panel.queryByRole('button', { name: ar(words('button')) })).toBeNull();
  });
});

// L3-2 of the third review (the owner's choice of 2026-12-23): the record says that an account has a
// profile photo and never draws it; «عرض» opens one short-lived link after a written reason, «إزالة»
// takes the photo off after one, and says what the person sees.
describe('AdminUsers: a profile photo (L3-2)', () => {
  const LINK = 'https://storage.ijazah.test/signed-photo';

  /** `null` for an answer that does not say, from an API of before (R-API-9). */
  function photoApi(hasPhoto: boolean | null = true) {
    const api = fakeApi();
    api.users.get.query.mockImplementation(async (input) => {
      const { targetUserId } = input as { targetUserId: string };
      const base = targetUserId === U2 ? teacherRecord : studentRecord();
      return {
        ...base,
        profile: { ...base.profile, ...(hasPhoto === null ? {} : { hasPhoto }) },
      };
    });
    api.users.photoLink.mutate.mockResolvedValue({
      url: LINK,
      expiresAt: '2026-12-23T10:05:00.000Z',
    });
    api.users.removePhoto.mutate.mockResolvedValue(undefined);
    return api;
  }

  type Act = 'view' | 'remove';
  /** Presses the act on the record and answers its dialog, with its confirm. */
  async function dialogOf(act: Act, t: Translate = ar) {
    const panel = await record(t);
    fireEvent.click(
      await panel.findByRole('button', { name: t(`admin.users.record.photo.${act}.a11y`) }),
    );
    const box = within(await screen.findByRole('dialog'));
    const confirm = box.getByRole('button', {
      name: t(`admin.users.record.photo.${act}.confirm`),
    });
    return { box, confirm };
  }

  const opened = vi.spyOn(window, 'open');
  beforeEach(() => {
    opened.mockReset();
    opened.mockReturnValue(null);
  });

  it.each([U1, U2])('offers both acts on %s with a photo, and draws none', async (userId) => {
    await inBothLocales(
      () => open(photoApi(), `/users?user=${userId}`),
      async (t) => {
        const panel = await record(t);
        const section = within(
          await panel.findByRole('region', { name: t('admin.users.record.photo.title') }),
        );
        expect(section.getByText(t('admin.users.record.photo.note'))).toBeTruthy();
        expect(section.getAllByRole('button')).toHaveLength(2);
        expect(screen.queryAllByRole('img').filter((img) => img.tagName === 'IMG')).toEqual([]);
      },
    );
  });

  it.each([false, null])('offers nothing where the record answers %s', async (hasPhoto) => {
    open(photoApi(hasPhoto), `/users?user=${U1}`);
    expect(await (await record(ar)).findByText('abdullah@example.test')).toBeTruthy();
    expect(screen.queryByText(ar('admin.users.record.photo.title'))).toBeNull();
  });

  it('opens the photo in its own tab only after a written reason, in both languages', async () => {
    let api = photoApi();
    await inBothLocales(
      () => open((api = photoApi()), `/users?user=${U1}`),
      async (t) => {
        opened.mockClear();
        const { box, confirm } = await dialogOf('view', t);
        expect(box.getByText(t('admin.users.record.photo.view.effect'))).toBeTruthy();
        expect(confirm).toHaveProperty('disabled', true);
        fireEvent.click(confirm);
        expect(api.users.photoLink.mutate).not.toHaveBeenCalled();
        fireEvent.change(box.getByLabelText(t('admin.users.record.photo.view.reasonLabel')), {
          target: { value: ' بلاغ عن الصورة ' },
        });
        fireEvent.click(confirm);
        expect(await screen.findByText(t('admin.users.record.photo.view.done'))).toBeTruthy();
        expect(api.users.photoLink.mutate).toHaveBeenCalledExactlyOnceWith({
          targetUserId: U1,
          reason: 'بلاغ عن الصورة',
        });
        expect(opened).toHaveBeenCalledExactlyOnceWith(LINK, '_blank', 'noopener,noreferrer');
        // The link is not left on the page.
        expect(document.body.innerHTML).not.toContain(LINK);
      },
    );
  });

  it('removes it after a written reason, once with a key, and reads the record again, in both languages', async () => {
    let api = photoApi();
    await inBothLocales(
      () => open((api = photoApi()), `/users?user=${U2}`),
      async (t) => {
        const { box, confirm } = await dialogOf('remove', t);
        expect(box.getByText(t('admin.users.record.photo.remove.effect'))).toBeTruthy();
        expect(confirm).toHaveProperty('disabled', true);
        fireEvent.change(box.getByLabelText(t('admin.users.record.photo.remove.reasonLabel')), {
          target: { value: ' صورة لا تليق ' },
        });
        const reads = api.users.get.query.mock.calls.length;
        fireEvent.click(confirm);
        expect(await screen.findByText(t('admin.users.record.photo.remove.done'))).toBeTruthy();
        expect(api.users.removePhoto.mutate).toHaveBeenCalledExactlyOnceWith({
          targetUserId: U2,
          reason: 'صورة لا تليق',
          idempotencyKey: expect.stringMatching(/^[A-Za-z0-9_-]{16,128}$/),
        });
        await waitFor(() => expect(api.users.get.query.mock.calls.length).toBeGreaterThan(reads));
        expect(opened).not.toHaveBeenCalled();
      },
    );
  });

  it.each([
    ['view', refusal('CONFLICT', [{ path: 'photo', code: 'no_photo' }]), 'none'],
    ['remove', refusal('CONFLICT', [{ path: 'photo', code: 'no_photo' }]), 'none'],
    ['remove', refusal('NOT_FOUND'), 'notFound'],
  ] as const)('says in place why %s was refused', async (act, error, words) => {
    const api = photoApi();
    api.users[act === 'view' ? 'photoLink' : 'removePhoto'].mutate.mockRejectedValue(error);
    open(api, `/users?user=${U1}`);
    const { box, confirm } = await dialogOf(act);
    fireEvent.change(box.getByLabelText(ar(`admin.users.record.photo.${act}.reasonLabel`)), {
      target: { value: 'سبب' },
    });
    fireEvent.click(confirm);
    expect(await box.findByText(ar(`admin.users.record.photo.${words}`))).toBeTruthy();
    expect(opened).not.toHaveBeenCalled();
  });
});

// 003:T134 (SRS DEC-111, Q-9 (a); the owner's Q-p-3 (a) of 2026-11-29): a teacher's record shows
// his make-up times against the minimum and the remedies that fell back to the proposal since
// `since` (now − `makeup_fallback_lookback_days`, 30), each linking to its enrollment on /sessions.
const S1 = '0193a6f0-0000-7000-8000-0000000000c1';
const S2 = '0193a6f0-0000-7000-8000-0000000000c2';
const SINCE = '2026-10-30T09:00:00.000Z';
const makeupTimes = {
  kept: 1,
  minimum: 2,
  fallbacks: {
    since: SINCE,
    total: 3,
    items: [
      {
        remedyId: '0193a6f0-0000-7000-8000-0000000000d1',
        sessionId: S1,
        enrollmentId: E1,
        reason: 'too_few_times',
        offeredAt: '2026-11-20T09:00:00.000Z',
      },
      {
        remedyId: '0193a6f0-0000-7000-8000-0000000000d2',
        sessionId: S2,
        enrollmentId: E2,
        reason: 'no_free_occurrence',
        offeredAt: '2026-11-12T09:00:00.000Z',
      },
      // 004:T091 (B2 (a)): a Teacher-No-Show with no free make-up time at all, against the teacher.
      {
        remedyId: '0193a6f0-0000-7000-8000-0000000000d3',
        sessionId: S2,
        enrollmentId: E2,
        reason: 'teacher_absent_none_free',
        offeredAt: '2026-11-11T09:00:00.000Z',
      },
    ],
  },
} as const;

function makeupApi(times: unknown = makeupTimes) {
  const api = fakeApi();
  api.users.get.query.mockImplementation(async (input) => {
    const { targetUserId } = input as { targetUserId: string };
    return targetUserId === U2 ? { ...teacherRecord, makeupTimes: times } : studentRecord();
  });
  return api;
}

describe('AdminUsers: a teacher’s make-up times (003:T134, Q-9 (a))', () => {
  it('shows the times kept against the minimum and the fallbacks since the lookback, each linking to its enrollment', async () => {
    await inBothLocales(
      () => open(makeupApi(), `/users?user=${U2}`),
      async (t, locale) => {
        const panel = await record(t);
        const section = within(
          await panel.findByRole('region', { name: t('admin.users.record.makeupTimes') }),
        );
        expect(section.getByText(t('admin.users.record.makeupTimesKept'))).toBeTruthy();
        expect(
          section.getByText(t('admin.users.record.makeupTimesKeptValue', { kept: 1, minimum: 2 })),
        ).toBeTruthy();
        expect(
          section.getByText(
            t('admin.users.record.makeupFallbacks', {
              since: dayMonthYear(SINCE, locale, panelTimeZone()),
            }),
          ),
        ).toBeTruthy();
        expect(section.getByText('3')).toBeTruthy();
        expect(section.getByText(t('admin.users.record.makeupFallbacksNote'))).toBeTruthy();
        expect(section.getByText(t('admin.sessions.remedy.fallback.tooFewTimes'))).toBeTruthy();
        expect(
          section.getByText(t('admin.sessions.remedy.fallback.noFreeOccurrence')),
        ).toBeTruthy();
        expect(
          section.getByText(t('admin.sessions.remedy.fallback.teacherAbsentNoneFree')),
        ).toBeTruthy();
        const links = section.getAllByRole('link', {
          name: t('admin.users.record.makeupFallbackLink'),
        });
        expect(links.map((link) => link.getAttribute('href'))).toEqual([
          `/sessions?enrollment=${E1}`,
          `/sessions?enrollment=${E2}`,
          `/sessions?enrollment=${E2}`,
        ]);
      },
    );
  });

  it('a fallback’s link opens its enrollment on /sessions', async () => {
    open(makeupApi(), `/users?user=${U2}`);
    const panel = await record(ar);
    const section = within(
      await panel.findByRole('region', { name: ar('admin.users.record.makeupTimes') }),
    );
    const [, second] = section.getAllByRole('link', {
      name: ar('admin.users.record.makeupFallbackLink'),
    });
    fireEvent.click(second as HTMLElement);
    await waitFor(() => expect(currentPath()).toBe(`/sessions?enrollment=${E2}`));
  });

  it('counts every fallback since the lookback, beyond the items the server listed (round 3 (b))', async () => {
    await inBothLocales(
      () =>
        open(
          makeupApi({ ...makeupTimes, fallbacks: { ...makeupTimes.fallbacks, total: 7 } }),
          `/users?user=${U2}`,
        ),
      async (t) => {
        const panel = await record(t);
        const section = within(
          await panel.findByRole('region', { name: t('admin.users.record.makeupTimes') }),
        );
        expect(section.getByText('7')).toBeTruthy();
        expect(section.queryByText('3')).toBeNull();
        expect(
          section.getAllByRole('link', { name: t('admin.users.record.makeupFallbackLink') }),
        ).toHaveLength(3);
      },
    );
  });

  it('says when no remedy fell back in the lookback, with no link', async () => {
    await inBothLocales(
      () =>
        open(
          makeupApi({ ...makeupTimes, kept: 3, fallbacks: { since: SINCE, total: 0, items: [] } }),
          `/users?user=${U2}`,
        ),
      async (t) => {
        const panel = await record(t);
        const section = within(
          await panel.findByRole('region', { name: t('admin.users.record.makeupTimes') }),
        );
        expect(
          section.getByText(t('admin.users.record.makeupTimesKeptValue', { kept: 3, minimum: 2 })),
        ).toBeTruthy();
        expect(section.getByText('0')).toBeTruthy();
        expect(section.getByText(t('admin.users.record.noMakeupFallbacks'))).toBeTruthy();
        expect(
          section.queryByRole('link', { name: t('admin.users.record.makeupFallbackLink') }),
        ).toBeNull();
      },
    );
  });

  it('draws no make-up times on a student’s record, which the server answers without them', async () => {
    await inBothLocales(
      () => open(makeupApi(), `/users?user=${U1}`),
      async (t) => {
        const panel = await record(t);
        expect(await panel.findByText('abdullah@example.test')).toBeTruthy();
        expect(
          panel.queryByRole('region', { name: t('admin.users.record.makeupTimes') }),
        ).toBeNull();
        expect(panel.queryByText(t('admin.users.record.makeupTimesKept'))).toBeNull();
      },
    );
  });
});

/** T051's dialog of each kind: its title, reason label and confirm (StudentStandingDialogs.tsx). */
const DIALOG: Readonly<
  Record<
    'suspend' | 'ban' | 'reinstate',
    { readonly title: MessageKey; readonly reason: MessageKey; readonly confirm: MessageKey }
  >
> = {
  suspend: {
    title: 'admin.dialogs.suspendStudent.title',
    reason: 'admin.dialogs.suspendStudent.reasonLabel',
    confirm: 'admin.dialogs.suspendStudent.confirm',
  },
  ban: {
    title: 'admin.dialogs.suspendStudent.ban.title',
    reason: 'admin.dialogs.suspendStudent.ban.reasonLabel',
    confirm: 'admin.dialogs.suspendStudent.ban.confirm',
  },
  reinstate: {
    title: 'admin.dialogs.confirm.reactivateAccount.title',
    reason: 'admin.dialogs.confirm.reactivateAccount.reasonLabel',
    confirm: 'admin.dialogs.confirm.reactivateAccount.confirm',
  },
};

describe('AdminUsers: a student’s standing (FR-486; T051’s dialogs)', () => {
  it.each([
    ['active', ['suspend', 'ban']],
    ['verification_required', ['suspend', 'ban']],
    // 004:T100: a suspended student is banned in one step.
    ['suspended', ['reinstate', 'ban']],
    ['banned', []],
  ] as const)('a %s student shows %j and no other', async (status, shown) => {
    open(fakeApi(status), `/users?user=${U1}`);
    const panel = await record(ar);
    expect(await panel.findByText('abdullah@example.test')).toBeTruthy();
    for (const kind of ['suspend', 'ban', 'reinstate'] as const) {
      const button = panel.queryByRole('button', { name: ar(STANDING[kind]) });
      if ((shown as readonly string[]).includes(kind)) expect(button).toBeTruthy();
      else expect(button).toBeNull();
    }
  });

  it('a deleted student shows no standing button, whatever the status kept (PR #137 r1, Minor 1)', async () => {
    open(fakeApi(), `/users?user=${U3}`);
    const panel = await record(ar);
    expect(await panel.findByText(ar('admin.users.record.deleted'))).toBeTruthy();
    for (const kind of ['suspend', 'ban', 'reinstate'] as const) {
      expect(panel.queryByRole('button', { name: ar(STANDING[kind]) })).toBeNull();
    }
  });

  it.each([
    ['suspend', 'active'],
    ['ban', 'active'],
    ['reinstate', 'suspended'],
    ['ban', 'suspended'],
  ] as const)(
    '%s opens T051’s dialog; once done it closes and the record and the list are read again',
    async (kind, status) => {
      const { api } = open(fakeApi(status), `/users?user=${U1}`);
      const panel = await record(ar);
      fireEvent.click(await panel.findByRole('button', { name: ar(STANDING[kind]) }));
      const heading = await screen.findByRole('heading', {
        level: 2,
        name: ar(DIALOG[kind].title, { name: 'عبد الله حسن' }),
      });
      const dialog = within(heading.closest('section.dialog') as HTMLElement);
      const reads = api.users.get.query.mock.calls.length;
      const lists = api.users.list.query.mock.calls.length;
      fireEvent.change(dialog.getByLabelText(ar(DIALOG[kind].reason)), {
        target: { value: ' سبب واضح ' },
      });
      fireEvent.click(dialog.getByRole('button', { name: ar(DIALOG[kind].confirm) }));
      await waitFor(() =>
        expect(api.students[kind].mutate).toHaveBeenCalledWith({
          studentUserId: U1,
          reason: 'سبب واضح',
        }),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole('heading', {
            level: 2,
            name: ar(DIALOG[kind].title, { name: 'عبد الله حسن' }),
          }),
        ).toBeNull(),
      );
      await waitFor(() => {
        expect(api.users.get.query.mock.calls.length).toBeGreaterThan(reads);
        expect(api.users.list.query.mock.calls.length).toBeGreaterThan(lists);
      });
    },
  );
});

describe('AdminUsers: nothing only the board draws (the note under T058, Q2)', () => {
  it('no filter, email search, date of birth, sign-in method, identity or bar action, and no final ban', async () => {
    open(fakeApi(), `/users?user=${U1}`);
    const panel = await record(ar);
    expect(await panel.findByText('abdullah@example.test')).toBeTruthy();
    expect(screen.getByRole('button', { name: ar('admin.users.detail.suspend') })).toBeTruthy();
    for (const key of [
      'admin.users.filter.age',
      'admin.users.filter.minorsOnly',
      'admin.users.detail.birthDate',
      'admin.users.detail.signInMethod',
      'admin.users.detail.timeZone',
      'admin.users.detail.requireId',
      'admin.users.detail.barFromIjazahs',
      'admin.users.detail.idRequests',
      'admin.users.detail.footer',
      'admin.users.lede',
    ] as const) {
      expect(screen.queryByText(ar(key))).toBeNull();
    }
    expect(screen.queryByPlaceholderText(ar('admin.users.search.placeholder'))).toBeNull();
    expect(screen.queryByText(/نهائي/)).toBeNull();
  });
});

describe('AdminUsers: RATE_LIMITED (T058)', () => {
  it('says when to try again on the list, and to wait a little on a record, in both languages', async () => {
    await inBothLocales(
      () => {
        const api = fakeApi();
        api.users.list.query.mockRejectedValue(
          refusal('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '61' }]),
        );
        api.users.get.query.mockRejectedValue(refusal('RATE_LIMITED'));
        return open(api, `/users?user=${U1}`);
      },
      async (t) => {
        expect(await screen.findByText(t('admin.common.rateLimitedIn', { count: 2 }))).toBeTruthy();
        const panel = await record(t);
        expect(await panel.findByText(t('admin.common.rateLimited'))).toBeTruthy();
        expect(screen.queryByText(t('admin.common.loadError.text'))).toBeNull();
      },
    );
  });

  it('any other failure keeps the page’s generic words', async () => {
    const api = fakeApi();
    api.users.list.query.mockRejectedValue(refusal('INTERNAL'));
    open(api);
    expect(
      await screen.findByText(
        ar('admin.common.loadError.title', { page: ar('admin.users.title') }),
      ),
    ).toBeTruthy();
    expect(screen.getByText(ar('admin.common.loadError.text'))).toBeTruthy();
  });
});

describe('R3 004:T094 the record’s chat blocks (Q-E8)', () => {
  it('shows the user’s chat blocks on the record, read for the user named', async () => {
    let api = fakeApi();
    await inBothLocales(
      () => {
        api = fakeApi();
        return open(api, `/users?user=${U1}`);
      },
      async (t) => {
        const panel = await record(t);
        expect(await panel.findByText(t('admin.chatBlocks.title'))).toBeTruthy();
        expect(panel.getByText(t('admin.chatBlocks.userLede'))).toBeTruthy();
        await waitFor(() =>
          expect(api.chatBlocks.ofUser.query).toHaveBeenCalledWith({ targetUserId: U1 }),
        );
      },
    );
  });
});

describe('006:T065: the country a user is priced in, on the record', () => {
  it('is on a student’s and a teacher’s record, and not on a deleted account’s', async () => {
    const api = { ...fakeApi(), pricingCountries: { ofUser: query() } };
    api.pricingCountries.ofUser.query.mockResolvedValue({ userId: U1, country: null });
    open(api);
    fireEvent.click(await rowOf(ar('admin.shared.party.deletedStudent')));
    const gone = await record(ar);
    expect(await gone.findByText(ar('admin.users.record.deleted'))).toBeTruthy();
    expect(screen.queryByText(ar('admin.users.pricingCountry.title'))).toBeNull();
    expect(api.pricingCountries.ofUser.query).not.toHaveBeenCalled();
    for (const [name, userId] of [
      [student.displayName, U1],
      [teacher.displayName, U2],
    ] as const) {
      fireEvent.click(await rowOf(name));
      await waitFor(() =>
        expect(api.pricingCountries.ofUser.query).toHaveBeenLastCalledWith({
          targetUserId: userId,
        }),
      );
      expect(await screen.findByText(ar('admin.users.pricingCountry.none'))).toBeTruthy();
    }
  });
});
