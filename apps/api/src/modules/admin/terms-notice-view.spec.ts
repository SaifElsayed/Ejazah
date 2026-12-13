// R1 T205 as amended (the reviewer's refinements (2) and «the cap's reach», 2026-12-13): the settings
// page shows, by `terms_version`, the count mailed, the count still to mail and the next run, and warns
// when the count still to mail is above the cap × the days left (cap × days = the most accounts
// mailed before the effective day). No next run while the mail is switched off. A notice whose
// settings cannot be read is left out of the page (null), never a number in their place.
import { describe, expect, it } from 'vitest';

import { settingsOf } from './__fixtures__/admin.js';
import { termsNoticeViewOf } from './terms-notice-view.js';

const TX = { tx: 'admin' } as never;
const CHANGED = new Date('2026-12-13T09:30:00.000Z');
const VALUES = {
  terms_version: '2026-12',
  terms_notice_days: 14,
  terms_notice_mail_enabled: 1,
  terms_notice_mail_daily_cap: 50,
};

function view({
  values = {},
  outlook = { mailed: 120, toMail: 300, daysLeft: 9 },
}: {
  readonly values?: Record<string, unknown>;
  readonly outlook?: { mailed: number; toMail: number; daysLeft: number };
} = {}) {
  const asked: unknown[] = [];
  const reader = settingsOf({ ...VALUES, ...values });
  const settings = { read: reader.read, changedAt: async () => CHANGED };
  return {
    asked,
    answer: termsNoticeViewOf(TX, {
      settings,
      outlook: async (tx, question) => {
        asked.push([tx, question]);
        return { ...outlook, nextRunAt: new Date('2026-12-13T10:20:00.000Z') };
      },
    }),
  };
}

describe('the Terms notice on the settings page (R1 T205 as amended)', () => {
  it('answers the version, when it takes effect, the counts, the cap and the next run', async () => {
    const { answer, asked } = view();
    await expect(answer).resolves.toEqual({
      version: '2026-12',
      effectiveOn: '2026-12-27T09:30:00Z',
      mailed: 120,
      toMail: 300,
      dailyCap: 50,
      daysLeft: 9,
      nextRunAt: '2026-12-13T10:20:00.000Z',
      capWarning: false,
    });
    expect(asked).toEqual([
      [TX, { version: '2026-12', effectiveOn: '2026-12-27T09:30:00Z', schedule: '20 * * * *' }],
    ]);
  });

  it('warns when the count still to mail is above the cap × the days left, and not at it', async () => {
    await expect(
      view({ outlook: { mailed: 0, toMail: 451, daysLeft: 9 } }).answer,
    ).resolves.toMatchObject({ capWarning: true });
    await expect(
      view({ outlook: { mailed: 0, toMail: 450, daysLeft: 9 } }).answer,
    ).resolves.toMatchObject({ capWarning: false });
  });

  it('answers no next run while the mail is switched off', async () => {
    await expect(view({ values: { terms_notice_mail_enabled: 0 } }).answer).resolves.toMatchObject({
      nextRunAt: null,
    });
  });

  it('leaves the notice out when one of its settings cannot be read', async () => {
    const { terms_notice_days: _days, ...without } = VALUES;
    const reader = settingsOf(without);
    await expect(
      termsNoticeViewOf(TX, {
        settings: { read: reader.read, changedAt: async () => CHANGED },
        outlook: async () => {
          throw new Error('not reached');
        },
      }),
    ).resolves.toBeNull();
  });
});
