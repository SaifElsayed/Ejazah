// 002:T264: the browser tab stays in the app's own task, never a second app among the recent ones.
import { expect, it, jest } from '@jest/globals';

import { openTab } from './browser-tab';

const mockOpen = jest.fn(async (..._call: unknown[]) => ({ type: 'opened' }));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (...call: unknown[]) => mockOpen(...call),
}));

it('opens in the app’s own task, its bar in the colour given', async () => {
  await openTab('https://a.test/privacy', 'the page’s colour');
  await openTab('https://a.test/file');
  expect(mockOpen.mock.calls).toEqual([
    ['https://a.test/privacy', { createTask: false, toolbarColor: 'the page’s colour' }],
    ['https://a.test/file', { createTask: false }],
  ]);
});
