// 006:T034 of specs/006-programme (B-FA; FR-764; the owner's «ايوة صح», «لا مينفعش يفتحها» and «يبان مقفول
// من الأول», 2026-12-01): the per-track creation switches on the teacher's packages, in Arabic and
// English, from `platform.publicConfig.packageCreation`. Shown before any press: a paused package of a
// track whose creation is off has its «تفعيل» disabled, with the owner's line for that track; with both
// tracks off, «باقة جديدة» is disabled with both lines. A refusal in a race (`package_creation_off` on a
// reactivation or a create) is said with the same line. With `packageCreation` absent, today's behaviour.
import type { PublicConfig, TeacherPackage } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { apiError, CHECKOUT_POLLING, fakeApi } from '../../shared/__tests__/api-double';
import { PackageEditor, Packages } from './index';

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
jest.mock('expo-crypto', () => ({ randomUUID: () => 'package-key-t034' }));

const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };
const prices = { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 };
const pausedRecitation: TeacherPackage = {
  id: '0193a6f0-0000-7000-8000-0000000000c1',
  subject: QURAN,
  track: 'recitation',
  isProgramme: true,
  prices,
  isActive: false,
  activeEnrollmentCount: 0,
  frozen: false,
};
const pausedIjazah: TeacherPackage = {
  ...pausedRecitation,
  id: '0193a6f0-0000-7000-8000-0000000000c2',
  track: 'ijazah_track',
};

const OFF_LINE = {
  recitation: 'teacher.packages.creationOff.recitation',
  ijazah: 'teacher.packages.creationOff.ijazah',
} as const satisfies Record<string, MessageKey>;
const said = (direction: 'rtl' | 'ltr', key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);
const ar = (key: MessageKey) => translate('ar', key);

function creation(packageCreation?: PublicConfig['packageCreation']): void {
  mockApi.value.client.publicConfig.mockResolvedValue({
    supportEmail: 'support@ijazah.test',
    termsVersion: '2026-10',
    checkout: CHECKOUT_POLLING,
    teacherSharePercent: 70,
    paymentMode: 'test',
    programmeEnabled: true,
    ...(packageCreation === undefined ? {} : { packageCreation }),
  });
}

let queries: QueryClient;
const withQueries = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);
const activateButtons = (direction: 'rtl' | 'ltr') =>
  screen.getAllByRole('button', { name: said(direction, 'teacher.packages.activate') });
const disabledOf = (node: { props: { accessibilityState?: { disabled?: boolean } } }) =>
  node.props.accessibilityState?.disabled === true;

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.teacher.packages.list.query.mockResolvedValue({
    published: true,
    packages: [pausedRecitation, pausedIjazah],
  });
  mockApi.api.teacher.packages.averagePrice.query.mockResolvedValue({});
  mockNavigate.mockReset();
  mockParams = {};
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe('a paused package of a track whose creation is off (FR-764)', () => {
  it('its «تفعيل» disabled before any press, with the track’s line; the other track’s enabled', async () => {
    creation({ ijazah: true, recitation: false });
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, OFF_LINE.recitation))).toBeTruthy();
        expect(screen.queryByText(said(direction, OFF_LINE.ijazah))).toBeNull();
        const [recitationButton, ijazahButton] = activateButtons(direction);
        expect(disabledOf(recitationButton!)).toBe(true);
        expect(disabledOf(ijazahButton!)).toBe(false);
      },
    );
    expect(mockApi.api.teacher.packages.update.mutate).not.toHaveBeenCalled();
  });

  it('a race: a reactivation refused package_creation_off is said with the track’s line', async () => {
    creation({ ijazah: true, recitation: true });
    mockApi.api.teacher.packages.update.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'isActive', code: 'package_creation_off' }]),
    );
    await renderIn('rtl', withQueries(() => <Packages />)());
    await screen.findAllByRole('button', { name: ar('teacher.packages.activate') });
    await fireEvent.press(activateButtons('rtl')[1]!);
    expect(await screen.findByText(ar(OFF_LINE.ijazah))).toBeTruthy();
  });

  it('packageCreation absent: today’s behaviour, every «تفعيل» enabled and no line', async () => {
    creation(undefined);
    await renderIn('rtl', withQueries(() => <Packages />)());
    await screen.findAllByRole('button', { name: ar('teacher.packages.activate') });
    await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
    for (const button of activateButtons('rtl')) expect(disabledOf(button)).toBe(false);
    expect(screen.queryByText(ar(OFF_LINE.recitation))).toBeNull();
    expect(screen.queryByText(ar(OFF_LINE.ijazah))).toBeNull();
  });
});

describe('«باقة جديدة» (FR-764)', () => {
  it('both tracks off: disabled before any press, with both lines', async () => {
    creation({ ijazah: false, recitation: false });
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        expect(await screen.findAllByText(said(direction, OFF_LINE.recitation))).not.toHaveLength(
          0,
        );
        expect(screen.getAllByText(said(direction, OFF_LINE.ijazah))).not.toHaveLength(0);
        const add = screen.getByRole('button', { name: said(direction, 'teacher.packages.new') });
        expect(disabledOf(add)).toBe(true);
      },
    );
  });

  it('one track on: «باقة جديدة» stays enabled', async () => {
    creation({ ijazah: true, recitation: false });
    await renderIn('rtl', withQueries(() => <Packages />)());
    await screen.findByText(ar(OFF_LINE.recitation));
    expect(disabledOf(screen.getByRole('button', { name: ar('teacher.packages.new') }))).toBe(
      false,
    );
  });

  it('a race: a create refused package_creation_off is said with the track’s line', async () => {
    creation({ ijazah: true, recitation: true });
    mockParams = { id: 'new' };
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([
      {
        credentialId: '0193a6f0-0000-7000-8000-0000000000d1',
        subject: QURAN,
        status: 'approved',
        submittedAt: '2026-10-21T09:00:00.000Z',
        document: {},
      },
    ]);
    mockApi.api.teacher.packages.create.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'track', code: 'package_creation_off' }]),
    );
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('teacher.packages.editor.subject') }),
    );
    await fireEvent.press(await screen.findByText(QURAN.nameAr));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.done') }));
    await fireEvent.press(screen.getByRole('radio', { name: ar('common.track.ijazahTrack') }));
    for (const minutes of [30, 45, 60] as const) {
      await fireEvent.changeText(
        await screen.findByLabelText(
          translate('ar', 'programme.teacher.package.price', { minutes }),
        ),
        '200',
      );
    }
    await fireEvent.press(screen.getByRole('button', { name: ar('teacher.packages.editor.save') }));
    expect(await screen.findByText(ar(OFF_LINE.ijazah))).toBeTruthy();
  });
});
