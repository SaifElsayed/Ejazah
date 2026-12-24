// PUBLIC ENTRY of the catalog module (T017). Other modules import this file and nothing below it (R-API-3).
import type {
  DiscoveryBrowseInput,
  DiscoveryFiltersInput,
  DiscoveryTeacherInput,
  PackageTrack,
} from '@ijazah/contracts';

import { clockTimestamp } from '../../platform/db/db-clock.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { type Transactions, transactionsOver } from '../../platform/db/transaction.repository.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { IdempotencyService } from '../../platform/idempotency/idempotency.service.js';
import type { Logger } from '../../platform/logging/logger.js';
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';
import { DOCUMENT_LINK_TTL_SETTING } from '../../platform/settings/keys.js';
import { prefetchedSettings } from '../../platform/settings/prefetched-settings.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { CatalogUse, PackageEnrollmentCounts } from './catalog-use.port.js';
import { grantSubjects } from './credentials.repository.js';
import { CredentialsRepository } from './credentials.repository.js';
import {
  approveCredential,
  correctCredential,
  decideCredential,
  lockCredential,
  readForReview,
  reviewCount,
  reviewPage,
} from './credential-review.repository.js';
import {
  CredentialReviewService,
  type CredentialReviewStore,
  type OpenRequestsRefreeze,
} from './credential-review.service.js';
import { credentialHistory } from './credentials-history.repository.js';
import { listedRiwayaById, listRiwayat } from './riwayat.repository.js';
import { foldedTexts } from '../../platform/db/folded-name.js';
import {
  accountTimezone,
  chosenTracksOf,
  decideApplication,
  displayNamesOf,
  isApprovedTeacher,
  isPublishedTeacher,
  lockAccount,
  lockApplication,
  visibleTeacherPage,
  visibleTeachers,
} from '../identity/index.js';
import {
  activeOfferings,
  approvedChains,
  approvedIjazahs,
  approvedRiwayas,
  cardPackages,
  cardSubjects,
  profilePackages,
} from './discovery.repository.js';
import {
  ASSESSMENT_TEACHER_SHARE_SETTING,
  type PricedReader,
  type StudentPricingPorts,
} from './discovery.prices.js';
import {
  DISCOVERY_PAGE_SIZE_SETTING,
  type DiscoveryCatalog,
  DiscoveryService,
  type DiscoveryStore,
} from './discovery.service.js';
import {
  activeSlotsOf,
  insertSlot,
  lockSlot,
  lockTeacherSlots,
  ownsSlot,
  readSlot,
  slotsOf,
  updateSlot,
} from './slots.repository.js';
import { SlotsService, type SlotsStore, type TeacherSlots } from './slots.service.js';
// 003:T129 (SRS DEC-111): a teacher's make-up-only times.
import type { MakeupTimeBookings } from './makeup-times.port.js';
import {
  insertMakeupTime,
  keptMakeupTimesOf,
  lockMakeupTimes,
  ownsKeptMakeupTime,
  softDeleteMakeupTime,
} from './makeup-times.repository.js';
import {
  MakeupTimesService,
  type MakeupTimesStore,
  type TeacherMakeupTimes,
} from './makeup-times.service.js';
import {
  changePackage,
  lockProgrammeSwitch,
  holdsSubject,
  insertPackage,
  packageOf,
  packagesOf,
  peerPackagesOf,
} from './packages.repository.js';
import type {
  CountryDiscountsPort,
  PricingCountryPort,
  RatesInForcePort,
} from '../pricing/index.js';
import {
  ASSESSMENT_PRICE_SETTINGS,
  PackagesService,
  type PackagesStore,
} from './packages.service.js';
import { SubjectsRepository } from './subjects.repository.js';
import { type SubjectsReader, SubjectsService } from './subjects.service.js';
import { signatureOf, writeSignature } from './teacher-signature.repository.js';
import {
  type TeacherSignatureStore,
  TeacherSignatureService,
} from './teacher-signature.service.js';

/** The administrator surface's `credentials` namespace, mounted by `admin.router.ts` (T069). */
export { credentialsAdminRouter } from './credentials-admin.router.js';
export type { CredentialReviewService };

/**
 * T174 (SRS DEC-97, FR-AUTH-14): the credential's history of decisions and corrections, written in
 * each decision's transaction and erased only with a teacher never approved; exported for its
 * probes (`tests/db-integrity/teacher-credential-history.spec.ts`).
 */
export { credentialHistory };
/**
 * T174: catalog's subscriber to identity's consequences registry, subscribed by `main.ts`: the
 * deletion of a teacher never approved blanks their credentials' transcription and erases the
 * credentials' history; a teacher once approved keeps all of it.
 */
export { catalogDeletionConsequence } from './credentials-erasure.js';

/**
 * The credential review's store: this module's rows, the teacher's standing read, the application
 * set waiting on the applicant (T155), its row's lock (T161) and the account's (T142) through
 * identity's entry (R-121); T174 adds the credential's lock and its history.
 * Exported for the probe of its queries (`tests/db-integrity/credential-review.spec.ts`).
 */
export const credentialReviewStore: CredentialReviewStore = {
  page: reviewPage,
  count: reviewCount,
  read: readForReview,
  // 002:T209: the riwaya of the list the approval and the correction name.
  listedRiwaya: listedRiwayaById,
  // 002:T209 (Q-A2-1): the seeded list the panel's riwaya choice reads.
  riwayat: listRiwayat,
  approve: approveCredential,
  decide: decideCredential,
  correct: correctCredential,
  lockAccount,
  lockApplication,
  isApprovedTeacher,
  requestApplicationDocument: (tx, userId, request) =>
    decideApplication(tx, userId, { kind: 'request_info', ...request }),
  grantSubjects,
  // T174: the credential's own lock, and its history's writer and reader.
  lockCredential,
  recordHistory: credentialHistory.record,
  historyOf: credentialHistory.listOf,
};

/** The credential review (T069, FR-163, FR-164); the admin module composes it into the surface's services. */
export function createCredentialReviewService(dependencies: {
  readonly settings: SettingsReader;
  readonly now?: () => Date;
  /** T006 of specs/005-certification: the correction's re-freeze, bound to certification's entry. */
  readonly openRequestsRefreeze: OpenRequestsRefreeze;
}): CredentialReviewService {
  return new CredentialReviewService({ ...dependencies, store: credentialReviewStore });
}

/** What catalog asks booking about a slot or a package in use, bound by `main.ts` (T020, R-207). */
export type { CatalogUse, PackageEnrollmentCounts };

/**
 * The catalog module's services on the user surface (T020; contracts/kernel.md "The composition
 * root"). Packages (T018) and slots (T019) join here, each built over `use`.
 */
export interface CatalogServices {
  /** `teacher.packages.*` (T018). */
  readonly packages: Pick<PackagesService, 'list' | 'create' | 'update' | 'averagePrice'>;
  /** `teacher.slots.*` (T019). */
  readonly slots: TeacherSlots;
  /** 003:T129: `teacher.makeupTimes.*` (SRS DEC-111). */
  readonly makeupTimes: TeacherMakeupTimes;
  /**
   * `teacher.signature.get` (T003 of specs/005-certification), built apart by
   * `createTeacherSignatureService`, since it needs the storage port, and composed by `main.ts`.
   */
  readonly signature: Pick<TeacherSignatureService, 'get'>;
}

/** What the catalog module's user-surface services are built over, bound once by `main.ts` (T020). */
export interface CatalogServiceDependencies {
  /** Booking's answers to whether a slot or a package is in use (R-207). */
  readonly use: CatalogUse;
  /** The process's client, which the packages and the slots read and write through (T018, T019). */
  readonly database: Database;
  /** The kernel's idempotency, keying `teacher.packages.create` and `teacher.slots.create`. */
  readonly idempotency: Pick<IdempotencyService<Transaction>, 'run'>;
  /**
   * 003:T113: the settings `teacher.packages.averagePrice` reads (`price_average_min_teachers`);
   * 003:T129: `makeup_times_minimum`, which the slots and the make-up times read.
   */
  readonly settings: SettingsReader;
  /** 003:T129: sessions' answer to the make-ups booked on a time, bound by `main.ts`. */
  readonly makeupTimeBookings: MakeupTimeBookings;
  /**
   * 006:T058 (FR-804): the rates, the countries and the discounts the teacher's dollar prices are
   * drawn with, bound by `main.ts` to pricing's services. Left out, no currency has a rate, so a
   * dollar price is refused and never guessed.
   */
  readonly pricing?: PackagePricingPorts;
}

/** 006:T058: pricing's three answers, as the packages read them. */
export interface PackagePricingPorts {
  readonly rates: RatesInForcePort;
  readonly countries: PricingCountryPort;
  readonly discounts: Pick<CountryDiscountsPort, 'sharedDiscounts'>;
}

const UNPRICED: PackagePricingPorts = {
  rates: { ratesInForce: async () => new Map() },
  countries: {
    countryOf: async () => ({
      payable: false,
      cause: 'country_unknown',
      country: null,
      currency: null,
    }),
  },
  discounts: { sharedDiscounts: async () => [] },
};

/**
 * The slots' store: this module's rows and locks, and the account's lock and zone and whether the
 * teacher is published through identity's entry (T019, T069, R-121).
 */
function slotsStoreOver(database: Database): SlotsStore {
  return {
    run: transactionsOver(database).run,
    lockAccount,
    lockTeacherSlots,
    lockSlot,
    isPublished: isPublishedTeacher,
    accountTimezone,
    ownsSlot,
    readSlot,
    slotsOf,
    activeSlotsOf,
    insertSlot,
    updateSlot,
    // 003:T129: the kept make-up times, which the overlap and the minimum read.
    keptMakeupTimesOf,
    // 006:T028: the student's name on a renewal's hold.
    displayNamesOf,
  };
}

/**
 * 003:T129: the make-up times' store: this module's rows and locks, the slots it checks the overlap
 * against, the database's clock, and the account's lock and zone and whether the teacher is
 * published through identity's entry, as the slots' store.
 */
function makeupTimesStoreOver(database: Database): MakeupTimesStore {
  return {
    run: transactionsOver(database).run,
    lockAccount,
    lockTeacherSlots,
    lockMakeupTimes,
    isPublished: isPublishedTeacher,
    accountTimezone,
    clock: clockTimestamp,
    keptMakeupTimesOf,
    ownsKeptMakeupTime,
    activeSlotsOf,
    // 006:T048: the times a stretched lesson may reach from.
    slotsOf,
    insertMakeupTime,
    softDeleteMakeupTime,
  };
}

/**
 * The catalog module's user-surface services (T020); T018 and T019 build theirs over `use`. The
 * signature's is `createTeacherSignatureService`'s (T003 of specs/005-certification).
 */
export function createCatalogServices({
  use,
  database,
  idempotency,
  settings,
  makeupTimeBookings,
  pricing = UNPRICED,
}: CatalogServiceDependencies): Omit<CatalogServices, 'signature'> {
  return {
    packages: new PackagesService({
      transactions: transactionsOver(database),
      store: packagesStore,
      use,
      idempotency,
      settings,
      ...pricing,
    }),
    slots: new SlotsService({ store: slotsStoreOver(database), use, idempotency, settings }),
    makeupTimes: new MakeupTimesService({
      store: makeupTimesStoreOver(database),
      bookings: makeupTimeBookings,
      use,
      settings,
      idempotency,
    }),
  };
}

/**
 * The packages' store (T018): this module's rows, and the account's and the application's locks
 * through identity's entry (T005's rule 2, R-121). Exported with the service for the probe of its
 * queries and locks (`tests/db-integrity/packages.spec.ts`).
 */
export const packagesStore: PackagesStore = {
  // 006:T004 (Q-D1 (a)): the programme switch's advisory key.
  lockProgrammeSwitch,
  lockAccount,
  lockApplication,
  isPublished: isPublishedTeacher,
  holdsSubject,
  packagesOf,
  packageOf,
  insert: insertPackage,
  change: changePackage,
  // 003:T113: the average-price hint's pool, and identity's predicate over its teachers.
  peerPackages: peerPackagesOf,
  visibleTeacherIds: async (tx, requester, teacherIds) =>
    (await visibleTeachers(tx, requester, { purpose: 'discover', teacherIds })).map(({ id }) => id),
};
export { PackagesService };

/**
 * 006:T028 (B-FA; SRS DEC-116, FR-752): each track's programme switch key; the admin module's
 * `settings.update` tells a turn-on by it.
 */
export { PROGRAMME_ENABLED_SETTINGS } from './packages.service.js';
/** 006:T002: the switch's key, which `teacher.packages.update` and the admin module read. */
export { PROGRAMME_ENABLED_SETTING } from './packages.service.js';
/**
 * 006:T004 (SRS DEC-110, Q-D1 (a)): the programme switch's advisory key, on the caller's
 * transaction until it ends; `settings.update` of `programme_enabled` takes it before it writes the
 * value, ahead of every row lock (kernel.md, the 006:T004 row).
 */
export { lockProgrammeSwitch } from './packages.repository.js';

/** The `teacher.packages` router, mounted under `teacher.packages` by `app.router.ts` (T018). */
export { packagesRouter } from './packages.router.js';
/** The `teacher.slots` namespace, mounted by `app.router.ts` (T019). */
export { slotsRouter } from './slots.router.js';
/**
 * 003:T129 (SRS DEC-111): the `teacher.makeupTimes` namespace, mounted by `app.router.ts`; the port
 * through which the make-up times ask sessions, which `main.ts` binds to sessions' entry; the
 * service's surface.
 */
export { makeupTimesRouter } from './makeup-times.router.js';
export type { MakeupTimeBookings, TeacherMakeupTimes };
/**
 * The active slots of the lengths of each teacher's active packages, on the caller's transaction:
 * what booking's discovery read decides is free (T026, R-205). 006:T004: a programme package's
 * teacher's slots at least the third argument long (the assessment's length, named only while the
 * programme is open); none named, a programme package offers nothing.
 */
export { type OfferedSlot, offeredSlotsOf, type ProgrammeFloors } from './slots.repository.js';
/**
 * A slot by its id, active or not, on the caller's transaction: the weekday and local start the
 * confirm job generates an enrollment's sessions on, read under the slot's lock (T039, T034's note).
 * A slot in use keeps its day, time and length (R-207), so they are the enrollment's. `checkout.pay`
 * reads the held slot the same way, its zone the snapshot's (T036).
 */
export { readSlot } from './slots.repository.js';
/**
 * A teacher's slots' advisory lock (R-206) and every slot of the teacher, active or not, each on the
 * caller's transaction: booking's release of the holds on them when the teacher's account ends
 * (T041, R-219), taken after the account's lock and before the holds' (T005).
 */
export { lockTeacherSlots, slotsOf as teacherSlotsOf } from './slots.repository.js';
export type { SlotBooking, SlotRow } from './slots.service.js';
/**
 * 006:T048 (SRS DEC-139; FR-799): which weekly times a longer lesson on another of the teacher's
 * times reaches, read by booking's occupancy (a stretched time holds them) and by its free-minutes
 * check.
 */
export { slotReachesInto } from './slots.repository.js';
export { overlapsWeekly, type SlotReach, type WeeklyTime } from './slots.service.js';
/**
 * 003:T130 (SRS DEC-111, FR-MAKEUP-3 as amended): a teacher's kept make-up times, on the caller's
 * transaction, with no lock: sessions' remedy offer, options and booking read them after the
 * teacher's account and `lockKey('teacher-slots', …)`, which every make-up time's write takes first,
 * and lock their rows through the kernel's `lockRows(tx, 'makeup_times', …)` (kernel.md, the
 * booking's row), as `readSlot` and `teacherSlotsOf` above serve the counter-proposal.
 */
export { keptMakeupTimesOf } from './makeup-times.repository.js';
export type { MakeupTimeRow } from './makeup-times.service.js';
/**
 * An active package's teacher and terms by its id alone, for booking's sheet (T032, FR-350).
 * 006:T004 (R-503): a union on `isProgramme`: a count and a length, or a programme package's three
 * prices; `priceForLength` reads one of them.
 */
export {
  type BookablePackage,
  bookablePackageOf,
  type FixedBookablePackage,
  type FixedTerms,
  priceForLength,
  type ProgrammeBookablePackage,
  type ProgrammePriceRow,
  type ProgrammeTerms,
  type ProgrammeUsdPriceRow,
  /** 006:T060: a package's dollars for a length, which booking's quotes are priced from. */
  usdPriceForLength,
} from './packages.repository.js';
/**
 * 006:T004 (R-503, R-515; Q-5 (a)): whether a programme package may be shown and booked now (the
 * switch on and the assessment's price above 0), with the assessment's price and length; closed,
 * the refusal a start answers. Read at each request through the settings reader.
 */
export {
  ASSESSMENT_DURATION_SETTING,
  ASSESSMENT_PRICE_SETTING,
  type ProgrammeAvailability,
  programmeAvailabilityOf,
} from './packages.service.js';
/** 006:T025 and T026 (B-FA; SRS DEC-115, DEC-116; Q-12 (a)): each track's own assessment fees, Egypt's and every other country's (006:T085). */
export {
  ASSESSMENT_PRICE_SETTINGS,
  assessmentFeeNow,
  type AssessmentFees,
  assessmentFeesOf,
  feeInCountryOf,
} from './packages.service.js';
/** 006:T028 (B-FA; SRS DEC-116, FR-752): each track's switch, read at the request. */
export { switchOnOf } from './packages.service.js';
/**
 * A teacher's package by its id, with its subject, track and price, on the caller's transaction:
 * the checkout's payment summary (T036, FR-358). Null for an unknown id and for another teacher's.
 */
export {
  packageOwnerOf,
  /** 003:T135: the riwaya of the approved ijazah each package names, in one read. */
  packageRiwayasOf,
  type PackageRow,
} from './packages.repository.js';
/**
 * 006:T058 (FR-804): that read in EGP, a package's dollar prices at what a Student in Egypt pays now,
 * until 006:T059 to T061 read quotes; `main.ts` and `worker.ts` bind its rates once.
 */
export {
  bindEgpView,
  type EgpViewSources,
  egpPackageOf as teacherPackageOf,
} from './packages.egp-view.js';
export type { TeacherSlots };

/** The subjects list's router, mounted under `catalog.subjects` by `app.router.ts` (T038). */
export { subjectsRouter } from './subjects.router.js';
export type { SubjectsReader } from './subjects.service.js';

/** The subjects read the user surface's context carries (T038, FR-182). */
export function createSubjectsService(database: Pick<Database, 'subject'>): SubjectsReader {
  return new SubjectsService(new SubjectsRepository(database));
}

/**
 * The credential rows and the subjects as the verification module's application and credentials
 * read and write them, each on the caller's transaction (T056, T057, R-121); `grantSubjects` is the
 * approval's (admin-surface `credentials.approve`); `readCredentialQueue` is the admin home's card (T065);
 * `credentialsOfTeachers` the applications queue's and `revokeSubjects` a revoked approval's (T068);
 * `closeUndecidedCredentials` a rejected application's undecided credentials (T122).
 */
export {
  addCredential,
  type CredentialClosure,
  closeUndecidedCredentials,
  type CredentialRow,
  credentialsOfTeachers,
  grantSubjects,
  listCredentials,
  type NewCredentialRow,
  readCredentialQueue,
  replaceCredentialDocument,
  revokeSubjects,
} from './credentials.repository.js';
export { activeSubjectsAmong } from './subjects.repository.js';
// 002:T209 (the owner's Q-A3, 2026-12-14): the seeded riwayat list, and the launch subject a new
// ijazah and a new package are written on (Q-A1 (a)).
export { listedRiwayatAmong, listRiwayat } from './riwayat.repository.js';
export { LAUNCH_SUBJECT_ID } from './packages.service.js';
// 002:T209 (the owner's «Approve all six», 1, 2026-12-14): the tracks one teacher is shown on, for
// `teacher.profile.get`'s «مساراتك» (bound by `main.ts`), by the rule discovery lists them with.
export { teacherTracksOf } from './teacher-tracks.js';
// R3 integration, the owner's «Approve all six» item 4 (002:T209, 003:T135): a teacher's ijazahs
// by their riwaya of the list and status, one query, for the administrator's `users.get` (bound by
// verification's `createUserDirectory`), beside the tracks above.
export { type IjazahRecordRow, teacherIjazahsOf } from './credentials.repository.js';
/** Subjects by id, active or not, with both names: an enrollment's snapshot subject (T037, FR-358). */
export { subjectSummariesOf } from './subjects.repository.js';

/**
 * The documents this module's rows point at, `teacher_credentials.document_id`, for the
 * verification module's unreferenced documents (T093, R-API-6).
 */
export function createDocumentReferences(database: Pick<Database, 'teacherCredential'>): {
  referencedAmong(documentIds: readonly string[]): Promise<ReadonlySet<string>>;
} {
  const credentials = new CredentialsRepository(database);
  return { referencedAmong: (documentIds) => credentials.documentsAmong(documentIds) };
}

/**
 * Discovery's store (T025, T027): this module's rows, the kernel's fold and identity's predicate and
 * page through its entry (R-201, R-204). Every read is on the caller's transaction and takes no lock.
 */
export const discoveryStore: DiscoveryStore = {
  offerings: activeOfferings,
  riwayas: approvedRiwayas,
  subjectsOf: cardSubjects,
  packagesOf: cardPackages,
  profilePackagesOf: profilePackages,
  activeSubjects: (tx) => new SubjectsRepository(tx).listActive(),
  fold: foldedTexts,
  visibleTeachers,
  visibleTeacherPage,
  // 003:T135, 003:T136: the chosen tracks (identity's) and the approved ijazahs.
  chosenTracksOf,
  approvedIjazahsOf: approvedIjazahs,
  approvedChainsOf: approvedChains,
};

/**
 * Discovery's cards, subject tabs and riwaya values (T025, FR-332 to FR-335), and the teacher's
 * profile with its photo as the storage port's signed link (T027, FR-336), for booking's
 * `discovery` router (T026), which adds each card's nearest free slot and the search rate limit.
 * Each call takes the caller's transaction and the session's gender (R-GENDER-4, R-GENDER-5).
 */
export function createDiscoveryCatalog(
  settings: SettingsReader,
  storage: Pick<StoragePort, 'temporaryLink'>,
  // 006:T059 (FR-805): pricing's ports, by which a student reads every price in their own currency.
  pricing?: StudentPricingPorts,
): DiscoveryCatalog {
  return new DiscoveryService({
    settings,
    storage,
    store: discoveryStore,
    ...(pricing === undefined ? {} : { pricing }),
  });
}
export type { DiscoveryCatalog };

/** 002:T217: every setting explore's three reads may read; a function, the entries importing in a ring. */
const discoverySettings = (): readonly string[] => [
  DISCOVERY_PAGE_SIZE_SETTING,
  ...Object.values(ASSESSMENT_PRICE_SETTINGS).flatMap(({ egypt, abroad }) => [egypt, abroad]),
  ASSESSMENT_TEACHER_SHARE_SETTING,
  DOCUMENT_LINK_TTL_SETTING,
];

/**
 * Discovery as booking's `discovery` calls it (T026), each call on a transaction of its own.
 * 002:T217: its settings are read before that transaction, so the call never waits for a second
 * connection while it holds one.
 */
export function createDiscoveryReads({
  transactions,
  settings,
  storage,
  pricing,
}: {
  readonly transactions: Transactions;
  readonly settings: SettingsReader;
  readonly storage: Pick<StoragePort, 'temporaryLink'>;
  readonly pricing?: StudentPricingPorts;
}) {
  const read = async <T>(
    work: (discovery: DiscoveryCatalog, tx: Transaction) => Promise<T>,
  ): Promise<T> => {
    const held = await prefetchedSettings(settings, discoverySettings());
    const discovery = createDiscoveryCatalog(held, storage, pricing);
    return transactions.run((tx) => work(discovery, tx));
  };
  return {
    browse: (requester: RequesterGender, input: DiscoveryBrowseInput, reader?: PricedReader) =>
      read((discovery, tx) => discovery.browse(tx, requester, input, reader)),
    filters: (requester: RequesterGender, input: DiscoveryFiltersInput) =>
      read((discovery, tx) => discovery.filters(tx, requester, input)),
    teacher: (requester: RequesterGender, input: DiscoveryTeacherInput, reader?: PricedReader) =>
      read((discovery, tx) => discovery.teacher(tx, requester, input, reader)),
  };
}
/** 006:T059 (FR-805, FR-807): a student's price of an assessment now, for the checkout's summary. */
export { assessmentPriceNow, type PricedReader, publishedWorth } from './discovery.prices.js';

// ---------------------------------------------------------------------------------------------
// T003 of specs/005-certification: the teacher's signature (FR-601, SRS FR-IJAZAH-12; research
// R-411): `POST /uploads/signature` and `teacher.signature.get`, over `teacher_signatures`.

/** The signature's store: this module's rows, and the account's lock through identity's entry. */
export const teacherSignatureStore: TeacherSignatureStore = {
  lockAccount,
  current: signatureOf,
  write: writeSignature,
};

/** What the signature service is built over, bound once by `main.ts`. */
export interface TeacherSignatureServiceDependencies {
  readonly database: Database;
  readonly storage: Pick<StoragePort, 'put' | 'remove' | 'temporaryLink'>;
  readonly settings: SettingsReader;
  readonly log: Logger;
}

/**
 * The signature's service: the upload route's `replace` and `teacher.signature.get`'s `get`.
 * `main.ts` builds it once, hands it to the route, and composes it into `CatalogServices`.
 */
export function createTeacherSignatureService({
  database,
  storage,
  settings,
  log,
}: TeacherSignatureServiceDependencies): TeacherSignatureService {
  return new TeacherSignatureService({
    transactions: transactionsOver(database),
    store: teacherSignatureStore,
    storage,
    settings,
    log,
    clock: clockTimestamp,
  });
}
export type { TeacherSignatureService };

/** `POST /uploads/signature`, registered by `main.ts` among the upload routes. */
export {
  createSignatureUploadRoute,
  SIGNATURE_UPLOAD_PATH,
  type SignatureUploadDependencies,
} from './signature-upload.controller.js';

/** The `teacher.signature` namespace, mounted under `teacher.signature` by `app.router.ts`. */
export { teacherSignatureRouter } from './teacher-signature.router.js';

// ---------------------------------------------------------------------------------------------
// T006 of specs/005-certification (FR-627; research R-403; the note under T006, Q1 (a), Q-A1 (a),
// Q-A4 (a)): what the ijazah request reads of catalog, on the caller's transaction. The approved
// credential the enrollment's package names (PR #175 r1 D1) with its holder name, riwaya, tariq and chain origin
// first, read plain for the preview, locked FOR UPDATE then read for the send (the kernel row:
// `users` → `enrollments` → `teacher_credentials` → `ijazah_requests` → `ijazahs`), and by its id
// for the correction's re-freeze, whose conditional write already holds the row. The teacher's
// current signature row (`signatureOf`), whose file the send copies. The correction's port
// `OpenRequestsRefreeze`, which `main.ts` binds to certification's entry.
export {
  approvedCredentialChainById,
  approvedCredentialChainOf,
  type CredentialChain,
  lockedCredentialChainOf,
  type NamingPackage,
} from './credential-review.repository.js';
export { signatureOf as teacherSignatureOf } from './teacher-signature.repository.js';
export type { OpenRequestsRefreeze };

// ---------------------------------------------------------------------------------------------
// 005:T031 of specs/005-certification (FR-631; R-411; the note under T031, Q-D3 (a), Q-D4 (a)): the
// kept signature's erasure reads this module's `teacher_signatures` a page at a time and deletes a
// row once its file is gone, where the row still holds that key; verification's
// `createKeptSignatureErasure` composes them with identity's `signatureErasableOwnersAmong`.
export {
  deleteSignatureHolding,
  type SignatureFileRow,
  signaturesPage,
} from './teacher-signature.repository.js';

// 002:T219 (T117): whose a credential is, for the audit log's names.
export { readCredentialOwners } from './credentials.repository.js';
