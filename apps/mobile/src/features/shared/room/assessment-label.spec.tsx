// 006:T030 of specs/006-programme (B-FA; SRS DEC-118; FR-756; the owner's Q-10 (a) of 2026-12-01): the
// pre-session screen of an assessment both parties agreed did not happen, in Arabic and English. The
// session keeps `cancelled_by_agreement`; from `sessions.get`'s `notHeldAgreed` its status reads
// «لم تتم (باتفاق الطرفين)» in place of «نُقلت إلى موعد آخر», with its reason («سبب عدم انعقادها», the owner's
// string 18 of 2026-12-01; string 19, who agreed and when, removed). Any other session keeps its words.
import type { MeOutput, SessionsGetOutput } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen } from '@testing-library/react-native';
import { PermissionsAndroid, Platform } from 'react-native';

import { inBothDirections } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatTime } from '../../../lib/formatters';
import type { PartyRole } from '../../../lib/party';
import { CAIRO, roomApi, session } from './__tests__/room-api';
import { PreSessionScreen } from './index';

jest.mock('livekit-client', () => require('./__tests__/fake-room'));

let mockApi = roomApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000c1' }),
}));

const me = { userId: '0193a6f0-0000-7000-8000-000000000002', timezone: CAIRO } as MeOutput;
const REASON = 'انقطع الاتصال من أول الجلسة';
const ANSWERED_AT = '2026-11-12T09:30:00.000Z';
const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);

let queries: QueryClient;
const ui = (counterpartyRole: PartyRole) => () => (
  <QueryClientProvider client={queries}>
    <PreSessionScreen counterpartyRole={counterpartyRole} roomRoute="/room" />
  </QueryClientProvider>
);

beforeEach(() => {
  mockApi = roomApi();
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
  jest.useFakeTimers({ now: new Date('2026-11-12T12:00:00.000Z') });
});
afterEach(() => {
  queries.clear();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const agreed = (by: 'teacher' | 'student'): SessionsGetOutput =>
  session({
    sequenceNumber: 1,
    status: 'cancelled_by_agreement',
    notHeldAgreed: { by, reason: REASON, answeredAt: ANSWERED_AT },
  });

describe('PreSessionScreen: an agreed «did not happen» (Q-10 (a))', () => {
  it.each([
    ['student', 'student'],
    ['teacher', 'student'],
    ['student', 'teacher'],
    ['teacher', 'teacher'],
  ] as const)(
    'claimed by the %s, read by the %s’s counterparty: the label and the reason',
    async (by, counterpartyRole) => {
      mockApi.sessions.get.query.mockResolvedValue(agreed(by));
      await inBothDirections(ui(counterpartyRole), async (_rendered, direction) => {
        expect(await screen.findByText(said(direction, 'session.assessment.agreed'))).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'status.session.cancelledByAgreement')),
        ).toBeNull();
        expect(
          screen.getByText(said(direction, 'session.assessment.agreedReason', { reason: REASON })),
        ).toBeTruthy();
        // The owner removed string 19 (who agreed and when): the reason alone.
        expect(
          screen.queryByText(new RegExp(formatTime(ANSWERED_AT, CAIRO, localeOf(direction)))),
        ).toBeNull();
      });
    },
  );

  it('a cancellation by agreement with no agreed claim keeps its own words', async () => {
    mockApi.sessions.get.query.mockResolvedValue(session({ status: 'cancelled_by_agreement' }));
    await inBothDirections(ui('teacher'), async (_rendered, direction) => {
      expect(
        await screen.findByText(said(direction, 'status.session.cancelledByAgreement')),
      ).toBeTruthy();
      expect(screen.queryByText(said(direction, 'session.assessment.agreed'))).toBeNull();
    });
  });
});
