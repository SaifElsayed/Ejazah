// 006:T065 (FR-813, FR-817): the record of what an order brought in pounds, and its correction, in the
// audit page: the two actions by name in both languages, never the stored code, and their fields: the
// order, the figure in pounds and the figure a correction replaced.
import { piasters } from '@ijazah/money';
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { formatPounds } from '../../lib/format';
import { inBothLocales, query, renderApp } from '../../test/app-harness';
import { actionText } from './actions';

afterEach(() => setLocale('ar'));

const ADMIN = '0193a6f0-0000-7000-8000-0000000000f1';
const PAYMENT = '0193a6f0-0000-7000-8000-0000000000f2';

describe('006:T065 the pounds an order brought, in the audit log', () => {
  it.each([
    [
      'payment.received_recorded',
      'تسجيل ما وصل بالجنيه لطلب',
      'Record the pounds an order brought',
    ],
    [
      'payment.received_corrected',
      'تصحيح ما وصل بالجنيه لطلب',
      'Correct the pounds an order brought',
    ],
  ])('%s reads «%s» and "%s"', (action, arText, enText) => {
    expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(arText);
    expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(enText);
  });

  it('a correction names its order and both figures in pounds', async () => {
    const row = {
      entryId: '0193a6f0-0000-7000-8000-0000000000e1',
      occurredAt: '2026-12-16T09:00:00.000Z',
      adminName: 'سارة عادل',
      action: 'payment.received_corrected',
      targetLabel: PAYMENT,
      targetType: 'payment',
      targetId: PAYMENT,
    };
    const api = {
      audit: { list: query(), get: query() },
      home: { summary: query() },
      auth: { me: query() },
    };
    api.audit.list.query.mockResolvedValue({ rows: [row], total: 1, pageSize: 25 });
    api.audit.get.query.mockResolvedValue({
      ...row,
      after: { paymentId: PAYMENT, received_piasters: 62_006, previous_piasters: 69_814 },
    });
    api.home.summary.query.mockRejectedValue(new Error('not asked here'));
    api.auth.me.query.mockResolvedValue({ adminId: ADMIN, displayName: 'سارة', email: 'a@b.c' });
    await inBothLocales(
      () => renderApp({ at: '/audit', session: { token: 't', step: 'verified' }, api }),
      async (t, locale) => {
        const named = await screen.findAllByText(actionText(row.action, t));
        fireEvent.click(named.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
        const entry = within(
          await screen.findByRole('complementary', { name: t('admin.audit.a11y.detail') }),
        );
        for (const label of ['paymentId', 'received', 'previousReceived'] as const)
          // The order is named twice: as what the act was done to, and as its own field.
          expect(await entry.findAllByText(t(`admin.audit.fields.${label}`))).not.toHaveLength(0);
        expect(entry.getByText(formatPounds(piasters(62_006), locale))).toBeTruthy();
        expect(entry.getByText(formatPounds(piasters(69_814), locale))).toBeTruthy();
      },
    );
  });
});
