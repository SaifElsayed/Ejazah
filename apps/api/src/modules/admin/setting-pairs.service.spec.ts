// 002:T220 (the owner's decision 20 of 2026-12-16; `release-plan\batch-a\plan-a2.md`, Table 1): the
// settings that contradict each other, judged through `settings.update`, each rule from each of its keys:
// the last value kept is saved, the next one is refused (CONFLICT on `value`) or asks for its code
// (CONFLICT on `acceptedWarnings`), with nothing written. The next month's rule keeps its own spec
// (`settings-cross-rule.service.spec.ts`), and no default breaks a rule (`tests/seed/settings-registry.spec.ts`).
// Written before the rules, run red first: every broken value was saved.
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotentRequest } from '../../platform/idempotency/idempotency.service.js';
import { SettingError } from '../../platform/settings/settings-reader.js';
import { createSettingsAdministration } from './settings.service.js';

const TX = { tx: 'call' } as never;
const ADMIN = '0199d0a0-0000-7000-8000-00000000c220';

const rate = (limit: number, window_seconds: number) => ({ limit, window_seconds });

/** The seed's values of every key the rules bind. */
const SEEDED: Readonly<Record<string, unknown>> = {
  join_window_minutes: 10,
  attendance_threshold_pct: 70,
  minimum_connection_seconds: 60,
  attendance_wait_minutes: 5,
  session_waiting_push_minutes: 2,
  move_request_notice_hours: 12,
  move_request_earliest_lead_hours: 24,
  first_session_lead_hours: 12,
  assessment_reschedule_days: 7,
  assessment_no_time_cancel_days: 3,
  notification_requeue_after_minutes: 5,
  notification_requeue_max_age_minutes: 30,
  postponement_notice_hours: 12,
  otp_resend_wait_seconds: 120,
  otp_code_ttl_minutes: 10,
  rate_limit_address_one_time_code: rate(30, 3600),
  rate_limit_one_time_code_budget: rate(300, 3600),
  rate_limit_address_authentication: rate(100, 900),
  rate_limit_authentication_budget: rate(1000, 900),
  programme_renew_early_days: 3,
  programme_stop_request_days: 7,
  programme_charge_retry_days: [1, 3, 5, 7],
  programme_pay_reminder_hours: 12,
  programme_pay_rest_hours: 72,
  min_app_build: 21,
  account_deletion_grace_days: 30,
  chat_retention_days: 30,
};

function administration(changed: Readonly<Record<string, unknown>> = {}) {
  const stored: Readonly<Record<string, unknown>> = { ...SEEDED, ...changed };
  const written: unknown[][] = [];
  const locked: string[][] = [];
  const keyed: IdempotentRequest[] = [];
  const lines: unknown[][] = [];
  const service = createSettingsAdministration({
    log: { info: (fields: unknown, message?: string) => void lines.push([fields, message]) },
    idempotency: {
      runOn: async <T>(
        tx: never,
        request: IdempotentRequest,
        effect: (tx: never) => Promise<T>,
      ) => {
        keyed.push(request);
        return { outcome: await effect(tx), replayed: false };
      },
    },
    writerOn: () => ({
      valuesOf: async () => {
        throw new Error('the pairs are read under their lock only');
      },
      lockedValuesOf: async (keys: readonly string[]) => {
        locked.push([...keys]);
        return new Map(
          keys.filter((key) => stored[key] !== undefined).map((key) => [key, stored[key]] as const),
        );
      },
      update: async (key: string, value: unknown) => {
        written.push([key, value]);
        return { before: stored[key] };
      },
    }),
    lockProgrammeSwitch: async () => undefined,
  } as never);
  const save = (key: string, value: unknown, acceptedWarnings?: readonly string[]) =>
    service.update(TX, ADMIN, {
      key,
      value,
      reason: 'تعديل بعد المراجعة',
      idempotencyKey: 'setting-pairs-spec-key-0001',
      confirmation: 'تغيير',
      ...(acceptedWarnings === undefined ? {} : { acceptedWarnings }),
    } as never);
  return { save, written, locked, keyed, lines };
}

async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  const thrown: unknown = await call.then(
    () => 'saved instead of refused',
    (error: unknown) => error,
  );
  expect(thrown).toBeInstanceOf(DomainError);
  return thrown as DomainError;
}

/** [code, what is stored besides the seed's, the key changed, the last value kept, the first broken]. */
type Row = readonly [string, Readonly<Record<string, unknown>>, string, unknown, unknown];

const REFUSED: readonly Row[] = [
  ['pair_join_window_attendance', {}, 'join_window_minutes', 10, 11],
  ['pair_join_window_attendance', {}, 'attendance_threshold_pct', 70, 71],
  ['pair_join_window_attendance', {}, 'attendance_threshold_pct', 69.5, 70.5],
  ['pair_move_request_window', {}, 'move_request_notice_hours', 23, 24],
  ['pair_move_request_window', {}, 'move_request_earliest_lead_hours', 13, 12],
  ['pair_assessment_window', {}, 'first_session_lead_hours', 167, 168],
  [
    'pair_assessment_window',
    { first_session_lead_hours: 48, assessment_no_time_cancel_days: 1 },
    'assessment_reschedule_days',
    3,
    2,
  ],
  ['pair_assessment_cancel', {}, 'assessment_no_time_cancel_days', 7, 8],
  ['pair_assessment_cancel', {}, 'assessment_reschedule_days', 3, 2],
  ['pair_requeue_window', {}, 'notification_requeue_after_minutes', 29, 30],
  ['pair_requeue_window', {}, 'notification_requeue_max_age_minutes', 6, 5],
  ['pair_postponement_week', {}, 'postponement_notice_hours', 167, 168],
  // 004:T109: 10 + 19 ends a minute before a 30-minute lesson does.
  ['pair_wait_shortest_lesson', {}, 'attendance_wait_minutes', 19, 20],
  [
    'pair_wait_shortest_lesson',
    { attendance_wait_minutes: 21, join_window_minutes: 5 },
    'join_window_minutes',
    8,
    9,
  ],
  // 005:T052: sent a minute before the join window ends at the latest.
  ['pair_waiting_push_window', {}, 'session_waiting_push_minutes', 9, 10],
  ['pair_waiting_push_window', {}, 'join_window_minutes', 3, 2],
  ['pair_connection_threshold', {}, 'minimum_connection_seconds', 1260, 1261],
  [
    'pair_connection_threshold',
    { minimum_connection_seconds: 1260 },
    'attendance_threshold_pct',
    70,
    69,
  ],
];

const WARNED: readonly Row[] = [
  ['warn_code_wait', {}, 'otp_resend_wait_seconds', 600, 601],
  ['warn_code_wait', {}, 'otp_code_ttl_minutes', 2, 1],
  ['warn_address_codes', {}, 'rate_limit_address_one_time_code', rate(299, 3600), rate(300, 3600)],
  // Ten of an address's windows in the platform's one, the last begun counted whole.
  ['warn_address_codes', {}, 'rate_limit_address_one_time_code', rate(27, 350), rate(28, 350)],
  ['warn_address_codes', {}, 'rate_limit_one_time_code_budget', rate(31, 3600), rate(30, 3600)],
  [
    'warn_address_sign_in',
    {},
    'rate_limit_address_authentication',
    rate(999, 900),
    rate(1000, 900),
  ],
  ['warn_address_sign_in', {}, 'rate_limit_authentication_budget', rate(101, 900), rate(100, 60)],
  ['warn_renew_whole_month', {}, 'programme_renew_early_days', 27, 28],
  ['warn_stop_before_retry', {}, 'programme_stop_request_days', 7, 6],
  ['warn_stop_before_retry', {}, 'programme_charge_retry_days', [2, 7], [2, 8]],
  [
    'warn_reminder_always',
    { programme_pay_rest_hours: 24 },
    'programme_pay_reminder_hours',
    23,
    24,
  ],
  ['warn_reminder_always', {}, 'programme_pay_rest_hours', 13, 12],
  // One setting each: what is stored saved again, or a floor lowered, asks nothing.
  ['min_app_build_raise', {}, 'min_app_build', 20, 22],
  ['min_app_build_raise', {}, 'min_app_build', 21, 22],
  ['deletion_grace_policy', {}, 'account_deletion_grace_days', 30, 31],
  ['deletion_grace_policy', {}, 'account_deletion_grace_days', 30, 29],
  ['chat_retention_policy', {}, 'chat_retention_days', 30, 60],
];

describe('two settings that contradict each other are refused (002:T220)', () => {
  it.each(REFUSED)(
    '%s, %o: %s keeps %o and refuses %o',
    async (code, stored, key, kept, broken) => {
      const good = administration(stored);
      await expect(good.save(key, kept)).resolves.toMatchObject({ key, after: kept });
      expect(good.written).toEqual([[key, kept]]);

      const bad = administration(stored);
      const refused = await refusalOf(bad.save(key, broken));
      expect(refused.code).toBe('CONFLICT');
      expect(refused.details).toEqual([{ path: 'value', code }]);
      expect(isRefusalLogged(refused)).toBe(true);
      expect(bad.written).toEqual([]);
      expect(bad.lines).toEqual([
        [{ adminId: ADMIN, key, reason: code }, 'A setting change was refused'],
      ]);
    },
  );

  it('names every rule a value breaks, one detail each', async () => {
    const { save, written } = administration({ first_session_lead_hours: 48 });
    const refused = await refusalOf(save('assessment_reschedule_days', 2));
    expect(refused.details).toEqual([
      { path: 'value', code: 'pair_assessment_window' },
      { path: 'value', code: 'pair_assessment_cancel' },
    ]);
    expect(written).toEqual([]);
  });

  it('is never passed by an accepted warning', async () => {
    const { save, written } = administration();
    const refused = await refusalOf(
      save('join_window_minutes', 11, ['warn_code_wait', 'min_app_build_raise']),
    );
    expect(refused.details).toEqual([{ path: 'value', code: 'pair_join_window_attendance' }]);
    expect(written).toEqual([]);
  });

  it('locks every key of the rules at once, the changed one among them', async () => {
    const { save, locked } = administration();
    await save('attendance_threshold_pct', 65);
    expect(locked.map((keys) => [...keys].sort())).toEqual([
      ['attendance_threshold_pct', 'join_window_minutes', 'minimum_connection_seconds'],
    ]);
  });

  it.each([
    ['missing', undefined],
    ['invalid', 'ten'],
  ] as const)(
    'fails closed when the other value is %s, writing nothing',
    async (problem, other) => {
      const { save, written } = administration({ join_window_minutes: other });
      const thrown: unknown = await save('attendance_threshold_pct', 60).catch((e: unknown) => e);
      expect(thrown).toBeInstanceOf(SettingError);
      expect(thrown).toMatchObject({ key: 'join_window_minutes', problem });
      expect(written).toEqual([]);
    },
  );
});

describe('a setting that may be meant but hurts asks first (002:T220)', () => {
  it.each(WARNED)(
    '%s, %o: %s saves %o and asks before %o',
    async (code, stored, key, kept, broken) => {
      const good = administration(stored);
      await expect(good.save(key, kept)).resolves.toMatchObject({ key, after: kept });
      expect(good.lines).toEqual([[{ adminId: ADMIN, key }, 'A setting was changed']]);

      const { save, written, keyed, lines } = administration(stored);
      const asked = await refusalOf(save(key, broken));
      expect(asked.code).toBe('CONFLICT');
      expect(asked.details).toEqual([{ path: 'acceptedWarnings', code }]);
      expect(isRefusalLogged(asked)).toBe(true);
      expect(written).toEqual([]);

      // Another code is not this one's.
      const other = code === 'warn_code_wait' ? 'warn_stop_before_retry' : 'warn_code_wait';
      expect((await refusalOf(save(key, broken, [other]))).details).toEqual(asked.details);
      expect(written).toEqual([]);

      await expect(save(key, broken, [code])).resolves.toMatchObject({ key, after: broken });
      expect(written).toEqual([[key, broken]]);
      expect(lines.at(-1)).toEqual([
        { adminId: ADMIN, key, acceptedWarnings: [code] },
        'A setting was changed',
      ]);
      // The same change under the same key: the codes are no part of it.
      expect(new Set(keyed.map(({ input }) => JSON.stringify(input))).size).toBe(1);
    },
  );

  it('a build floor no row holds yet asks from the first number above none', async () => {
    const { save } = administration({ min_app_build: undefined });
    expect((await refusalOf(save('min_app_build', 1))).details).toEqual([
      { path: 'acceptedWarnings', code: 'min_app_build_raise' },
    ]);
  });
});
