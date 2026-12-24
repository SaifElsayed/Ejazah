// T073 (FR-175): the audit log against its board (`AdminAudit`), through the router, in both
// languages. The last thirty days by default, in the panel's zone, as a chip that removes itself;
// the search in the stored label and the reason, sent once the typing stops; the table with the
// time, the administrator, the action as the panel names it (the raw action when it names none),
// the target by its current name and the reason; the pager the page size answers; the selected
// entry's detail with what changed, its reason and its number; the empty log and a log that could
// not be read.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { getLocale, setLocale, translate, type MessageKey } from '../../i18n';
import { cityName, dayMonth, dayMonthYear, timeOfDay } from '../../lib/format';
import { daysBefore, panelTimeZone, todayIn } from '../../lib/zone';
import { currentPath, inBothLocales, query, refusal, renderApp } from '../../test/app-harness';
import { actionText, targetText } from './actions';

afterEach(() => setLocale('ar'));

const USER = '0193a6f0-0000-7000-8000-00000000000a';
const CREDENTIAL = '0193a6f0-0000-7000-8000-0000000000c1';
const SUSPEND = '0193a6f0-0000-7000-8000-0000000000e1';
const APPROVE = '0193a6f0-0000-7000-8000-0000000000e2';
const ODD = '0193a6f0-0000-7000-8000-0000000000e3';

const suspended = {
  entryId: SUSPEND,
  occurredAt: '2026-10-15T08:20:00.000Z',
  adminName: 'سارة عادل',
  action: 'teacher.suspend',
  targetLabel: `مستخدم · ${USER}`,
  targetName: 'الشيخ ياسر حمدي',
  targetType: 'user',
  targetId: USER,
  reason: 'بلاغات متكررة',
} as const;
const approved = {
  entryId: APPROVE,
  occurredAt: '2026-10-14T14:40:00.000Z',
  adminName: 'سارة عادل',
  action: 'credential.approve',
  targetLabel: `إجازة · ${CREDENTIAL}`,
  targetType: 'credential',
  targetId: CREDENTIAL,
} as const;
const odd = {
  entryId: ODD,
  occurredAt: '2026-10-13T10:00:00.000Z',
  adminName: 'منى',
  action: 'probe.future_action',
  targetLabel: 'إعداد · x',
  targetType: 'setting',
  targetId: 'x',
} as const;

function fakeApi() {
  const api = {
    audit: { list: query(), get: query() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.audit.list.query.mockResolvedValue({
    rows: [suspended, approved, odd],
    total: 3,
    pageSize: 25,
  });
  api.audit.get.query.mockResolvedValue({
    ...suspended,
    before: { accountStatus: 'active' },
    after: { accountStatus: 'suspended' },
  });
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: 'a', displayName: 'سارة عادل', email: 's@x.io' });
  return api;
}

const verified = { token: 't', step: 'verified' } as const;
const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);

function open(api = fakeApi(), { strict = false } = {}) {
  return { ...renderApp({ at: '/audit', session: verified, api, strict }), api };
}

describe('AdminAudit (FR-175)', () => {
  it('draws the last thirty days in both languages: the chip, the table, its footer', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const zone = panelTimeZone();
        expect(await screen.findByText(t('admin.audit.lede'))).toBeTruthy();
        expect(
          screen.getByRole('button', { name: t('admin.audit.a11y.removeDateFilter') }).textContent,
        ).toBe(t('admin.audit.dateFilterChip', { days: 30 }));
        expect(await screen.findByText(t('admin.audit.actions.teacherSuspend'))).toBeTruthy();
        for (const column of ['time', 'admin', 'action', 'target', 'reason'] as const) {
          expect(
            screen.getByRole('columnheader', { name: t(`admin.audit.columns.${column}`) }),
          ).toBeTruthy();
        }
        expect(screen.getByText(dayMonth(suspended.occurredAt, locale, zone))).toBeTruthy();
        expect(screen.getByText(timeOfDay(suspended.occurredAt, locale, zone))).toBeTruthy();
        expect(
          screen.getByText(
            t('admin.audit.targetNamed', {
              type: t('admin.audit.targets.user'),
              name: suspended.targetName,
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(suspended.reason)).toBeTruthy();
        expect(screen.getByText(t('admin.audit.actions.approveTeacherCredential'))).toBeTruthy();
        expect(screen.getByText('probe.future_action')).toBeTruthy();
        expect(
          screen.getByText(
            t('admin.audit.pagerSummary', {
              shown: 3,
              total: 3,
              days: 30,
              city: cityName(zone, locale),
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  // T111: the long text columns are not cut at the table's edge: the target wraps, as the board
  // draws it, and the reason ends in an ellipsis after two lines with its full text on hover.
  it('wraps the target and clips the reason, its full text on hover (T111)', async () => {
    open();
    const reason = await screen.findByText(suspended.reason);
    expect(reason.parentElement?.className).toBe('table__clip');
    expect(reason.parentElement?.getAttribute('title')).toBe(suspended.reason);
    const target = screen.getByText(
      ar('admin.audit.targetNamed', {
        type: ar('admin.audit.targets.user'),
        name: suspended.targetName,
      }),
    );
    expect(target.closest('td')?.className).toBe('table__wrap');
  });

  it('reads the first page of the last thirty days in the panel’s zone, once in strict mode', async () => {
    const { api } = open(fakeApi(), { strict: true });
    await screen.findByText(ar('admin.audit.actions.teacherSuspend'));
    const zone = panelTimeZone();
    const today = todayIn(zone);
    expect(api.audit.list.query).toHaveBeenCalledTimes(1);
    expect(api.audit.list.query).toHaveBeenCalledWith({
      from: daysBefore(today, 29),
      to: today,
      timeZone: zone,
      page: 1,
    });
  });

  it('reads the whole log once the chip is removed, and searches once the typing stops', async () => {
    const { api } = open();
    await screen.findByText(ar('admin.audit.actions.teacherSuspend'));
    fireEvent.click(screen.getByRole('button', { name: ar('admin.audit.a11y.removeDateFilter') }));
    await waitFor(() => expect(api.audit.list.query).toHaveBeenLastCalledWith({ page: 1 }));
    expect(
      await screen.findByText(
        ar('admin.audit.pagerSummaryAll', {
          shown: 3,
          total: 3,
          city: cityName(panelTimeZone(), 'ar'),
        }),
      ),
    ).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(ar('admin.audit.search.placeholder')), {
      target: { value: '  بلاغات ' },
    });
    await waitFor(() =>
      expect(api.audit.list.query).toHaveBeenLastCalledWith({ search: 'بلاغات', page: 1 }),
    );
  });

  it('opens an entry: what changed, its reason, its number', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const zone = panelTimeZone();
        const cells = await screen.findAllByText(t('admin.audit.actions.teacherSuspend'));
        fireEvent.click(cells.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
        const detail = within(
          await screen.findByRole('complementary', { name: t('admin.audit.a11y.detail') }),
        );
        const target = t('admin.audit.targetNamed', {
          type: t('admin.audit.targets.user'),
          name: suspended.targetName,
        });
        expect(
          await detail.findByText(
            t('admin.audit.detail.title', {
              action: t('admin.audit.actions.teacherSuspend'),
              target,
            }),
          ),
        ).toBeTruthy();
        expect(
          detail.getByText(
            t('admin.audit.detail.meta', {
              date: dayMonthYear(suspended.occurredAt, locale, zone),
              time: timeOfDay(suspended.occurredAt, locale, zone),
              admin: suspended.adminName,
            }),
          ),
        ).toBeTruthy();
        expect(detail.getByText(t('admin.audit.fields.accountStatus'))).toBeTruthy();
        expect(detail.getByText(t('admin.status.account.active'))).toBeTruthy();
        expect(detail.getByText(t('admin.status.account.suspended'))).toBeTruthy();
        expect(detail.getByText(suspended.reason)).toBeTruthy();
        expect(detail.getByText(SUSPEND)).toBeTruthy();
        expect(detail.getByText(t('admin.audit.detail.footer'))).toBeTruthy();
      },
    );
  });

  it('draws a revoked approval as its badges, never as the stored word (B14d-1 review)', async () => {
    const api = fakeApi();
    api.audit.get.query.mockResolvedValue({
      ...suspended,
      action: 'teacher.revoke',
      before: { verificationStatus: 'approved' },
      after: { verificationStatus: 'revoked' },
    });
    open(api);
    const cells = await screen.findAllByText(ar('admin.audit.actions.teacherSuspend'));
    fireEvent.click(cells.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
    const detail = within(
      await screen.findByRole('complementary', { name: ar('admin.audit.a11y.detail') }),
    );
    expect(await detail.findByText(ar('admin.audit.values.verification.revoked'))).toBeTruthy();
    expect(detail.getByText(ar('admin.audit.values.verification.approved'))).toBeTruthy();
    expect(detail.queryByText('revoked')).toBeNull();
  });

  // T116 (c): an application decision's status reads as the application's state, never the
  // credential's; its reasons as the dialog's; a value with no word as stored (owner, 2026-10-29).
  async function detailOf(entry: Record<string, unknown>) {
    const api = fakeApi();
    api.audit.get.query.mockResolvedValue({ ...suspended, ...entry });
    open(api);
    const cells = await screen.findAllByText(ar('admin.audit.actions.teacherSuspend'));
    fireEvent.click(cells.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
    return within(
      await screen.findByRole('complementary', { name: ar('admin.audit.a11y.detail') }),
    );
  }

  it('reads an application approval as the application’s states, not the credential’s', async () => {
    const detail = await detailOf({
      action: 'application.approve',
      before: { status: 'in_review' },
      after: { status: 'approved', subjectIds: ['01a18400-0000-7000-8000-0000000000aa'] },
    });
    expect(await detail.findByText(ar('admin.status.application.inReview'))).toBeTruthy();
    expect(detail.getByText(ar('admin.status.application.approved'))).toBeTruthy();
    expect(detail.queryByText(ar('admin.status.credential.verified'))).toBeNull();
    expect(detail.queryByText('in_review')).toBeNull();
  });

  it('reads a decision’s reasons as the dialog names them, and an unknown value as stored', async () => {
    const rejected = await detailOf({
      action: 'application.reject',
      before: { status: 'needs_document' },
      after: { status: 'rejected', reasonChoice: 'name_mismatch' },
    });
    expect(
      await rejected.findByText(ar('admin.dialogs.decision.reasons.nameMismatch')),
    ).toBeTruthy();
    expect(rejected.getByText(ar('admin.status.application.waitingOnApplicant'))).toBeTruthy();
    expect(rejected.getByText(ar('admin.status.application.rejected'))).toBeTruthy();
    cleanup();
    const asked = await detailOf({
      action: 'application.request_info',
      before: { status: 'in_review' },
      after: { status: 'needs_document', needed: ['id_unclear', 'future_need'] },
    });
    expect(
      await asked.findByText(
        `${ar('admin.dialogs.decision.requestInfo.reasons.idUnclear')}، future_need`,
      ),
    ).toBeTruthy();
    cleanup();
    const banned = await detailOf({
      action: 'application.ban',
      before: { status: 'in_review' },
      after: { status: 'banned', reasonChoice: 'forged_documents' },
    });
    expect(await banned.findByText(ar('admin.status.application.banned'))).toBeTruthy();
    expect(banned.getByText(ar('admin.dialogs.decision.ban.reasons.forgedDocuments'))).toBeTruthy();
  });

  // T155: a credential's request for another file names the application it set waiting, and an
  // older request's retired reason keeps its words.
  it('reads the application a document request moved, and a retired reason of an older entry', async () => {
    const requested = await detailOf({
      action: 'credential.request_document',
      before: { applicationStatus: 'in_review' },
      after: { applicationStatus: 'needs_document' },
    });
    expect(await requested.findByText(ar('admin.audit.fields.applicationStatus'))).toBeTruthy();
    expect(requested.getByText(ar('admin.status.application.inReview'))).toBeTruthy();
    expect(requested.getByText(ar('admin.status.application.waitingOnApplicant'))).toBeTruthy();
    expect(requested.queryByText('needs_document')).toBeNull();
    cleanup();
    const older = await detailOf({
      action: 'application.request_info',
      before: { status: 'in_review' },
      after: { status: 'needs_document', needed: ['ijazah_unreadable'] },
    });
    expect(
      await older.findByText(ar('admin.audit.values.retiredReasons.ijazahUnreadable')),
    ).toBeTruthy();
    expect(older.queryByText('ijazah_unreadable')).toBeNull();
  });

  it('links a credential’s entry to its credential', async () => {
    open();
    const link = await screen.findByRole('link', { name: ar('admin.audit.targets.credential') });
    fireEvent.click(link);
    await waitFor(() => expect(currentPath()).toBe(`/credentials?credential=${CREDENTIAL}`));
  });

  // T052, T053: the monitor's `payments.viewed` names the order it opened, linked to the monitor.
  it('names a payment order’s view and links it to the payments monitor', async () => {
    const ORDER = '0193a6f0-0000-7000-8000-0000000000f1';
    const api = fakeApi();
    api.audit.list.query.mockResolvedValue({
      rows: [
        {
          entryId: '0193a6f0-0000-7000-8000-0000000000e9',
          occurredAt: '2026-11-04T10:00:00.000Z',
          adminName: 'سارة عادل',
          action: 'payments.viewed',
          targetLabel: `طلب دفع · ${ORDER}`,
          targetType: 'payment',
          targetId: ORDER,
        },
      ],
      total: 1,
      pageSize: 25,
    });
    open(api);
    expect(await screen.findByText(ar('admin.audit.actions.paymentsViewed'))).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: ar('admin.audit.targets.payment') }));
    await waitFor(() => expect(currentPath()).toBe(`/payments?payment=${ORDER}`));
  });

  // 002:T154: what empties the last page (a decision, another administrator) leaves no page behind it.
  it('goes back to the last page when the one it is on is past it (T154)', async () => {
    const api = fakeApi();
    api.audit.list.query.mockImplementation(async (input) => {
      const { page } = input as { page: number };
      return page === 3
        ? { rows: [], total: 2, pageSize: 1 }
        : { rows: [suspended], total: 3, pageSize: 1 };
    });
    open(api);
    await screen.findByText(suspended.reason);
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '2' }).getAttribute('aria-current')).toBe('page'),
    );
    expect(screen.getByText(suspended.reason)).toBeTruthy();
  });

  it('says an empty period, an empty log, and a log that could not be read', async () => {
    const api = fakeApi();
    api.audit.list.query.mockResolvedValue({ rows: [], total: 0, pageSize: 25 });
    open(api);
    expect(await screen.findByText(ar('admin.audit.empty.title'))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ar('admin.audit.a11y.removeDateFilter') }));
    expect(await screen.findByText(ar('admin.audit.emptyAll.title'))).toBeTruthy();
    api.audit.list.query.mockRejectedValue(refusal('INTERNAL'));
    fireEvent.change(screen.getByPlaceholderText(ar('admin.audit.search.placeholder')), {
      target: { value: 'x' },
    });
    expect(
      await screen.findByText(
        ar('admin.common.loadError.title', { page: ar('admin.audit.title') }),
      ),
    ).toBeTruthy();
    expect(getLocale()).toBe('ar');
  });
});

// T002 of specs/004-sessions (contracts/admin-surface.md, "The audit actions' names"; the owner's
// decision of 2026-11-06 on the sixth analysis, M3): each of the twenty-eight actions Phase 3
// records is named by the catalogue's text, never the stored code, in Arabic and in English.
const PHASE_3_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['sessions.monitor.listed', 'عرض الاشتراكات', 'View enrollments'],
  ['sessions.monitor.viewed', 'عرض اشتراك', 'View an enrollment'],
  ['sessions.review.listed', 'عرض قائمة المراجعة', 'View the review queue'],
  ['sessions.review.viewed', 'عرض بيانات اتصال حلقة', "View a session's connection record"],
  ['provider_outages.listed', 'عرض انقطاعات الفيديو', 'View video outages'],
  ['disputes.listed', 'عرض الاعتراضات', 'View disputes'],
  ['dispute.viewed', 'عرض اعتراض', 'View a dispute'],
  ['cases.listed', 'عرض القضايا والشكاوى', 'View cases and complaints'],
  ['case.viewed', 'عرض قضية أو شكوى', 'View a case or complaint'],
  ['users.listed', 'عرض المستخدمين', 'View users'],
  ['user.viewed', 'عرض مستخدم', 'View a user'],
  ['chat.read', 'قراءة محادثة اعتراض', "Read a dispute's chat"],
  ['dispute.held_files_listed', 'عرض الملفات المحفوظة لاعتراض', "View a dispute's held files"],
  ['held_file.view', 'عرض ملف محفوظ', 'View a held file'],
  ['session.cancelled', 'إلغاء حلقة', 'Cancel a session'],
  ['enrollment.restored', 'استعادة اشتراك', 'Restore an enrollment'],
  ['session.review_resolved', 'حسم مراجعة حلقة', 'Settle a session under review'],
  ['session.outcome_corrected', 'تصحيح نتيجة حلقة', "Correct a session's outcome"],
  ['provider_outage.recorded', 'تسجيل انقطاع الفيديو', 'Record a video outage'],
  ['dispute.resolved', 'الفصل في اعتراض', 'Resolve a dispute'],
  ['dispute.revised', 'مراجعة حكم اعتراض', "Revise a dispute's ruling"],
  ['case.resolved', 'حلّ قضية', 'Resolve a case'],
  ['case.dismissed', 'رفض قضية', 'Dismiss a case'],
  ['case.opened_manually', 'فتح قضية تعويض يدويًا', 'Open a compensation case manually'],
  ['complaint.decided', 'البتّ في شكوى غياب المعلم', "Decide a complaint of a teacher's absence"],
  ['student.suspend', 'إيقاف طالب', 'Suspend student'],
  ['student.ban', 'حظر طالب', 'Ban student'],
  ['student.reinstate', 'إعادة تفعيل طالب', 'Reinstate student'],
];

describe('the Phase 3 actions by name (T002 of specs/004-sessions, M3)', () => {
  it('holds the twenty-eight actions of admin-surface.md’s table', () => {
    expect(new Set(PHASE_3_ACTIONS.map(([action]) => action)).size).toBe(28);
  });

  it.each(PHASE_3_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );

  it('names T088’s chat.file_view, never the stored code', () => {
    const said = (locale: 'ar' | 'en') =>
      actionText('chat.file_view', (key: MessageKey) => translate(locale, key));
    expect(said('ar')).toBe('فتح ملف في محادثة');
    expect(said('en')).toBe('Open a chat file');
  });

  it.each([
    ['enrollment', 'اشتراك', 'Enrollment'],
    ['dispute', 'اعتراض أو قضية', 'Dispute or case'],
    ['session', 'حلقة', 'Session'],
    ['provider_outage', 'انقطاع الفيديو', 'Video outage'],
  ] as const)('names the new target type %s «%s» and "%s"', (targetType, arText, enText) => {
    const row = { targetType, targetId: 'x', targetLabel: 'x' };
    expect(targetText(row, (key: MessageKey) => translate('ar', key))).toBe(arText);
    expect(targetText(row, (key: MessageKey) => translate('en', key))).toBe(enText);
  });
});

// B42b, T075 of specs/004-sessions (the follow-ups under T070 and T072): B42a's four new actions,
// T070's release and T072's three lifts, named by the catalogue's text in Arabic and in English, as
// admin-surface.md's table names the lifts; the release's row is the integration's (Q-R9).
const B42A_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['enrollment.slot_released', 'تحرير موعد اشتراك', "Release an enrollment's slot"],
  ['student.ban_lifted', 'رفع حظر طالب', "Lift a student's ban"],
  ['teacher.ban_lifted', 'رفع حظر معلم أو متقدم', "Lift a teacher's or an applicant's ban"],
  ['teacher.revocation_lifted', 'إلغاء سحب اعتماد معلم', "Lift a teacher's revocation"],
];

describe('T075: the release’s and the lifts’ actions by name', () => {
  it.each(B42A_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// B42c, T083 of specs/004-sessions (Q-R7 (a)): B42c's six new actions, T082's direct end, T077's
// three on a deleted teacher's kept data and its document's opening, and T081's deletion at the
// owner's request, named by the catalogue's text in Arabic and in English; admin-surface.md's rows
// and count are the integration's.
const B42C_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['enrollment.ended_by_admin', 'إنهاء اشتراك', 'End an enrollment'],
  ['kept_document.view', 'عرض وثيقة محفوظة لمعلم محذوف', "View a deleted teacher's kept document"],
  [
    'teacher.kept_data.erase_date_set',
    'تحديد موعد محو بيانات معلم محذوف',
    "Set the erase date of a deleted teacher's kept data",
  ],
  [
    'teacher.kept_data.erase_date_cleared',
    'إلغاء موعد محو بيانات معلم محذوف',
    "Clear the erase date of a deleted teacher's kept data",
  ],
  [
    'teacher.kept_data.erased',
    'محو البيانات المحفوظة لمعلم محذوف',
    "Erase a deleted teacher's kept data",
  ],
  ['user.deleted_by_admin', 'حذف حساب بطلب صاحبه', "Delete an account at its owner's request"],
];

describe('T083: B42c’s six actions by name', () => {
  it.each(B42C_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// R1 T206 (SRS DEC-136; lane B6's Q2): an administrator's cancel of a pending deletion
// (`users.cancelDeletion`), named by the catalogue's text in Arabic and in English.
describe('R1 T206: the cancel of a pending deletion by name', () => {
  it('user.deletion_cancelled_by_admin reads its text in both languages, never the stored code', () => {
    expect(
      actionText('user.deletion_cancelled_by_admin', (key: MessageKey) => translate('ar', key)),
    ).toBe('إلغاء حذف حساب معلّق');
    expect(
      actionText('user.deletion_cancelled_by_admin', (key: MessageKey) => translate('en', key)),
    ).toBe("Cancel an account's pending deletion");
  });
});

// R1 T207 (the owner's Q4 of 2026-12-13): an administrator's removal of a linked sign-in
// (`users.removeSignInIdentity`), named by the catalogue's text in Arabic and in English.
describe('R1 T207: the removal of a linked sign-in by name', () => {
  it('user.sign_in_identity_removed reads its text in both languages, never the stored code', () => {
    expect(
      actionText('user.sign_in_identity_removed', (key: MessageKey) => translate('ar', key)),
    ).toBe('إزالة طريقة دخول مرتبطة بحساب');
    expect(
      actionText('user.sign_in_identity_removed', (key: MessageKey) => translate('en', key)),
    ).toBe('Remove a sign-in linked to an account');
  });
});

// 005:T031 of specs/005-certification (FR-631; Q-D2 (a)): a deleted teacher's kept signature opened
// (`teachers.keptData.signatureLink`), named by the catalogue's text in Arabic and in English.
describe('005:T031: the kept signature’s opening by name', () => {
  it('kept_signature.view reads its text in both languages, never the stored code', () => {
    expect(actionText('kept_signature.view', (key: MessageKey) => translate('ar', key))).toBe(
      'عرض توقيع محفوظ لمعلم محذوف',
    );
    expect(actionText('kept_signature.view', (key: MessageKey) => translate('en', key))).toBe(
      "View a deleted teacher's kept signature",
    );
  });
});

describe('T058: RATE_LIMITED on the audit log', () => {
  it('the list says when to try again', async () => {
    const api = fakeApi();
    api.audit.list.query.mockRejectedValue(
      refusal('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '61' }]),
    );
    open(api);
    expect(await screen.findByText(ar('admin.common.rateLimitedIn', { count: 2 }))).toBeTruthy();
    expect(screen.queryByText(ar('admin.common.loadError.text'))).toBeNull();
  });

  it('an entry says to wait a little when no time is given', async () => {
    const api = fakeApi();
    api.audit.get.query.mockRejectedValue(refusal('RATE_LIMITED'));
    open(api);
    const cells = await screen.findAllByText(ar('admin.audit.actions.teacherSuspend'));
    fireEvent.click(cells.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
    const detail = within(
      await screen.findByRole('complementary', { name: ar('admin.audit.a11y.detail') }),
    );
    expect(await detail.findByText(ar('admin.common.rateLimited'))).toBeTruthy();
    expect(detail.queryByText(ar('admin.common.loadError.text'))).toBeNull();
  });
});

// 005:T011 (B47; FR-612; contracts/admin-surface.md, `reports.*`): the reports queue's three
// actions, named by the catalogue's text in Arabic and in English.
const B47_REPORT_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['reports.listed', 'عرض البلاغات', 'View reports'],
  ['report.viewed', 'عرض بلاغ', 'View a report'],
  ['report.resolved', 'البتّ في بلاغ', 'Resolve a report'],
];

describe('005:T011: the reports queue’s actions by name', () => {
  it.each(B47_REPORT_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

describe('005:T011: a report as an audit target', () => {
  it('names the target type user_report «بلاغ» and "Report"', () => {
    const row = { targetType: 'user_report' as const, targetId: 'x', targetLabel: 'x' };
    expect(targetText(row, (key: MessageKey) => translate('ar', key))).toBe('بلاغ');
    expect(targetText(row, (key: MessageKey) => translate('en', key))).toBe('Report');
  });
});

// 005:T013 (B47; FR-614, FR-615; contracts/admin-surface.md, `genderFlags.*`): the gender-flag
// queue's four actions, named by the catalogue's text in Arabic and in English (T083's per-action
// pattern). Each is audited on the flagged person (`user`), so no new target type.
const B47_GENDER_FLAG_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['gender_flags.listed', 'عرض بلاغات الجنس', 'View gender flags'],
  ['gender_flag.viewed', 'عرض بلاغ جنس', 'View a gender flag'],
  ['gender_flag.raised', 'رفع بلاغ جنس', 'Raise a gender flag'],
  ['gender_flag.dismissed', 'رفض بلاغ جنس', 'Dismiss a gender flag'],
  // 005:T014: the correction, with the gender before and after in the entry.
  ['gender.corrected', 'تصحيح الجنس المعلن', 'Correct a declared gender'],
  // 005:T015: the fraud ban.
  ['gender.fraud_banned', 'حظر لتزوير الجنس', 'Ban for gender fraud'],
];

describe('005:T013: the gender-flag queue’s actions by name', () => {
  it.each(B47_GENDER_FLAG_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// 005:T024 (B49; FR-624; contracts/admin-surface.md, `settings.*`): the settings page's read, on
// the reader (`admin`), and its change, on the key (`setting`), named by the catalogue's text in
// Arabic and in English (T083's per-action pattern); both target types exist, so none is new.
const B49_SETTINGS_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['settings.listed', 'عرض الإعدادات', 'View settings'],
  ['setting.changed', 'تعديل إعداد', 'Change a setting'],
];

describe('005:T024: the settings page’s actions by name', () => {
  it.each(B49_SETTINGS_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// 003:T105 (track 2, B-M2; SRS DEC-89): «تحويلات المعلمين»'s two reads and the mark «تم الصرف», named by
// the catalogue's text in Arabic and in English (T083's per-action pattern); each is audited on the
// reader (`admin`) or the teacher (`user`), so no new target type.
const T105_PAYOUT_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['payouts.listed', 'عرض تحويلات المعلمين', 'View teacher payouts'],
  ['payouts.viewed', 'عرض تحويلات معلم', "View a teacher's payouts"],
  ['payout_release.marked', 'تسجيل صرف مستحق لمعلم', "Mark a teacher's release paid"],
  // The undo of a mark made in error (the owner, 2026-11-18).
  ['payout_release.unmarked', 'التراجع عن صرف مستحق لمعلم', "Undo a teacher's release paid mark"],
];

// 003:T126 (SRS DEC-96's last clause; the owner's Q15 (a)): a release's mark and unmark carry the
// release in `after`, its id, enrollment, part and amount in piasters. The entry labels the four
// fields and shows the amount in pounds (the payouts page's formatter) and the part in the payouts
// page's words, in both languages: never 700000, never `recitation_end`.
describe('003:T126: a release’s mark and unmark name the release and its amount', () => {
  const RELEASE = '0193a6f0-0000-7000-8000-0000000000f1';
  const ENROLLMENT = '0193a6f0-0000-7000-8000-0000000000d1';
  const RELEASES = [
    [
      'payout_release.marked',
      'recitation_end',
      700_000,
      '7,000.00',
      'admin.money.payouts.part.recitationEnd',
    ],
    [
      'payout_release.unmarked',
      'ijazah_half',
      175_000,
      '1,750.00',
      'admin.money.payouts.part.ijazahHalf',
    ],
    [
      'payout_release.unmarked',
      'direct_end',
      280_000,
      '2,800.00',
      'admin.money.payouts.part.directEnd',
    ],
  ] as const;

  it.each(RELEASES)(
    '%s of a %s release of %d piasters reads its four fields, the amount in pounds and the part in words',
    async (action, milestone, amount, pounds, part) => {
      const api = fakeApi();
      api.audit.get.query.mockResolvedValue({
        ...suspended,
        action,
        after: {
          releaseId: RELEASE,
          enrollmentId: ENROLLMENT,
          milestone,
          amount_piasters: amount,
        },
      });
      await inBothLocales(
        () => open(api),
        async (t) => {
          const cells = await screen.findAllByText(t('admin.audit.actions.teacherSuspend'));
          fireEvent.click(cells.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
          const detail = within(
            await screen.findByRole('complementary', { name: t('admin.audit.a11y.detail') }),
          );
          expect(await detail.findByText(RELEASE)).toBeTruthy();
          for (const field of ['releaseId', 'enrollmentId', 'milestone', 'amount'] as const) {
            expect(detail.getByText(t(`admin.audit.fields.${field}`))).toBeTruthy();
          }
          expect(detail.getByText(ENROLLMENT)).toBeTruthy();
          expect(detail.getByText(t('admin.common.amount', { amount: pounds }))).toBeTruthy();
          expect(detail.getByText(t(part))).toBeTruthy();
          for (const raw of [String(amount), milestone, 'amount_piasters', 'milestone']) {
            expect(detail.queryByText(raw)).toBeNull();
          }
        },
      );
    },
  );
});

describe('003:T105: the payouts page’s actions by name', () => {
  it.each(T105_PAYOUT_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// 003:T110 (track 2, B-M2; ADR 0025 D4; Q-C5): `payments.caseAmount`'s read, audited on the case
// (`dispute`, as `case.viewed`), so no new target type.
describe('003:T110: the case amount’s read by name', () => {
  it('payments.case_amount_viewed reads «عرض مبلغ حالة تعويض» and "View a case’s amount", never the stored code', () => {
    const action = 'payments.case_amount_viewed';
    expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(
      'عرض مبلغ حالة تعويض',
    );
    expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(
      'View a case’s amount',
    );
  });
});

// R1a (002:T174; SRS DEC-97, FR-ADMIN-17 as amended; the owner's Q-1 (a)): an entry whose note is in
// a history carries the marker `note_given` as its reason; both pages say it in words, linked to the
// entry's target, and never show the marker itself.
describe('a reason kept in the history (R1a, T174)', () => {
  const APPLICANT = '0193a6f0-0000-7000-8000-0000000000b7';
  const REJECTED = '0193a6f0-0000-7000-8000-0000000000e7';
  const rejected = {
    entryId: REJECTED,
    occurredAt: '2026-10-16T09:00:00.000Z',
    adminName: 'سارة عادل',
    action: 'application.reject',
    targetLabel: `طلب · ${APPLICANT}`,
    targetName: 'منى عبد الرحمن',
    targetType: 'teacher_application',
    targetId: APPLICANT,
    reason: 'note_given',
  } as const;

  function withRejection() {
    const api = fakeApi();
    api.audit.list.query.mockResolvedValue({ rows: [rejected], total: 1, pageSize: 25 });
    api.audit.get.query.mockResolvedValue({
      ...rejected,
      before: { status: 'in_review' },
      after: { status: 'rejected', reasonChoice: 'other' },
    });
    return api;
  }

  it('the list says it in words, linked to the application, in both languages', async () => {
    await inBothLocales(
      () => open(withRejection()),
      async (t) => {
        const words = await screen.findByRole('link', { name: t('admin.audit.values.noteGiven') });
        expect(words.getAttribute('href')).toBe(`/applications?teacher=${APPLICANT}`);
        expect(screen.queryByText('note_given')).toBeNull();
      },
    );
  });

  it('the detail says it in words, linked to the application, and opens it', async () => {
    open(withRejection());
    const cells = await screen.findAllByText(ar('admin.audit.actions.rejectApplication'));
    fireEvent.click(cells.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
    const detail = within(
      await screen.findByRole('complementary', { name: ar('admin.audit.a11y.detail') }),
    );
    const words = await detail.findByRole('link', { name: ar('admin.audit.values.noteGiven') });
    expect(detail.queryByText('note_given')).toBeNull();
    fireEvent.click(words);
    await waitFor(() => expect(currentPath()).toBe(`/applications?teacher=${APPLICANT}`));
  });
});

// R1a (002:T174; the owner's answer to Q-A1-3, 2026-11-22): a credential's entry says the reason is
// in the credential's history, linked to the credential; an application's keeps the application's
// words. Each of the four credential actions, on the list and on the detail.
describe("a reason kept in the credential's history (R1a, T174, Q-A1-3)", () => {
  const APPLICANT = '0193a6f0-0000-7000-8000-0000000000b8';
  const ENTRY = '0193a6f0-0000-7000-8000-0000000000e8';
  const APPLICATION_ENTRY = '0193a6f0-0000-7000-8000-0000000000e9';
  const credentialEntry = (action: string) =>
    ({
      entryId: ENTRY,
      occurredAt: '2026-10-16T10:00:00.000Z',
      adminName: 'سارة عادل',
      action,
      targetLabel: `إجازة · ${CREDENTIAL}`,
      targetType: 'credential',
      targetId: CREDENTIAL,
      reason: 'note_given',
    }) as const;
  const applicationEntry = {
    entryId: APPLICATION_ENTRY,
    occurredAt: '2026-10-16T09:00:00.000Z',
    adminName: 'سارة عادل',
    action: 'application.request_info',
    targetLabel: `طلب · ${APPLICANT}`,
    targetName: 'منى عبد الرحمن',
    targetType: 'teacher_application',
    targetId: APPLICANT,
    reason: 'note_given',
  } as const;

  function withEntries(action: string, opened: 'credential' | 'application') {
    const api = fakeApi();
    api.audit.list.query.mockResolvedValue({
      rows: [credentialEntry(action), applicationEntry],
      total: 2,
      pageSize: 25,
    });
    api.audit.get.query.mockResolvedValue(
      opened === 'credential' ? credentialEntry(action) : applicationEntry,
    );
    return api;
  }

  const ACTIONS = [
    'credential.approve',
    'credential.reject',
    'credential.request_document',
    'credential.correct',
  ] as const;

  it.each(ACTIONS)(
    'the list: %s says the credential’s history, linked to the credential; the application’s entry keeps its words',
    async (action) => {
      await inBothLocales(
        () => open(withEntries(action, 'credential')),
        async (t) => {
          const credential = await screen.findByRole('link', {
            name: t('admin.audit.values.noteGivenCredential'),
          });
          expect(credential.getAttribute('href')).toBe(`/credentials?credential=${CREDENTIAL}`);
          const application = screen.getByRole('link', { name: t('admin.audit.values.noteGiven') });
          expect(application.getAttribute('href')).toBe(`/applications?teacher=${APPLICANT}`);
          expect(
            screen.getAllByRole('link', { name: t('admin.audit.values.noteGiven') }),
          ).toHaveLength(1);
          expect(screen.queryByText('note_given')).toBeNull();
        },
      );
    },
  );

  async function openDetail(name: string) {
    const cells = await screen.findAllByText(name);
    fireEvent.click(cells.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
    return within(
      await screen.findByRole('complementary', { name: ar('admin.audit.a11y.detail') }),
    );
  }

  it.each(ACTIONS)(
    'the detail: %s says the credential’s history, linked to the credential, and opens it',
    async (action) => {
      open(withEntries(action, 'credential'));
      const detail = await openDetail(actionText(action, (key) => ar(key)));
      const words = await detail.findByRole('link', {
        name: ar('admin.audit.values.noteGivenCredential'),
      });
      expect(detail.queryByRole('link', { name: ar('admin.audit.values.noteGiven') })).toBeNull();
      fireEvent.click(words);
      await waitFor(() => expect(currentPath()).toBe(`/credentials?credential=${CREDENTIAL}`));
    },
  );

  it('the detail: an application’s entry keeps the application’s words', async () => {
    open(withEntries('credential.reject', 'application'));
    const detail = await openDetail(ar('admin.audit.actions.requestMoreInfo'));
    expect(
      await detail.findByRole('link', { name: ar('admin.audit.values.noteGiven') }),
    ).toBeTruthy();
    expect(
      detail.queryByRole('link', { name: ar('admin.audit.values.noteGivenCredential') }),
    ).toBeNull();
  });
});

// 006:T008 (SRS DEC-112; the owner approved the three labels as proposed): `programmes.decide`'s
// entries, on the enrollment (`enrollment`), so no new target type. `.declined` has no writer while
// the refusal request is gone (a stop's decline is T017's); its label is written all the same.
const T008_PROGRAMME_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['programme_request.approved', 'اعتماد طلب في برنامج الإجازة', 'Programme request approved'],
  ['programme_request.declined', 'رفض طلب في برنامج الإجازة', 'Programme request declined'],
  ['programme_request.extended', 'تمديد مهلة في برنامج الإجازة', 'Programme deadline extended'],
];

describe('006:T008: the programme decisions by name', () => {
  it.each(T008_PROGRAMME_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// 006:T021 (B-P4; T018's follow-up (3); Q-f4 (a)): the programme queue's and page's reads, audited
// `programmes.listed` (on the reader) and `programmes.viewed` (on the enrollment), by name.
const T021_PROGRAMME_READS: readonly (readonly [string, string, string])[] = [
  ['programmes.listed', 'عرض طابور برامج الإجازة', 'View the ijazah programmes queue'],
  ['programmes.viewed', 'عرض برنامج إجازة', 'View an ijazah programme'],
];

describe('006:T021: the programme reads by name', () => {
  it.each(T021_PROGRAMME_READS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// 006:T049 (R4; the owner's answer 4 of 2026-12-15): `programmes.hideNotes` and its undo, on the
// enrollment, by name.
const T049_NOTES_ACTIONS: readonly (readonly [string, string, string])[] = [
  [
    'programme.notes_hidden',
    'إخفاء ملاحظات التقييم عن الطالب',
    'Assessment notes hidden from the student',
  ],
  [
    'programme.notes_shown',
    'إظهار ملاحظات التقييم للطالب',
    'Assessment notes shown to the student',
  ],
];

describe('006:T049: the notes’ hide and its undo by name', () => {
  it.each(T049_NOTES_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// 002:T178 (R2, Q-4 (a); SRS DEC-108, ADR 0019 D3): the server owner's script
// (`scripts/ops/first-admin.ts`), audited under the seeded administrator on the administrator it
// wrote or recovered (`admin`), so no new target type.
const T178_SCRIPT_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['admin.bootstrap', 'إنشاء أول مشرف من الخادم', 'First administrator created on the server'],
  ['admin.recover', 'استعادة مشرف من الخادم', 'Administrator recovered on the server'],
];

describe('002:T178: the server script’s actions by name', () => {
  it.each(T178_SCRIPT_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// 006:T031 and T032 (B-FA; FR-759, FR-762): the free offers' and the excused release's entries by
// name. `free_offers.listed`, `free_offer.started` and `.ended` are on the reader (`admin`),
// `free_offer.ended_on_date` by the administrator who set the end date (Q-f4), the two corrections
// on the enrollment, the excused release's add and cancel on the teacher: no new target type.
const B_FA_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['free_offers.listed', 'عرض قائمة العروض المجانية', 'View the free offers'],
  ['free_offer.started', 'تشغيل عرض التقييم المجاني', 'Turn on a free assessment offer'],
  ['free_offer.ended', 'إيقاف عرض التقييم المجاني', 'Turn off a free assessment offer'],
  [
    'free_offer.ended_on_date',
    'انتهاء عرض التقييم المجاني في تاريخ النهاية الذي حدده المشرف',
    'Free assessment offer ended on the end date the administrator set',
  ],
  [
    'free_offer.allowance_returned',
    'إعادة فرصة تقييم مجاني لطالب',
    "Return a student's free assessment",
  ],
  [
    'free_offer.allowance_counted_again',
    'احتساب فرصة تقييم مجاني لطالب مجددًا',
    "Count a student's free assessment again",
  ],
  ['payout_release.excused_added', 'إضافة صرف بعذر لمعلم', "Add a teacher's excused release"],
  [
    'payout_release.excused_cancelled',
    'إلغاء صرف بعذر لمعلم',
    "Cancel a teacher's excused release",
  ],
];

describe('006:T031, T032: the free offers’ and the excused release’s actions by name', () => {
  it.each(B_FA_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// 006:T045 (B-MW lane g; Q-e1-4, Q-g3; FR-785): the time requests' entries by name, each on the
// enrollment: lane e1's cancel and return, and this lane's read of the times and requests.
const B_MW_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['time_request.cancelled', 'إلغاء طلب تغيير موعد', 'Cancelled a time change request'],
  [
    'time_request.returned',
    'استبعاد طلب تغيير موعد من العدّ',
    'Excluded a time change request from the count',
  ],
  [
    'time_requests.viewed',
    'عرض مواعيد الاشتراك وطلبات تغييرها',
    "Viewed an enrollment's times and change requests",
  ],
];

describe('006:T045: the time requests’ actions by name', () => {
  it.each(B_MW_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// 002:T149: the sign-in's own entries, on the administrator's account.
describe('002:T149: the sign-in’s actions by name', () => {
  it.each([
    ['admin.locked_out', 'قفل حساب مشرف مؤقتًا', 'Administrator account locked for a while'],
    ['admin.mfa_enrolled', 'إعداد التحقق بخطوتين', 'Two-step verification set up'],
    ['admin.password_set', 'تعيين كلمة المرور', 'Password set'],
    ['admin.recovery_code_used', 'الدخول برمز استرداد', 'Sign-in with a recovery code'],
    ['admin.sign_in_failed', 'محاولة دخول مرفوضة', 'Sign-in refused'],
  ] as const)('%s reads «%s» and "%s", never the stored code', (action, arText, enText) => {
    expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
    expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
  });
});

// 006:T031, T032 (B-FA; lane a's Q-a4, the owner's «موافق», 2026-12-01): the new entries' `after`
// fields in words, in both languages. An excused release's `cap_piasters` reads as the cap then, in
// pounds; a free offer's track, period, end reason and instants in words, its numbers with 0 as «no
// limit», the numbers it started with on one line each; a free assessment's return by its reason.
// Never a stored field name or a stored code.
describe('006:T031, T032: the free offers’ and the excused release’s fields in words', () => {
  const OFFER = '0193a6f0-0000-7000-8000-0000000000b1';
  const RELEASE = '0193a6f0-0000-7000-8000-0000000000f2';
  const ENROLLMENT = '0193a6f0-0000-7000-8000-0000000000d2';
  const ENDS_AT = '2026-12-31T21:59:59.999Z';
  const ENDED_AT = '2026-12-31T22:00:04.000Z';
  const RETURNED_AT = '2026-12-02T10:15:00.000Z';

  type T = (key: MessageKey, values?: Record<string, string | number>) => string;

  function openWith(action: string, fields: Record<string, unknown>) {
    const api = fakeApi();
    api.audit.get.query.mockResolvedValue({ ...suspended, action, ...fields });
    return open(api);
  }

  async function detailIn(t: T = ar) {
    const cells = await screen.findAllByText(t('admin.audit.actions.teacherSuspend'));
    fireEvent.click(cells.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
    return within(await screen.findByRole('complementary', { name: t('admin.audit.a11y.detail') }));
  }

  const instantOf = (t: T, locale: 'ar' | 'en', value: string) =>
    t('admin.common.dateTime', {
      date: dayMonthYear(value, locale, panelTimeZone()),
      time: timeOfDay(value, locale, panelTimeZone()),
    });

  it('payout_release.excused_added reads the cap then in pounds beside the amount', async () => {
    await inBothLocales(
      () =>
        openWith('payout_release.excused_added', {
          after: {
            releaseId: RELEASE,
            enrollmentId: ENROLLMENT,
            milestone: 'dropout_excused',
            amount_piasters: 50_000,
            cap_piasters: 38_500,
          },
        }),
      async (t) => {
        const detail = await detailIn(t);
        expect(await detail.findByText(t('admin.audit.fields.cap'))).toBeTruthy();
        expect(detail.getByText(t('admin.common.amount', { amount: '385.00' }))).toBeTruthy();
        expect(detail.getByText(t('admin.common.amount', { amount: '500.00' }))).toBeTruthy();
        expect(detail.getByText(t('admin.money.payouts.part.dropoutExcused'))).toBeTruthy();
        for (const raw of ['cap_piasters', '38500', 'dropout_excused']) {
          expect(detail.queryByText(raw)).toBeNull();
        }
      },
    );
  });

  it('free_offer.started reads the track, the period, N, the end date and the numbers in words', async () => {
    await inBothLocales(
      () =>
        openWith('free_offer.started', {
          after: {
            offerId: OFFER,
            track: 'recitation',
            periodMode: 'days_from_signup',
            periodDays: 14,
            endsAt: ENDS_AT,
            count: 1,
            everyDays: 0,
            dailyCap: 20,
          },
        }),
      async (t, locale) => {
        const detail = await detailIn(t);
        expect(await detail.findByText(OFFER)).toBeTruthy();
        for (const label of [
          'admin.audit.fields.offerId',
          'admin.freeOffers.list.columns.track',
          'admin.freeOffers.list.columns.period',
          'admin.audit.fields.periodDays',
          'admin.freeOffers.list.columns.endDate',
          'admin.audit.fields.count',
          'admin.audit.fields.everyDays',
          'admin.audit.fields.dailyCap',
        ] as const) {
          expect(detail.getByText(t(label))).toBeTruthy();
        }
        expect(detail.getByText(t('admin.freeOffers.track.recitation'))).toBeTruthy();
        expect(detail.getByText(t('admin.freeOffers.period.daysFromSignup'))).toBeTruthy();
        expect(detail.getByText('14')).toBeTruthy();
        expect(detail.getByText(instantOf(t, locale, ENDS_AT))).toBeTruthy();
        expect(detail.getByText(t('admin.dialogs.confirm.changeSetting.noLimit'))).toBeTruthy();
        expect(detail.getByText('20')).toBeTruthy();
        for (const raw of ['recitation', 'days_from_signup', 'periodMode', 'everyDays', ENDS_AT]) {
          expect(detail.queryByText(raw)).toBeNull();
        }
      },
    );
  });

  it('free_offer.ended reads the numbers it started with, one line each', async () => {
    openWith('free_offer.ended', {
      after: {
        offerId: OFFER,
        track: 'ijazah_track',
        endedAt: ENDED_AT,
        startedWith: { count: 2, everyDays: 7, dailyCap: 0 },
        count: 2,
        everyDays: 7,
        dailyCap: 0,
      },
    });
    const detail = await detailIn();
    expect(await detail.findByText(ar('admin.freeOffers.list.columns.numbers'))).toBeTruthy();
    expect(detail.getByText(ar('admin.freeOffers.track.ijazah'))).toBeTruthy();
    expect(detail.getByText(ar('admin.audit.fields.endedAt'))).toBeTruthy();
    expect(detail.getByText(instantOf(ar, 'ar', ENDED_AT))).toBeTruthy();
    expect(detail.getByText(ar('admin.freeOffers.list.count', { value: 2 }))).toBeTruthy();
    expect(
      detail.getByText(
        ar('admin.freeOffers.list.every', {
          value: ar('admin.settings.units.days', { value: 7 }),
        }),
      ),
    ).toBeTruthy();
    expect(
      detail.getByText(
        ar('admin.freeOffers.list.cap', {
          value: ar('admin.dialogs.confirm.changeSetting.noLimit'),
        }),
      ),
    ).toBeTruthy();
    expect(detail.queryByText('ijazah_track')).toBeNull();
    expect(detail.queryByText(/"count"/)).toBeNull();
  });

  it.each([
    ['end_date', 'admin.audit.values.endReason.endDate'],
    ['admin', 'admin.audit.values.endReason.admin'],
  ] as const)(
    'free_offer.ended_on_date reads the end reason %s in words',
    async (reason, words) => {
      openWith('free_offer.ended_on_date', {
        after: {
          offerId: OFFER,
          track: 'recitation',
          endsAt: ENDS_AT,
          endedAt: ENDED_AT,
          endReason: reason,
        },
      });
      const detail = await detailIn();
      expect(await detail.findByText(ar('admin.audit.fields.endReason'))).toBeTruthy();
      expect(detail.getByText(ar(words))).toBeTruthy();
      expect(detail.queryByText(reason)).toBeNull();
    },
  );

  it('free_offer.allowance_returned reads the return’s instant and its reason in words, before then after', async () => {
    await inBothLocales(
      () =>
        openWith('free_offer.allowance_returned', {
          before: { freeReturnedAt: null, freeReturnReason: null },
          after: { freeReturnedAt: RETURNED_AT, freeReturnReason: 'admin_returned' },
        }),
      async (t, locale) => {
        const detail = await detailIn(t);
        expect(await detail.findByText(t('admin.audit.fields.freeReturnedAt'))).toBeTruthy();
        expect(detail.getByText(t('admin.audit.fields.freeReturnReason'))).toBeTruthy();
        expect(detail.getByText(instantOf(t, locale, RETURNED_AT))).toBeTruthy();
        expect(
          detail.getByText(t('admin.programme.assessment.returnReason.adminReturned')),
        ).toBeTruthy();
        for (const raw of ['admin_returned', 'freeReturnReason', RETURNED_AT]) {
          expect(detail.queryByText(raw)).toBeNull();
        }
      },
    );
  });

  // 002:T149: the sign-in's entries' fields.
  it.each([
    ['disabled', 'admin.audit.values.signInFailure.disabled'],
    ['locked', 'admin.audit.values.signInFailure.locked'],
    ['password_not_set', 'admin.audit.values.signInFailure.passwordNotSet'],
    ['wrong_code', 'admin.audit.values.signInFailure.wrongCode'],
    ['wrong_password', 'admin.audit.values.signInFailure.wrongPassword'],
    ['wrong_recovery_code', 'admin.audit.values.signInFailure.wrongRecoveryCode'],
    ['wrong_setup_code', 'admin.audit.values.signInFailure.wrongSetupCode'],
  ] as const)('admin.sign_in_failed reads the cause %s in words (T149)', async (cause, key) => {
    await inBothLocales(
      () => openWith('admin.sign_in_failed', { after: { cause } }),
      async (t) => {
        const detail = await detailIn(t);
        expect(await detail.findByText(t(key))).toBeTruthy();
        expect(detail.getByText(t('admin.audit.fields.cause'))).toBeTruthy();
        expect(detail.queryByText(cause)).toBeNull();
      },
    );
  });

  it('admin.locked_out reads until when, and admin.recovery_code_used the codes left (T149)', async () => {
    await inBothLocales(
      () => openWith('admin.locked_out', { after: { lockedUntilAt: RETURNED_AT } }),
      async (t, locale) => {
        const detail = await detailIn(t);
        expect(await detail.findByText(instantOf(t, locale, RETURNED_AT))).toBeTruthy();
        expect(detail.getByText(t('admin.audit.fields.lockedUntilAt'))).toBeTruthy();
      },
    );
    await inBothLocales(
      () => openWith('admin.recovery_code_used', { after: { remainingCodes: 8 } }),
      async (t) => {
        const detail = await detailIn(t);
        expect(await detail.findByText('8')).toBeTruthy();
        expect(detail.getByText(t('admin.audit.fields.remainingCodes'))).toBeTruthy();
      },
    );
  });

  it('a field of the same name on any other action keeps its stored value', async () => {
    openWith('probe.future_action', { after: { track: 'recitation' } });
    const detail = await detailIn();
    expect(await detail.findByText('recitation')).toBeTruthy();
    expect(detail.queryByText(ar('admin.freeOffers.track.recitation'))).toBeNull();
  });
});

// R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended; the owner's Q-E4 of 2026-12-14): the
// administrator's reads of the chat's blocks and his lift, named in Arabic and in English.
describe('R3 T094: the chat blocks’ read and lift by name', () => {
  it.each([
    ['chat_blocks.viewed', 'عرض حالات حظر المحادثة', "View a chat's blocks"],
    ['chat_block.lifted', 'إلغاء حظر محادثة', 'Lift a chat block'],
  ])('%s reads «%s» and "%s", never the stored code', (action, arText, enText) => {
    expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
    expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
  });
});

// 004:T090 (R3; the owner's B1 (a1) of 2026-12-14): a move request's withdrawal and its return to
// the weekly count, each on the enrollment, by name.
const R3_MOVE_ACTIONS: readonly (readonly [string, string, string])[] = [
  ['move_request.withdrawn', 'سحب طلب نقل حلقة', 'Withdrew a session move request'],
  [
    'move_request.returned',
    'استبعاد طلب نقل حلقة من العدّ',
    'Excluded a session move request from the count',
  ],
];

describe('004:T090: the move requests’ actions by name', () => {
  it.each(R3_MOVE_ACTIONS)(
    '%s reads «%s» and "%s", never the stored code',
    (action, arText, enText) => {
      expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
      expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
    },
  );
});

// 002:T219 (V10; FR-181): the log names what was touched. The stored label stands under the type and
// the name; a setting reads by its name, with its values in its unit; an enrollment, a person, a case
// and a dispute lead to their pages; and an entry's fields read in words.
describe('002:T219: what was touched', () => {
  const ID = '0193a6f0-0000-7000-8000-0000000000d7';
  const OTHER = '0193a6f0-0000-7000-8000-0000000000d8';
  const AT = '2026-12-02T10:15:00.000Z';
  type T = (key: MessageKey, values?: Record<string, string | number>) => string;

  const rowOf = (fields: Record<string, unknown>) => ({
    entryId: SUSPEND,
    occurredAt: '2026-12-15T08:20:00.000Z',
    adminName: 'سارة عادل',
    action: 'setting.changed',
    targetLabel: 'إعداد · admin_lockout_minutes',
    targetType: 'setting',
    targetId: 'admin_lockout_minutes',
    ...fields,
  });

  function openRow(fields: Record<string, unknown>, entry: Record<string, unknown> = {}) {
    const api = fakeApi();
    api.audit.list.query.mockResolvedValue({ rows: [rowOf(fields)], total: 1, pageSize: 25 });
    api.audit.get.query.mockResolvedValue({ ...rowOf(fields), ...entry });
    return open(api);
  }

  async function openedDetail(t: T = ar) {
    const label = await screen.findByText(
      (_text, node) => node?.tagName === 'BDI' && node.textContent === 'سارة عادل',
      { selector: 'td bdi' },
    );
    fireEvent.click(label.closest('tr') as HTMLElement);
    const detail = within(
      await screen.findByRole('complementary', { name: t('admin.audit.a11y.detail') }),
    );
    await detail.findByText(t('admin.audit.detail.entryTitle'));
    return detail;
  }

  /** The words beside `label` in the entry: what stood before and what stands after. */
  async function said(
    label: MessageKey,
    action: string,
    entry: Record<string, unknown>,
    t: T = ar,
  ): Promise<string> {
    openRow({ action, targetType: 'user', targetId: ID, targetLabel: `حساب · ${ID}` }, entry);
    const detail = await openedDetail(t);
    const text = detail.getByText(t(label)).closest('div')?.textContent ?? '';
    cleanup();
    return text.replace(t(label), '');
  }

  it('shows the stored label under the type and the name, in the list and in the entry', async () => {
    openRow({
      action: 'teacher.suspend',
      targetType: 'user',
      targetId: ID,
      targetName: 'الشيخ ياسر حمدي',
      targetLabel: `حساب · ${ID}`,
    });
    const inList = await screen.findByText(`حساب · ${ID}`);
    expect(inList.tagName).toBe('BDI');
    expect(inList.closest('.tone-muted')).toBeTruthy();
    const detail = await openedDetail();
    expect(detail.getByText(`حساب · ${ID}`)).toBeTruthy();
  });

  it('gives an old entry with no name its label too', async () => {
    openRow({
      action: 'session.cancelled',
      targetType: 'session',
      targetId: ID,
      targetLabel: `جلسة · ${ID}`,
    });
    expect(await screen.findByText(ar('admin.audit.targets.session'))).toBeTruthy();
    expect(screen.getByText(`جلسة · ${ID}`)).toBeTruthy();
  });

  it('names a setting, and reads its change from 10 to 15 in its unit', async () => {
    await inBothLocales(
      () => openRow({}, { before: { value: 10 }, after: { value: 15 }, settingUnit: 'minutes' }),
      async (t) => {
        const named = t('admin.audit.targetNamed', {
          type: t('admin.audit.targets.setting'),
          name: t('admin.settings.keys.admin_lockout_minutes'),
        });
        expect(await screen.findByText(named)).toBeTruthy();
        expect(screen.getByText('إعداد · admin_lockout_minutes')).toBeTruthy();
        const detail = await openedDetail(t);
        expect(detail.getByText(t('admin.audit.fields.value'))).toBeTruthy();
        expect(detail.getByText(t('admin.settings.units.minutes', { value: 10 }))).toBeTruthy();
        expect(detail.getByText(t('admin.settings.units.minutes', { value: 15 }))).toBeTruthy();
      },
    );
  });

  it('shows the label alone for a key the panel no longer names, its values as stored', async () => {
    const label = 'إعداد · a_key_long_gone';
    openRow(
      { targetId: 'a_key_long_gone', targetLabel: label },
      { before: { value: 10 }, after: { value: 15 } },
    );
    expect(await screen.findAllByText(label)).toHaveLength(1);
    const detail = await openedDetail();
    expect(detail.getByText('10')).toBeTruthy();
    expect(detail.getByText('15')).toBeTruthy();
  });

  it.each([
    ['enrollment.restored', 'enrollment', `/sessions?enrollment=${ID}`],
    ['teacher.suspend', 'user', `/users?user=${ID}`],
    ['dispute.resolved', 'dispute', `/disputes?dispute=${ID}`],
    ['held_file.view', 'dispute', `/disputes?dispute=${ID}`],
    ['case.resolved', 'dispute', `/cases?case=${ID}`],
    ['complaint.decided', 'dispute', `/cases?case=${ID}`],
    ['payments.case_amount_viewed', 'dispute', `/cases?case=${ID}`],
  ] as const)('%s leads from its %s to its page', async (action, targetType, href) => {
    openRow({ action, targetType, targetId: ID, targetLabel: `x · ${ID}` });
    const link = await screen.findByRole('link', { name: ar(`admin.audit.targets.${targetType}`) });
    expect(link.getAttribute('href')).toBe(href);
  });

  it('leads nowhere from a session or an outage', async () => {
    openRow({ action: 'session.cancelled', targetType: 'session', targetId: ID });
    const name = ar('admin.audit.targets.session');
    expect(await screen.findByText(name)).toBeTruthy();
    expect(screen.queryByRole('link', { name })).toBeNull();
  });

  it('names an approval’s subjects, one with no name as stored', async () => {
    expect(
      await said('admin.audit.fields.subjectIds', 'application.approve', {
        after: { subjectIds: [ID, OTHER] },
        subjectNames: { [ID]: 'حفظ القرآن' },
      }),
    ).toBe(`حفظ القرآن، ${OTHER}`);
  });

  it('reads an outage’s window and the lessons it moved', async () => {
    await inBothLocales(
      () =>
        openRow(
          {
            action: 'provider_outage.recorded',
            targetType: 'provider_outage',
            targetId: ID,
            targetLabel: `انقطاع الفيديو · ${ID}`,
          },
          { after: { startsAt: AT, endsAt: '2026-12-02T11:45:00.000Z', reclassified: 7 } },
        ),
      async (t, locale) => {
        const detail = await openedDetail(t);
        for (const [label, at] of [
          ['admin.audit.fields.outageStart', AT],
          ['admin.audit.fields.outageEnd', '2026-12-02T11:45:00.000Z'],
        ] as const) {
          expect(detail.getByText(t(label))).toBeTruthy();
          const written = t('admin.common.dateTime', {
            date: dayMonthYear(at, locale, panelTimeZone()),
            time: timeOfDay(at, locale, panelTimeZone()),
          });
          expect(detail.getByText(written)).toBeTruthy();
        }
        expect(detail.getByText(t('admin.audit.fields.reclassified'))).toBeTruthy();
        expect(detail.getByText('7')).toBeTruthy();
      },
    );
  });

  const SAID: readonly (readonly [
    string,
    MessageKey,
    string,
    Record<string, unknown>,
    readonly MessageKey[],
  ])[] = [
    [
      'a result before and after',
      'admin.audit.fields.sessionStatus',
      'session.review_resolved',
      { before: { sessionStatus: 'under_threshold' }, after: { sessionStatus: 'done' } },
      ['admin.status.session.underThreshold', 'admin.status.session.done'],
    ],
    [
      'an ended subscription’s state, not a credential’s',
      'admin.audit.fields.enrollmentStatus',
      'enrollment.ended_by_admin',
      { after: { status: 'cancelled' } },
      ['admin.status.enrollment.cancelled'],
    ],
    [
      'the weekly time kept',
      'admin.audit.fields.slot',
      'enrollment.ended_by_admin',
      { after: { slot: 'hold' } },
      ['admin.audit.values.slot.hold'],
    ],
    [
      'the weekly time freed',
      'admin.audit.fields.slot',
      'enrollment.ended_by_admin',
      { after: { slot: 'release' } },
      ['admin.audit.values.slot.release'],
    ],
    [
      'why a subscription ended',
      'admin.audit.fields.endCause',
      'enrollment.ended_by_admin',
      { after: { cause: 'student_complaint_ended' } },
      ['admin.sessions.endCause.studentComplaintEnded'],
    ],
    [
      'a ruling',
      'admin.audit.fields.resolution',
      'dispute.resolved',
      { after: { resolution: 're_marked' } },
      ['admin.disputes.ruling.re_marked'],
    ],
    [
      'a party',
      'admin.audit.fields.party',
      'case.opened_manually',
      { after: { party: 'teacher' } },
      ['admin.disputes.columns.teacher'],
    ],
    [
      'a complaint’s decision',
      'admin.audit.fields.decision',
      'complaint.decided',
      { after: { decision: 'close' } },
      ['admin.cases.decide.close.label'],
    ],
    [
      'a remedy handed over, its two ids unsaid',
      'admin.audit.fields.handedRemedy',
      'case.opened_manually',
      { after: { handedRemedy: { remedyId: ID, sessionId: OTHER } } },
      ['admin.audit.values.yes'],
    ],
    [
      'no remedy handed over',
      'admin.audit.fields.handedRemedy',
      'case.opened_manually',
      { after: { handedRemedy: null } },
      ['admin.audit.values.no'],
    ],
    [
      'a gender',
      'admin.audit.fields.gender',
      'gender.corrected',
      { before: { gender: 'male' }, after: { gender: 'female' } },
      ['admin.common.gender.male', 'admin.common.gender.female'],
    ],
    [
      'a removed sign-in’s service',
      'admin.audit.fields.provider',
      'user.sign_in_identity_removed',
      { before: { provider: 'google' } },
      ['admin.users.record.signInIdentities.provider.google', 'admin.audit.values.none'],
    ],
    [
      'a cleared erase date',
      'admin.audit.fields.eraseAt',
      'teacher.kept_data.erase_date_cleared',
      { after: { eraseAt: null } },
      ['admin.audit.values.none'],
    ],
  ];
  it.each(SAID)('says %s', async (_case, label, action, entry, words) => {
    const arrow = words.length === 1 ? '' : '←';
    expect(await said(label, action, entry)).toBe(words.map((word) => ar(word)).join(arrow));
  });

  it('counts a lift’s subscriptions, never their rows', async () => {
    expect(
      await said('admin.audit.fields.enrollments', 'teacher.ban_lifted', {
        after: {
          enrollments: [
            { enrollmentId: ID, restorable: true },
            { enrollmentId: OTHER, restorable: false },
          ],
        },
      }),
    ).toBe('2');
  });

  it('isolates the internal note as typed', async () => {
    openRow(
      { action: 'enrollment.ended_by_admin', targetType: 'enrollment', targetId: ID },
      { after: { internalNote: 'Called twice' } },
    );
    const detail = await openedDetail();
    expect(detail.getByText('Called twice').tagName).toBe('BDI');
  });

  it.each([
    ['user.certificate_name_set', 'تصحيح الاسم على الإجازة', 'Corrected the name on the ijazah'],
    ['admin.reinvite', 'إرسال دعوة جديدة', 'Sent a new invitation'],
    [
      'user.signed_out_everywhere',
      'تسجيل خروج مستخدم من كل أجهزته',
      'Sign a user out of every device',
    ],
    ['user.photo_viewed', 'عرض الصورة الشخصية لمستخدم', 'View a user’s profile photo'],
    ['user.photo_removed', 'إزالة الصورة الشخصية لمستخدم', 'Remove a user’s profile photo'],
  ])('%s reads «%s» and "%s", never the stored code', (action, arText, enText) => {
    expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
    expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
  });

  it('says the search takes the target’s number or the reason', () => {
    expect(ar('admin.audit.search.placeholder')).toBe('رقم الهدف أو السبب');
    expect(translate('en', 'admin.audit.search.placeholder')).toBe('Target number or reason');
  });
});
