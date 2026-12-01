// 006:T030 of specs/006-programme (B-FA; SRS DEC-118; FR-755; the owner's Q-p7 (a), 2026-12-01): the
// enrollment's postponement panel draws nothing while its programme awaits the offer, where the
// assessment's own postponement on its session screen is the one entry point; otherwise as before
// (a confirmed enrollment, not paused), for any other programme state and for an enrollment that is
// no programme. In Arabic and English.
import type { EnrollmentProgramme } from '@ijazah/contracts';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, screen } from '@testing-library/react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { translate } from '../../../i18n';
import { PostponePanel } from './index';

jest.mock('../../../lib/api', () => ({
  useApi: () => ({ client: { api: { sessions: { postpone: { mutate: jest.fn() } } } } }),
}));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'postpone-key-1' }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const marker = (state: EnrollmentProgramme['state']): EnrollmentProgramme => ({
  state,
  payBy: null,
  payReminderFrom: null,
});
const queries = new QueryClient();
const panelFor = (programme?: EnrollmentProgramme) => () => (
  <QueryClientProvider client={queries}>
    <PostponePanel
      enrollment={{
        enrollmentId: ENROLLMENT_ID,
        status: 'confirmed',
        paused: false,
        ...(programme === undefined ? {} : { programme }),
      }}
    />
  </QueryClientProvider>
);

afterEach(async () => {
  await cleanup();
});

describe('the postponement panel and the programme’s marker (Q-p7 (a))', () => {
  it('draws nothing while the programme awaits the offer', async () => {
    await inBothDirections(panelFor(marker('awaiting_offer')), async (_rendered, direction) => {
      expect(
        screen.queryByRole('button', {
          name: translate(direction === 'rtl' ? 'ar' : 'en', 'postponement.action'),
        }),
      ).toBeNull();
    });
  });

  it('draws the postponement on any other programme state and on an enrollment that is no programme', async () => {
    for (const programme of [marker('active'), marker('offered'), undefined]) {
      await renderIn('rtl', panelFor(programme)());
      expect(
        screen.getByRole('button', { name: translate('ar', 'postponement.action') }),
      ).toBeTruthy();
      await cleanup();
    }
  });
});
