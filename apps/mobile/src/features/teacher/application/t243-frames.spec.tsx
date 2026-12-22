// 002:T243 (diff D #1–#3, #6, #8–#11; frames te4–te6, te9, te11–te14): the application in the new
// look's words and order.
//   - the steps: «طلب الانضمام كمعلم» in the bar, «الخطوة n من 3» over the segments, no page title;
//     the upload rows with «رفع», a check on the identity once uploaded («استبدال» picks another),
//     «حذف» on each ijazah;
//   - «وصلنا طلبك»: the title and its line with no badge, «مراحل الطلب» a visible heading over numbered
//     steps; «طلب المشرف ملفًا آخر» a row with its second line;
//   - «لم يُعتمد طلبك»: the lede, «ملاحظة المشرف» a heading, both buttons;
//   - «طلب المشرف ملفًا آخر»: the note under its heading, the upload rows under «ارفع المطلوب»;
//   - «تم اعتمادك معلمًا»: the payout first (FR-190), its step filled.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { Linking } from 'react-native';

import {
  inBothDirections,
  nodesOf,
  renderIn,
  styleOf,
  unmarked,
} from '../../../design/primitives/__tests__/harness';
import { tokens } from '../../../design/tokens';
import { translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { fakeApi, livePayments } from '../../shared/__tests__/api-double';
import { getApplication, startApplication, updateApplication } from './draft';
import {
  ApplicationMoreInfo,
  ApplicationStatus,
  ApplyDocuments,
  ApplyIjazah,
  ApplySubjects,
} from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
let mockCanGoBack = true;
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
    canGoBack: () => mockCanGoBack,
  },
  Redirect: () => null,
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'apply-0193a6f0-0000-7000-8000' }));
const mockPick = jest.fn<() => Promise<{ uri: string; name: string; sizeBytes: number } | null>>();
jest.mock('../../../lib/files', () => ({ pickPdf: () => mockPick() }));
jest.mock('../../../lib/time-zone', () => ({ deviceTimeZone: () => 'Africa/Cairo' }));

const HAFS = {
  id: '0193a6f0-0000-7000-8000-0000000000b1',
  nameAr: 'حفص عن عاصم',
  nameEn: 'Hafs from Asim',
  readingAr: 'قراءة عاصم',
  readingEn: 'Asim',
};
const SUBMITTED = '2026-10-21T09:00:00.000Z';
const DECIDED = '2026-10-23T12:30:00.000Z';
const NOTE = 'صورة الإجازة غير واضحة في الصفحة الثانية.';
const me = {
  userId: '0193a6f0-0000-7000-8000-000000000002',
  role: 'teacher' as const,
  displayName: 'أحمد سالم',
  gender: 'male' as const,
  timezone: 'Africa/Cairo',
  signInMethod: 'google' as const,
};
const file = (n: number, name: string, sizeBytes: number) => ({
  documentId: `0193a6f0-0000-7000-8000-0000000000e${n}`,
  name,
  sizeBytes,
});

let queries: QueryClient;
const withQueries = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);
/** Every text drawn, without its direction marks, in the order it is drawn. */
const textsOf = (rendered: Parameters<typeof nodesOf>[0]) =>
  nodesOf(rendered).flatMap(({ children }) =>
    (children ?? []).flatMap((child) => (typeof child === 'string' ? [unmarked(child)] : [])),
  );
const status = (answer: Record<string, unknown>) =>
  mockApi.api.teacher.application.get.query.mockResolvedValue({
    callRecorded: false,
    approvedShown: false,
    submittedAt: SUBMITTED,
    subjectCount: 2,
    ...answer,
  });

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.account.me.query.mockResolvedValue(me);
  Object.assign(mockApi.api.teacher.credentials, {
    riwayat: { query: jest.fn(async () => ({ riwayat: [HAFS], ijazahsMax: 10 })) },
  });
  mockNavigate.mockReset();
  mockCanGoBack = true;
  mockPick.mockReset();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
  startApplication('submit');
  updateApplication({ tracks: ['ijazah_track', 'recitation'], qualification: 'إجازة' });
});

describe('the application’s steps (te4–te6)', () => {
  it.each([
    [1, ApplySubjects],
    [2, ApplyDocuments],
    [3, ApplyIjazah],
  ] as const)('step %i: the title in the bar, once, and its place of 3', async (step, Screen) => {
    const rendered = await renderIn('rtl', withQueries(() => <Screen />)());
    expect(
      screen
        .getAllByRole('header')
        .map((node) => unmarked(String(node.props['accessibilityLabel']))),
    ).toEqual(expect.arrayContaining(['طلب الانضمام كمعلم']));
    const texts = textsOf(rendered);
    expect(texts.filter((text) => text === 'طلب الانضمام كمعلم')).toHaveLength(1);
    expect(texts).toContain(`الخطوة ${step} من 3`);
    await fireEvent.press(
      screen.getByRole('button', { name: translate('ar', 'common.a11y.back') }),
    );
    expect(mockNavigate).toHaveBeenCalledWith('back');
  });

  it('with nothing to go back to: the title, and no arrow', async () => {
    mockCanGoBack = false;
    const rendered = await renderIn('rtl', withQueries(() => <ApplySubjects />)());
    expect(textsOf(rendered)).toContain('طلب الانضمام كمعلم');
    expect(screen.queryByRole('button', { name: translate('ar', 'common.a11y.back') })).toBeNull();
  });

  it('te5: the identity row, «ملف PDF» and «رفع», then its name and size; «استبدال» picks another', async () => {
    mockPick.mockResolvedValueOnce({
      uri: 'file:///a.pdf',
      name: 'هوية-أحمد.pdf',
      sizeBytes: 1_258_291,
    });
    mockPick.mockResolvedValueOnce({
      uri: 'file:///b.pdf',
      name: 'هوية-أوضح.pdf',
      sizeBytes: 2_516_582,
    });
    const rendered = await renderIn('rtl', withQueries(() => <ApplyDocuments />)());
    expect(textsOf(rendered)).toEqual(
      expect.arrayContaining(['إثبات الهوية', 'وثيقة هويتك', 'ملف PDF', 'رفع']),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'وثيقة هويتك' }));
    await waitFor(() => expect(textsOf(rendered)).toContain('هوية-أحمد.pdf · 1.2 م.ب'));
    expect(textsOf(rendered)).toContain('وثيقة هويتك');
    expect(textsOf(rendered)).not.toContain('رفع');
    await fireEvent.press(screen.getByText('استبدال'));
    await waitFor(() => expect(textsOf(rendered)).toContain('هوية-أوضح.pdf · 2.4 م.ب'));
    expect(getApplication().identity?.name).toBe('هوية-أوضح.pdf');
  });

  it('te6: the lede with no title, each ijazah «PDF · size» with «حذف» that removes it', async () => {
    updateApplication({
      identity: file(0, 'id.pdf', 1000),
      ijazahs: [{ riwayaId: HAFS.id, file: file(1, 'a.pdf', 2_516_582) }],
    });
    const rendered = await renderIn('rtl', withQueries(() => <ApplyIjazah />)());
    await waitFor(() => expect(textsOf(rendered)).toContain('إجازة حفص عن عاصم'));
    const texts = textsOf(rendered);
    expect(texts).toContain('PDF · 2.4 م.ب');
    expect(texts).toContain('ارفع إجازتك. إن كان لك أكثر من إجازة فارفعها كلها، كل إجازة في ملف.');
    expect(texts).toContain('إضافة إجازة أخرى');
    // «الإجازة» is the segment's label only, no longer a page title too.
    expect(texts.filter((text) => text === 'الإجازة')).toHaveLength(1);
    await fireEvent.press(screen.getByText('حذف'));
    expect(getApplication().ijazahs).toEqual([]);
  });
});

describe('«وصلنا طلبك» and its states (te9, te11, te14)', () => {
  it('te9: no badge, «مراحل الطلب» a heading over the steps 2 to 4 numbered', async () => {
    status({ status: 'in_review' });
    await inBothDirections(
      withQueries(() => <ApplicationStatus />),
      async (rendered, direction) => {
        const locale = direction === 'rtl' ? 'ar' : 'en';
        expect(
          await screen.findByRole('header', {
            name: translate(locale, 'teacher.application.status.timeline.a11y'),
          }),
        ).toBeTruthy();
        expect(screen.queryByText(translate(locale, 'status.application.pending'))).toBeNull();
        const texts = textsOf(rendered);
        expect(texts).toEqual(expect.arrayContaining(['2', '3', '4']));
        expect(texts).not.toContain('1');
        if (direction === 'rtl') expect(texts).toContain('مراجعة الوثائق والإجازة');
      },
    );
  });

  it('te11: a row «طلب المشرف ملفًا آخر», «افتح الطلب وارفع المطلوب», opening the request', async () => {
    status({ status: 'needs_document', note: NOTE, decidedAt: DECIDED });
    const rendered = await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    await fireEvent.press(await screen.findByText('افتح الطلب وارفع المطلوب'));
    expect(textsOf(rendered)).toContain('طلب المشرف ملفًا آخر');
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/application/more-info');
  });

  it('te14: the lede, «ملاحظة المشرف» a heading, «التقديم مرة أخرى» and «تواصل مع الدعم»', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    status({ status: 'rejected', note: NOTE, decidedAt: DECIDED });
    const rendered = await renderIn('rtl', withQueries(() => <ApplicationStatus />)());
    expect(await screen.findByRole('header', { name: 'ملاحظة المشرف' })).toBeTruthy();
    const texts = textsOf(rendered);
    expect(texts).toContain('اقرأ ملاحظة المشرف، ثم قدّم مرة أخرى متى شئت.');
    expect(texts.indexOf(NOTE)).toBeGreaterThan(texts.indexOf('ملاحظة المشرف'));
    expect(screen.getByRole('button', { name: 'التقديم مرة أخرى' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'تواصل مع الدعم' }));
    const { supportEmail } = await mockApi.value.client.publicConfig();
    await waitFor(() => expect(open).toHaveBeenCalledWith(`mailto:${supportEmail}`));
    open.mockRestore();
  });
});

describe('«طلب المشرف ملفًا آخر» (te12)', () => {
  it('the title, «ملاحظة المشرف» over the note, then the ijazah’s own row under «ارفع المطلوب»', async () => {
    status({ status: 'needs_document', note: NOTE, decidedAt: DECIDED });
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([
      {
        credentialId: '0193a6f0-0000-7000-8000-0000000000c1',
        subject: { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'قرآن', nameEn: 'Quran' },
        listedRiwaya: { id: HAFS.id, nameAr: HAFS.nameAr, nameEn: HAFS.nameEn },
        status: 'needs_document',
        submittedAt: SUBMITTED,
        document: {},
      },
    ]);
    mockPick.mockResolvedValue({ uri: 'file:///c.pdf', name: 'أوضح.pdf', sizeBytes: 2_516_582 });
    const rendered = await renderIn('rtl', withQueries(() => <ApplicationMoreInfo />)());
    expect(await screen.findByRole('header', { name: 'ملاحظة المشرف' })).toBeTruthy();
    const texts = textsOf(rendered);
    const at = (text: string) => texts.indexOf(text);
    expect(at('طلب المشرف ملفًا آخر')).toBeGreaterThan(-1);
    expect(at('ملاحظة المشرف')).toBeGreaterThan(at('طلب المشرف ملفًا آخر'));
    expect(at(NOTE)).toBeGreaterThan(at('ملاحظة المشرف'));
    expect(at('ارفع المطلوب')).toBeGreaterThan(at(NOTE));
    expect(at('إجازة برواية حفص عن عاصم')).toBeGreaterThan(at('ارفع المطلوب'));
    expect(texts).not.toContain('مطلوب ملف آخر');
    await fireEvent.press(
      screen.getByRole('button', {
        name: translate('ar', 'teacher.application.moreInfo.uploadIjazah', {
          riwaya: HAFS.nameAr,
        }),
      }),
    );
    await waitFor(() => expect(textsOf(rendered)).toContain('أوضح.pdf · 2.4 م.ب'));
  });
});

describe('«تم اعتمادك معلمًا» (te13; FR-190)', () => {
  it('the payout first, its number filled, then the profile and the packages', async () => {
    livePayments(mockApi);
    status({ status: 'approved', callRecorded: true, decidedAt: DECIDED });
    await inBothDirections(
      withQueries(() => <ApplicationStatus />),
      async (rendered, direction) => {
        const locale = direction === 'rtl' ? 'ar' : 'en';
        const steps = await screen.findByLabelText(
          translate(locale, 'teacher.application.approved.a11y.steps'),
        );
        const order = (['payout', 'profile', 'packages'] as const).map((step) =>
          textsOf(rendered).indexOf(
            unmarked(translate(locale, `teacher.application.approved.${step}`)),
          ),
        );
        expect(order).toEqual([...order].sort((a, b) => a - b));
        expect(within(steps).getByText('1')).toBeTruthy();
        const circles = nodesOf(rendered).filter((node) => node.props['testID'] === 'step-circle');
        expect(circles).toHaveLength(3);
        expect(circles.map((node) => styleOf(node)['backgroundColor'])).toEqual([
          tokens.color.light.primary,
          'transparent',
          'transparent',
        ]);
      },
    );
  });
});
