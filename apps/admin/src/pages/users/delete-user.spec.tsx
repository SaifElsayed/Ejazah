// 002:T223 (decision 31; 004:T079's part; FR-512): «حذف الحساب» on a person's record, over
// `users.delete`, in both languages. Three steps: what happens, at once and for good, with the
// running subscriptions a student's deletion ends; the typed word; the reason and the final button.
// Nothing is sent before the last; a teacher with running subscriptions is told to end them and goes
// no further; each refusal in its own words; nothing is offered on a deleted record.
// 002:T230: the last step asks a current code of one's own second factor, as `admins.disable`'s dialog
// does (T149); the button waits for it, and a wrong or spent code is said in place.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import {
  inBothLocales,
  mutation,
  query,
  refusal,
  renderApp,
  type Translate,
} from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);
const U1 = '0193a6f0-0000-7000-8000-0000000000b1';
const NAME = 'عبد الله حسن';

const student = {
  userId: U1,
  profile: {
    displayName: NAME,
    email: 'abdullah@example.test',
    joinedAt: '2026-10-01T09:00:00.000Z',
    deleted: false,
  },
  role: 'student',
  gender: 'male',
  isMinor: false,
  verificationStatus: null,
  accountStatus: 'active',
  cancellationRequests: { total: 0, recent: 0 },
  enrollmentsSlotHeldUntil: null,
  banRestoreWindowDays: 14,
  runningEnrollments: 2,
};
const teacher = {
  ...student,
  profile: { ...student.profile, teacher: { bio: 'نبذة', qualification: 'إجازة' } },
  role: 'teacher',
  verificationStatus: 'approved',
  runningEnrollments: 0,
  repeatedAbsences: [],
};

function fakeApi(record: Record<string, unknown>) {
  const api = {
    users: { list: query(), get: query(), delete: mutation() },
    chatBlocks: { ofUser: query() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.chatBlocks.ofUser.query.mockResolvedValue({ blocks: [] });
  api.users.list.query.mockResolvedValue({ items: [] });
  api.users.get.query.mockResolvedValue(record);
  api.users.delete.mutate.mockResolvedValue(undefined);
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: U1, displayName: 'سارة عادل', email: 'a@b.c' });
  return api;
}

function open(record: Record<string, unknown> = student) {
  const api = fakeApi(record);
  const { view } = renderApp({
    at: `/users?user=${U1}`,
    session: { token: 't', step: 'verified' },
    api,
  });
  return { view, api };
}

const panelOf = async (t: Translate) => {
  const panel = within(
    await screen.findByRole('complementary', { name: t('admin.users.detail.a11y') }),
  );
  await panel.findByText(t('admin.users.record.deleted'));
  return panel;
};

async function dialogOf(t: Translate) {
  fireEvent.click(
    (await panelOf(t)).getByRole('button', { name: t('admin.dialogs.deleteUser.button') }),
  );
  const heading = await screen.findByRole('heading', {
    level: 2,
    name: t('admin.dialogs.deleteUser.title', { name: NAME }),
  });
  return within(heading.closest('section.dialog') as HTMLElement);
}

type Dialog = Awaited<ReturnType<typeof dialogOf>>;
const buttonOf = (dialog: Dialog, name: string) =>
  dialog.getByRole('button', { name }) as HTMLButtonElement;

/** From the first step to the last: the word typed. */
function toTheReason(dialog: Dialog, t: Translate) {
  const next = () => fireEvent.click(buttonOf(dialog, t('admin.freeOffers.dialog.next')));
  next();
  const word = t('admin.dialogs.deleteUser.word');
  fireEvent.change(dialog.getByLabelText(t('admin.freeOffers.dialog.wordLabel', { word })), {
    target: { value: word },
  });
  next();
}

function writeReason(dialog: Dialog, t: Translate, reason: string) {
  fireEvent.change(dialog.getByLabelText(t('admin.dialogs.deleteUser.reasonLabel')), {
    target: { value: reason },
  });
}

/** 002:T230: the current code of one's own second factor, typed in the last step. */
function typeCode(dialog: Dialog, t: Translate, code: string) {
  fireEvent.change(dialog.getByLabelText(t('admin.common.a11y.digit1')), {
    target: { value: code },
  });
}

describe('002:T223 «حذف الحساب»', () => {
  it('a student: what ends now and what is kept, then the word, then the reason; nothing sent before the last button, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        const dialog = await dialogOf(t);
        for (const words of [
          t('admin.dialogs.deleteUser.effects.now'),
          t('admin.dialogs.deleteUser.effects.enrollments', { count: 2 }),
          t('admin.dialogs.deleteUser.effects.kept'),
        ]) {
          expect(dialog.getByText(words)).toBeTruthy();
        }
        expect(dialog.queryByText(t('admin.dialogs.deleteUser.effects.none'))).toBeNull();
        expect(dialog.queryByText(t('admin.dialogs.deleteUser.effects.pending'))).toBeNull();
        fireEvent.click(buttonOf(dialog, t('admin.freeOffers.dialog.next')));
        const word = t('admin.dialogs.deleteUser.word');
        const box = dialog.getByLabelText(t('admin.freeOffers.dialog.wordLabel', { word }));
        expect(buttonOf(dialog, t('admin.freeOffers.dialog.next')).disabled).toBe(true);
        fireEvent.change(box, { target: { value: 'x' } });
        expect(buttonOf(dialog, t('admin.freeOffers.dialog.next')).disabled).toBe(true);
        fireEvent.change(box, { target: { value: word } });
        fireEvent.click(buttonOf(dialog, t('admin.freeOffers.dialog.next')));
        const confirm = buttonOf(dialog, t('admin.dialogs.deleteUser.confirm'));
        expect(confirm.disabled).toBe(true);
        expect(dialog.getByText(t('admin.dialogs.deleteUser.reasonHint'))).toBeTruthy();
        writeReason(dialog, t, '   ');
        expect(confirm.disabled).toBe(true);
        // 002:T230: a reason without the code is not enough, nor a code cut short.
        expect(dialog.getByText(t('admin.admins.recovery.codeLabel'))).toBeTruthy();
        writeReason(dialog, t, 'سبب');
        expect(confirm.disabled).toBe(true);
        typeCode(dialog, t, '12345');
        expect(confirm.disabled).toBe(true);
        typeCode(dialog, t, '123456');
        expect(confirm.disabled).toBe(false);
        // Said again beside the final button: at once, and for good.
        expect(dialog.getByText(t('admin.dialogs.deleteUser.effects.now')).textContent).toMatch(
          /نهائيًا|for good/u,
        );
      },
    );
  });

  it('sends the person, the trimmed reason and a key once; closes and reads the record and the list again', async () => {
    const { api } = open();
    const dialog = await dialogOf(ar);
    toTheReason(dialog, ar);
    expect(api.users.delete.mutate).not.toHaveBeenCalled();
    writeReason(dialog, ar, ' طلبه بالبريد في ١٦ ديسمبر ');
    typeCode(dialog, ar, '123456');
    api.users.get.query.mockResolvedValue({
      ...student,
      profile: { ...student.profile, displayName: null, email: null, deleted: true },
    });
    const lists = api.users.list.query.mock.calls.length;
    fireEvent.click(buttonOf(dialog, ar('admin.dialogs.deleteUser.confirm')));
    await waitFor(() =>
      expect(api.users.delete.mutate.mock.calls).toEqual([
        [
          {
            targetUserId: U1,
            reason: 'طلبه بالبريد في ١٦ ديسمبر',
            idempotencyKey: expect.any(String),
            code: '123456',
          },
        ],
      ]),
    );
    await waitFor(() => expect(screen.queryByText(NAME)).toBeNull());
    expect((await panelOf(ar)).getByText(ar('admin.common.yes'))).toBeTruthy();
    expect(api.users.list.query.mock.calls.length).toBeGreaterThan(lists);
    expect(
      screen.queryByRole('button', { name: ar('admin.dialogs.deleteUser.button') }),
    ).toBeNull();
  });

  it('no running subscription, and the owner’s own pending deletion, each said', async () => {
    open({
      ...student,
      runningEnrollments: 0,
      pendingDeletion: {
        requestedAt: '2026-12-13T10:00:00.000Z',
        erasesAt: '2027-01-12T10:00:00.000Z',
      },
    });
    const dialog = await dialogOf(ar);
    expect(dialog.getByText(ar('admin.dialogs.deleteUser.effects.none'))).toBeTruthy();
    expect(dialog.getByText(ar('admin.dialogs.deleteUser.effects.pending'))).toBeTruthy();
  });

  it('a teacher with running subscriptions: the refusal’s words and no next step, in both languages', async () => {
    await inBothLocales(
      () => open({ ...teacher, runningEnrollments: 1 }),
      async (t) => {
        const dialog = await dialogOf(t);
        expect(
          dialog.getByText(t('admin.dialogs.deleteUser.refused.activeEnrollments')),
        ).toBeTruthy();
        expect(
          dialog.queryByText(t('admin.dialogs.deleteUser.effects.enrollments', { count: 1 })),
        ).toBeNull();
        expect(
          dialog.queryByRole('button', { name: t('admin.freeOffers.dialog.next') }),
        ).toBeNull();
      },
    );
  });

  it.each([
    ['CONFLICT', 'active_enrollments', 'admin.dialogs.deleteUser.refused.activeEnrollments'],
    [
      'CONFLICT',
      'pending_ijazah_requests',
      'admin.dialogs.deleteUser.refused.pendingIjazahRequests',
    ],
    ['CONFLICT', 'open_cases', 'admin.dialogs.deleteUser.refused.openCases'],
    ['NOT_FOUND', undefined, 'admin.dialogs.deleteUser.refused.notFound'],
    ['INTERNAL', undefined, 'admin.dialogs.submitError'],
    // 002:T230: a wrong or spent code in the words of the admins page's dialogs.
    ['CODE_INVALID', undefined, 'admin.admins.recovery.codeInvalid'],
  ] as const)(
    'says a refused %s %s in its own words, and resends with the same key',
    async (code, cause, words) => {
      const { api } = open(teacher);
      api.users.delete.mutate.mockRejectedValueOnce(
        refusal(code, cause === undefined ? [] : [{ path: 'cause', code: cause }]),
      );
      const dialog = await dialogOf(ar);
      toTheReason(dialog, ar);
      writeReason(dialog, ar, 'سبب');
      typeCode(dialog, ar, '123456');
      const confirm = buttonOf(dialog, ar('admin.dialogs.deleteUser.confirm'));
      fireEvent.click(confirm);
      expect(await dialog.findByText(ar(words))).toBeTruthy();
      fireEvent.click(confirm);
      await waitFor(() => expect(api.users.delete.mutate).toHaveBeenCalledTimes(2));
      const [first, second] = api.users.delete.mutate.mock.calls.map(
        ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
      );
      expect(second).toBe(first);
    },
  );

  it('a wrong code is said in place, and the next code clears it (002:T230)', async () => {
    const { api } = open();
    api.users.delete.mutate.mockRejectedValueOnce(refusal('CODE_INVALID'));
    const dialog = await dialogOf(ar);
    toTheReason(dialog, ar);
    writeReason(dialog, ar, 'سبب');
    typeCode(dialog, ar, '000000');
    fireEvent.click(buttonOf(dialog, ar('admin.dialogs.deleteUser.confirm')));
    expect(await dialog.findByText(ar('admin.admins.recovery.codeInvalid'))).toBeTruthy();
    typeCode(dialog, ar, '111111');
    expect(dialog.queryByText(ar('admin.admins.recovery.codeInvalid'))).toBeNull();
  });

  it.each([
    ['an active student', student, true],
    ['a suspended student', { ...student, accountStatus: 'suspended' }, true],
    ['a banned teacher', { ...teacher, accountStatus: 'banned' }, true],
    ['an account with no role', { ...student, role: null }, false],
    [
      'a deleted account',
      { ...student, profile: { ...student.profile, displayName: null, deleted: true } },
      false,
    ],
  ])(
    '%s: the button is there only while there is an account to delete',
    async (_, record, offered) => {
      open(record);
      const panel = await panelOf(ar);
      expect(
        panel.queryAllByRole('button', { name: ar('admin.dialogs.deleteUser.button') }),
      ).toHaveLength(offered ? 1 : 0);
    },
  );
});
