// R1 T208 (SRS DEC-143; FR-AUTH-11, NFR-COMP-2 as amended; FR-127 as amended): the Terms and the
// privacy policy open in an in-app browser tab (`expo-web-browser`), not a modal page or a WebView.
// Every link to them pushes the `terms` or `privacy` route (the sign-up's sentence, the account's
// rows), and the route opens the API's page in the tab, in the app's language and scheme, then
// leaves itself, so the person is back where the link was. The routes are the real modules; the
// screen holding the links is a stand-in pushing them as the link sites do.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import { Button } from '../design/primitives';
import { tokens } from '../design/tokens';
import { setLocale } from '../i18n';
import { legalPageUrl } from '../lib/legal-pages';

const mockOpenBrowser = jest.fn(async (_url: string) => ({ type: 'opened' }));
const mockOptions = jest.fn();
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (url: string, options: unknown) => {
    mockOptions(options);
    return mockOpenBrowser(url);
  },
}));

// The modal page of before (a WebView) says so if it is drawn, so its absence is seen; the
// onboarding's entry it came from loads the sign-in providers' native modules.
jest.mock('../features/shared/auth/providers', () => ({
  nativeIdentity: jest.fn(),
  signOutProviders: jest.fn(async () => undefined),
}));
jest.mock('react-native-webview', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const native = jest.requireActual<typeof import('react-native')>('react-native');
  return { WebView: () => createElement(native.Text, null, 'web view') };
});

const links = () => (
  <>
    <Text>the links</Text>
    <Button label="terms link" onPress={() => router.push('/terms')} />
    <Button label="privacy link" onPress={() => router.push('/privacy')} />
  </>
);

const routes = {
  index: links,
  terms: require('../app/terms').default,
  privacy: require('../app/privacy').default,
};

beforeEach(() => {
  process.env['EXPO_PUBLIC_API_URL'] = 'https://api.test';
  mockOpenBrowser.mockClear();
  setLocale('ar');
});
afterEach(() => {
  delete process.env['EXPO_PUBLIC_API_URL'];
  delete process.env['EXPO_PUBLIC_WEB_URL'];
});

describe('the legal pages in an in-app browser tab (R1 T208)', () => {
  it.each([
    ['terms', 'https://api.test/terms?lang=ar&theme=light&from=app'],
    ['privacy', 'https://api.test/privacy?lang=ar&theme=light&from=app'],
  ])('opens the %s in the browser tab from its link, never a WebView', async (page, url) => {
    await renderRouter(routes, { initialUrl: '/' });
    await fireEvent.press(screen.getByRole('button', { name: `${page} link` }));
    await waitFor(() => expect(mockOpenBrowser).toHaveBeenCalledWith(url));
    expect(mockOpenBrowser).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('web view')).toBeNull();
    // 002:T264: over the app, in its own task, the bar in the page's colour.
    expect(mockOptions).toHaveBeenCalledWith({
      createTask: false,
      toolbarColor: tokens.color.light.bg,
    });
  });

  it('leaves the route once the tab is open, back where the link was', async () => {
    const rendered = await renderRouter(routes, { initialUrl: '/' });
    await fireEvent.press(screen.getByRole('button', { name: 'terms link' }));
    await waitFor(() => expect(mockOpenBrowser).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(rendered.getPathname()).toBe('/'));
  });

  it('asks the page in the language and the scheme the app is in', () => {
    expect(legalPageUrl('privacy', 'en', 'dark')).toBe(
      'https://api.test/privacy?lang=en&theme=dark&from=app',
    );
    expect(legalPageUrl('terms', 'ar', 'light')).toBe(
      'https://api.test/terms?lang=ar&theme=light&from=app',
    );
  });

  // 002:T267
  it('opens them on the public site where the build names one', () => {
    process.env['EXPO_PUBLIC_WEB_URL'] = 'https://site.test/';
    expect(legalPageUrl('privacy', 'ar', 'light')).toBe(
      'https://site.test/privacy?lang=ar&theme=light&from=app',
    );
    process.env['EXPO_PUBLIC_WEB_URL'] = '';
    expect(legalPageUrl('privacy', 'ar', 'light')).toBe(
      'https://api.test/privacy?lang=ar&theme=light&from=app',
    );
  });
});
