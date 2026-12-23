// T024 of specs/005-certification — the administrator surface's `settings` namespace as this
// module's router serves it (contracts/admin-surface.md, `settings.list` and `settings.update`;
// FR-624; SRS FR-ADMIN-9, DEC-73; research R-410; the note under T024). Written before the router,
// run red against its stub. Both procedures are the administrator kind: they refuse an anonymous
// caller and an unverified second factor, reaching no service and writing nothing; the session's
// administrator is the actor. `list` runs under the signed-in default limit and is audited
// `settings.listed` on the reader; `update` under `rate_limit_settings_update`, keyed, a reason
// required, audited `setting.changed` on the key (`setting` + the key) with the reason and the
// value before and after; a replay records no entry, and a refusal none. What the actions do is
// `settings.service.spec.ts`'s.
import { describe, expect, it } from 'vitest';

import type { AuditRecord } from '../../platform/audit/audit-writer.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
import { createLogger } from '../../platform/logging/logger.js';
import {
  type AdminSession,
  type AdminSurfaceServices,
  createAdminContext,
} from '../../surfaces/context.js';
import {
  createAdminCallerFactory,
  createAdminRouter,
  toErrorShape,
} from '../../surfaces/procedures.js';
import { unusedAdminServices } from '../../surfaces/services.fixtures.js';
import { settingsAdminRouter } from './settings.router.js';
import { createSettingsAdministration, type SettingsAdministration } from './settings.service.js';

const ADMIN = '0199d0a0-0000-7000-8000-00000000a024';
const KEY = 'settings-update-key-for-the-spec-03';
const REASON = 'سبب التعديل';
const TX = { tx: 'admin' };

const log = createLogger({ level: 'info', destination: { write: () => undefined } });
const router = createAdminRouter({ settings: settingsAdminRouter });
const callerFor = createAdminCallerFactory(router);
type Caller = ReturnType<typeof callerFor>;

const ITEM = {
  key: 'chat_page_size',
  value: 50,
  default: 50,
  bounds: { shape: 'number', value: { min: 1, minExclusive: false, max: null } },
  unit: 'count',
  group: 'notifications',
  srsRow: 'Chat page size (messages)',
};

// 006:T038 (DEC-126): every change carries its typed word, «تغيير» on a key that is not a switch.
const UPDATE = {
  key: 'chat_page_size',
  value: 40,
  reason: REASON,
  idempotencyKey: KEY,
  confirmation: 'تغيير',
} as const;

function surface({
  replayed = false,
  refusal,
  answer = { key: 'chat_page_size', before: 50, after: 40 },
  real,
}: {
  readonly replayed?: boolean;
  readonly refusal?: Error;
  // 006:T033 (B-FA lane k): the real administration over a stand-in writer, for the word's cases.
  readonly real?: SettingsAdministration;
  // 006:T002 (rule d): what the service answers, the switch's turn-on with its count among them.
  readonly answer?: Readonly<Record<string, unknown>>;
} = {}) {
  const reached: unknown[][] = [];
  const settings = {
    list: async (tx: unknown, adminId: string) => {
      reached.push(['list', tx, adminId]);
      return { items: [{ ...ITEM, schema: 'not on the list' }] };
    },
    update: async (tx: unknown, adminId: string, input: unknown) => {
      reached.push(['update', tx, adminId, input]);
      if (refusal !== undefined) throw refusal;
      return { ...answer, replayed };
    },
  };
  const services = new Proxy(unusedAdminServices, {
    get: (target, name, receiver) =>
      name === 'settings' ? (real ?? settings) : Reflect.get(target, name, receiver),
  }) as AdminSurfaceServices;
  const written: AuditRecord[] = [];
  const counted: unknown[][] = [];
  const as = (session: AdminSession | null): Caller =>
    callerFor(
      createAdminContext({
        session,
        log,
        administration: {
          transactions: {
            run: async <T>(work: (tx: typeof TX) => Promise<T>): Promise<T> => work(TX),
          },
          auditWriter: {
            write: async (_tx: typeof TX, record: AuditRecord) => {
              written.push(record);
            },
          },
        } as never,
        services,
        rateLimiter: {
          check: async (key: string, subject: unknown, procedure: string) => {
            counted.push([key, subject, procedure]);
          },
        } as unknown as RateLimiter,
        clientAddress: '203.0.113.9',
      }),
    );
  return {
    reached,
    written,
    counted,
    as,
    verified: () => as({ adminId: ADMIN, sessionId: ADMIN, mfaVerified: true }),
  };
}

async function bodyOf(call: Promise<unknown>): Promise<{ code: string; details?: unknown }> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (thrown === undefined) throw new Error('expected a refusal');
  return toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body as {
    code: string;
    details?: unknown;
  };
}

const calls = {
  'settings.list': (caller: Caller) => caller.settings.list(),
  'settings.update': (caller: Caller) => caller.settings.update(UPDATE),
} as const;

type Path = keyof typeof calls;
const PATHS = Object.keys(calls) as Path[];

const limits: Record<Path, string> = {
  'settings.list': 'rate_limit_signed_in_default',
  'settings.update': 'rate_limit_settings_update',
};

describe('the administrator kind', () => {
  it.each(PATHS)(
    '%s refuses an anonymous caller (UNAUTHENTICATED) and an unverified second factor (MFA_REQUIRED), reaching nothing',
    async (path) => {
      const s = surface();
      expect((await bodyOf(calls[path](s.as(null)))).code).toBe('UNAUTHENTICATED');
      expect(
        (await bodyOf(calls[path](s.as({ adminId: ADMIN, sessionId: ADMIN, mfaVerified: false }))))
          .code,
      ).toBe('MFA_REQUIRED');
      expect(s.reached).toEqual([]);
      expect(s.written).toEqual([]);
    },
  );

  it.each(PATHS)('%s is counted under its limit, the administrator as subject', async (path) => {
    const s = surface();
    await calls[path](s.verified());
    expect(s.counted).toEqual([[limits[path], { kind: 'administrator', adminId: ADMIN }, path]]);
  });
});

describe('settings.list (FR-624)', () => {
  it('answers every setting the service lists, audited settings.listed on the reader', async () => {
    const s = surface();
    expect(await s.verified().settings.list()).toEqual({ items: [ITEM] });
    expect(s.reached).toEqual([['list', TX, ADMIN]]);
    expect(s.written).toEqual([
      { action: 'settings.listed', targetType: 'admin', targetId: ADMIN, adminId: ADMIN },
    ]);
  });
});

describe('settings.update (FR-624)', () => {
  it('changes through the service and answers the key and the value, audited setting.changed on the key with the reason, before and after', async () => {
    const s = surface();
    expect(await calls['settings.update'](s.verified())).toEqual({
      key: 'chat_page_size',
      value: 40,
    });
    expect(s.reached).toEqual([['update', TX, ADMIN, UPDATE]]);
    expect(s.written).toEqual([
      {
        action: 'setting.changed',
        targetType: 'setting',
        targetId: 'chat_page_size',
        reason: REASON,
        before: { value: 50 },
        after: { value: 40 },
        adminId: ADMIN,
      },
    ]);
  });

  it('a replay answers the first change and records no second entry', async () => {
    const s = surface({ replayed: true });
    expect(await calls['settings.update'](s.verified())).toEqual({
      key: 'chat_page_size',
      value: 40,
    });
    expect(s.reached).toHaveLength(1);
    expect(s.written).toEqual([]);
  });

  it('refuses a change with no reason, or a blank one, before the service, writing nothing', async () => {
    const s = surface();
    const { reason: _reason, ...noReason } = UPDATE;
    expect((await bodyOf(s.verified().settings.update(noReason as never))).code).toBe(
      'VALIDATION_FAILED',
    );
    expect((await bodyOf(s.verified().settings.update({ ...UPDATE, reason: '  ' }))).code).toBe(
      'VALIDATION_FAILED',
    );
    expect(s.reached).toEqual([]);
    expect(s.written).toEqual([]);
    await calls['settings.update'](s.verified());
    expect(s.reached).toHaveLength(1);
  });

  it('answers the service’s refusal with its code, auditing nothing', async () => {
    const s = surface({
      refusal: new DomainError('VALIDATION_FAILED', undefined, {
        details: [{ path: 'value', code: 'out_of_bounds' }],
      }),
    });
    expect(await bodyOf(calls['settings.update'](s.verified()))).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'value', code: 'out_of_bounds' }],
    });
    expect(s.written).toEqual([]);
  });
});

// 006:T002 (SRS DEC-110; the note under T002, Q-3 (a)(a)): the switch's turn-on. 006:T034 (B-FA lane
// k, rule d; FR-764; SRS DEC-110's note): it is audited `setting.changed` alone now (the
// `packages.retired_by_switch` cases are removed with the retirement; the real administration's case
// is the 006:T034 describe below); a replay records nothing.
describe('settings.update of the programme’s switch (006:T002, Q-3)', () => {
  const TURN_ON = { key: 'programme_enabled', value: 1, reason: REASON, idempotencyKey: KEY };
  const TURNED_ON = { key: 'programme_enabled', before: 0, after: 1 };

  it('a replay of the turn-on records nothing', async () => {
    const s = surface({ answer: TURNED_ON, replayed: true });
    await s.verified().settings.update(TURN_ON);
    expect(s.written).toEqual([]);
  });
});

// 006:T033 of specs/006-programme (B-FA lane k; FR-763; the owner's top switches, «موافق على كله»,
// 2026-12-01): through the real administration over a stand-in writer, a top switch's change with
// no word, or with the other action's word, answers VALIDATION_FAILED `confirmation_word` on
// `confirmation`, writing nothing and recording no audit entry; with its word it is saved and audited
// as every change; `settings.list` answers the top switches. Written before the rule, run red first.
describe('settings.update of a top switch with its typed word (006:T033, FR-763)', () => {
  function real(before: unknown) {
    const writes: unknown[] = [];
    const administration = createSettingsAdministration({
      log: { info: () => undefined },
      idempotency: {
        runOn: async <T>(tx: never, _request: unknown, effect: (tx: never) => Promise<T>) => ({
          outcome: await effect(tx),
          replayed: false,
        }),
      },
      writerOn: () => ({
        valuesOf: async () => new Map(),
        update: async (key: string, value: unknown) => {
          writes.push([key, value]);
          return { before };
        },
      }),
      retirePreProgrammeIjazahPackages: async () => 0,
      lockProgrammeSwitch: async () => undefined,
    } as never);
    return { s: surface({ real: administration }), writes };
  }
  const OFF = { key: 'book_again_enabled', value: 0, reason: REASON, idempotencyKey: KEY };

  it('refuses a turn-off with no word confirmation_word: nothing written, no audit entry', async () => {
    const { s, writes } = real(1);
    expect(await bodyOf(s.verified().settings.update(OFF))).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'confirmation', code: 'confirmation_word' }],
    });
    expect(writes).toEqual([]);
    expect(s.written).toEqual([]);
  });

  it('refuses the other action’s word: «تشغيل» to turn it off, nothing written, no audit entry', async () => {
    const { s, writes } = real(1);
    expect(
      await bodyOf(s.verified().settings.update({ ...OFF, confirmation: 'تشغيل' })),
    ).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'confirmation', code: 'confirmation_word' }],
    });
    expect(writes).toEqual([]);
    expect(s.written).toEqual([]);
  });

  it('saves it with «إيقاف», audited setting.changed with the reason, before and after', async () => {
    const { s, writes } = real(1);
    expect(await s.verified().settings.update({ ...OFF, confirmation: 'إيقاف' })).toEqual({
      key: 'book_again_enabled',
      value: 0,
    });
    expect(writes).toEqual([['book_again_enabled', 0]]);
    expect(s.written).toEqual([
      {
        action: 'setting.changed',
        targetType: 'setting',
        targetId: 'book_again_enabled',
        reason: REASON,
        before: { value: 1 },
        after: { value: 0 },
        adminId: ADMIN,
      },
    ]);
  });

  // 006:T038 (SRS DEC-126; FR-788; the review of d458a816): any other key takes «تغيير» / `Change`.
  const PLAIN = { key: 'chat_page_size', value: 40, reason: REASON, idempotencyKey: KEY };

  it('refuses another key with no word confirmation_word (006:T038): nothing written, no audit entry', async () => {
    const { s, writes } = real(50);
    expect(await bodyOf(s.verified().settings.update(PLAIN))).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'confirmation', code: 'confirmation_word' }],
    });
    expect(writes).toEqual([]);
    expect(s.written).toEqual([]);
  });

  it('refuses a switch’s word «تشغيل» on another key (006:T038): nothing written, no audit entry', async () => {
    const { s, writes } = real(50);
    expect(
      await bodyOf(s.verified().settings.update({ ...PLAIN, confirmation: 'تشغيل' })),
    ).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'confirmation', code: 'confirmation_word' }],
    });
    expect(writes).toEqual([]);
    expect(s.written).toEqual([]);
  });

  it.each(['تغيير', 'Change'] as const)(
    'saves another key with «%s» (006:T038), audited setting.changed',
    async (word) => {
      const { s, writes } = real(50);
      expect(await s.verified().settings.update({ ...PLAIN, confirmation: word })).toEqual({
        key: 'chat_page_size',
        value: 40,
      });
      expect(writes).toEqual([['chat_page_size', 40]]);
      expect(s.written.map(({ action }) => action)).toEqual(['setting.changed']);
    },
  );

  it('answers the top switches on settings.list, in order', async () => {
    const { s } = real(1);
    const listed = await s.verified().settings.list();
    expect(listed.topSwitches).toEqual([
      // 002:T250 (rule d; DEC-165): every new booking, the first.
      'new_bookings_enabled',
      // 002:T284 (DEC-188): one device at a time.
      'one_device_enabled',
      'programme_enabled',
      'recitation_programme_enabled',
      'book_again_enabled',
      // 006:T046 (rule d; FR-793): the ijazah track's booking again, beside it.
      'ijazah_book_again_enabled',
      // 006:T037 (B-MW): the four switches of multiple weekly times.
      'multiple_weekly_times_enabled',
      'time_change_add_enabled',
      'time_change_swap_enabled',
      'time_change_remove_enabled',
      // 004:T089 (rule d): the chat's files.
      'chat_attachments_enabled',
      // R3 004:T094 (rule d): the chat's block.
      'chat_block_enabled',
      // 005:T029 (rule d): the notification centre.
      'notification_centre_enabled',
      // R1 T205 as amended (rule d): the Terms notice mail.
      'terms_notice_mail_enabled',
      // 004:T090 (R3): the move request.
      'move_request_enabled',
      'postponement_enabled',
      'makeup_end_placement_enabled',
      // 006:T048 (R4, rule d): the offer's stretch.
      'offer_stretch_enabled',
    ]);
  });
});

// 006:T034 (B-FA lane k, third run; FR-764; SRS DEC-110's note): a creation switch's turn-on is audited
// as every change, `setting.changed` alone; no `packages.retired_by_switch` entry. Red first.
describe('a creation switch turned on through the real administration (006:T034, FR-764)', () => {
  it('records setting.changed alone', async () => {
    const administration = createSettingsAdministration({
      log: { info: () => undefined },
      idempotency: {
        runOn: async <T>(tx: never, _request: unknown, effect: (tx: never) => Promise<T>) => ({
          outcome: await effect(tx),
          replayed: false,
        }),
      },
      writerOn: () => ({
        valuesOf: async () => new Map(),
        update: async () => ({ before: 0 }),
      }),
      retirePreProgrammeIjazahPackages: async () => 0,
      lockProgrammeSwitch: async () => undefined,
    } as never);
    const s = surface({ real: administration });
    await s.verified().settings.update({
      key: 'programme_enabled',
      value: 1,
      reason: REASON,
      idempotencyKey: KEY,
      confirmation: 'تشغيل',
    });
    expect(s.written.map(({ action }) => action)).toEqual(['setting.changed']);
  });
});
