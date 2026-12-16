// T018 (FR-311, FR-312, FR-314, R-218): the catalog module's `packages` rows as the teacher's own
// packages read and write them, and whether a subject is one of the teacher's `teacher_subjects`.
// Queries only, each on the caller's transaction; the service takes its locks first (T005's rule
// 1). Every read and write of a package names its teacher beside its id, so another teacher's
// package id reads nothing and writes nothing (PR #109's review, M3). The one exception is T032's
// `bookablePackageOf`, the booking sheet's read by the id a student names, reached through the
// entry; read-only, no lock.
//
// The price columns are `bigint`; they enter and leave this file as `Piasters` through
// `packages/money` (R-MONEY-1), and the length as the contract's `30 | 45 | 60`, which the database
// holds too (ERD §15 rule 36).
//
// 006:T004 (R-503, FR-704; data-model.md «packages»): a package has one of two shapes, which the
// database checks (ERD section 15 rule 73): a count, a length and a total, `is_programme` false (a
// recitation package, or an ijazah-track one made while `programme_enabled` was off); or a
// programme package, `ijazah_track`, its three session prices set and the old three NULL. Every read
// here branches on `is_programme`, never on the track alone, and a row of neither shape is refused,
// never answered.
//
// 006:T058 (FR-804, SRS DEC-148; ERD section 15 rule 121): a programme package's three prices are in US
// cents. One of before still holds its EGP prices alone, and is inactive until its teacher types the
// dollar ones, which drop the EGP ones. The teacher's own reads here answer the dollars; booking's and
// discovery's reads are still in EGP, and take them through `packages.egp-view.ts`.
import {
  type PackageTrack,
  type RiwayaSummary,
  SESSION_LENGTHS_MINUTES,
  type SessionLengthMinutes,
  sessionLengthMinutes,
  type SubjectSummary,
} from '@ijazah/contracts';
import { piasters, type Piasters, toPlainNumber, usdCents, type UsdCents } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { lockKey } from '../../platform/db/row-lock.js';

// 003:T135: the insert reads the teacher's credential, this module's table too.
type Client = Pick<Transaction, 'package' | 'teacherCredential'>;

/** 006:T058 (contracts `programmeUsdPrices`): a programme package's session price for each length. */
export interface ProgrammeUsdPriceRow {
  readonly m30_usd_cents: UsdCents;
  readonly m45_usd_cents: UsdCents;
  readonly m60_usd_cents: UsdCents;
}

/**
 * 006:T004 (R-503, FR-704; contracts `programmePrices`): a programme package's session price for
 * each length, whole piasters above zero (ERD section 15 rule 74). 006:T058: what a package of before
 * holds, and what `packages.egp-view.ts` answers for one in dollars.
 */
export interface ProgrammePriceRow {
  readonly m30_piasters: Piasters;
  readonly m45_piasters: Piasters;
  readonly m60_piasters: Piasters;
}

/**
 * The terms of a package with a count, a length and a total: a recitation package, or an
 * ijazah-track one made while `programme_enabled` was off (006:T004, K-3: unchanged).
 */
export interface FixedTerms {
  readonly track: PackageTrack;
  /**
   * 006:T002 (R-503, DEC-110): false on every package but a programme one, an ijazah-track package
   * made before the programme included, which the switch keeps from being reactivated.
   */
  readonly isProgramme: false;
  readonly sessionCount: number;
  readonly sessionDurationMinutes: SessionLengthMinutes;
  readonly price_piasters: Piasters;
}

/**
 * 006:T004 (R-503): a programme package's terms, an `ijazah_track` one made while the switch is on:
 * its three session prices; its count, length and total come at the offer (R-506).
 */
export interface ProgrammeTerms {
  /** 006:T028 (B-FA; SRS DEC-116, FR-752): either track (ERD §15 rule 92). */
  readonly track: PackageTrack;
  readonly isProgramme: true;
  readonly prices: ProgrammePriceRow;
  /** 006:T060: the dollars those are the Egyptian pounds of; null on a package of before them. */
  readonly usdPrices?: ProgrammeUsdPriceRow | null;
}

/**
 * 006:T058 (rule 121): a programme package's terms as its row holds them: the dollar prices, or the
 * EGP ones of before alone.
 */
export interface DollarTerms {
  readonly track: PackageTrack;
  readonly isProgramme: true;
  readonly usdPrices: ProgrammeUsdPriceRow | null;
  readonly oldPrices: ProgrammePriceRow | null;
}

/**
 * 003:T135 (SRS DEC-131; Q5 (a), F2): the approved ijazah an ijazah-track package names, and its
 * riwaya from the list when the ijazah has one (002:T209).
 */
export interface PackageIjazahRow {
  readonly credentialId: string;
  readonly riwaya: RiwayaSummary | null;
}

/** A package beside its terms. */
interface PackageBase {
  readonly id: string;
  readonly subject: SubjectSummary;
  readonly isActive: boolean;
  /**
   * 003:T135: the ijazah it names; null on a recitation package and on an older one. Optional for
   * the rows other modules' specs build by hand; every read here sets it.
   */
  readonly ijazah?: PackageIjazahRow | null;
}

/** One of the teacher's packages with its subject's two names, by shape (006:T004). */
export type PackageRow = PackageBase & (FixedTerms | ProgrammeTerms);

/** 006:T058: the dollar prices of a package to write. */
export interface NewProgrammeTerms {
  readonly track: PackageTrack;
  readonly isProgramme: true;
  readonly usdPrices: ProgrammeUsdPriceRow;
}

/**
 * A package to write: the teacher's; 003:T135: on the launch subject, naming one of the teacher's
 * approved ijazahs on the ijazah track (`insertPackage` checks it), none on the recitation one.
 */
export type NewPackageRow = {
  readonly teacherUserId: string;
  readonly subjectId: string;
  readonly credentialId: string | null;
  readonly isActive: boolean;
} & (FixedTerms | NewProgrammeTerms);

/**
 * The fields an edit changes; the subject never changes (contracts `packagesUpdateInput`). 006:T004:
 * the prices on a programme package; `isProgramme` with them turns a package into a programme one,
 * today's three columns NULL (the service decides when, R-503). 006:T058: in US cents, the EGP ones
 * dropped with them.
 */
export interface PackageChange {
  readonly track?: PackageTrack;
  readonly sessionCount?: number;
  readonly sessionDurationMinutes?: SessionLengthMinutes;
  readonly price_piasters?: Piasters;
  readonly usdPrices?: ProgrammeUsdPriceRow;
  readonly isProgramme?: true;
  readonly isActive?: boolean;
}

interface PriceColumns {
  readonly price30Piasters: bigint | null;
  readonly price45Piasters: bigint | null;
  readonly price60Piasters: bigint | null;
}

interface UsdPriceColumns {
  readonly price30UsdCents: bigint | null;
  readonly price45UsdCents: bigint | null;
  readonly price60UsdCents: bigint | null;
}

export interface TermsColumns extends PriceColumns {
  readonly track: PackageTrack;
  readonly isProgramme: boolean;
  readonly sessionCount: number | null;
  readonly sessionDurationMinutes: number | null;
  readonly pricePiasters: bigint | null;
}

/** A row the database's shape check (ERD section 15 rule 73) would have refused. */
function shapeBroken(): never {
  throw new Error('packages: a row breaks the programme shape check (ERD section 15 rule 73)');
}

function amountOf(column: bigint | null): Piasters {
  return column === null ? shapeBroken() : piasters(Number(column));
}

function centsOf(column: bigint | null): UsdCents {
  return column === null ? shapeBroken() : usdCents(Number(column));
}

/** 006:T058: the dollar prices of a programme package's row; null on one of before. */
export function usdPricesOf(columns: UsdPriceColumns): ProgrammeUsdPriceRow | null {
  const { price30UsdCents, price45UsdCents, price60UsdCents } = columns;
  if (price30UsdCents === null && price45UsdCents === null && price60UsdCents === null) return null;
  return {
    m30_usd_cents: centsOf(price30UsdCents),
    m45_usd_cents: centsOf(price45UsdCents),
    m60_usd_cents: centsOf(price60UsdCents),
  };
}

/** The prices of a programme package's row (006:T004); 006:T058: of one of before. */
function pricesOf(columns: PriceColumns): ProgrammePriceRow {
  return {
    m30_piasters: amountOf(columns.price30Piasters),
    m45_piasters: amountOf(columns.price45Piasters),
    m60_piasters: amountOf(columns.price60Piasters),
  };
}

/**
 * The package's terms by shape; a row of neither shape is refused, never answered (006:T004).
 * Discovery's reads of the same columns map them here too. 006:T058: in EGP, so a package in dollars
 * is refused here (006:T059: discovery reads its dollars by `usdPricesOf`).
 */
export function packageTermsOf(columns: TermsColumns): FixedTerms | ProgrammeTerms {
  if (columns.isProgramme) {
    return { track: columns.track, isProgramme: true, prices: pricesOf(columns) };
  }
  return fixedTermsOf(columns);
}

/** 006:T058: the terms as the row holds them. */
function heldTermsOf(columns: TermsColumns & UsdPriceColumns): FixedTerms | DollarTerms {
  if (!columns.isProgramme) return fixedTermsOf(columns);
  const usdPrices = usdPricesOf(columns);
  return {
    track: columns.track,
    isProgramme: true,
    usdPrices,
    oldPrices: usdPrices === null ? pricesOf(columns) : null,
  };
}

function fixedTermsOf(columns: TermsColumns): FixedTerms {
  if (columns.sessionCount === null) return shapeBroken();
  return {
    track: columns.track,
    isProgramme: false,
    sessionCount: columns.sessionCount,
    sessionDurationMinutes: sessionLengthMinutes.parse(columns.sessionDurationMinutes),
    price_piasters: amountOf(columns.pricePiasters),
  };
}

/**
 * The columns a programme package's three prices are written to (006:T004); 006:T058: the dollar ones,
 * the EGP ones of before NULL (rule 121).
 */
function priceColumnsOf(prices: ProgrammeUsdPriceRow) {
  return {
    price30UsdCents: BigInt(prices.m30_usd_cents),
    price45UsdCents: BigInt(prices.m45_usd_cents),
    price60UsdCents: BigInt(prices.m60_usd_cents),
    price30Piasters: null,
    price45Piasters: null,
    price60Piasters: null,
  };
}

/** Today's three columns of a programme package: NULL (rule 73). */
const NO_FIXED_TERMS = { sessionCount: null, sessionDurationMinutes: null, pricePiasters: null };

/** 003:T135: the ijazah's id and its listed riwaya, as `readPackages` selects them. */
interface CredentialColumns {
  readonly id: string;
  readonly listedRiwaya: RiwayaSummary | null;
}

function rowOf({
  id,
  subject,
  isActive,
  credential,
  ...columns
}: TermsColumns &
  UsdPriceColumns & {
    readonly id: string;
    readonly subject: SubjectSummary;
    readonly isActive: boolean;
    readonly credential: CredentialColumns | null;
  }): TeacherPackageRow {
  const ijazah =
    credential === null ? null : { credentialId: credential.id, riwaya: credential.listedRiwaya };
  return { id, subject, isActive, ijazah, ...heldTermsOf(columns) };
}

/** Whether the subject is one of the teacher's `teacher_subjects` (FR-311, FR-PROFILE-11). */
export async function holdsSubject(
  tx: Pick<Transaction, 'teacherSubject'>,
  teacherUserId: string,
  subjectId: string,
): Promise<boolean> {
  const held = await tx.teacherSubject.findUnique({
    where: { teacherUserId_subjectId: { teacherUserId, subjectId } },
    select: { id: true },
  });
  return held !== null;
}

/** The teacher's packages, of `packageId` only when named, oldest first (the id is a UUID v7). */
/**
 * A teacher's package as the teacher's list and edits answer it. B-FA lane r2 (2026-12-01, the owner's «لا انا عايز زر التجديد يكون لكل اشتراك»): no renewal switch
 * here any more; it is each enrollment's (`programmes.renewal_enabled`, booking's).
 */
export type TeacherPackageRow = PackageBase & (FixedTerms | DollarTerms);

async function readPackages(
  tx: Client,
  teacherUserId: string,
  packageId?: string,
): Promise<TeacherPackageRow[]> {
  const rows = await tx.package.findMany({
    where: { teacherUserId, ...(packageId === undefined ? {} : { id: packageId }) },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      // Subjects are never deleted: the table has no `deleted_at`.
      subject: { select: { id: true, nameAr: true, nameEn: true } },
      isActive: true,
      // 003:T135: the ijazah it names and that ijazah's riwaya from the list (002:T209).
      credential: {
        select: { id: true, listedRiwaya: { select: { id: true, nameAr: true, nameEn: true } } },
      },
      track: true,
      isProgramme: true,
      sessionCount: true,
      sessionDurationMinutes: true,
      pricePiasters: true,
      price30Piasters: true,
      price45Piasters: true,
      price60Piasters: true,
      price30UsdCents: true,
      price45UsdCents: true,
      price60UsdCents: true,
    },
  });
  return rows.map(rowOf);
}

/** The teacher's packages, oldest first. */
export function packagesOf(tx: Client, teacherUserId: string): Promise<TeacherPackageRow[]> {
  return readPackages(tx, teacherUserId);
}

/**
 * The teacher of the package of that id, active or not; null for an unknown id (T037: a hold names
 * its package, and `checkout.current` reads it with its teacher).
 */
export async function packageOwnerOf(tx: Client, packageId: string): Promise<string | null> {
  const row = await tx.package.findUnique({
    where: { id: packageId },
    select: { teacherUserId: true },
  });
  return row?.teacherUserId ?? null;
}

/**
 * 003:T135 (FR-358 as amended; the owner's «أ», 2026-12-14): the riwaya of the list of the approved
 * ijazah each package names, for the checkout's and the enrollments' lines, in one read for every
 * package asked; a package naming none, an unlisted one or one no longer approved is left out.
 */
export async function packageRiwayasOf(
  tx: Pick<Transaction, 'package'>,
  packageIds: readonly string[],
): Promise<ReadonlyMap<string, RiwayaSummary>> {
  if (packageIds.length === 0) return new Map();
  const rows = await tx.package.findMany({
    where: { id: { in: [...new Set(packageIds)] } },
    select: {
      id: true,
      credential: {
        select: {
          status: true,
          listedRiwaya: { select: { id: true, nameAr: true, nameEn: true } },
        },
      },
    },
  });
  return new Map(
    rows.flatMap(({ id, credential }) =>
      credential?.status === 'approved' && credential.listedRiwaya !== null
        ? [[id, credential.listedRiwaya] as const]
        : [],
    ),
  );
}

/** The teacher's package of that id; null for an unknown id and for another teacher's. */
export async function packageOf(
  tx: Client,
  teacherUserId: string,
  packageId: string,
): Promise<TeacherPackageRow | null> {
  const [row] = await readPackages(tx, teacherUserId, packageId);
  return row ?? null;
}

/** 003:T113: which packages the average-price hint reads. */
export interface PeerPackagesQuery {
  /** The teacher asking, whose own packages are left out. */
  readonly viewer: string;
  readonly track: PackageTrack;
  readonly sessionDurationMinutes: SessionLengthMinutes;
}

/**
 * 003:T113: one package of the pool and its teacher, its price per session for the asked length
 * (006:T004, DEC-88 as amended, FR-704a); 006:T058 (FR-804): in US cents.
 */
export interface PeerPackageRow {
  readonly teacherUserId: string;
  readonly sessionPrice_usd_cents: UsdCents;
}

/** The contract's three lengths, 30, 45 and 60 minutes (FR-PROFILE-2 as amended). */
const [SHORTEST, MIDDLE] = SESSION_LENGTHS_MINUTES;

/** 006:T004: a programme package's price for a length (R-503). */
export function priceForLength(prices: ProgrammePriceRow, minutes: SessionLengthMinutes): Piasters {
  if (minutes === SHORTEST) return prices.m30_piasters;
  return minutes === MIDDLE ? prices.m45_piasters : prices.m60_piasters;
}

/** 006:T058: a programme package's dollar price for a length. */
export function usdPriceForLength(
  prices: ProgrammeUsdPriceRow,
  minutes: SessionLengthMinutes,
): UsdCents {
  if (minutes === SHORTEST) return prices.m30_usd_cents;
  return minutes === MIDDLE ? prices.m45_usd_cents : prices.m60_usd_cents;
}

/**
 * 003:T113 (SRS DEC-88): the other teachers' active packages on the track and length; the service
 * keeps those whose teacher the visibility predicate shows. 006:T004: every programme package, by its
 * price of that length. 006:T058: those alone, since an active package priced in EGP is a package of
 * before the dollars, which cannot be averaged with them. Read-only, no lock.
 */
export async function peerPackagesOf(
  tx: Client,
  query: PeerPackagesQuery,
): Promise<PeerPackageRow[]> {
  const rows = await tx.package.findMany({
    where: {
      isActive: true,
      track: query.track,
      teacherUserId: { not: query.viewer },
      isProgramme: true,
    },
    select: {
      teacherUserId: true,
      price30UsdCents: true,
      price45UsdCents: true,
      price60UsdCents: true,
    },
  });
  return rows.map((row): PeerPackageRow => ({
    teacherUserId: row.teacherUserId,
    sessionPrice_usd_cents: usdPriceForLength(
      usdPricesOf(row) ?? shapeBroken(),
      query.sessionDurationMinutes,
    ),
  }));
}

/** An active package with a count and a length, as the booking sheet reads it (T032). */
export interface FixedBookablePackage {
  readonly id: string;
  readonly teacherUserId: string;
  readonly isProgramme: false;
  readonly sessionCount: number;
  readonly sessionDurationMinutes: SessionLengthMinutes;
}

/**
 * 006:T004 (R-503): an active programme package as the booking sheet reads it; its assessment's length
 * is §3.14's `assessment_duration_minutes` (T005). 006:T058: no price, which no booking reads here.
 */
export interface ProgrammeBookablePackage {
  readonly id: string;
  readonly teacherUserId: string;
  readonly isProgramme: true;
  /** 006:T028 (FR-752): whose switch, fee and length the booking reads. */
  readonly track: PackageTrack;
}

/** An active package's teacher and terms (T032); 006:T004: by shape, on `isProgramme`. */
export type BookablePackage = FixedBookablePackage | ProgrammeBookablePackage;

/**
 * The active package `packageId` with its teacher, or null for an unknown or inactive one (T032,
 * FR-350). The one read of a package by its id alone: a student names a package, never its
 * teacher, so booking asks identity's predicate of the teacher this answers before it reads, or
 * answers, anything else (R-GENDER-2, R-201). 006:T004: a programme package is answered whatever
 * the switch and the assessment's price say; whether it may be booked now is the caller's to ask
 * (`programmeAvailabilityOf`, Q-5 (a)).
 */
export async function bookablePackageOf(
  tx: Client,
  packageId: string,
): Promise<BookablePackage | null> {
  const row = await tx.package.findFirst({
    where: { id: packageId, isActive: true },
    select: {
      id: true,
      teacherUserId: true,
      track: true,
      isProgramme: true,
      sessionCount: true,
      sessionDurationMinutes: true,
    },
  });
  if (row === null) return null;
  const { id, teacherUserId, track } = row;
  if (row.isProgramme) {
    return { id, teacherUserId, isProgramme: true, track };
  }
  if (row.sessionCount === null) return shapeBroken();
  return {
    id,
    teacherUserId,
    isProgramme: false,
    sessionCount: row.sessionCount,
    sessionDurationMinutes: sessionLengthMinutes.parse(row.sessionDurationMinutes),
  };
}

/** The columns a new package's terms are written to, by shape (006:T004). */
function termColumnsOf(terms: FixedTerms | NewProgrammeTerms) {
  if (terms.isProgramme) {
    return {
      track: terms.track,
      isProgramme: true,
      ...NO_FIXED_TERMS,
      ...priceColumnsOf(terms.usdPrices),
    };
  }
  return {
    track: terms.track,
    isProgramme: false,
    sessionCount: terms.sessionCount,
    sessionDurationMinutes: terms.sessionDurationMinutes,
    pricePiasters: BigInt(toPlainNumber(terms.price_piasters)),
  };
}

/**
 * 003:T135 (ERD §4 row 106): whether the credential is one of the teacher's approved ijazahs. Read
 * after the teacher's account lock, which every credential decision takes first (T005's rule 2),
 * so the answer holds until the package is written.
 */
async function isApprovedIjazahOf(
  tx: Client,
  teacherUserId: string,
  credentialId: string,
): Promise<boolean> {
  const held = await tx.teacherCredential.findFirst({
    where: { id: credentialId, teacherUserId, status: 'approved' },
    select: { id: true },
  });
  return held !== null;
}

/**
 * Writes the package and answers it as read back; 003:T135: null, writing nothing, when the package
 * names a credential that is not one of the teacher's approved ijazahs.
 */
export async function insertPackage(
  tx: Client,
  row: NewPackageRow,
): Promise<TeacherPackageRow | null> {
  const { teacherUserId, subjectId, credentialId, isActive } = row;
  if (credentialId !== null && !(await isApprovedIjazahOf(tx, teacherUserId, credentialId))) {
    return null;
  }
  const { id } = await tx.package.create({
    data: { teacherUserId, subjectId, credentialId, isActive, ...termColumnsOf(row) },
    select: { id: true },
  });
  const [written] = await readPackages(tx, teacherUserId, id);
  if (written === undefined) throw new Error('packages: the package written is not there to read');
  return written;
}

/** Changes the teacher's package; whether it did (false for another teacher's id). */
export async function changePackage(
  tx: Client,
  teacherUserId: string,
  packageId: string,
  change: PackageChange,
): Promise<boolean> {
  const { price_piasters, usdPrices, isProgramme, ...rest } = change;
  const { count } = await tx.package.updateMany({
    where: { id: packageId, teacherUserId },
    data: {
      ...rest,
      ...(price_piasters === undefined
        ? {}
        : { pricePiasters: BigInt(toPlainNumber(price_piasters)) }),
      ...(isProgramme === undefined ? {} : { isProgramme, ...NO_FIXED_TERMS }),
      ...(usdPrices === undefined ? {} : priceColumnsOf(usdPrices)),
    },
  });
  return count === 1;
}

/**
 * 006:T004 (Q-D1 (a)): the one id the switch's advisory key is taken over, the setting's key;
 * 006:T028 (FR-752): each track's.
 */
const PROGRAMME_SWITCH_IDS: Readonly<Record<PackageTrack, string>> = {
  ijazah_track: 'programme_enabled',
  recitation: 'recitation_programme_enabled',
};

/**
 * 006:T004 (SRS DEC-110; Q-D1 (a)): the programme switch's advisory key until the transaction
 * ends. A new old-style ijazah-track package takes it before any row lock and before it reads the
 * switch; `settings.update` of `programme_enabled` takes it before it writes the value. So a create
 * either commits first and the turn-on then deactivates it, or waits and reads the switch on.
 */
export function lockProgrammeSwitch(
  tx: Transaction,
  track: PackageTrack = 'ijazah_track',
): Promise<void> {
  return lockKey(tx, 'programme-switch', PROGRAMME_SWITCH_IDS[track]);
}
