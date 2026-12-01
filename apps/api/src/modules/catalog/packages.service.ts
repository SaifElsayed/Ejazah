// T018 (FR-311, FR-312, FR-314, FR-315, R-218; app-surface.md "`teacher.packages` — catalog"): the
// teacher's packages. The procedures admit an approved teacher, payout account verified or not,
// since drafting comes before publishing; `published` is the visibility predicate's answer for the
// teacher as a student of the session's gender would get it, asked through identity's entry
// (`isPublishedTeacher`), the same question `teacher.profile.get` asks, so the two never differ
// (FR-315, spec.md "drafting needs no published flag"; the owner's decision of 2026-11-02).
//
// - `create` writes a package on a subject that is one of the teacher's `teacher_subjects`
//   (`SUBJECT_NOT_APPROVED` otherwise, FR-311, FR-PROFILE-11 as amended), keyed through the kernel's
//   idempotency, so a retry answers the first outcome.
// - `update` changes the caller's own package only: another teacher's id answers NOT_FOUND and
//   writes nothing (PR #109's review, M3). Deactivation and reactivation are always allowed
//   (FR-314), but for 006:T002's (SRS DEC-110, FR-PROFILE-3 as amended): while `programme_enabled`
//   is on, an old-style ijazah-track package (`is_programme = false`) is not reactivated, CONFLICT
//   with the detail `programme_switch_on`; the switch is read after the account's lock. Once the
//   package has an enrollment, a new track or a new length is refused (`PACKAGE_FROZEN`, FR-312),
//   asked through T020's port; the same value is no change. The count,
//   the price and the state still change, and a new price reaches later purchases only, since an
//   enrollment keeps its own snapshot of the terms.
// - `list` answers each package with its price per session from `packages/money` (R-212), its
//   confirmed enrollments and whether it is frozen, asked of the port once for all of them.
// - 003:T113 (SRS DEC-88, FR-PROFILE-2 as amended; Q-T113 (a)): `averagePrice` is the editor's
//   average price per session of the other teachers' active packages on the asked track and
//   length, counting only teachers the visibility predicate shows a student of the session's gender
//   (the teacher's own), each package's `perSession` averaged half up in `packages/money`. Fewer
//   such teachers than the setting `price_average_min_teachers` (seed 3, read at each request;
//   Q-T113-k) answer nothing, so no single teacher's price is exposed; a setting outside 2 to 100
//   refuses the read. It decides nothing and takes no lock.
// - 006:T004 (FR-704, FR-704a; R-503; Q-B2 settled, DEC-110; Q-5 (a)): a programme package takes
//   its three prices and no count, length or total (the shape check, `VALIDATION_FAILED` on a
//   field of the other shape). While `programme_enabled` is on, a new ijazah-track package, or a
//   track turned to `ijazah_track` (with its prices, the package then a programme one), is a
//   programme package only: today's shape answers CONFLICT `programme_switch_on`; while it is off,
//   no programme package is made (`programme_disabled`) and ijazah-track packages are made as
//   today. A programme package is created or made active only while the assessment's price is
//   above 0 (`assessment_fee_unset`; a draft allowed). A recitation package reads no setting. On
//   the ijazah track the average counts a programme package by its price of the asked length.
//   These settings are read after the account's lock. Q-D1 (a) (the owner, 2026-11-22): a new
//   old-style ijazah-track package takes the switch's advisory key (`lockProgrammeSwitch`) before
//   the account's lock, and `settings.update` of `programme_enabled` takes it before it writes, so a
//   create and the turn-on never cross (kernel.md, the 006:T004 row; `tests/db-integrity/
//   packages.spec.ts`, both orders). An edit whose input could give an active old-style package
//   (its track turned to `ijazah_track` without prices, or `isActive` set) takes the key too,
//   before the account's lock (the owner's «موافق على التلاتة (أ)», 2026-11-22).
//
// THE LOCKS (T005's rules, the owner's decisions of 2026-11-01). Lock, then read:
// - `create` inserts a row referencing the teacher's `users` row, so it locks the account first
//   (rule 2), then the application's `teacher_profiles` row, and only then reads the subjects. A
//   revocation of the approval takes no lock of its own but moves that row before it removes the
//   subjects, so a create either commits first or waits and then reads the subjects gone; the same
//   two locks, in the same order, as a credential's approval (T142, T164).
// - `update` locks the teacher's account before it reads the package and asks whether it is
//   enrolled. An enrollment, the package's first included, is inserted only by `checkout.pay`
//   (T036), which locks the student's and the teacher's accounts in one `lockRows(tx, 'users',
//   [student, teacher])` call before it reads the package (the note under T036); the hold (T033)
//   inserts none. So an edit and a first enrollment never cross: either the edit commits first and
//   the payment reads the new terms, or the edit reads the enrollment and refuses. Packages need
//   no lock of their own (`LockedTable` has none).
// - `list` decides nothing and takes no lock.
// - 006:T002 (Q-3 (a)(a)): `retirePreProgrammeIjazahPackages`, the switch's turn-on on the setting
//   change's transaction, locks the account of every teacher holding an old-style ijazah package in
//   one `lockRows(tx, 'users', …)` call, then deactivates them; a reactivation locks the same
//   account before it reads the switch, so the two never cross (`tests/db-integrity/packages.spec.ts`).
import {
  type PackageTrack,
  type PackagesAveragePriceInput,
  type PackagesAveragePriceOutput,
  type PackagesCreateInput,
  type PackageRenewalRefusal,
  type PackagesListOutput,
  type PackagesSetRenewalInput,
  type PackagesSetRenewalOutput,
  type PackagesUpdateInput,
  priceAverageMinTeachers,
  type ProgrammePrices,
  type ProgrammeStartRefusal,
  type SessionLengthMinutes,
  sessionLengthMinutes,
  type TeacherPackage,
} from '@ijazah/contracts';
import { average, perSession, piasters, type Piasters, toPlainNumber } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { markRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { Logger } from '../../platform/logging/logger.js';
import { assessmentPricePiasters, programmeEnabled } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { CatalogUse, PackageEnrollmentCounts } from './catalog-use.port.js';
import type {
  FixedTerms,
  NewPackageRow,
  PackageChange,
  PackageRow,
  PeerPackageRow,
  PeerPackagesQuery,
  ProgrammePriceRow,
  ProgrammeTerms,
  TeacherPackageRow,
} from './packages.repository.js';

/** 003:T113 (SRS DEC-88, §3.14; Q-T113-k): the fewest other teachers the average is shown over. */
export const PRICE_AVERAGE_MIN_TEACHERS_SETTING = 'price_average_min_teachers';

/**
 * 006:T002 (Q-3 (a)(a), DEC-110): what the switch's turn-on reads, locks and writes, on its
 * transaction. 006:T028 (B-FA; SRS DEC-116, FR-752): of the track whose switch turns on, the ijazah
 * track's by default.
 */
export interface PreProgrammeRetirementStore {
  /** The teachers of every old-style package of the track, active or not, ascending. */
  preProgrammeIjazahOwners(tx: Transaction, track?: PackageTrack): Promise<string[]>;
  /** Locks the accounts' `users` rows, in id order, in one statement. */
  lockAccounts(tx: Transaction, userIds: readonly string[]): Promise<void>;
  /** Deactivates every active old-style package of the track; how many it did. */
  deactivatePreProgrammeIjazah(tx: Transaction, track?: PackageTrack): Promise<number>;
}

/**
 * 006:T002 (Q-3 (a)(a), DEC-110): the switch's turn-on, on the setting change's transaction. Locks
 * the account of every teacher holding an old-style ijazah package, active or not, in one call,
 * then deactivates the active ones in one update, and answers how many. A reactivation locks the
 * same account before it reads the switch (`update`), so the two never cross: a reactivation that
 * read the switch off commits first and this update then deactivates it, or it waits for this
 * transaction and reads the switch on. Turning the switch off reactivates none.
 */
export async function retirePreProgrammeIjazahPackages(
  store: PreProgrammeRetirementStore,
  tx: Transaction,
  track: PackageTrack = 'ijazah_track',
): Promise<number> {
  await store.lockAccounts(tx, await store.preProgrammeIjazahOwners(tx, track));
  return store.deactivatePreProgrammeIjazah(tx, track);
}

/** 006:T002 (SRS §3.14, DEC-94; I-3): the programme's switch, 1 on. */
export const PROGRAMME_ENABLED_SETTING = 'programme_enabled';
const PROGRAMME_ON = 1;

/**
 * 006:T028 (B-FA; SRS §3.14 :791, DEC-116, FR-752): each track's programme switch, 1 on: the ijazah
 * track's the key above, recitation's its own.
 */
export const PROGRAMME_ENABLED_SETTINGS: Readonly<Record<PackageTrack, string>> = {
  ijazah_track: PROGRAMME_ENABLED_SETTING,
  recitation: 'recitation_programme_enabled',
};

/** 006:T004 (SRS §3.14, DEC-93; P1 (a)): the assessment's price, whole piasters, 0 unset. */
export const ASSESSMENT_PRICE_SETTING = 'assessment_price_piasters';
/** 006:T004 (SRS §3.14, DEC-93): the assessment session's length, 30, 45 or 60 minutes. */
export const ASSESSMENT_DURATION_SETTING = 'assessment_duration_minutes';

/**
 * 006:T025 and T026 (B-FA; SRS DEC-115, DEC-116; the owner's Q-12 (a)): each track's assessment fee,
 * whole piasters, 0 unset: the ijazah track's the key above, recitation's its own (§3.14's row of
 * 2026-12-01). A free offer is not turned on, and no free assessment booked, while it is 0.
 */
export const ASSESSMENT_PRICE_SETTINGS: Readonly<Record<PackageTrack, string>> = {
  ijazah_track: ASSESSMENT_PRICE_SETTING,
  recitation: 'recitation_assessment_price_piasters',
};

/** 006:T028 (SRS §3.14 :793, DEC-116): each track's assessment length, 30, 45 or 60 minutes. */
export const ASSESSMENT_DURATION_SETTINGS: Readonly<Record<PackageTrack, string>> = {
  ijazah_track: ASSESSMENT_DURATION_SETTING,
  recitation: 'recitation_assessment_duration_minutes',
};

/** 006:T025 and T026: the track's assessment fee, read at each call; 0 while unset. */
export async function assessmentFeeOf(
  settings: SettingsReader,
  track: PackageTrack,
): Promise<Piasters> {
  return piasters(await settings.read(ASSESSMENT_PRICE_SETTINGS[track], assessmentPricePiasters));
}

/**
 * 006:T004 (R-503, R-515; Q-5 (a)): whether a programme package may be shown and booked now. Open
 * while `programme_enabled` is on and the assessment's price is above 0, with that price and the
 * assessment's length; closed otherwise, with the refusal a start would answer
 * (`programme_disabled`, then `assessment_fee_unset`).
 */
export type ProgrammeAvailability =
  | {
      readonly open: true;
      readonly assessmentPrice_piasters: Piasters;
      readonly assessmentDurationMinutes: SessionLengthMinutes;
    }
  | { readonly open: false; readonly refusal: ProgrammeStartRefusal };

/**
 * 006:T004 (Q-5 (a)): the programme's availability, read at each request: the switch, then the
 * assessment's price, then its length, each only when the one before it leaves the programme open.
 * 006:T028 (B-FA; SRS DEC-116, FR-752): of the package's track, each track its own three settings;
 * the ijazah track's for a caller that names none.
 */
export async function programmeAvailabilityOf(
  settings: SettingsReader,
  track: PackageTrack = 'ijazah_track',
): Promise<ProgrammeAvailability> {
  if (!(await switchOnOf(settings, track))) return { open: false, refusal: 'programme_disabled' };
  const assessmentPrice_piasters = await assessmentFeeOf(settings, track);
  if (toPlainNumber(assessmentPrice_piasters) === 0)
    return { open: false, refusal: 'assessment_fee_unset' };
  return {
    open: true,
    assessmentPrice_piasters,
    assessmentDurationMinutes: await settings.read(
      ASSESSMENT_DURATION_SETTINGS[track],
      sessionLengthMinutes,
    ),
  };
}

/** 006:T028: whether the track's programme switch is on, read at the request. */
export async function switchOnOf(settings: SettingsReader, track: PackageTrack): Promise<boolean> {
  return (
    (await settings.read(PROGRAMME_ENABLED_SETTINGS[track], programmeEnabled)) === PROGRAMME_ON
  );
}

/**
 * 006:T002 (DEC-110): whether the change turns an inactive package active as an old-style ijazah
 * one, read on the package the change leaves (PR #156 r1: one turned to recitation is not).
 * 006:T028 (B-FA; SRS DEC-116, FR-752): as an old-style package of either track; the track it
 * leaves, or null when it reactivates none.
 */
function reactivatedPreProgrammeTrack(
  current: PackageRow,
  change: PackageChange,
): PackageTrack | null {
  const reactivates =
    change.isActive === true && !current.isActive && !(change.isProgramme ?? current.isProgramme);
  return reactivates ? (change.track ?? current.track) : null;
}

/** What the packages read and write, each on the transaction it is handed. */
export interface PackagesStore {
  /**
   * 006:T004 (Q-D1 (a)): the programme switch's advisory key until the transaction ends; 006:T028
   * (FR-752): the track's, the ijazah track's for a caller that names none.
   */
  lockProgrammeSwitch(tx: Transaction, track?: PackageTrack): Promise<void>;
  /** Locks the account's `users` row until the transaction ends, identity's (T126). */
  lockAccount(tx: Transaction, userId: string): Promise<void>;
  /** Locks the application's `teacher_profiles` row until the transaction ends, identity's (T126). */
  lockApplication(tx: Transaction, userId: string): Promise<void>;
  /** Whether discovery shows the teacher to a student of `requester`'s gender, identity's (FR-315). */
  isPublished(tx: Transaction, requester: RequesterGender, teacherUserId: string): Promise<boolean>;
  /** Whether the subject is one of the teacher's `teacher_subjects`. */
  holdsSubject(tx: Transaction, teacherUserId: string, subjectId: string): Promise<boolean>;
  /** The teacher's packages, oldest first, with their renewal switch (006:T028). */
  packagesOf(tx: Transaction, teacherUserId: string): Promise<TeacherPackageRow[]>;
  /** The teacher's package of that id; null for an unknown id and for another teacher's. */
  packageOf(
    tx: Transaction,
    teacherUserId: string,
    packageId: string,
  ): Promise<TeacherPackageRow | null>;
  /**
   * 006:T028 (FR-754): the teacher's package's renewal switch written; whether it was (false for
   * another teacher's id).
   */
  writeRenewal(
    tx: Transaction,
    teacherUserId: string,
    packageId: string,
    enabled: boolean,
  ): Promise<boolean>;
  insert(tx: Transaction, row: NewPackageRow): Promise<TeacherPackageRow>;
  /** Changes the teacher's package; whether it did. */
  change(
    tx: Transaction,
    teacherUserId: string,
    packageId: string,
    change: PackageChange,
  ): Promise<boolean>;
  /** 003:T113: the other teachers' active packages on the track and length. */
  peerPackages(tx: Transaction, query: PeerPackagesQuery): Promise<PeerPackageRow[]>;
  /** 003:T113: those of `teacherIds` the predicate shows a student of `requester`'s gender, identity's. */
  visibleTeacherIds(
    tx: Transaction,
    requester: RequesterGender,
    teacherIds: readonly string[],
  ): Promise<string[]>;
}

export interface PackagesServiceDependencies {
  readonly transactions: Transactions;
  readonly store: PackagesStore;
  /** Booking's answers, bound by `main.ts` (T020, R-207). */
  readonly use: CatalogUse;
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  /** 003:T113: `price_average_min_teachers`, read at each request. */
  readonly settings: SettingsReader;
}

const NONE: PackageEnrollmentCounts = { total: 0, active: 0 };

/** 006:T004: a programme package's three prices as the contract carries them, plain piasters. */
export function plainPrices(prices: ProgrammePriceRow): ProgrammePrices {
  return {
    m30_piasters: toPlainNumber(prices.m30_piasters),
    m45_piasters: toPlainNumber(prices.m45_piasters),
    m60_piasters: toPlainNumber(prices.m60_piasters),
  };
}

/** 006:T004: the contract's three prices made piasters (R-MONEY-1). */
function pricesOfInput(prices: ProgrammePrices): ProgrammePriceRow {
  return {
    m30_piasters: piasters(prices.m30_piasters),
    m45_piasters: piasters(prices.m45_piasters),
    m60_piasters: piasters(prices.m60_piasters),
  };
}

function answerOf(
  row: TeacherPackageRow,
  enrollments: PackageEnrollmentCounts,
  // 006:T028 (the owner's addition 2): its open renewals' latest window's end, if any.
  lockedUntil?: Date,
): TeacherPackage {
  const held = {
    isActive: row.isActive,
    activeEnrollmentCount: enrollments.active,
    frozen: enrollments.total > 0,
  };
  if (row.isProgramme) {
    // 006:T004 (R-503, K-3): the contract's programme member.
    return {
      id: row.id,
      subject: row.subject,
      track: row.track,
      isProgramme: true,
      prices: plainPrices(row.prices),
      // 006:T028 (FR-754): the renewal switch, read on a recitation programme package only.
      renewalEnabled: row.renewalEnabled,
      ...(lockedUntil === undefined ? {} : { renewalLockedUntil: lockedUntil.toISOString() }),
      ...held,
    };
  }
  return {
    id: row.id,
    subject: row.subject,
    track: row.track,
    sessionCount: row.sessionCount,
    sessionDurationMinutes: row.sessionDurationMinutes,
    price_piasters: toPlainNumber(row.price_piasters),
    perSession_piasters: toPlainNumber(perSession(row.price_piasters, row.sessionCount)),
    ...held,
  };
}

/** A package's session length; a programme package has none until its offer (006:T004, R-506). */
function lengthOf(row: PackageRow): SessionLengthMinutes | undefined {
  return row.isProgramme ? undefined : row.sessionDurationMinutes;
}

/** A shape the contract's `hasOneShape` refuses, reached here by a caller that skipped it. */
function shapeRefused(path: string): never {
  throw new DomainError('VALIDATION_FAILED', undefined, { details: [{ path, code: 'custom' }] });
}

/**
 * 006:T004 (R-503; data-model.md «packages»): the new package's terms by shape: its three prices,
 * or its count, length and price. 006:T028 (FR-752): the three prices on either track.
 */
function termsOfInput(
  terms: Omit<PackagesCreateInput, 'idempotencyKey'>,
): FixedTerms | ProgrammeTerms {
  if (terms.prices !== undefined) {
    return { track: terms.track, isProgramme: true, prices: pricesOfInput(terms.prices) };
  }
  const { sessionCount, sessionDurationMinutes, price_piasters } = terms;
  if (sessionCount === undefined) return shapeRefused('sessionCount');
  if (sessionDurationMinutes === undefined) return shapeRefused('sessionDurationMinutes');
  if (price_piasters === undefined) return shapeRefused('price_piasters');
  return {
    track: terms.track,
    isProgramme: false,
    sessionCount,
    sessionDurationMinutes,
    price_piasters: piasters(price_piasters),
  };
}

/** The fields the input names, the prices made piasters; the package's id left out. */
function changeOf(input: PackagesUpdateInput): PackageChange {
  return {
    ...(input.track === undefined ? {} : { track: input.track }),
    ...(input.sessionCount === undefined ? {} : { sessionCount: input.sessionCount }),
    ...(input.sessionDurationMinutes === undefined
      ? {}
      : { sessionDurationMinutes: input.sessionDurationMinutes }),
    ...(input.price_piasters === undefined
      ? {}
      : { price_piasters: piasters(input.price_piasters) }),
    ...(input.prices === undefined ? {} : { prices: pricesOfInput(input.prices) }),
    ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
  };
}

/**
 * 006:T004 (the owner's «موافق على التلاتة (أ)», 2026-11-22): whether an edit's input could give an
 * active old-style ijazah-track package: its track turned to `ijazah_track` without prices, or
 * `isActive` set (a reactivation). Read from the input alone, since the switch's key comes before
 * the account's lock, ahead of the package's read; a recitation package's reactivation takes it too.
 * 006:T028 (B-FA; SRS DEC-116, FR-752): the switches whose key the edit takes, of either track: the
 * track turned to without prices, or both on a reactivation (its track is read after the lock), in
 * one order, the ijazah track's first.
 */
function switchKeysOf(input: PackagesUpdateInput): PackageTrack[] {
  if (input.isActive === true) return ['ijazah_track', 'recitation'];
  return input.track !== undefined && input.prices === undefined ? [input.track] : [];
}

/** The fields of today's shape a change may name (006:T004). */
const FIXED_FIELDS = ['sessionCount', 'sessionDurationMinutes', 'price_piasters'] as const;

/**
 * 006:T004 (R-503; data-model.md «packages», ERD section 15 rule 73): the input's change checked
 * against the package's shape. A programme package takes its prices and its state, never a count, a
 * length, a total or another track. A package with a count takes three prices only with its track
 * turned to `ijazah_track` in the same edit, and none of today's three beside them: it then becomes a
 * programme package (`isProgramme`), today's three NULL.
 */
function shapedChangeOf(current: PackageRow, input: PackagesUpdateInput): PackageChange {
  const change = changeOf(input);
  const fixedField = FIXED_FIELDS.find((field) => input[field] !== undefined);
  if (current.isProgramme) {
    if (fixedField !== undefined) return shapeRefused(fixedField);
    // 006:T028 (FR-752): a programme package keeps its track, either one.
    if (input.track !== undefined && input.track !== current.track) return shapeRefused('track');
    return change;
  }
  if (input.prices === undefined) return change;
  // 006:T028 (FR-752): three prices only with the track turned in the same edit, to either track.
  if (input.track === undefined || input.track === current.track) {
    return shapeRefused('prices');
  }
  if (fixedField !== undefined) return shapeRefused(fixedField);
  return { ...change, isProgramme: true };
}

/** 006:T004: a refusal by the programme's switch or the assessment's price, a 409 with its code. */
function programmeRefused(
  path: string,
  code: ProgrammeStartRefusal | 'programme_switch_on',
): never {
  throw new DomainError('CONFLICT', undefined, { details: [{ path, code }] });
}

/**
 * 003:T113 (DEC-88): a pool package's price per session; 006:T004 (DEC-88 as amended, FR-704a): a
 * programme package's price for the length, already per session.
 */
function sessionPriceOf(row: PeerPackageRow): Piasters {
  return row.isProgramme
    ? row.sessionPrice_piasters
    : perSession(row.price_piasters, row.sessionCount);
}

export class PackagesService {
  readonly #transactions: Transactions;
  readonly #store: PackagesStore;
  readonly #use: CatalogUse;
  readonly #idempotency: PackagesServiceDependencies['idempotency'];
  readonly #settings: SettingsReader;

  constructor({ transactions, store, use, idempotency, settings }: PackagesServiceDependencies) {
    this.#transactions = transactions;
    this.#store = store;
    this.#use = use;
    this.#idempotency = idempotency;
    this.#settings = settings;
  }

  /**
   * `teacher.packages.list`: the teacher's packages and whether they are published (FR-315);
   * `requester` is the session's gender, the teacher's own.
   */
  list(teacherUserId: string, requester: RequesterGender): Promise<PackagesListOutput> {
    return this.#transactions.run(async (tx) => {
      const published = await this.#store.isPublished(tx, requester, teacherUserId);
      const rows = await this.#store.packagesOf(tx, teacherUserId);
      const ids = rows.map(({ id }) => id);
      const counts = await this.#use.packageEnrollmentCounts(tx, ids);
      // 006:T028 (the owner's addition 2): the switch locked while a renewal is open.
      const locks = await this.#use.renewalLocksOf(tx, ids);
      return {
        published,
        packages: rows.map((row) => answerOf(row, counts.get(row.id) ?? NONE, locks.get(row.id))),
      };
    });
  }

  /** `teacher.packages.create`: keyed, so a retry answers the first outcome (FR-311). */
  create(teacherUserId: string, input: PackagesCreateInput): Promise<TeacherPackage> {
    const { idempotencyKey, ...terms } = input;
    return this.#idempotency.run(
      {
        scope: 'teacher.packages.create',
        key: idempotencyKey,
        actorId: teacherUserId,
        input: terms,
      },
      async (tx) => {
        const shaped = termsOfInput(terms);
        // 006:T004 (Q-D1 (a)): the switch's key first, ahead of the rows the turn-on locks after it;
        // 006:T028 (FR-752): the package's track's switch.
        if (!shaped.isProgramme) await this.#store.lockProgrammeSwitch(tx, shaped.track);
        await this.#store.lockAccount(tx, teacherUserId);
        await this.#store.lockApplication(tx, teacherUserId);
        if (!(await this.#store.holdsSubject(tx, teacherUserId, terms.subjectId))) {
          throw new DomainError('SUBJECT_NOT_APPROVED');
        }
        await this.#refuseNewByProgramme(shaped, terms.isActive);
        const row = await this.#store.insert(tx, {
          teacherUserId,
          subjectId: terms.subjectId,
          isActive: terms.isActive,
          ...shaped,
        });
        return answerOf(row, NONE);
      },
    );
  }

  /** `teacher.packages.update`: the caller's own package (FR-312, FR-314, M3). */
  update(teacherUserId: string, input: PackagesUpdateInput): Promise<TeacherPackage> {
    return this.#transactions.run(async (tx) => {
      // 006:T004 (the owner's «موافق على التلاتة (أ)»): the switch's key first, as a create takes it.
      // 006:T028 (FR-752): each track's key whose old-style package the edit could give.
      for (const track of switchKeysOf(input)) await this.#store.lockProgrammeSwitch(tx, track);
      await this.#store.lockAccount(tx, teacherUserId);
      const current = await this.#store.packageOf(tx, teacherUserId, input.packageId);
      if (current === null) throw new DomainError('NOT_FOUND');
      const change = shapedChangeOf(current, input);
      // 006:T002 (DEC-110): read after the account's lock, which the switch's turn-on takes too;
      // 006:T004 reads it once for its own rules beside; 006:T028 the track the edit leaves.
      let switchRead: Promise<boolean> | undefined;
      const switchOn = (): Promise<boolean> =>
        (switchRead ??= this.#switchOn(change.track ?? current.track));
      const reactivated = reactivatedPreProgrammeTrack(current, change);
      if (reactivated !== null && (await this.#switchOn(reactivated))) {
        programmeRefused('isActive', 'programme_switch_on');
      }
      await this.#refuseChangeByProgramme(current, change, switchOn);
      const newTerms =
        (change.track !== undefined && change.track !== current.track) ||
        (change.sessionDurationMinutes !== undefined &&
          change.sessionDurationMinutes !== lengthOf(current));
      if (newTerms && (await this.#use.packageHasEnrollment(tx, current.id))) {
        throw new DomainError('PACKAGE_FROZEN');
      }
      if (Object.keys(change).length > 0) {
        // Under the account's lock the package read above is still the teacher's.
        if (!(await this.#store.change(tx, teacherUserId, current.id, change))) {
          throw new Error('packages: the package left its teacher during the edit');
        }
      }
      const changed = await this.#store.packageOf(tx, teacherUserId, current.id);
      if (changed === null) throw new Error('packages: the package disappeared during the edit');
      const counts = await this.#use.packageEnrollmentCounts(tx, [current.id]);
      return answerOf(changed, counts.get(current.id) ?? NONE);
    });
  }

  /**
   * 006:T004: whether `programme_enabled` is on, read at the request; 006:T028 (FR-752): the
   * track's switch.
   */
  #switchOn(track: PackageTrack): Promise<boolean> {
    return switchOnOf(this.#settings, track);
  }

  /** 006:T004 (Q-5 (a)): whether the track's assessment price is set, above 0 (006:T028). */
  async #feeSet(track: PackageTrack): Promise<boolean> {
    return toPlainNumber(await assessmentFeeOf(this.#settings, track)) > 0;
  }

  /**
   * 006:T004 (Q-B2 settled, DEC-110; Q-5 (a)): a new ijazah-track package under the switch. On, it is
   * a programme package only (`programme_switch_on` for today's shape); off, a programme package is
   * refused (`programme_disabled`). An active programme package needs the assessment's price set
   * (`assessment_fee_unset`); a draft does not. 006:T028 (B-FA; SRS DEC-116, FR-752): each track
   * under its own switch and fee, recitation's as the ijazah track's.
   */
  async #refuseNewByProgramme(
    terms: FixedTerms | ProgrammeTerms,
    isActive: boolean,
  ): Promise<void> {
    const on = await this.#switchOn(terms.track);
    if (!terms.isProgramme) {
      if (on) programmeRefused('track', 'programme_switch_on');
      return;
    }
    if (!on) programmeRefused('prices', 'programme_disabled');
    if (isActive && !(await this.#feeSet(terms.track))) {
      programmeRefused('isActive', 'assessment_fee_unset');
    }
  }

  /**
   * 006:T004 (Q-B2 settled, DEC-110; Q-5 (a)): an edit under the switch. A track turned to
   * `ijazah_track` gives a programme package only while the switch is on (`programme_switch_on`
   * without prices) and none while it is off (`programme_disabled` with them). A programme package
   * that becomes active, by its state or by the turn, needs the assessment's price set
   * (`assessment_fee_unset`); one already active, or kept a draft, does not. 006:T028 (FR-752): the
   * track the edit leaves, under its own switch and fee.
   */
  async #refuseChangeByProgramme(
    current: PackageRow,
    change: PackageChange,
    switchOn: () => Promise<boolean>,
  ): Promise<void> {
    const track = change.track ?? current.track;
    const turned = change.track !== undefined && change.track !== current.track;
    if (turned && change.isProgramme === undefined && (await switchOn())) {
      programmeRefused('track', 'programme_switch_on');
    }
    if (change.isProgramme === true && !(await switchOn())) {
      programmeRefused('prices', 'programme_disabled');
    }
    const programme = current.isProgramme || change.isProgramme === true;
    const activated =
      (change.isActive ?? current.isActive) && !(current.isProgramme && current.isActive);
    if (programme && activated && !(await this.#feeSet(track))) {
      programmeRefused('isActive', 'assessment_fee_unset');
    }
  }

  /**
   * `teacher.packages.setRenewal` (006:T028; B-FA; SRS DEC-116; FR-754; the conflict check's §2.4a,
   * §2.5): the caller's own recitation programme package's renewal switch, keyed (scope
   * `teacher.packages.setRenewal`). The teacher's account locked first (the package's lock, every
   * package writer's), then the package read under it: another teacher's id or an unknown one
   * NOT_FOUND; a package that is no recitation programme one `CONFLICT` `not_recitation_programme`,
   * nothing written, one line of ids and the cause (FR-760). The switch is written as asked, the
   * same value included, and answered as stored. 006:T028's second part (the owner's Q-r1 (a), addition
   * 2): turned off while a renewal of the package is open, refused `renewal_lock` with the window's
   * end; turned on, the late open of the package's ended programmes' renewals through booking's port
   * (`openLateRenewals`, the teacher's account held), its lists answered and nothing of them stored.
   */
  setRenewal(
    teacherUserId: string,
    { idempotencyKey, ...input }: PackagesSetRenewalInput,
    log: Pick<Logger, 'info'>,
  ): Promise<PackagesSetRenewalOutput> {
    return this.#idempotency.run(
      { scope: 'teacher.packages.setRenewal', key: idempotencyKey, actorId: teacherUserId, input },
      async (tx) => {
        await this.#store.lockAccount(tx, teacherUserId);
        const current = await this.#store.packageOf(tx, teacherUserId, input.packageId);
        if (current === null) throw new DomainError('NOT_FOUND');
        if (!current.isProgramme || current.track !== 'recitation') {
          const cause: PackageRenewalRefusal = 'not_recitation_programme';
          log.info(
            { teacherUserId, packageId: input.packageId, cause },
            'A renewal switch change was refused',
          );
          throw markRefusalLogged(
            new DomainError('CONFLICT', undefined, { details: [{ path: 'cause', code: cause }] }),
          );
        }
        // 006:T028 (the owner's addition 2): never turned off while a renewal of it is open.
        if (!input.enabled) {
          const until = (await this.#use.renewalLocksOf(tx, [current.id])).get(current.id);
          if (until !== undefined) {
            const cause: PackageRenewalRefusal = 'renewal_lock';
            log.info(
              { teacherUserId, packageId: current.id, cause },
              'A renewal switch change was refused',
            );
            throw markRefusalLogged(
              new DomainError('CONFLICT', undefined, {
                details: [
                  { path: 'cause', code: cause },
                  { path: 'until', code: until.toISOString() },
                ],
              }),
            );
          }
        }
        if (!(await this.#store.writeRenewal(tx, teacherUserId, current.id, input.enabled))) {
          throw new Error('packages: the package left its teacher during the renewal switch');
        }
        log.info(
          { teacherUserId, packageId: current.id, renewalEnabled: input.enabled },
          'A renewal switch was set',
        );
        if (!input.enabled) return { renewalEnabled: false };
        // 006:T028 (the owner's Q-r1 (a)): turned on, the late open of this package's renewals.
        const late = await this.#use.openLateRenewals(tx, teacherUserId, current.id, log);
        return {
          renewalEnabled: true,
          lateOpen: { opened: [...late.opened], notOpened: [...late.notOpened] },
        };
      },
    );
  }

  /**
   * `teacher.packages.averagePrice` (003:T113): the average price per session over at least three
   * other published teachers; `requester` is the session's gender, the teacher's own.
   */
  async averagePrice(
    teacherUserId: string,
    requester: RequesterGender,
    input: PackagesAveragePriceInput,
  ): Promise<PackagesAveragePriceOutput> {
    const minTeachers = await this.#settings.read(
      PRICE_AVERAGE_MIN_TEACHERS_SETTING,
      priceAverageMinTeachers,
    );
    return this.#transactions.run(async (tx) => {
      const pool = await this.#store.peerPackages(tx, { viewer: teacherUserId, ...input });
      const teachers = [...new Set(pool.map((row) => row.teacherUserId))];
      const shown = new Set(await this.#store.visibleTeacherIds(tx, requester, teachers));
      const counted = pool.filter((row) => shown.has(row.teacherUserId));
      if (new Set(counted.map((row) => row.teacherUserId)).size < minTeachers) {
        return {};
      }
      const [first_piasters, ...rest_piasters] = counted.map(sessionPriceOf);
      if (first_piasters === undefined) return {};
      return {
        averagePerSession_piasters: toPlainNumber(average([first_piasters, ...rest_piasters])),
      };
    });
  }
}
