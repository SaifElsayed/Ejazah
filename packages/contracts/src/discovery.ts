// T024: the `discovery` namespace of the user surface (specs/003-booking/contracts/app-surface.md
// "`discovery` — booking's router over catalog's service"; FR-330 to FR-338, R-204, R-205).
//
// `browse` is the subject tabs, the cards and the search (a `query` on the same procedure, R-204);
// `filters` the riwayas a subject's filter offers; `teacher` the profile. Every input names what is
// asked for and never who asks: the requester's gender is the session's (R-GENDER-4, R-GENDER-6).
// The cursor is opaque: the server writes the last card's rating, review count, name and id into it
// and alone reads it back (R-204); the client hands it back unread. Money crosses as `_piasters`
// integers computed by `packages/money` (R-MONEY-1, FR-337); the nearest slot is a UTC instant with
// its zone (R-TIME-6). No output carries a riwaya, a tariq or a chain (FR-335, FR-336).
//
// 003:T135 (SRS DEC-131; the owner's Q-A2 (a), 2026-12-14): Explore by track. `trackTabs` counts
// the visible teachers of each track after the predicate; مسار الحفظ is a teacher's when chosen,
// مسار الإجازة when the teacher holds an approved ijazah; the subject tabs and the subject search
// are deprecated (a query matches the name only). The riwaya filter is the seeded list's
// (`riwayaId`, `riwayat`); a card carries the photo, the listed riwayat of its approved ijazahs and
// its tracks, and no subject. 003:T136 (FR-ISNAD-5): the profile answers the approved ijazahs'
// riwaya, tariq and chain, read after the predicate.
import { z } from 'zod';

import { subjectSummary } from './catalog.js';
import { gender, timeZone } from './onboarding.js';
import {
  MAX_SESSION_COUNT,
  packagePricePiasters,
  packageIjazah,
  packageTrack,
  programmePrices,
  riwayaSummary,
  sessionLengthMinutes,
} from './packages.js';
import { moneyAmount, studentPrice, studentPricing } from './pricing.js';
import { chainGeneration } from './teacher-credentials.js';
import { yearsTeaching } from './teacher-profile.js';
import { typedLine } from './text.js';

/** The longest name search, in characters, as the admin console's search (`adminSearch`). */
export const DISCOVERY_QUERY_MAX_LENGTH = 100;

/** The longest riwaya the filter takes: the bound a credential's riwaya is transcribed under. */
export const RIWAYA_FILTER_MAX_LENGTH = 200;

/** The longest cursor: the four keys with an 80-character name, encoded, fit with room. */
export const DISCOVERY_CURSOR_MAX_LENGTH = 1024;

/**
 * Where the last page was cut, as the server wrote it (R-204). Branded so that only a `nextCursor`
 * the server answered types as one; its encoding and its check are the server's.
 */
export const discoveryCursor = z
  .string()
  .min(1)
  .max(DISCOVERY_CURSOR_MAX_LENGTH)
  .brand<'DiscoveryCursor'>();

/** A teacher's aggregate rating, 1 to 5; absent while the teacher has no review. */
const rating = z.number().min(1).max(5);

const reviewCount = z.int().nonnegative();

/** `packages/money`'s `perSession`; rounding may give zero, as on the teacher's own list. */
const perSessionPiasters = z.int().nonnegative();

export const discoveryBrowseInput = z.object({
  /** The subject tab; absent for the tab of all subjects. */
  subjectId: z.uuid().optional(),
  /** A prefix of the name or a subject's name, folded by the server (FR-333, R-203). */
  query: typedLine({ min: 1, max: DISCOVERY_QUERY_MAX_LENGTH }).optional(),
  track: packageTrack.optional(),
  /** At least this many whole stars; absent for all (FR-334). */
  minRating: z.int().min(1).max(5).optional(),
  /** One of `discovery.filters`' values, as typed (FR-334). */
  riwaya: typedLine({ min: 1, max: RIWAYA_FILTER_MAX_LENGTH }).optional(),
  /** 003:T135: one of `discovery.filters`' `riwayat`, the seeded list's id. */
  riwayaId: z.uuid().optional(),
  cursor: discoveryCursor.optional(),
});

/** 003:T135: a track tab and its count after the predicate; `null` is «الكل». */
export const discoveryTrackTab = z.object({
  track: packageTrack.nullable(),
  count: z.int().nonnegative(),
});

/**
 * A subject tab and its count, counted after the predicate (FR-332, R-GENDER-3). The tab of all
 * subjects has no subject, so no subject's names: its label is the phone's.
 */
export const discoveryTab = z.union([
  z.object({ subjectId: z.null(), count: z.int().nonnegative() }),
  z.object({
    subjectId: z.uuid(),
    nameAr: z.string().min(1),
    nameEn: z.string().min(1),
    count: z.int().nonnegative(),
  }),
]);

/** One result card (FR-335). */
export const discoveryCard = z.object({
  teacherId: z.uuid(),
  displayName: z.string(),
  /** The matched prefix of `displayName`, in its characters, for the phone to mark (FR-333). */
  match: z.object({ length: z.int().positive() }).optional(),
  /**
   * 003:T135 (FR-335 as amended, the notes item 57): the photo beside the name, a signed link that
   * lapses after `document_link_ttl_seconds` to the stripped upload (002:T145); absent without one.
   */
  photoUrl: z.string().optional(),
  /** Deprecated (003:T135): sent empty; a card names no subject. */
  subjects: z.array(subjectSummary),
  /** The tracks the teacher is listed on (003:T135: مسار الإجازة with an approved ijazah only). */
  tracks: z.array(packageTrack),
  /** 003:T135: the listed riwayat of the teacher's approved ijazahs, in the list's order. */
  riwayat: z.array(riwayaSummary).optional(),
  bioExcerpt: z.string(),
  rating: rating.optional(),
  reviewCount,
  /** The first session the student would get on the teacher's nearest offerable slot (R-205). */
  nearestSlot: z.object({ startsAt: z.iso.datetime(), timezone: timeZone }).optional(),
  /** The lowest price per session of the teacher's active packages. */
  lowestPerSession_piasters: perSessionPiasters,
  /** 006:T059 (FR-805, FR-807): that price as the student reads it; additive (R-API-9). */
  lowestPerSession: studentPrice.optional(),
});

/** `discovery.browse`'s answer: the tabs on the first page only, and a cursor while more remain. */
export const discoveryBrowseOutput = z.object({
  /** Deprecated (003:T135): the subject tabs, for older builds. */
  tabs: z.array(discoveryTab).optional(),
  /** 003:T135: «الكل», «مسار الإجازة», «مسار الحفظ», on the first page only. */
  trackTabs: z.array(discoveryTrackTab).optional(),
  cards: z.array(discoveryCard),
  /** 006:T059: whether the student can pay now, and the cards' amounts' currency with it. */
  pricing: studentPricing.optional(),
  nextCursor: discoveryCursor.optional(),
});

/** The subject whose riwaya filter is asked for (FR-334). */
export const discoveryFiltersInput = z.object({
  /** Deprecated (003:T135): unread when absent. */
  subjectId: z.uuid().optional(),
  /** 003:T135: the track tab the filter opens on; absent for «الكل». */
  track: packageTrack.optional(),
});

/** The riwayas of approved credentials of visible teachers in the subject; empty hides the filter. */
export const discoveryFiltersOutput = z.object({
  riwayas: z.array(z.string()),
  /** 003:T135: the listed riwayat of the visible teachers' approved ijazahs, in the list's order. */
  riwayat: z.array(riwayaSummary).optional(),
});

/**
 * 003:T136 (FR-ISNAD-5, 50ي): one approved ijazah on the teacher's page: its listed riwaya, the
 * riwaya and the tariq as transcribed, and the chain from the Prophet ﷺ, origin first.
 */
export const discoveryTeacherIjazah = z.object({
  credentialId: z.uuid(),
  riwaya: riwayaSummary.optional(),
  riwayaText: z.string().optional(),
  tariq: z.string().optional(),
  chain: z.array(chainGeneration),
});

export const discoveryTeacherInput = z.object({ teacherId: z.uuid() });

/**
 * One of the teacher's active packages with a count, a length and a total, on the profile; the
 * remedy line is the phone's, by track. 006:T003 (K-3): unchanged and non-null; `isProgramme` is
 * absent or false on it.
 */
export const discoveryFixedPackage = z.object({
  packageId: z.uuid(),
  subject: subjectSummary,
  track: packageTrack,
  /** 006:T003 (Q-4 (a)): the union's discriminant; an answer may leave it out on this member. */
  isProgramme: z.literal(false).exactOptional(),
  sessionCount: z.int().min(1).max(MAX_SESSION_COUNT),
  sessionDurationMinutes: sessionLengthMinutes,
  price_piasters: packagePricePiasters,
  perSession_piasters: perSessionPiasters,
  /**
   * 006:T075 (T067's app side): the two above as the student reads them, where that is in pounds (a
   * package of the shape before is priced and charged in pounds alone); absent to any other student,
   * whose app then draws no price. Additive (R-API-9).
   */
  price: studentPrice.optional(),
  perSession: studentPrice.optional(),
  /** 003:T135 (FR-358 as amended; Q5 (a)): the approved ijazah an ijazah-track package names. */
  ijazah: packageIjazah.optional(),
});

/**
 * 006:T003 (ADR 0024, FR-701, FR-704; R-503): an active programme package on the profile, shown
 * only while `programme_enabled` is on and the assessment's price is above zero (Q-5 (a)): its three
 * session prices, their lowest and highest, and the assessment's price (the §3.14 setting
 * `assessment_price_piasters`; app-surface.md's `assessmentFee`), read at the request. 006:T028
 * (B-FA; SRS DEC-116, FR-752): on either track, each track's switch and fee.
 */
export const discoveryProgrammePackage = z.object({
  packageId: z.uuid(),
  subject: subjectSummary,
  track: packageTrack,
  isProgramme: z.literal(true),
  prices: programmePrices,
  priceRange: z.object({
    lowest_piasters: packagePricePiasters,
    highest_piasters: packagePricePiasters,
  }),
  assessmentPrice_piasters: packagePricePiasters,
  /**
   * 006:T059 (FR-805, FR-807): the same prices as the student reads them: a session's by its length,
   * their lowest and highest, and the fee of the package's own track. The `_piasters` fields stay,
   * their worth in pounds (R-API-9).
   */
  sessionPrices: z.object({ m30: studentPrice, m45: studentPrice, m60: studentPrice }).optional(),
  sessionPriceRange: z.object({ lowest: studentPrice, highest: studentPrice }).optional(),
  assessmentPrice: studentPrice.optional(),
  /**
   * B-FA lane x (T030; Q-p4, the owner's «موافق», 2026-12-01): `booking.programme.bookAgain` would
   * take a hold of this package for the asking student: a recitation package of a teacher who
   * already held an assessment with them (`bookAgain`'s pair check); false otherwise. Booking
   * completes the profile with it. Additive (R-API-9).
   */
  bookAgainOpen: z.boolean().optional(),
  /**
   * 006:T080 (SRS DEC-186): with `bookAgainOpen`, the fee the student paid this teacher for an assessment
   * on the track and went on from no package: it is taken off the offer of the one booked now. Absent
   * where there is none. Additive (R-API-9).
   */
  carriedFee: moneyAmount.optional(),
  /** 003:T135 (FR-358 as amended; Q5 (a)): the approved ijazah an ijazah-track package names. */
  ijazah: packageIjazah.optional(),
});

/**
 * One of the teacher's active packages on the profile. 006:T003 (R-503, K-3, Q-4 (a)): a union on
 * `isProgramme`, today's package unchanged beside the programme's.
 */
export const discoveryTeacherPackage = z.discriminatedUnion('isProgramme', [
  discoveryFixedPackage,
  discoveryProgrammePackage,
]);

/** `discovery.teacher`'s answer (FR-336): no riwaya, tariq or chain, which are Phase 4's. */
export const discoveryTeacherOutput = z.object({
  teacherId: z.uuid(),
  displayName: z.string(),
  gender,
  /** A signed, expiring link to the profile photo, when one is set. */
  photoUrl: z.string().optional(),
  bio: z.string(),
  qualificationSummary: z.string(),
  /** 002:T248 (SRS DEC-163): «سنوات التدريس», absent while the teacher has not stated them. */
  yearsTeaching: yearsTeaching.optional(),
  /** The subjects with an approved credential. */
  subjects: z.array(subjectSummary),
  rating: rating.optional(),
  reviewCount,
  packages: z.array(discoveryTeacherPackage),
  /** 006:T059: whether the student can pay now; the reason stands in place of the booking buttons. */
  pricing: studentPricing.optional(),
  /** 003:T135 (T209's «مساراتك»): the tracks the teacher is listed on. */
  tracks: z.array(packageTrack).optional(),
  /** 003:T136: the approved ijazahs, read after the predicate. */
  ijazahs: z.array(discoveryTeacherIjazah).optional(),
});

export type DiscoveryCursor = z.infer<typeof discoveryCursor>;
export type DiscoveryBrowseInput = z.infer<typeof discoveryBrowseInput>;
export type DiscoveryTab = z.infer<typeof discoveryTab>;
export type DiscoveryTrackTab = z.infer<typeof discoveryTrackTab>;
export type DiscoveryTeacherIjazah = z.infer<typeof discoveryTeacherIjazah>;
export type DiscoveryCard = z.infer<typeof discoveryCard>;
export type DiscoveryBrowseOutput = z.infer<typeof discoveryBrowseOutput>;
export type DiscoveryFiltersInput = z.infer<typeof discoveryFiltersInput>;
export type DiscoveryFiltersOutput = z.infer<typeof discoveryFiltersOutput>;
export type DiscoveryTeacherInput = z.infer<typeof discoveryTeacherInput>;
export type DiscoveryTeacherPackage = z.infer<typeof discoveryTeacherPackage>;
export type DiscoveryFixedPackage = z.infer<typeof discoveryFixedPackage>;
export type DiscoveryProgrammePackage = z.infer<typeof discoveryProgrammePackage>;
export type DiscoveryTeacherOutput = z.infer<typeof discoveryTeacherOutput>;

// 003:T137 (FR-416, new; the notes items 17, 18): «معلمون متاحون هذا الأسبوع» on the student's
// first-time home: the teachers the predicate allows (FR-330's filter) with the nearest free time this
// week (FR-335's rule), nearest first, at most `AVAILABLE_TEACHERS_SHOWN`; none hides the section.
// Each opens the teacher's page. The input names nothing (R-GENDER-4). Additive.

/** The teachers the section shows (the notes item 17; a code constant). */
export const AVAILABLE_TEACHERS_SHOWN = 2;

export const discoveryAvailableTeacher = z.object({
  teacherId: z.uuid(),
  displayName: z.string(),
  nearestSlot: z.object({ startsAt: z.iso.datetime(), timezone: timeZone }),
  /**
   * 002:T233 (diff A G7; the owner's yes, round 2, 1): «{tracks} · من {price} للحلقة» on the first-time
   * home: the tracks the teacher is listed on and the lowest price per session as the student reads
   * it, as Explore's card answers them (`tracks`, `lowestPerSession`). Additive (R-API-9).
   */
  tracks: z.array(packageTrack).optional(),
  lowestPerSession: studentPrice.optional(),
});

export const discoveryAvailableOutput = z.object({
  teachers: z.array(discoveryAvailableTeacher).max(AVAILABLE_TEACHERS_SHOWN),
});
export type DiscoveryAvailableTeacher = z.infer<typeof discoveryAvailableTeacher>;
export type DiscoveryAvailableOutput = z.infer<typeof discoveryAvailableOutput>;
