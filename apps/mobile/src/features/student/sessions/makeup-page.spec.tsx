// 002:T239 (diff B #50; frame st130, `mkp` app.js:171): «موعد التعويض» as its own page, in place of the
// session's page while a make-up on the teacher's make-up times is to be chosen: the lede naming the
// missed session and the teacher, the times as rows (a taken one faded with why), and that the nearest
// is booked after the last day. The teacher is «الشيخ» or «المعلمة», never «المعلم».
import type { MeOutput, RemedyView } from '@ijazah/contracts';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { PermissionsAndroid, Platform } from 'react-native';

import { renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { ME_QUERY_KEY } from '../../../lib/account';
import { CAIRO, roomApi, session } from '../../shared/room/__tests__/room-api';
import { PreSession } from './index';

jest.mock('livekit-client', () => require('../../shared/room/__tests__/fake-room'));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'makeup-key' }));
const mockOptions = jest.fn<(input: unknown) => Promise<unknown>>();
let mockApi = roomApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => ({ id: '0193a6f0-0000-7000-8000-0000000000c1' }),
}));

const me = {
  userId: '0193a6f0-0000-7000-8000-000000000002',
  timezone: CAIRO,
  gender: 'male',
} as MeOutput;
const remedy: RemedyView = {
  status: 'awaiting_choice',
  kind: 'makeup',
  offeredAt: '2026-11-11T17:00:00.000Z',
  choiceClosesAt: '2026-11-18T18:00:00.000Z',
  canChooseRefund: false,
  placement: 'makeup_times',
};
const option = (startsAt: string, of: object = {}) => ({
  makeupTimeId: '0193a6f0-0000-7000-8000-0000000007b1',
  localDate: startsAt.slice(0, 10),
  startTimeLocal: '17:00',
  timezone: CAIRO,
  startsAt,
  durationMinutes: 45,
  state: 'free',
  ...of,
});

let queries: QueryClient;
const ui = () => (
  <QueryClientProvider client={queries}>
    <PreSession />
  </QueryClientProvider>
);
const texts = () =>
  screen.queryAllByText(/./).map((node) => unmarked([node.props.children].flat().join('')));

beforeEach(() => {
  mockApi = roomApi();
  Object.assign(mockApi.api.sessions, { remedy: { makeupOptions: { query: mockOptions } } });
  mockOptions.mockResolvedValue({
    options: [
      option('2026-11-12T15:00:00.000Z'),
      option('2026-11-16T15:00:00.000Z', { state: 'busy', withOtherTeacher: false }),
      option('2026-11-17T15:00:00.000Z', { state: 'taken' }),
    ],
  });
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(PermissionsAndroid, 'check').mockResolvedValue(true);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.restoreAllMocks();
});

describe('«موعد التعويض» (st130)', () => {
  it('is its own page: the lede, the times with their hints, and the last day to choose', async () => {
    mockApi.sessions.get.query.mockResolvedValue(session({ status: 'teacher_no_show', remedy }));
    await renderIn('rtl', ui());
    expect(await screen.findByRole('header', { name: 'موعد التعويض' })).toBeTruthy();
    await waitFor(() => expect(texts()).toContain('لديك حلقة في هذا الوقت'));
    const shown = texts();
    expect(shown).toContain('لك حلقة بدل حلقة الأربعاء، 11 نوفمبر');
    expect(
      shown.some((text) => /^لم تتم لغياب الشيخ .+، ولا تُحتسب من اشتراكك\.$/.test(text)),
    ).toBe(true);
    expect(shown).toContain('مواعيد التعويض عند الشيخ');
    expect(
      shown.some((text) => /^الخميس، 12 نوفمبر · /.test(text) && !text.includes('بتوقيت')),
    ).toBe(true);
    expect(shown).toContain('محجوز');
    expect(
      shown.some((text) =>
        /^تُحجز الحلقة في الموعد الذي تختاره مباشرة\. اختر قبل الأربعاء، 18 نوفمبر · .+، وإلا حجزنا لك أقرب موعد متاح\.$/.test(
          text,
        ),
      ),
    ).toBe(true);
    // Not the pre-session screen: nothing to join.
    expect(shown).not.toContain('دخول الحلقة');
    expect(shown.join(' ')).not.toMatch(/المعلم(?!ة)/);
  });

  it('a free time opens «تأكيد موعد التعويض»', async () => {
    mockApi.sessions.get.query.mockResolvedValue(session({ status: 'teacher_no_show', remedy }));
    await renderIn('rtl', ui());
    await screen.findByRole('header', { name: 'موعد التعويض' });
    const free = await screen.findByText(/الخميس/);
    await fireEvent.press(free);
    expect(texts()).toContain('تأكيد موعد التعويض');
  });

  it('a session not missed by the teacher does not blame him', async () => {
    mockApi.sessions.get.query.mockResolvedValue(session({ status: 'postponed', remedy }));
    await renderIn('rtl', ui());
    await screen.findByRole('header', { name: 'موعد التعويض' });
    expect(texts()).toContain('لم تتم في موعدها، ولا تُحتسب من اشتراكك.');
    expect(texts().join(' ')).not.toContain('لغياب');
  });

  it('once booked, the session’s own page is back', async () => {
    mockApi.sessions.get.query.mockResolvedValue(
      session({ status: 'teacher_no_show', remedy: { ...remedy, status: 'booked' } }),
    );
    await renderIn('rtl', ui());
    await waitFor(() => expect(texts()).toContain('حُجزت الحلقة التعويضية.'));
    expect(screen.queryByRole('header', { name: 'موعد التعويض' })).toBeNull();
  });
});
