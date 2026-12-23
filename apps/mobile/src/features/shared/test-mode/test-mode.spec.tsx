// 003:T109, T115 (SRS DEC-87; 002:T260): «نسخة تجريبية» at the foot of «حسابي»: drawn while the
// server's payment mode is test, never in live or while it is unread, and read again each time the
// app comes back or the connection returns.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { translate } from '../../../i18n';
import { fakeApi } from '../__tests__/api-double';
import { TestModeMark } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const MARK = translate('ar', 'money.testMode.label');
const publicConfigIn = (paymentMode: 'test' | 'live') => ({
  supportEmail: 'support@ijazah.test',
  termsVersion: '2026-10',
  checkout: {
    confirmationTimeoutSeconds: 15,
    processingPollSeconds: 2,
    confirmingPollSeconds: 30,
    confirmingPollWindowMinutes: 10,
  },
  teacherSharePercent: 70,
  paymentMode,
  programmeEnabled: false,
});
const config = () => mockApi.api.platform.publicConfig.query;

beforeEach(() => {
  mockApi = fakeApi();
  config().mockResolvedValue(publicConfigIn('live'));
});
afterEach(() => onlineManager.setOnline(true));

describe('the test-mode mark (003:T109; SRS DEC-87)', () => {
  it('says «نسخة تجريبية» in both languages while the payment mode is test', async () => {
    config().mockResolvedValue(publicConfigIn('test'));
    await inBothDirections(
      () => <TestModeMark />,
      async (_rendered, direction) => {
        const mark = translate(direction === 'rtl' ? 'ar' : 'en', 'money.testMode.label');
        expect(await screen.findByText(mark)).toBeTruthy();
      },
    );
  });
});

describe('the test-mode mark reads the mode again (003:T115; PR #144 r1, finding 3 (b))', () => {
  type Listener = (status: AppStateStatus) => void;
  // React Native's Jest mock of AppState is shared by every case; it is swapped for this block's
  // and put back, never reset (a reset one would hand the next case no subscription).
  const addEventListener = AppState.addEventListener;
  let appStateListeners: Listener[];

  beforeEach(() => {
    appStateListeners = [];
    Object.assign(AppState, {
      addEventListener: (_type: string, listener: Listener) => {
        appStateListeners.push(listener);
        return { remove: () => undefined };
      },
    });
  });
  afterEach(() => {
    Object.assign(AppState, { addEventListener });
  });

  /** Reports a change of the app's state, as AppState does, to every listener added since. */
  const appStateBecomes = async (status: AppStateStatus) => {
    await act(async () => {
      for (const listener of appStateListeners) listener(status);
    });
  };

  /** Draws the mark and waits until its first answer has rendered. */
  const launch = async () => {
    await renderIn('rtl', <TestModeMark />);
    await waitFor(() => expect(config()).toHaveBeenCalled());
    await act(async () => {
      await config().mock.results[0]?.value;
    });
  };

  it('takes the mark away once the server says live and the app comes back to the foreground', async () => {
    config().mockResolvedValue(publicConfigIn('test'));
    await launch();
    expect(screen.getByText(MARK)).toBeTruthy();
    config().mockResolvedValue(publicConfigIn('live'));
    await appStateBecomes('background');
    await appStateBecomes('active');
    await waitFor(() => expect(screen.queryByText(MARK)).toBeNull());
  });

  it('draws the mark once the server says test and the app comes back to the foreground', async () => {
    await launch();
    expect(screen.queryByText(MARK)).toBeNull();
    config().mockResolvedValue(publicConfigIn('test'));
    await appStateBecomes('active');
    expect(await screen.findByText(MARK)).toBeTruthy();
  });

  it('asks nothing while the app goes to the background or the switcher', async () => {
    config().mockResolvedValue(publicConfigIn('test'));
    await launch();
    const asked = config().mock.calls.length;
    await appStateBecomes('inactive');
    await appStateBecomes('background');
    expect(config().mock.calls.length).toBe(asked);
  });

  it('takes the mark away once the server says live and the connection returns', async () => {
    config().mockResolvedValue(publicConfigIn('test'));
    await launch();
    expect(screen.getByText(MARK)).toBeTruthy();
    config().mockResolvedValue(publicConfigIn('live'));
    await act(async () => {
      onlineManager.setOnline(false);
    });
    await act(async () => {
      onlineManager.setOnline(true);
    });
    await waitFor(() => expect(screen.queryByText(MARK)).toBeNull());
  });

  it('keeps the mark when a read on the way back fails', async () => {
    config().mockResolvedValue(publicConfigIn('test'));
    await launch();
    const asked = config().mock.calls.length;
    config().mockRejectedValue(new Error('no answer'));
    await appStateBecomes('active');
    await waitFor(() => expect(config().mock.calls.length).toBeGreaterThan(asked));
    await act(async () => {
      await Promise.allSettled([config().mock.results.at(-1)?.value]);
    });
    expect(screen.getByText(MARK)).toBeTruthy();
  });
});
