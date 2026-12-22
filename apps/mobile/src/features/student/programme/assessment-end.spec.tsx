// 006:T030 of specs/006-programme (B-FA; SRS DEC-118's note; FR-757, FR-758; the owner's Q-s8, Q-p2 and
// Q-p3 (a), 2026-12-01): the student's end of an assessment that will not happen, in Arabic and English.
// «إلغاء التقييم لعدم وجود موعد مناسب» (`programme.noSuitableTime`, drawn by the session screen once the
// server admits it) and, after the teacher's second absence, «اطلب استرداد المبلغ» on a paid assessment
// or «أعد إليّ فرصتي المجانية» on a free one (`programme.requestRefund`, only while `programme.get`'s
// `refundRequestOpen`). Each behind a confirmation that says what happens by the assessment's kind, sent
// keyed, the programme read again; each refusal in its words.
import type { ProgrammeGetOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { apiError, fakeApi } from '../../shared/__tests__/api-double';
import { AssessmentEnd, ProgrammePanel } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => undefined) }));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `end-key-${++mockKey}` }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const CAIRO = 'Africa/Cairo';
const MARKER = { state: 'awaiting_offer', payBy: null, payReminderFrom: null } as const;

function programme(of: Partial<ProgrammeGetOutput> = {}): ProgrammeGetOutput {
  return {
    state: 'awaiting_offer',
    offerDueAt: null,
    payBy: null,
    offer: null,
    plan: null,
    monthsPaid: 0,
    monthCount: null,
    nextDueAt: null,
    paused: null,
    renewOpen: false,
    chargePending: false,
    payeePending: false,
    payBlocked: false,
    teacherUnavailable: false,
    card: null,
    stopRequestFrom: null,
    payReminderFrom: null,
    offerTerms: null,
    stopRequestOpen: false,
    assessmentKind: 'paid',
    refundRequestOpen: false,
    ...of,
  };
}

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const ar = (key: MessageKey, values?: MessageValues) => translate('ar', key, values);
const buttonOf = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });

let queries: QueryClient;
const within = (ui: ReactElement) => () => (
  <QueryClientProvider client={queries}>{ui}</QueryClientProvider>
);
const noTime = within(<AssessmentEnd enrollmentId={ENROLLMENT_ID} action="noSuitableTime" />);
const panel = within(
  <ProgrammePanel
    track="ijazah_track"
    enrollmentId={ENROLLMENT_ID}
    programme={MARKER}
    zone={CAIRO}
  />,
);

beforeEach(() => {
  mockApi = fakeApi();
  mockKey = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, { timezone: CAIRO });
});
afterEach(async () => {
  await cleanup();
  queries.clear();
});

const TEXT = {
  paid: 'session.assessment.end.paidText',
  free: 'session.assessment.end.freeText',
} as const satisfies Record<string, MessageKey>;

describe('«إلغاء التقييم لعدم وجود موعد مناسب» (FR-757, Q-p2)', () => {
  it.each(['paid', 'free'] as const)(
    '%s: the confirmation says what happens, then it is sent keyed and the programme read again',
    async (kind) => {
      mockApi.api.programme.get.query.mockResolvedValue(programme({ assessmentKind: kind }));
      mockApi.api.programme.noSuitableTime.mutate.mockResolvedValue({
        closed: true,
        refund: kind === 'paid' ? 'case_opened' : 'free_returned',
      });
      await inBothDirections(noTime, async (_rendered, direction) => {
        const action = await screen.findByRole('button', {
          name: said(direction, 'session.assessment.end.noTime'),
        });
        await fireEvent.press(action);
        expect(await screen.findByText(said(direction, TEXT[kind]))).toBeTruthy();
        expect(
          screen.queryByText(said(direction, TEXT[kind === 'paid' ? 'free' : 'paid'])),
        ).toBeNull();
      });
      await renderIn('rtl', noTime());
      await fireEvent.press(
        await screen.findByRole('button', { name: ar('session.assessment.end.noTime') }),
      );
      await fireEvent.press(screen.getByRole('button', { name: ar('common.action.confirm') }));
      await waitFor(() =>
        expect(mockApi.api.programme.noSuitableTime.mutate).toHaveBeenCalledWith({
          enrollmentId: ENROLLMENT_ID,
          idempotencyKey: 'end-key-1',
        }),
      );
      await waitFor(() =>
        expect(mockApi.api.programme.get.query.mock.calls.length).toBeGreaterThanOrEqual(2),
      );
      expect(mockApi.api.programme.requestRefund.mutate).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['closed', 'session.assessment.end.refused.closed'],
    ['not_teacher_postponed', 'session.assessment.end.refused.notTeacherPostponed'],
    ['no_time_wait_not_passed', 'session.assessment.end.refused.waitNotPassed'],
    ['new_time_booked', 'session.assessment.end.refused.newTimeBooked'],
  ] as const)('refused %s: said in its words', async (cause, key) => {
    mockApi.api.programme.get.query.mockResolvedValue(programme());
    mockApi.api.programme.noSuitableTime.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'cause', code: cause }]),
    );
    await renderIn('rtl', noTime());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('session.assessment.end.noTime') }),
    );
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.confirm') }));
    expect(await screen.findByText(ar(key, { gender: 'male' }))).toBeTruthy();
  });

  // 006:T050's rest: the teacher named by the student's own gender.
  it.each([
    ['male', 'لم يؤجّل الشيخ حلقة التقييم، فلا يمكن الإلغاء. لم يتغيّر شيء.'],
    ['female', 'لم تؤجّل المعلمة حلقة التقييم، فلا يمكن الإلغاء. لم يتغيّر شيء.'],
  ] as const)('refused not_teacher_postponed, to a %s student', async (gender, words) => {
    queries.setQueryData(ME_QUERY_KEY, { timezone: CAIRO, gender });
    mockApi.api.programme.get.query.mockResolvedValue(programme());
    mockApi.api.programme.noSuitableTime.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'cause', code: 'not_teacher_postponed' }]),
    );
    await renderIn('rtl', noTime());
    await fireEvent.press(
      await screen.findByRole('button', { name: ar('session.assessment.end.noTime') }),
    );
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.confirm') }));
    expect(await screen.findByText(words)).toBeTruthy();
  });
});

describe('the refund request after the teacher’s second absence (FR-758, Q-p3)', () => {
  const LABEL = {
    paid: 'session.assessment.end.refundPaid',
    free: 'session.assessment.end.refundFree',
  } as const satisfies Record<string, MessageKey>;

  it.each(['paid', 'free'] as const)(
    '%s, open: the label of its kind on the programme, the confirmation, then sent keyed',
    async (kind) => {
      mockApi.api.programme.get.query.mockResolvedValue(
        programme({ assessmentKind: kind, refundRequestOpen: true }),
      );
      mockApi.api.programme.requestRefund.mutate.mockResolvedValue({
        closed: true,
        refund: kind === 'paid' ? 'case_opened' : 'free_returned',
      });
      await inBothDirections(panel, async (_rendered, direction) => {
        const action = await screen.findByRole('button', { name: said(direction, LABEL[kind]) });
        expect(buttonOf(direction, LABEL[kind === 'paid' ? 'free' : 'paid'])).toBeNull();
        await fireEvent.press(action);
        expect(await screen.findByText(said(direction, TEXT[kind]))).toBeTruthy();
      });
      await renderIn('rtl', panel());
      await fireEvent.press(await screen.findByRole('button', { name: ar(LABEL[kind]) }));
      await fireEvent.press(screen.getByRole('button', { name: ar('common.action.confirm') }));
      await waitFor(() =>
        expect(mockApi.api.programme.requestRefund.mutate).toHaveBeenCalledWith({
          enrollmentId: ENROLLMENT_ID,
          idempotencyKey: 'end-key-1',
        }),
      );
    },
  );

  it('not open, or on an assessment that was neither paid nor free: no request', async () => {
    for (const read of [
      programme({ refundRequestOpen: false }),
      programme({ refundRequestOpen: true, assessmentKind: 'none' }),
      programme({ refundRequestOpen: true, assessmentKind: undefined }),
    ]) {
      mockApi.api.programme.get.query.mockResolvedValue(read);
      await renderIn('rtl', panel());
      expect(
        await screen.findByRole('header', {
          name: ar('programme.student.title', { track: 'ijazah_track' }),
        }),
      ).toBeTruthy();
      expect(buttonOf('rtl', LABEL.paid)).toBeNull();
      expect(buttonOf('rtl', LABEL.free)).toBeNull();
      await cleanup();
    }
  });

  it.each([
    ['closed', 'session.assessment.end.refused.closed'],
    ['not_absent_twice', 'session.assessment.end.refused.notAbsentTwice'],
  ] as const)('refused %s: said in its words', async (cause, key) => {
    mockApi.api.programme.get.query.mockResolvedValue(programme({ refundRequestOpen: true }));
    mockApi.api.programme.requestRefund.mutate.mockRejectedValue(
      apiError('CONFLICT', [{ path: 'cause', code: cause }]),
    );
    await renderIn('rtl', panel());
    await fireEvent.press(await screen.findByRole('button', { name: ar(LABEL.paid) }));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.confirm') }));
    expect(await screen.findByText(ar(key))).toBeTruthy();
  });
});
