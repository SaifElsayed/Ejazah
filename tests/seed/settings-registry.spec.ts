// T002 of specs/005-certification (R-410; FR-624, FR-626; Q2 (a), Q3 (a) of B45's conflict check):
// the settings registry against the real seed. No database: the seed's own `seed()` runs on a
// recording stand-in, so the keys and defaults are the ones `prisma/seed.ts` plants, never a copy.
//
// The registry holds exactly the seed's keys, both ways. Every default parses under its key's schema
// and lies inside its bounds. The minimum of a bound is the read site's schema's (the schema accepts
// it and refuses below it); a maximum stands only where a document or the unit names one. Each entry
// names its SRS §3.14 row, or «§3.14, operational settings». It lives under `tests/` because
// `apps/api` compiles `src` only (rootDir), and the seed sits outside it.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import { chatRetentionDays } from '../../apps/api/src/modules/chat/index.js';
import {
  disputeWindowHours,
  repeatedAbsenceFlagCount,
  restoreWindowDays,
} from '../../apps/api/src/modules/sessions/index.js';
import { rateLimitSetting } from '../../apps/api/src/platform/guards/rate-limit.guard.js';
import { uploadMaxBytes } from '../../apps/api/src/platform/guards/upload.middleware.js';
import {
  documentLinkTtl,
  liveMaxConnections,
  MIN_APP_BUILD_SETTING,
  minAppBuild,
} from '../../apps/api/src/platform/settings/keys.js';
import {
  OPERATIONAL_SETTINGS_ROW,
  registryMismatch,
  SETTINGS_REGISTRY,
  type SettingBound,
  settingRefusal,
} from '../../apps/api/src/platform/settings/registry.js';
import { SETTING_PAIRS } from '../../apps/api/src/platform/settings/setting-pairs.js';
import {
  makeupFallbackLookbackDays,
  makeupTimeHorizonDays,
  makeupTimesMinimum,
  priceAverageMinTeachers,
  teacherSharePercent,
} from '../../packages/contracts/src/index.js';
import { seededSettings } from './seeded-settings.js';

const seeded = await seededSettings();
const registryKeys = Object.keys(SETTINGS_REGISTRY);

/** The first cell of every row of SRS §3.14's table, its italic notes removed. */
function srsSettingRows(): ReadonlySet<string> {
  const srs = readFileSync(resolve(import.meta.dirname, '../../docs/SRS.md'), 'utf8');
  const section = srs.slice(
    srs.indexOf('### 3.14 '),
    srs.indexOf('\n### ', srs.indexOf('### 3.14 ') + 1),
  );
  const rows = section
    .split('\n')
    .filter(
      (line) =>
        line.startsWith('| ') && !line.startsWith('| Setting ') && !line.startsWith('| ---'),
    )
    .map((line) => (line.split('|')[1] ?? '').replace(/\s*\*\(.*?\)\*/g, '').trim());
  return new Set(rows);
}

/** For one bound: the value just below its minimum, and the least value it admits. */
function edges({ min, minExclusive }: SettingBound): { below: number; least: number } {
  return minExclusive ? { below: min, least: min + 1 } : { below: min - 1, least: min };
}

describe('the settings registry (T002, R-410)', () => {
  it('read the seed: it plants settings', () => {
    expect(seeded.size).toBeGreaterThan(0);
  });

  it('holds exactly the seed’s keys, both ways', () => {
    expect([...registryKeys].sort()).toEqual([...seeded.keys()].sort());
    expect(registryMismatch(seeded.keys())).toEqual({ notInRegistry: [], notSeeded: [] });
  });

  it('names a seed key the registry lacks, and a registry key the seed lacks (fixtures)', () => {
    const withExtra = [...seeded.keys(), 'fixture_key_the_registry_lacks'];
    expect(registryMismatch(withExtra)).toEqual({
      notInRegistry: ['fixture_key_the_registry_lacks'],
      notSeeded: [],
    });
    const [dropped, ...rest] = [...seeded.keys()];
    expect(registryMismatch(rest)).toEqual({ notInRegistry: [], notSeeded: [dropped] });
  });

  // 005:T024 (B49, Q-A1 (a); FR-624: «value, default, unit»): the registry carries each key's
  // default, and it is the value the seed plants, so the panel's default is never a second copy that
  // drifts from the seed. `SettingEntry.default` is required: an entry without one fails the type check.
  it('carries every key’s default, equal to the value the seed plants', () => {
    const defaults = Object.fromEntries(
      Object.entries(SETTINGS_REGISTRY).map(([key, entry]) => [key, entry.default]),
    );
    expect(defaults).toStrictEqual(Object.fromEntries(seeded));
  });

  // R1 T208 (SRS DEC-143): the Terms of 2026-12-12 are version `2026-12`, so T205 asks everyone on a
  // new database; a seeded one keeps its value until an administrator changes it (ON CONFLICT DO
  // NOTHING, R1's conflict check, item 1).
  // 002:T229 (batch B): raised to 2026-12-18 with the Terms' new sections.
  // 002:T247 (batch DC-A; the owner's answer (1) of 2026-12-19): raised to 2026-12-19 with the
  // assessment fee's line (§7). 004:T109 and 006:T080: 2026-12-23, the attendance lines and the fee's.
  // 006:T082: 2026-12-24, the fee where the teacher does not go on.
  it('plants the Terms version 2026-12-24 by default, in the registry and the seed', () => {
    expect(SETTINGS_REGISTRY['terms_version']?.default).toBe('2026-12-24');
    expect(seeded.get('terms_version')).toBe('2026-12-24');
  });

  // R1 T205 as amended (SRS §3.14, FR-AUTH-11, DEC-143; the reviewer's refinements): the days
  // between raising the Terms version and its taking effect, the notice mail's switch (on) and its
  // daily cap, in the registry and the seed alike; the switch is 0 or 1, as `programme_enabled`.
  it('plants the Terms notice: 14 days, its mail switched on, 50 mails a day', () => {
    expect(SETTINGS_REGISTRY.terms_notice_days?.default).toBe(14);
    expect(SETTINGS_REGISTRY.terms_notice_mail_enabled?.default).toBe(1);
    expect(SETTINGS_REGISTRY.terms_notice_mail_daily_cap?.default).toBe(50);
    expect(seeded.get('terms_notice_days')).toBe(14);
    expect(seeded.get('terms_notice_mail_enabled')).toBe(1);
    expect(seeded.get('terms_notice_mail_daily_cap')).toBe(50);
    expect(settingRefusal('terms_notice_mail_enabled', 2)).toBe('invalid');
    expect(settingRefusal('terms_notice_mail_enabled', 0)).toBeUndefined();
  });

  it('parses every seed default under its schema, inside its bounds', () => {
    const refused = [...seeded].flatMap(([key, value]) => {
      const entry = SETTINGS_REGISTRY[key];
      if (entry === undefined) return [`${key}: no entry`];
      if (!entry.schema.safeParse(value).success) return [`${key}: schema`];
      const refusal = settingRefusal(key, value);
      return refusal === undefined ? [] : [`${key}: ${refusal}`];
    });
    expect(refused).toEqual([]);
  });

  it('takes each minimum from the read site’s schema: admitted at it, refused below it', () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const [key, entry] of Object.entries(SETTINGS_REGISTRY)) {
      const fallback = seeded.get(key);
      const probes: { readonly bound: SettingBound; readonly at: (n: number) => unknown }[] = [];
      const { bounds } = entry;
      if (bounds.shape === 'number') probes.push({ bound: bounds.value, at: (n) => n });
      if (bounds.shape === 'list') probes.push({ bound: bounds.each, at: (n) => [n] });
      if (bounds.shape === 'rate_limit') {
        const base = fallback as Record<string, unknown>;
        probes.push({ bound: bounds.limit, at: (n) => ({ ...base, limit: n }) });
        probes.push({ bound: bounds.windowSeconds, at: (n) => ({ ...base, window_seconds: n }) });
      }
      for (const { bound, at } of probes) {
        const { below, least } = edges(bound);
        if (entry.schema.safeParse(at(below)).success) wrong.push(`${key}: admits ${below}`);
        if (!entry.schema.safeParse(at(least)).success) wrong.push(`${key}: refuses ${least}`);
        checked += 1;
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(0);
  });

  it('refuses an unknown key, a value its schema refuses, and a number past a bound', () => {
    expect(settingRefusal('no_such_setting', 1)).toBe('unknown');
    expect(settingRefusal('attendance_threshold_pct', '70')).toBe('invalid');
    expect(settingRefusal('attendance_threshold_pct', 0)).toBe('invalid');
    expect(settingRefusal('attendance_threshold_pct', 101)).toBe('out_of_bounds');
    expect(settingRefusal('attendance_threshold_pct', 100)).toBeUndefined();
    expect(settingRefusal('rate_limit_signed_in_default', { limit: 201, window_seconds: 60 })).toBe(
      'out_of_bounds',
    );
    expect(
      settingRefusal('rate_limit_signed_in_default', { limit: 200, window_seconds: 60 }),
    ).toBeUndefined();
    expect(settingRefusal('document_link_ttl_seconds', 604_801)).toBe('out_of_bounds');
    // 004:T091 (B4 (a)): the days past the horizon, 1 to 28.
    expect(settingRefusal('makeup_past_horizon_days', 0)).toBeDefined();
    expect(settingRefusal('makeup_past_horizon_days', 29)).toBeDefined();
    expect(settingRefusal('makeup_past_horizon_days', 28)).toBeUndefined();
    expect(settingRefusal('reminder_offsets_minutes', [1440, 0])).toBe('invalid');
  });

  it('names a §3.14 row for every entry, or the operational settings paragraph', () => {
    const rows = srsSettingRows();
    const unnamed = Object.entries(SETTINGS_REGISTRY)
      .filter(([, { srsRow }]) => srsRow !== OPERATIONAL_SETTINGS_ROW && !rows.has(srsRow))
      .map(([key, { srsRow }]) => `${key}: ${srsRow}`);
    expect(unnamed).toEqual([]);
    expect(registryKeys.length).toBeGreaterThan(0);
  });

  it('reads with the very schema each platform read site uses', () => {
    const rateLimitKeys = registryKeys.filter((key) => key.startsWith('rate_limit_'));
    expect(rateLimitKeys.length).toBeGreaterThan(0);
    for (const key of rateLimitKeys) expect(SETTINGS_REGISTRY[key]?.schema).toBe(rateLimitSetting);
    expect(SETTINGS_REGISTRY['upload_max_bytes']?.schema).toBe(uploadMaxBytes);
    expect(SETTINGS_REGISTRY['document_link_ttl_seconds']?.schema).toBe(documentLinkTtl);
    expect(SETTINGS_REGISTRY['live_channel_max_connections_per_user']?.schema).toBe(
      liveMaxConnections,
    );
    // Track 2's two keys (003:T104, T113), read with the contracts' schemas (B45's merge of develop).
    expect(SETTINGS_REGISTRY['teacher_share_percent']?.schema).toBe(teacherSharePercent);
    expect(SETTINGS_REGISTRY['price_average_min_teachers']?.schema).toBe(priceAverageMinTeachers);
    // 003:T129 (SRS DEC-111): the make-up-only times' two keys, the contracts' schemas, 1 to 7 and
    // 1 to 28 with the seed's 2 and 14 between.
    expect(SETTINGS_REGISTRY['makeup_times_minimum']).toMatchObject({
      schema: makeupTimesMinimum,
      group: 'sessions',
      unit: 'count',
      default: 2,
      bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: 7 } },
    });
    expect(SETTINGS_REGISTRY['makeup_time_horizon_days']).toMatchObject({
      schema: makeupTimeHorizonDays,
      group: 'sessions',
      unit: 'days',
      default: 14,
      bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: 28 } },
    });
    // 003:T134 (the owner's Q-p-4 (a) of 2026-11-29): the teacher record's lookback, 1 to 365 days,
    // the seed's 30 between.
    expect(SETTINGS_REGISTRY['makeup_fallback_lookback_days']).toMatchObject({
      schema: makeupFallbackLookbackDays,
      group: 'sessions',
      unit: 'days',
      default: 30,
      bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: 365 } },
    });
  });

  it('agrees with every read-site schema a module’s public entry exports', () => {
    const exported = {
      chat_retention_days: chatRetentionDays,
      dispute_window_hours: disputeWindowHours,
      repeated_absence_flag_count: repeatedAbsenceFlagCount,
      enrollment_restore_window_days: restoreWindowDays,
      ban_restore_window_days: restoreWindowDays,
    } as const;
    const probes = [-1, 0, 1, 1.5, 72, '1', null];
    for (const [key, readSite] of Object.entries(exported)) {
      const entry = SETTINGS_REGISTRY[key];
      expect(entry, key).toBeDefined();
      for (const probe of probes) {
        expect(entry?.schema.safeParse(probe).success, `${key} ${String(probe)}`).toBe(
          readSite.safeParse(probe).success,
        );
      }
    }
  });
});

// 006:T002 (research R-515; spec.md FR-732; SRS §3.14's eight programme rows, DEC-93, DEC-94; I-3,
// P1 (a)): the programme's eight keys in track 2's block, each with its unit, its bounds, its group
// and its §3.14 row; `programme_enabled` a `count` of 0 or 1 (the bounds shapes hold no boolean),
// off; the assessment's fee in `usd_cents` since 006:T054, 0 = unset (named `_price_`, B-P1 Q-B4
// (a)); the retries at most four increasing days.
describe('the programme’s eight settings (006:T002, R-515)', () => {
  const at = (key: string) => SETTINGS_REGISTRY[key];
  const atLeast = (min: number, max: number | null = null) => ({ min, minExclusive: false, max });

  it.each([
    // 006:T034 (B-FA lane k, rule d; FR-764): «creating new packages», on by default.
    ['programme_enabled', 'count', { shape: 'number', value: atLeast(0, 1) }, 1],
    // 006:T085 (SRS DEC-204): Egypt's own fee, before every other country's.
    ['assessment_price_egypt_usd_cents', 'usd_cents', { shape: 'number', value: atLeast(0) }, 0],
    ['assessment_price_usd_cents', 'usd_cents', { shape: 'number', value: atLeast(0) }, 0],
    ['assessment_duration_minutes', 'minutes', { shape: 'number', value: atLeast(30, 60) }, 30],
    ['programme_offer_hours', 'hours', { shape: 'number', value: atLeast(1) }, 24],
    // 006:T079 (SRS DEC-183): the offer's own time, 0 by default (open), and the quiet days.
    ['programme_offer_limit_hours', 'hours', { shape: 'number', value: atLeast(0) }, 0],
    ['programme_offer_quiet_days', 'days', { shape: 'number', value: atLeast(1) }, 3],
    // 006:T035 (B-FA lane k, rule d; FR-765; the owner's «خليهم 72 ساعة»): 72 hours, was 48.
    ['programme_pay_rest_hours', 'hours', { shape: 'number', value: atLeast(1) }, 72],
    ['programme_stop_request_days', 'days', { shape: 'number', value: atLeast(1) }, 7],
    ['programme_renew_early_days', 'days', { shape: 'number', value: atLeast(0) }, 3],
    ['programme_charge_retry_days', 'days', { shape: 'list', each: atLeast(1) }, [1, 3, 5, 7]],
  ] as const)('%s: unit %s, its bounds, group booking, default %j', (key, unit, bounds, value) => {
    expect(at(key)).toMatchObject({ unit, bounds, group: 'booking', default: value });
  });

  it('binds each key to its own §3.14 row', () => {
    expect(
      Object.fromEntries(
        [
          'programme_enabled',
          'assessment_price_egypt_usd_cents',
          'assessment_price_usd_cents',
          'assessment_duration_minutes',
          'programme_offer_hours',
          'programme_offer_limit_hours',
          'programme_offer_quiet_days',
          'programme_pay_rest_hours',
          'programme_stop_request_days',
          'programme_renew_early_days',
          'programme_charge_retry_days',
          'programme_charge_inquiry_tries',
        ].map((key) => [key, at(key)?.srsRow]),
      ),
    ).toEqual({
      // 006:T034 (B-FA lane k, rule d; FR-764): the row's new meaning.
      programme_enabled:
        'Programme: creating new ijazah-track Packages turned on (off: no new ijazah-track Package is created; existing ones stay shown and booked)',
      assessment_price_egypt_usd_cents:
        "Programme: the assessment's fee in Egypt, ijazah track (US cents)",
      assessment_price_usd_cents:
        "Programme: the assessment's fee, ijazah track (US cents; replaces the EGP row above)",
      assessment_duration_minutes:
        "Programme: the assessment session's length (minutes: 30, 45 or 60)",
      programme_offer_hours:
        'Programme: after it an offer not sent is late (hours; the Teacher reminded, the Student may report it)',
      programme_offer_limit_hours:
        'Programme: time for the Teacher to send the offer after the assessment (hours; 0: open)',
      programme_offer_quiet_days:
        'Programme: no offer and no report: an Administrator item by itself (days)',
      programme_pay_rest_hours: 'Programme: time to pay the rest after the assessment (hours)',
      programme_stop_request_days: 'Programme: pause before a Teacher may request a stop (days)',
      programme_renew_early_days:
        'Programme: days before a paid month ends that a Student without a saved card may renew (days)',
      programme_charge_retry_days:
        'Programme: retries of a failed automatic charge on a soft decline (count, and days after the failure)',
      programme_charge_inquiry_tries:
        'Programme: unanswered asks about an automatic charge before an Administrator item (count; asked every checkout lifetime)',
    });
  });

  // 006:T014 (SRS DEC-113): a count of asks, at least one, 6 by default.
  it('takes the inquiry tries as a whole count of at least 1, defaulting to 6', () => {
    expect(at('programme_charge_inquiry_tries')).toMatchObject({
      unit: 'count',
      group: 'booking',
      default: 6,
    });
    expect(settingRefusal('programme_charge_inquiry_tries', 1)).toBeUndefined();
    expect(settingRefusal('programme_charge_inquiry_tries', 0)).not.toBeUndefined();
    expect(settingRefusal('programme_charge_inquiry_tries', 1.5)).toBe('invalid');
  });

  // 006:T019 (B-P4's conflict check, Q-5 (b), the owner, 2026-11-25; SRS DEC-114, §3.14): the hours
  // before `payBy` the student's «pay before» line shows from, 12 by default (24 since 2026-12-24, DEC-200). 006:T035 (B-FA lane k,
  // rule d; FR-765): 1 to 71, below the 72 hours to pay the rest (were 1 to 47 under the 48), on the
  // panel's booking page, bound to its own §3.14 row.
  it('takes the reminder’s hours as a whole number from 1 to 71, defaulting to 24 (DEC-114, T035, DEC-200)', () => {
    expect(at('programme_pay_reminder_hours')).toMatchObject({
      unit: 'hours',
      bounds: { shape: 'number', value: atLeast(1, 71) },
      group: 'booking',
      default: 24,
      srsRow:
        "Programme: hours before the deadline to pay the rest that the Student's reminder line shows (hours, 1 to 71)",
    });
    expect(seeded.get('programme_pay_reminder_hours')).toBe(24);
    expect(settingRefusal('programme_pay_reminder_hours', 1)).toBeUndefined();
    expect(settingRefusal('programme_pay_reminder_hours', 71)).toBeUndefined();
    expect(settingRefusal('programme_pay_reminder_hours', 0)).not.toBeUndefined();
    expect(settingRefusal('programme_pay_reminder_hours', 72)).not.toBeUndefined();
    expect(settingRefusal('programme_pay_reminder_hours', 1.5)).toBe('invalid');
  });

  it('takes the switch as 0 or 1 only: 1 admitted, 2 refused by the read site’s schema', () => {
    expect(settingRefusal('programme_enabled', 1)).toBeUndefined();
    expect(settingRefusal('programme_enabled', 2)).toBe('invalid');
  });

  it('refuses the switch as a boolean or a fraction', () => {
    expect(settingRefusal('programme_enabled', true)).toBe('invalid');
    expect(settingRefusal('programme_enabled', 0.5)).toBe('invalid');
  });

  it('takes the fee in whole piasters: 20 000 admitted, a fraction of a piaster refused', () => {
    expect(settingRefusal('assessment_price_usd_cents', 20_000)).toBeUndefined();
    expect(settingRefusal('assessment_price_usd_cents', 150.5)).toBe('invalid');
  });

  it('takes the assessment’s length as 30, 45 or 60 only', () => {
    expect(settingRefusal('assessment_duration_minutes', 45)).toBeUndefined();
    expect(settingRefusal('assessment_duration_minutes', 40)).toBe('invalid');
  });

  it('takes the retries as at most four increasing days', () => {
    expect(settingRefusal('programme_charge_retry_days', [2, 4])).toBeUndefined();
    expect(settingRefusal('programme_charge_retry_days', [1, 3, 5, 7, 9])).toBe('invalid');
  });

  it('refuses retries that do not increase', () => {
    expect(settingRefusal('programme_charge_retry_days', [3, 1])).toBe('invalid');
    expect(settingRefusal('programme_charge_retry_days', [3, 3])).toBe('invalid');
  });
});

// 002:T184 (R3; SRS §3.14 «Minimum app build admitted», DEC-99, DEC-109): the build floor, a build
// number shown bare as `terms_version` is, on the panel's general page; seeded 0, no floor.
describe('the build floor’s setting (002:T184)', () => {
  it('is `min_app_build`: unit version, group general, from 0, default 0, its own §3.14 row', () => {
    expect(MIN_APP_BUILD_SETTING).toBe('min_app_build');
    expect(SETTINGS_REGISTRY[MIN_APP_BUILD_SETTING]).toStrictEqual({
      schema: minAppBuild,
      bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: null } },
      unit: 'version',
      group: 'general',
      srsRow: 'Minimum app build admitted (build number)',
      default: 0,
    });
    expect(seeded.get(MIN_APP_BUILD_SETTING)).toBe(0);
  });

  it('takes a whole build number, 0 included: a negative or a fraction refused', () => {
    expect(settingRefusal(MIN_APP_BUILD_SETTING, 0)).toBeUndefined();
    expect(settingRefusal(MIN_APP_BUILD_SETTING, 42)).toBeUndefined();
    expect(settingRefusal(MIN_APP_BUILD_SETTING, -1)).toBe('invalid');
    expect(settingRefusal(MIN_APP_BUILD_SETTING, 1.5)).toBe('invalid');
    expect(settingRefusal(MIN_APP_BUILD_SETTING, '3')).toBe('invalid');
  });
});

// 006:T024 (B-FA; SRS DEC-115 to DEC-118, §3.14's fourteen rows of 2026-12-01; the conflict check's
// §2.5): the fourteen keys in track 2's block after `programme_pay_reminder_hours`, on the panel's
// booking page, each with its unit, its bounds, its default and its own §3.14 row. The free offer's
// count, days and cap are per track; 0 on the days and the cap is «no limit»; the period's mode and
// days live on the offer row, not here (the owner's Q-2 (c)).
describe('B-FA’s fourteen settings (006:T024)', () => {
  const at = (key: string) => SETTINGS_REGISTRY[key];
  const atLeast = (min: number, max: number | null = null) => ({ min, minExclusive: false, max });

  const KEYS = [
    [
      'recitation_programme_enabled',
      'count',
      atLeast(0, 1),
      // 006:T034 (B-FA lane k, rule d; FR-764): «creating new packages», on by default.
      1,
      'Programme (recitation): creating new recitation Packages turned on (off: no new recitation Package is created; existing ones stay shown and booked)',
    ],
    // 006:T085 (rule d; SRS DEC-204): Egypt's own fee, before every other country's.
    [
      'recitation_assessment_price_egypt_usd_cents',
      'usd_cents',
      atLeast(0),
      0,
      "Programme (recitation): the assessment's fee in Egypt (US cents)",
    ],
    [
      'recitation_assessment_price_usd_cents',
      'usd_cents',
      atLeast(0),
      0,
      "Programme (recitation): the assessment's fee (US cents; replaces the EGP row above)",
    ],
    [
      'recitation_assessment_duration_minutes',
      'minutes',
      atLeast(30, 60),
      30,
      "Programme (recitation): the assessment session's length (minutes: 30, 45 or 60)",
    ],
    [
      'assessment_teacher_share_percent',
      'percent',
      atLeast(0, 100),
      70,
      "The assessment: the Teacher's share of a paid assessment's fee (whole percent, 0–100; fixed for a programme at its start)",
    ],
    [
      'free_assessment_count_recitation',
      'count',
      atLeast(1, 100),
      1,
      'Free assessment, recitation track: free assessments per Student in an offer (count, 1 to 100)',
    ],
    [
      'free_assessment_every_days_recitation',
      'days',
      atLeast(0, 365),
      1,
      'Free assessment, recitation track: at most one free assessment every N Cairo days (days, 0 to 365; 0 = no limit)',
    ],
    [
      'free_assessment_daily_cap_recitation',
      'count',
      atLeast(0, 10_000),
      20,
      'Free assessment, recitation track: free assessments booked per Cairo day on the platform (count, 0 to 10,000; 0 = no cap)',
    ],
    [
      'free_assessment_count_ijazah',
      'count',
      atLeast(1, 100),
      1,
      'Free assessment, ijazah track: free assessments per Student in an offer (count, 1 to 100)',
    ],
    [
      'free_assessment_every_days_ijazah',
      'days',
      atLeast(0, 365),
      1,
      'Free assessment, ijazah track: at most one free assessment every N Cairo days (days, 0 to 365; 0 = no limit)',
    ],
    [
      'free_assessment_daily_cap_ijazah',
      'count',
      atLeast(0, 10_000),
      10,
      'Free assessment, ijazah track: free assessments booked per Cairo day on the platform (count, 0 to 10,000; 0 = no cap)',
    ],
    [
      'assessment_reschedule_days',
      'days',
      atLeast(1, 28),
      7,
      "The assessment: days within which a postponed assessment's new time lies (days, 1 to 28)",
    ],
    [
      'assessment_not_held_claim_hours',
      'hours',
      atLeast(1, 72),
      48,
      'The assessment: hours after its end in which a party may say it did not happen (hours, 1 to 72)',
    ],
    [
      'assessment_not_held_answer_hours',
      'hours',
      atLeast(1, 72),
      48,
      'The assessment: hours for the other party to agree that it did not happen (hours, 1 to 72)',
    ],
    [
      'renewal_late_open_days',
      'days',
      atLeast(1),
      7,
      "Programme (recitation): days after a Package's end within which the Teacher's renewal switch, turned on late, still opens its renewal (days, 1 or more)",
    ],
  ] as const;

  it.each(KEYS)(
    '%s: unit %s, bounds %j, default %j, group booking, its own §3.14 row',
    (key, unit, value, defaultValue, srsRow) => {
      expect(at(key)).toMatchObject({
        unit,
        bounds: { shape: 'number', value },
        group: 'booking',
        default: defaultValue,
        srsRow,
      });
      expect(seeded.get(key)).toStrictEqual(defaultValue);
    },
  );

  it('plants the fourteen in track 2’s block, right after programme_pay_reminder_hours', () => {
    const keys = [...seeded.keys()];
    const from = keys.indexOf('programme_pay_reminder_hours');
    expect(from).toBeGreaterThanOrEqual(0);
    expect(keys.slice(from + 1, from + 1 + KEYS.length)).toEqual(KEYS.map(([key]) => key));
  });

  it.each(KEYS)('%s: the bound’s edges, and a fraction refused', (key, _unit, value) => {
    expect(settingRefusal(key, value.min)).toBeUndefined();
    expect(settingRefusal(key, value.min - 1)).not.toBeUndefined();
    if (value.max !== null) {
      expect(settingRefusal(key, value.max)).toBeUndefined();
      expect(settingRefusal(key, value.max + 1)).not.toBeUndefined();
    }
    expect(settingRefusal(key, value.min + 0.5)).toBe('invalid');
  });

  it('takes the recitation assessment’s length as 30, 45 or 60 only, as the ijazah track’s', () => {
    expect(settingRefusal('recitation_assessment_duration_minutes', 45)).toBeUndefined();
    expect(settingRefusal('recitation_assessment_duration_minutes', 40)).toBe('invalid');
    expect(at('recitation_assessment_duration_minutes')?.schema).toBe(
      at('assessment_duration_minutes')?.schema,
    );
  });

  it('reads the recitation switch and fee with the ijazah track’s schemas', () => {
    expect(at('recitation_programme_enabled')?.schema).toBe(at('programme_enabled')?.schema);
    for (const fee of ['assessment_price_egypt_usd_cents', 'assessment_price_usd_cents']) {
      expect(at(`recitation_${fee}`)?.schema).toBe(at('assessment_price_usd_cents')?.schema);
      expect(at(fee)?.schema).toBe(at('assessment_price_usd_cents')?.schema);
    }
  });
});

// 006:T025 (B-FA; SRS DEC-115, FR-735, FR-736; the review session's answer (a) of 2026-12-01 on the
// open limit, `rate_limit_payout_mark`'s shape): the free offer's switch, `freeOffers.start` and
// `.end`, counted per administrator, 5 per 3600 s, its own §3.14 row, planted right after B-FA's
// fourteen (settings 128 → 129).
describe('rate_limit_free_offer_switch (006:T025)', () => {
  const KEY = 'rate_limit_free_offer_switch';

  it('is a rate limit of 5 per 3600 s, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'rate_limit',
      group: 'rateLimits',
      default: { limit: 5, window_seconds: 3600 },
      srsRow:
        'Free assessment offer turn-on or turn-off rate limit (per Administrator, per window)',
    });
    expect(SETTINGS_REGISTRY[KEY]?.schema).toBe(rateLimitSetting);
    expect(seeded.get(KEY)).toStrictEqual({ limit: 5, window_seconds: 3600 });
  });

  it('is planted right after renewal_late_open_days, the last of B-FA’s fourteen', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('renewal_late_open_days') + 1]).toBe(KEY);
  });
});

// 006:T029 (B-FA; SRS DEC-118, FR-756, FR-760; the review session's answer (a) of 2026-12-01, lane f's
// note under T024): «الجلسة ماتمّتش», `sessions.assessmentNotHeld.claim` and `.answer`, counted per
// caller, 5 per 3600 s, its own §3.14 row, planted right after the free offer's switch (settings
// 129 → 130).
describe('rate_limit_assessment_not_held (006:T029)', () => {
  const KEY = 'rate_limit_assessment_not_held';

  it('is a rate limit of 5 per 3600 s, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'rate_limit',
      group: 'rateLimits',
      default: { limit: 5, window_seconds: 3600 },
      srsRow:
        "The assessment's «did not happen» claim or answer rate limit (per caller, per window)",
    });
    expect(SETTINGS_REGISTRY[KEY]?.schema).toBe(rateLimitSetting);
    expect(seeded.get(KEY)).toStrictEqual({ limit: 5, window_seconds: 3600 });
  });

  it('is planted right after rate_limit_free_offer_switch', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('rate_limit_free_offer_switch') + 1]).toBe(KEY);
  });
});

// 006:T029 (B-FA; SRS DEC-118's note, §3.14's row of 2026-12-01; FR-757's note; the owner's Q-s8): the
// Cairo days after the teacher's postponement, with no new time booked, before the student may cancel
// the assessment (`programme.noSuitableTime`), 1 to 28 as `assessment_reschedule_days`, default 3,
// planted right after the 130th (settings 130 → 131).
describe('assessment_no_time_cancel_days (006:T029)', () => {
  const KEY = 'assessment_no_time_cancel_days';
  const at = SETTINGS_REGISTRY[KEY];

  it('is days, 1 to 28, default 3, on the booking page, bound to its own §3.14 row', () => {
    expect(at).toMatchObject({
      unit: 'days',
      group: 'booking',
      default: 3,
      bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: 28 } },
      srsRow:
        "The assessment: Cairo days after the Teacher's postponement, with no new time booked, before the Student may cancel it (days, 1 to 28)",
    });
    expect(seeded.get(KEY)).toBe(3);
  });

  it('refuses 0, 29 and a fraction, and takes 1 and 28', () => {
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 28)).toBeUndefined();
    expect(settingRefusal(KEY, 0)).not.toBeUndefined();
    expect(settingRefusal(KEY, 29)).not.toBeUndefined();
    expect(settingRefusal(KEY, 1.5)).toBe('invalid');
  });

  it('is planted right after rate_limit_assessment_not_held', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('rate_limit_assessment_not_held') + 1]).toBe(KEY);
  });
});

// 006:T028 (B-FA; SRS DEC-116, §3.14's row of 2026-12-01; the owner's addition 1 and «موافق عالكل» of
// 2026-12-01): the days a recitation renewal stays payable from its opening, its weekly time held,
// 1 to 28 as `assessment_no_time_cancel_days`, default 5, planted right after the 131st (131 → 132).
describe('renewal_pay_days (006:T028)', () => {
  const KEY = 'renewal_pay_days';
  const at = SETTINGS_REGISTRY[KEY];

  it('is days, 1 to 28, default 5, on the booking page, bound to its own §3.14 row', () => {
    expect(at).toMatchObject({
      unit: 'days',
      group: 'booking',
      default: 5,
      bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: 28 } },
      srsRow:
        'Programme (recitation): days a renewal stays payable from its opening, its weekly time held (days, 1 to 28)',
    });
    expect(seeded.get(KEY)).toBe(5);
  });

  it('refuses 0, 29 and a fraction, and takes 1 and 28', () => {
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 28)).toBeUndefined();
    expect(settingRefusal(KEY, 0)).not.toBeUndefined();
    expect(settingRefusal(KEY, 29)).not.toBeUndefined();
    expect(settingRefusal(KEY, 1.5)).toBe('invalid');
  });

  it('is planted right after assessment_no_time_cancel_days', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('assessment_no_time_cancel_days') + 1]).toBe(KEY);
  });
});

// 006:T033 (B-FA; SRS §3.14's row and DEC-116's note of 2026-12-01; FR-763; the owner's top switches,
// «موافق على كله»): the switch of a later recitation package booked with no assessment, 0 or 1 as the
// programme's switches, default 1 (on), planted right after the 132nd (132 → 133).
describe('book_again_enabled (006:T033)', () => {
  const KEY = 'book_again_enabled';
  const at = SETTINGS_REGISTRY[KEY];

  it('is 0 or 1, default 1, on the booking page, bound to its own §3.14 row', () => {
    expect(at).toMatchObject({
      unit: 'count',
      group: 'booking',
      default: 1,
      bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1 } },
      srsRow:
        'Programme (recitation): a later Package with the same Teacher booked with no assessment turned on (off: the phone hides it and the server refuses a new one; one booked before stays and is paid)',
    });
    expect(seeded.get(KEY)).toBe(1);
  });

  it('refuses 2, -1 and a fraction, and takes 0 and 1', () => {
    expect(settingRefusal(KEY, 0)).toBeUndefined();
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 2)).not.toBeUndefined();
    expect(settingRefusal(KEY, -1)).not.toBeUndefined();
    expect(settingRefusal(KEY, 0.5)).toBe('invalid');
  });

  it('is planted right after renewal_pay_days', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('renewal_pay_days') + 1]).toBe(KEY);
  });
});

// 006:T035 (B-FA lane k; FR-765; SRS §3.14's note of 2026-12-01; the owner's «24 ساعة خليها 12 ساعة» and
// «موافق أ»): the shared first-session lead, 12 hours (was 24), planted 12.
describe('first_session_lead_hours (006:T035)', () => {
  it('defaults to 12 in the registry and the seed', () => {
    expect(SETTINGS_REGISTRY['first_session_lead_hours']).toMatchObject({
      unit: 'hours',
      default: 12,
    });
    expect(seeded.get('first_session_lead_hours')).toBe(12);
  });
});

// 006:T037 (B-MW; SRS §3.14's fifteen rows of 2026-12-02, DEC-121 to DEC-125; the owner's §D 26–29
// and §G 35): the fifteen keys planted right after `book_again_enabled` (133 → 148), each with its
// unit, its bounds, its default, its group and its own §3.14 row: the four switches (0 or 1, on), the
// two caps per track (1 to 7, 7), the windows, the request count and its wait, the grace, and the two
// rate limits (10 and 30 per 3,600 s).
describe('B-MW’s fifteen settings (006:T037)', () => {
  const at = (key: string) => SETTINGS_REGISTRY[key];
  const atLeast = (min: number, max: number) => ({ min, minExclusive: false, max });

  const NUMBERS = [
    [
      'multiple_weekly_times_enabled',
      'count',
      atLeast(0, 1),
      1,
      'Multiple weekly times turned on (off: a booking takes one time and the server refuses more; running Enrollments keep theirs)',
    ],
    [
      'time_change_add_enabled',
      'count',
      atLeast(0, 1),
      1,
      'Changing times: adding a time (next month) turned on',
    ],
    [
      'time_change_swap_enabled',
      'count',
      atLeast(0, 1),
      1,
      'Changing times: swapping a time (mid-subscription and next month, either party) turned on',
    ],
    [
      'time_change_remove_enabled',
      'count',
      atLeast(0, 1),
      1,
      'Changing times: removing a time (next month) turned on',
    ],
    [
      'weekly_times_cap_recitation',
      'count',
      atLeast(1, 7),
      7,
      'Weekly times per Enrollment, recitation: the most (1 to 7; lowered, a running recitation Enrollment follows it at its next renewal)',
    ],
    [
      'weekly_times_cap_ijazah',
      'count',
      atLeast(1, 7),
      7,
      'Weekly times per Enrollment, ijazah track: the most (1 to 7; lowered, new Students only)',
    ],
    [
      'time_request_answer_hours',
      'hours',
      atLeast(1, 168),
      48,
      'A mid-subscription swap request: hours for the other party to answer (hours, 1 to 168; a next-month request stays open until the renewal opens, DEC-124)',
    ],
    [
      'time_swap_start_hours',
      'hours',
      atLeast(1, 168),
      24,
      'A swap: hours after its acceptance before it applies (hours, 1 to 168)',
    ],
    [
      'next_month_cutoff_hours',
      'hours',
      atLeast(1, 168),
      48,
      "Next month: hours before the month's last session after which no add or swap request is sent (hours, 1 to 168; must be below the section's days × 24, a change breaking it refused `CONFLICT` `next_month_cutoff_outside_window`, and the same for a change of the days)",
    ],
    [
      'next_month_section_days',
      'days',
      atLeast(1, 27),
      7,
      "Next month: days before the month's end the next-month section shows (days, 1 to 27)",
    ],
    [
      'time_request_count',
      'count',
      atLeast(1, 20),
      2,
      'Time requests: requests per party per Enrollment before the wait (count, 1 to 20)',
    ],
    [
      'time_request_wait_days',
      'days',
      atLeast(1, 60),
      7,
      'Time requests: days to wait after the last counted request (days, 1 to 60)',
    ],
    [
      'time_request_grace_minutes',
      'minutes',
      atLeast(1, 60),
      10,
      'Time requests: minutes after sending in which the sender edits or withdraws uncounted (minutes, 1 to 60)',
    ],
  ] as const;

  const RATE_LIMITS = [
    [
      'rate_limit_time_request',
      { limit: 10, window_seconds: 3600 },
      'Time request rate limit (per caller, per window; against automated use or an attack, never reached by a person; separate from the two-request count)',
    ],
    [
      'rate_limit_time_request_admin',
      { limit: 30, window_seconds: 3600 },
      'Time request administrator action rate limit (per Administrator, per window; against automated use or an attack)',
    ],
  ] as const;

  it.each(NUMBERS)(
    '%s: unit %s, bounds %j, default %j, group booking, its own §3.14 row',
    (key, unit, value, defaultValue, srsRow) => {
      expect(at(key)).toMatchObject({
        unit,
        bounds: { shape: 'number', value },
        group: 'booking',
        default: defaultValue,
        srsRow,
      });
      expect(seeded.get(key)).toStrictEqual(defaultValue);
    },
  );

  it.each(NUMBERS)('%s: the bound’s edges, and a fraction refused', (key, _unit, value) => {
    expect(settingRefusal(key, value.min)).toBeUndefined();
    expect(settingRefusal(key, value.max)).toBeUndefined();
    expect(settingRefusal(key, value.min - 1)).not.toBeUndefined();
    expect(settingRefusal(key, value.max + 1)).not.toBeUndefined();
    expect(settingRefusal(key, value.min + 0.5)).toBe('invalid');
  });

  it.each(RATE_LIMITS)(
    '%s: a rate limit of %j, on the rate limits’ page, its own §3.14 row',
    (key, defaultValue, srsRow) => {
      expect(at(key)).toMatchObject({
        schema: rateLimitSetting,
        unit: 'rate_limit',
        group: 'rateLimits',
        default: defaultValue,
        srsRow,
      });
      expect(seeded.get(key)).toStrictEqual(defaultValue);
    },
  );

  it('plants the fifteen in order, right after book_again_enabled (133 → 148)', () => {
    const keys = [...seeded.keys()];
    const from = keys.indexOf('book_again_enabled');
    expect(from).toBeGreaterThanOrEqual(0);
    const fifteen = [...NUMBERS.map(([key]) => key), ...RATE_LIMITS.map(([key]) => key)];
    expect(fifteen).toHaveLength(15);
    expect(keys.slice(from + 1, from + 1 + fifteen.length)).toEqual(fifteen);
    // 006:T046 (rule d): + ijazah_book_again_enabled (148 + 1). 002:T149:
    // + rate_limit_address_admin_authentication (149 + 1). 004:T089: + chat_attachments_enabled (150 + 1).
    // 002:T194 (rule d): + otp_resend_wait_seconds (151 + 1). 002:T203: + otp_lockout_minutes (152 + 1).
    // 002:T206 (rule d): + account_deletion_grace_days (153 + 1). 002:T205 as amended (rule d): + the
    // Terms notice's three (154 + 3). 002:T209 (rule d): + teacher_ijazahs_max (157 + 1). R3 004:T094 (rule d):
    // + chat_block_enabled (158 + 1).
    // 004:T090 (R3): + the move request's four (159 + 4). 003:T138
    // (R3): + postponement_enabled (163 + 1). 004:T091 (R3): + makeup_end_placement_enabled (164 + 1),
    // makeup_past_horizon_days (165 + 1).
    // 004:T093 (R3): + room_end_warning_minutes (166 + 1). 006:T048 (R4): + offer_stretch_enabled
    // (167 + 1). 005:T029 (R4): + notification_centre_enabled (168 + 1). 006:T054: + the six of the
    // country batch (169 + 6).
    // 006:T079: + programme_offer_limit_hours and programme_offer_quiet_days (176 + 2).
    // 002:T284: + one_device_enabled (178 + 1). 002:T285: + the open device's two (179 + 2).
    // 004:T109: + attendance_wait_minutes (181 + 1). 005:T052: + session_waiting_push_minutes (184 + 1).
    // 004:T113, T114: + ruling_revision_hours and move_request_answer_hours (185 + 2).
    // 006:T085: + Egypt's two assessment fees (187 + 2).
    expect(registryKeys).toHaveLength(189);
  });
});

// 006:T046 (B-MW; SRS §3.14's row of 2026-12-03, DEC-127; FR-793; the owner's A3): the ijazah track's
// later package booked with no assessment, its own switch beside `book_again_enabled`, 0 or 1,
// default 1 (on), planted right after the fifteen (148 → 149).
describe('ijazah_book_again_enabled (006:T046)', () => {
  const KEY = 'ijazah_book_again_enabled';

  it('is 0 or 1, default 1, on the booking page, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'count',
      group: 'booking',
      default: 1,
      bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1 } },
      srsRow:
        'Programme (ijazah track): a later Package with the same Teacher booked with no assessment turned on (off: the phone hides it and the server refuses a new one; one booked before stays and is paid)',
    });
    expect(seeded.get(KEY)).toBe(1);
  });

  it('refuses 2, -1 and a fraction, and takes 0 and 1', () => {
    expect(settingRefusal(KEY, 0)).toBeUndefined();
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 2)).not.toBeUndefined();
    expect(settingRefusal(KEY, -1)).not.toBeUndefined();
    expect(settingRefusal(KEY, 0.5)).toBe('invalid');
  });

  it('is planted right after rate_limit_time_request_admin', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('rate_limit_time_request_admin') + 1]).toBe(KEY);
  });
});

// T149 of specs/002-identity (SRS §3.14, NFR-SEC-10; the owner's decision on the conflict check): the
// admin sign-in and second factor per client address, 30 per 15 minutes, count and window both the
// administrator's to change (149 → 150).
describe('rate_limit_address_admin_authentication (002:T149)', () => {
  const KEY = 'rate_limit_address_admin_authentication';

  it('is 30 per 900 s, a rate limit on the panel, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      ...SETTINGS_REGISTRY.rate_limit_address_authentication,
      default: { limit: 30, window_seconds: 900 },
      srsRow: 'Admin sign-in and second-factor rate limit (per client address, per window)',
    });
    expect(seeded.get(KEY)).toEqual({ limit: 30, window_seconds: 900 });
    // 004:T089 (rule d): + chat_attachments_enabled (150 + 1). 002:T194: + otp_resend_wait_seconds (151 + 1).
    // 002:T203 (rule d): + otp_lockout_minutes (152 + 1). 002:T206: + account_deletion_grace_days (153 + 1).
    // 002:T205 as amended (rule d): + the Terms notice's three (154 + 3). 002:T209 (rule d):
    // + teacher_ijazahs_max (157 + 1). R3 004:T094 (rule d):
    // + chat_block_enabled (158 + 1).
    // 004:T090 (R3): + the move
    // request's four (159 + 4). 003:T138 (R3): + postponement_enabled (163 + 1). 004:T091 (R3): +
    // makeup_end_placement_enabled (164 + 1), makeup_past_horizon_days (165 + 1).
    // 004:T093 (R3): + room_end_warning_minutes (166 + 1). 006:T048 (R4): + offer_stretch_enabled
    // (167 + 1). 005:T029 (R4): + notification_centre_enabled (168 + 1). 006:T054: + the six of the
    // country batch (169 + 6).
    // 006:T079: + programme_offer_limit_hours and programme_offer_quiet_days (176 + 2).
    // 002:T284: + one_device_enabled (178 + 1). 002:T285: + the open device's two (179 + 2).
    // 004:T109: + attendance_wait_minutes (181 + 1). 005:T052: + session_waiting_push_minutes (184 + 1).
    // 004:T113, T114: + ruling_revision_hours and move_request_answer_hours (185 + 2).
    // 006:T085: + Egypt’s two assessment fees (187 + 2).
    expect(Object.keys(SETTINGS_REGISTRY)).toHaveLength(189);
  });

  it('takes another count and another window, and refuses a zero of either', () => {
    expect(settingRefusal(KEY, { limit: 10, window_seconds: 600 })).toBeUndefined();
    expect(settingRefusal(KEY, { limit: 0, window_seconds: 900 })).not.toBeUndefined();
    expect(settingRefusal(KEY, { limit: 30, window_seconds: 0 })).not.toBeUndefined();
  });

  it('is planted right after the app’s two limits per client address', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('rate_limit_address_one_time_code') + 1]).toBe(KEY);
  });
});

// 004:T089 (SRS §3.14's row of 2026-12-08, DEC-129; the owner's decision): the chat's files, 0 or 1,
// default 1 (on), planted right after `ijazah_book_again_enabled` (150 → 151).
describe('chat_attachments_enabled (004:T089)', () => {
  const KEY = 'chat_attachments_enabled';

  it('is 0 or 1, default 1, on the notifications and chat page, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'count',
      group: 'notifications',
      default: 1,
      bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1 } },
      srsRow:
        'Chat files turned on (off: the phone hides the attach button and the server refuses a new file; text goes on and files already sent still open)',
    });
    expect(seeded.get(KEY)).toBe(1);
  });

  it('refuses 2, -1 and a fraction, and takes 0 and 1', () => {
    expect(settingRefusal(KEY, 0)).toBeUndefined();
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 2)).not.toBeUndefined();
    expect(settingRefusal(KEY, -1)).not.toBeUndefined();
    expect(settingRefusal(KEY, 0.5)).toBe('invalid');
  });

  it('is planted right after ijazah_book_again_enabled', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('ijazah_book_again_enabled') + 1]).toBe(KEY);
  });
});

// R3 004:T094 (SRS §3.14's row of 2026-12-12, DEC-137, FR-SESS-22; FR-518): the chat's block, a top
// switch, 0 or 1, default 1 (on), planted right after `chat_attachments_enabled` (157 → 158).
describe('chat_block_enabled (R3 004:T094)', () => {
  const KEY = 'chat_block_enabled';

  it('is 0 or 1, default 1, on the notifications and chat page, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'count',
      group: 'notifications',
      default: 1,
      bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1 } },
      srsRow:
        'Chat block turned on (off: «حظر» is hidden and the server refuses a new block; blocks in place stand and may be lifted)',
    });
    expect(seeded.get(KEY)).toBe(1);
  });

  it('refuses 2, -1 and a fraction, and takes 0 and 1', () => {
    expect(settingRefusal(KEY, 0)).toBeUndefined();
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 2)).not.toBeUndefined();
    expect(settingRefusal(KEY, -1)).not.toBeUndefined();
    expect(settingRefusal(KEY, 0.5)).toBe('invalid');
  });

  it('is planted right after chat_attachments_enabled', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('chat_attachments_enabled') + 1]).toBe(KEY);
  });
});

// 006:T048 (R4; SRS §3.14's row of 2026-12-12, DEC-139, FR-BOOK-14): the offer's stretch, a top switch,
// 0 or 1, default 1 (on), planted right after `chat_block_enabled` (167 → 168).
describe('offer_stretch_enabled (006:T048)', () => {
  const KEY = 'offer_stretch_enabled';

  it('is 0 or 1, default 1, on the booking page, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'count',
      group: 'booking',
      default: 1,
      bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1 } },
      srsRow:
        "Offer stretch turned on (off: the offer's length fits the time held, as DEC-93 said; stretched times already accepted stand)",
    });
    expect(seeded.get(KEY)).toBe(1);
  });

  it('refuses 2, -1 and a fraction, and takes 0 and 1', () => {
    expect(settingRefusal(KEY, 0)).toBeUndefined();
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 2)).not.toBeUndefined();
    expect(settingRefusal(KEY, -1)).not.toBeUndefined();
    expect(settingRefusal(KEY, 0.5)).toBe('invalid');
  });

  it('is planted right after chat_block_enabled', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('chat_block_enabled') + 1]).toBe(KEY);
  });
});

// 005:T029 (R4; SRS §3.14's row of 2026-12-12, DEC-142): the notification centre, a top switch, 0 or 1,
// default 1 (on), planted right after `offer_stretch_enabled` (168 → 169).
describe('notification_centre_enabled (005:T029)', () => {
  const KEY = 'notification_centre_enabled';

  it('is 0 or 1, default 1, on the notifications and chat page, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'count',
      group: 'notifications',
      default: 1,
      bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1 } },
      srsRow:
        'Notification centre turned on (off: the bell and the page are hidden and the list and count refuse; notifications are still recorded and pushed)',
    });
    expect(seeded.get(KEY)).toBe(1);
  });

  it('refuses 2, -1 and a fraction, and takes 0 and 1', () => {
    expect(settingRefusal(KEY, 0)).toBeUndefined();
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 2)).toBe('invalid');
    expect(settingRefusal(KEY, -1)).toBe('invalid');
    expect(settingRefusal(KEY, 0.5)).toBe('invalid');
  });

  it('is planted right after offer_stretch_enabled', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('offer_stretch_enabled') + 1]).toBe(KEY);
  });
});

// 002:T206 (R1; SRS §3.14 «Account deletion grace», DEC-136, FR-AUTH-14, FR-AUTH-15): the days between
// a confirmed deletion and its erasure, on the accounts page, 30 by default, planted last (153 → 154).
describe('account_deletion_grace_days (002:T206)', () => {
  const KEY = 'account_deletion_grace_days';

  it('is days, on the accounts page, default 30, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'days',
      group: 'accounts',
      default: 30,
      bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: null } },
      srsRow:
        'Account deletion grace (days; the account closed at once and erased at its end; a sign-in during it may cancel)',
    });
    expect(seeded.get(KEY)).toBe(30);
  });

  it('refuses 0, a negative and a fraction, and takes 1 and 90', () => {
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 90)).toBeUndefined();
    expect(settingRefusal(KEY, 0)).not.toBeUndefined();
    expect(settingRefusal(KEY, -1)).not.toBeUndefined();
    expect(settingRefusal(KEY, 1.5)).toBe('invalid');
  });

  it('is planted right after otp_lockout_minutes', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('otp_lockout_minutes') + 1]).toBe(KEY);
  });
});

// 002:T209 (R3; SRS §3.14 «Ijazahs a Teacher may hold, at most», DEC-131, FR-ISNAD-1, FR-VERIFY-1):
// the ijazahs a teacher may hold, 10 by default, on the accounts page, planted right after
// account_deletion_grace_days (157 → 158).
describe('teacher_ijazahs_max (002:T209)', () => {
  const KEY = 'teacher_ijazahs_max';

  it('is a count, on the accounts page, default 10, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'count',
      group: 'accounts',
      default: 10,
      // The owner's third round, 3 (a), 2026-12-14 (rule d): bounded to 10.
      bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: 10 } },
      srsRow:
        'Ijazahs a Teacher may hold, at most (count; the add action hides at it and the server refuses one more)',
    });
    expect(seeded.get(KEY)).toBe(10);
  });

  it('refuses 0, a negative, a fraction and 11, and takes 1 and 10', () => {
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 10)).toBeUndefined();
    expect(settingRefusal(KEY, 11)).toBe('out_of_bounds');
    expect(settingRefusal(KEY, 0)).not.toBeUndefined();
    expect(settingRefusal(KEY, -1)).not.toBeUndefined();
    expect(settingRefusal(KEY, 1.5)).toBe('invalid');
  });

  it('is planted right after account_deletion_grace_days', () => {
    const keys = [...seeded.keys()];
    expect(keys[keys.indexOf('account_deletion_grace_days') + 1]).toBe(KEY);
  });
});

// 006:T054 (the country batch; SRS §3.14's rows of 2026-12-15, DEC-148, DEC-149, DEC-151): the
// instalment fee, the exchange rates and the pricing acts' limit, planted right after
// `notification_centre_enabled` (169 → 175, the two assessment fees now in US cents).
describe('the pricing settings (006:T054)', () => {
  const between = (min: number, max: number | null) => ({
    shape: 'number',
    value: { min, minExclusive: false, max },
  });

  it.each([
    [
      'instalment_base_piasters',
      'piasters',
      between(0, null),
      300,
      'Instalment fee: the base amount (EGP, per month, before the factor; 0 = no fee)',
    ],
    [
      'instalment_fee_factor_egypt',
      'count',
      between(0, 100),
      3,
      'Instalment fee: the factor in Egypt (whole number, 0 to 100)',
    ],
    [
      'instalment_fee_factor_abroad',
      'count',
      between(0, 100),
      5,
      'Instalment fee: the factor in every other country (whole number, 0 to 100)',
    ],
    [
      'exchange_rate_stale_hours',
      'hours',
      between(24, 720),
      48,
      'Exchange rates: hours without a new rate before Administrators are alerted (hours, 24 to 720)',
    ],
    [
      'exchange_rate_jump_percent',
      'percent',
      between(1, 100),
      10,
      'Exchange rates: the move from the last rate past which a new one waits for an Administrator (percent, 1 to 100)',
    ],
  ] as const)(
    '%s: unit %s, its bounds, its default and its own row',
    (key, unit, bounds, value, srsRow) => {
      expect(SETTINGS_REGISTRY[key]).toMatchObject({
        unit,
        bounds,
        group: 'booking',
        default: value,
        srsRow,
      });
      expect(seeded.get(key)).toBe(value);
      const { min, max } = bounds.value;
      expect(settingRefusal(key, min)).toBeUndefined();
      expect(settingRefusal(key, min - 1)).not.toBeUndefined();
      expect(settingRefusal(key, min + 0.5)).toBe('invalid');
      if (max !== null) {
        expect(settingRefusal(key, max)).toBeUndefined();
        expect(settingRefusal(key, max + 1)).not.toBeUndefined();
      }
    },
  );

  it('limits the pricing acts to 10 per 60 s', () => {
    expect(SETTINGS_REGISTRY['rate_limit_pricing_action']).toMatchObject({
      unit: 'rate_limit',
      group: 'rateLimits',
      default: { limit: 10, window_seconds: 60 },
    });
    expect(settingRefusal('rate_limit_pricing_action', { limit: 0, window_seconds: 60 })).not.toBe(
      undefined,
    );
  });

  it('holds no assessment fee in piasters any more', () => {
    for (const key of ['assessment_price_piasters', 'recitation_assessment_price_piasters']) {
      expect(registryKeys).not.toContain(key);
      expect(seeded.has(key)).toBe(false);
    }
  });

  it('plants the six right after notification_centre_enabled', () => {
    const keys = [...seeded.keys()];
    const at = keys.indexOf('notification_centre_enabled');
    expect(keys.slice(at + 1, at + 7)).toEqual([
      'instalment_base_piasters',
      'instalment_fee_factor_egypt',
      'instalment_fee_factor_abroad',
      'exchange_rate_stale_hours',
      'exchange_rate_jump_percent',
      'rate_limit_pricing_action',
    ]);
  });
});

// 002:T220: the settings that contradict each other (`platform/settings/setting-pairs.ts`).
describe('the rules between settings, over the defaults (002:T220)', () => {
  const defaults = Object.fromEntries(
    registryKeys.map((key) => [key, SETTINGS_REGISTRY[key]?.default]),
  );

  it.each(SETTING_PAIRS.map((pair) => [pair.code, pair] as const))(
    '%s binds keys the registry holds, and no default breaks it',
    (_, { keys, breaks }) => {
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.filter((key) => !registryKeys.includes(key))).toEqual([]);
      for (const key of keys) expect(breaks(defaults, defaults[key]), key).toBe(false);
    },
  );
});

// 002:T250 (SRS §3.14's row of 2026-12-22, DEC-165): every new booking, the first top switch, 0 or 1,
// default 1 (on), planted last (175 → 176).
describe('new_bookings_enabled (002:T250)', () => {
  const KEY = 'new_bookings_enabled';

  it('is 0 or 1, default 1, on the booking page, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'count',
      group: 'booking',
      default: 1,
      bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1 } },
      srsRow:
        'New bookings turned on (off: the phone shows no booking button and the server refuses every new booking, the paid assessment, the free assessment and a Package booked again; Packages already booked, their sessions, payments and renewals go on)',
    });
    expect(seeded.get(KEY)).toBe(1);
  });

  it('refuses 2, -1 and a fraction, and takes 0 and 1', () => {
    expect(settingRefusal(KEY, 0)).toBeUndefined();
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 2)).toBe('invalid');
    expect(settingRefusal(KEY, -1)).toBe('invalid');
    expect(settingRefusal(KEY, 0.5)).toBe('invalid');
  });
});

// 002:T284 (SRS §3.14's row of 2026-12-23, DEC-188): one device at a time, a top switch, 0 or 1, default
// 0 (off), planted last (178 → 179).
describe('one_device_enabled (002:T284)', () => {
  const KEY = 'one_device_enabled';

  it('is 0 or 1, default 0, on the accounts page, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'count',
      group: 'accounts',
      default: 0,
      bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1 } },
      srsRow:
        "One device at a time turned on (off: an account may be signed in on several devices at once; on: a sign-in ends the account's other sessions, once the device whose app is open has been asked, and the device it left says so)",
    });
    expect(seeded.get(KEY)).toBe(0);
  });

  it('refuses 2, -1 and a fraction, and takes 0 and 1', () => {
    expect(settingRefusal(KEY, 0)).toBeUndefined();
    expect(settingRefusal(KEY, 1)).toBeUndefined();
    expect(settingRefusal(KEY, 2)).toBe('invalid');
    expect(settingRefusal(KEY, -1)).toBe('invalid');
    expect(settingRefusal(KEY, 0.5)).toBe('invalid');
  });
});

// 004:T109 (SRS §3.14's row of 2026-12-23, DEC-189): how long a party who is alone stays after the join
// window, 0 or more whole minutes, default 5, planted last (179 → 180).
describe('attendance_wait_minutes (004:T109)', () => {
  const KEY = 'attendance_wait_minutes';

  it('is whole minutes, default 5, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'minutes',
      group: SETTINGS_REGISTRY['join_window_minutes']?.group,
      default: 5,
      srsRow: 'Wait after the join window for a party who is alone (minutes)',
    });
    expect(seeded.get(KEY)).toBe(5);
  });

  it('refuses -1 and a fraction, and takes 0', () => {
    expect(settingRefusal(KEY, 0)).toBeUndefined();
    expect(settingRefusal(KEY, -1)).toBe('invalid');
    expect(settingRefusal(KEY, 2.5)).toBe('invalid');
  });
});

// 005:T052 (SRS §3.14's row of 2026-12-24, DEC-192): the push that the other party waits, 0 (none) or
// more whole minutes after the start, default 2 (184 → 185).
describe('session_waiting_push_minutes (005:T052)', () => {
  const KEY = 'session_waiting_push_minutes';

  it('is whole minutes, default 2, bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY[KEY]).toMatchObject({
      unit: 'minutes',
      group: SETTINGS_REGISTRY['join_window_minutes']?.group,
      default: 2,
      srsRow: 'Push to a party who has not entered while the other waits (minutes after start)',
    });
    expect(seeded.get(KEY)).toBe(2);
  });

  it('takes 0, which sends none, and refuses -1 and a fraction', () => {
    expect(settingRefusal(KEY, 0)).toBeUndefined();
    expect(settingRefusal(KEY, -1)).toBe('invalid');
    expect(settingRefusal(KEY, 1.5)).toBe('invalid');
  });
});

// 004:T113 and T114 (SRS §3.14's rows of 2026-12-24, DEC-196, DEC-197): the hours a ruling may still be
// corrected in, and the least a move request leaves to answer it; 0 turns either off (185 → 187).
describe('ruling_revision_hours and move_request_answer_hours (004:T113, T114)', () => {
  const ROWS = [
    ['ruling_revision_hours', 24, 168],
    ['move_request_answer_hours', 6, 48],
  ] as const;

  it.each(ROWS)('%s is whole hours, default %i, 0 to %i', (key, fallback, most) => {
    expect(SETTINGS_REGISTRY[key]).toMatchObject({
      unit: 'hours',
      group: 'sessions',
      default: fallback,
      bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: most } },
    });
    expect(seeded.get(key)).toBe(fallback);
    expect(settingRefusal(key, 0)).toBeUndefined();
    expect(settingRefusal(key, most)).toBeUndefined();
    expect(settingRefusal(key, most + 1)).not.toBeUndefined();
    expect(settingRefusal(key, -1)).not.toBeUndefined();
    expect(settingRefusal(key, 1.5)).toBe('invalid');
  });
});

// 002:T285 (SRS §3.14's rows of 2026-12-24, DEC-190): the open device's answer to a sign-in on another
// and the waits after its refusals, planted beside one_device_enabled (180 → 184).
describe('sign_in_approval_seconds and the three waits after a refused sign-in (002:T285)', () => {
  it('are whole numbers on the accounts page, each bound to its own §3.14 row', () => {
    expect(SETTINGS_REGISTRY.sign_in_approval_seconds).toMatchObject({
      unit: 'seconds',
      group: 'accounts',
      default: 60,
      bounds: { shape: 'number', value: { min: 20, minExclusive: false, max: 120 } },
      srsRow:
        "Wait for the open device's answer to a sign-in on another (seconds; unanswered, the other device is refused while the app stays open; matters only while one device at a time is on)",
    });
    expect(SETTINGS_REGISTRY.sign_in_declined_first_wait_minutes).toMatchObject({
      unit: 'minutes',
      group: 'accounts',
      default: 2,
      bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: 60 } },
      srsRow:
        'Wait after the open device refuses a sign-in the first time, refused again unasked meanwhile while the app is open (minutes; matters only while one device at a time is on)',
    });
    expect(SETTINGS_REGISTRY.sign_in_declined_second_wait_minutes).toMatchObject({
      unit: 'minutes',
      group: 'accounts',
      default: 5,
      bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: 60 } },
      srsRow:
        'The same wait after a second refusal in a row (minutes; matters only while one device at a time is on)',
    });
    expect(SETTINGS_REGISTRY.sign_in_declined_third_wait_hours).toMatchObject({
      unit: 'hours',
      group: 'accounts',
      default: 24,
      bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: 72 } },
      srsRow:
        'The same wait after a third refusal in a row and every one after it, and how long with no refusal starts the count again (hours; matters only while one device at a time is on)',
    });
    expect(seeded.get('sign_in_approval_seconds')).toBe(60);
    expect(seeded.get('sign_in_declined_first_wait_minutes')).toBe(2);
    expect(seeded.get('sign_in_declined_second_wait_minutes')).toBe(5);
    expect(seeded.get('sign_in_declined_third_wait_hours')).toBe(24);
  });

  it.each([
    ['sign_in_approval_seconds', 20, 120, 19, 121],
    ['sign_in_declined_first_wait_minutes', 1, 60, 0, 61],
    ['sign_in_declined_second_wait_minutes', 1, 60, 0, 61],
    ['sign_in_declined_third_wait_hours', 1, 72, 0, 73],
  ])('%s takes %d to %d and refuses %d and %d', (key, least, most, under, over) => {
    expect(settingRefusal(key, least)).toBeUndefined();
    expect(settingRefusal(key, most)).toBeUndefined();
    expect(settingRefusal(key, under)).toBeDefined();
    expect(settingRefusal(key, over)).toBeDefined();
    expect(settingRefusal(key, least + 0.5)).toBe('invalid');
  });
});
