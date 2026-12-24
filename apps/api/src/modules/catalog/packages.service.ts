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
// - 003:T135 (SRS DEC-131; ERD §4 `packages.credential_id`, row 106; Q5 (a), F2): no user path
//   chooses a subject: every new package is written on the launch subject (`LAUNCH_SUBJECT_ID`), and
//   the teacher must hold it (`SUBJECT_NOT_APPROVED` otherwise, read under the application's lock
//   as before). An ijazah-track package names one of the teacher's approved ijazahs (`credentialId`)
//   and a recitation one names none (`VALIDATION_FAILED` on `credentialId`, before any lock); an
//   id that is not the teacher's approved ijazah is refused `CONFLICT` `ijazah_not_approved`,
//   nothing written, its one log line the kernel's `onError`. An edit never turns a package naming
//   an ijazah into a recitation one (`VALIDATION_FAILED` on `track`).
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
// - 006:T034 (B-FA lane k; FR-764; SRS DEC-94's second note; the owner's «ايوة صح», and «لا مينفعش
//   يفتحها» on the reactivation, which replaced his «موافق عالاتنين», 2026-12-01): one kind of
//   package. Every new package is a programme package in either track; the old shape is refused
//   `VALIDATION_FAILED` on `prices` before any lock. The two switches mean «creating new packages in
//   the track»: every create takes its track's key (`lockProgrammeSwitch`) before the account, reads
//   the switch after the subject, and is refused CONFLICT `package_creation_off` while it is off, so
//   a create racing a switch-off (which takes the same key before it writes) commits whole or is
//   refused. A reactivation (an inactive package made active) is refused `package_creation_off` too,
//   read under the keys `switchKeysOf` takes for it before the account, after the package's read.
//   Off stops nothing else: an active package stays shown and bookable, and is re-priced or
//   deactivated as before; `programmeAvailabilityOf` reads no switch. The paragraphs above that speak
//   of an old-style create or of the switch's turn-on describe the rules this replaces.
//
// - 006:T058 (FR-804; SRS DEC-148; ERD §15 rule 121): the three prices and the track's fee are in US
//   cents. `prices`, in EGP, is refused by name (`dollar_prices_required`) before any lock. A package
//   of before, its prices in EGP, is inactive, and made active only with dollar prices, typed then or
//   before. `list` and `averagePrice` add the equivalent in the currency of the teacher's own
//   country, the pound when it is unknown, and `list` the rates and shared discounts the editor
//   computes with. The published EGP fields stay, at the day's rate: while the pound has none, every
//   answer that must hold one is refused `rate_missing`, nothing written.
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
// - 006:T002's turn-on retirement is removed by 006:T034: the switch's turn-on deactivates nothing.
import {
  type PackageCreateRefusal,
  type PackageIjazah,
  type PackagePricing,
  type PackageReactivationRefusal,
  type PackageTrack,
  type PackagesAveragePriceInput,
  type PackagesAveragePriceOutput,
  type PackagesCreateInput,
  type PackagesListOutput,
  type PackagesUpdateInput,
  priceAverageMinTeachers,
  type ProgrammeEquivalents,
  type ProgrammePrices,
  type ProgrammeStartRefusal,
  type ProgrammeUsdPrices,
  type SessionLengthMinutes,
  sessionLengthMinutes,
  type TeacherPackage,
} from '@ijazah/contracts';
import {
  approximateMoney,
  averageUsdCents,
  type Currency,
  type Money,
  perSession,
  piasters,
  type Piasters,
  type RateE8,
  toPlainNumber,
  usdCents,
  type UsdCents,
} from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import { assessmentPriceUsdCents, programmeEnabled } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  type CountryClaim,
  type CountryDiscountsPort,
  EGYPT,
  type PricingCountryPort,
  type RatesInForcePort,
} from '../pricing/index.js';
import type { CatalogUse, PackageEnrollmentCounts } from './catalog-use.port.js';
import { egpFeeOf } from './packages.egp-view.js';
import type {
  NewPackageRow,
  NewProgrammeTerms,
  PackageIjazahRow,
  PackageChange,
  PeerPackageRow,
  PeerPackagesQuery,
  ProgrammePriceRow,
  ProgrammeUsdPriceRow,
  TeacherPackageRow,
} from './packages.repository.js';

/** 003:T113 (SRS DEC-88, §3.14; Q-T113-k): the fewest other teachers the average is shown over. */
export const PRICE_AVERAGE_MIN_TEACHERS_SETTING = 'price_average_min_teachers';

/**
 * 006:T002 (SRS §3.14, DEC-94; I-3): the programme's switch, 1 on. 006:T034 (FR-764): «creating new
 * ijazah-track packages».
 */
export const PROGRAMME_ENABLED_SETTING = 'programme_enabled';
const PROGRAMME_ON = 1;

/**
 * 006:T028 (B-FA; SRS §3.14 :791, DEC-116, FR-752): each track's programme switch, 1 on: the ijazah
 * track's the key above, recitation's its own. 006:T034 (FR-764): each track's «creating new
 * packages», read by the create alone (and `platform.publicConfig`'s `packageCreation`).
 */
export const PROGRAMME_ENABLED_SETTINGS: Readonly<Record<PackageTrack, string>> = {
  ijazah_track: PROGRAMME_ENABLED_SETTING,
  recitation: 'recitation_programme_enabled',
};

/**
 * 006:T004 (SRS §3.14, DEC-93; P1 (a)): the assessment's price, 0 unset; 006:T058 (DEC-148): whole US
 * cents, in place of the EGP key of before.
 */
export const ASSESSMENT_PRICE_SETTING = 'assessment_price_usd_cents';
/** 006:T004 (SRS §3.14, DEC-93): the assessment session's length, 30, 45 or 60 minutes. */
export const ASSESSMENT_DURATION_SETTING = 'assessment_duration_minutes';

/**
 * 006:T025 and T026 (B-FA; SRS DEC-115, DEC-116; the owner's Q-12 (a)): each track's assessment fee,
 * whole US cents, 0 unset: the ijazah track's the key above, recitation's its own (§3.14's row of
 * 2026-12-01). 006:T085 (SRS DEC-204): one in Egypt, and those two in every other country.
 */
export const ASSESSMENT_PRICE_SETTINGS: Readonly<
  Record<PackageTrack, { readonly egypt: string; readonly abroad: string }>
> = {
  ijazah_track: { egypt: 'assessment_price_egypt_usd_cents', abroad: ASSESSMENT_PRICE_SETTING },
  recitation: {
    egypt: 'recitation_assessment_price_egypt_usd_cents',
    abroad: 'recitation_assessment_price_usd_cents',
  },
};

/** 006:T028 (SRS §3.14 :793, DEC-116): each track's assessment length, 30, 45 or 60 minutes. */
export const ASSESSMENT_DURATION_SETTINGS: Readonly<Record<PackageTrack, string>> = {
  ijazah_track: ASSESSMENT_DURATION_SETTING,
  recitation: 'recitation_assessment_duration_minutes',
};

/** 006:T085 (SRS DEC-204): a track's assessment fees, a Student's in Egypt and any other's. */
export interface AssessmentFees {
  readonly egypt_usd_cents: UsdCents;
  readonly abroad_usd_cents: UsdCents;
}

/**
 * 006:T025 and T026: the track's assessment fees, read at each call; null while either is unset
 * (006:T085): the track is then closed in every country, and nobody is shown a fee of nothing.
 */
export async function assessmentFeesOf(
  settings: SettingsReader,
  track: PackageTrack,
): Promise<AssessmentFees | null> {
  const { egypt, abroad } = ASSESSMENT_PRICE_SETTINGS[track];
  const [egypt_usd_cents, abroad_usd_cents] = await Promise.all([
    settings.read(egypt, assessmentPriceUsdCents),
    settings.read(abroad, assessmentPriceUsdCents),
  ]);
  return egypt_usd_cents === 0 || abroad_usd_cents === 0
    ? null
    : {
        egypt_usd_cents: usdCents(egypt_usd_cents),
        abroad_usd_cents: usdCents(abroad_usd_cents),
      };
}

/** 006:T085: the fee in `country`; where none is known, that of every country but Egypt. */
export function feeInCountryOf(fees: AssessmentFees, country: string | null): UsdCents {
  return country === EGYPT ? fees.egypt_usd_cents : fees.abroad_usd_cents;
}

/** 006:T085: the track's fee in `country` now, 0 while the track's fees are unset. */
export async function assessmentFeeNow(
  settings: SettingsReader,
  track: PackageTrack,
  country: string | null,
): Promise<UsdCents> {
  const fees = await assessmentFeesOf(settings, track);
  return fees === null ? usdCents(0) : feeInCountryOf(fees, country);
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
      /** The fee in Egypt, in pounds: what a hold with no country is read at. */
      readonly assessmentPrice_piasters: Piasters;
      /** 006:T060: the fees as they are set, one of which a quote is priced from (006:T085). */
      readonly assessmentFees?: AssessmentFees;
      readonly assessmentDurationMinutes: SessionLengthMinutes;
    }
  | { readonly open: false; readonly refusal: ProgrammeStartRefusal };

/**
 * 006:T004 (Q-5 (a)): the programme's availability, read at each request: the assessment's price,
 * then its length, the length only when the price leaves the programme open. 006:T028 (B-FA; SRS
 * DEC-116, FR-752): of the package's track, each track its own settings; the ijazah track's for a
 * caller that names none. 006:T034 (FR-764): the creation switch is no longer read: off, existing
 * packages stay shown and bookable. 006:T058: the fee in EGP at the pound's rate
 * (`packages.egp-view.ts`), until 006:T059 to T061.
 */
export async function programmeAvailabilityOf(
  settings: SettingsReader,
  track: PackageTrack = 'ijazah_track',
): Promise<ProgrammeAvailability> {
  const assessmentFees = await assessmentFeesOf(settings, track);
  if (assessmentFees === null) return { open: false, refusal: 'assessment_fee_unset' };
  return {
    open: true,
    assessmentPrice_piasters: await egpFeeOf(assessmentFees.egypt_usd_cents),
    assessmentFees,
    assessmentDurationMinutes: await settings.read(
      ASSESSMENT_DURATION_SETTINGS[track],
      sessionLengthMinutes,
    ),
  };
}

/** 006:T028: whether the track's programme switch is on, read at the request (006:T034: creation). */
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
  current: TeacherPackageRow,
  change: PackageChange,
): PackageTrack | null {
  const reactivates =
    change.isActive === true && !current.isActive && !(change.isProgramme ?? current.isProgramme);
  return reactivates ? (change.track ?? current.track) : null;
}

/**
 * 003:T135 (SRS DEC-131, «all Quran»; ERD §4 `packages.subject_id`, row 106): the subject every new
 * package is written on, the seeded «القرآن الكريم» (`prisma/seed.ts`). No user path chooses or
 * shows a subject any more; the column stays.
 */
export const LAUNCH_SUBJECT_ID = '01a1231c-0000-7000-8000-000000000101';

/**
 * 003:T135 (ERD §4 row 106): the ijazah an ijazah-track package names, required on one and refused
 * on a recitation one, as a shape, before any lock; whose ijazah it is, `insert` reads under them.
 */
function credentialOfInput(track: PackageTrack, credentialId: string | undefined): string | null {
  if ((track === 'ijazah_track') !== (credentialId !== undefined)) shapeRefused('credentialId');
  return credentialId ?? null;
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
  /** The teacher's packages, oldest first. */
  packagesOf(tx: Transaction, teacherUserId: string): Promise<TeacherPackageRow[]>;
  /** The teacher's package of that id; null for an unknown id and for another teacher's. */
  packageOf(
    tx: Transaction,
    teacherUserId: string,
    packageId: string,
  ): Promise<TeacherPackageRow | null>;
  /**
   * Writes the package; 003:T135: null, writing nothing, when its credential is not one of the
   * teacher's approved ijazahs.
   */
  insert(tx: Transaction, row: NewPackageRow): Promise<TeacherPackageRow | null>;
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
  /** 006:T058 (FR-804): the rates in force, read in the call's transaction. */
  readonly rates: RatesInForcePort;
  /** 006:T058: the teacher's own country, whose currency the equivalents are in. */
  readonly countries: PricingCountryPort;
  /** 006:T058: the discounts the teacher shares, which the editor draws a line for. */
  readonly discounts: Pick<CountryDiscountsPort, 'sharedDiscounts'>;
}

/** 006:T058: the rates a teacher's answer is drawn at: the pound's, and his own currency's. */
interface TeacherRates {
  readonly egpRate: RateE8;
  readonly own: { readonly currency: Currency; readonly rate: RateE8 };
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

/** 006:T058: the contract's three prices made US cents (R-MONEY-1). */
function pricesOfInput(prices: ProgrammeUsdPrices): ProgrammeUsdPriceRow {
  return {
    m30_usd_cents: usdCents(prices.m30_usd_cents),
    m45_usd_cents: usdCents(prices.m45_usd_cents),
    m60_usd_cents: usdCents(prices.m60_usd_cents),
  };
}

/** 006:T058: a price in US cents in pounds at `egpRate`, approximate (`prices` of before). */
function approximatePiasters(amount_usd_cents: UsdCents, egpRate: RateE8): Piasters {
  return piasters(approximateMoney(amount_usd_cents, 'EGP', egpRate).amount_minor);
}

/** 006:T058: the three prices in the teacher's own currency. */
function equivalentsOf(
  prices: ProgrammeUsdPriceRow,
  { currency, rate }: TeacherRates['own'],
): ProgrammeEquivalents {
  const equivalent = (amount_usd_cents: UsdCents): Money =>
    approximateMoney(amount_usd_cents, currency, rate);
  return {
    m30: equivalent(prices.m30_usd_cents),
    m45: equivalent(prices.m45_usd_cents),
    m60: equivalent(prices.m60_usd_cents),
  };
}

/**
 * 006:T058: the published `prices` (EGP, R-API-9) of a programme package: the dollars at the day's
 * rate, or what one of before holds. With no rate for the pound nothing is invented: `rate_missing`.
 */
function publishedPricesOf(
  row: Extract<TeacherPackageRow, { isProgramme: true }>,
  egpRate: RateE8 | undefined,
): ProgrammePrices {
  const { usdPrices, oldPrices } = row;
  if (usdPrices === null) {
    if (oldPrices === null) throw new Error('packages: a programme package with no price');
    return plainPrices(oldPrices);
  }
  if (egpRate === undefined) programmeRefused('usdPrices', 'rate_missing');
  return plainPrices({
    m30_piasters: approximatePiasters(usdPrices.m30_usd_cents, egpRate),
    m45_piasters: approximatePiasters(usdPrices.m45_usd_cents, egpRate),
    m60_piasters: approximatePiasters(usdPrices.m60_usd_cents, egpRate),
  });
}

/** 003:T135: the ijazah as the contract carries it, its riwaya only when listed. */
function ijazahOf({ credentialId, riwaya }: PackageIjazahRow): PackageIjazah {
  return riwaya === null ? { credentialId } : { credentialId, riwaya };
}

/**
 * The package as the contract carries it. 006:T058: `egpRate` fills the published EGP prices; `own`,
 * which `list` alone gives, the equivalents: the answer of a create is kept with its idempotency key,
 * and no row of a user holds what tells his country (ADR 0031 D3).
 */
function answerOf(
  row: TeacherPackageRow,
  enrollments: PackageEnrollmentCounts,
  egpRate: RateE8 | undefined,
  own?: TeacherRates['own'],
): TeacherPackage {
  const ijazah = row.ijazah ?? null;
  const held = {
    isActive: row.isActive,
    activeEnrollmentCount: enrollments.active,
    frozen: enrollments.total > 0,
    // 003:T135: the ijazah an ijazah-track package names, its riwaya when it has a listed one.
    ...(ijazah === null ? {} : { ijazah: ijazahOf(ijazah) }),
  };
  if (row.isProgramme) {
    // 006:T004 (R-503, K-3): the contract's programme member.
    return {
      id: row.id,
      subject: row.subject,
      track: row.track,
      isProgramme: true,
      prices: publishedPricesOf(row, egpRate),
      ...(row.usdPrices === null ? {} : { usdPrices: row.usdPrices }),
      ...(row.usdPrices === null || own === undefined
        ? {}
        : { equivalents: equivalentsOf(row.usdPrices, own) }),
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
function lengthOf(row: TeacherPackageRow): SessionLengthMinutes | undefined {
  return row.isProgramme ? undefined : row.sessionDurationMinutes;
}

/** A shape the contract's `hasOneShape` refuses, reached here by a caller that skipped it. */
function shapeRefused(path: string, code = 'custom'): never {
  throw new DomainError('VALIDATION_FAILED', undefined, { details: [{ path, code }] });
}

/**
 * 006:T058 (FR-804): prices typed in EGP, by an app of before the dollars, are refused by name and
 * never read as dollars; before any lock.
 */
function refuseEgpPrices(input: Pick<PackagesUpdateInput, 'prices'>): void {
  if (input.prices !== undefined) shapeRefused('prices', 'dollar_prices_required');
}

/**
 * 006:T004 (R-503; data-model.md «packages»): the new package's terms: its three prices. 006:T028
 * (FR-752): on either track. 006:T034 (FR-764): the old shape (count, length, price) is refused on
 * `prices`, in either state of the switches. 006:T058: the three are in US cents.
 */
function termsOfInput(terms: Omit<PackagesCreateInput, 'idempotencyKey'>): NewProgrammeTerms {
  refuseEgpPrices(terms);
  if (terms.usdPrices === undefined) return shapeRefused('prices');
  return { track: terms.track, isProgramme: true, usdPrices: pricesOfInput(terms.usdPrices) };
}

/** The fields the input names, the prices made amounts; the package's id left out. */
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
    ...(input.usdPrices === undefined ? {} : { usdPrices: pricesOfInput(input.usdPrices) }),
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
  return input.track !== undefined && input.usdPrices === undefined ? [input.track] : [];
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
function shapedChangeOf(current: TeacherPackageRow, input: PackagesUpdateInput): PackageChange {
  const change = changeOf(input);
  const fixedField = FIXED_FIELDS.find((field) => input[field] !== undefined);
  if (current.isProgramme) {
    if (fixedField !== undefined) return shapeRefused(fixedField);
    // 006:T028 (FR-752): a programme package keeps its track, either one.
    if (input.track !== undefined && input.track !== current.track) return shapeRefused('track');
    return change;
  }
  if (input.usdPrices === undefined) return change;
  // 006:T028 (FR-752): three prices only with the track turned in the same edit, to either track.
  if (input.track === undefined || input.track === current.track) {
    return shapeRefused('usdPrices');
  }
  if (fixedField !== undefined) return shapeRefused(fixedField);
  return { ...change, isProgramme: true };
}

/** 006:T004: a refusal by the programme's switch or the assessment's price, a 409 with its code. */
function programmeRefused(
  path: string,
  code: ProgrammeStartRefusal | PackageReactivationRefusal | PackageCreateRefusal,
): never {
  throw new DomainError('CONFLICT', undefined, { details: [{ path, code }] });
}

export class PackagesService {
  readonly #transactions: Transactions;
  readonly #store: PackagesStore;
  readonly #use: CatalogUse;
  readonly #idempotency: PackagesServiceDependencies['idempotency'];
  readonly #settings: SettingsReader;
  readonly #rates: RatesInForcePort;
  readonly #countries: PricingCountryPort;
  readonly #discounts: PackagesServiceDependencies['discounts'];

  constructor({
    transactions,
    store,
    use,
    idempotency,
    settings,
    rates,
    countries,
    discounts,
  }: PackagesServiceDependencies) {
    this.#transactions = transactions;
    this.#store = store;
    this.#use = use;
    this.#idempotency = idempotency;
    this.#settings = settings;
    this.#rates = rates;
    this.#countries = countries;
    this.#discounts = discounts;
  }

  /** 006:T058: the pound's rate in force, or undefined. */
  async #egpRate(tx: Transaction): Promise<RateE8 | undefined> {
    return (await this.#rates.ratesInForce(tx, ['EGP'])).get('EGP');
  }

  /**
   * 006:T058 (FR-804): the pound's rate, and the rate of the currency of the teacher's own country:
   * the pound where the country is unknown, or its currency has no rate. Undefined while the pound
   * has none.
   */
  async #ratesOf(
    tx: Transaction,
    userId: string,
    claim: CountryClaim | null,
  ): Promise<TeacherRates | undefined> {
    const country = await this.#countries.countryOf(tx, { userId, claim });
    const currency = country.currency ?? 'EGP';
    const rates = await this.#rates.ratesInForce(tx, [...new Set<Currency>(['EGP', currency])]);
    const egpRate = rates.get('EGP');
    if (egpRate === undefined) return undefined;
    const rate = rates.get(currency);
    return {
      egpRate,
      own: rate === undefined ? { currency: 'EGP', rate: egpRate } : { currency, rate },
    };
  }

  /**
   * `teacher.packages.list`: the teacher's packages and whether they are published (FR-315);
   * `requester` is the session's gender, the teacher's own. 006:T058 (FR-804): and the rates and
   * shared discounts the editor computes with; `claim` is the country the request claims.
   */
  list(
    teacherUserId: string,
    requester: RequesterGender,
    claim: CountryClaim | null = null,
  ): Promise<PackagesListOutput> {
    return this.#transactions.run(async (tx) => {
      const published = await this.#store.isPublished(tx, requester, teacherUserId);
      const rows = await this.#store.packagesOf(tx, teacherUserId);
      const ids = rows.map(({ id }) => id);
      const counts = await this.#use.packageEnrollmentCounts(tx, ids);
      const rates = await this.#ratesOf(tx, teacherUserId, claim);
      return {
        published,
        packages: rows.map((row) =>
          answerOf(row, counts.get(row.id) ?? NONE, rates?.egpRate, rates?.own),
        ),
        ...(rates === undefined ? {} : { pricing: await this.#pricingOf(tx, rates) }),
      };
    });
  }

  /** 006:T058 (FR-804): what the editor computes with while a price is typed. */
  async #pricingOf(tx: Transaction, { egpRate, own }: TeacherRates): Promise<PackagePricing> {
    const shared = await this.#discounts.sharedDiscounts(tx);
    return {
      egp_rate_e8: egpRate,
      own: { currency: own.currency, rate_e8: own.rate },
      sharedDiscounts: shared.map(({ countryCode, percent }) => ({ countryCode, percent })),
    };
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
        const credentialId = credentialOfInput(shaped.track, terms.credentialId);
        // 006:T034 (FR-764; kernel.md's 006:T004 row): the track's key first, which a switch-off
        // takes before it writes, so the switch read below is the one in force at the commit.
        await this.#store.lockProgrammeSwitch(tx, shaped.track);
        await this.#store.lockAccount(tx, teacherUserId);
        await this.#store.lockApplication(tx, teacherUserId);
        // 003:T135 (DEC-131): the launch subject, whatever an older client still sends; holding it
        // is still read under the application's lock, so a revocation that removes it (T005) wins.
        if (!(await this.#store.holdsSubject(tx, teacherUserId, LAUNCH_SUBJECT_ID))) {
          throw new DomainError('SUBJECT_NOT_APPROVED');
        }
        await this.#refuseNewPackage(shaped, terms.isActive);
        const row = await this.#store.insert(tx, {
          teacherUserId,
          subjectId: LAUNCH_SUBJECT_ID,
          credentialId,
          isActive: terms.isActive,
          ...shaped,
        });
        if (row === null) programmeRefused('credentialId', 'ijazah_not_approved');
        return answerOf(row, NONE, await this.#egpRate(tx));
      },
    );
  }

  /** `teacher.packages.update`: the caller's own package (FR-312, FR-314, M3). */
  update(teacherUserId: string, input: PackagesUpdateInput): Promise<TeacherPackage> {
    return this.#transactions.run(async (tx) => {
      refuseEgpPrices(input);
      // 006:T004 (the owner's «موافق على التلاتة (أ)»): the switch's key first, as a create takes it.
      // 006:T028 (FR-752): each track's key whose old-style package the edit could give.
      for (const track of switchKeysOf(input)) await this.#store.lockProgrammeSwitch(tx, track);
      await this.#store.lockAccount(tx, teacherUserId);
      const current = await this.#store.packageOf(tx, teacherUserId, input.packageId);
      if (current === null) throw new DomainError('NOT_FOUND');
      // 003:T135: a package naming an ijazah stays on the ijazah track (`packages_credential_track_check`).
      if ((current.ijazah ?? null) !== null && input.track === 'recitation') shapeRefused('track');
      // 003:T135 (the owner's Q-A4 (a), 2026-12-14): a recitation package never moves onto the
      // ijazah track, which names an ijazah; a programme turn of 006:T028 included.
      if (current.track === 'recitation' && input.track === 'ijazah_track') shapeRefused('track');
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
      // 006:T034 (FR-764; the owner's «لا مينفعش يفتحها», 2026-12-01): an inactive package is not
      // made active while its track's creation is off, read under the keys taken first
      // (`switchKeysOf`), the account's lock and the package's read, as the create reads it.
      if (change.isActive === true && !current.isActive && !(await switchOn())) {
        programmeRefused('isActive', 'package_creation_off');
      }
      // 006:T058 (FR-804; rule 121): one still in EGP is made active only with its dollar prices.
      if (
        change.isActive === true &&
        current.isProgramme &&
        current.usdPrices === null &&
        change.usdPrices === undefined
      ) {
        programmeRefused('isActive', 'dollar_prices_required');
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
      return answerOf(changed, counts.get(current.id) ?? NONE, await this.#egpRate(tx));
    });
  }

  /**
   * 006:T004: whether `programme_enabled` is on, read at the request; 006:T028 (FR-752): the
   * track's switch.
   */
  #switchOn(track: PackageTrack): Promise<boolean> {
    return switchOnOf(this.#settings, track);
  }

  /** 006:T004 (Q-5 (a)): whether the track's assessment fees are set, above 0 (006:T028, T085). */
  async #feeSet(track: PackageTrack): Promise<boolean> {
    return (await assessmentFeesOf(this.#settings, track)) !== null;
  }

  /**
   * 006:T034 (FR-764; the owner's «ايوة صح»): a new package under its track's creation switch,
   * refused `package_creation_off` while it is off. An active one needs the track's assessment price
   * set (`assessment_fee_unset`, 006:T004 Q-5 (a)); a draft does not.
   */
  async #refuseNewPackage(terms: NewProgrammeTerms, isActive: boolean): Promise<void> {
    if (!(await this.#switchOn(terms.track))) programmeRefused('track', 'package_creation_off');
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
    current: TeacherPackageRow,
    change: PackageChange,
    switchOn: () => Promise<boolean>,
  ): Promise<void> {
    const track = change.track ?? current.track;
    const turned = change.track !== undefined && change.track !== current.track;
    if (turned && change.isProgramme === undefined && (await switchOn())) {
      programmeRefused('track', 'programme_switch_on');
    }
    if (change.isProgramme === true && !(await switchOn())) {
      programmeRefused('usdPrices', 'programme_disabled');
    }
    const programme = current.isProgramme || change.isProgramme === true;
    const activated =
      (change.isActive ?? current.isActive) && !(current.isProgramme && current.isActive);
    if (programme && activated && !(await this.#feeSet(track))) {
      programmeRefused('isActive', 'assessment_fee_unset');
    }
  }

  /**
   * `teacher.packages.averagePrice` (003:T113): the average price per session over at least three
   * other published teachers; `requester` is the session's gender, the teacher's own. 006:T058
   * (FR-804): in US cents, with its equivalent in the currency of the teacher's own country. 002:T220:
   * with how many teachers it asks for, in every answer, the empty one too.
   */
  async averagePrice(
    teacherUserId: string,
    requester: RequesterGender,
    input: PackagesAveragePriceInput,
    claim: CountryClaim | null = null,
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
        return { minTeachers };
      }
      const [first_usd_cents, ...rest_usd_cents] = counted.map(
        ({ sessionPrice_usd_cents }) => sessionPrice_usd_cents,
      );
      if (first_usd_cents === undefined) return { minTeachers };
      const average_usd_cents = averageUsdCents([first_usd_cents, ...rest_usd_cents]);
      const rates = await this.#ratesOf(tx, teacherUserId, claim);
      if (rates === undefined)
        return { averagePerSession_usd_cents: average_usd_cents, minTeachers };
      const { currency, rate } = rates.own;
      return {
        averagePerSession_usd_cents: average_usd_cents,
        averageEquivalent: approximateMoney(average_usd_cents, currency, rate),
        averagePerSession_piasters: toPlainNumber(
          approximatePiasters(average_usd_cents, rates.egpRate),
        ),
        minTeachers,
      };
    });
  }
}
