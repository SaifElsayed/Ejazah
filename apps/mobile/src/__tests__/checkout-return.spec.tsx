// 003:T151 (decision 4; M4): the hosted page's return link `ijazah://checkout/return` is a route of
// its own, never «Unmatched Route». Opened over the screen the page was opened from, it goes back
// there: the checkout, which moves to `processing` with the order (`openHostedCheckout`), or the
// programme's page (`openProgrammeCheckout`). With nothing behind it (the app was closed meanwhile)
// it opens the subscriptions, where the order's state is the server's. Meanwhile it draws
// `Processing`'s words and look. An unknown address says so in Arabic, with the way home. The two
// routes are the real modules; the screens around them are stand-ins.
import { beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import { setLocale } from '../i18n';
import { setSession } from '../lib/session';

const stand = (name: string) => () => <Text>{name}</Text>;

const routes = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  '(student)/checkout/_layout': require('../app/(student)/checkout/_layout').default,
  '(student)/(tabs)/index': stand('student home'),
  '(student)/(tabs)/enrollments': stand('subscriptions'),
  '(student)/enrollments/[id]': stand('programme page'),
  '(student)/checkout/index': stand('checkout'),
  '(student)/checkout/processing': stand('processing'),
  '(student)/checkout/return': require('../app/(student)/checkout/return').default,
  '(auth)/welcome': stand('welcome'),
  '+not-found': require('../app/+not-found').default,
};

const PROGRAMME = '0193a6f0-0000-7000-8000-0000000000aa';

beforeEach(() => {
  setLocale('ar');
  setSession({ kind: 'signed-in', landing: 'student_home' });
});

describe('the checkout return link (003:T151)', () => {
  it('goes back to the programme page the hosted page was opened from', async () => {
    const rendered = await renderRouter(routes, { initialUrl: `/enrollments/${PROGRAMME}` });
    await act(async () => {
      router.push('/checkout/return');
    });
    await waitFor(() => expect(rendered.getPathname()).toBe(`/enrollments/${PROGRAMME}`));
    expect(screen.getByText('programme page')).toBeTruthy();
  });

  it('goes back to the checkout, which moves to processing with the order', async () => {
    const rendered = await renderRouter(routes, { initialUrl: '/checkout' });
    await act(async () => {
      router.push('/checkout/return');
    });
    await waitFor(() => expect(rendered.getPathname()).toBe('/checkout'));
  });

  it('opens the subscriptions when nothing is behind it, never «Unmatched Route»', async () => {
    const rendered = await renderRouter(routes, { initialUrl: '/checkout/return' });
    await waitFor(() => expect(rendered.getPathname()).toBe('/enrollments'));
    expect(screen.getByText('subscriptions')).toBeTruthy();
  });
});

describe('an unknown address (003:T151)', () => {
  it('says the page does not exist, in Arabic, with the way home', async () => {
    const rendered = await renderRouter(routes, { initialUrl: '/no/such/page' });
    expect(await screen.findByText('هذه الصفحة غير موجودة')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'العودة إلى الرئيسية' }));
    await waitFor(() => expect(rendered.getPathname()).toBe('/'));
    expect(screen.getByText('student home')).toBeTruthy();
  });

  it('sends a signed-out person to the welcome', async () => {
    setSession({ kind: 'signed-out' });
    const rendered = await renderRouter(routes, { initialUrl: '/no/such/page' });
    await fireEvent.press(await screen.findByRole('button', { name: 'العودة إلى الرئيسية' }));
    await waitFor(() => expect(rendered.getPathname()).toBe('/welcome'));
  });
});
