// T025 (FR-332 to FR-335, FR-338; research R-204 as amended 2026-11-01, analysis C2;
// app-surface.md "`discovery` — booking's router over catalog's service"): discovery's cards, the
// subject tabs and the riwaya filter's values. The `discovery` router is booking's (T026, T027),
// which composes these with each card's nearest free slot and limits every call by
// `rate_limit_search` (FR-338); this service is read-only and takes no lock.
//
// THE TWO STEPS (R-201, R-204). The predicate and the order's keys (rating, review count, name, id)
// are identity's columns, so catalog never orders by them: it computes the candidate ids its own
// tables allow (a teacher with an active package, of the subject tab and the track when named, in
// one package; with an approved credential of the riwaya when named) and hands them, with the
// name prefix, the minimum rating and the cursor, to identity's `visibleTeacherPage`, which applies
// the predicate with the requester's gender, orders and cuts the page. The cards keep that order.
// One row more than the page is asked for, so a next cursor is written only while more remain.
//
// THE TABS (FR-332, R-GENDER-3; PR #109's review, follow-up 1). On the first page only: per active
// subject, the visible teachers with an active package in it, and for all subjects the visible
// teachers with any active package: the candidate set of the cards with no filter, counted after
// the predicate, so a tab's count is the number of cards its tab lists.
//
// FOLDING (R-203). A riwaya is matched, and the riwaya values deduplicated, by `ijazah_fold`, shown
// as transcribed. The matched length of a name is the longest prefix of the name as stored whose
// fold equals the fold of the query, so the marks after the last matched letter are marked with it;
// counted in UTF-16 units, as the phone slices the name, and never splitting a code point. Both
// folds are the kernel's `foldedTexts`: no second fold is written here.
//
// THE SEARCH BY SUBJECT (T070, FR-333, R-203; removed by 003:T135, a query matches the name only). A query matches a subject when the subject is active
// and its Arabic or its English name, folded, begins with the folded query: a prefix, as the name's.
// Its teachers are the candidates with an active package in a matched subject (of the tab and the
// track when named, in one package, as any candidate), and identity keeps them beside the names
// with the prefix, under the same predicate, order and cursor. A card the subject alone matched
// carries no `match`: no part of its name matched.
//
// THE PROFILE (T027, FR-331, FR-336, R-GENDER-2). `discovery.teacher` asks identity's predicate for
// the one teacher, for `discover` with the requester's gender, before anything else is read: a
// teacher it does not answer, excluded or unknown, is NOT_FOUND with no field, so the two cannot be
// told apart. A visible one is answered with the photo as the storage port's signed link that lapses
// after `document_link_ttl_seconds` (never `users.photo_key`), the subjects of its
// `teacher_subjects` (an approved credential's), and its active packages, each with the price per
// session `packages/money` computes (FR-337). No riwaya, tariq or chain is read (Phase 4,
// FR-ISNAD-5); the remedy line is the phone's fixed copy per track (ADR 0018 D2, T024).
//
// THE PROGRAMME PACKAGE (006:T004; FR-704, R-516; Q-5 (a)). A programme package is shown only while
// its own track's assessment fee is set (FR-752, read at each request; 006:T059): on the profile with
// its three session prices, their lowest and highest and its track's fee; on a card through its lowest
// price; and as an offering, so a teacher whose only active package is a programme one is no
// candidate, no tab counts it and the riwaya filter takes none of its values while that fee is unset.
//
// THE PRICES (006:T059; FR-805, FR-807). Every price is answered as the asking student reads it
// (`discovery.prices.ts`): their own currency, or dollars and the cause; the published `_piasters`
// fields stay, their worth in pounds. The page's order is identity's and never the price's; the
// cheapest package is chosen on the dollars, so a country changes neither.
//
// THE TRACKS (003:T135; SRS DEC-131; the owner's Q-A2 (a), 2026-12-14). A teacher is listed on
// مسار الحفظ when the teacher chose it, and on مسار الإجازة when the teacher holds an approved
// ijazah, chosen or not, each with an active package shown of that track. The candidates of a track
// are the teachers listed on it, «الكل» those listed on either; `trackTabs` counts each after the
// predicate. A query matches the name only (the subject search is gone). The riwaya filter is the
// seeded list's (`riwayaId`), over the approved ijazahs; the card answers the photo (a signed link),
// the listed riwayat and the tracks, and no subject. The profile (003:T136) answers the tracks and
// the approved ijazahs' riwaya, tariq and chain, read only after the predicate answered the teacher.
import {
  type DiscoveryBrowseInput,
  type DiscoveryBrowseOutput,
  type DiscoveryCard,
  type DiscoveryFiltersInput,
  type DiscoveryFiltersOutput,
  type DiscoveryTab,
  type DiscoveryTeacherIjazah,
  type DiscoveryTeacherInput,
  type DiscoveryTeacherOutput,
  type DiscoveryTeacherPackage,
  type PackageTrack,
} from '@ijazah/contracts';
import {
  lowest,
  money,
  perSession,
  type Piasters,
  toPlainNumber,
  type UsdCents,
} from '@ijazah/money';
import { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import { DOCUMENT_LINK_TTL_SETTING, documentLinkTtl } from '../../platform/settings/keys.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type {
  TeacherPageQuery,
  TeacherTrack,
  VisibilityPurpose,
  VisibleTeacher,
} from '../identity/index.js';
import { readCursor, writeCursor } from './discovery-cursor.js';
import {
  openTracksOf,
  type PricedReader,
  rangeOf,
  readsPoundsOf,
  type ShownPrice,
  type StudentPrices,
  studentPricesOf,
  type StudentPricingPorts,
} from './discovery.prices.js';
import type {
  ApprovedChainRow,
  ApprovedIjazahRow,
  CardPackage,
  CardSubject,
  DollarProgrammeTerms,
  ListedRiwaya,
  Offering,
  ProfilePackage,
  RiwayaRow,
} from './discovery.repository.js';
import type { FixedTerms } from './packages.repository.js';
import type { SubjectRow } from './subjects.repository.js';
import { tracksShownOf } from './teacher-tracks.js';

export const DISCOVERY_PAGE_SIZE_SETTING = 'discovery_page_size';

const positiveWhole = z.int().positive();

/** The order the riwaya filter lists its values in. */
const riwayaOrder = new Intl.Collator('ar').compare;

/** What discovery reads, each on the caller's transaction: this module's rows and identity's entry. */
export interface DiscoveryStore {
  offerings(tx: Transaction, subjectId?: string): Promise<Offering[]>;
  riwayas(tx: Transaction, subjectId?: string): Promise<RiwayaRow[]>;
  subjectsOf(tx: Transaction, teacherIds: readonly string[]): Promise<CardSubject[]>;
  packagesOf(tx: Transaction, teacherIds: readonly string[]): Promise<CardPackage[]>;
  /** The teacher's active packages, for the profile (T027). */
  profilePackagesOf(tx: Transaction, teacherId: string): Promise<ProfilePackage[]>;
  activeSubjects(tx: Transaction): Promise<SubjectRow[]>;
  /** The kernel's `ijazah_fold` of each text, in order (R-203). */
  fold(tx: Transaction, texts: readonly string[]): Promise<string[]>;
  /** Identity's predicate over `teacherIds` (R-201). */
  visibleTeachers(
    tx: Transaction,
    requester: RequesterGender,
    query: { readonly purpose: VisibilityPurpose; readonly teacherIds: readonly string[] },
  ): Promise<VisibleTeacher[]>;
  /** 003:T135: the tracks each teacher chose, identity's (Q-A2 (a)). */
  chosenTracksOf(
    tx: Transaction,
    teacherIds: readonly string[],
  ): Promise<ReadonlyMap<string, readonly TeacherTrack[]>>;
  /** 003:T135: the approved ijazahs of `teacherIds` and their listed riwayat. */
  approvedIjazahsOf(tx: Transaction, teacherIds: readonly string[]): Promise<ApprovedIjazahRow[]>;
  /** 003:T136: one visible teacher's approved ijazahs with their chains. */
  approvedChainsOf(tx: Transaction, teacherId: string): Promise<ApprovedChainRow[]>;
  /** Identity's ordered page of the visible teachers among the candidates (R-204). */
  visibleTeacherPage(
    tx: Transaction,
    requester: RequesterGender,
    query: TeacherPageQuery,
  ): Promise<VisibleTeacher[]>;
}

/**
 * `discovery.browse`, `discovery.filters` and `discovery.teacher` as booking's router calls them
 * (T026, T027).
 */
export interface DiscoveryCatalog {
  /**
   * The cards of one page, and on the first page the subject tabs; `requester` is the session's
   * gender (R-GENDER-4). No card carries `nearestSlot`, which is booking's (T026). 006:T059: priced
   * for `reader`; with none named, for a reader of no known country.
   */
  browse(
    tx: Transaction,
    requester: RequesterGender,
    input: DiscoveryBrowseInput,
    reader?: PricedReader,
  ): Promise<DiscoveryBrowseOutput>;
  /** The riwaya filter's values for the subject (FR-334). */
  filters(
    tx: Transaction,
    requester: RequesterGender,
    input: DiscoveryFiltersInput,
  ): Promise<DiscoveryFiltersOutput>;
  /** The teacher's profile (T027, FR-336); NOT_FOUND, with no field, for an excluded or unknown one. */
  teacher(
    tx: Transaction,
    requester: RequesterGender,
    input: DiscoveryTeacherInput,
    reader?: PricedReader,
  ): Promise<DiscoveryTeacherOutput>;
}

export interface DiscoveryServiceDependencies {
  readonly settings: SettingsReader;
  /** The profile photo's signed link (T027). */
  readonly storage: Pick<StoragePort, 'temporaryLink'>;
  readonly store: DiscoveryStore;
  /** 006:T059: pricing's ports; none bound, a read that shows a price is refused `rate_missing`. */
  readonly pricing?: StudentPricingPorts;
}

/**
 * The bio's first line, as the teacher wrote it: the card shows about two lines (screens.md §4).
 * Cut at the teacher's own line break, not at a length, which would be a limit to read from settings
 * (FR-034, R-MONEY-12).
 */
function excerptOf(bio: string): string {
  return bio.trim().split(/\r?\n/, 1)[0]?.trim() ?? '';
}

/** `items` grouped by `key`, each group in the items' order. */
function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(key(item));
    if (group === undefined) groups.set(key(item), [item]);
    else group.push(item);
  }
  return groups;
}

/** 006:T004 (Q-5 (a)), 006:T059: a programme package only while its own track's fee is set. */
function isShown(
  pkg: { readonly isProgramme: boolean; readonly track: PackageTrack },
  openTracks: ReadonlySet<PackageTrack>,
): boolean {
  return !pkg.isProgramme || openTracks.has(pkg.track);
}

/** A programme package's three prices of a session, in dollars. */
function dollarsOf({ usdPrices }: DollarProgrammeTerms): [UsdCents, UsdCents, UsdCents] {
  return [usdPrices.m30_usd_cents, usdPrices.m45_usd_cents, usdPrices.m60_usd_cents];
}

/**
 * One shown package as the contract answers it, its prices the reader's (006:T004, T059). 006:T075: a
 * package of the shape before, in pounds alone, carries them as read only by a student who reads pounds.
 */
async function profileAnswerOf(
  pkg: ProfilePackage,
  prices: () => Promise<StudentPrices>,
  readsPounds: () => Promise<boolean>,
): Promise<DiscoveryTeacherPackage> {
  if (!pkg.isProgramme) {
    const perSession_piasters = perSession(pkg.price_piasters, pkg.sessionCount);
    const inPounds = (await readsPounds())
      ? {
          price: { price: money('EGP', pkg.price_piasters) },
          perSession: { price: money('EGP', perSession_piasters) },
        }
      : {};
    return {
      packageId: pkg.id,
      subject: pkg.subject,
      track: pkg.track,
      sessionCount: pkg.sessionCount,
      sessionDurationMinutes: pkg.sessionDurationMinutes,
      price_piasters: toPlainNumber(pkg.price_piasters),
      perSession_piasters: toPlainNumber(perSession_piasters),
      ...inPounds,
      ...packageIjazahOf(pkg),
    };
  }
  const { sessionPrice, assessmentPrice } = await prices();
  const { m30_usd_cents, m45_usd_cents, m60_usd_cents } = pkg.usdPrices;
  const [m30, m45, m60] = [m30_usd_cents, m45_usd_cents, m60_usd_cents].map(sessionPrice) as [
    ShownPrice,
    ShownPrice,
    ShownPrice,
  ];
  const { lowest_usd_cents, highest_usd_cents } = rangeOf(dollarsOf(pkg));
  const [least, most] = [sessionPrice(lowest_usd_cents), sessionPrice(highest_usd_cents)];
  const assessment = await assessmentPrice(pkg.track);
  return {
    packageId: pkg.id,
    subject: pkg.subject,
    track: pkg.track,
    isProgramme: true,
    prices: {
      m30_piasters: toPlainNumber(m30.worth_piasters),
      m45_piasters: toPlainNumber(m45.worth_piasters),
      m60_piasters: toPlainNumber(m60.worth_piasters),
    },
    priceRange: {
      lowest_piasters: toPlainNumber(least.worth_piasters),
      highest_piasters: toPlainNumber(most.worth_piasters),
    },
    assessmentPrice_piasters: toPlainNumber(assessment.worth_piasters),
    sessionPrices: { m30: m30.shown, m45: m45.shown, m60: m60.shown },
    sessionPriceRange: { lowest: least.shown, highest: most.shown },
    assessmentPrice: assessment.shown,
    ...packageIjazahOf(pkg),
  };
}

/**
 * 006:T059: a card's cheapest session as the reader reads it, chosen on the dollars, and its pounds
 * for the published field, beside a package of the shape before (pounds alone); null with none.
 */
function cheapestOf(
  offered: readonly (FixedTerms | DollarProgrammeTerms)[],
  prices: StudentPrices | undefined,
  readsPounds = false,
): Pick<DiscoveryCard, 'lowestPerSession' | 'lowestPerSession_piasters'> | null {
  const [first_usd_cents, ...rest_usd_cents] = offered.flatMap((pkg) =>
    pkg.isProgramme ? dollarsOf(pkg) : [],
  );
  const cheapest =
    first_usd_cents === undefined || prices === undefined
      ? undefined
      : prices.sessionPrice(rangeOf([first_usd_cents, ...rest_usd_cents]).lowest_usd_cents);
  const [one_piasters, ...others_piasters]: Piasters[] = [
    ...(cheapest === undefined ? [] : [cheapest.worth_piasters]),
    ...offered.flatMap((pkg) =>
      pkg.isProgramme ? [] : [perSession(pkg.price_piasters, pkg.sessionCount)],
    ),
  ];
  if (one_piasters === undefined) return null;
  const lowest_piasters = lowest([one_piasters, ...others_piasters]);
  // 006:T075: packages of the shape before alone, in pounds: their cheapest to a student who reads
  // pounds only, as the teacher's page answers them.
  const shown =
    cheapest?.shown ?? (readsPounds ? { price: money('EGP', lowest_piasters) } : undefined);
  return {
    lowestPerSession_piasters: toPlainNumber(lowest_piasters),
    ...(shown === undefined ? {} : { lowestPerSession: shown }),
  };
}

/** 003:T135: the approved ijazah a profile package names, its riwaya when listed; none otherwise. */
function packageIjazahOf({ ijazah }: ProfilePackage): Pick<DiscoveryTeacherPackage, 'ijazah'> {
  if (ijazah === null || ijazah === undefined) return {};
  const { credentialId, riwaya } = ijazah;
  return { ijazah: riwaya === null ? { credentialId } : { credentialId, riwaya } };
}

/** The teachers with an active package of the tab's subject and the track, both in one package. */
function candidatesOf(
  offerings: readonly Offering[],
  input: Pick<DiscoveryBrowseInput, 'subjectId' | 'track'>,
): Set<string> {
  return new Set(
    offerings
      .filter(
        ({ subjectId, track }) =>
          (input.subjectId === undefined || subjectId === input.subjectId) &&
          (input.track === undefined || track === input.track),
      )
      .map(({ teacherUserId }) => teacherUserId),
  );
}

/** 003:T135: each teacher's listed tracks, in the contract's order. */
type Listing = ReadonlyMap<string, readonly PackageTrack[]>;

/** 003:T135: the teachers listed on `track`, or on either for «الكل». */
function listedOn(listing: Listing, track: PackageTrack | undefined): Set<string> {
  return new Set(
    [...listing]
      .filter(([, tracks]) => track === undefined || tracks.includes(track))
      .map(([id]) => id),
  );
}

/** 003:T135: the listed riwayat of `rows`, once each, in the list's order. */
function riwayatOf(
  rows: readonly ApprovedIjazahRow[],
): { id: string; nameAr: string; nameEn: string }[] {
  const byId = new Map<string, ListedRiwaya>();
  for (const { riwaya } of rows) if (riwaya !== null) byId.set(riwaya.id, riwaya);
  return [...byId.values()]
    .sort((leftRiwaya, rightRiwaya) => leftRiwaya.sortOrder - rightRiwaya.sortOrder)
    .map(({ id, nameAr, nameEn }) => ({ id, nameAr, nameEn }));
}

/** 003:T136: one approved ijazah as the profile answers it. */
function ijazahAnswerOf(row: ApprovedChainRow): DiscoveryTeacherIjazah {
  return {
    credentialId: row.credentialId,
    ...(row.riwaya === null
      ? {}
      : { riwaya: { id: row.riwaya.id, nameAr: row.riwaya.nameAr, nameEn: row.riwaya.nameEn } }),
    ...(row.riwayaText === null ? {} : { riwayaText: row.riwayaText }),
    ...(row.tariq === null ? {} : { tariq: row.tariq }),
    chain: row.chain.map(({ position, names }) => ({ position, names: [...names] })),
  };
}

export class DiscoveryService implements DiscoveryCatalog {
  readonly #settings: SettingsReader;
  readonly #storage: Pick<StoragePort, 'temporaryLink'>;
  readonly #store: DiscoveryStore;
  readonly #pricing: StudentPricingPorts | undefined;

  constructor({ settings, storage, store, pricing }: DiscoveryServiceDependencies) {
    this.#settings = settings;
    this.#storage = storage;
    this.#store = store;
    this.#pricing = pricing;
  }

  /** 006:T075: whether the reader reads pounds, read once and only where a fixed package is shown. */
  #poundsFor(tx: Transaction, reader: PricedReader | undefined): () => Promise<boolean> {
    let pounds: Promise<boolean> | undefined;
    return () => (pounds ??= readsPoundsOf(tx, reader, this.#pricing));
  }

  /** The reader's prices, read once and only where a package in dollars is shown. */
  #pricesFor(tx: Transaction, reader: PricedReader | undefined): () => Promise<StudentPrices> {
    let prices: Promise<StudentPrices> | undefined;
    return () => (prices ??= studentPricesOf(tx, reader, this.#settings, this.#pricing));
  }

  async browse(
    tx: Transaction,
    requester: RequesterGender,
    input: DiscoveryBrowseInput,
    reader?: PricedReader,
  ): Promise<DiscoveryBrowseOutput> {
    const after = input.cursor === undefined ? undefined : readCursor(input.cursor);
    const size = await this.#settings.read(DISCOVERY_PAGE_SIZE_SETTING, positiveWhole);
    const openTracks = await openTracksOf(this.#settings);
    const offerings = (await this.#store.offerings(tx)).filter((offering) =>
      isShown(offering, openTracks),
    );
    const { listing, approved } = await this.#listing(tx, offerings);
    const offered = candidatesOf(offerings, { subjectId: input.subjectId });
    let candidates = new Set([...listedOn(listing, input.track)].filter((id) => offered.has(id)));
    if (input.riwaya !== undefined) {
      candidates = await this.#withRiwaya(tx, candidates, input.subjectId, input.riwaya);
    }
    if (input.riwayaId !== undefined) {
      const holders = new Set(
        approved
          .filter(({ riwaya }) => riwaya?.id === input.riwayaId)
          .map(({ teacherUserId }) => teacherUserId),
      );
      candidates = new Set([...candidates].filter((id) => holders.has(id)));
    }
    // 003:T135 (FR-333 as amended): the name only.
    const search = input.query === undefined ? {} : { namePrefix: input.query };
    const rows = await this.#store.visibleTeacherPage(tx, requester, {
      candidateIds: [...candidates],
      ...search,
      ...(input.minRating === undefined ? {} : { minRating: input.minRating }),
      ...(after === undefined ? {} : { after }),
      limit: size + 1,
    });
    const page = rows.slice(0, size);
    const [{ cards, pricing }, tabs, trackTabs] = await Promise.all([
      this.#cards(tx, page, input.query, {
        openTracks,
        listing,
        approved,
        prices: this.#pricesFor(tx, reader),
        pounds: this.#poundsFor(tx, reader),
      }),
      after === undefined ? this.#tabs(tx, requester, offerings) : undefined,
      after === undefined ? this.#trackTabs(tx, requester, listing) : undefined,
    ]);
    const last = page.at(-1);
    return {
      ...(tabs === undefined ? {} : { tabs }),
      ...(trackTabs === undefined ? {} : { trackTabs }),
      cards,
      ...(pricing === undefined ? {} : { pricing }),
      ...(rows.length > size && last !== undefined ? { nextCursor: writeCursor(last) } : {}),
    };
  }

  async filters(
    tx: Transaction,
    requester: RequesterGender,
    { subjectId, track }: DiscoveryFiltersInput,
  ): Promise<DiscoveryFiltersOutput> {
    const openTracks = await openTracksOf(this.#settings);
    const offerings = (await this.#store.offerings(tx, subjectId)).filter((offering) =>
      isShown(offering, openTracks),
    );
    const { listing, approved } = await this.#listing(tx, offerings);
    const offered = listedOn(listing, track);
    const rows = (await this.#store.riwayas(tx, subjectId)).filter(({ teacherUserId }) =>
      offered.has(teacherUserId),
    );
    const holders = approved.filter(({ teacherUserId }) => offered.has(teacherUserId));
    const visible = await this.#store.visibleTeachers(tx, requester, {
      purpose: 'discover',
      teacherIds: [...new Set([...rows, ...holders].map(({ teacherUserId }) => teacherUserId))],
    });
    const shown = new Set(visible.map(({ id }) => id));
    const riwayat = riwayatOf(holders.filter(({ teacherUserId }) => shown.has(teacherUserId)));
    const typed = rows.filter(({ teacherUserId }) => shown.has(teacherUserId));
    const folded = await this.#store.fold(
      tx,
      typed.map(({ riwaya }) => riwaya),
    );
    // One value per fold, shown as typed: the first spelling in the list's order.
    const spellings = groupBy(
      typed.map(({ riwaya }, index) => ({ riwaya, fold: folded[index] ?? riwaya })),
      ({ fold }) => fold,
    );
    const riwayas = [...spellings.values()].map(
      (group) => group.map(({ riwaya }) => riwaya).sort(riwayaOrder)[0] ?? '',
    );
    return { riwayas: riwayas.sort(riwayaOrder), riwayat };
  }

  async teacher(
    tx: Transaction,
    requester: RequesterGender,
    { teacherId }: DiscoveryTeacherInput,
    reader?: PricedReader,
  ): Promise<DiscoveryTeacherOutput> {
    const [profile] = await this.#store.visibleTeachers(tx, requester, {
      purpose: 'discover',
      teacherIds: [teacherId],
    });
    if (profile === undefined) throw new DomainError('NOT_FOUND');
    const [subjects, active, photoUrl, openTracks, chains] = await Promise.all([
      this.#store.subjectsOf(tx, [teacherId]),
      this.#store.profilePackagesOf(tx, teacherId),
      this.#photoUrl(profile.photoKey),
      openTracksOf(this.#settings),
      this.#store.approvedChainsOf(tx, teacherId),
    ]);
    // 003:T135: the tracks from the teacher's own active packages shown, never the whole catalogue.
    const packages = active.filter((pkg) => isShown(pkg, openTracks));
    const offerings = packages.map(({ subject, track, isProgramme }) => ({
      teacherUserId: teacherId,
      subjectId: subject.id,
      track,
      isProgramme,
    }));
    const { listing } = await this.#listing(tx, offerings);
    const prices = this.#pricesFor(tx, reader);
    const pounds = this.#poundsFor(tx, reader);
    const answered = await Promise.all(packages.map((pkg) => profileAnswerOf(pkg, prices, pounds)));
    const inDollars = packages.some(({ isProgramme }) => isProgramme);
    return {
      teacherId: profile.id,
      displayName: profile.displayName,
      gender: profile.gender,
      ...(photoUrl === undefined ? {} : { photoUrl }),
      bio: profile.bio,
      qualificationSummary: profile.qualificationSummary,
      // 002:T248.
      ...(profile.yearsTeaching === null ? {} : { yearsTeaching: profile.yearsTeaching }),
      subjects: subjects.map(({ subject }) => subject),
      ...(profile.averageRating === null ? {} : { rating: Number(profile.averageRating) }),
      reviewCount: profile.reviewCount,
      packages: answered,
      ...(inDollars ? { pricing: (await prices()).pricing } : {}),
      tracks: [...(listing.get(teacherId) ?? [])],
      ijazahs: chains.map(ijazahAnswerOf),
    };
  }

  /**
   * 003:T135 (Q-A2 (a)): each teacher of `offerings` and the tracks the teacher is listed on (none
   * listed, absent), and the teachers' approved ijazahs.
   */
  async #listing(
    tx: Transaction,
    offerings: readonly Offering[],
  ): Promise<{ listing: Listing; approved: ApprovedIjazahRow[] }> {
    const ids = [...new Set(offerings.map(({ teacherUserId }) => teacherUserId))];
    const [chosen, approved] = await Promise.all([
      this.#store.chosenTracksOf(tx, ids),
      this.#store.approvedIjazahsOf(tx, ids),
    ]);
    const holders = new Set(approved.map(({ teacherUserId }) => teacherUserId));
    const offeredBy = groupBy(offerings, ({ teacherUserId }) => teacherUserId);
    const listing = new Map<string, PackageTrack[]>();
    for (const id of ids) {
      const offered = new Set((offeredBy.get(id) ?? []).map(({ track }) => track));
      // The one rule «مساراتك» shares (`teacher-tracks.ts`), each track with an active package.
      const tracks = tracksShownOf(chosen.get(id) ?? [], holders.has(id)).filter((track) =>
        offered.has(track),
      );
      if (tracks.length > 0) listing.set(id, tracks);
    }
    return { listing, approved };
  }

  /** 003:T135: «الكل» and each track, the listed teachers the predicate allows. */
  async #trackTabs(
    tx: Transaction,
    requester: RequesterGender,
    listing: Listing,
  ): Promise<{ track: PackageTrack | null; count: number }[]> {
    const visible = await this.#store.visibleTeachers(tx, requester, {
      purpose: 'discover',
      teacherIds: [...listing.keys()],
    });
    const shown = new Set(visible.map(({ id }) => id));
    const count = (track?: PackageTrack) =>
      [...listedOn(listing, track)].filter((id) => shown.has(id)).length;
    return [
      { track: null, count: count() },
      { track: 'ijazah_track', count: count('ijazah_track') },
      { track: 'recitation', count: count('recitation') },
    ];
  }

  /** The photo as a signed link that lapses after `document_link_ttl_seconds`; never the key. */
  async #photoUrl(photoKey: string | null): Promise<string | undefined> {
    if (photoKey === null) return undefined;
    const seconds = await this.#settings.read(DOCUMENT_LINK_TTL_SETTING, documentLinkTtl);
    return this.#storage.temporaryLink(photoKey, seconds);
  }

  /** Of `candidates`, those with an approved credential whose riwaya folds as `riwaya` does. */
  async #withRiwaya(
    tx: Transaction,
    candidates: ReadonlySet<string>,
    subjectId: string | undefined,
    riwaya: string,
  ): Promise<Set<string>> {
    const rows = (await this.#store.riwayas(tx, subjectId)).filter(({ teacherUserId }) =>
      candidates.has(teacherUserId),
    );
    const [wanted, ...folded] = await this.#store.fold(tx, [
      riwaya,
      ...rows.map((row) => row.riwaya),
    ]);
    return new Set(
      rows.filter((_, index) => folded[index] === wanted).map(({ teacherUserId }) => teacherUserId),
    );
  }

  async #tabs(
    tx: Transaction,
    requester: RequesterGender,
    offerings: readonly Offering[],
  ): Promise<DiscoveryTab[]> {
    const [visible, subjects] = await Promise.all([
      this.#store.visibleTeachers(tx, requester, {
        purpose: 'discover',
        teacherIds: [...new Set(offerings.map(({ teacherUserId }) => teacherUserId))],
      }),
      this.#store.activeSubjects(tx),
    ]);
    const shown = new Set(visible.map(({ id }) => id));
    const bySubject = new Map<string, Set<string>>();
    for (const { teacherUserId, subjectId } of offerings) {
      if (!shown.has(teacherUserId)) continue;
      const teachers = bySubject.get(subjectId) ?? new Set<string>();
      teachers.add(teacherUserId);
      bySubject.set(subjectId, teachers);
    }
    return [
      { subjectId: null, count: shown.size },
      ...subjects.map(({ id, nameAr, nameEn }) => ({
        subjectId: id,
        nameAr,
        nameEn,
        count: bySubject.get(id)?.size ?? 0,
      })),
    ];
  }

  async #cards(
    tx: Transaction,
    page: readonly VisibleTeacher[],
    query: string | undefined,
    {
      openTracks,
      listing,
      approved,
      prices,
      pounds,
    }: {
      readonly openTracks: ReadonlySet<PackageTrack>;
      readonly listing: Listing;
      readonly approved: readonly ApprovedIjazahRow[];
      readonly prices: () => Promise<StudentPrices>;
      /** 006:T075: whether the reader reads pounds, read only where a teacher has fixed packages alone. */
      readonly pounds: () => Promise<boolean>;
    },
  ): Promise<{ cards: DiscoveryCard[]; pricing?: StudentPrices['pricing'] }> {
    if (page.length === 0) return { cards: [] };
    const ids = page.map(({ id }) => id);
    const [photos, packages, matches] = await Promise.all([
      Promise.all(page.map(({ photoKey }) => this.#photoUrl(photoKey))),
      this.#store.packagesOf(tx, ids),
      query === undefined
        ? undefined
        : this.#matchedLengths(
            tx,
            page.map(({ displayName }) => displayName),
            query,
          ),
    ]);
    const approvedBy = groupBy(approved, ({ teacherUserId }) => teacherUserId);
    const shown = packages.filter((pkg) => isShown(pkg, openTracks));
    const packagesBy = groupBy(shown, ({ teacherUserId }) => teacherUserId);
    const read = shown.some(({ isProgramme }) => isProgramme) ? await prices() : undefined;
    const fixedAlone = page.some(({ id }) => {
      const own = packagesBy.get(id) ?? [];
      return own.length > 0 && own.every(({ isProgramme }) => !isProgramme);
    });
    const readsPounds = fixedAlone ? await pounds() : false;
    const cards = page.flatMap((teacher, index): DiscoveryCard[] => {
      const cheapest = cheapestOf(packagesBy.get(teacher.id) ?? [], read, readsPounds);
      // Deactivated since the candidates were read: no longer a candidate, so no card.
      if (cheapest === null) return [];
      const matched = matches?.[index];
      const photoUrl = photos[index];
      return [
        {
          teacherId: teacher.id,
          displayName: teacher.displayName,
          ...(matched === undefined ? {} : { match: { length: matched } }),
          ...(photoUrl === undefined ? {} : { photoUrl }),
          // 003:T135: deprecated, sent empty: a card names no subject.
          subjects: [],
          tracks: [...(listing.get(teacher.id) ?? [])],
          riwayat: riwayatOf(approvedBy.get(teacher.id) ?? []),
          bioExcerpt: excerptOf(teacher.bio),
          ...(teacher.averageRating === null ? {} : { rating: Number(teacher.averageRating) }),
          reviewCount: teacher.reviewCount,
          ...cheapest,
        },
      ];
    });
    return { cards, ...(read === undefined ? {} : { pricing: read.pricing }) };
  }

  /**
   * For each name, the length of its longest prefix whose fold equals the query's, or undefined
   * when none does (a query of marks alone matches every name and marks none).
   */
  async #matchedLengths(
    tx: Transaction,
    names: readonly string[],
    query: string,
  ): Promise<(number | undefined)[]> {
    const prefixes = names.map((name) => {
      const points = Array.from(name);
      return points.map((_, end) => points.slice(0, end + 1).join(''));
    });
    const [wanted, ...folded] = await this.#store.fold(tx, [query, ...prefixes.flat()]);
    if (wanted === undefined || wanted === '') return names.map(() => undefined);
    let offset = 0;
    return prefixes.map((list) => {
      let length: number | undefined;
      list.forEach((prefix, index) => {
        if (folded[offset + index] === wanted) length = prefix.length;
      });
      offset += list.length;
      return length;
    });
  }
}
