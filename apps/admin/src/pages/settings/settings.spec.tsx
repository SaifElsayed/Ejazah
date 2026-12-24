// 005:T024 (B49; FR-624; R-410; the note under T024, Q-S1 (a)): the settings page through the router,
// in both languages. Every key `settings.list` answers, under its group's heading, the groups in the
// contract's order and the keys in the list's: each row its label, its value with its unit (a list
// item by item, a rate limit as «N per S s», a key no row holds as not set), its default drawn as a
// value is, between the value and the bounds (B49's Q-A1 (a)), its bounds and its SRS
// row; 002:T220: when a change applies beside the value, and what it reaches. The page
// leads to `/settings/admins`. A change: the new value in the setting's shape, the mandatory reason,
// trimmed, and a key, sent once; the dialog says when the change applies; the list is read again. Each
// refusal in its own words, and a warning asks for a check before the same change is sent again (T220).
import { piasters } from '@ijazah/money';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  formattingTag,
  type MessageKey,
  type MessageValues,
  setLocale,
  translate,
} from '../../i18n';
import arCatalogue from '../../i18n/ar.json';
import enCatalogue from '../../i18n/en.json';
import { formatPounds } from '../../lib/format';
import { actionText } from '../audit/actions';
import { STEP_KEYS as STEP_NAMES } from '../programmes/FreeOfferDialogs';
import {
  currentPath,
  inBothLocales,
  mutation,
  query,
  refusal,
  renderApp,
  type Translate,
} from '../../test/app-harness';
import { APPLIES } from './applies';
import { MULTIPLE_TIMES_SWITCH, TIME_CHANGE_SWITCHES } from './TopSwitches';
import { valueText } from './words';

afterEach(() => setLocale('ar'));

const ar: Translate = (key, values) => translate('ar', key, values);

const ADMIN = '0193a6f0-0000-7000-8000-000000000099';

const from = (min: number, max: number | null = null) => ({ min, minExclusive: false, max });

const signedInDefault = {
  key: 'rate_limit_signed_in_default',
  value: { limit: 150, window_seconds: 60 },
  default: { limit: 150, window_seconds: 60 },
  bounds: { shape: 'rate_limit', limit: from(1, 200), windowSeconds: from(1) },
  unit: 'rate_limit',
  group: 'rateLimits',
  srsRow: 'Signed-in default rate limit (per signed-in User or Administrator, per window)',
} as const;
const attendance = {
  key: 'attendance_threshold_pct',
  value: 80,
  default: 70,
  bounds: { shape: 'number', value: { min: 0, minExclusive: true, max: 100 } },
  unit: 'percent',
  group: 'sessions',
  srsRow: 'Attendance threshold (%)',
} as const;
const reminders = {
  key: 'reminder_offsets_minutes',
  value: [1440, 15],
  default: [1440, 15],
  bounds: { shape: 'list', each: from(1) },
  unit: 'minutes',
  group: 'notifications',
  srsRow: 'Session reminder offsets',
} as const;
const holdTtl = {
  key: 'slot_hold_ttl_minutes',
  value: 10,
  default: 10,
  bounds: { shape: 'number', value: from(1) },
  unit: 'minutes',
  group: 'booking',
  srsRow: 'Slot-hold and gateway-order TTL at checkout (minutes); the hold adds the grace below',
} as const;
const terms = {
  key: 'terms_version',
  value: '2026-10',
  default: '2026-10',
  bounds: { shape: 'text' },
  unit: 'version',
  group: 'general',
  srsRow: 'Terms of service version in force',
} as const;
const otpAttempts = {
  key: 'otp_max_attempts',
  value: null,
  default: 5,
  bounds: { shape: 'number', value: from(1) },
  unit: 'count',
  group: 'accounts',
  srsRow: 'One-time code attempts before it is void (count)',
} as const;
const lockout = {
  key: 'admin_lockout_minutes',
  value: 15,
  default: 15,
  bounds: { shape: 'number', value: from(1) },
  unit: 'minutes',
  group: 'admin',
  srsRow: 'Admin lockout duration (minutes)',
} as const;
const settingsChange = {
  key: 'rate_limit_settings_update',
  value: { limit: 10, window_seconds: 60 },
  default: { limit: 10, window_seconds: 60 },
  bounds: { shape: 'rate_limit', limit: from(1), windowSeconds: from(1) },
  unit: 'rate_limit',
  group: 'rateLimits',
  srsRow: 'Settings change rate limit (per Administrator, per window)',
} as const;

/** The list as the server answers it, its groups out of the page's order on purpose. */
const ITEMS = [
  signedInDefault,
  attendance,
  reminders,
  holdTtl,
  terms,
  otpAttempts,
  lockout,
  settingsChange,
];

function fakeApi() {
  const api = {
    settings: { list: query(), update: mutation() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.settings.list.query.mockResolvedValue({ items: ITEMS });
  api.settings.update.mutate.mockImplementation(async (input) => {
    const { key, value } = input as { key: string; value: unknown };
    return { key, value };
  });
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: ADMIN, displayName: 'سارة عادل', email: 'a@b.c' });
  return api;
}

const verified = { token: 't', step: 'verified' } as const;

function open(api = fakeApi()) {
  return { ...renderApp({ at: '/settings', session: verified, api }), api };
}

const labelOf = (key: string) => `admin.settings.keys.${key}` as MessageKey;
const groupOf = (group: string) => `admin.settings.groups.${group}` as MessageKey;

/** The row whose first cell is `label` (a label may also be an SRS row's words, in English). */
function rowIn(container: Pick<typeof screen, 'getAllByRole'>, label: string) {
  const row = container
    .getAllByRole('row')
    .find((each) => each.querySelector('td')?.textContent === label);
  if (row === undefined) throw new Error(`no row labelled ${label}`);
  return within(row);
}

/** The cell of the row labelled `label` under the column headed `header`. */
function cellIn(container: Pick<typeof screen, 'getAllByRole'>, label: string, header: string) {
  const column = container
    .getAllByRole('columnheader')
    .findIndex((each) => each.textContent === header);
  if (column < 0) throw new Error(`no column headed ${header}`);
  const row = container
    .getAllByRole('row')
    .find((each) => each.querySelector('td')?.textContent === label);
  const cell = row?.querySelectorAll('td')[column];
  if (cell === undefined) throw new Error(`no cell of ${label} under ${header}`);
  return cell;
}

/** The row of `setting`, found by its label. */
async function rowOf(setting: { readonly key: string }, t: Translate = ar) {
  await screen.findAllByText(t(labelOf(setting.key)));
  return rowIn(screen, t(labelOf(setting.key)));
}

async function changeDialog(setting: { readonly key: string }) {
  const row = await rowOf(setting);
  fireEvent.click(
    row.getByRole('button', {
      name: ar('admin.settings.changeA11y', { setting: ar(labelOf(setting.key)) }),
    }),
  );
  return within(await screen.findByRole('dialog'));
}

function write(dialog: ReturnType<typeof within>, label: MessageKey, value: string) {
  fireEvent.change(dialog.getByLabelText(ar(label)), { target: { value } });
}

const confirmOf = (dialog: ReturnType<typeof within>, t: Translate = ar) =>
  dialog.getByRole('button', { name: t('admin.dialogs.confirm.changeSetting.confirm') });

const nextOf = (dialog: ReturnType<typeof within>, t: Translate = ar) =>
  dialog.getByRole('button', { name: t('admin.freeOffers.dialog.next') });

/** 006:T038: the typed word's field, the word in the panel's language. */
const wordField = (dialog: ReturnType<typeof within>, t: Translate = ar) =>
  dialog.getByLabelText(
    t('admin.freeOffers.dialog.wordLabel', { word: t('admin.settings.change') }),
  ) as HTMLInputElement;

/** 006:T038 (DEC-126): from the confirm, through the typed word, to what happens. */
function throughWord(dialog: ReturnType<typeof within>, t: Translate = ar) {
  fireEvent.click(nextOf(dialog, t));
  fireEvent.change(wordField(dialog, t), { target: { value: t('admin.settings.change') } });
  fireEvent.click(nextOf(dialog, t));
}

/** 002:T220: the dialog's line on when a change of `key` applies. */
const appliesLine = (t: Translate, key: string) =>
  t('admin.settings.applies.line', {
    when: t(`admin.settings.applies.${APPLIES[key]?.when ?? 'now'}`),
  });

describe('the settings page (FR-624)', () => {
  it('lists every key under its group, the groups in order: its label, value with unit, default, bounds and SRS row, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        await screen.findByText(t(labelOf(attendance.key)));
        expect(
          screen.getByRole('heading', { level: 1, name: t('admin.settings.title') }),
        ).toBeTruthy();
        expect(
          screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent),
        ).toEqual(
          [
            'booking',
            'sessions',
            'notifications',
            'general',
            'accounts',
            'admin',
            'rateLimits',
          ].map((group) => t(groupOf(group))),
        );
        // 002:T291: 1,440 minutes are a day, 60 seconds a minute.
        const dayAndQuarter = new Intl.ListFormat(formattingTag(locale), {
          type: 'unit',
          style: 'short',
        }).format([
          t('admin.settings.units.days', { value: 1 }),
          t('admin.settings.units.minutes', { value: 15 }),
        ]);
        const minute = t('admin.settings.units.minutes', { value: 1 });
        const rateLimit = t('admin.settings.value.rateLimit', { limit: 150, window: minute });
        // [setting, value, default (B49's Q-A1 (a): drawn as a value is), bounds]
        const expected = [
          [
            holdTtl,
            t('admin.settings.units.minutes', { value: 10 }),
            t('admin.settings.units.minutes', { value: 10 }),
            t('admin.settings.bounds.atLeast', { min: minute }),
          ],
          [
            attendance,
            t('admin.settings.units.percent', { value: 80 }),
            t('admin.settings.units.percent', { value: 70 }),
            t('admin.settings.bounds.aboveUpTo', { min: 0, max: 100 }),
          ],
          [
            reminders,
            dayAndQuarter,
            dayAndQuarter,
            t('admin.settings.bounds.each', {
              bound: t('admin.settings.bounds.atLeast', { min: minute }),
            }),
          ],
          [terms, '2026-10', '2026-10', t('admin.settings.bounds.none')],
          [
            otpAttempts,
            t('admin.settings.value.missing'),
            t('admin.settings.units.count', { value: 5 }),
            t('admin.settings.bounds.atLeast', { min: 1 }),
          ],
          [
            lockout,
            t('admin.settings.units.minutes', { value: 15 }),
            t('admin.settings.units.minutes', { value: 15 }),
            t('admin.settings.bounds.atLeast', { min: minute }),
          ],
          [
            signedInDefault,
            rateLimit,
            rateLimit,
            t('admin.settings.bounds.rateLimit', {
              limit: t('admin.settings.bounds.between', { min: 1, max: 200 }),
              window: t('admin.settings.bounds.atLeast', { min: 1 }),
            }),
          ],
        ] as const;
        for (const [setting, value, fallback, bounds] of expected) {
          const region = within(screen.getByRole('region', { name: t(groupOf(setting.group)) }));
          const label = t(labelOf(setting.key));
          const cell = (header: MessageKey) => cellIn(region, label, t(header));
          expect(within(cell('admin.settings.columns.value')).getByText(value)).toBeTruthy();
          expect(cell('admin.settings.columns.default').textContent).toBe(fallback);
          expect(cell('admin.settings.columns.bounds').textContent).toBe(bounds);
          expect(cell('admin.settings.columns.srsRow').textContent).toBe(setting.srsRow);
        }
        // The default stands between the value and the bounds.
        expect(
          within(screen.getByRole('region', { name: t(groupOf('sessions')) }))
            .getAllByRole('columnheader')
            .map((header) => header.textContent),
        ).toEqual(
          (['setting', 'value', 'applies', 'default', 'bounds', 'srsRow', 'action'] as const).map(
            (column) => t(`admin.settings.columns.${column}` as MessageKey),
          ),
        );
        const limits = within(screen.getByRole('region', { name: t(groupOf('rateLimits')) }));
        const order = limits
          .getAllByRole('row')
          .slice(1)
          .map((row) => row.querySelector('td')?.textContent);
        expect(order).toEqual([t(labelOf(signedInDefault.key)), t(labelOf(settingsChange.key))]);
      },
    );
  });

  it('says when a change of each setting applies, and what it reaches, in both languages (002:T220)', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        await screen.findByText(t(labelOf(attendance.key)));
        const expected = [
          [attendance, 'now', 'settled'],
          [reminders, 'now', 'running'],
          [holdTtl, 'now', 'newOnly'],
          [terms, 'textFirst', 'terms'],
          [otpAttempts, 'now', null],
          [signedInDefault, 'now', 'minute'],
        ] as const;
        for (const [setting, when, note] of expected) {
          const region = within(screen.getByRole('region', { name: t(groupOf(setting.group)) }));
          const cell = within(
            cellIn(region, t(labelOf(setting.key)), t('admin.settings.columns.applies')),
          );
          expect(cell.getByText(t(`admin.settings.applies.${when}`))).toBeTruthy();
          if (note === null) continue;
          expect(cell.getByText(t(`admin.settings.applies.notes.${note}`))).toBeTruthy();
        }
      },
    );
  });

  // 006:T074: the app writes the server's `minTeachers`, so the fewest teachers for the average apply
  // at once, with no note.
  it('says the fewest teachers for the average apply «فورًا», with no note (006:T074)', async () => {
    const averageMin = {
      key: 'price_average_min_teachers',
      value: null,
      default: 3,
      bounds: { shape: 'number', value: from(2, 100) },
      unit: 'count',
      group: 'booking',
      srsRow: 'Average price minimum teachers',
    } as const;
    const api = fakeApi();
    api.settings.list.query.mockResolvedValue({ items: [...ITEMS, averageMin] });
    open(api);
    await screen.findByText(ar(labelOf(averageMin.key)));
    const region = within(screen.getByRole('region', { name: ar(groupOf(averageMin.group)) }));
    const cell = cellIn(region, ar(labelOf(averageMin.key)), ar('admin.settings.columns.applies'));
    expect(cell.textContent).toBe(ar('admin.settings.applies.now'));
  });

  it("leads to the administrators' page", async () => {
    open();
    const link = await screen.findByRole('link', { name: ar('admin.admins.title') });
    expect(link.getAttribute('href')).toBe('/settings/admins');
    fireEvent.click(link);
    expect(currentPath()).toBe('/settings/admins');
  });

  it('says the list could not be read, and reads it again on retry', async () => {
    const api = fakeApi();
    api.settings.list.query.mockRejectedValueOnce(refusal('INTERNAL'));
    open(api);
    expect(
      await screen.findByText(
        ar('admin.common.loadError.title', { page: ar('admin.settings.title') }),
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: ar('admin.common.action.retry') }));
    expect(await screen.findByText(ar(labelOf(attendance.key)))).toBeTruthy();
  });
});

describe('a change (FR-624: a reason, audited before and after)', () => {
  it.each([
    [holdTtl, [['admin.dialogs.confirm.changeSetting.valueLabel', '12']], 12],
    [reminders, [['admin.dialogs.confirm.changeSetting.valueLabel', '1440، 30']], [1440, 30]],
    [
      settingsChange,
      [
        ['admin.dialogs.confirm.changeSetting.limitLabel', '20'],
        ['admin.dialogs.confirm.changeSetting.windowLabel', '120'],
      ],
      { limit: 20, window_seconds: 120 },
    ],
    [terms, [['admin.dialogs.confirm.changeSetting.valueLabel', ' 2026-12 ']], '2026-12'],
  ] as const)(
    '%# sends the value in its shape, the trimmed reason and a key, once; the list is read again',
    async (setting, fields, value) => {
      const { api } = open();
      const dialog = await changeDialog(setting);
      for (const [label, text] of fields) write(dialog, label, text);
      throughWord(dialog);
      expect(dialog.getByText(appliesLine(ar, setting.key))).toBeTruthy();
      write(dialog, 'admin.settings.reasonLabel', '  تعديل بعد المراجعة  ');
      fireEvent.click(confirmOf(dialog));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.settings.update.mutate).toHaveBeenCalledTimes(1);
      expect(api.settings.update.mutate).toHaveBeenCalledWith({
        key: setting.key,
        value,
        reason: 'تعديل بعد المراجعة',
        idempotencyKey: expect.any(String),
        confirmation: 'تغيير',
      });
      await waitFor(() => expect(api.settings.list.query).toHaveBeenCalledTimes(2));
    },
  );

  it('says the signed-in default applies within 60 s, not at once', async () => {
    open();
    const dialog = await changeDialog(signedInDefault);
    throughWord(dialog);
    expect(dialog.getByText(ar('admin.settings.applies.notes.minute'))).toBeTruthy();
  });

  it('opens on the value now, and holds the confirm until a reason is written', async () => {
    const { api } = open();
    const dialog = await changeDialog(holdTtl);
    expect(
      (
        dialog.getByLabelText(
          ar('admin.dialogs.confirm.changeSetting.valueLabel'),
        ) as HTMLInputElement
      ).value,
    ).toBe('10');
    write(dialog, 'admin.dialogs.confirm.changeSetting.valueLabel', '12');
    throughWord(dialog);
    expect(confirmOf(dialog).hasAttribute('disabled')).toBe(true);
    write(dialog, 'admin.settings.reasonLabel', '   ');
    expect(confirmOf(dialog).hasAttribute('disabled')).toBe(true);
    fireEvent.click(confirmOf(dialog));
    expect(api.settings.update.mutate).not.toHaveBeenCalled();
  });

  it.each([
    [
      'out_of_bounds',
      refusal('VALIDATION_FAILED', [{ path: 'value', code: 'out_of_bounds' }]),
      ar('admin.settings.refused.outOfBounds', {
        bounds: ar('admin.settings.bounds.atLeast', {
          min: ar('admin.settings.units.minutes', { value: 1 }),
        }),
      }),
    ],
    [
      'invalid',
      refusal('VALIDATION_FAILED', [{ path: 'value', code: 'invalid' }]),
      ar('admin.settings.refused.invalid'),
    ],
    [
      'unknown',
      refusal('VALIDATION_FAILED', [{ path: 'key', code: 'unknown' }]),
      ar('admin.settings.refused.unknown'),
    ],
    [
      'the limit',
      refusal('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '61' }]),
      ar('admin.common.rateLimitedIn', { count: 2 }),
    ],
    ['a reused key', refusal('CONFLICT'), ar('admin.shared.keyReused')],
  ] as const)('says a refused change (%s) in its own words', async (_, error, words) => {
    const api = fakeApi();
    api.settings.update.mutate.mockRejectedValueOnce(error);
    open(api);
    const dialog = await changeDialog(holdTtl);
    write(dialog, 'admin.dialogs.confirm.changeSetting.valueLabel', '0');
    throughWord(dialog);
    write(dialog, 'admin.settings.reasonLabel', 'تعديل');
    fireEvent.click(confirmOf(dialog));
    expect(await dialog.findByText(words)).toBeTruthy();
  });
});

// 002:T220 (the owner's decision 20 of 2026-12-16): the server judges a change against the settings it
// binds. A contradiction is said with the other setting and its value; a warning is read and ticked, and
// the same change goes again with its code; the three settings a published text or an old phone depends
// on ask from the last step's opening.
const number = (key: string, value: number, unit: string, group: string, min = 1) => ({
  key,
  value,
  default: value,
  bounds: { shape: 'number', value: from(min) },
  unit,
  group,
  srsRow: `${key} row`,
});
const joinWindow = number('join_window_minutes', 10, 'minutes', 'sessions');
const codeLife = number('otp_code_ttl_minutes', 10, 'minutes', 'accounts');
const codeWait = number('otp_resend_wait_seconds', 120, 'seconds', 'accounts');
const notice = number('postponement_notice_hours', 12, 'hours', 'sessions');
const renewEarly = number('programme_renew_early_days', 3, 'days', 'booking', 0);
const appBuild = number('min_app_build', 21, 'count', 'general', 0);
const grace = number('account_deletion_grace_days', 30, 'days', 'accounts');
const chatDays = number('chat_retention_days', 30, 'days', 'general', 0);

describe('settings that contradict each other (002:T220)', () => {
  function withPairs() {
    const api = fakeApi();
    api.settings.list.query.mockResolvedValue({
      items: [
        ...ITEMS,
        ...[joinWindow, codeLife, codeWait, notice, renewEarly, appBuild, grace, chatDays],
      ],
    });
    return api;
  }

  const contradiction = (path: 'value' | 'acceptedWarnings', ...codes: string[]) =>
    refusal(
      'CONFLICT',
      codes.map((code) => ({ path, code })),
    );

  /** Opens `setting`'s change, types `value`, and goes to the last step with a reason. */
  async function toLastStep(setting: { readonly key: string }, value: string) {
    const dialog = await changeDialog(setting);
    write(dialog, 'admin.dialogs.confirm.changeSetting.valueLabel', value);
    throughWord(dialog);
    write(dialog, 'admin.settings.reasonLabel', 'تعديل');
    return dialog;
  }

  const check = (dialog: ReturnType<typeof within>, name: string) =>
    dialog.getByRole('checkbox', { name });

  it('says a refused value with the other setting and its value now', async () => {
    const api = withPairs();
    api.settings.update.mutate.mockRejectedValueOnce(
      contradiction('value', 'pair_join_window_attendance'),
    );
    open(api);
    const dialog = await toLastStep(joinWindow, '11');
    fireEvent.click(confirmOf(dialog));
    expect(
      await dialog.findByText(
        ar('admin.settings.refused.pair', {
          why: ar('admin.settings.pairs.pair_join_window_attendance'),
          other: ar(labelOf('attendance_threshold_pct')),
          value: ar('admin.settings.units.percent', { value: 80 }),
        }),
      ),
    ).toBeTruthy();
    expect(dialog.queryByRole('checkbox')).toBeNull();
  });

  it('says a value refused against a fixed number without another setting', async () => {
    const api = withPairs();
    api.settings.update.mutate.mockRejectedValueOnce(
      contradiction('value', 'pair_postponement_week'),
    );
    open(api);
    const dialog = await toLastStep(notice, '168');
    fireEvent.click(confirmOf(dialog));
    expect(
      await dialog.findByText(
        ar('admin.settings.refused.single', {
          why: ar('admin.settings.pairs.pair_postponement_week'),
        }),
      ),
    ).toBeTruthy();
  });

  it.each([
    [
      codeLife,
      '1',
      'warn_code_wait',
      ar('admin.settings.warning.pair', {
        why: ar('admin.settings.pairs.warn_code_wait'),
        other: ar(labelOf(codeWait.key)),
        value: ar('admin.settings.units.minutes', { value: 2 }),
      }),
    ],
    [
      renewEarly,
      '28',
      'warn_renew_whole_month',
      ar('admin.settings.warning.single', {
        why: ar('admin.settings.pairs.warn_renew_whole_month'),
      }),
    ],
  ] as const)(
    '%# shows a warning, holds the change until it is ticked, then sends the same change with its code',
    async (setting, value, code, words) => {
      const api = withPairs();
      api.settings.update.mutate.mockRejectedValueOnce(contradiction('acceptedWarnings', code));
      open(api);
      const dialog = await toLastStep(setting, value);
      expect(dialog.queryByRole('checkbox')).toBeNull();
      fireEvent.click(confirmOf(dialog));
      expect(await dialog.findByText(words)).toBeTruthy();
      expect(confirmOf(dialog).hasAttribute('disabled')).toBe(true);
      fireEvent.click(check(dialog, ar('admin.settings.warning.accept')));
      fireEvent.click(confirmOf(dialog));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      const [first, second] = api.settings.update.mutate.mock.calls.map(([input]) => input);
      expect(first).not.toHaveProperty('acceptedWarnings');
      expect(second).toEqual({ ...(first as object), acceptedWarnings: [code] });
    },
  );

  it('forgets a warning once another value is typed', async () => {
    const api = withPairs();
    api.settings.update.mutate.mockRejectedValueOnce(
      contradiction('acceptedWarnings', 'warn_code_wait'),
    );
    open(api);
    const dialog = await toLastStep(codeLife, '1');
    fireEvent.click(confirmOf(dialog));
    fireEvent.click(
      await dialog.findByRole('checkbox', { name: ar('admin.settings.warning.accept') }),
    );
    const back = () =>
      fireEvent.click(dialog.getByRole('button', { name: ar('admin.freeOffers.dialog.back') }));
    back();
    back();
    write(dialog, 'admin.dialogs.confirm.changeSetting.valueLabel', '5');
    throughWord(dialog);
    expect(dialog.queryByRole('checkbox')).toBeNull();
    fireEvent.click(confirmOf(dialog));
    await waitFor(() => expect(api.settings.update.mutate).toHaveBeenCalledTimes(2));
    expect(api.settings.update.mutate.mock.calls[1]?.[0]).not.toHaveProperty('acceptedWarnings');
  });

  it.each([
    [
      appBuild,
      '22',
      'min_app_build_raise',
      ar('admin.settings.warning.minAppBuild', { build: '22' }),
      ar('admin.settings.warning.minAppBuildAccept', { build: '22' }),
    ],
    [
      grace,
      '14',
      'deletion_grace_policy',
      ar('admin.settings.warning.deletionGrace'),
      ar('admin.settings.warning.deletionGraceAccept'),
    ],
    [
      chatDays,
      '60',
      'chat_retention_policy',
      ar('admin.settings.warning.chatRetention'),
      ar('admin.settings.warning.chatRetentionAccept'),
    ],
  ] as const)(
    '%# asks its confirmation before anything is sent, and sends it once with the code',
    async (setting, value, code, words, accept) => {
      const api = withPairs();
      open(api);
      const dialog = await toLastStep(setting, value);
      expect(dialog.getByText(words)).toBeTruthy();
      expect(confirmOf(dialog).hasAttribute('disabled')).toBe(true);
      fireEvent.click(check(dialog, accept));
      fireEvent.click(confirmOf(dialog));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(api.settings.update.mutate).toHaveBeenCalledTimes(1);
      expect(api.settings.update.mutate).toHaveBeenCalledWith(
        expect.objectContaining({ key: setting.key, acceptedWarnings: [code] }),
      );
    },
  );

  it('asks nothing when the build floor is lowered', async () => {
    const { api } = open(withPairs());
    const dialog = await toLastStep(appBuild, '20');
    expect(dialog.queryByRole('checkbox')).toBeNull();
    fireEvent.click(confirmOf(dialog));
    await waitFor(() => expect(api.settings.update.mutate).toHaveBeenCalledTimes(1));
  });
});

// 006:T002 (research R-515; the note under T002, Q-6, the owner's «تظهر جنيه فقط»): an amount in EGP
// (the instalment fee's base since 006:T054, the assessment's fee before it) is stored in whole piasters and shown and typed in
// pounds only, at most two decimals, through the panel's one amount format
// (`formatPounds`), never as piasters and never with a «قرش» word.
const instalmentBase = {
  key: 'instalment_base_piasters',
  value: 15_000,
  default: 0,
  bounds: { shape: 'number', value: from(0) },
  unit: 'piasters',
  group: 'booking',
  srsRow: 'Instalment fee: the base amount (EGP, per month, before the factor; 0 = no fee)',
} as const;

function withFee() {
  const api = fakeApi();
  api.settings.list.query.mockResolvedValue({ items: [...ITEMS, instalmentBase] });
  return open(api);
}

describe('an amount in EGP, in pounds (006:T002, Q-6)', () => {
  it('shows the fee and its default in pounds, in both languages', async () => {
    await inBothLocales(withFee, async (t, locale) => {
      const label = t(labelOf(instalmentBase.key));
      await screen.findByText(label);
      const region = within(screen.getByRole('region', { name: t(groupOf('booking')) }));
      const cell = (header: MessageKey) => cellIn(region, label, t(header));
      const pounds = (amount: number) =>
        t('admin.settings.units.piasters', { value: formatPounds(piasters(amount), locale) });
      expect(within(cell('admin.settings.columns.value')).getByText(pounds(15_000))).toBeTruthy();
      expect(cell('admin.settings.columns.default').textContent).toBe(pounds(0));
    });
  });

  it('never names a piaster', async () => {
    withFee();
    const label = ar(labelOf(instalmentBase.key));
    await screen.findByText(label);
    const row = rowIn(screen, label);
    expect(row.queryByText(/15000|15,000|قرش|piaster/i)).toBeNull();
  });
});

describe('an amount in EGP typed in pounds (006:T002, Q-6, Q-B1 (a))', () => {
  it('states its bound in pounds', async () => {
    withFee();
    const label = ar(labelOf(instalmentBase.key));
    await screen.findByText(label);
    const region = within(screen.getByRole('region', { name: ar(groupOf('booking')) }));
    expect(cellIn(region, label, ar('admin.settings.columns.bounds')).textContent).toBe(
      ar('admin.settings.bounds.atLeast', { min: formatPounds(piasters(0), 'ar') }),
    );
  });

  it('opens the change on the fee in pounds', async () => {
    withFee();
    const dialog = await changeDialog(instalmentBase);
    expect(
      (
        dialog.getByLabelText(
          ar('admin.dialogs.confirm.changeSetting.valueLabel'),
        ) as HTMLInputElement
      ).value,
    ).toBe('150');
  });

  it.each([
    ['200', 20_000],
    ['150.5', 15_050],
    ['٢٠٠', 20_000],
    ['0', 0],
  ] as const)('stores «%s» typed as %i piasters', async (typed, stored) => {
    const { api } = withFee();
    const dialog = await changeDialog(instalmentBase);
    write(dialog, 'admin.dialogs.confirm.changeSetting.valueLabel', typed);
    throughWord(dialog);
    write(dialog, 'admin.settings.reasonLabel', 'تحديد رسوم الاختبار');
    fireEvent.click(confirmOf(dialog));
    await waitFor(() => expect(api.settings.update.mutate).toHaveBeenCalledTimes(1));
    expect(api.settings.update.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ key: instalmentBase.key, value: stored }),
    );
  });

  it('refuses «150.555»: no value, the next step stays off, nothing sent', async () => {
    const { api } = withFee();
    const dialog = await changeDialog(instalmentBase);
    write(dialog, 'admin.dialogs.confirm.changeSetting.valueLabel', '150.555');
    expect(nextOf(dialog).hasAttribute('disabled')).toBe(true);
    fireEvent.click(nextOf(dialog));
    expect(dialog.queryByLabelText(ar('admin.settings.reasonLabel'))).toBeNull();
    expect(api.settings.update.mutate).not.toHaveBeenCalled();
  });
});

// 006:T054 (SRS DEC-148): the assessment's fee is stored in whole US cents and shown, bounded and
// typed in dollars, at most two decimals, never as cents.
const assessmentFee = {
  key: 'assessment_price_usd_cents',
  value: 500,
  default: 0,
  bounds: { shape: 'number', value: from(0) },
  unit: 'usd_cents',
  group: 'booking',
  srsRow: "Programme: the assessment's fee, ijazah track (US cents; replaces the EGP row above)",
} as const;

function withDollarFee() {
  const api = fakeApi();
  api.settings.list.query.mockResolvedValue({ items: [...ITEMS, assessmentFee] });
  return open(api);
}

describe('the assessment’s fee in dollars (006:T054, DEC-148)', () => {
  it('shows the fee, its default and its bound in dollars, in both languages', async () => {
    await inBothLocales(withDollarFee, async (t) => {
      const label = t(labelOf(assessmentFee.key));
      await screen.findByText(label);
      const region = within(screen.getByRole('region', { name: t(groupOf('booking')) }));
      const cell = (header: MessageKey) => cellIn(region, label, t(header));
      const dollars = (value: string) => t('admin.settings.units.usdCents', { value });
      expect(within(cell('admin.settings.columns.value')).getByText(dollars('5'))).toBeTruthy();
      expect(cell('admin.settings.columns.default').textContent).toBe(dollars('0'));
      expect(cell('admin.settings.columns.bounds').textContent).toBe(
        t('admin.settings.bounds.atLeast', { min: dollars('0') }),
      );
    });
  });

  it.each([
    ['7.5', 750],
    ['٥', 500],
    ['0', 0],
  ] as const)('opens on 5 and stores «%s» typed as %i cents', async (typed, stored) => {
    const { api } = withDollarFee();
    const dialog = await changeDialog(assessmentFee);
    const field = dialog.getByLabelText(ar('admin.dialogs.confirm.changeSetting.valueLabel'));
    expect((field as HTMLInputElement).value).toBe('5');
    write(dialog, 'admin.dialogs.confirm.changeSetting.valueLabel', typed);
    throughWord(dialog);
    write(dialog, 'admin.settings.reasonLabel', 'تحديد رسوم التقييم');
    fireEvent.click(confirmOf(dialog));
    await waitFor(() => expect(api.settings.update.mutate).toHaveBeenCalledTimes(1));
    expect(api.settings.update.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ key: assessmentFee.key, value: stored }),
    );
  });

  it('refuses «7.555»: the next step stays off', async () => {
    withDollarFee();
    const dialog = await changeDialog(assessmentFee);
    write(dialog, 'admin.dialogs.confirm.changeSetting.valueLabel', '7.555');
    expect(nextOf(dialog).hasAttribute('disabled')).toBe(true);
  });
});

// 006:T002 (SRS DEC-110; the note under T002, Q-3 (a)(a)): the switch's turn-on wrote its own audit
// entry, `packages.retired_by_switch`, on the switch's key. PR #165 r1, Saif's nit 2: T034 removed the
// retirement and its write, but `audit_logs` is append-only and old rows still carry the action, so
// the audit list keeps naming it by the catalogue's sentence in both languages, never by the code.
describe('the switch’s audit entry by name (006:T002, Q-3)', () => {
  it('packages.retired_by_switch reads its sentence in Arabic and in English', () => {
    const action = 'packages.retired_by_switch';
    expect(actionText(action, (key: MessageKey) => translate('ar', key))).toBe(
      'إيقاف باقات الإجازة القديمة عند تشغيل البرنامج',
    );
    expect(actionText(action, (key: MessageKey) => translate('en', key))).toBe(
      'Deactivate the old ijazah packages when the programme is turned on',
    );
  });
});

// 006:T021 (B-P4's conflict check, Q-7, the owner's design, 2026-11-25: «لكل الزراير»): beside each
// setting's name an «i» button, named for its setting, whose hover hint says «اضغط للشرح»; a press
// opens a dialog titled by the setting's name with its explanation (`admin.settings.explain.<key>`),
// each line a paragraph. `programme_enabled`'s (006:T034, the creation switch) says what it allows,
// what off refuses, what stays, and what on brings back.
const explainOf = (key: string) => `admin.settings.explain.${key}` as MessageKey;

async function explanation(setting: { readonly key: string }, t: Translate = ar) {
  const row = await rowOf(setting, t);
  const button = row.getByRole('button', {
    name: t('admin.settings.explainButton.a11y', { setting: t(labelOf(setting.key)) }),
  });
  fireEvent.click(button);
  const dialog = await screen.findByRole('dialog', { name: t(labelOf(setting.key)) });
  return { button, dialog: within(dialog) };
}

const paragraphsOf = (dialog: ReturnType<typeof within>) =>
  dialog
    .getAllByText((_content: string, element: Element | null) => element?.tagName === 'P')
    .map((paragraph: HTMLElement) => paragraph.textContent);

describe('the «i» beside each setting (006:T021, Q-7)', () => {
  it('puts an «i» beside every setting’s name, its hint on hover, and opens its explanation, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        await screen.findByText(t(labelOf(attendance.key)));
        for (const setting of ITEMS) {
          const { button, dialog } = await explanation(setting, t);
          expect(button.closest('td')?.textContent).toBe(t(labelOf(setting.key)));
          expect(button.closest('[title]')?.getAttribute('title')).toBe(
            t('admin.settings.explainButton.hint'),
          );
          expect(paragraphsOf(dialog)).toEqual(t(explainOf(setting.key)).split('\n'));
          fireEvent.click(
            dialog.getByRole('button', { name: t('admin.settings.explainButton.close') }),
          );
          await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        }
      },
    );
  });

  it('explains the ijazah track’s creation switch: what it allows, off, what stays, on', async () => {
    const programmeEnabled = {
      key: 'programme_enabled',
      value: 1,
      default: 1,
      bounds: { shape: 'number', value: from(0, 1) },
      unit: 'count',
      group: 'booking',
      srsRow: 'Ijazah track: creating new packages',
    } as const;
    const api = fakeApi();
    api.settings.list.query.mockResolvedValue({ items: [programmeEnabled] });
    await inBothLocales(
      () => open(api),
      async (t) => {
        const { dialog } = await explanation(programmeEnabled, t);
        const paragraphs = paragraphsOf(dialog);
        expect(paragraphs).toEqual(t(explainOf('programme_enabled')).split('\n'));
        expect(paragraphs).toHaveLength(4);
        fireEvent.click(
          dialog.getByRole('button', { name: t('admin.settings.explainButton.close') }),
        );
      },
    );
  });

  // 003:T129 (B-MK; the owner's «موافق» of 2026-11-29 on the `{lead}` placeholder): the horizon's
  // explanation names the first-session lead at its value now, never a fixed «24».
  it('explains the make-up horizon with the first-session lead as it is now: 24, then 12 after a change', async () => {
    const lead = {
      key: 'first_session_lead_hours',
      value: null,
      default: 24,
      bounds: { shape: 'number', value: from(0) },
      unit: 'hours',
      group: 'booking',
      srsRow: 'First session lead after confirmation (hours)',
    } as const;
    const horizon = {
      key: 'makeup_time_horizon_days',
      value: null,
      default: 14,
      bounds: { shape: 'number', value: from(1, 28) },
      unit: 'days',
      group: 'sessions',
      srsRow: 'Make-up-only times: the horizon of occurrences shown to the Student (days, 1 to 28)',
    } as const;
    for (const [value, shown] of [
      [null, '24'],
      [12, '12'],
    ] as const) {
      const api = fakeApi();
      api.settings.list.query.mockResolvedValue({ items: [{ ...lead, value }, horizon] });
      await inBothLocales(
        () => open(api),
        async (t) => {
          const { dialog } = await explanation(horizon, t);
          expect(paragraphsOf(dialog)).toEqual(
            t(explainOf('makeup_time_horizon_days'), { lead: shown }).split('\n'),
          );
          expect(paragraphsOf(dialog).join(' ')).toContain(shown);
          fireEvent.click(
            dialog.getByRole('button', { name: t('admin.settings.explainButton.close') }),
          );
        },
      );
    }
  });

  it('changes nothing by a press: no setting is written', async () => {
    const { api } = open();
    const { dialog } = await explanation(attendance);
    fireEvent.click(dialog.getByRole('button', { name: ar('admin.settings.explainButton.close') }));
    expect(api.settings.update.mutate).not.toHaveBeenCalled();
  });
});

// 006:T031 (B-FA; FR-759; the conflict check's §2.5 and §2.8): the 0 of a free assessment's N days and
// of its daily cap is «no limit», a check beside the number in the change dialog; checked, the field
// is closed and 0 is sent; cleared, the typed number is sent. No other setting has the check.
describe('the «no limit» check of the free assessment’s N days and daily cap (006:T031)', () => {
  const cap = {
    key: 'free_assessment_daily_cap_recitation',
    value: 0,
    default: 20,
    bounds: { shape: 'number', value: from(0, 10_000) },
    unit: 'count',
    group: 'booking',
    srsRow: 'Free assessments a day, recitation track (0 = no cap)',
  } as const;
  const everyDays = {
    key: 'free_assessment_every_days_ijazah',
    value: 3,
    default: 1,
    bounds: { shape: 'number', value: from(0, 365) },
    unit: 'days',
    group: 'booking',
    srsRow: 'Days between two free assessments, ijazah track (0 = no limit)',
  } as const;

  function openWith(...items: readonly object[]) {
    const api = fakeApi();
    api.settings.list.query.mockResolvedValue({ items: [...ITEMS, ...items] });
    return open(api);
  }

  const valueField = (dialog: ReturnType<typeof within>) =>
    dialog.getByLabelText(ar('admin.dialogs.confirm.changeSetting.valueLabel')) as HTMLInputElement;

  it('opens checked on a value of 0, the number field closed, in both languages', async () => {
    await inBothLocales(
      () => openWith(cap),
      async (t) => {
        const row = await rowOf(cap, t);
        fireEvent.click(
          row.getByRole('button', {
            name: t('admin.settings.changeA11y', { setting: t(labelOf(cap.key)) }),
          }),
        );
        const dialog = within(await screen.findByRole('dialog'));
        const check = dialog.getByRole('checkbox', {
          name: t('admin.dialogs.confirm.changeSetting.noLimit'),
        }) as HTMLInputElement;
        expect(check.checked).toBe(true);
        expect(
          (
            dialog.getByLabelText(
              t('admin.dialogs.confirm.changeSetting.valueLabel'),
            ) as HTMLInputElement
          ).disabled,
        ).toBe(true);
        expect(dialog.getByText(t('admin.dialogs.confirm.changeSetting.noLimitHint'))).toBeTruthy();
        fireEvent.click(
          dialog.getByRole('button', { name: t('admin.dialogs.confirm.common.cancel') }),
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      },
    );
  });

  it('opens cleared on a number, and checking it sends 0', async () => {
    const { api } = openWith(everyDays);
    const dialog = await changeDialog(everyDays);
    const check = dialog.getByRole('checkbox', {
      name: ar('admin.dialogs.confirm.changeSetting.noLimit'),
    }) as HTMLInputElement;
    expect(check.checked).toBe(false);
    expect(valueField(dialog).disabled).toBe(false);
    fireEvent.click(check);
    expect(valueField(dialog).disabled).toBe(true);
    throughWord(dialog);
    write(dialog, 'admin.settings.reasonLabel', 'بلا حد للأيام');
    fireEvent.click(confirmOf(dialog));
    await waitFor(() => expect(api.settings.update.mutate).toHaveBeenCalledTimes(1));
    expect(api.settings.update.mutate).toHaveBeenCalledWith({
      key: everyDays.key,
      value: 0,
      reason: 'بلا حد للأيام',
      idempotencyKey: expect.any(String),
      confirmation: 'تغيير',
    });
  });

  it('cleared, sends the number typed', async () => {
    const { api } = openWith(cap);
    const dialog = await changeDialog(cap);
    fireEvent.click(
      dialog.getByRole('checkbox', { name: ar('admin.dialogs.confirm.changeSetting.noLimit') }),
    );
    expect(valueField(dialog).disabled).toBe(false);
    write(dialog, 'admin.dialogs.confirm.changeSetting.valueLabel', '25');
    throughWord(dialog);
    write(dialog, 'admin.settings.reasonLabel', 'حد يومي');
    fireEvent.click(confirmOf(dialog));
    await waitFor(() => expect(api.settings.update.mutate).toHaveBeenCalledTimes(1));
    expect(api.settings.update.mutate).toHaveBeenCalledWith({
      key: cap.key,
      value: 25,
      reason: 'حد يومي',
      idempotencyKey: expect.any(String),
      confirmation: 'تغيير',
    });
  });

  it('is offered on no other setting', async () => {
    open();
    const dialog = await changeDialog(holdTtl);
    expect(dialog.queryByRole('checkbox')).toBeNull();
  });
});

// 006:T038 (SRS DEC-126; FR-788; the owner's §D 28, 2026-12-02): every change of a setting takes the
// top switches' three steps: a confirm (the value typed in the setting's shape), the typed word in the
// panel's language («تغيير» / "Change"), then what happens: the value now → the new one, the change's
// effect and the mandatory reason. Only the last step sends, with the word as `confirmation`, which
// the server checks on every key (the review of d458a816).
describe('every change in three steps (006:T038; DEC-126, FR-788)', () => {
  async function openChange(t: Translate) {
    const row = await rowOf(holdTtl, t);
    fireEvent.click(
      row.getByRole('button', {
        name: t('admin.settings.changeA11y', { setting: t(labelOf(holdTtl.key)) }),
      }),
    );
    return within(await screen.findByRole('dialog'));
  }

  const valueIn = (dialog: ReturnType<typeof within>, t: Translate) =>
    dialog.getByLabelText(t('admin.dialogs.confirm.changeSetting.valueLabel')) as HTMLInputElement;

  async function cancel(dialog: ReturnType<typeof within>, t: Translate) {
    fireEvent.click(dialog.getByRole('button', { name: t('admin.dialogs.confirm.common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  }

  it('step 1, the confirm: the three steps named, the value now in its field, nothing to save yet; the next step held until the value is one, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        const dialog = await openChange(t);
        for (const step of STEP_NAMES) expect(dialog.getByText(t(step))).toBeTruthy();
        expect(valueIn(dialog, t).value).toBe('10');
        expect(dialog.queryByLabelText(t('admin.settings.reasonLabel'))).toBeNull();
        expect(
          dialog.queryByRole('button', { name: t('admin.dialogs.confirm.changeSetting.confirm') }),
        ).toBeNull();
        fireEvent.change(valueIn(dialog, t), { target: { value: 'abc' } });
        expect(nextOf(dialog, t).hasAttribute('disabled')).toBe(true);
        fireEvent.change(valueIn(dialog, t), { target: { value: '12' } });
        expect(nextOf(dialog, t).hasAttribute('disabled')).toBe(false);
        await cancel(dialog, t);
      },
    );
  });

  it('step 2, the typed word: «تغيير» / “Change”; another word holds the next step; back keeps the value typed, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        const dialog = await openChange(t);
        fireEvent.change(valueIn(dialog, t), { target: { value: '12' } });
        fireEvent.click(nextOf(dialog, t));
        expect(wordField(dialog, t).value).toBe('');
        expect(nextOf(dialog, t).hasAttribute('disabled')).toBe(true);
        fireEvent.change(wordField(dialog, t), {
          target: { value: t('admin.freeOffers.dialog.word.start') },
        });
        expect(nextOf(dialog, t).hasAttribute('disabled')).toBe(true);
        fireEvent.change(wordField(dialog, t), { target: { value: t('admin.settings.change') } });
        expect(nextOf(dialog, t).hasAttribute('disabled')).toBe(false);
        fireEvent.click(dialog.getByRole('button', { name: t('admin.freeOffers.dialog.back') }));
        expect(valueIn(dialog, t).value).toBe('12');
        await cancel(dialog, t);
      },
    );
  });

  it('step 3, what happens: the value now → the new, the effect and the mandatory reason; sent once with the word, in both languages', async () => {
    const apis: ReturnType<typeof fakeApi>[] = [];
    await inBothLocales(
      () => {
        const opened = open();
        apis.push(opened.api);
        return opened;
      },
      async (t, locale) => {
        const dialog = await openChange(t);
        fireEvent.change(valueIn(dialog, t), { target: { value: '12' } });
        throughWord(dialog, t);
        const words = (key: MessageKey, values?: MessageValues) => t(key, values as never);
        expect(
          dialog.getByText(
            t('admin.dialogs.confirm.changeSetting.oldToNew', {
              old: valueText(words, locale, holdTtl),
              new: valueText(words, locale, { value: 12, unit: holdTtl.unit }),
            }),
          ),
        ).toBeTruthy();
        expect(dialog.getByText(appliesLine(t, holdTtl.key))).toBeTruthy();
        expect(dialog.getByText(t('admin.settings.applies.notes.newOnly'))).toBeTruthy();
        expect(confirmOf(dialog, t).hasAttribute('disabled')).toBe(true);
        fireEvent.change(dialog.getByLabelText(t('admin.settings.reasonLabel')), {
          target: { value: '  تعديل بعد المراجعة  ' },
        });
        fireEvent.click(confirmOf(dialog, t));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        const api = apis.at(-1);
        expect(api?.settings.update.mutate).toHaveBeenCalledTimes(1);
        expect(api?.settings.update.mutate).toHaveBeenCalledWith({
          key: holdTtl.key,
          value: 12,
          reason: 'تعديل بعد المراجعة',
          idempotencyKey: expect.any(String),
          confirmation: t('admin.settings.change'),
        });
      },
    );
  });
});

// 006:T038 (SRS DEC-126; FR-787; the owner's §D 27–28): the top switches stand apart in a red
// «منطقة الخطر», above the divider; the three time-change switches are the shaded «تغيير المواعيد»
// group, drawn beside «تعدد المواعيد». The four keys are T037's (another lane): the list here is a
// stub, and so are their labels and explanations, planted for this block only.
describe('the danger zone and the «تغيير المواعيد» group (006:T038; DEC-126, FR-787)', () => {
  const IJAZAH = 'programme_enabled';
  const BOOK_AGAIN = 'book_again_enabled';
  const STUBBED = [MULTIPLE_TIMES_SWITCH, ...TIME_CHANGE_SWITCHES];
  const switchOf = (key: string) => ({
    key,
    value: 1,
    default: 1,
    bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1 } },
    unit: 'count',
    group: 'booking',
    srsRow: `${key} row`,
  });
  const planted: (() => void)[] = [];

  beforeAll(() => {
    for (const catalogue of [arCatalogue, enCatalogue]) {
      const settings = catalogue.admin.settings as unknown as Record<
        string,
        Record<string, string>
      >;
      for (const part of ['keys', 'explain'] as const) {
        const words = settings[part];
        if (words === undefined) throw new Error(`no admin.settings.${part}`);
        for (const key of STUBBED) {
          if (Object.hasOwn(words, key)) continue;
          words[key] = `${part} ${key}`;
          planted.push(() => delete words[key]);
        }
      }
    }
  });

  afterAll(() => {
    for (const unplant of planted) unplant();
  });

  function openTop(topSwitches: readonly string[]) {
    const api = { ...fakeApi(), freeOffers: { list: query() } };
    api.settings.list.query.mockResolvedValue({
      items: [...ITEMS, ...topSwitches.map(switchOf)],
      topSwitches,
    });
    api.freeOffers.list.query.mockResolvedValue({ items: [] });
    return open(api);
  }

  const topOf = (t: Translate) =>
    screen.findByRole('region', { name: t('admin.settings.top.title') });

  it('draws the top switches under a red «منطقة الخطر», above the divider, in both languages', async () => {
    await inBothLocales(
      () => openTop([IJAZAH, BOOK_AGAIN]),
      async (t) => {
        const top = await topOf(t);
        const heading = within(top).getByRole('heading', {
          name: t('admin.settings.top.dangerZone'),
        });
        expect(heading.classList.contains('tone-danger')).toBe(true);
        const divider = screen.getByRole('separator');
        expect(
          top.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
          within(top).queryByRole('region', { name: t('admin.settings.top.timeChanges') }),
        ).toBeNull();
      },
    );
  });

  it('draws the time-change keys it is given in the shaded «تغيير المواعيد» group beside «تعدد المواعيد», in their order, and no other key in it, in both languages', async () => {
    await inBothLocales(
      () => openTop([IJAZAH, MULTIPLE_TIMES_SWITCH, ...TIME_CHANGE_SWITCHES, BOOK_AGAIN]),
      async (t) => {
        const top = await topOf(t);
        const group = within(top).getByRole('region', {
          name: t('admin.settings.top.timeChanges'),
        });
        expect(group.closest('.card--surface')).not.toBeNull();
        const shown = within(group)
          .getAllByText((_text, element) => element?.tagName === 'STRONG')
          .map((element) => element.textContent);
        expect(shown).toEqual(TIME_CHANGE_SWITCHES.map((key) => t(labelOf(key))));
        const strongOf = (key: string) =>
          within(top).getByText(
            (_text, element) =>
              element?.tagName === 'STRONG' && element.textContent === t(labelOf(key)),
          );
        expect(
          strongOf(MULTIPLE_TIMES_SWITCH).compareDocumentPosition(group) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
          group.compareDocumentPosition(strongOf(BOOK_AGAIN)) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        for (const key of [IJAZAH, MULTIPLE_TIMES_SWITCH, BOOK_AGAIN]) {
          expect(within(group).queryByText(t(labelOf(key)))).toBeNull();
        }
      },
    );
  });
});

// 006:T038 (SRS DEC-124's cross-setting rule, FR-789; the owner's «موافق ب», 2026-12-02): a change
// refused CONFLICT `next_month_cutoff_outside_window` on `value` is said in its own words, never as a
// reused key; any other CONFLICT is still a reused key.
describe('the next-month cut-off’s refusal in its own words (006:T038, FR-789)', () => {
  const cutOff = refusal('CONFLICT', [{ path: 'value', code: 'next_month_cutoff_outside_window' }]);

  function openRefusing(error: unknown) {
    const api = fakeApi();
    api.settings.update.mutate.mockRejectedValueOnce(error);
    return open(api);
  }

  async function refusedWith(t: Translate) {
    const row = await rowOf(holdTtl, t);
    fireEvent.click(
      row.getByRole('button', {
        name: t('admin.settings.changeA11y', { setting: t(labelOf(holdTtl.key)) }),
      }),
    );
    const dialog = within(await screen.findByRole('dialog'));
    fireEvent.change(dialog.getByLabelText(t('admin.dialogs.confirm.changeSetting.valueLabel')), {
      target: { value: '12' },
    });
    throughWord(dialog, t);
    fireEvent.change(dialog.getByLabelText(t('admin.settings.reasonLabel')), {
      target: { value: 'تعديل' },
    });
    fireEvent.click(confirmOf(dialog, t));
    return dialog;
  }

  it('says the cut-off must stay below the section, not a reused key, in both languages', async () => {
    await inBothLocales(
      () => openRefusing(cutOff),
      async (t) => {
        const dialog = await refusedWith(t);
        expect(await dialog.findByText(t('admin.settings.refused.nextMonthCutoff'))).toBeTruthy();
        expect(dialog.queryByText(t('admin.shared.keyReused'))).toBeNull();
      },
    );
  });

  it('still says any other CONFLICT as a reused key', async () => {
    openRefusing(refusal('CONFLICT'));
    const dialog = await refusedWith(ar);
    expect(await dialog.findByText(ar('admin.shared.keyReused'))).toBeTruthy();
    expect(dialog.queryByText(ar('admin.settings.refused.nextMonthCutoff'))).toBeNull();
  });
});
