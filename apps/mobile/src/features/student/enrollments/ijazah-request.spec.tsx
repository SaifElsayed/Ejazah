// T020 of specs/005-certification (FR-602, FR-605, FR-607, FR-608; R-HONEST-6): the ijazah request on
// the student's enrollment screen, in Arabic and English. Awaiting the student's name: «بانتظار
// اسمك» and the name's sheet, the name shown as it will print, saved once through
// `account.certificateName.set` (keyed), the enrollment read again; `already_set` and a refused name
// said in place. Pending: «قيد المراجعة». Issued: «صدرت» and the certificate opened through its
// signed link, or «قيد الإعداد» until it is signed off. Revoked: «مسحوبة», never opened. Rejected:
// «لم تُعتمد» (FR-608; Q-D1 (b)); a closed request shows nothing to the student; no reason anywhere.
//
// 002:T240 (frames st128, st150 to st153): the section «الإجازة» names the ijazah «برواية …» with one
// line a state, «عرض الإجازة» opens «إجازتك», and the name has its own page (`CertificateName`).
import type {
  CertificateItem,
  EnrollmentsGetOutput,
  ListedSession,
  MeOutput,
} from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import {
  colour,
  inBothDirections,
  renderIn,
  styleOf,
} from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatDate } from '../../../lib/formatters';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { CertificateName, EnrollmentDetail } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000e1' }),
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `name-key-${++mockKey}` }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const IJAZAH_ID = '0193a6f0-0000-7000-8000-0000000000c1';
const CAIRO = 'Africa/Cairo';
const TEACHER = 'الشيخ أحمد';
const RIWAYA = 'حفص عن عاصم';
const QURAN = { id: '0193a6f0-0000-7000-8000-0000000000a1', nameAr: 'حفظ القرآن', nameEn: 'Quran' };

const first: ListedSession = {
  sessionId: '0193a6f0-0000-7000-8000-000000000501',
  sequenceNumber: 1,
  localDate: '2026-11-19',
  startTimeLocal: '20:00',
  timezone: CAIRO,
  startsAt: '2026-11-19T18:00:00.000Z',
  endsAt: '2026-11-19T18:45:00.000Z',
  status: 'done',
  pendingCancellation: false,
  disputed: false,
};

function detail(
  ijazahRequest: EnrollmentsGetOutput['ijazahRequest'],
  teacher: Partial<EnrollmentsGetOutput['teacher']> = {},
): EnrollmentsGetOutput {
  return {
    enrollmentId: ENROLLMENT_ID,
    teacher: {
      teacherId: '0193a6f0-0000-7000-8000-0000000000d1',
      displayName: TEACHER,
      displayNameOrNull: TEACHER,
      deleted: false,
      ...teacher,
    },
    summary: { subject: QURAN, track: 'ijazah_track', sessionCount: 1, sessionDurationMinutes: 45 },
    status: 'completed',
    paused: false,
    last: first,
    upcoming: 0,
    completed: 1,
    remaining: 0,
    sessions: [first],
    complaintOpen: false,
    ijazahRequest,
  };
}

function certificate(of: Partial<CertificateItem> = {}): CertificateItem {
  return {
    ijazahId: IJAZAH_ID,
    subject: QURAN,
    teacherName: TEACHER,
    issuedAt: '2026-11-20T10:00:00.000Z',
    revoked: false,
    ready: true,
    ...of,
  };
}

const me = { userId: '0193a6f0-0000-7000-8000-000000000001', timezone: CAIRO } as MeOutput;
const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key, values);
const ar = (key: MessageKey) => translate('ar', key);
const get = () => mockApi.api.enrollments.get.query;
const setName = jest.fn<(input: unknown) => Promise<unknown>>();
const list = jest.fn<(input?: unknown) => Promise<unknown>>();
const link = jest.fn<(input: unknown) => Promise<unknown>>();

let queries: QueryClient;
const ui = () => (
  <QueryClientProvider client={queries}>
    <EnrollmentDetail />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = fakeApi();
  mockKey = 0;
  setName.mockReset();
  list.mockReset();
  link.mockReset();
  jest.mocked(router.push).mockClear();
  jest.mocked(router.back).mockClear();
  Object.assign(mockApi.api.account, {
    certificateName: { set: { mutate: setName } },
    pushToken: { register: { mutate: jest.fn(async () => undefined) } },
  });
  Object.assign(mockApi.api, {
    certificates: { list: { query: list }, link: { query: link } },
  });
  list.mockResolvedValue({ items: [certificate()] });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
});

const loaded = async () => expect(await screen.findByText(TEACHER)).toBeTruthy();

describe('EnrollmentDetail: the ijazah request (T020, FR-608)', () => {
  it('awaiting the student’s name: «بانتظار اسمك», what the teacher asked, and the name’s button', async () => {
    get().mockResolvedValue(detail({ status: 'awaiting_student_name' }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await loaded();
      expect(screen.getByText(said(direction, 'student.ijazahRequest.awaitingName'))).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'student.ijazahRequest.awaitingNameText')),
      ).toBeTruthy();
      expect(
        screen.getByRole('button', { name: said(direction, 'student.ijazahRequest.enterName') }),
      ).toBeTruthy();
    });
  });

  it('pending: «قيد المراجعة», and no name asked', async () => {
    get().mockResolvedValue(detail({ status: 'pending', riwaya: RIWAYA }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await loaded();
      expect(screen.getByText(said(direction, 'status.ijazah.pending'))).toBeTruthy();
      expect(
        screen.getByRole('header', { name: said(direction, 'student.certificate.title') }),
      ).toBeTruthy();
      expect(
        screen.getByText(said(direction, 'student.ijazahRequest.riwaya', { riwaya: RIWAYA })),
      ).toBeTruthy();
      expect(
        screen.getByText(
          said(direction, 'student.ijazahRequest.pending', { gender: 'male', teacher: TEACHER }),
        ),
      ).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: said(direction, 'student.ijazahRequest.enterName') }),
      ).toBeNull();
    });
  });

  it('names the teacher who asked by the student’s gender: «طلبت المعلمة …»', async () => {
    queries.setQueryData(ME_QUERY_KEY, { ...me, gender: 'female' });
    get().mockResolvedValue(
      detail({ status: 'pending', riwaya: RIWAYA }, { displayNameOrNull: 'فاطمة علي' }),
    );
    await renderIn('rtl', ui());
    expect(
      await screen.findByText('طلبت المعلمة فاطمة علي إجازتك، وتراجعها الإدارة قبل إصدارها.', {
        normalizer: (text) => text.replace(/[\u2066-\u2069\u200E\u200F]/g, ''),
      }),
    ).toBeTruthy();
  });

  it('a server that answers no riwaya: the state and its line, and no empty «برواية»', async () => {
    get().mockResolvedValue(detail({ status: 'pending' }));
    await renderIn('rtl', ui());
    expect(await screen.findByText(ar('status.ijazah.pending'))).toBeTruthy();
    expect(screen.queryByText(/برواية/)).toBeNull();
  });

  it('issued and signed off: «صدرت» with its day, and «عرض الإجازة» opens its page', async () => {
    get().mockResolvedValue(detail({ status: 'approved', riwaya: RIWAYA, ijazahId: IJAZAH_ID }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await loaded();
      expect(await screen.findByText(said(direction, 'status.ijazah.issued'))).toBeTruthy();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'student.credentials.view') }),
      );
      expect(router.push).toHaveBeenLastCalledWith({
        pathname: '/(student)/certificates/[ijazahId]',
        params: { ijazahId: IJAZAH_ID },
      });
      expect(
        screen.getByText(
          said(direction, 'student.ijazahRequest.issued', {
            date: formatDate('2026-11-20T10:00:00.000Z', CAIRO, direction === 'rtl' ? 'ar' : 'en'),
          }),
        ),
      ).toBeTruthy();
      expect(link).not.toHaveBeenCalled();
    });
  });

  it('issued, not yet signed off: «قيد الإعداد», and nothing to open', async () => {
    list.mockResolvedValue({ items: [certificate({ ready: false })] });
    get().mockResolvedValue(detail({ status: 'approved', ijazahId: IJAZAH_ID }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await loaded();
      expect(
        await screen.findByText(said(direction, 'student.credentials.preparing')),
      ).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.ijazahRequest.preparing'))).toBeTruthy();
      expect(
        screen.queryByRole('button', { name: said(direction, 'student.credentials.view') }),
      ).toBeNull();
    });
  });

  it('revoked: «مسحوبة», said plainly, never opened, and the certificates not read', async () => {
    get().mockResolvedValue(detail({ status: 'approved', ijazahId: IJAZAH_ID, revoked: true }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await loaded();
      expect(screen.getByText(said(direction, 'status.ijazah.revoked'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.certificate.revoked.title'))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'status.ijazah.issued'))).toBeNull();
      expect(
        screen.queryByRole('button', { name: said(direction, 'student.credentials.view') }),
      ).toBeNull();
    });
    expect(list).not.toHaveBeenCalled();
    expect(link).not.toHaveBeenCalled();
  });

  it('rejected: «لم تُعتمد» in the neutral tone, with no reason, no name asked and nothing to open (Q-D1 (b))', async () => {
    const reason = 'سبب الرفض للمعلم وحده';
    get().mockResolvedValue(
      detail({ status: 'rejected', reason } as EnrollmentsGetOutput['ijazahRequest']),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      await loaded();
      expect(screen.getByText(said(direction, 'student.certificate.title'))).toBeTruthy();
      const badge = screen.getByText(said(direction, 'status.ijazah.rejected'));
      expect(styleOf(badge)['color']).not.toBe(colour('light', 'danger'));
      expect(
        screen.getByText(said(direction, 'student.ijazahRequest.rejected', { teacher: TEACHER })),
      ).toBeTruthy();
      expect(screen.queryByText(reason)).toBeNull();
      expect(
        screen.queryByRole('button', { name: said(direction, 'student.ijazahRequest.enterName') }),
      ).toBeNull();
      expect(
        screen.queryByRole('button', { name: said(direction, 'student.credentials.view') }),
      ).toBeNull();
    });
    expect(list).not.toHaveBeenCalled();
  });

  it('rejected, the teacher’s account deleted: nobody is named to write to', async () => {
    get().mockResolvedValue(
      detail({ status: 'rejected' }, { displayNameOrNull: null, deleted: true }),
    );
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'student.ijazahRequest.rejectedAlone')),
      ).toBeTruthy();
    });
  });

  it('closed (the student deleted, data-model.md:103): nothing shown to the student', async () => {
    get().mockResolvedValue(detail({ status: 'closed' }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await loaded();
      expect(screen.queryByText(said(direction, 'student.certificate.title'))).toBeNull();
      expect(screen.queryByText(said(direction, 'status.ijazah.rejected'))).toBeNull();
    });
  });
});

describe('«اسمك على الإجازة», the name’s own page (005:T020, FR-602; 002:T240, st128)', () => {
  const page = () => (
    <QueryClientProvider client={queries}>
      <CertificateName />
    </QueryClientProvider>
  );
  const write = (direction: Direction, name: string) =>
    fireEvent.changeText(
      screen.getByLabelText(said(direction, 'student.certificateName.fullName')),
      name,
    );
  const save = (direction: Direction) =>
    fireEvent.press(
      screen.getByRole('button', { name: said(direction, 'student.certificateName.save') }),
    );

  it('is opened from the request awaiting the name', async () => {
    get().mockResolvedValue(detail({ status: 'awaiting_student_name' }));
    await inBothDirections(ui, async (_rendered, direction) => {
      await loaded();
      await fireEvent.press(
        screen.getByRole('button', { name: said(direction, 'student.ijazahRequest.enterName') }),
      );
      expect(router.push).toHaveBeenLastCalledWith('/(student)/enrollments/certificate-name');
    });
  });

  it('says what is asked, and shows the name as it will print and that it is written once', async () => {
    await inBothDirections(page, async (_rendered, direction) => {
      expect(
        screen.getByRole('header', { name: said(direction, 'student.certificate.view.title') }),
      ).toBeTruthy();
      for (const key of [
        'student.ijazahRequest.awaitingName',
        'student.ijazahRequest.awaitingNameText',
        'student.certificateName.hint',
      ] as const) {
        expect(screen.getByText(said(direction, key))).toBeTruthy();
      }
      expect(screen.queryByText(said(direction, 'student.certificateName.preview'))).toBeNull();
      await write(direction, '  أمل حسن محمود  ');
      expect(screen.getByText(said(direction, 'student.certificateName.preview'))).toBeTruthy();
      expect(screen.getByText('أمل حسن محمود')).toBeTruthy();
      expect(screen.getByText(said(direction, 'student.certificateName.once'))).toBeTruthy();
    });
  });

  it.each(['rtl', 'ltr'] as const)(
    'sets the name once, keyed, then goes back and the enrollment is read again (%s)',
    async (direction) => {
      setName.mockResolvedValue({ name: 'أمل حسن محمود' });
      const read = jest.spyOn(queries, 'invalidateQueries');
      await renderIn(direction, page());
      await write(direction, '  أمل حسن محمود  ');
      await save(direction);
      await waitFor(() => expect(router.back).toHaveBeenCalledTimes(1));
      expect(setName).toHaveBeenCalledTimes(1);
      expect(setName).toHaveBeenCalledWith({
        name: 'أمل حسن محمود',
        idempotencyKey: expect.stringMatching(/^name-key-/),
      });
      expect(read).toHaveBeenCalledWith({ queryKey: ['student', 'enrollments'] });
    },
  );

  it('says `already_set` in place, and the page stays', async () => {
    setName.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'certificateName', code: 'already_set' }]),
    );
    await inBothDirections(page, async (_rendered, direction) => {
      await write(direction, 'أمل حسن');
      await save(direction);
      expect(
        await screen.findByText(said(direction, 'student.certificateName.refused.alreadySet')),
      ).toBeTruthy();
    });
    expect(router.back).not.toHaveBeenCalled();
  });

  it('says a refused name in place, and the same name sent again keeps its key', async () => {
    setName.mockRejectedValue(apiError('VALIDATION_FAILED'));
    await renderIn('rtl', page());
    await write('rtl', 'أمل حسن');
    await save('rtl');
    expect(await screen.findByText(ar('student.certificateName.refused.invalid'))).toBeTruthy();
    await save('rtl');
    await waitFor(() => expect(setName).toHaveBeenCalledTimes(2));
    const keys = setName.mock.calls.map(
      ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
    );
    expect(keys[0]).toBe(keys[1]);
  });

  it('sends nothing for a blank name', async () => {
    await renderIn('rtl', page());
    await write('rtl', '   ');
    await save('rtl');
    expect(setName).not.toHaveBeenCalled();
  });
});
