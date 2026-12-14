// 003:T135 (FR-358 as amended; the administrator's line): an order's enrollment names its package
// by its track, «إجازة برواية …» when the package names an ijazah of the list, never by its subject:
// the detail's subtitle and the enrollment's heading, in both languages.
import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { setLocale, translate, type MessageKey } from '../../i18n';
import { inBothLocales, query, renderApp } from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const P3 = '0193a6f0-0000-7000-8000-0000000000f3';
const TAJWEED = {
  id: '0193a6f0-0000-7000-8000-0000000000a2',
  nameAr: 'التجويد',
  nameEn: 'Tajweed',
};
const WARSH = {
  id: '0193a6f0-0000-7000-8000-0000000000b2',
  nameAr: 'ورش عن نافع',
  nameEn: 'Warsh from Nafi',
};

function detailOf(summary: Record<string, unknown>) {
  return {
    paymentId: P3,
    gatewayOrderId: 'paymob_order_3',
    status: 'paid',
    createdAt: '2026-11-02T10:00:00.000Z',
    gross_piasters: 95_000,
    refunded_piasters: 0,
    currency: 'EGP',
    student: { displayName: 'Huda Samir' },
    enrollment: {
      enrollmentId: '0193a6f0-0000-7000-8000-0000000000e1',
      summary: { subject: TAJWEED, sessionCount: 8, sessionDurationMinutes: 60, ...summary },
      teacher: { displayName: 'المعلمة سارة' },
      status: 'confirmed',
      completed: 0,
      total: 8,
      holds: [],
    },
    events: [],
    outcomes: [],
    paidOrders: [],
  };
}

function open(summary: Record<string, unknown>) {
  const api = {
    payments: { list: query(), get: query() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.payments.list.query.mockResolvedValue({ items: [] });
  api.payments.get.query.mockResolvedValue(detailOf(summary));
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: P3, displayName: 'سارة عادل', email: 'a@b.c' });
  return renderApp({
    at: `/payments?payment=${P3}`,
    session: { token: 't', step: 'verified' },
    api,
  });
}

type T = (key: MessageKey, values?: Record<string, string | number>) => string;

async function expectPackage(t: T, name: string) {
  const aside = within(
    await screen.findByRole('complementary', { name: t('admin.payments.detail.a11y') }),
  );
  const sessions = t('admin.common.sessions', { count: 8 });
  expect(
    await aside.findByText(
      t('admin.payments.detail.subtitle', {
        student: 'Huda Samir',
        package: name,
        sessions,
        teacher: 'المعلمة سارة',
      }),
    ),
  ).toBeTruthy();
  expect(
    aside.getByText(t('admin.payments.detail.enrollment', { package: name, sessions })),
  ).toBeTruthy();
  expect(aside.queryByText(TAJWEED.nameAr, { exact: false })).toBeNull();
  expect(aside.queryByText(TAJWEED.nameEn, { exact: false })).toBeNull();
}

describe('the order’s package line (003:T135)', () => {
  it('names a recitation package by its track, in both languages', async () => {
    await inBothLocales(
      () => open({ track: 'recitation' }),
      async (t) => expectPackage(t, t('admin.payments.detail.packageName.recitation')),
    );
  });

  it('names an ijazah-track package «إجازة برواية …» by its riwaya of the list, in both languages', async () => {
    await inBothLocales(
      () => open({ track: 'ijazah_track', riwaya: WARSH }),
      async (t, locale) =>
        expectPackage(
          t,
          t('admin.payments.detail.packageName.riwaya', {
            riwaya: locale === 'ar' ? WARSH.nameAr : WARSH.nameEn,
          }),
        ),
    );
  });

  it('names an ijazah-track package with no riwaya of the list by its track', async () => {
    const ar: T = (key, values) => translate('ar', key, values);
    open({ track: 'ijazah_track' });
    await expectPackage(ar, ar('admin.payments.detail.packageName.ijazahTrack'));
  });
});
