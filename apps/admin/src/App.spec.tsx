// T037: the router, the guard and AdminNav. The paths are screens.md's for this phase; the guard
// sends an absent or unverified session to `/sign-in`, `/mfa` or `/mfa/setup` by the code the server
// refused it with; the navigation renders this phase's entries only (FR-176).
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { App } from './App';
import { setLocale, translate } from './i18n';
import type { AdminClient } from './lib/client';
import { type AdminSession, createSessionStore, type SessionStore } from './lib/session';

afterEach(() => setLocale('ar'));

function fakeClient(sessions: SessionStore): AdminClient & { signOut: ReturnType<typeof vi.fn> } {
  return {
    api: {} as AdminClient['api'],
    untyped: {} as AdminClient['untyped'],
    signOut: vi.fn(async () => {
      sessions.clear();
    }),
  };
}

function renderAt(path: string, session: AdminSession | null = null) {
  const sessions = createSessionStore(() => window.sessionStorage);
  if (session !== null) sessions.write(session);
  const client = fakeClient(sessions);
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <App client={client} sessions={sessions} />
    </MemoryRouter>,
  );
  return { view, sessions, client };
}

const heading = (key: Parameters<typeof translate>[1]) =>
  screen.getByRole('heading', { level: 1, name: translate('ar', key) });

const verified = { token: 't', step: 'verified' } as const;

describe('the guard', () => {
  it('sends a visitor with no session to the sign-in page', () => {
    renderAt('/applications');
    expect(heading('admin.signIn.title')).toBeTruthy();
  });

  it('sends a session that owes its second factor to /mfa', () => {
    renderAt('/', { token: 't', step: 'mfa' });
    expect(heading('admin.mfa.title')).toBeTruthy();
  });

  it('sends a session never set up to the setup page', () => {
    renderAt('/audit', { token: 't', step: 'setup' });
    expect(heading('admin.mfaSetup.title')).toBeTruthy();
  });

  it('lets the second-factor session reach the recovery-code page', () => {
    renderAt('/mfa/recovery', { token: 't', step: 'mfa' });
    expect(heading('admin.mfaRecovery.title')).toBeTruthy();
  });

  it('takes a verified session from the sign-in page home', () => {
    renderAt('/sign-in', verified);
    expect(heading('admin.home.title')).toBeTruthy();
  });

  it('follows the session as the server moves it: refused, then owed a second factor', () => {
    const { sessions } = renderAt('/audit', verified);
    expect(heading('admin.audit.title')).toBeTruthy();
    act(() => sessions.setStep('mfa'));
    expect(heading('admin.mfa.title')).toBeTruthy();
    act(() => sessions.clear());
    expect(heading('admin.signIn.title')).toBeTruthy();
  });

  it('sends an unknown path home', () => {
    renderAt('/no-such-page', verified);
    expect(heading('admin.home.title')).toBeTruthy();
  });
});

describe('the pages of this phase', () => {
  it.each([
    ['/', 'admin.home.title'],
    ['/applications', 'admin.applications.title'],
    ['/credentials', 'admin.credentials.title'],
    // 005:T024 (B49): the settings page beside the administrators'.
    ['/settings', 'admin.settings.title'],
    ['/settings/admins', 'admin.admins.title'],
    ['/audit', 'admin.audit.title'],
  ] as const)('%s is in the console with its title', (path, title) => {
    const { view } = renderAt(path, verified);
    expect(heading(title)).toBeTruthy();
    expect(view.container.querySelector('.console > .sidebar + main.page')).not.toBeNull();
  });

  it.each([
    ['/sign-in', null, 'admin.signIn.title'],
    ['/mfa', { token: 't', step: 'mfa' }, 'admin.mfa.title'],
  ] as const)('%s is the centred card, with the language switch', (path, session, title) => {
    const { view } = renderAt(path, session);
    const card = view.container.querySelector('.console main.page .auth-card');
    expect(card).not.toBeNull();
    expect(within(card as HTMLElement).getByRole('heading', { level: 1 }).textContent).toBe(
      translate('ar', title),
    );
    expect(
      screen.getByRole('group', { name: translate('ar', 'admin.nav.a11y.language') }),
    ).toBeTruthy();
  });
});

describe('AdminNav', () => {
  it('renders this phase’s entries only, in the drawn order and groups (FR-176)', () => {
    renderAt('/applications', verified);
    const sidebar = screen.getByRole('complementary', {
      name: translate('ar', 'admin.nav.a11y.panel'),
    });
    const groups = [...sidebar.querySelectorAll('.sidebar__group')].map((node) => node.textContent);
    expect(groups).toEqual([
      translate('ar', 'admin.nav.groups.queues'),
      translate('ar', 'admin.nav.groups.records'),
    ]);
    const entries = within(sidebar)
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
    expect(entries).toEqual([
      [translate('ar', 'admin.nav.items.home'), '/'],
      [translate('ar', 'admin.nav.items.applications'), '/applications'],
      [translate('ar', 'admin.nav.items.credentials'), '/credentials'],
      // 005:T022 (B49, Q-X2 (a)): the ijazah requests, a queue.
      [translate('ar', 'admin.nav.items.ijazahRequests'), '/ijazah-requests'],
      // 006:T021 (B-P4): the ijazah programmes' queue, beside the ijazah requests.
      [translate('ar', 'admin.programme.nav'), '/programmes'],
      // B42 (the note under T048, T049 and T050, Q4): Phase 3's three queues.
      [translate('ar', 'admin.nav.items.sessionReview'), '/review'],
      [translate('ar', 'admin.nav.items.disputes'), '/disputes'],
      [translate('ar', 'admin.nav.items.cases'), '/cases'],
      // 005:T023 (B49): the reports and the gender flags, two queues.
      [translate('ar', 'admin.nav.items.reports'), '/reports'],
      [translate('ar', 'admin.nav.items.gender'), '/gender'],
      // B42 (the note under T047 and T048, Q4): the monitor and the outages, records.
      [translate('ar', 'admin.nav.items.enrollments'), '/sessions'],
      // B42 (the note under T058, Q4): the user directory.
      [translate('ar', 'admin.nav.items.users'), '/users'],
      // 005:T022 (B49, Q-X2 (a)): the ijazahs and the barred list.
      [translate('ar', 'admin.nav.items.ijazahs'), '/ijazahs'],
      // T053: the payments monitor, before the settings as the board orders the group.
      [translate('ar', 'admin.nav.items.payments'), '/payments'],
      // 003:T105 (DEC-89): «تحويلات المعلمين», beside the payments monitor.
      [translate('ar', 'admin.money.payouts.nav'), '/payouts'],
      // 006:T065: «الأسعار والدول», beside the money pages.
      [translate('ar', 'admin.pricing.title'), '/pricing'],
      [translate('ar', 'admin.nav.items.outages'), '/outages'],
      // 005:T024 (B49): «Settings» opens the settings page, which leads to the administrators.
      [translate('ar', 'admin.nav.items.settings'), '/settings'],
      [translate('ar', 'admin.nav.items.audit'), '/audit'],
    ]);
  });

  it('marks the current page, home only on its own path', () => {
    renderAt('/settings/admins', verified);
    const current = screen.getAllByRole('link').filter((link) => link.getAttribute('aria-current'));
    // 005:T024 (B49): the administrators' page is below «Settings», so that entry is current.
    expect(current.map((link) => link.getAttribute('href'))).toEqual(['/settings']);
  });

  it('navigates in place on a click', () => {
    renderAt('/', verified);
    fireEvent.click(screen.getByRole('link', { name: translate('ar', 'admin.nav.items.audit') }));
    expect(heading('admin.audit.title')).toBeTruthy();
  });

  it('switches the language and keeps the session and the page', () => {
    const { sessions, view } = renderAt('/audit', verified);
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    expect(
      screen.getByRole('heading', { level: 1, name: translate('en', 'admin.audit.title') }),
    ).toBeTruthy();
    expect(view.container.querySelector('.console')?.getAttribute('dir')).toBe('ltr');
    expect(sessions.read()).toEqual(verified);
  });

  it('signs out through the client and lands on the sign-in page', async () => {
    const { client } = renderAt('/audit', verified);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: translate('ar', 'admin.nav.a11y.signOut') }),
      );
    });
    expect(client.signOut).toHaveBeenCalledTimes(1);
    expect(heading('admin.signIn.title')).toBeTruthy();
  });
});
