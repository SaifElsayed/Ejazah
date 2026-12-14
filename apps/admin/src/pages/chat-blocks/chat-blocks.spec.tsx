// R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended; FR-518; the task's «The administrator»; the
// owner's Q-E8 of 2026-12-14): a user's and an enrollment's chat blocks in the administrator's panel.
// The section explains itself; lists every block as `chatBlocks.ofUser` / `.ofEnrollment` answer it,
// a page at a time (the next on «عرض المزيد»): who blocked whom (on a user's record, whether the user
// placed it or received it, with its enrollment's link; on an enrollment's, the two parties by name),
// when, standing or lifted, by whom and when; a standing block alone offers «إلغاء الحظر», a dialog
// whose mandatory reason is sent with the block's id and nothing else (`chatBlockLiftInput` is strict
// and the procedure is not keyed), the blocks read again after it and a refusal said in place.
// Arabic and English. Each case run red first against a stub of the section, or a named mutant.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { inBothLocales, mutation, query, refusal, type Translate } from '../../test/app-harness';
import { currentPath, renderPiece } from '../_shared/piece-harness';
import { ChatBlocksSection, type ChatBlocksSectionProps } from './ChatBlocksSection';
import type { ChatBlock, ChatBlocksPage } from './queries';

afterEach(() => setLocale('ar'));

const USER = '0199d0a0-0000-7000-8000-0000000cb001';
const OTHER = '0199d0a0-0000-7000-8000-0000000cb002';
const E1 = '0199d0a0-0000-7000-8000-0000000cbe01';
const E2 = '0199d0a0-0000-7000-8000-0000000cbe02';
const B = (n: number) => `0199d0a0-0000-7000-8000-0000000cbb0${n}`;
/** Lets a press's mutation, if one was started, reach the client before a "nothing sent" check. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/** Standing, placed by USER on OTHER. */
const STANDING: ChatBlock = {
  blockId: B(1),
  enrollmentId: E1,
  blockerUserId: USER,
  blockedUserId: OTHER,
  blockedAt: '2027-03-05T10:00:00.000Z',
};
/** Received by USER, lifted by an administrator. */
const LIFTED_BY_ADMIN: ChatBlock = {
  blockId: B(2),
  enrollmentId: E2,
  blockerUserId: OTHER,
  blockedUserId: USER,
  blockedAt: '2027-03-04T09:00:00.000Z',
  liftedAt: '2027-03-04T15:30:00.000Z',
  liftedBy: 'admin',
};
/** Placed by USER, lifted by USER. */
const LIFTED_BY_BLOCKER: ChatBlock = {
  blockId: B(3),
  enrollmentId: E1,
  blockerUserId: USER,
  blockedUserId: OTHER,
  blockedAt: '2027-03-02T08:00:00.000Z',
  liftedAt: '2027-03-03T08:00:00.000Z',
  liftedBy: 'blocker',
};
/** The second page's. */
const OLDER: ChatBlock = {
  blockId: B(4),
  enrollmentId: E1,
  blockerUserId: OTHER,
  blockedUserId: USER,
  blockedAt: '2027-02-20T08:00:00.000Z',
  liftedAt: '2027-02-21T08:00:00.000Z',
  liftedBy: 'blocker',
};

const FIRST: ChatBlocksPage = {
  blocks: [STANDING, LIFTED_BY_ADMIN, LIFTED_BY_BLOCKER],
  nextCursor: B(3),
};
const SECOND: ChatBlocksPage = { blocks: [OLDER] };

const student = { userId: USER, displayName: 'عبد الله حسن', deleted: false };
const teacher = { userId: OTHER, displayName: 'Sarah Adel', deleted: false };

function fakeApi(first: ChatBlocksPage = FIRST) {
  const api = { chatBlocks: { ofUser: query(), ofEnrollment: query(), lift: mutation() } };
  const page = async (input: unknown) =>
    (input as { cursor?: string }).cursor === B(3) ? SECOND : first;
  api.chatBlocks.ofUser.query.mockImplementation(page);
  api.chatBlocks.ofEnrollment.query.mockImplementation(page);
  api.chatBlocks.lift.mutate.mockResolvedValue({
    ...STANDING,
    liftedAt: '2027-03-06T10:00:00.000Z',
    liftedBy: 'admin',
  });
  return api;
}

const ON_USER: ChatBlocksSectionProps = { kind: 'user', userId: USER };
const ON_ENROLLMENT: ChatBlocksSectionProps = {
  kind: 'enrollment',
  enrollmentId: E1,
  student,
  teacher,
};

function open(props: ChatBlocksSectionProps = ON_USER, api = fakeApi()) {
  const rendered = renderPiece(() => <ChatBlocksSection {...props} />, api);
  return { ...rendered, api };
}

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);

function when(key: MessageKey, instant: string, t: Translate, locale: 'ar' | 'en') {
  const zone = panelTimeZone();
  return t(key, {
    date: dayMonthYear(instant, locale, zone),
    time: timeOfDay(instant, locale, zone),
  });
}

/** The list item of the block placed at `blockedAt`. */
async function rowOf(blockedAt: string, t: Translate = ar, locale: 'ar' | 'en' = 'ar') {
  const line = await screen.findByText(when('admin.chatBlocks.blockedAt', blockedAt, t, locale));
  return within(line.closest('li') as HTMLElement);
}

async function dialog(title: string) {
  const heading = await screen.findByRole('heading', { level: 2, name: title });
  return within(heading.closest('section.dialog') as HTMLElement);
}

async function openLift() {
  const row = await rowOf(STANDING.blockedAt);
  fireEvent.click(row.getByRole('button', { name: ar('admin.chatBlocks.lift.action') }));
  return dialog(ar('admin.chatBlocks.lift.title'));
}

function typeReason(view: ReturnType<typeof within>, reason: string) {
  fireEvent.change(view.getByLabelText(ar('admin.chatBlocks.lift.reasonLabel')), {
    target: { value: reason },
  });
}

describe('R3 T094 a user’s chat blocks (Q-E8)', () => {
  it('explains itself and lists each block the user placed or received: when, standing or lifted, by whom and when', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        expect(await screen.findByText(t('admin.chatBlocks.title'))).toBeTruthy();
        expect(screen.getByText(t('admin.chatBlocks.userLede'))).toBeTruthy();

        const standing = await rowOf(STANDING.blockedAt, t, locale);
        expect(standing.getByText(t('admin.chatBlocks.made'))).toBeTruthy();
        expect(standing.getByText(t('admin.chatBlocks.status.standing'))).toBeTruthy();

        const byAdmin = await rowOf(LIFTED_BY_ADMIN.blockedAt, t, locale);
        expect(byAdmin.getByText(t('admin.chatBlocks.received'))).toBeTruthy();
        expect(byAdmin.getByText(t('admin.chatBlocks.status.lifted'))).toBeTruthy();
        expect(
          byAdmin.getByText(
            when('admin.chatBlocks.liftedByAdmin', LIFTED_BY_ADMIN.liftedAt ?? '', t, locale),
          ),
        ).toBeTruthy();

        const byBlocker = await rowOf(LIFTED_BY_BLOCKER.blockedAt, t, locale);
        expect(byBlocker.getByText(t('admin.chatBlocks.made'))).toBeTruthy();
        expect(
          byBlocker.getByText(
            when('admin.chatBlocks.liftedByBlocker', LIFTED_BY_BLOCKER.liftedAt ?? '', t, locale),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('asks the server for the user named, and the next page on «عرض المزيد»', async () => {
    const { api } = open();
    await rowOf(STANDING.blockedAt);
    expect(api.chatBlocks.ofUser.query).toHaveBeenCalledWith({ targetUserId: USER });
    fireEvent.click(screen.getByRole('button', { name: ar('admin.chatBlocks.more') }));
    await rowOf(OLDER.blockedAt);
    expect(api.chatBlocks.ofUser.query).toHaveBeenCalledWith({ targetUserId: USER, cursor: B(3) });
    expect(screen.queryByRole('button', { name: ar('admin.chatBlocks.more') })).toBeNull();
  });

  it('links each block to its enrollment', async () => {
    open();
    const row = await rowOf(STANDING.blockedAt);
    fireEvent.click(row.getByRole('link', { name: ar('admin.chatBlocks.openEnrollment') }));
    await waitFor(() => expect(currentPath()).toBe(`/sessions?enrollment=${E1}`));
  });

  it('says when there is none', async () => {
    await inBothLocales(
      () => open(ON_USER, fakeApi({ blocks: [] })),
      async (t) => {
        expect(await screen.findByText(t('admin.chatBlocks.empty'))).toBeTruthy();
      },
    );
  });
});

describe('R3 T094 an enrollment’s chat blocks (Q-E8)', () => {
  it('explains itself and names who blocked whom from the enrollment’s parties', async () => {
    await inBothLocales(
      () => open(ON_ENROLLMENT),
      async (t, locale) => {
        expect(await screen.findByText(t('admin.chatBlocks.title'))).toBeTruthy();
        expect(screen.getByText(t('admin.chatBlocks.enrollmentLede'))).toBeTruthy();
        const standing = await rowOf(STANDING.blockedAt, t, locale);
        expect(
          standing.getByText(
            t('admin.chatBlocks.between', { blocker: 'عبد الله حسن', blocked: 'Sarah Adel' }),
          ),
        ).toBeTruthy();
        const received = await rowOf(LIFTED_BY_ADMIN.blockedAt, t, locale);
        expect(
          received.getByText(
            t('admin.chatBlocks.between', { blocker: 'Sarah Adel', blocked: 'عبد الله حسن' }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('asks the server for the enrollment named', async () => {
    const { api } = open(ON_ENROLLMENT);
    await rowOf(STANDING.blockedAt);
    expect(api.chatBlocks.ofEnrollment.query).toHaveBeenCalledWith({ enrollmentId: E1 });
    expect(api.chatBlocks.ofUser.query).not.toHaveBeenCalled();
  });
});

describe('R3 T094 the administrator’s lift (FR-ADMIN-4 as amended)', () => {
  it('offers «إلغاء الحظر» on a standing block only, never on a lifted one', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const lift = { name: t('admin.chatBlocks.lift.action') };
        expect((await rowOf(STANDING.blockedAt, t, locale)).getByRole('button', lift)).toBeTruthy();
        expect(
          (await rowOf(LIFTED_BY_ADMIN.blockedAt, t, locale)).queryByRole('button', lift),
        ).toBeNull();
        expect(
          (await rowOf(LIFTED_BY_BLOCKER.blockedAt, t, locale)).queryByRole('button', lift),
        ).toBeNull();
      },
    );
  });

  it('says what the lift does and refuses it without a reason: nothing is sent', async () => {
    const { api } = open();
    const view = await openLift();
    expect(view.getByText(ar('admin.chatBlocks.lift.effect'))).toBeTruthy();
    const confirm = view.getByRole('button', { name: ar('admin.chatBlocks.lift.confirm') });
    fireEvent.click(confirm);
    typeReason(view, '   ');
    fireEvent.click(confirm);
    await settle();
    expect(api.chatBlocks.lift.mutate).not.toHaveBeenCalled();
  });

  it('sends the block and the typed reason, nothing else, then reads the blocks again', async () => {
    const { api } = open();
    const view = await openLift();
    typeReason(view, '  طلب الطرفان المراسلة  ');
    fireEvent.click(view.getByRole('button', { name: ar('admin.chatBlocks.lift.confirm') }));
    await waitFor(() =>
      expect(api.chatBlocks.lift.mutate).toHaveBeenCalledWith({
        blockId: STANDING.blockId,
        reason: 'طلب الطرفان المراسلة',
      }),
    );
    await waitFor(() => expect(api.chatBlocks.ofUser.query.mock.calls.length).toBeGreaterThan(1));
    await waitFor(() =>
      expect(
        screen.queryByRole('heading', { level: 2, name: ar('admin.chatBlocks.lift.title') }),
      ).toBeNull(),
    );
  });

  it('says a refusal in place and keeps the dialog open', async () => {
    const api = fakeApi();
    api.chatBlocks.lift.mutate.mockRejectedValue(refusal('NOT_FOUND'));
    open(ON_USER, api);
    const view = await openLift();
    typeReason(view, 'سبب');
    fireEvent.click(view.getByRole('button', { name: ar('admin.chatBlocks.lift.confirm') }));
    expect(await view.findByText(ar('admin.chatBlocks.lift.notFound'))).toBeTruthy();
  });
});
