// T037: AdminNav, the sidebar of every console page (screens.md, `AdminNav`), with the entries of
// this phase only (FR-176): a navigation entry whose page lands in a later phase is not rendered
// until that phase adds it here. The groups and the order are the board's; the settings entry leads
// to `/settings` (005:T024, FR-624), which leads to `/settings/admins` (FR-174); the entry is current
// on both.
//
// The signed-in administrator's name (`auth.me`) and the two queues' open counts (`home.summary`,
// the cache key the pages share) are read here (T073): the applications in review, the credentials
// waiting. 004:T102: and the eight other queues' (`waiting`), each entry naming its queue. 002:T286 (SRS
// DEC-200): and the exchange rates that wait for a decision, beside «الأسعار والدول».
import type { HomeSummaryOutput } from '@ijazah/contracts/admin';
import { useLocation, useNavigate } from 'react-router';

import { Sidebar } from '../../design/components';
import type { IconName } from '../../design/icons';
import { type MessageKey, useT } from '../../i18n';
import { useAdmin } from '../../lib/admin-context';
import { useHomeSummary, useMe } from '../home/queries';

/** 004:T102: a queue of `home.summary`'s `waiting`. */
export type WaitingQueueName = keyof NonNullable<HomeSummaryOutput['waiting']>;

interface NavEntry {
  readonly path: string;
  readonly label: MessageKey;
  readonly icon: IconName;
  /** The queue whose open count the entry shows. */
  readonly queue?: 'applications' | 'credentials' | 'exchangeRates' | WaitingQueueName;
}

/** The entries of this phase, in the board's groups and order. */
export const NAV_GROUPS: readonly {
  readonly label: MessageKey;
  readonly entries: readonly NavEntry[];
}[] = [
  {
    label: 'admin.nav.groups.queues',
    entries: [
      { path: '/', label: 'admin.nav.items.home', icon: 'house' },
      {
        path: '/applications',
        label: 'admin.nav.items.applications',
        icon: 'user-check',
        queue: 'applications',
      },
      {
        path: '/credentials',
        label: 'admin.nav.items.credentials',
        icon: 'file-text',
        queue: 'credentials',
      },
      // 005:T022 (B49, Q-X2 (a)): the ijazah requests, a queue.
      {
        path: '/ijazah-requests',
        label: 'admin.nav.items.ijazahRequests',
        icon: 'book',
        queue: 'ijazahRequests',
      },
      // 006:T021 (B-P4): the ijazah programmes' queue, beside the ijazah requests.
      {
        path: '/programmes',
        label: 'admin.programme.nav',
        icon: 'layers',
        queue: 'programmes',
      },
      // B42 (the notes under T048, T049 and T050, Q4): Phase 3's three queues.
      {
        path: '/review',
        label: 'admin.nav.items.sessionReview',
        icon: 'activity',
        queue: 'reviews',
      },
      {
        path: '/disputes',
        label: 'admin.nav.items.disputes',
        icon: 'flag',
        queue: 'disputes',
      },
      { path: '/cases', label: 'admin.nav.items.cases', icon: 'scale', queue: 'cases' },
      // 005:T023 (B49): the reports and the gender flags, two queues.
      {
        path: '/reports',
        label: 'admin.nav.items.reports',
        icon: 'triangle-alert',
        queue: 'reports',
      },
      {
        path: '/gender',
        label: 'admin.nav.items.gender',
        icon: 'user-x',
        queue: 'genderFlags',
      },
    ],
  },
  {
    label: 'admin.nav.groups.records',
    entries: [
      // B42 (the note under T047, Q4): the enrollment and session monitor.
      { path: '/sessions', label: 'admin.nav.items.enrollments', icon: 'calendar' },
      // B42 (the note under T058, Q4): the user directory.
      { path: '/users', label: 'admin.nav.items.users', icon: 'users' },
      // 005:T022 (B49, Q-X2 (a)): the ijazahs and the barred list.
      { path: '/ijazahs', label: 'admin.nav.items.ijazahs', icon: 'award' },
      // T053: the payments monitor, before the settings as the board orders the group.
      { path: '/payments', label: 'admin.nav.items.payments', icon: 'credit-card' },
      // 003:T105 (DEC-89): «تحويلات المعلمين», beside the payments monitor.
      {
        path: '/payouts',
        label: 'admin.money.payouts.nav',
        icon: 'landmark',
        queue: 'payouts',
      },
      // 006:T065: «الأسعار والدول», the countries, the exchange rates and the discounts.
      {
        path: '/pricing',
        label: 'admin.pricing.title',
        icon: 'globe',
        queue: 'exchangeRates',
      },
      // B42 (the note under T048, Q4): the video outages.
      { path: '/outages', label: 'admin.nav.items.outages', icon: 'video-off' },
      // 005:T024 (B49, Q-X2 (a)): the settings page, which leads to the administrators.
      { path: '/settings', label: 'admin.nav.items.settings', icon: 'sliders-horizontal' },
      { path: '/audit', label: 'admin.nav.items.audit', icon: 'list' },
    ],
  },
];

/** An entry's open count; 0 while the summary is unread, or does not carry its queue. */
function openOf(summary: HomeSummaryOutput | undefined, queue: NavEntry['queue']): number {
  if (summary === undefined || queue === undefined) return 0;
  // 002:T286: those that wait, not the late ones, which ask for no decision.
  if (queue === 'exchangeRates') return summary.exchangeRates?.waiting ?? 0;
  return queue === 'applications' || queue === 'credentials'
    ? summary.queues[queue].open
    : (summary.waiting?.[queue].open ?? 0);
}

/** True when `pathname` is `path`'s page or one below it; home only on its own path. */
function isCurrent(path: string, pathname: string): boolean {
  if (path === '/') return pathname === '/';
  return pathname === path || pathname.startsWith(`${path}/`);
}

export function AdminNav() {
  const t = useT();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { client } = useAdmin();
  const me = useMe().data;
  const summary = useHomeSummary().data;
  return (
    <Sidebar
      {...(me === undefined
        ? {}
        : { admin: { name: me.displayName, caption: t('admin.common.role.admin') } })}
      groups={NAV_GROUPS.map((group) => ({
        label: t(group.label),
        items: group.entries.map((entry) => ({
          href: entry.path,
          label: t(entry.label),
          icon: entry.icon,
          active: isCurrent(entry.path, pathname),
          // An empty queue shows no count, as the board draws it (B14d-1 review).
          ...(openOf(summary, entry.queue) === 0 ? {} : { count: openOf(summary, entry.queue) }),
        })),
      }))}
      onNavigate={(href) => {
        void navigate(href);
      }}
      onSignOut={() => {
        void client.signOut();
      }}
    />
  );
}
