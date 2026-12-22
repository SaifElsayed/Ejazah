// 003:T105 (SRS DEC-89; the note under T105): «مستحقاتي», in both directions, as
// `teacher.dues.get` answers it. Two totals on top, held and paid; one row per part (a recitation
// package, the ijazah half and rest, a close's release) with its amount and state: held with when it
// falls due («لو مفيش شكوى»; with no date yet, the window's hours as read, 72 or 48: «بعد آخر حصة بـ
// 72 ساعة»), or waiting for an open complaint; due, awaiting the administration;
// paid with its date. «عليه»: his own share of each refund, with the reason when one is given. No
// order line and no student's name, even one a server sent by mistake.
//
// 003:T142 (SRS DEC-134, DEC-130, DEC-80; FR-419; the notes items 35, 50ب2, 58): the two lists.
// «قادم لك» (held and due): the nearest expected date first, 3 cards and «عرض الكل» when more; each
// amount beside its date («متوقّع …», or with none yet by its part: at half the sessions, after the
// last). «وصلك»: the paid ones newest first, each beside its payout date, 20 a load. «عليك» only
// while a deduction stands. The amount card: «قادم لك»'s total, the nearest and «وصلك». None of the
// retired words (held money, the administration's payout, the hours, a complaint) and no percent.
// Rule d: T105's cases on the totals, the state lines and the hours are rewritten or retired here.
// The owner's answers of 2026-12-13: «وصلك» is read a page at a time from `teacher.dues.paid` (C1
// (أ)); «عرض الكل» opens its own page, «قادم لك», with the full list (C2 (ب)); no part or reason
// names a complaint, and the ijazah's parts are «مسار الإجازة · الدفعة الأولى» and «… · باقي المبلغ»
// (C3 (ب)); the empty frame's text is the frame's.
import { type Piasters, piasters } from '@ijazah/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { Icon } from '../../../design/primitives';
import {
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { tokens } from '../../../design/tokens';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { formatDate, formatPounds } from '../../../lib/formatters';
import { fakeApi, type Procedure } from '../../shared/__tests__/api-double';
import ComingRoute from '../../../app/(teacher)/dues/coming';
import { COMING_DUES_ROUTE, ComingDues, TeacherDues } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
    canGoBack: () => true,
  },
}));

jest.mock('../../../lib/time-zone', () => ({ deviceTimeZone: () => 'Africa/Cairo' }));

const ZONE = 'Africa/Cairo';
const HELD_AT = '2026-11-20T18:00:00.000Z';
const DUE_AT = '2026-11-10T18:00:00.000Z';
const PAID_AT = '2026-11-05T09:30:00.000Z';
const STUDENT = 'آمال علي';

const me = {
  userId: '0193a6f0-0000-7000-8000-000000000002',
  role: 'teacher' as const,
  displayName: 'أحمد سالم',
  email: 'ahmed@example.com',
  gender: 'male' as const,
  dateOfBirth: '1980-01-01',
  preferredLanguage: 'ar' as const,
  timezone: ZONE,
  signInMethod: 'google' as const,
  memberSince: '2026-01-10T09:00:00Z',
  accountStatus: 'active' as const,
  landing: 'teacher_home' as const,
  teacher: {
    applicationStatus: 'approved' as const,
    verificationStatus: 'approved' as const,
    payout: { configured: true, verified: true },
  },
};

const dues = {
  held_piasters: 700_000,
  paid_piasters: 315_000,
  releases: [
    {
      part: 'ijazah_half',
      amount_piasters: 175_000,
      state: 'held',
      fallsDueAt: HELD_AT,
      waitsForCase: false,
    },
    { part: 'ijazah_end', amount_piasters: 525_000, state: 'held', waitsForCase: true },
    {
      part: 'recitation_end',
      amount_piasters: 490_000,
      state: 'due',
      fallsDueAt: DUE_AT,
      waitsForCase: false,
    },
    {
      part: 'teacher_dropout',
      amount_piasters: 210_000,
      state: 'paid',
      fallsDueAt: '2026-11-02T18:00:00.000Z',
      waitsForCase: false,
      paidAt: PAID_AT,
    },
    {
      part: 'student_complaint_close',
      amount_piasters: 105_000,
      state: 'paid',
      fallsDueAt: '2026-11-01T18:00:00.000Z',
      waitsForCase: false,
      paidAt: '2026-11-04T09:30:00.000Z',
    },
  ],
  deductions: [{ share_piasters: 63_000, caseReason: 'teacher_ended' }, { share_piasters: 31_550 }],
  disputeWindowHours: 72,
};

const said = (
  direction: 'rtl' | 'ltr',
  key: MessageKey,
  values?: Record<string, string | number>,
) => translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const localeOf = (direction: 'rtl' | 'ltr') => (direction === 'rtl' ? 'ar' : 'en');
const pounds = (direction: 'rtl' | 'ltr', amount_piasters: Piasters) =>
  formatPounds(amount_piasters, localeOf(direction));

let get: Procedure;
let paidPages: Procedure;

/** «وصلك» as `teacher.dues.paid` answers it, newest first. */
const PAID_PAGE = {
  items: [
    { part: 'teacher_dropout', amount_piasters: 210_000, paidAt: PAID_AT },
    {
      part: 'student_complaint_close',
      amount_piasters: 105_000,
      paidAt: '2026-11-04T09:30:00.000Z',
    },
  ],
};
let queries: QueryClient;
const withQueries = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.account.me.query.mockResolvedValue(me);
  get = jest.fn(async () => undefined) as Procedure;
  // `teacher.dues` is this feature's alone, so the shared double does not carry it.
  paidPages = jest.fn(async () => undefined) as Procedure;
  Object.assign(mockApi.api.teacher, {
    dues: { get: { query: get }, paid: { query: paidPages } },
  });
  get.mockResolvedValue(dues);
  paidPages.mockResolvedValue(PAID_PAGE);
  mockNavigate.mockReset();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

// 002:T246 (diff E G5; frames te52, te53).
describe('te52, te53 (002:T246)', () => {
  it('«قادم لك» is a pile of overlapping cards, each its name and amount over its date', async () => {
    const rendered = await renderIn('rtl', withQueries(() => <TeacherDues />)());
    await screen.findByTestId('dues-coming');
    expect(screen.getByText('باقة الحفظ')).toBeTruthy();
    const overlapping = nodesOf(rendered).filter(
      (node) => styleOf(node)['marginTop'] === -tokens.space['5'],
    );
    expect(overlapping).toHaveLength(2);
  });

  it('empty: the dues tab’s own icon', async () => {
    get.mockResolvedValue({ ...dues, releases: [], paid_piasters: 0, deductions: [] });
    paidPages.mockResolvedValue({ items: [] });
    const rendered = await renderIn('rtl', withQueries(() => <TeacherDues />)());
    expect(await screen.findByText('لا مستحقات بعد')).toBeTruthy();
    const drawn = JSON.stringify(rendered.toJSON());
    const wanted = await renderIn('rtl', <Icon name="tab-dues" size="md" />);
    const shape = nodesOf(wanted).flatMap((node) =>
      typeof node.props['d'] === 'string' ? [JSON.stringify(node.props['d'])] : [],
    );
    expect(shape.length).toBeGreaterThan(0);
    for (const d of shape) expect(drawn).toContain(d);
  });
});

describe('TeacherDues («مستحقاتي»)', () => {
  /** The words drawn inside `testID`, in their order on the screen. */
  const wordsIn = (testID: string): string[] =>
    within(screen.getByTestId(testID))
      .queryAllByText(/./)
      .map((node) => [node.props.children].flat().join(''));
  const coming = (
    part: string,
    amount_piasters: Piasters,
    fallsDueAt?: string,
    state: 'held' | 'due' = 'held',
  ) => ({
    part,
    amount_piasters,
    state,
    ...(fallsDueAt === undefined ? {} : { fallsDueAt }),
    waitsForCase: false,
  });
  const paid = (amount_piasters: Piasters, paidAt: string) => ({
    part: 'recitation_end',
    amount_piasters,
    state: 'paid',
    fallsDueAt: '2026-10-01T18:00:00.000Z',
    waitsForCase: false,
    paidAt,
  });

  it('draws the amount card: «قادم لك»’s total, its nearest with its date, and «وصلك», and reads its own dues', async () => {
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        const locale = localeOf(direction);
        // The title is drawn before the answer: the card is what says it has come.
        expect(await screen.findByTestId('dues-amounts')).toBeTruthy();
        const card = wordsIn('dues-amounts');
        expect(card).toEqual([
          said(direction, 'money.dues.coming.title'),
          pounds(direction, piasters(1_190_000)),
          said(direction, 'money.dues.coming.nearest', {
            amount: pounds(direction, piasters(490_000)),
            date: formatDate(DUE_AT, ZONE, locale),
          }),
          said(direction, 'money.dues.paid.total', {
            amount: pounds(direction, piasters(315_000)),
          }),
        ]);
      },
    );
    expect(get).toHaveBeenCalledWith({});
  });

  it('lists «قادم لك» nearest first, each amount beside its date, or by its part with none yet', async () => {
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        const locale = localeOf(direction);
        expect(
          await screen.findByRole('header', { name: said(direction, 'money.dues.coming.title') }),
        ).toBeTruthy();
        expect(wordsIn('dues-coming')).toEqual([
          said(direction, 'money.dues.part.recitationEnd'),
          pounds(direction, piasters(490_000)),
          said(direction, 'money.dues.coming.expected', { date: formatDate(DUE_AT, ZONE, locale) }),
          said(direction, 'money.dues.part.ijazahHalf'),
          pounds(direction, piasters(175_000)),
          said(direction, 'money.dues.coming.expected', {
            date: formatDate(HELD_AT, ZONE, locale),
          }),
          said(direction, 'money.dues.part.ijazahEnd'),
          pounds(direction, piasters(525_000)),
          said(direction, 'money.dues.coming.atEnd'),
        ]);
      },
    );
  });

  // 006:T062 (FR-813, FR-814): an amount not known yet is said in words, never as 0.
  const WAITING = { part: 'recitation_end', fallsDueAt: DUE_AT, waitsForCase: false };

  it('says the words in place of an amount not known, leaves it out of the total, and names an addition', async () => {
    get.mockResolvedValue({
      ...dues,
      releases: [
        { ...coming('ijazah_half', piasters(175_000), HELD_AT), addition_piasters: 87_500 },
      ],
      undetermined: [WAITING],
    });
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        await screen.findByTestId('dues-coming');
        const words = said(direction, 'money.dues.undetermined');
        expect(wordsIn('dues-amounts')).toEqual(
          expect.arrayContaining([pounds(direction, piasters(175_000)), words]),
        );
        const drawn = unmarked(wordsIn('dues-coming').join('\n')).split('\n');
        expect(drawn).toEqual(
          expect.arrayContaining([
            unmarked(words),
            unmarked(
              said(direction, 'money.dues.addition', {
                amount: pounds(direction, piasters(87_500)),
              }),
            ),
          ]),
        );
        expect(screen.queryAllByText(pounds(direction, piasters(0)))).toEqual([]);
      },
    );
  });

  it('draws no total at all while nothing coming has an amount', async () => {
    get.mockResolvedValue({ ...dues, releases: [], undetermined: [WAITING] });
    await renderIn('rtl', withQueries(() => <TeacherDues />)());
    await screen.findByTestId('dues-coming');
    expect(wordsIn('dues-amounts')).toContain(said('rtl', 'money.dues.undetermined'));
    expect(screen.queryAllByText(pounds('rtl', piasters(0)))).toEqual([]);
  });

  it('says «عند منتصف الحلقات» beside the ijazah’s first part with no date yet', async () => {
    get.mockResolvedValue({
      ...dues,
      releases: [coming('ijazah_half', piasters(175_000))],
    });
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'money.dues.coming.atHalf'))).toBeTruthy();
      },
    );
  });

  it('draws 3 of five coming and «عرض الكل», which opens «قادم لك»', async () => {
    const dates = ['2026-12-05', '2026-12-01', '2026-12-04', '2026-12-02', '2026-12-03'];
    get.mockResolvedValue({
      ...dues,
      releases: dates.map((date, index) =>
        coming('recitation_end', piasters(100_000 * (index + 1)), `${date}T10:00:00.000Z`),
      ),
    });
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        const amounts = (shown: number[]) =>
          shown.map((amount) => pounds(direction, piasters(amount)));
        const all = await screen.findByRole('link', {
          name: said(direction, 'money.dues.coming.all'),
        });
        const amountsIn = () =>
          wordsIn('dues-coming').filter((word) =>
            amounts([1, 2, 3, 4, 5].map((n) => n * 100_000)).includes(word),
          );
        expect(amountsIn()).toEqual(amounts([200_000, 400_000, 500_000]));

        await fireEvent.press(all);

        expect(mockNavigate).toHaveBeenLastCalledWith(COMING_DUES_ROUTE);
        expect(amountsIn()).toEqual(amounts([200_000, 400_000, 500_000]));
      },
    );
  });

  it('draws no «عرض الكل» with three coming or fewer', async () => {
    await renderIn('rtl', withQueries(() => <TeacherDues />)());
    expect(await screen.findByTestId('dues-amounts')).toBeTruthy();
    expect(screen.queryByRole('link', { name: said('rtl', 'money.dues.coming.all') })).toBeNull();
  });

  it('lists «وصلك» newest first, each amount beside its payout date', async () => {
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        const locale = localeOf(direction);
        expect(
          await screen.findByRole('header', { name: said(direction, 'money.dues.paid.title') }),
        ).toBeTruthy();
        expect(wordsIn('dues-paid')).toEqual([
          said(direction, 'money.dues.part.teacherDropout'),
          formatDate(PAID_AT, ZONE, locale),
          pounds(direction, piasters(210_000)),
          said(direction, 'money.dues.part.studentComplaintClose'),
          formatDate('2026-11-04T09:30:00.000Z', ZONE, locale),
          pounds(direction, piasters(105_000)),
        ]);
      },
    );
    expect(paidPages).toHaveBeenCalledWith({});
  });

  // PR #173 r1 Minor 3: a failed «وصلك» read is said, with a retry, not left out in silence.
  it('says «وصلك» did not load, with a retry that reads it again, and keeps the rest of the screen', async () => {
    paidPages.mockRejectedValueOnce(new Error('network')).mockResolvedValue(PAID_PAGE);
    await renderIn('rtl', withQueries(() => <TeacherDues />)());
    expect(
      await screen.findByRole('header', { name: said('rtl', 'money.dues.paid.title') }),
    ).toBeTruthy();
    expect(
      screen.getByRole('header', { name: said('rtl', 'money.dues.coming.title') }),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: said('rtl', 'common.action.retry') }));
    expect(await screen.findByTestId('dues-paid')).toBeTruthy();
    expect(paidPages).toHaveBeenCalledTimes(2);
  });

  it('draws «وصلك» 20 a load: the next page by its cursor on «عرض المزيد», and no more after it', async () => {
    // 25 paid, one a day from 2026-10-01, the newest (25) first: 20, then 5.
    const items = Array.from({ length: 25 }, (_, index) => ({
      part: 'recitation_end',
      amount_piasters: piasters(1_000 * (25 - index)),
      paidAt: `2026-10-${String(25 - index).padStart(2, '0')}T09:00:00.000Z`,
    }));
    paidPages.mockImplementation(async (input?: unknown) =>
      (input as { cursor?: string }).cursor === 'Y3Vyc29yLTI'
        ? { items: items.slice(20) }
        : { items: items.slice(0, 20), nextCursor: 'Y3Vyc29yLTI' },
    );
    // A client of its own for each render, so the second direction starts again from the first page.
    const fresh = () => {
      queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      queries.setQueryData(ME_QUERY_KEY, me);
      return withQueries(() => <TeacherDues />)();
    };
    await inBothDirections(fresh, async (_rendered, direction) => {
      const shown = () =>
        wordsIn('dues-paid').filter(
          (word) => word === said(direction, 'money.dues.part.recitationEnd'),
        ).length;
      const more = await screen.findByRole('button', {
        name: said(direction, 'money.dues.paid.more'),
      });
      expect(shown()).toBe(20);
      expect(screen.getByText(pounds(direction, piasters(25_000)))).toBeTruthy();
      expect(screen.queryByText(pounds(direction, piasters(5_000)))).toBeNull();

      await fireEvent.press(more);

      expect(await screen.findByText(pounds(direction, piasters(1_000)))).toBeTruthy();
      expect(shown()).toBe(25);
      expect(
        screen.queryByRole('button', { name: said(direction, 'money.dues.paid.more') }),
      ).toBeNull();
    });
    expect(paidPages).toHaveBeenCalledWith({ cursor: 'Y3Vyc29yLTI' });
  });

  // 006:T032 (SRS DEC-120, FR-762; the owner's «موافق الباقي» of 2026-12-01): an administrator's excused
  // release on a recitation teacher's dropout, 822.50 on 12 × 200, fee 300, 5 taken. A cancelled one
  // never reaches the phone: the server leaves it out of the dues. 003:T142 (rule d): beside its date.
  it('names an excused release on the teacher’s own dropout («باقة أُنهيت بانسحابك: صرف بعذر», `dropout_excused`)', async () => {
    get.mockResolvedValue({
      ...dues,
      held_piasters: 0,
      paid_piasters: 0,
      releases: [coming('dropout_excused', piasters(82_250), DUE_AT, 'due')],
      deductions: [],
    });
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'money.dues.part.dropoutExcused')),
        ).toBeTruthy();
        expect(screen.getAllByText(pounds(direction, piasters(82_250))).length).toBeGreaterThan(0);
        expect(
          screen.getByText(
            said(direction, 'money.dues.coming.expected', {
              date: formatDate(DUE_AT, ZONE, localeOf(direction)),
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('draws «عليك»: his own share of each refund, with the reason when one is given', async () => {
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'money.dues.deductionsTitle'))).toBeTruthy();
        expect(screen.getByText(pounds(direction, piasters(63_000)))).toBeTruthy();
        expect(screen.getByText(pounds(direction, piasters(31_550)))).toBeTruthy();
        expect(
          screen.getAllByText(
            said(direction, 'money.dues.reasonLine', {
              reason: said(direction, 'money.dues.reason.teacherEnded'),
            }),
          ),
        ).toHaveLength(1);
      },
    );
  });

  it('draws no «عليك» while no deduction stands', async () => {
    get.mockResolvedValue({ ...dues, deductions: [] });
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        expect(await screen.findByTestId('dues-amounts')).toBeTruthy();
        expect(screen.queryByText(said(direction, 'money.dues.deductionsTitle'))).toBeNull();
        expect(screen.queryByText(said(direction, 'money.dues.deductionsLede'))).toBeNull();
      },
    );
  });

  it('says no percent and none of the retired words: held money, the payout, the hours, a complaint', async () => {
    get.mockResolvedValue({
      ...dues,
      deductions: [{ share_piasters: 35_000, caseReason: 'student_complaint_ended' }],
    });
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        expect(await screen.findByTestId('dues-amounts')).toBeTruthy();
        const retired =
          direction === 'rtl'
            ? /%|٪|محجوز|يُستحق|صرف|الإدارة|ساعة|ساعات|شكوى|موقوف/
            : /%|total held|^held$|falls due|administration|hour|complaint/i;
        expect(screen.queryAllByText(retired)).toEqual([]);
      },
    );
  });

  it('names the ijazah’s two parts as the frame does (C3 (ب))', async () => {
    await renderIn('rtl', withQueries(() => <TeacherDues />)());
    expect(await screen.findByText('مسار الإجازة · الدفعة الأولى')).toBeTruthy();
    expect(screen.getByText('مسار الإجازة · باقي المبلغ')).toBeTruthy();
  });

  // PR #151's review, round 1, Minor 2 (003:T112, Q-4 (a)): the refund an end on a complaint against
  // the student makes names its reason. Q-4's example: 1,000 EGP for 8 sessions, 500 EGP refunded,
  // the teacher's 70 % share 350 EGP.
  it('names the reason of a refund on an end on a complaint against the student', async () => {
    get.mockResolvedValue({
      ...dues,
      deductions: [{ share_piasters: 35_000, caseReason: 'student_complaint_ended' }],
    });
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        expect(await screen.findByText(pounds(direction, piasters(35_000)))).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'money.dues.reasonLine', {
              reason: said(direction, 'money.dues.reason.studentComplaintEnded'),
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  // 003:T125 (SRS DEC-96): a student's deletion by an administrator opens its own case, so a refund
  // on it names that reason. Written before the words, run red first.
  it('names the reason of a refund on a student’s deletion’s case', async () => {
    get.mockResolvedValue({
      ...dues,
      deductions: [{ share_piasters: 42_000, caseReason: 'account_deleted' }],
    });
    await inBothDirections(
      withQueries(() => <TeacherDues />),
      async (_rendered, direction) => {
        expect(await screen.findByText(pounds(direction, piasters(42_000)))).toBeTruthy();
        expect(
          screen.getByText(
            said(direction, 'money.dues.reasonLine', {
              reason: said(direction, 'money.dues.reason.accountDeleted'),
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('draws no student’s name and no order, even one the server sent', async () => {
    get.mockResolvedValue({
      ...dues,
      releases: dues.releases.map((release) => ({
        ...release,
        student: { displayName: STUDENT },
        paymentId: '0193a6f0-0000-7000-8000-0000000000f1',
      })),
      deductions: dues.deductions.map((deduction) => ({
        ...deduction,
        student: { displayName: STUDENT },
      })),
    });
    await renderIn('rtl', withQueries(() => <TeacherDues />)());
    expect(await screen.findByText(said('rtl', 'money.dues.part.ijazahHalf'))).toBeTruthy();
    expect(screen.queryByText(STUDENT, { exact: false })).toBeNull();
    expect(screen.queryByText('0193a6f0-0000-7000-8000-0000000000f1', { exact: false })).toBeNull();
  });

  it('says so when nothing is owed yet, with no list and no «عليك»', async () => {
    get.mockResolvedValue({ held_piasters: 0, paid_piasters: 0, releases: [], deductions: [] });
    await renderIn('rtl', withQueries(() => <TeacherDues />)());
    expect(await screen.findByText(said('rtl', 'money.dues.empty.title'))).toBeTruthy();
    // The frame «مستحقاتي فارغة»'s words (the reviewer's item, 2026-12-13).
    expect(screen.getByText('حين يحجز معك طالب، تظهر هنا مدفوعاته ومتى تصلك.')).toBeTruthy();
    expect(screen.queryByText(said('rtl', 'money.dues.coming.title'))).toBeNull();
    expect(screen.queryByText(said('rtl', 'money.dues.deductionsTitle'))).toBeNull();
  });

  // T198 (the owner's (a) to lane A2's Q4, 2026-12-13): «مستحقاتي» is a tab of the Teacher's bar,
  // so its header is a tab root's, the title with no back arrow.
  it('heads the tab with its title and no back arrow', async () => {
    await renderIn('rtl', withQueries(() => <TeacherDues />)());
    const title = await screen.findByText(said('rtl', 'money.dues.title'));
    expect(styleOf(title)['fontSize']).toBe(tokens.text['title-1'].size);
    expect(screen.getByRole('header', { name: said('rtl', 'money.dues.title') })).toBeTruthy();
    expect(screen.queryByRole('button', { name: said('rtl', 'common.a11y.back') })).toBeNull();
  });

  // 50ب2 (the owner, 2026-12-12): the amount card's figure about a quarter smaller, as the hero's day.
  it('draws «قادم لك»’s total at the hero’s day size (50ب2)', async () => {
    await renderIn('rtl', withQueries(() => <TeacherDues />)());
    const total = await screen.findByText(pounds('rtl', piasters(1_190_000)));
    expect(styleOf(total)['fontSize']).toBe(tokens.text['hero-day'].size);
  });
});

// 003:T142 (the owner's C2 (ب), 2026-12-13): «عرض الكل» opens «قادم لك», a page of its own with the
// full coming list, nearest first, each beside its date; back returns to «مستحقاتي».
describe('ComingDues («قادم لك»)', () => {
  /** The words drawn inside `testID`, in their order on the screen. */
  const wordsOf = (testID: string): string[] =>
    within(screen.getByTestId(testID))
      .queryAllByText(/./)
      .map((node) => [node.props.children].flat().join(''));
  const dates = ['2026-12-05', '2026-12-01', '2026-12-04', '2026-12-02', '2026-12-03'];
  const five = dates.map((date, index) => ({
    part: 'recitation_end',
    amount_piasters: 100_000 * (index + 1),
    state: 'held',
    fallsDueAt: `${date}T10:00:00.000Z`,
    waitsForCase: false,
  }));

  it('lists every coming part, nearest first, each beside its expected date', async () => {
    get.mockResolvedValue({ ...dues, releases: [...five, ...dues.releases] });
    await inBothDirections(
      withQueries(() => <ComingDues />),
      async (_rendered, direction) => {
        const locale = localeOf(direction);
        expect(
          await screen.findByRole('header', { name: said(direction, 'money.dues.coming.title') }),
        ).toBeTruthy();
        // The header is the page's own and draws before the read: wait for the list itself.
        await screen.findByTestId('dues-coming');
        const amounts = wordsOf('dues-coming').filter((word) =>
          [1, 2, 3, 4, 5, 4.9, 1.75, 5.25]
            .map((n) => pounds(direction, piasters(Math.round(n * 100_000))))
            .includes(word),
        );
        expect(amounts).toEqual(
          [490_000, 175_000, 200_000, 400_000, 500_000, 300_000, 100_000, 525_000].map((amount) =>
            pounds(direction, piasters(amount)),
          ),
        );
        expect(
          screen.getByText(
            said(direction, 'money.dues.coming.expected', {
              date: formatDate('2026-12-01T10:00:00.000Z', ZONE, locale),
            }),
          ),
        ).toBeTruthy();
        expect(
          screen.queryByRole('link', { name: said(direction, 'money.dues.coming.all') }),
        ).toBeNull();
        expect(screen.queryByText(said(direction, 'money.dues.paid.title'))).toBeNull();
      },
    );
  });

  it('goes back to «مستحقاتي»', async () => {
    await renderIn('rtl', withQueries(() => <ComingDues />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: said('rtl', 'common.a11y.back') }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('back');
  });

  it('is the route beside «مستحقاتي», reached from the feature’s index', () => {
    expect(ComingRoute).toBe(ComingDues);
    expect(COMING_DUES_ROUTE).toBe('/(teacher)/dues/coming');
  });
});
