// 006:T033 of specs/006-programme (B-FA; FR-763; SRS DEC-94's, DEC-110's and DEC-116's notes of
// 2026-12-01; the owner, typed in the implementing session: «الزراير اللي هي محطوطة فوق لوحدها دي …
// وقفلها وفتحها يبقا على ٣ خطوات زي ما عملنا قبل كده / وأي زرار يتحط معاهم يبقى نفس النظام», «موافق
// على كله»): the top switches. `settings.list` names them (`topSwitches`, in order) so the panel draws
// them above the divider; `settings.update` of one of them carries the typed word of its action, the
// free offer's own words (FR-736, Q-f6), checked here: «تشغيل» / `turn on` to set 1, «إيقاف» /
// `turn off` to set 0. With no word, or with the other action's word, it is refused VALIDATION_FAILED
// (`confirmation_word` on the path `confirmation`) before anything is keyed, locked or written, with
// one line of the administrator, the key and the reason. 006:T038 (SRS DEC-126; FR-788; the review
// of d458a816): every other key takes the change's word, «تغيير» / `Change`, refused the same way
// with no word or with a switch's word; a switch refuses the change's word. Red first.
import type { PackageTrack } from '@ijazah/contracts';
import type { SettingSwitchWord } from '@ijazah/contracts/admin';
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotentRequest } from '../../platform/idempotency/idempotency.service.js';
import { SETTINGS_REGISTRY } from '../../platform/settings/registry.js';
import { createSettingsAdministration, TOP_SWITCHES } from './settings.service.js';

const TX = { tx: 'call' } as never;
const KEYED = { tx: 'keyed' };
const ADMIN = '0199d0a0-0000-7000-8000-00000000c033';
const REASON = 'ثغرة في الحجز';

function administration(before: unknown) {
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
    writerOn: () => ({
      valuesOf: async () => new Map(),
      update: async (key: string, value: unknown) => {
        reached.push(['update', key, value]);
        return { before };
      },
    }),
    retirePreProgrammeIjazahPackages: async (_tx: unknown, track?: PackageTrack) => {
      reached.push(['retire', track]);
      return 0;
    },
    lockProgrammeSwitch: async (_tx: unknown, track?: PackageTrack) => {
      reached.push(['lockSwitch', track]);
    },
  } as never);
  return { service, reached, lines };
}

// 006:T037 (B-MW; SRS §3.14, DEC-121, DEC-124): multiple weekly times and the three time changes join
// the top switches, after the later package's.
const TOP = [
  // 002:T250 (SRS §3.14, DEC-165): every new booking, the first.
  'new_bookings_enabled',
  // 002:T284 (SRS §3.14, DEC-188): one device at a time.
  'one_device_enabled',
  'programme_enabled',
  'recitation_programme_enabled',
  'book_again_enabled',
  // 006:T046 (B-MW; SRS DEC-127; FR-793; the owner's A3): the ijazah track's booking again, beside it.
  'ijazah_book_again_enabled',
  'multiple_weekly_times_enabled',
  'time_change_add_enabled',
  'time_change_swap_enabled',
  'time_change_remove_enabled',
  // 004:T089 (SRS §3.14, DEC-129): the chat's files.
  'chat_attachments_enabled',
  // R3 004:T094 (SRS §3.14, DEC-137): the chat's block, beside the chat's files.
  'chat_block_enabled',
  // 005:T029 (SRS §3.14, DEC-142): the notification centre.
  'notification_centre_enabled',
  // R1 T205 as amended (the reviewer's refinements (2); the owner's rule of one switch per feature at
  // the top of the settings): the Terms notice mail.
  'terms_notice_mail_enabled',
  // 004:T090 (R3; SRS §3.14, DEC-132): the move request.
  'move_request_enabled',
  'postponement_enabled',
  'makeup_end_placement_enabled',
  // 006:T048 (R4; SRS §3.14, DEC-139): the offer's stretch.
  'offer_stretch_enabled',
] as const;

async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  const thrown: unknown = await call.then(
    () => 'saved instead of refused',
    (error: unknown) => error,
  );
  expect(thrown).toBeInstanceOf(DomainError);
  return thrown as DomainError;
}

describe('settings.list’s top switches (006:T033, FR-763)', () => {
  it('names the sixteen top switches, in order, each a registry key of 0 or 1', async () => {
    const { service } = administration(0);
    const listed = await service.list(TX, ADMIN);
    expect(listed.topSwitches).toEqual([...TOP]);
    expect(TOP_SWITCHES).toEqual([...TOP]);
    for (const key of TOP) {
      expect(SETTINGS_REGISTRY[key]?.bounds).toEqual({
        shape: 'number',
        value: { min: 0, minExclusive: false, max: 1 },
      });
    }
  });
});

describe.each(TOP)('settings.update of the top switch %s (006:T033, FR-763)', (key) => {
  const change = (value: number, confirmation?: SettingSwitchWord) => ({
    key,
    value,
    reason: REASON,
    idempotencyKey: `settings-${key}-${value}-${confirmation ?? 'none'}`,
    ...(confirmation === undefined ? {} : { confirmation }),
  });

  it('turns it on with «تشغيل»', async () => {
    const { service, reached } = administration(0);
    await expect(service.update(TX, ADMIN, change(1, 'تشغيل'))).resolves.toMatchObject({
      key,
      after: 1,
    });
    expect(reached).toContainEqual(['update', key, 1]);
  });

  it('turns it off with «إيقاف»', async () => {
    const { service, reached } = administration(1);
    await expect(service.update(TX, ADMIN, change(0, 'إيقاف'))).resolves.toMatchObject({
      key,
      after: 0,
    });
    expect(reached).toContainEqual(['update', key, 0]);
  });

  it('takes the English words: «turn on» and «turn off»', async () => {
    const on = administration(0);
    await expect(on.service.update(TX, ADMIN, change(1, 'turn on'))).resolves.toMatchObject({
      after: 1,
    });
    const off = administration(1);
    await expect(off.service.update(TX, ADMIN, change(0, 'turn off'))).resolves.toMatchObject({
      after: 0,
    });
  });

  it('refuses a change with no word confirmation_word, keying, locking and writing nothing', async () => {
    const { service, reached, lines } = administration(1);
    const refused = await refusalOf(service.update(TX, ADMIN, change(0)));
    expect(refused.code).toBe('VALIDATION_FAILED');
    expect(refused.details).toEqual([{ path: 'confirmation', code: 'confirmation_word' }]);
    expect(isRefusalLogged(refused)).toBe(true);
    expect(reached).toEqual([]);
    expect(lines).toEqual([
      [{ adminId: ADMIN, key, reason: 'confirmation_word' }, 'A setting change was refused'],
    ]);
  });

  it('refuses the other action’s word: «إيقاف» to turn it on, «turn on» to turn it off', async () => {
    const on = administration(0);
    const refusedOn = await refusalOf(on.service.update(TX, ADMIN, change(1, 'إيقاف')));
    expect(refusedOn.details).toEqual([{ path: 'confirmation', code: 'confirmation_word' }]);
    expect(on.reached).toEqual([]);
    const off = administration(1);
    const refusedOff = await refusalOf(off.service.update(TX, ADMIN, change(0, 'turn on')));
    expect(refusedOff.details).toEqual([{ path: 'confirmation', code: 'confirmation_word' }]);
    expect(off.reached).toEqual([]);
  });

  it.each(['تغيير', 'Change'] as const)(
    'refuses the change’s word «%s» on it (006:T038), keying, locking and writing nothing',
    async (word) => {
      const { service, reached } = administration(1);
      const refused = await refusalOf(service.update(TX, ADMIN, change(0, word)));
      expect(refused.details).toEqual([{ path: 'confirmation', code: 'confirmation_word' }]);
      expect(reached).toEqual([]);
    },
  );
});

describe('settings.update of any other key, with the change’s word (006:T038, DEC-126)', () => {
  const ordinary = (confirmation?: SettingSwitchWord) => ({
    key: 'chat_page_size',
    value: 40,
    reason: REASON,
    idempotencyKey: `settings-chat-page-size-${confirmation ?? 'none'}`,
    ...(confirmation === undefined ? {} : { confirmation }),
  });

  it.each(['تغيير', 'Change'] as const)('changes chat_page_size with «%s»', async (word) => {
    const { service, reached } = administration(50);
    await expect(service.update(TX, ADMIN, ordinary(word))).resolves.toMatchObject({
      key: 'chat_page_size',
      after: 40,
    });
    expect(reached).toContainEqual(['update', 'chat_page_size', 40]);
  });

  it('refuses it with no word confirmation_word, keying and writing nothing, one line', async () => {
    const { service, reached, lines } = administration(50);
    const refused = await refusalOf(service.update(TX, ADMIN, ordinary()));
    expect(refused.code).toBe('VALIDATION_FAILED');
    expect(refused.details).toEqual([{ path: 'confirmation', code: 'confirmation_word' }]);
    expect(isRefusalLogged(refused)).toBe(true);
    expect(reached).toEqual([]);
    expect(lines).toEqual([
      [
        { adminId: ADMIN, key: 'chat_page_size', reason: 'confirmation_word' },
        'A setting change was refused',
      ],
    ]);
  });

  it.each(['تشغيل', 'turn on', 'إيقاف', 'turn off'] as const)(
    'refuses a switch’s word «%s» on it, keying and writing nothing',
    async (word) => {
      const { service, reached } = administration(50);
      const refused = await refusalOf(service.update(TX, ADMIN, ordinary(word)));
      expect(refused.details).toEqual([{ path: 'confirmation', code: 'confirmation_word' }]);
      expect(reached).toEqual([]);
    },
  );
});

// 006:T034 (B-FA lane k, third run; FR-764; SRS DEC-110's note; the owner's «ايوة صح», 2026-12-01): the
// two programme switches mean «creating new packages», so turning one on deactivates nothing: no
// retirement is asked and the change answers no `retiredPackages` (no `packages.retired_by_switch`
// entry). The switch's key is still taken first, as the create takes it. Red first.
describe('a creation switch turned on retires nothing (006:T034, FR-764)', () => {
  it.each(['programme_enabled', 'recitation_programme_enabled'] as const)(
    '%s from 0 to 1: the key, the write, and nothing retired',
    async (key) => {
      const { service, reached } = administration(0);
      const answer = await service.update(TX, ADMIN, {
        key,
        value: 1,
        reason: REASON,
        idempotencyKey: `settings-${key}-turn-on`,
        confirmation: 'تشغيل',
      });
      expect(answer).toEqual({ key, before: 0, after: 1, replayed: false });
      expect(reached).toEqual([
        ['runOn', TX],
        ['lockSwitch', key === 'programme_enabled' ? 'ijazah_track' : 'recitation'],
        ['update', key, 1],
      ]);
    },
  );
});
