// T113 — the admin module reads settings for the whole system (FR-034, R-MONEY-12, R-PROC-11).
//
// Every operational number is read from the `settings` table, through the kernel's
// `SettingsReader`, and never replaced by a constant: a key that is not there, or whose value does
// not match what the caller expects, throws `SettingError`. Nothing is cached, so a change made in
// the admin panel applies to the next read (SRS §3.14, prospective changes). The store is a fake
// here; the query is one `findUnique` in `settings.repository.ts`.
//
// T024 of specs/005-certification (FR-624; research R-410; the note under T024): the panel's
// `settings.list` and `settings.update`, `createSettingsAdministration`, over a stand-in writer and
// a stand-in idempotency. `list` answers every registry key with what the registry says of it and
// the value stored; `update` is refused through the registry's `settingRefusal` (one code per
// reason, `unknown` included) before anything is keyed or written, writes the schema's value
// through the writer with the administrator, keyed `settings.update`, and answers the value before
// and after; a replay writes nothing. Lines carry the administrator, the key and the refusal, never
// a value.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotentRequest } from '../../platform/idempotency/idempotency.service.js';
import { SETTINGS_REGISTRY } from '../../platform/settings/registry.js';
import { SettingError } from '../../platform/settings/settings-reader.js';
import {
  createSettingsAdministration,
  type ListedSetting,
  type SettingsAdministration,
  SettingsService,
  type StoredSettings,
  TOP_SWITCHES,
} from './settings.service.js';

function storeOf(values: Record<string, unknown>, changed: Record<string, Date> = {}) {
  const reads: string[] = [];
  const store: StoredSettings = {
    valueOf: async (key) => {
      reads.push(key);
      return Object.hasOwn(values, key) ? values[key] : undefined;
    },
    // R1 T205 as amended: the row's updated_at, by key.
    changedAtOf: async (key) => changed[key],
  };
  return { store, reads, values };
}

const hours = z.number().int().positive();

describe('reading a setting (T113)', () => {
  it('answers the stored value, as the caller’s schema reads it', async () => {
    const { store } = storeOf({ idempotency_key_ttl_hours: 24 });
    await expect(new SettingsService(store).read('idempotency_key_ttl_hours', hours)).resolves.toBe(
      24,
    );
  });

  it('fails closed on a key that is not stored, naming the key', async () => {
    const { store } = storeOf({});
    const failure = await new SettingsService(store)
      .read('idempotency_key_ttl_hours', hours)
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SettingError);
    expect(failure).toMatchObject({ key: 'idempotency_key_ttl_hours', problem: 'missing' });
  });

  it('fails closed on a value the schema refuses, and never echoes the value', async () => {
    const { store } = storeOf({ idempotency_key_ttl_hours: 'twenty-four' });
    const failure = await new SettingsService(store)
      .read('idempotency_key_ttl_hours', hours)
      .catch((error: unknown) => error);
    expect(failure).toMatchObject({ key: 'idempotency_key_ttl_hours', problem: 'invalid' });
    expect(String((failure as Error).message)).not.toContain('twenty-four');
  });

  it('fails closed on a stored JSON null rather than reading it as no limit', async () => {
    const { store } = storeOf({ idempotency_key_ttl_hours: null });
    await expect(
      new SettingsService(store).read('idempotency_key_ttl_hours', hours),
    ).rejects.toMatchObject({ problem: 'invalid' });
  });

  it('reads the store every time, so a change applies to the next read', async () => {
    const { store, reads, values } = storeOf({ idempotency_key_ttl_hours: 24 });
    const settings = new SettingsService(store);
    await expect(settings.read('idempotency_key_ttl_hours', hours)).resolves.toBe(24);
    values['idempotency_key_ttl_hours'] = 48;
    await expect(settings.read('idempotency_key_ttl_hours', hours)).resolves.toBe(48);
    expect(reads).toEqual(['idempotency_key_ttl_hours', 'idempotency_key_ttl_hours']);
  });
});

// R1 T205 as amended (the reviewer's refinements (1)): the instant a setting last changed, its row's
// `updated_at` on the database's clock, read through the reader the modules hold; it fails closed as
// `read` does when no row holds the key.
describe('when a setting last changed (R1 T205)', () => {
  it('answers its row’s updated_at', async () => {
    const at = new Date('2026-12-13T09:30:00.000Z');
    const { store } = storeOf({ terms_version: '2026-12' }, { terms_version: at });
    await expect(new SettingsService(store).changedAt('terms_version')).resolves.toEqual(at);
  });

  it('throws SettingError missing when no row holds the key, never a date in its place', async () => {
    const failure = await new SettingsService(storeOf({}).store)
      .changedAt('terms_version')
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(SettingError);
    expect(failure).toMatchObject({ key: 'terms_version', problem: 'missing' });
  });
});

const ADMIN = '0199d0a0-0000-7000-8000-00000000a024';
const TX = { tx: 'admin' } as never;
const KEY = 'settings-update-key-for-the-spec-02';
const REASON = 'سبب التعديل';

function administration({
  replay,
  stored = { chat_page_size: 50 },
}: { readonly replay?: unknown; readonly stored?: Record<string, unknown> } = {}) {
  const reached: unknown[][] = [];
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
        reached.push(['runOn', tx]);
        if (replay !== undefined) return { outcome: replay as T, replayed: true };
        return { outcome: await effect(tx), replayed: false };
      },
    },
    writerOn: (tx: unknown) => ({
      valuesOf: async (keys: readonly string[]) => {
        reached.push(['valuesOf', tx, keys]);
        return new Map(Object.entries(stored).filter(([key]) => keys.includes(key)));
      },
      update: async (key: string, value: unknown, adminId: string) => {
        reached.push(['update', tx, key, value, adminId]);
        return { before: stored[key] };
      },
    }),
  } as never);
  return { service, reached, keyed, lines };
}

const itemOf = (items: readonly ListedSetting[], key: string) =>
  items.find((item) => item.key === key);

// R1 T205 as amended (the reviewer's refinements (2)): the list carries the Terms notice the bound
// reader answers (`terms-notice-view.ts`), read on the call's transaction; none bound, none carried.
describe('settings.list’s Terms notice (R1 T205 as amended)', () => {
  const notice = {
    version: '2026-12',
    effectiveOn: '2026-12-27T09:30:00Z',
    mailed: 120,
    toMail: 300,
    dailyCap: 50,
    daysLeft: 9,
    nextRunAt: '2026-12-13T10:20:00.000Z',
    capWarning: false,
  };

  it('carries the notice read on the call’s transaction', async () => {
    const read: unknown[] = [];
    const service = createSettingsAdministration({
      log: { info: () => undefined },
      idempotency: { runOn: async () => ({ outcome: undefined, replayed: false }) },
      writerOn: () => ({ valuesOf: async () => new Map() }),
      termsNotice: async (tx: unknown) => {
        read.push(tx);
        return notice;
      },
    } as never);
    await expect(service.list(TX, ADMIN)).resolves.toMatchObject({ termsNotice: notice });
    expect(read).toEqual([TX]);
  });

  it('carries none when no reader is bound', async () => {
    const listed = await administration().service.list(TX, ADMIN);
    expect(listed).not.toHaveProperty('termsNotice');
  });
});

describe('settings.list (T024)', () => {
  it("answers every registry key, in its order, with the registry's default, bounds, unit, group and SRS row and the value stored", async () => {
    const { service, reached } = administration({
      stored: { chat_page_size: 50, attendance_threshold_pct: 80 },
    });
    const { items } = await service.list(TX, ADMIN);
    const keys = Object.keys(SETTINGS_REGISTRY);
    expect(items.map((item) => item.key)).toEqual(keys);
    for (const item of items) {
      const entry = SETTINGS_REGISTRY[item.key]!;
      const { bounds, unit, group, srsRow } = entry;
      expect(item).toEqual({
        key: item.key,
        value: item.value,
        default: entry.default,
        bounds,
        unit,
        group,
        srsRow,
      });
    }
    expect(itemOf(items, 'chat_page_size')?.value).toBe(50);
    expect(itemOf(items, 'attendance_threshold_pct')?.value).toBe(80);
    // A key no row holds is answered null, never a stand-in value.
    expect(itemOf(items, 'join_window_minutes')?.value).toBeNull();
    expect(reached).toEqual([['valuesOf', TX, keys]]);
  });

  // B49's Q-A1 (a) (FR-624: «value, default, unit»): the default is the registry's (the seed's
  // value), never the value stored, and stands where no row holds the key.
  it('answers the default from the registry, apart from the value stored', async () => {
    const { service } = administration({ stored: { attendance_threshold_pct: 80 } });
    const { items } = await service.list(TX, ADMIN);
    expect(itemOf(items, 'attendance_threshold_pct')).toMatchObject({ value: 80, default: 70 });
    expect(itemOf(items, 'join_window_minutes')).toMatchObject({ value: null, default: 10 });
    expect(itemOf(items, 'rate_limit_settings_update')).toMatchObject({
      value: null,
      default: { limit: 10, window_seconds: 60 },
    });
  });
});

describe('settings.update (T024)', () => {
  it('writes the value through the writer with the administrator, keyed settings.update, and answers before and after', async () => {
    const { service, reached, keyed, lines } = administration();
    expect(
      await service.update(TX, ADMIN, {
        key: 'chat_page_size',
        value: 40,
        reason: REASON,
        idempotencyKey: KEY,
        confirmation: 'تغيير',
      }),
    ).toEqual({ key: 'chat_page_size', before: 50, after: 40, replayed: false });
    expect(keyed).toEqual([
      {
        scope: 'settings.update',
        key: KEY,
        actorId: ADMIN,
        input: { key: 'chat_page_size', value: 40, reason: REASON },
      },
    ]);
    expect(reached).toEqual([
      ['runOn', TX],
      ['update', TX, 'chat_page_size', 40, ADMIN],
    ]);
    expect(lines).toEqual([[{ adminId: ADMIN, key: 'chat_page_size' }, 'A setting was changed']]);
  });

  it('stores the value as its schema reads it', async () => {
    const { service, reached } = administration({
      stored: { rate_limit_settings_update: { limit: 10, window_seconds: 60 } },
    });
    await service.update(TX, ADMIN, {
      key: 'rate_limit_settings_update',
      value: { limit: 5, window_seconds: 60, burst: 3 },
      reason: REASON,
      idempotencyKey: KEY,
      confirmation: 'تغيير',
    });
    expect(reached[1]).toEqual([
      'update',
      TX,
      'rate_limit_settings_update',
      { limit: 5, window_seconds: 60 },
      ADMIN,
    ]);
  });

  it.each([
    ['unknown', 'no_such_setting', 40, 'key'],
    ['invalid', 'chat_page_size', 'forty', 'value'],
    // The schema admits 150; the percent's ceiling (100) refuses it.
    ['out_of_bounds', 'attendance_threshold_pct', 150, 'value'],
    // 002:T209 (the owner's answer of 2026-12-14, third round, 3 (a)): ten at most.
    ['out_of_bounds', 'teacher_ijazahs_max', 11, 'value'],
  ] as const)(
    'refuses %s VALIDATION_FAILED through settingRefusal, before anything is keyed or written, logging no value',
    async (reason, key, value, path) => {
      const { service, reached, lines } = administration();
      const failure = await service
        .update(TX, ADMIN, { key, value, reason: REASON, idempotencyKey: KEY })
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(DomainError);
      expect(failure).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: [{ path, code: reason }],
      });
      expect(isRefusalLogged(failure)).toBe(true);
      expect(reached).toEqual([]);
      expect(lines).toEqual([[{ adminId: ADMIN, key, reason }, 'A setting change was refused']]);
    },
  );

  it('a replay answers the first change and writes nothing', async () => {
    const { service, reached, lines } = administration({
      replay: { key: 'chat_page_size', before: 50, after: 40 },
    });
    expect(
      await service.update(TX, ADMIN, {
        key: 'chat_page_size',
        value: 40,
        reason: REASON,
        idempotencyKey: KEY,
        confirmation: 'تغيير',
      }),
    ).toEqual({ key: 'chat_page_size', before: 50, after: 40, replayed: true });
    expect(reached).toEqual([['runOn', TX]]);
    expect(lines).toEqual([]);
  });
});

// 006:T002 (SRS DEC-110; the note under T002, Q-3 (a)(a)): `programme_enabled` changed under its
// advisory key. 006:T034 (B-FA lane k, rule d; FR-764; SRS DEC-110's note): a turn-on retires nothing
// now; the retirement's cases (the count, its line) are replaced by «nothing retired».
describe('settings.update of the programme’s switch (006:T002, Q-3)', () => {
  function switchAdministration(before: unknown, { replay }: { readonly replay?: unknown } = {}) {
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
          if (replay !== undefined) return { outcome: replay as T, replayed: true };
          return { outcome: await effect(KEYED as never), replayed: false };
        },
      },
      writerOn: (tx: unknown) => ({
        valuesOf: async () => new Map(),
        update: async (key: string, value: unknown) => {
          reached.push(['update', tx, key, value]);
          return { before };
        },
      }),
      // 006:T004 (Q-D1 (a)): the programme switch's advisory key, catalog's.
      lockProgrammeSwitch: async (tx: unknown) => {
        reached.push(['lockSwitch', tx]);
      },
    } as never);
    // 006:T033 (B-FA lane k, rule d; FR-763): a programme switch now carries its typed word.
    return { service: withItsWord(service), reached, lines };
  }

  const KEYED = { tx: 'keyed' };
  const TURN_ON = { key: 'programme_enabled', value: 1, reason: REASON, idempotencyKey: KEY };

  it('turned on from 0 or from no value: the key, the write, nothing retired, one line (006:T034)', async () => {
    for (const before of [0, undefined]) {
      const { service, reached, lines } = switchAdministration(before);
      expect(await service.update(TX, ADMIN, TURN_ON)).toEqual({
        key: 'programme_enabled',
        before,
        after: 1,
        replayed: false,
      });
      expect(reached).toEqual([
        ['runOn', TX],
        ['lockSwitch', KEYED],
        ['update', KEYED, 'programme_enabled', 1],
      ]);
      expect(lines).toEqual([
        [{ adminId: ADMIN, key: 'programme_enabled' }, 'A setting was changed'],
      ]);
    }
  });

  it('turned off, retires nothing and answers no count', async () => {
    const { service, reached } = switchAdministration(1);
    const answer = await service.update(TX, ADMIN, { ...TURN_ON, value: 0 });
    expect(answer).toEqual({ key: 'programme_enabled', before: 1, after: 0, replayed: false });
    expect(reached).not.toContainEqual(['retire', KEYED]);
  });

  it('0 written where it was off or unset retires nothing', async () => {
    for (const before of [0, undefined]) {
      const { service, reached } = switchAdministration(before);
      await service.update(TX, ADMIN, { ...TURN_ON, value: 0 });
      expect(reached).not.toContainEqual(['retire', KEYED]);
    }
  });

  it('1 written over 1 retires nothing', async () => {
    const { service, reached } = switchAdministration(1);
    await service.update(TX, ADMIN, TURN_ON);
    expect(reached).not.toContainEqual(['retire', KEYED]);
  });

  it('another key set to 1 retires nothing', async () => {
    const { service, reached } = switchAdministration(0);
    await service.update(TX, ADMIN, { ...TURN_ON, key: 'slot_release_buffer_weeks' });
    expect(reached).not.toContainEqual(['retire', KEYED]);
  });

  // 006:T004 (Q-D1 (a), the owner's «موافق على الاتنين (أ)», 2026-11-22): every write of the switch
  // takes its advisory key on the keyed transaction before the write, so a create of an old-style
  // ijazah package, which takes it before reading the switch, never crosses the turn-on.
  it('takes the switch’s key on the keyed transaction before writing it, turned off too', async () => {
    for (const value of [0, 1]) {
      const { service, reached } = switchAdministration(value === 1 ? 0 : 1);
      await service.update(TX, ADMIN, { ...TURN_ON, value });
      expect(reached.slice(0, 3)).toEqual([
        ['runOn', TX],
        ['lockSwitch', KEYED],
        ['update', KEYED, 'programme_enabled', value],
      ]);
    }
  });

  it('takes no switch key for another key', async () => {
    const { service, reached } = switchAdministration(0);
    await service.update(TX, ADMIN, { ...TURN_ON, key: 'slot_release_buffer_weeks' });
    expect(reached).not.toContainEqual(['lockSwitch', KEYED]);
  });

  it('a replay of the turn-on does nothing again and answers the first change', async () => {
    const first = { key: 'programme_enabled', before: 0, after: 1 };
    const { service, reached, lines } = switchAdministration(0, { replay: first });
    expect(await service.update(TX, ADMIN, TURN_ON)).toEqual({ ...first, replayed: true });
    expect(reached).toEqual([['runOn', TX]]);
    expect(lines).toEqual([]);
  });
});

/**
 * 006:T033 (B-FA lane k, rule d; FR-763): each change with the typed word of its value; 006:T038
 * (DEC-126): any key that is not a top switch with the change's word.
 */
function withItsWord(service: SettingsAdministration): SettingsAdministration {
  return {
    ...service,
    update: (tx, adminId, asked) =>
      service.update(tx, adminId, {
        ...asked,
        confirmation: TOP_SWITCHES.includes(asked.key)
          ? asked.value === 1
            ? 'تشغيل'
            : 'إيقاف'
          : 'تغيير',
      }),
  };
}
