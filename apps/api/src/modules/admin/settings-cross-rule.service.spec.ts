// 006:T037 of specs/006-programme (B-MW; SRS §3.14's `next_month_cutoff_hours` row, DEC-124; the
// owner's §D 28): the cross-setting rule. The next month's cut-off hours stay below the next-month
// section's days × 24, so a request can still be sent while the section shows. A change of either
// key that would break it is refused CONFLICT (`next_month_cutoff_outside_window` on the path
// `value`), with one line of the administrator, the key and the reason, before the key's row is
// written; the other key's value is the one stored, read after both rows are locked in key order
// (the owner's §H 42). A change that keeps it is written as any other, and no other key reads or
// locks the pair. Written before the rule, run red first, each case on its own.
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotentRequest } from '../../platform/idempotency/idempotency.service.js';
import { SettingError } from '../../platform/settings/settings-reader.js';
import { createSettingsAdministration } from './settings.service.js';

const TX = { tx: 'call' } as never;
const KEYED = { tx: 'keyed' };
const ADMIN = '0199d0a0-0000-7000-8000-00000000c037';
const REASON = 'ضبط قسم الشهر القادم';
const CUTOFF = 'next_month_cutoff_hours';
const DAYS = 'next_month_section_days';

function administration(stored: Readonly<Record<string, unknown>>) {
  const reached: unknown[][] = [];
  const lines: unknown[][] = [];
  const service = createSettingsAdministration({
    log: { info: (fields: unknown, message?: string) => void lines.push([fields, message]) },
    idempotency: {
      runOn: async <T>(
        tx: never,
        _request: IdempotentRequest,
        effect: (tx: never) => Promise<T>,
      ) => {
        reached.push(['runOn', tx]);
        return { outcome: await effect(KEYED as never), replayed: false };
      },
    },
    writerOn: (tx: unknown) => ({
      valuesOf: async () => {
        throw new Error('the pair is read under its lock only');
      },
      lockedValuesOf: async (keys: readonly string[]) => {
        reached.push(['lockedValuesOf', tx, [...keys]]);
        return new Map(
          keys.filter((key) => key in stored).map((key) => [key, stored[key]] as const),
        );
      },
      update: async (key: string, value: unknown) => {
        reached.push(['update', key, value]);
        return { before: stored[key] };
      },
    }),
    lockProgrammeSwitch: async () => {
      reached.push(['lockSwitch']);
    },
  } as never);
  return { service, reached, lines };
}

const change = (key: string, value: number) => ({
  key,
  value,
  reason: REASON,
  idempotencyKey: `settings-cross-${key}-${value}`,
  confirmation: 'تغيير' as const,
});

async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  const thrown: unknown = await call.then(
    () => 'saved instead of refused',
    (error: unknown) => error,
  );
  expect(thrown).toBeInstanceOf(DomainError);
  return thrown as DomainError;
}

function expectRefused(
  refused: DomainError,
  reached: unknown[][],
  lines: unknown[][],
  key: string,
): void {
  expect(refused.code).toBe('CONFLICT');
  expect(refused.details).toEqual([{ path: 'value', code: 'next_month_cutoff_outside_window' }]);
  expect(isRefusalLogged(refused)).toBe(true);
  expect(reached.filter(([step]) => step === 'update')).toEqual([]);
  expect(lines).toEqual([
    [
      { adminId: ADMIN, key, reason: 'next_month_cutoff_outside_window' },
      'A setting change was refused',
    ],
  ]);
}

describe('settings.update of next_month_cutoff_hours (006:T037, DEC-124)', () => {
  it('writes 167 under 7 days (167 < 168), reading the days under the pair’s lock on the keyed transaction', async () => {
    const { service, reached } = administration({ [CUTOFF]: 48, [DAYS]: 7 });
    await expect(service.update(TX, ADMIN, change(CUTOFF, 167))).resolves.toMatchObject({
      key: CUTOFF,
      before: 48,
      after: 167,
    });
    expect(reached).toContainEqual(['lockedValuesOf', KEYED, [CUTOFF, DAYS]]);
    expect(reached).toContainEqual(['update', CUTOFF, 167]);
  });

  it('refuses 168 under 7 days (not below 168), writing nothing', async () => {
    const { service, reached, lines } = administration({ [CUTOFF]: 48, [DAYS]: 7 });
    expectRefused(
      await refusalOf(service.update(TX, ADMIN, change(CUTOFF, 168))),
      reached,
      lines,
      CUTOFF,
    );
  });

  it('refuses 25 under 1 day (25 ≥ 24), writing nothing', async () => {
    const { service, reached, lines } = administration({ [CUTOFF]: 10, [DAYS]: 1 });
    expectRefused(
      await refusalOf(service.update(TX, ADMIN, change(CUTOFF, 25))),
      reached,
      lines,
      CUTOFF,
    );
  });

  it('fails closed when the days are not stored: SettingError, writing nothing', async () => {
    const { service, reached } = administration({ [CUTOFF]: 48 });
    await expect(service.update(TX, ADMIN, change(CUTOFF, 24))).rejects.toBeInstanceOf(
      SettingError,
    );
    expect(reached.filter(([step]) => step === 'update')).toEqual([]);
  });
});

describe('settings.update of next_month_section_days (006:T037, DEC-124)', () => {
  it('writes 3 days under a 48-hour cut-off (48 < 72)', async () => {
    const { service, reached } = administration({ [CUTOFF]: 48, [DAYS]: 7 });
    await expect(service.update(TX, ADMIN, change(DAYS, 3))).resolves.toMatchObject({
      key: DAYS,
      before: 7,
      after: 3,
    });
    expect(reached).toContainEqual(['lockedValuesOf', KEYED, [DAYS, CUTOFF]]);
    expect(reached).toContainEqual(['update', DAYS, 3]);
  });

  it('refuses 2 days under a 48-hour cut-off (48 is not below 48), writing nothing', async () => {
    const { service, reached, lines } = administration({ [CUTOFF]: 48, [DAYS]: 7 });
    expectRefused(
      await refusalOf(service.update(TX, ADMIN, change(DAYS, 2))),
      reached,
      lines,
      DAYS,
    );
  });

  it('refuses 1 day under a 100-hour cut-off, writing nothing', async () => {
    const { service, reached, lines } = administration({ [CUTOFF]: 100, [DAYS]: 7 });
    expectRefused(
      await refusalOf(service.update(TX, ADMIN, change(DAYS, 1))),
      reached,
      lines,
      DAYS,
    );
  });
});

describe('settings.update of any other key (006:T037)', () => {
  it('reads neither of the pair: time_request_answer_hours 168 is written as before', async () => {
    const { service, reached } = administration({ [CUTOFF]: 167, [DAYS]: 1 });
    await expect(
      service.update(TX, ADMIN, change('time_request_answer_hours', 168)),
    ).resolves.toMatchObject({ after: 168 });
    expect(reached.filter(([step]) => step === 'lockedValuesOf')).toEqual([]);
  });
});
