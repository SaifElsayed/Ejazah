// 006:T020 (FR-704, FR-704a; ADR 0024, R-503; B-P4's conflict check): a programme package on the
// teacher's packages tab and in the editor, in Arabic and English. The card draws the subject, the
// track, its three session prices (30, 45 and 60 minutes) and its ongoing enrollments; the groups
// count it; the pause sheet names it. The editor of a programme package shows its subject and track
// as fixed and its three prices in pounds, each with today's share line and its own average
// (`teacher.packages.averagePrice` on the ijazah track and that length, FR-704a), and sends the three
// prices in piasters (`prices`), never a count, a length or a total.
import type { TeacherPackage } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { piasters, teacherShare } from '@ijazah/money';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { formatPoundAmount, formatPounds } from '../../../lib/formatters';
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
jest.mock('expo-crypto', () => ({ randomUUID: () => 'package-key-0193a6f0-1' }));

const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };

const recitation: TeacherPackage = {
  id: '0193a6f0-0000-7000-8000-0000000000b1',
  subject: QURAN,
  track: 'recitation',
  sessionCount: 8,
  sessionDurationMinutes: 45,
  price_piasters: 128_000,
  perSession_piasters: 16_000,
  isActive: true,
  activeEnrollmentCount: 5,
  frozen: true,
};
const programme: TeacherPackage = {
  id: '0193a6f0-0000-7000-8000-0000000000c1',
  subject: QURAN,
  track: 'ijazah_track',
  isProgramme: true,
  prices: { m30_piasters: 15_000, m45_piasters: 20_050, m60_piasters: 25_000 },
  isActive: true,
  activeEnrollmentCount: 3,
  frozen: true,
};
const pausedProgramme: TeacherPackage = {
  ...programme,
  id: '0193a6f0-0000-7000-8000-0000000000c2',
  isActive: false,
  activeEnrollmentCount: 0,
};

const said = (direction: 'rtl' | 'ltr', key: MessageKey, values?: MessageValues) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const localeOf = (direction: 'rtl' | 'ltr') => (direction === 'rtl' ? 'ar' : 'en');
const pounds = (direction: 'rtl' | 'ltr', amount: number) =>
  formatPounds(piasters(amount), localeOf(direction));
const amountOf = (direction: 'rtl' | 'ltr', amount: number) =>
  formatPoundAmount(piasters(amount), localeOf(direction));
const named = (direction: 'rtl' | 'ltr') => (direction === 'rtl' ? QURAN.nameAr : QURAN.nameEn);

let queries: QueryClient;
const withQueries = (ui: () => ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui()}</QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockApi.api.teacher.packages.list.query.mockResolvedValue({
    published: true,
    packages: [recitation, programme, pausedProgramme],
  });
  mockApi.api.teacher.packages.averagePrice.query.mockImplementation(async (input?: unknown) => {
    const { track, sessionDurationMinutes } = input as {
      track: string;
      sessionDurationMinutes: number;
    };
    if (track !== 'ijazah_track') return {};
    return { averagePerSession_piasters: sessionDurationMinutes * 500 };
  });
  mockApi.api.teacher.packages.update.mutate.mockResolvedValue(programme);
  mockNavigate.mockReset();
  mockParams = {};
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

describe('the programme package on the tab', () => {
  // 003:T143 (the owner's second review, 2026-12-13; rule d): the card is the frame «باقاتي»'s: its
  // ongoing enrollments its state line, its actions in «⋯», a hidden one «لا تظهر للطلاب الجدد».
  it('draws its card: the subject, the track, its three prices and its ongoing enrollments; the groups count it', async () => {
    await inBothDirections(
      withQueries(() => <Packages />),
      async (_rendered, direction) => {
        expect(
          await screen.findByText(said(direction, 'teacher.packages.activeGroup', { count: 2 })),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'teacher.packages.pausedGroup', { count: 1 })),
        ).toBeTruthy();
        // 003:T135 (rule d): no card names the subject.
        expect(screen.queryByText(named(direction))).toBeNull();
        expect(screen.queryByText(said(direction, 'programme.teacher.package.line'))).toBeNull();
        expect(screen.getByText(said(direction, 'teacher.packages.hiddenLine'))).toBeTruthy();
        expect(screen.getAllByText(said(direction, 'common.track.ijazahTrack'))).toHaveLength(2);
        for (const [minutes, amount] of [
          [30, 15_000],
          [45, 20_050],
          [60, 25_000],
        ] as const) {
          expect(
            screen.getAllByText(said(direction, 'common.format.duration', { minutes })),
          ).toHaveLength(2);
          expect(screen.getAllByText(pounds(direction, amount))).toHaveLength(2);
        }
        expect(
          screen.getByText(said(direction, 'teacher.packages.enrollmentsLine', { count: 3 })),
        ).toBeTruthy();
        expect(
          screen.getAllByRole('button', {
            name: said(direction, 'teacher.packages.a11y.options', {
              package: said(direction, 'programme.teacher.package.short', {
                subject: said(direction, 'common.track.ijazahTrack'),
              }),
            }),
          }),
        ).toHaveLength(2);
      },
    );
  });

  it('pauses a programme package through its sheet, which names it', async () => {
    await renderIn('rtl', withQueries(() => <Packages />)());
    await fireEvent.press(
      (
        await screen.findAllByRole('button', {
          name: ar('teacher.packages.a11y.options', {
            package: ar('programme.teacher.package.short', {
              subject: ar('common.track.ijazahTrack'),
            }),
          }),
        })
      )[0]!,
    );
    await fireEvent.press(
      await screen.findByRole('menuitem', { name: ar('teacher.packages.deactivate') }),
    );
    expect(
      screen.getByText(
        ar('teacher.packages.deactivateSheet.title', {
          package: ar('programme.teacher.package.short', {
            subject: ar('common.track.ijazahTrack'),
          }),
        }),
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(ar('teacher.packages.deactivateSheet.text', { count: 3 })),
    ).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: ar('teacher.packages.deactivateSheet.confirm') }),
    );
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith({
        packageId: programme.id,
        isActive: false,
      }),
    );
  });
});

describe('the programme package in the editor (FR-704, FR-704a)', () => {
  const typeIn = async (direction: 'rtl' | 'ltr', minutes: number, text: string) =>
    fireEvent.changeText(
      screen.getByLabelText(said(direction, 'programme.teacher.package.price', { minutes })),
      text,
    );
  const save = (direction: 'rtl' | 'ltr' = 'rtl') =>
    screen.getByRole('button', { name: said(direction, 'teacher.packages.editor.save') });

  it('shows the track as fixed and no subject, the three prices in pounds, each with its share and its own average', async () => {
    mockParams = { id: programme.id };
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        // 003:T135 (rule d): the editor names no subject.
        expect(
          await screen.findByText(said(direction, 'teacher.packages.editor.track')),
        ).toBeTruthy();
        expect(screen.queryByText(named(direction))).toBeNull();
        expect(screen.getByText(said(direction, 'common.track.ijazahTrack'))).toBeTruthy();
        expect(
          screen.queryByLabelText(said(direction, 'teacher.packages.editor.sessionCount')),
        ).toBeNull();
        expect(
          screen.queryByLabelText(said(direction, 'teacher.packages.editor.totalPrice')),
        ).toBeNull();
        for (const [minutes, typed, amount] of [
          [30, '150', 15_000],
          [45, '200.50', 20_050],
          [60, '250', 25_000],
        ] as const) {
          expect(
            screen.getByLabelText(said(direction, 'programme.teacher.package.price', { minutes }))
              .props.value,
          ).toBe(typed);
          expect(
            await screen.findByText(
              said(direction, 'money.packageEditor.averagePrice', {
                amount: amountOf(direction, minutes * 500),
              }),
            ),
          ).toBeTruthy();
          expect(
            screen.getByText(
              said(direction, 'money.packageEditor.teacherShare', {
                amount: amountOf(direction, teacherShare(piasters(amount), 70)),
                percent: 70,
              }),
            ),
          ).toBeTruthy();
        }
        expect(
          screen.getByText(said(direction, 'programme.teacher.package.editNote')),
        ).toBeTruthy();
      },
    );
    for (const minutes of [30, 45, 60]) {
      expect(mockApi.api.teacher.packages.averagePrice.query).toHaveBeenCalledWith({
        track: 'ijazah_track',
        sessionDurationMinutes: minutes,
      });
    }
  });

  // 006:T030 (B-FA; SRS DEC-116, FR-752): a recitation programme package's prices, each with the
  // recitation track's own average for that length. The owner's «لا انا عايز زر التجديد يكون لكل
  // اشتراك» (2026-12-01): the renewal switch is the enrollment's, so the package form draws none.
  describe('a recitation programme package', () => {
    const recitationProgramme: TeacherPackage = {
      ...programme,
      id: '0193a6f0-0000-7000-8000-0000000000c3',
      track: 'recitation',
    };
    beforeEach(() => {
      mockApi.api.teacher.packages.list.query.mockResolvedValue({
        published: true,
        packages: [recitationProgramme],
      });
      mockApi.api.teacher.packages.averagePrice.query.mockImplementation(
        async (input?: unknown) => {
          const { track, sessionDurationMinutes } = input as {
            track: string;
            sessionDurationMinutes: number;
          };
          return track === 'recitation'
            ? { averagePerSession_piasters: sessionDurationMinutes * 300 }
            : {};
        },
      );
      mockParams = { id: recitationProgramme.id };
    });

    it('shows the recitation track and that track’s average per length', async () => {
      await inBothDirections(
        withQueries(() => <PackageEditor />),
        async (_rendered, direction) => {
          // 003:T135 (rule d): the editor names no subject.
          expect(
            await screen.findByText(said(direction, 'teacher.packages.editor.track')),
          ).toBeTruthy();
          expect(screen.queryByText(named(direction))).toBeNull();
          expect(screen.getByText(said(direction, 'common.track.recitation'))).toBeTruthy();
          for (const minutes of [30, 45, 60]) {
            expect(
              await screen.findByText(
                said(direction, 'money.packageEditor.averagePrice', {
                  amount: amountOf(direction, minutes * 300),
                }),
              ),
            ).toBeTruthy();
          }
        },
      );
      for (const minutes of [30, 45, 60]) {
        expect(mockApi.api.teacher.packages.averagePrice.query).toHaveBeenCalledWith({
          track: 'recitation',
          sessionDurationMinutes: minutes,
        });
      }
    });

    it('draws no renewal switch: the switch is each enrollment’s', async () => {
      await inBothDirections(
        withQueries(() => <PackageEditor />),
        async (_rendered, direction) => {
          // 003:T135 (rule d): the editor names no subject.
          expect(
            await screen.findByText(said(direction, 'teacher.packages.editor.track')),
          ).toBeTruthy();
          expect(screen.queryByText(named(direction))).toBeNull();
          expect(
            await screen.findByText(
              said(direction, 'money.packageEditor.averagePrice', {
                amount: amountOf(direction, 60 * 300),
              }),
            ),
          ).toBeTruthy();
          expect(screen.queryByText(said(direction, 'teacher.programme.renewal.title'))).toBeNull();
          expect(screen.queryAllByRole('switch')).toHaveLength(0);
        },
      );
    });
  });

  it('sends the three prices in piasters and nothing else, then goes back', async () => {
    mockParams = { id: programme.id };
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await screen.findByText(ar('teacher.packages.editor.track')); // 003:T135 (rule d): no subject drawn.
    await typeIn('rtl', 30, '١٦٠');
    await typeIn('rtl', 60, '300.25');
    await fireEvent.press(save());
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.update.mutate).toHaveBeenCalledWith({
        packageId: programme.id,
        prices: { m30_piasters: 16_000, m45_piasters: 20_050, m60_piasters: 30_025 },
      }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
  });

  it('cannot send a price of zero or with a third decimal, and says so under its field', async () => {
    mockParams = { id: programme.id };
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await screen.findByText(ar('teacher.packages.editor.track')); // 003:T135 (rule d): no subject drawn.
    await typeIn('rtl', 45, '0');
    expect(screen.getByText(ar('teacher.packages.editor.error.price'))).toBeTruthy();
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
    await typeIn('rtl', 45, '1.234');
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
    await typeIn('rtl', 45, '210');
    expect(save().props.accessibilityState).not.toMatchObject({ disabled: true });
  });
});

// B-P4 round 2 (Q-B1 (a); FR-704, R-503): a new package on the ijazah track while the programme's
// switch is on (`platform.publicConfig.programmeEnabled`) is a programme package: its three prices in
// place of the count, the length and the total, each with its share and its own average, sent as
// `prices`. While the switch is off, and on the recitation track, today's fields. The fee unset
// (`assessment_fee_unset`) is said in its own words.
describe('a new programme package while the programme is on (Q-B1 (a))', () => {
  const switchTo = (programmeEnabled: boolean) =>
    mockApi.value.client.publicConfig.mockResolvedValue({
      supportEmail: 'support@ijazah.test',
      termsVersion: '2026-10',
      checkout: CHECKOUT_POLLING,
      teacherSharePercent: 70,
      paymentMode: 'test',
      programmeEnabled,
    });
  const priceField = (direction: 'rtl' | 'ltr', minutes: number) =>
    screen.queryByLabelText(said(direction, 'programme.teacher.package.price', { minutes }));
  // 003:T135 (rule d): no subject; on the ijazah track the package names an approved ijazah.
  async function chooseTrack(
    direction: 'rtl' | 'ltr',
    track: 'common.track.ijazahTrack' | 'common.track.recitation',
  ): Promise<void> {
    await fireEvent.press(await screen.findByRole('radio', { name: said(direction, track) }));
    if (track === 'common.track.recitation') return;
    await fireEvent.press(
      await screen.findByRole('button', {
        name: said(direction, 'teacher.packages.editor.ijazah'),
      }),
    );
    await fireEvent.press(
      await screen.findByText(
        said(direction, 'common.format.ijazahIn', {
          riwaya: direction === 'rtl' ? 'حفص عن عاصم' : 'Hafs from Asim',
        }),
      ),
    );
    await fireEvent.press(
      screen.getByRole('button', { name: said(direction, 'common.action.done') }),
    );
  }

  beforeEach(() => {
    mockParams = { id: 'new' };
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([
      {
        credentialId: '0193a6f0-0000-7000-8000-0000000000d1',
        subject: QURAN,
        status: 'approved',
        submittedAt: '2026-10-21T09:00:00.000Z',
        document: {},
        listedRiwaya: {
          id: '01a1231c-0000-7000-8000-000000000210',
          nameAr: 'حفص عن عاصم',
          nameEn: 'Hafs from Asim',
        },
      },
    ]);
    mockApi.api.teacher.packages.create.mutate.mockResolvedValue(programme);
  });

  it('shows the three prices on the ijazah track, each with its own average, and none of today’s fields', async () => {
    switchTo(true);
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        await chooseTrack(direction, 'common.track.ijazahTrack');
        for (const minutes of [30, 45, 60]) {
          expect(
            await screen.findByLabelText(
              said(direction, 'programme.teacher.package.price', { minutes }),
            ),
          ).toBeTruthy();
          expect(
            await screen.findByText(
              said(direction, 'money.packageEditor.averagePrice', {
                amount: amountOf(direction, minutes * 500),
              }),
            ),
          ).toBeTruthy();
        }
        expect(
          screen.queryByLabelText(said(direction, 'teacher.packages.editor.sessionCount')),
        ).toBeNull();
        expect(
          screen.queryByLabelText(said(direction, 'teacher.packages.editor.totalPrice')),
        ).toBeNull();
        expect(
          screen.queryByRole('radio', {
            name: said(direction, 'teacher.packages.editor.durationOption', { minutes: 30 }),
          }),
        ).toBeNull();
      },
    );
  });

  it('creates it keyed with its three prices in piasters, active, then goes back', async () => {
    switchTo(true);
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await chooseTrack('rtl', 'common.track.ijazahTrack');
    await fireEvent.changeText(
      await screen.findByLabelText(ar('programme.teacher.package.price', { minutes: 30 })),
      '150',
    );
    await fireEvent.changeText(
      screen.getByLabelText(ar('programme.teacher.package.price', { minutes: 45 })),
      '٢٠٠',
    );
    await fireEvent.changeText(
      screen.getByLabelText(ar('programme.teacher.package.price', { minutes: 60 })),
      '250.5',
    );
    await fireEvent.press(screen.getByRole('button', { name: ar('teacher.packages.editor.save') }));
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.create.mutate).toHaveBeenCalledWith({
        track: 'ijazah_track',
        credentialId: '0193a6f0-0000-7000-8000-0000000000d1',
        prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_050 },
        isActive: true,
        idempotencyKey: 'package-key-0193a6f0-1',
      }),
    );
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
  });

  it('says the assessment fee is not set when the server refuses assessment_fee_unset', async () => {
    switchTo(true);
    mockApi.api.teacher.packages.create.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'isActive', code: 'assessment_fee_unset' }]),
    );
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await chooseTrack('rtl', 'common.track.ijazahTrack');
    for (const minutes of [30, 45, 60]) {
      await fireEvent.changeText(
        await screen.findByLabelText(ar('programme.teacher.package.price', { minutes })),
        '100',
      );
    }
    await fireEvent.press(screen.getByRole('button', { name: ar('teacher.packages.editor.save') }));
    expect(await screen.findByText(ar('programme.teacher.package.feeUnset'))).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalledWith('back');
  });

  it('no programme prices while the programme is off: the ijazah track keeps today’s fields', async () => {
    switchTo(false);
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        await chooseTrack(direction, 'common.track.ijazahTrack');
        expect(
          await screen.findByLabelText(said(direction, 'teacher.packages.editor.sessionCount')),
        ).toBeTruthy();
        expect(priceField(direction, 30)).toBeNull();
      },
    );
  });

  it('no programme prices on the recitation track, the programme on', async () => {
    switchTo(true);
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    await chooseTrack('rtl', 'common.track.recitation');
    expect(await screen.findByLabelText(ar('teacher.packages.editor.sessionCount'))).toBeTruthy();
    expect(priceField('rtl', 30)).toBeNull();
  });

  // 006:T030 (B-FA; SRS DEC-116, FR-752; Q-p6 (a)); 006:T034 (FR-764): a new recitation package is a
  // programme one by `packageCreation` (lane k's, in place of `recitationProgrammeEnabled`): its three
  // prices, each with the recitation track's average, created on the recitation track; off, the
  // owner's line and no create.
  describe('the recitation programme’s switch on', () => {
    const recitationOn = (recitation: boolean) =>
      mockApi.value.client.publicConfig.mockResolvedValue({
        supportEmail: 'support@ijazah.test',
        termsVersion: '2026-10',
        checkout: CHECKOUT_POLLING,
        teacherSharePercent: 70,
        paymentMode: 'test',
        programmeEnabled: true,
        packageCreation: { ijazah: true, recitation },
      });
    beforeEach(() => {
      mockApi.api.teacher.packages.averagePrice.query.mockImplementation(
        async (input?: unknown) => {
          const { track, sessionDurationMinutes } = input as {
            track: string;
            sessionDurationMinutes: number;
          };
          return track === 'recitation'
            ? { averagePerSession_piasters: sessionDurationMinutes * 300 }
            : {};
        },
      );
    });

    it('the three prices with the recitation track’s averages, none of today’s fields', async () => {
      recitationOn(true);
      await inBothDirections(
        withQueries(() => <PackageEditor />),
        async (_rendered, direction) => {
          await chooseTrack(direction, 'common.track.recitation');
          for (const minutes of [30, 45, 60]) {
            expect(
              await screen.findByLabelText(
                said(direction, 'programme.teacher.package.price', { minutes }),
              ),
            ).toBeTruthy();
            expect(
              await screen.findByText(
                said(direction, 'money.packageEditor.averagePrice', {
                  amount: amountOf(direction, minutes * 300),
                }),
              ),
            ).toBeTruthy();
          }
          expect(
            screen.queryByLabelText(said(direction, 'teacher.packages.editor.sessionCount')),
          ).toBeNull();
        },
      );
    });

    it('creates it on the recitation track, keyed, with its three prices', async () => {
      recitationOn(true);
      await renderIn('rtl', withQueries(() => <PackageEditor />)());
      await chooseTrack('rtl', 'common.track.recitation');
      for (const [minutes, text] of [
        [30, '150'],
        [45, '200'],
        [60, '250'],
      ] as const) {
        await fireEvent.changeText(
          await screen.findByLabelText(ar('programme.teacher.package.price', { minutes })),
          text,
        );
      }
      await fireEvent.press(
        screen.getByRole('button', { name: ar('teacher.packages.editor.save') }),
      );
      await waitFor(() =>
        expect(mockApi.api.teacher.packages.create.mutate).toHaveBeenCalledWith({
          track: 'recitation',
          prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
          isActive: true,
          idempotencyKey: 'package-key-0193a6f0-1',
        }),
      );
    });

    it('off: the owner’s line before any press, no create on the recitation track; the ijazah track still creates', async () => {
      recitationOn(false);
      await inBothDirections(
        withQueries(() => <PackageEditor />),
        async (_rendered, direction) => {
          await chooseTrack(direction, 'common.track.recitation');
          expect(
            await screen.findByText(said(direction, 'teacher.packages.creationOff.recitation')),
          ).toBeTruthy();
          for (const minutes of [30, 45, 60]) {
            await fireEvent.changeText(
              screen.getByLabelText(
                said(direction, 'programme.teacher.package.price', { minutes }),
              ),
              '200',
            );
          }
          const save = screen.getByRole('button', {
            name: said(direction, 'teacher.packages.editor.save'),
          });
          expect(save.props.accessibilityState?.disabled).toBe(true);
          // 003:T135 (rule d): the ijazah track waits for an approved ijazah.
          await chooseTrack(direction, 'common.track.ijazahTrack');
          expect(
            screen.queryByText(said(direction, 'teacher.packages.creationOff.recitation')),
          ).toBeNull();
          expect(
            screen.getByRole('button', { name: said(direction, 'teacher.packages.editor.save') })
              .props.accessibilityState?.disabled,
          ).not.toBe(true);
        },
      );
      expect(mockApi.api.teacher.packages.create.mutate).not.toHaveBeenCalled();
    });
  });
});

// B-P4 reading 1 (the owner, «د», 2026-11-25): while the programme's switch is on, editing an existing
// unfrozen recitation package offers no ijazah-track option: its track is shown fixed, as a frozen
// package's is (a programme is made as a new package). No error line, no new string. Off, today's
// choice of track stays.
describe('an existing recitation package while the programme is on (reading 1, «د»)', () => {
  const open: TeacherPackage = {
    ...recitation,
    id: '0193a6f0-0000-7000-8000-0000000000b4',
    frozen: false,
  };
  const switchTo = (programmeEnabled: boolean) =>
    mockApi.value.client.publicConfig.mockResolvedValue({
      supportEmail: 'support@ijazah.test',
      termsVersion: '2026-10',
      checkout: CHECKOUT_POLLING,
      teacherSharePercent: 70,
      paymentMode: 'test',
      programmeEnabled,
    });
  const ijazahOption = (direction: 'rtl' | 'ltr') =>
    screen.queryByRole('radio', { name: said(direction, 'common.track.ijazahTrack') });

  beforeEach(() => {
    mockParams = { id: open.id };
    mockApi.api.teacher.packages.list.query.mockResolvedValue({
      published: true,
      packages: [open, programme],
    });
  });

  it('no ijazah-track option on editing while the programme is on: the track shown fixed, the length still chosen', async () => {
    switchTo(true);
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        expect(await screen.findByDisplayValue('8')).toBeTruthy();
        await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
        await waitFor(() => expect(ijazahOption(direction)).toBeNull());
        expect(screen.getByText(said(direction, 'common.track.recitation'))).toBeTruthy();
        expect(
          screen.getByRole('radio', {
            name: said(direction, 'teacher.packages.editor.durationOption', { minutes: 45 }),
          }),
        ).toBeTruthy();
      },
    );
  });

  // 003:T135 (the owner's answer of 2026-12-14, third round, 2 (a)): the recitation → ijazah-track
  // turn is removed everywhere, 006:T028's with it; the server refuses it (Q-A4 (a)).
  it('no ijazah-track option on editing while the programme is off either (003:T135)', async () => {
    switchTo(false);
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        expect(await screen.findByDisplayValue('8')).toBeTruthy();
        await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
        expect(ijazahOption(direction)).toBeNull();
        expect(screen.getByText(said(direction, 'common.track.recitation'))).toBeTruthy();
      },
    );
  });
});

// 003:T143 (SRS DEC-88, DEC-130; the notes item 50ل): under each length, after «نصيبك», a grey
// «متوسط الشيوخ {المبلغ} ج.م»; under the three, once, «المتوسط من أسعار الشيوخ الآخرين…»; with fewer
// than three other teachers on the track and length (the read answers no average), neither. Written
// before the words, run red first.
describe('the package editor’s average (003:T143)', () => {
  /** The words drawn inside `testID`, in their order on the screen. */
  const wordsIn = (testID: string): string[] =>
    within(screen.getByTestId(testID))
      .queryAllByText(/./)
      .map((node) => [node.props.children].flat().join(''));

  it('draws «متوسط الشيوخ» under each length after «نصيبك», and the line under the list once', async () => {
    mockParams = { id: programme.id };
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        for (const [minutes, amount] of [
          [30, 15_000],
          [45, 20_050],
          [60, 25_000],
        ] as const) {
          const average = said(direction, 'money.packageEditor.averagePrice', {
            amount: amountOf(direction, minutes * 500),
          });
          expect(await screen.findByText(average)).toBeTruthy();
          const share = said(direction, 'money.packageEditor.teacherShare', {
            amount: amountOf(direction, teacherShare(piasters(amount), 70)),
            percent: 70,
          });
          const words = wordsIn(`length-price-${minutes}`);
          expect(words.indexOf(share)).toBeGreaterThan(-1);
          expect(words.indexOf(average)).toBe(words.indexOf(share) + 1);
        }
        expect(
          screen.getAllByText(said(direction, 'money.packageEditor.averageNote')),
        ).toHaveLength(1);
        // The owner's words (50ل), not only the key.
        if (direction === 'rtl') {
          expect(
            screen.getByText(`متوسط الشيوخ \u2068${amountOf('rtl', 30 * 500)}\u2069 ج.م`),
          ).toBeTruthy();
        }
      },
    );
  });

  // The owner's C5 (أ), 2026-12-13: the hook tells "not read yet" from "fewer than 3"; the line for
  // fewer than 3 shows once all three lengths are read and none has an average.
  it('says «لا يظهر متوسط الأسعار…» once, and no average and no note, with fewer than 3 other teachers', async () => {
    mockParams = { id: programme.id };
    mockApi.api.teacher.packages.averagePrice.query.mockResolvedValue({});
    await inBothDirections(
      withQueries(() => <PackageEditor />),
      async (_rendered, direction) => {
        expect(
          await screen.findAllByText(said(direction, 'money.packageEditor.averageNone')),
        ).toHaveLength(1);
        expect(
          screen.getByText(
            said(direction, 'money.packageEditor.teacherShare', {
              amount: amountOf(direction, teacherShare(piasters(15_000), 70)),
              percent: 70,
            }),
          ),
        ).toBeTruthy();
        expect(screen.queryByText(said(direction, 'money.packageEditor.averageNote'))).toBeNull();
        for (const minutes of [30, 45, 60]) {
          expect(
            wordsIn(`length-price-${minutes}`).filter((word) =>
              /متوسط الشيوخ|Teachers’ average|Teachers' average/.test(word),
            ),
          ).toEqual([]);
        }
        if (direction === 'rtl') {
          expect(
            screen.getByText(
              'لا يظهر متوسط الأسعار هنا حتى يكون في المسار نفسه وبالمدة نفسها 3 شيوخ آخرون على الأقل.',
            ),
          ).toBeTruthy();
        }
      },
    );
  });

  it('draws neither line while the averages are not read yet', async () => {
    mockParams = { id: programme.id };
    mockApi.api.teacher.packages.averagePrice.query.mockReturnValue(new Promise(() => undefined));
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    expect(
      await screen.findByText(
        said('rtl', 'money.packageEditor.teacherShare', {
          amount: amountOf('rtl', teacherShare(piasters(15_000), 70)),
          percent: 70,
        }),
      ),
    ).toBeTruthy();
    await waitFor(() =>
      expect(mockApi.api.teacher.packages.averagePrice.query).toHaveBeenCalledTimes(3),
    );
    expect(screen.queryByText(said('rtl', 'money.packageEditor.averageNone'))).toBeNull();
    expect(screen.queryByText(said('rtl', 'money.packageEditor.averageNote'))).toBeNull();
  });

  it('draws the note, not the line for fewer than 3, while one length has an average', async () => {
    mockParams = { id: programme.id };
    mockApi.api.teacher.packages.averagePrice.query.mockImplementation(async (input?: unknown) =>
      (input as { sessionDurationMinutes: number }).sessionDurationMinutes === 45
        ? { averagePerSession_piasters: 22_500 }
        : {},
    );
    await renderIn('rtl', withQueries(() => <PackageEditor />)());
    expect(
      await screen.findByText(
        said('rtl', 'money.packageEditor.averagePrice', { amount: amountOf('rtl', 22_500) }),
      ),
    ).toBeTruthy();
    expect(screen.getByText(said('rtl', 'money.packageEditor.averageNote'))).toBeTruthy();
    expect(screen.queryByText(said('rtl', 'money.packageEditor.averageNone'))).toBeNull();
  });
});
