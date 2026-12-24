// T113: settings reading, the admin module's implementation of the kernel's `SettingsReader`
// (FR-034, R-MONEY-12, R-API-4).
//
// One rule: a value is answered only when it is stored and the caller's schema accepts it;
// otherwise the read throws `SettingError` (fails closed). Nothing is cached, so a change made in
// the admin panel applies from the next read (SRS §3.14).
import type { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import {
  SETTINGS_REGISTRY,
  type SettingEntry,
  type SettingRefusal,
  settingRefusal,
} from '../../platform/settings/registry.js';
import { settingPairsOf } from '../../platform/settings/setting-pairs.js';
import {
  type SettingChanges,
  SettingError,
  type SettingsReader,
} from '../../platform/settings/settings-reader.js';
import type { PackageTrack } from '@ijazah/contracts';
import {
  freeOfferEndWord,
  freeOfferStartWord,
  settingChangeWord,
  type SettingPairRefusal,
  type SettingPairWarning,
  type SettingSwitchWord,
} from '@ijazah/contracts/admin';

import {
  BOOK_AGAIN_SETTING,
  IJAZAH_BOOK_AGAIN_SETTING,
  NEW_BOOKINGS_SETTING,
} from '../booking/index.js';
import { PROGRAMME_ENABLED_SETTINGS } from '../catalog/index.js';
import { ONE_DEVICE_SETTING } from '../identity/index.js';
import type { TermsNoticeView } from './terms-notice-view.js';

/** Where stored values come from: `settings.repository.ts`, or a fake in a spec. */
export interface StoredSettings {
  /** The stored JSON value, or undefined when the key is not stored. */
  valueOf(key: string): Promise<unknown>;
  /** R1 T205 as amended: the row's `updated_at` (the database's clock), or undefined with no row. */
  changedAtOf(key: string): Promise<Date | undefined>;
}

export class SettingsService implements SettingsReader, SettingChanges {
  readonly #store: StoredSettings;

  constructor(store: StoredSettings) {
    this.#store = store;
  }

  async read<T>(key: string, schema: z.ZodType<T>): Promise<T> {
    const stored = await this.#store.valueOf(key);
    if (stored === undefined) throw new SettingError(key, 'missing');
    const parsed = schema.safeParse(stored);
    if (!parsed.success) throw new SettingError(key, 'invalid');
    return parsed.data;
  }

  /**
   * R1 T205 as amended (the reviewer's refinements (1)): when `key`'s value last changed, its row's
   * `updated_at`, written on the database's clock by a change that stores another value
   * (`settings.repository.ts`). Fails closed as `read` does: no row, `SettingError` `missing`.
   */
  async changedAt(key: string): Promise<Date> {
    const changed = await this.#store.changedAtOf(key);
    if (changed === undefined) throw new SettingError(key, 'missing');
    return changed;
  }
}

// T024 of specs/005-certification (FR-624; SRS FR-ADMIN-9, §3.14; research R-410; the note under
// T024, Q-X1 (a), Q-S1 (a)): the panel's `settings.list` and `settings.update`, on the
// administrator kind's transaction (contracts/admin-surface.md, `settings.*`).
//
// `list` answers every key of the kernel's registry, in its order, with its default (the registry's,
// which is the seed's value; B49's Q-A1 (a)), bounds, unit, group and SRS row and the value stored
// (null where no row holds it), read in one statement.
//
// `update` is refused VALIDATION_FAILED through the registry's `settingRefusal`, one code per
// reason (`unknown` on the path `key`; `invalid` and `out_of_bounds` on `value`), logged with the
// administrator, the key and the reason, before anything is keyed or written. Otherwise it is keyed
// `settings.update` on the call's transaction (`runOn`; a replay answers the first change and
// writes nothing) and writes the value as the key's schema reads it through the writer, which names
// the administrator and answers the value it replaced, read under the row's lock
// (`settings.repository.ts`). It answers the key and the values before and after, for the audit
// entry the router records. No line carries a value: a change logs the administrator and the key. A
// change applies from the next read of the key (nothing is cached), except the signed-in default's
// limit, which the limiter holds up to 60 s (`platform/guards/rate-limit.guard.ts`).

/**
 * A JSON value as the contract's `z.json()` reads it (its lists mutable), so what the service answers
 * is what the procedures' schemas take, and the audit entry's snapshot too.
 */
export type SettingJson =
  string | number | boolean | null | SettingJson[] | { [key: string]: SettingJson };

/** A value a change stores: JSON, never null (every registry schema refuses it). */
export type StoredValue = Exclude<SettingJson, null>;

/** The settings table, as the panel's two procedures reach it: `settings.repository.ts`. */
export interface SettingsWriter {
  valuesOf(keys: readonly string[]): Promise<ReadonlyMap<string, unknown>>;
  /** 006:T037, 002:T220: `valuesOf` after the keys' rows are locked in key order (`brokenRules`). */
  lockedValuesOf(keys: readonly string[]): Promise<ReadonlyMap<string, unknown>>;
  update(key: string, value: StoredValue, adminId: string): Promise<{ readonly before: unknown }>;
}

export interface SettingsAdministrationDependencies {
  /** The kernel's idempotency, keyed on the administrator kind's transaction (`runOn`). */
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'runOn'>;
  readonly log: Pick<Logger, 'info'>;
  /** The writer on the call's transaction (`new SettingsRepository(tx)`, bound in `index.ts`). */
  readonly writerOn: (tx: Transaction) => SettingsWriter;
  /**
   * 006:T004 (SRS DEC-110; Q-D1 (a)): catalog's programme-switch advisory key, taken on the keyed
   * transaction before `programme_enabled` is written, ahead of its row (kernel.md, the 006:T004
   * row; bound in `index.ts`). 006:T034 (FR-764): every create takes it too, so a create and a
   * switch-off never cross.
   */
  readonly lockProgrammeSwitch: (tx: Transaction, track?: PackageTrack) => Promise<void>;
  /**
   * R1 T205 as amended (the reviewer's refinements (2)): the Terms notice the page shows by
   * `terms_version` (`terms-notice-view.ts`), read on the call's transaction; bound in `index.ts`.
   * Unbound, the list carries none.
   */
  readonly termsNotice?: (tx: Transaction) => Promise<TermsNoticeView | null>;
}

/** One setting as `settings.list` answers it (contracts/admin/settings.ts, `adminSetting`). */
export interface ListedSetting extends Omit<SettingEntry, 'schema'> {
  readonly key: string;
  readonly value: SettingJson;
}

/** What a change asked: `settings.update`'s input, as its contract parsed it. */
export interface SettingChangeAsked {
  readonly key: string;
  readonly value: SettingJson;
  readonly reason: string;
  readonly idempotencyKey: string;
  /** 006:T033 (FR-763): the typed word; 006:T038 (DEC-126): required on every key. */
  readonly confirmation?: SettingSwitchWord;
  /** 002:T220: the warnings he has read and accepts; no part of the change the key names. */
  readonly acceptedWarnings?: SettingPairWarning[];
}

/** What a change did, for the router's audit entry and the answer; the key's stored outcome. */
export type SettingChange = {
  readonly key: string;
  readonly before: SettingJson;
  readonly after: SettingJson;
};

export interface SettingsAdministration {
  list(
    tx: Transaction,
    adminId: string,
  ): Promise<{
    readonly items: ListedSetting[];
    readonly topSwitches: string[];
    /** R1 T205 as amended: the Terms notice, null when its settings cannot be read. */
    readonly termsNotice?: TermsNoticeView | null;
  }>;
  update(
    tx: Transaction,
    adminId: string,
    asked: SettingChangeAsked,
  ): Promise<SettingChange & { readonly replayed: boolean }>;
}

const UPDATE_SCOPE = 'settings.update';

/** 006:T002 (SRS §3.14, DEC-94; I-3): the programme's switch's «on» (006:T034: creation's). */
const PROGRAMME_ON = 1;

/**
 * 006:T028 (B-FA; SRS DEC-116, FR-752): the track whose programme switch `key` is, or null for any
 * other key: `programme_enabled` the ijazah track's, `recitation_programme_enabled` recitation's.
 */
function switchTrackOf(key: string): PackageTrack | null {
  const tracks = Object.keys(PROGRAMME_ENABLED_SETTINGS) as PackageTrack[];
  return tracks.find((track) => PROGRAMME_ENABLED_SETTINGS[track] === key) ?? null;
}

/**
 * 006:T033 (B-FA; FR-763; SRS DEC-94's, DEC-110's and DEC-116's notes; the owner's top switches,
 * «وأي زرار يتحط معاهم يبقى نفس النظام», 2026-12-01): the settings page's top switches, in the order
 * the panel draws them above the divider, each turned on and off with the typed word of its action.
 */
export const TOP_SWITCHES: readonly string[] = [
  // 002:T250 (SRS §3.14, DEC-165): every new booking, read by booking's `new-bookings.ts`.
  NEW_BOOKINGS_SETTING,
  // 002:T284 (SRS §3.14, DEC-188): one device at a time, read by identity's `session.service.ts`.
  ONE_DEVICE_SETTING,
  PROGRAMME_ENABLED_SETTINGS.ijazah_track,
  PROGRAMME_ENABLED_SETTINGS.recitation,
  BOOK_AGAIN_SETTING,
  // 006:T046 (B-MW; SRS DEC-127; FR-793; the owner's A3): the ijazah track's booking again, beside it.
  IJAZAH_BOOK_AGAIN_SETTING,
  // 006:T037 (B-MW; SRS §3.14, DEC-121, DEC-124): multiple weekly times and the three time changes,
  // registry keys of 0 or 1 read by booking's later tasks (T039–T042).
  'multiple_weekly_times_enabled',
  'time_change_add_enabled',
  'time_change_swap_enabled',
  'time_change_remove_enabled',
  // 004:T089 (SRS §3.14, DEC-129): the chat's files, read by `POST /uploads/chat`.
  'chat_attachments_enabled',
  // R3 004:T094 (SRS §3.14, DEC-137): the chat's block, read by `chat.block` and `chat.list`.
  'chat_block_enabled',
  // 005:T029 (SRS §3.14, DEC-142): the notification centre, read by `notifications.*`.
  'notification_centre_enabled',
  // R1 T205 as amended (the reviewer's refinements (2); the owner's rule of one switch per feature at
  // the top of the settings): the Terms notice mail, read by identity's `terms-notice.sweep.ts`.
  'terms_notice_mail_enabled',
  // 004:T090 (R3; SRS §3.14, DEC-132, R3 (b)): the move request, read by `sessions.cancellation`.
  'move_request_enabled',
  'postponement_enabled',
  'makeup_end_placement_enabled',
  // 006:T048 (R4; SRS §3.14, DEC-139): the offer's stretch, read by booking's `offer-stretch.service.ts`.
  'offer_stretch_enabled',
];

/** 006:T033 (FR-763, FR-736's words, Q-f6): a top switch's words for 1 (on) and for 0 (off). */
const SWITCH_WORDS: Readonly<Record<'on' | 'off', readonly string[]>> = {
  on: freeOfferStartWord.options,
  off: freeOfferEndWord.options,
};

/** 006:T038 (SRS DEC-126; FR-788): any other key's word, «تغيير» / `Change`. */
const CHANGE_WORDS: readonly string[] = settingChangeWord.options;

/**
 * 006:T033 (FR-763): whether a change of `key` to `value` lacks its typed word: a top switch with no
 * word, or with another action's (judged after the registry's refusals, so a switch's `value` is 0
 * or 1). 006:T038 (DEC-126): any other key with no word, or with a switch's.
 */
function lacksItsWord(key: string, value: SettingJson, confirmation?: string): boolean {
  const words = !TOP_SWITCHES.includes(key)
    ? CHANGE_WORDS
    : value === PROGRAMME_ON
      ? SWITCH_WORDS.on
      : SWITCH_WORDS.off;
  return confirmation === undefined || !words.includes(confirmation);
}

/** 006:T033 (FR-763): the word's refusal, on the path `confirmation`. */
const WORD_REFUSAL = 'confirmation_word';

/**
 * 002:T220 (006:T037's rule grown to a table; SRS §3.14, DEC-124; the owner's §D 28 and decision 20 of
 * 2026-12-16): the rules of `SETTING_PAIRS` a change of `key` to `after` breaks, refusals and warnings
 * apart. Every key those rules bind is locked in key order, in one statement, before the others' values
 * are read (`lockedValuesOf`, the owner's §H 42), so two administrators changing two sides at once run
 * one after the other and the second reads the first's value. The others are parsed as their schemas read
 * them (fails closed: a missing or unreadable one throws `SettingError`). A key no rule binds takes no
 * lock beyond its own row's.
 */
async function brokenRules(
  writer: SettingsWriter,
  key: string,
  after: StoredValue,
): Promise<{ readonly refused: SettingPairRefusal[]; readonly warned: SettingPairWarning[] }> {
  const refused: SettingPairRefusal[] = [];
  const warned: SettingPairWarning[] = [];
  const rules = settingPairsOf(key);
  if (rules.length === 0) return { refused, warned };
  const others = [...new Set(rules.flatMap(({ keys }) => keys))].filter((other) => other !== key);
  const stored = await writer.lockedValuesOf([key, ...others]);
  const values: Record<string, unknown> = { [key]: after };
  for (const other of others) {
    const value = stored.get(other);
    if (value === undefined) throw new SettingError(other, 'missing');
    const parsed = (SETTINGS_REGISTRY[other] as SettingEntry).schema.safeParse(value);
    if (!parsed.success) throw new SettingError(other, 'invalid');
    values[other] = parsed.data;
  }
  for (const rule of rules) {
    if (!rule.breaks(values, stored.get(key))) continue;
    if (rule.kind === 'refuse') refused.push(rule.code);
    else warned.push(rule.code);
  }
  return { refused, warned };
}

/** Where a refusal points: the key the registry does not name, or the value. */
const REFUSAL_PATH: Readonly<Record<SettingRefusal, 'key' | 'value'>> = {
  unknown: 'key',
  invalid: 'value',
  out_of_bounds: 'value',
};

export function createSettingsAdministration({
  idempotency,
  log,
  writerOn,
  lockProgrammeSwitch,
  termsNotice,
}: SettingsAdministrationDependencies): SettingsAdministration {
  return {
    list: async (tx) => {
      const keys = Object.keys(SETTINGS_REGISTRY);
      const values = await writerOn(tx).valuesOf(keys);
      const items = keys.map((key): ListedSetting => {
        const {
          bounds,
          unit,
          group,
          srsRow,
          default: fallback,
        } = SETTINGS_REGISTRY[key] as SettingEntry;
        return {
          key,
          value: (values.get(key) ?? null) as SettingJson,
          default: fallback,
          bounds,
          unit,
          group,
          srsRow,
        };
      });
      const topSwitches = [...TOP_SWITCHES];
      // R1 T205 as amended: the Terms notice, when a reader of it is bound.
      if (termsNotice === undefined) return { items, topSwitches };
      return { items, topSwitches, termsNotice: await termsNotice(tx) };
    },

    update: async (
      tx,
      adminId,
      { key, value, reason, idempotencyKey, confirmation, acceptedWarnings = [] },
    ) => {
      /** 002:T220: one line a code, one detail a code; the throw rolls the keyed call back. */
      const contradicted = (path: 'value' | 'acceptedWarnings', codes: readonly string[]) => {
        for (const code of codes) {
          log.info({ adminId, key, reason: code }, 'A setting change was refused');
        }
        return markRefusalLogged(
          new DomainError('CONFLICT', undefined, {
            details: codes.map((code) => ({ path, code })),
          }),
        );
      };
      let passed: readonly SettingPairWarning[] = [];
      const refusal = settingRefusal(key, value);
      if (refusal !== undefined) {
        log.info({ adminId, key, reason: refusal }, 'A setting change was refused');
        throw markRefusalLogged(
          new DomainError('VALIDATION_FAILED', undefined, {
            details: [{ path: REFUSAL_PATH[refusal], code: refusal }],
          }),
        );
      }
      // 006:T033 (FR-763): before anything is keyed, locked or written (kernel.md's row).
      if (lacksItsWord(key, value, confirmation)) {
        log.info({ adminId, key, reason: WORD_REFUSAL }, 'A setting change was refused');
        throw markRefusalLogged(
          new DomainError('VALIDATION_FAILED', undefined, {
            details: [{ path: 'confirmation', code: WORD_REFUSAL }],
          }),
        );
      }
      const after = (SETTINGS_REGISTRY[key] as SettingEntry).schema.parse(value) as StoredValue;
      const { outcome, replayed } = await idempotency.runOn(
        tx,
        {
          scope: UPDATE_SCOPE,
          key: idempotencyKey,
          actorId: adminId,
          input: { key, value, reason },
        },
        async (keyed): Promise<SettingChange> => {
          // 006:T004 (Q-D1 (a)): the switch's key before its row, as a create takes it.
          // 006:T028 (FR-752): each track's switch its own key.
          const track = switchTrackOf(key);
          if (track !== null) await lockProgrammeSwitch(keyed, track);
          const writer = writerOn(keyed);
          // 006:T037 (DEC-124), 002:T220: before the row is written, refusals before warnings.
          const { refused, warned } = await brokenRules(writer, key, after);
          if (refused.length > 0) throw contradicted('value', refused);
          const unread = warned.filter((code) => !acceptedWarnings.includes(code));
          if (unread.length > 0) throw contradicted('acceptedWarnings', unread);
          passed = warned;
          const { before } = await writer.update(key, after, adminId);
          // 006:T034 (FR-764; SRS DEC-110's note): a turn-on deactivates nothing.
          return { key, before: before as SettingJson, after };
        },
      );
      if (!replayed) {
        log.info(
          { adminId, key, ...(passed.length === 0 ? {} : { acceptedWarnings: [...passed] }) },
          'A setting was changed',
        );
      }
      return { ...outcome, replayed };
    },
  };
}
