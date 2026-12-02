// 006:T028 of specs/006-programme (B-FA; SRS DEC-116, FR-752; the conflict check's §2.4a; lane r's
// brief, «Points to hold»): `recitation_programme_enabled` is changed under its own advisory key, the
// ijazah switch under its own. 006:T034 (B-FA lane k, rule d; FR-764; SRS DEC-110's note): the
// switches mean «creating new packages», so a turn-on retires nothing: the retirement's cases are
// replaced by «nothing retired».
import type { PackageTrack } from '@ijazah/contracts';
import { describe, expect, it } from 'vitest';

import type { IdempotentRequest } from '../../platform/idempotency/idempotency.service.js';
import { createSettingsAdministration, type SettingsAdministration } from './settings.service.js';

const TX = { tx: 'call' } as never;
const KEYED = { tx: 'keyed' };
const ADMIN = '0199d0a0-0000-7000-8000-0000000028c1';
const REASON = 'تشغيل برنامج مسار التسميع';
const TURN_ON = {
  key: 'recitation_programme_enabled',
  value: 1,
  reason: REASON,
  idempotencyKey: 'settings-0199d0a0-2800',
};

function administration(before: unknown, { replay }: { readonly replay?: unknown } = {}) {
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
    lockProgrammeSwitch: async (tx: unknown, track?: PackageTrack) => {
      reached.push(['lockSwitch', tx, track]);
    },
  } as never);
  // 006:T033 (B-FA lane k, rule d; FR-763): a programme switch now carries its typed word.
  return { service: withItsWord(service), reached, lines };
}

describe('settings.update of the recitation programme’s switch (006:T028, FR-752)', () => {
  // 006:T034 (B-FA lane k, rule d; FR-764; SRS DEC-110's note): the turn-on retires nothing now; the
  // turn-on's retirement and its count line are removed with `retirePreProgrammeIjazahPackages`.
  it('turned on from 0: the recitation key and the write, nothing retired', async () => {
    const { service, reached, lines } = administration(0);
    expect(await service.update(TX, ADMIN, TURN_ON)).toEqual({
      key: 'recitation_programme_enabled',
      before: 0,
      after: 1,
      replayed: false,
    });
    expect(reached).toEqual([
      ['runOn', TX],
      ['lockSwitch', KEYED, 'recitation'],
      ['update', KEYED, 'recitation_programme_enabled', 1],
    ]);
    expect(lines).toEqual([
      [{ adminId: ADMIN, key: 'recitation_programme_enabled' }, 'A setting was changed'],
    ]);
  });

  it('turned off, or 1 over 1, retires nothing, its key still taken', async () => {
    for (const [before, value] of [
      [1, 0],
      [1, 1],
    ] as const) {
      const { service, reached } = administration(before);
      const answer = await service.update(TX, ADMIN, { ...TURN_ON, value });
      expect(answer).not.toHaveProperty('retiredPackages');
      expect(reached).toEqual([
        ['runOn', TX],
        ['lockSwitch', KEYED, 'recitation'],
        ['update', KEYED, 'recitation_programme_enabled', value],
      ]);
    }
  });

  it('the ijazah switch takes its own key, nothing retired (006:T034)', async () => {
    const { service, reached } = administration(0);
    await service.update(TX, ADMIN, { ...TURN_ON, key: 'programme_enabled' });
    expect(reached).toEqual([
      ['runOn', TX],
      ['lockSwitch', KEYED, 'ijazah_track'],
      ['update', KEYED, 'programme_enabled', 1],
    ]);
  });

  it('a replay answers the first change and does nothing again', async () => {
    const first = { key: 'recitation_programme_enabled', before: 0, after: 1 };
    const { service, reached } = administration(0, { replay: first });
    expect(await service.update(TX, ADMIN, TURN_ON)).toEqual({ ...first, replayed: true });
    expect(reached).toEqual([['runOn', TX]]);
  });
});

/** 006:T033 (B-FA lane k, rule d; FR-763): each change with the typed word of its value. */
function withItsWord(service: SettingsAdministration): SettingsAdministration {
  return {
    ...service,
    update: (tx, adminId, asked) =>
      service.update(tx, adminId, {
        ...asked,
        confirmation: asked.value === 1 ? 'تشغيل' : 'إيقاف',
      }),
  };
}
