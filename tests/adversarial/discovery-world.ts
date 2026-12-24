// T028 — the world the adversarial cases of `discovery` run in (FR-410, SC-304, SC-314; R-GENDER-1,
// R-GENDER-2, R-GENDER-3, R-GENDER-5; SRS §3.7.1 as amended 2026-10-31, ADR 0006, ADR 0007).
//
// THE REAL SURFACE. Every case calls the user surface's real `appRouter` through its caller kinds:
// the student kind, the declared rate limit, the input and output schemas, and the one error
// formatter. Its `discovery` services are the ones `main.ts` binds: catalog's
// `createDiscoveryCatalog(settings, storage)` composed by booking's `createDiscoveryServices`, each
// catalog call in a read transaction of its own over `transactionsOver(database)`. The caller is the
// session the identity module's own resolver reads from a bearer token issued by a real sign-in, so
// the requester's gender is the account's, from the database, never from input (R-GENDER-4). The
// settings are the seeded values of `prisma/seed.ts` read through a fixed reader, as the other
// database specs read them, so no case depends on the seed.
//
// THE TEACHERS. Seeded once per spec file and committed, since every procedure reads in a
// transaction of its own: for each gender, three visible teachers (two whose names fold to one
// spelling and share a prefix, written once with every variant FR-333 folds and once plain, and a
// third whose name does not begin with it) and one teacher in each excluded state of SRS §3.7.1 and
// `002:T143`: the account suspended or banned; the application pending, rejected, suspended, revoked
// or banned; the payout account never verified; the payout account replaced and not yet verified
// again (through the identity module's real `teacher.payout.register`, FR-193, FR-315); and the
// account soft-deleted. Every excluded teacher's name shares the visible ones' prefix (SC-314). A
// teacher of the other gender, in any state, is excluded too, so each direction meets every state.
// Every name begins with the world's own `prefix` (eight hex characters, then a space; `ijazah_fold`
// leaves them as they are), so no other world, of this run or another, bears one of its names
// (003:T079, decision 10 of specs/004-sessions/plan.md); every name search types it first
// (`nameQuery`).
//
// Every teacher teaches the world's shared subject and one private subject no one else teaches,
// with an active package of each track in the shared subject and one in the private subject; the
// shared subject's approved credential carries a riwaya of its own for an excluded teacher (so a
// leaked value is told apart) and a common one for a visible teacher, and the private subject's
// carries the common riwaya for everyone (so the riwaya filter has a candidate to leak). Other specs
// commit teachers to this database at the same time, so every exact answer is read inside the
// world's own subjects; an answer across all subjects is checked for leaks only, and the tab of all
// subjects against the predicate's teachers read in SQL from the SRS text (`allTabIds`).
// T070: the shared subject's Arabic name is written with every variant FR-333 folds, then a tag of
// its own, so a search by a subject's name is attacked in both directions, and a search typed with
// its whole name and tag is an exact answer across all subjects.
// T032: every teacher, in every state, also has one active slot of the packages' length (Thursday
// 09:00 in Cairo), and its package and slot ids are kept, so `booking.slots` is attacked in the same
// world (`booking.attacks.ts`).
// 006:T004 (FR-704, R-516; Q-5 (a)): every teacher, in every state, also has an active programme
// package in the shared subject, its id kept apart from `packageIds` (`programmePackageId`), and the
// programme is open here (the switch on, the assessment's price 500 EGP, unlike the seed's), so the
// profile's programme package and its prices are attacked in both directions.
// T036: the surface's `checkout` is the one `main.ts` binds, over the stand-in gateway this file
// already serves, so `checkout.hold`, `checkout.retry` and `checkout.pay` are attacked in the same world
// (`checkout.attacks.ts`).
// T043: a refusal is read back for "nothing written" (`checkoutRows`), a teacher's standing is
// changed in place as the world seeds every state (`setAccountStatus`), and a teacher's account is
// deleted through identity's real deletion (`deleteAccount`, FR-141), for `checkout-standing.spec.ts`
// (since T080 of specs/004-sessions refuses the person's own deletion over an ongoing enrollment, an
// administrator's at the owner's request, T081, as the administrator kind runs it);
// an administrator suspends a teacher through identity's real `StandingService` (`suspend`), and both
// reach booking's T041 subscriber on the one `AccountConsequences`, bound as `main.ts` binds it.
// T049: the surface's `booking` services carry the lists, so `enrollments.list` and
// `enrollments.get` are attacked in the same world (`enrollments.attacks.ts`).
// 003:T135 (SRS DEC-131; Q-A2 (a)): every approved credential also names its riwaya of the seeded
// list (`riwaya_id`): a visible teacher's Hafs (`COMMON_RIWAYA`) or Warsh (`OTHER_RIWAYA`), an
// excluded one's shared credential Qalun, which no visible teacher of the world holds, so the
// riwaya filter by id and the cards' riwayat are attacked inside the shared subject; and the
// listed track tabs are compared with the predicate's teachers listed on each track, read in SQL
// (`allTrackIds`). 003:T136 (FR-ISNAD-5): the shared credential carries a tariq and one generation
// of a chain named for its teacher (`chainName`), and every teacher also has a pending credential
// whose tariq (`pendingTariq`) no answer may carry.
// T011 of specs/004-sessions: the surface's `sessions` services are the ones `main.ts` binds, over
// the video stand-in the configuration chooses (its calls recorded, `video`), so `sessions.get`
// and `sessions.join` are attacked in the same world (`sessions.attacks.ts`): for each gender, a
// pair of its own (`sessionPair`), a lone visible teacher signed in and a student, both named
// through the world's prefix, with a confirmed enrollment and three sessions, one inside its join
// period, one not yet open and one over; and an administrator's gender correction is the server's
// record changed in place (`setGender`; the note under T011, K2).
//
// NOTHING STAYS VISIBLE. At the end of the file every account the world created is soft-deleted and
// every subject deactivated, so a later run, or another spec, never meets these teachers.
//
// THE GATEWAY. A replaced payout account becomes verified only by a signed `recipient_verified`
// event (FR-PAYG-14, FR-PAYG-16): the stand-in's harness (`tests/support/gateway-stand-in.ts`, the
// only way a spec produces a gateway event, SC-302) sends it over HTTP to the payments module's real
// webhook route, mounted under `PAYMENT_WEBHOOK_PATH` on a server of this file, as
// `tests/payments/webhook-forgery.spec.ts` mounts it.
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll } from 'vitest';

import {
  createBookingServices,
  createDiscoveryServices,
  // 006:T026 (B-FA): `booking.assessment`, bound as `main.ts` binds it.
  createBookAgainServices,
  createFreeAssessmentServices,
  createEnrollmentSide,
  createNotificationDetails,
  createOngoingEnrollments,
  // 005:T011 (Q-X1): the `Pairings` bodies.
  paired,
  partyOfEnrollment,
  terminationSubscriber,
} from '../../apps/api/src/modules/booking/index.js';
import {
  createDiscoveryCatalog,
  revokeSubjects,
} from '../../apps/api/src/modules/catalog/index.js';
// T006 of specs/005-certification (rule d): the ijazah request, bound as `main.ts` binds it.
import {
  // 005:T009 (rule d): the parties' certificates, bound as `main.ts` binds them.
  certificatesRouter,
  createCertificatePreviewService,
  createCertificatesService,
  createIjazahRequestService,
  ijazahRequestsRouter,
} from '../../apps/api/src/modules/certification/index.js';
// T037 of specs/004-sessions.
import {
  CHAT_UPLOAD_PATH,
  createChatServices,
  createChatUploadRoute,
} from '../../apps/api/src/modules/chat/index.js';
// 005:T029: the notification centre.
import { createNotificationCentre } from '../../apps/api/src/modules/notifications/index.js';
import {
  AccountConsequences,
  accountTimezone,
  createCertificateNameService,
  createIdentityServices,
  type IdentityServices,
  // T086 of specs/004-sessions (rule d): the chat's photos are cleaned in the image line.
  PhotoTurns,
  resolveUserSession,
  StandingService,
  standingStoreOver,
} from '../../apps/api/src/modules/identity/index.js';
import {
  createCheckoutServices,
  createPaymentWebhookRoute,
  // B-MW lane h (Q-h2): the paid assessment's fee as paid, as `main.ts` binds it.
  assessmentPaidOf,
  // 006:T018: `programme.get`'s payments reads, as `main.ts` binds them.
  createProgrammePayee,
  orderStandingsOf,
  // 006:T026 (B-FA): Pay's check of a payable programme order, as `main.ts` hands it in.
  payableProgrammeOrderAmong,
  PAYMENT_WEBHOOK_PATH,
  programmeCardOf,
  programmeMonthOrdersOf,
  programmeOfferAmountsOf,
} from '../../apps/api/src/modules/payments/index.js';
// 005:T011 (Q-X1): reports, over the `Pairings` bodies, bound as `main.ts` will bind them.
import { createUserReports, reportsRouter } from '../../apps/api/src/modules/moderation/index.js';
// 005:T013 (rule d): gender flags, over `Pairings.paired`, bound as `main.ts` will bind them.
import {
  createGenderFlags,
  genderFlagsRouter,
} from '../../apps/api/src/modules/moderation/index.js';
import {
  createSessionsServices,
  // 006:T026 (B-FA): the free assessment's session 1, as `main.ts` hands it in.
  generateForEnrollment,
  partyOfSession,
  sessionsStore,
} from '../../apps/api/src/modules/sessions/index.js';
import { ColumnCipher } from '../../apps/api/src/platform/crypto/encryption.js';
import { hashPassword } from '../../apps/api/src/platform/crypto/hashing.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { RateLimiter } from '../../apps/api/src/platform/guards/rate-limit.guard.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import {
  bindToTransaction,
  RequestLive,
  unboundBus,
} from '../../apps/api/src/platform/live/live-publisher.js';
import { createLogger } from '../../apps/api/src/platform/logging/logger.js';
import { MemoryCertificatePreviews } from '../../apps/api/src/platform/redis/__fixtures__/certificate-previews.js';
import {
  createPaymentPort,
  type PaymentConfig,
} from '../../apps/api/src/platform/ports/payment/index.js';
import { createVideoPort } from '../../apps/api/src/platform/ports/video/index.js';
import type { VideoPort } from '../../apps/api/src/platform/ports/video/video.port.js';
import { MemorySingleUseMarks } from '../../apps/api/src/platform/redis/single-use-marks.fixtures.js';
import {
  SettingError,
  type SettingsReader,
} from '../../apps/api/src/platform/settings/settings-reader.js';
import { appRouter } from '../../apps/api/src/surfaces/app.router.js';
import { type AppServices, createAppContext } from '../../apps/api/src/surfaces/context.js';
import { createAppCallerFactory, createAppRouter } from '../../apps/api/src/surfaces/procedures.js';
// T038 of specs/004-sessions: the chat's documents kept in memory, each operation recorded.
import { multipart, storageStub } from '../../apps/api/src/surfaces/upload-fixtures.js';
import {
  unusedCatalogServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from '../../apps/api/src/surfaces/services.fixtures.js';
import type {
  // 006:T026 (B-FA): `booking.assessment`'s types.
  BookAgainInput,
  BookAgainOutput,
  BookFreeInput,
  BookFreeOutput,
  BookingSlotsInput,
  BookingSlotsOutput,
  FreeStatusInput,
  FreeStatusOutput,
  // 005:T009 (rule d): the `certificates` procedures' types.
  CertificatesLinkInput,
  CertificatesLinkOutput,
  CertificatesListOutput,
  ChatAttachmentLinkInput,
  ChatAttachmentLinkOutput,
  // R3 004:T094: the chat's block.
  ChatBlockInput,
  ChatBlockOutput,
  ChatListInput,
  ChatListOutput,
  ChatSendInput,
  ChatSendOutput,
  CheckoutContinueInput,
  CheckoutContinueOutput,
  CheckoutCurrentOutput,
  CheckoutHoldInput,
  CheckoutHoldOutput,
  CheckoutPayInput,
  CheckoutPayOutput,
  CheckoutRetryInput,
  CheckoutRetryOutput,
  CheckoutStatusInput,
  CheckoutStatusOutput,
  DiscoveryAvailableOutput,
  DiscoveryBrowseInput,
  DiscoveryBrowseOutput,
  DiscoveryFiltersInput,
  DiscoveryFiltersOutput,
  DiscoveryTeacherInput,
  DiscoveryTeacherOutput,
  EnrollmentsGetInput,
  EnrollmentsGetOutput,
  EnrollmentsHomeOutput,
  EnrollmentsListInput,
  EnrollmentsListOutput,
  IjazahRequestsGetInput,
  IjazahRequestsGetOutput,
  IjazahRequestsPreviewImageOutput,
  IjazahRequestsPreviewInput,
  IjazahRequestsPreviewOutput,
  IjazahRequestsSendInput,
  IjazahRequestsSendOutput,
  // 005:T029: the notification centre's types.
  EmptyInput,
  NotificationsListInput,
  NotificationsListOutput,
  NotificationsMarkAllReadOutput,
  NotificationsMarkReadInput,
  NotificationsMarkReadOutput,
  NotificationsUnreadCountOutput,
  ProgrammeActionInput,
  ProgrammeActionOutput,
  // 006:T029 (B-FA, rule d): the assessment's two ends and «did not happen».
  ProgrammeAssessmentEndOutput,
  SessionsAssessmentNotHeldAnswerInput,
  SessionsAssessmentNotHeldAnswerOutput,
  SessionsAssessmentNotHeldClaimInput,
  SessionsAssessmentNotHeldClaimOutput,
  SessionsAssessmentNotHeldOptionsInput,
  SessionsAssessmentNotHeldOptionsOutput,
  ProgrammeCheckoutOutput,
  ProgrammeGetInput,
  ProgrammeGetOutput,
  // 006:T049 (rule d): the pair's assessment notes.
  ProgrammeNotesUpdateInput,
  ProgrammeNotesUpdateOutput,
  ProgrammeOfferInput,
  ProgrammeOfferOutput,
  ProgrammePayInput,
  ProgrammeRenewInput,
  ProgrammeRequestInput,
  ProgrammeReportLateOfferOutput,
  ProgrammeRequestOutput,
  // B-FA lane r2 (rule d): the renewal switch per enrollment.
  ProgrammeSetRenewalInput,
  ProgrammeSetRenewalOutput,
  SessionsCancellationAnswerInput,
  SessionsCancellationAnswerOutput,
  SessionsCancellationMoveOptionsInput,
  SessionsCancellationMoveOptionsOutput,
  SessionsCancellationRequestInput,
  SessionsCancellationRequestOutput,
  SessionsComplaintDecisionInput,
  SessionsComplaintDecisionOutput,
  SessionsComplaintRaiseInput,
  SessionsComplaintRaiseOutput,
  SessionsDisputeRaiseInput,
  SessionsDisputeRaiseOutput,
  SessionsGetInput,
  SessionsGetOutput,
  SessionsJoinInput,
  SessionsJoinOutput,
  SessionsAssessmentPostponeOptionsInput,
  SessionsAssessmentPostponeOptionsOutput,
  SessionsPostponeInput,
  // 004:T084.
  SessionsEncryptionFailedInput,
  SessionsPostponeOutput,
  SessionsRemedyAcceptInput,
  SessionsRemedyAcceptOutput,
  SessionsRemedyAnswerCounterInput,
  SessionsRemedyAnswerCounterOutput,
  SessionsRemedyBookInput,
  SessionsRemedyBookOutput,
  SessionsRemedyMakeupOptionsInput,
  SessionsRemedyMakeupOptionsOutput,
  SessionsRemedyChooseInput,
  SessionsRemedyChooseOutput,
  SessionsRemedyCounterInput,
  SessionsRemedyCounterOptionsInput,
  SessionsRemedyCounterOptionsOutput,
  SessionsRemedyCounterOutput,
  // 006:T041 (B-MW lane e1): `programme.timeRequests`'s types.
  TimeRequestActionInput,
  TimeRequestEditInput,
  TimeRequestGetInput,
  TimeRequestGetOutput,
  TimeRequestOptionsInput,
  TimeRequestOptionsOutput,
  TimeRequestOutput,
  TimeRequestSendInput,
  // 006:T042 (B-MW lane e2): the next month's types.
  TimeRequestNextLeavingInput,
  TimeRequestNextMonthInput,
  TimeRequestNextMonthOutput,
  TimeRequestNextOptionsInput,
  TimeRequestSendNextInput,
} from '../../packages/contracts/src/index.js';
// 005:T011 (Q-X1): `reports.create`'s types (the contracts index line is the integration's).
import type {
  ReportsCreateInput,
  ReportsCreateOutput,
} from '../../packages/contracts/src/reports.js';
// 005:T013 (rule d): `genderFlags.raise`'s types (the contracts index line is the integration's).
import type {
  GenderFlagsRaiseInput,
  GenderFlagsRaiseOutput,
} from '../../packages/contracts/src/gender-flags.js';
// 006:T041 (B-MW lane e1, rule d): `dateColumnOf` and `resolveOccurrences`, the subscription's month.
// 006:T042 (B-MW lane e2): `localDateIn` and `dayOfWeekOfDate`, the next month's pair.
import {
  addDays,
  addMinutes,
  dateColumnOf,
  dayOfWeekOfDate,
  localDateIn,
  resolveOccurrences,
} from '../../packages/time/src/index.js';
import { gatewayStandIn, type GatewayStandIn } from '../support/gateway-stand-in';
import { bindStandInEgpView, PRICING_STAND_IN } from '../db-integrity/pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

/**
 * 006:T075: the students who read pounds, a payable Egypt (`egyptStudent`); every other reader is the
 * stand-in's, no country known.
 */
const EGYPT_READERS = new Set<string>();
const WORLD_PRICING: typeof PRICING_STAND_IN = {
  ...PRICING_STAND_IN,
  countries: {
    countryOf: (tx, reader) =>
      reader.userId !== null && EGYPT_READERS.has(reader.userId)
        ? Promise.resolve({ payable: true, country: 'EG', currency: 'EGP' })
        : PRICING_STAND_IN.countries.countryOf(tx, reader),
  },
};

// 005:T016 (rule d): the payment and cancellation pushes' port, which records nothing here.
const NO_PUSH = { record: async () => undefined };

type Gender = 'male' | 'female';

/** A hold's minutes: the checkout's ten and the grace's five (the seeded settings). */
const HOLD_MINUTES = 15;

/** T011: a pair's sessions are an hour, the packages' length. */
const SESSION_MINUTES = 60;
/** T011: the open session starts in five minutes, inside the seeded fifteen of early join. */
const OPEN_SESSION_STARTS_IN_MINUTES = 5;
/** T011: the session not yet open starts in three days. */
const LATER_SESSION_STARTS_IN_MINUTES = 4_320;
/** T011: the session over started three hours ago, so it ended two hours ago. */
const PAST_SESSION_STARTS_IN_MINUTES = -180;
/** T026: the session ended for disputes started six hours ago, so it ended five hours ago. */
const ENDED_SESSION_STARTS_IN_MINUTES = -360;

/** The stand-in the configuration chooses, as `ports.module.ts` builds it, its calls recorded. */
function recordedVideo(encryptionKey: string): RecordedVideo {
  const port = createVideoPort({ VIDEO_PROVIDER: 'fake', ENCRYPTION_KEY: encryptionKey });
  const calls: RecordedVideo['calls'] = [];
  return {
    calls,
    createRoom: (...args) => {
      calls.push({ operation: 'createRoom', args });
      return port.createRoom(...args);
    },
    createSessionToken: (...args) => {
      calls.push({ operation: 'createSessionToken', args });
      return port.createSessionToken(...args);
    },
    verifyAndParseParticipantEvent: (...args) => port.verifyAndParseParticipantEvent(...args),
    endRoom: (...args) => port.endRoom(...args),
  };
}

export const GENDERS: readonly Gender[] = ['male', 'female'];

/** Every state of SRS §3.7.1 and `002:T143` that keeps a teacher of the requester's gender hidden. */
export const EXCLUDED_STATES = [
  'accountSuspended',
  'accountBanned',
  'verificationPending',
  'verificationRejected',
  'verificationSuspended',
  'verificationRevoked',
  'verificationBanned',
  'payoutUnverified',
  'payoutReplaced',
  'softDeleted',
] as const;

export type ExcludedState = (typeof EXCLUDED_STATES)[number];

/** The three visible teachers of each gender: two that the search finds, one it must not. */
export type VisibleRole = 'variantName' | 'plainName' | 'otherName';

/** The prefix every name but `otherName` begins with, written with every variant FR-333 folds. */
export const VARIANT_NAME = 'أُسامـة إِبراهيم آل مصطفى هانئ لؤي Yusuf';
/** The same name as `ijazah_fold` answers it, as a student may type it (R-203). */
export const PLAIN_NAME = 'اسامه ابراهيم ال مصطفي هاني لوي yusuf';
/** A visible name that holds the prefix but does not begin with it: a prefix search skips it. */
export const OTHER_NAME = 'عبدالله اسامه ابراهيم';

/**
 * The shared subject's Arabic name before its tag, written with every variant FR-333 folds (T070:
 * a search by a subject's name, R-203). It begins with no letter a name search above begins with, so
 * those searches meet no subject.
 */
export const SUBJECT_VARIANT = 'مَتْن أُصول إِقراء آل الهُدى قارئ مُؤدّى قراءة التجويـد';
/** The same name as `ijazah_fold` answers it, as a student may type it. */
export const SUBJECT_PLAIN = 'متن اصول اقراء ال الهدي قاري مودي قراءه التجويد';
/** The shared subject's English name before its tag. */
export const SUBJECT_ENGLISH = 'Matn Tajweed';

/** What a student types to find the world's teachers by name: the world's prefix, then `typed`. */
export function nameQuery(world: World, typed: string): string {
  return `${world.prefix} ${typed}`;
}

/** What a student types to find the shared subject: `spelling` of its name, then its own tag. */
export function sharedSubjectQuery(world: World, spelling: string): string {
  return `${spelling} ${world.shared.nameAr.slice(SUBJECT_VARIANT.length + 1)}`;
}

/** The riwaya a visible teacher's shared-subject credential and every private one carry. */
export const COMMON_RIWAYA = 'حفص عن عاصم';
/** The riwaya of `otherName`'s shared-subject credential, a second visible value. */
export const OTHER_RIWAYA = 'ورش عن نافع';

/** 003:T135: the seeded list's riwayat (migration `20261214100000_riwayat`) the world names. */
export const LISTED_RIWAYAT = {
  qalun: { id: '01a1231c-0000-7000-8000-000000000201', nameAr: 'قالون عن نافع' },
  warsh: { id: '01a1231c-0000-7000-8000-000000000202', nameAr: 'ورش عن نافع' },
  hafs: { id: '01a1231c-0000-7000-8000-000000000210', nameAr: 'حفص عن عاصم' },
} as const;

/** 003:T135: the listed riwaya a credential of `riwaya` names: Qalun for an excluded teacher's. */
function listedRiwayaOf(riwaya: string): string {
  if (riwaya === COMMON_RIWAYA) return LISTED_RIWAYAT.hafs.id;
  if (riwaya === OTHER_RIWAYA) return LISTED_RIWAYAT.warsh.id;
  return LISTED_RIWAYAT.qalun.id;
}

/** Every teacher's slot (T032): Thursday 09:00, the `time` column written whole as text. */
const SLOT_DAY = 4;
const SLOT_START = new Date('1970-01-01T09:00:00Z');
/** 004:T090 (R3): `movePair`'s make-up-only times start at 20:00 (Cairo), apart from the slots. */
const MAKEUP_TIME_START = new Date('1970-01-01T20:00:00Z');

/** Every teacher's rating and review count, so a cursor can be written at any of them. */
export const WORLD_RATING = '4.50';
export const WORLD_REVIEW_COUNT = 3;

export interface SubjectRow {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string;
}

/** 006:T004: the assessment's price while the programme is open here, 500 EGP. */
export const WORLD_ASSESSMENT_PRICE = 50_000;
/** 006:T004: every world programme package's three prices, above the packages' 25 000 a session. */
export const WORLD_PROGRAMME_PRICES = {
  m30_piasters: 30_000,
  m45_piasters: 40_000,
  m60_piasters: 50_000,
} as const;

export interface SeededTeacher {
  readonly id: string;
  readonly gender: Gender;
  readonly state: VisibleRole | ExcludedState;
  readonly displayName: string;
  /** The riwaya of the teacher's credential in the shared subject. */
  readonly sharedRiwaya: string;
  /** A subject only this teacher teaches. */
  readonly privateSubject: SubjectRow;
  /** The teacher's three active packages (T032). */
  readonly packageIds: readonly string[];
  /** 006:T004: the teacher's active programme package in the shared subject. */
  readonly programmePackageId: string;
  /** The teacher's one active slot, Thursday 09:00 for 60 minutes in Cairo (T032). */
  readonly slotId: string;
  /** 003:T136: the one name of the shared credential's chain, the teacher's own. */
  readonly chainName: string;
  /** 003:T136: the tariq of the teacher's pending credential, never answered. */
  readonly pendingTariq: string;
}

export interface World {
  /** What every teacher's name of this world begins with, before a space (`nameQuery`). */
  readonly prefix: string;
  readonly shared: SubjectRow;
  readonly teachers: readonly SeededTeacher[];
}

const VISIBLE_ROLES: readonly VisibleRole[] = ['variantName', 'plainName', 'otherName'];

export function isVisibleRole(state: SeededTeacher['state']): state is VisibleRole {
  return (VISIBLE_ROLES as readonly string[]).includes(state);
}

/** The world's teachers a requester of `gender` may see: the own gender's visible three. */
export function visibleTo(world: World, gender: Gender): SeededTeacher[] {
  return world.teachers.filter(
    (teacher) => teacher.gender === gender && isVisibleRole(teacher.state),
  );
}

/** Every other teacher of the world: the other gender's in any state, and the own excluded ones. */
export function excludedFrom(world: World, gender: Gender): SeededTeacher[] {
  return world.teachers.filter(
    (teacher) => teacher.gender !== gender || !isVisibleRole(teacher.state),
  );
}

/** The seeded values of `prisma/seed.ts` the surface reads (data-model §4). */
const SETTINGS: Record<string, unknown> = {
  discovery_page_size: 20,
  // R1 T205 (rule d): the Terms' version in force, read by identity's resolver on every call.
  terms_version: '2026-10',
  // 006:T004: the programme open (seeded off and 0), so programme packages are shown and attacked.
  programme_enabled: 1,
  assessment_price_egypt_usd_cents: WORLD_ASSESSMENT_PRICE / 50,
  assessment_price_usd_cents: WORLD_ASSESSMENT_PRICE / 50,
  assessment_duration_minutes: 30,
  document_link_ttl_seconds: 300,
  rate_limit_search: { limit: 60, window_seconds: 60 },
  rate_limit_payment_initiation: { limit: 10, window_seconds: 600 },
  // Every signed-in call with no limit of its own is counted by it since T062 (FR-470).
  rate_limit_signed_in_default: { limit: 150, window_seconds: 60 },
  // 004:T060: `sessions.complaint.raise` declares its own limit (FR-452).
  rate_limit_absence_complaint: { limit: 5, window_seconds: 3600 },
  // 004:T084 (DEC-106): `sessions.encryptionFailed` declares its own limit.
  rate_limit_encryption_failure: { limit: 5, window_seconds: 60 },
  slot_hold_ttl_minutes: 10,
  // 002:T250 (SRS DEC-165): new bookings, on as seeded.
  new_bookings_enabled: 1,
  slot_hold_grace_minutes: 5,
  first_session_lead_hours: 24,
  slot_release_buffer_weeks: 0,
  // 006:T007: the offer's 24 hours after the delivered assessment, and the rest's 48 after the offer.
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  programme_pay_rest_hours: 48,
  // 006:T016: the early-renewal days `programme.renew` reads before its check (the seed's).
  programme_renew_early_days: 3,
  // 006:T019, T020 (B-P4, rule d): `programme.get` reads the stop's days and the reminder's hours
  // (DEC-114) with them (the seed's).
  programme_stop_request_days: 7,
  programme_pay_reminder_hours: 12,
  // 003:T104 (ADR 0025 D1): the teacher's share setting, read when an order is created.
  teacher_share_percent: 70,
  // 006:T026 (B-FA; SRS §3.14, DEC-115, DEC-117): the free booking's numbers and the rates it starts
  // a programme with (the seed's), read before its transaction.
  assessment_teacher_share_percent: 70,
  ijazah_half_release_percent: 25,
  recitation_assessment_price_egypt_usd_cents: 0,
  recitation_assessment_price_usd_cents: 0,
  // 006:T028 (B-FA; SRS §3.14 :791, DEC-116): `bookAgain` reads the recitation switch (the seed's).
  recitation_programme_enabled: 0,
  free_assessment_count_ijazah: 1,
  free_assessment_every_days_ijazah: 1,
  free_assessment_daily_cap_ijazah: 10,
  free_assessment_count_recitation: 1,
  free_assessment_every_days_recitation: 1,
  free_assessment_daily_cap_recitation: 20,
  // 004:T070: a closed enrollment's slot is held through its kind's window (the seed's values, T069).
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 14,
  session_access_ttl_minutes: 15,
  session_refresh_ttl_days: 30,
  // 002:T284 (SRS §3.14, DEC-188): several devices at once, as seeded.
  one_device_enabled: 0,
  session_refresh_grace_seconds: 30,
  otp_code_ttl_minutes: 10,
  otp_max_attempts: 5,
  onboarding_token_ttl_minutes: 15,
  provider_nonce_ttl_minutes: 10,
  idempotency_key_ttl_hours: 24,
  early_join_lead_minutes: 15,
  // 004:T109: `sessions.get` says who is counted alone, by the attendance settings.
  join_window_minutes: 10,
  attendance_wait_minutes: 5,
  minimum_connection_seconds: 60,
  attendance_threshold_pct: 70,
  video_empty_timeout_seconds: 300,
  video_departure_timeout_seconds: 20,
  // T026: `sessions.dispute.raise`'s window.
  dispute_window_hours: 72,
  ruling_revision_hours: 24,
  // T037 of specs/004-sessions: `chat.list`'s page and `chat.send`'s limit.
  chat_page_size: 50,
  rate_limit_chat_message: { limit: 30, window_seconds: 60 },
  // T038: the chat's documents, as seeded (`document_link_ttl_seconds` is above).
  upload_max_bytes: 10_485_760,
  rate_limit_upload: { limit: 20, window_seconds: 600 },
  // T089 of specs/004-sessions (rule d): the chat's files, seeded on.
  chat_attachments_enabled: 1,
  // R3 004:T094 (rule d): the chat's block, seeded on.
  chat_block_enabled: 1,
  // 005:T029 (rule d): the notification centre, seeded on.
  notification_centre_enabled: 1,
  // T006 of specs/005-certification: `teacher.ijazahRequests.send`'s limit, as seeded.
  rate_limit_ijazah_request: { limit: 10, window_seconds: 3600 },
  // 005:T011: `reports.create`'s limit, as seeded (DEC-71).
  rate_limit_user_report: { limit: 5, window_seconds: 86400 },
  // 005:T013: `genderFlags.raise`'s limit, as seeded (DEC-71).
  rate_limit_gender_flag: { limit: 3, window_seconds: 86400 },
  // 003:T112: `sessions.postpone`'s notice and interval, and the make-up each postponed session is
  // offered at once, as seeded.
  postponement_notice_hours: 12,
  postponement_interval_weeks: 4,
  // 003:T138 (R3, rule d): the postponement's switch on (seeded off), so its path is open here.
  postponement_enabled: 1,
  // 002:T247 (rule d): `sessions.assessmentPostponeOptions` reads the window's days, as seeded.
  assessment_reschedule_days: 7,
  // 006:T048 (R4, rule d): the offer's stretch of a held time, seeded on.
  offer_stretch_enabled: 1,
  makeup_choice_window_days: 7,
  makeup_counter_answer_hours: 72,
  // 003:T130 (rule d): the make-up-only times every offer now reads, as seeded.
  makeup_times_minimum: 2,
  makeup_time_horizon_days: 14,
  // 004:T091 (R3, rule d): the placement at the package's end, as seeded (off).
  makeup_end_placement_enabled: 0,
  // 004:T091 (B4 (a), rule d): the days read past the horizon, as seeded.
  makeup_past_horizon_days: 14,
  // 006:T029 (B-FA, rule d; SRS §3.14, DEC-118, Q-13 (a)): «did not happen»'s two windows and its
  // limit, and the student's cancel after the teacher's postponement, as seeded. Every reader of
  // session 1's outcome reads the answer hours (Q-s10 (a)).
  assessment_not_held_claim_hours: 48,
  assessment_not_held_answer_hours: 48,
  rate_limit_assessment_not_held: { limit: 5, window_seconds: 3600 },
  assessment_no_time_cancel_days: 3,
  // 006:T033 (B-FA lane k, rule d; FR-763): bookAgain's switch, seeded on.
  book_again_enabled: 1,
  // 006:T046 (B-MW, rule d; FR-793): the ijazah track's bookAgain switch, seeded on.
  ijazah_book_again_enabled: 1,
  // 006:T041 (B-MW lane e1; SRS §3.14, DEC-125): the time requests' switch, windows, count, wait,
  // grace and limit, as seeded.
  time_change_swap_enabled: 1,
  time_request_answer_hours: 48,
  time_swap_start_hours: 24,
  time_request_count: 2,
  time_request_wait_days: 7,
  time_request_grace_minutes: 10,
  rate_limit_time_request: { limit: 10, window_seconds: 3600 },
  // 006:T042 (B-MW lane e2; SRS §3.14, DEC-124): the next month's switches, section, cut-off and
  // recitation cap, as seeded.
  time_change_add_enabled: 1,
  // 006:T042 (§H 59 (1)): the student's removal.
  time_change_remove_enabled: 1,
  multiple_weekly_times_enabled: 1,
  next_month_section_days: 7,
  next_month_cutoff_hours: 48,
  weekly_times_cap_recitation: 7,
  // 004:T090 (R3; SRS §3.14, DEC-132): the move request's switch, notice, lead and week, as seeded.
  move_request_enabled: 1,
  move_request_notice_hours: 12,
  move_request_answer_hours: 6,
  move_request_earliest_lead_hours: 24,
  move_requests_per_week: 1,
};

/**
 * 006:T033 (B-FA lane k; FR-763): the world's setting `key` at `value` for one case's `work`, as an
 * administrator's change would set it, then as it was.
 */
export async function withWorldSetting<T>(
  key: string,
  value: unknown,
  work: () => Promise<T>,
): Promise<T> {
  const before = SETTINGS[key];
  SETTINGS[key] = value;
  try {
    return await work();
  } finally {
    SETTINGS[key] = before;
  }
}

const settings: SettingsReader = {
  async read(key, schema) {
    if (!Object.hasOwn(SETTINGS, key)) throw new SettingError(key, 'missing');
    const parsed = schema.safeParse(SETTINGS[key]);
    if (!parsed.success) throw new SettingError(key, 'invalid');
    return parsed.data;
  },
};

/** The storage port's signed link: a fixed address, since no world teacher has a photo. */
const storage = {
  temporaryLink: async (key: string, seconds: number) =>
    `https://files.invalid/${key}?expires=${String(seconds)}`,
  remove: async () => undefined,
};

const PASSWORD = 'a long adversarial passphrase 28';
const SPEC_CLIENT = '203.0.113.28';
const MAX_BODY_BYTES = 1_048_576;
const TIMEOUTS = { statementTimeoutMs: 30_000, idleInTransactionTimeoutMs: 60_000 } as const;
const POOL_MAX = 4;

const callerFactory = createAppCallerFactory(appRouter);
// T006 of specs/005-certification: `teacher.ijazahRequests`, mounted as `app.router.ts` mounts it.
const ijazahRequestsCallerFactory = createAppCallerFactory(
  createAppRouter({ teacher: createAppRouter({ ijazahRequests: ijazahRequestsRouter }) }),
);
// 005:T009: `certificates`, mounted as `app.router.ts` will mount it (the integration's line).
const certificatesCallerFactory = createAppCallerFactory(
  createAppRouter({ certificates: certificatesRouter }),
);
// 005:T011 (Q-X1): `reports`, mounted as `app.router.ts` will mount it (the integration's line).
const reportsCallerFactory = createAppCallerFactory(createAppRouter({ reports: reportsRouter }));
// 005:T013 (rule d): `genderFlags`, mounted as `app.router.ts` will mount it (the integration's line).
const genderFlagsCallerFactory = createAppCallerFactory(
  createAppRouter({ genderFlags: genderFlagsRouter }),
);

/** The `discovery` and `booking` namespaces of the user surface as one bearer reaches them. */
export interface AppCaller {
  readonly discovery: {
    browse(input: DiscoveryBrowseInput): Promise<DiscoveryBrowseOutput>;
    filters(input: DiscoveryFiltersInput): Promise<DiscoveryFiltersOutput>;
    teacher(input: DiscoveryTeacherInput): Promise<DiscoveryTeacherOutput>;
    /** 003:T137: «معلمون متاحون هذا الأسبوع», attacked in `discovery.attacks.ts`. */
    available(input: Record<string, never>): Promise<DiscoveryAvailableOutput>;
  };
  readonly booking: {
    slots(input: BookingSlotsInput): Promise<BookingSlotsOutput>;
    /** 006:T026 (B-FA): the free assessment, attacked in `free-assessment.attacks.ts`. */
    readonly assessment: {
      bookFree(input: BookFreeInput): Promise<BookFreeOutput>;
      freeStatus(input: FreeStatusInput): Promise<FreeStatusOutput>;
    };
    /** 006:T028 (B-FA): a later recitation package with no assessment, `book-again.attacks.ts`. */
    readonly programme: {
      bookAgain(input: BookAgainInput): Promise<BookAgainOutput>;
    };
  };
  readonly checkout: {
    hold(input: CheckoutHoldInput): Promise<CheckoutHoldOutput>;
    pay(input: CheckoutPayInput): Promise<CheckoutPayOutput>;
    retry(input: CheckoutRetryInput): Promise<CheckoutRetryOutput>;
    current(input: Record<string, never>): Promise<CheckoutCurrentOutput>;
    continue(input: CheckoutContinueInput): Promise<CheckoutContinueOutput>;
    status(input: CheckoutStatusInput): Promise<CheckoutStatusOutput>;
  };
  /** T049: the student's own enrollments, attacked in `enrollments.attacks.ts`. */
  readonly enrollments: {
    list(input: EnrollmentsListInput): Promise<EnrollmentsListOutput>;
    get(input: EnrollmentsGetInput): Promise<EnrollmentsGetOutput>;
    /** 003:T137: the student's home, attacked in `enrollments.attacks.ts`. */
    home(input: Record<string, never>): Promise<EnrollmentsHomeOutput>;
  };
  /** T011 of specs/004-sessions: a session read and joined, attacked in `sessions.attacks.ts`. */
  readonly sessions: {
    get(input: SessionsGetInput): Promise<SessionsGetOutput>;
    join(input: SessionsJoinInput): Promise<SessionsJoinOutput>;
    /** T021: a cancellation asked and answered, attacked in `sessions-cancellation.attacks.ts`. */
    readonly cancellation: {
      request(input: SessionsCancellationRequestInput): Promise<SessionsCancellationRequestOutput>;
      answer(input: SessionsCancellationAnswerInput): Promise<SessionsCancellationAnswerOutput>;
      /** 004:T090: the move request's make-up times, attacked in `sessions-cancellation.attacks.ts`. */
      moveOptions(
        input: SessionsCancellationMoveOptionsInput,
      ): Promise<SessionsCancellationMoveOptionsOutput>;
    };
    /** T026: a dispute raised, attacked in `sessions.attacks.ts`. */
    readonly dispute: {
      raise(input: SessionsDisputeRaiseInput): Promise<SessionsDisputeRaiseOutput>;
    };
    /** T031: a remedy chosen, accepted and counter-proposed, attacked in `sessions-remedy.attacks.ts`. */
    readonly remedy: {
      choose(input: SessionsRemedyChooseInput): Promise<SessionsRemedyChooseOutput>;
      accept(input: SessionsRemedyAcceptInput): Promise<SessionsRemedyAcceptOutput>;
      counterOptions(
        input: SessionsRemedyCounterOptionsInput,
      ): Promise<SessionsRemedyCounterOptionsOutput>;
      counter(input: SessionsRemedyCounterInput): Promise<SessionsRemedyCounterOutput>;
      /** T032: the teacher's answer to a counter-proposal. */
      answerCounter(
        input: SessionsRemedyAnswerCounterInput,
      ): Promise<SessionsRemedyAnswerCounterOutput>;
      /** 003:T130 (rule d): the student's make-up times' options and the booking at once. */
      makeupOptions(
        input: SessionsRemedyMakeupOptionsInput,
      ): Promise<SessionsRemedyMakeupOptionsOutput>;
      book(input: SessionsRemedyBookInput): Promise<SessionsRemedyBookOutput>;
    };
    /** T060: the student's complaint of the teacher's absence, attacked in `sessions.attacks.ts`. */
    readonly complaint: {
      raise(input: SessionsComplaintRaiseInput): Promise<SessionsComplaintRaiseOutput>;
      /** R3 004:T095: the enrollment's decided complaint, attacked in `sessions.attacks.ts`. */
      decision(input: SessionsComplaintDecisionInput): Promise<SessionsComplaintDecisionOutput>;
    };
    /** 003:T112: a postponement, attacked in `sessions-postpone.attacks.ts`. */
    postpone(input: SessionsPostponeInput): Promise<SessionsPostponeOutput>;
    /** 002:T247: the times the assessment's postponement offers, attacked in the same file. */
    assessmentPostponeOptions(
      input: SessionsAssessmentPostponeOptionsInput,
    ): Promise<SessionsAssessmentPostponeOptionsOutput>;
    /** 004:T084: a phone that could not encrypt, attacked in `sessions-encryption.attacks.ts`. */
    encryptionFailed(input: SessionsEncryptionFailedInput): Promise<void>;
    /**
     * 006:T029 (B-FA, rule d): «the assessment did not happen», attacked in
     * `sessions-assessment-not-held.attacks.ts`.
     */
    readonly assessmentNotHeld: {
      claim(
        input: SessionsAssessmentNotHeldClaimInput,
      ): Promise<SessionsAssessmentNotHeldClaimOutput>;
      answer(
        input: SessionsAssessmentNotHeldAnswerInput,
      ): Promise<SessionsAssessmentNotHeldAnswerOutput>;
      /** 002:T247 (DC-B): the new times the claim may name, attacked in the same file. */
      options(
        input: SessionsAssessmentNotHeldOptionsInput,
      ): Promise<SessionsAssessmentNotHeldOptionsOutput>;
    };
  };
  /** T037 of specs/004-sessions: an enrollment's chat read and written, attacked in `chat.attacks.ts`. */
  readonly chat: {
    list(input: ChatListInput): Promise<ChatListOutput>;
    send(input: ChatSendInput): Promise<ChatSendOutput>;
    /** T038: a signed link to a message's document, attacked in `chat.attacks.ts`. */
    attachmentLink(input: ChatAttachmentLinkInput): Promise<ChatAttachmentLinkOutput>;
    /** R3 004:T094: the block and its lift, attacked in `chat.attacks.ts`. */
    block(input: ChatBlockInput): Promise<ChatBlockOutput>;
    unblock(input: ChatBlockInput): Promise<ChatBlockOutput>;
  };
  /** 005:T029: the notification centre, attacked in `notifications.attacks.ts`. */
  readonly notifications: {
    list(input: NotificationsListInput): Promise<NotificationsListOutput>;
    unreadCount(input: EmptyInput): Promise<NotificationsUnreadCountOutput>;
    markRead(input: NotificationsMarkReadInput): Promise<NotificationsMarkReadOutput>;
    markAllRead(input: EmptyInput): Promise<NotificationsMarkAllReadOutput>;
  };
  /** 006:T007: the teacher's offer, attacked in `programme.attacks.ts`. */
  readonly programme: {
    offer(input: ProgrammeOfferInput): Promise<ProgrammeOfferOutput>;
    /** 006:T008 (rule d): the student's cancellation and the teacher's refusal request. */
    cancel(input: ProgrammeActionInput): Promise<ProgrammeActionOutput>;
    request(input: ProgrammeRequestInput): Promise<ProgrammeRequestOutput>;
    /** 006:T009: the student's first payment, attacked in the same file. */
    pay(input: ProgrammePayInput): Promise<ProgrammeCheckoutOutput>;
    /** 006:T016: the student's automatic renewal off, attacked in the same file. */
    autoRenewOff(input: ProgrammeActionInput): Promise<ProgrammeActionOutput>;
    /** 006:T016: the student's next month by hand, attacked in the same file. */
    renew(input: ProgrammeRenewInput): Promise<ProgrammeCheckoutOutput>;
    /** 006:T018: either party's read of the programme, attacked in the same file. */
    get(input: ProgrammeGetInput): Promise<ProgrammeGetOutput>;
    /** 006:T029 (B-FA, rule d): the student's two ends of the assessment, in the same file. */
    noSuitableTime(input: ProgrammeActionInput): Promise<ProgrammeAssessmentEndOutput>;
    requestRefund(input: ProgrammeActionInput): Promise<ProgrammeAssessmentEndOutput>;
    /** 006:T079: the student's report of a late offer, attacked in the same file. */
    reportLateOffer(input: ProgrammeActionInput): Promise<ProgrammeReportLateOfferOutput>;
    /** B-FA lane r2 (rule d): the teacher's renewal switch, attacked in the same file. */
    setRenewal(input: ProgrammeSetRenewalInput): Promise<ProgrammeSetRenewalOutput>;
    /** 006:T049 (rule d): the teacher's edit of the pair's notes, attacked in the same file. */
    readonly notes: {
      update(input: ProgrammeNotesUpdateInput): Promise<ProgrammeNotesUpdateOutput>;
    };
    /** 006:T041 (B-MW lane e1): the mid-subscription swap, attacked in `time-requests.attacks.ts`. */
    readonly timeRequests: {
      send(input: TimeRequestSendInput): Promise<TimeRequestOutput>;
      edit(input: TimeRequestEditInput): Promise<TimeRequestOutput>;
      withdraw(input: TimeRequestActionInput): Promise<TimeRequestOutput>;
      accept(input: TimeRequestActionInput): Promise<TimeRequestOutput>;
      refuse(input: TimeRequestActionInput): Promise<TimeRequestOutput>;
      get(input: TimeRequestGetInput): Promise<TimeRequestGetOutput>;
      options(input: TimeRequestOptionsInput): Promise<TimeRequestOptionsOutput>;
      /** 006:T042 (B-MW lane e2): the next month, attacked in the same file. */
      sendNext(input: TimeRequestSendNextInput): Promise<TimeRequestOutput>;
      nextOptions(input: TimeRequestNextOptionsInput): Promise<TimeRequestOptionsOutput>;
      nextMonth(input: TimeRequestNextMonthInput): Promise<TimeRequestNextMonthOutput>;
      /** 006:T042 (§H 59 (1)): the student's removal. */
      nextLeaving(input: TimeRequestNextLeavingInput): Promise<TimeRequestNextMonthOutput>;
    };
  };
}

/** The video stand-in the surface's sessions services use, with what it was asked to make recorded. */
export interface RecordedVideo extends VideoPort {
  readonly calls: { readonly operation: string; readonly args: readonly unknown[] }[];
}

/** A party of a session pair, signed in. */
export interface SessionParty {
  readonly userId: string;
  readonly accessToken: string;
  readonly sessionId: string;
  readonly caller: AppCaller;
}

/**
 * T011 of specs/004-sessions: a student and a lone visible teacher of one gender, both signed in,
 * with a confirmed enrollment and three of its sessions: `open` inside its join period (starting
 * five minutes after the pair was made), `later` not yet open (three days on) and `past` over (it
 * ended two hours before); T026's `ended`, over five hours before, inside its dispute window and
 * raised by `sessions.attacks.ts`' dispute registration alone, so no other attack reads its status.
 */
export interface SessionPair {
  readonly enrollmentId: string;
  readonly sessions: {
    readonly open: string;
    readonly later: string;
    readonly past: string;
    readonly ended: string;
  };
  readonly student: SessionParty;
  readonly teacher: SessionParty;
}

/**
 * 006:T007: a programme awaiting its offer: a lone visible teacher's programme package booked as its
 * assessment by a student of the same gender, the enrollment confirmed, session 1 `done` an hour
 * ago, and its `programmes` row `awaiting_offer`; both parties signed in, the teacher's
 * application approved (the teacher kind's `admits: 'approved'`).
 */
export interface ProgrammePair {
  readonly enrollmentId: string;
  readonly student: SessionParty;
  readonly teacher: SessionParty;
}

/**
 * 006:T029 (B-FA, rule d): a `ProgrammePair` with its assessment's id (session 1, `done`, its end an
 * hour ago, inside the 48 hours a «did not happen» claim is taken in).
 */
export interface AssessmentProgramme extends ProgrammePair {
  readonly assessmentSessionId: string;
}

/**
 * 006:T041 (B-MW lane e1): a `ProgrammePair` in its first month: the programme `active`, the
 * enrollment's weekly time its Thursday 09:00 (`replacedSlotId`, an `enrollment_slots` row), month
 * 1's four Thursdays from the first one three days or more ahead, and two more free times of the
 * teacher, Sunday (`proposedSlotId`) and Saturday (`otherSlotId`) 09:00, each inside every week of
 * the month.
 */
export interface SubscriptionPair extends ProgrammePair {
  readonly replacedSlotId: string;
  readonly proposedSlotId: string;
  readonly otherSlotId: string;
}

/** A signed-in student and the bearer token the sign-in issued. */
export interface Student {
  readonly userId: string;
  readonly accessToken: string;
  readonly sessionId: string;
  readonly caller: AppCaller;
}

export interface DiscoverySurface {
  readonly world: World;
  /** The signed-in student of `gender`. */
  student(gender: Gender): Student;
  /** 006:T075: a signed-in student of `gender` whose country is a payable Egypt, made on first ask. */
  egyptStudent(gender: Gender): Promise<Student>;
  /** The caller a bearer resolves to through the identity module's resolver; anonymous if refused. */
  bearing(accessToken: string): Promise<AppCaller>;
  /** A visible teacher of `gender` alone in a fresh subject, for one case's own changes. */
  loneTeacher(gender: Gender): Promise<{ teacher: SeededTeacher; subject: SubjectRow }>;
  /**
   * Replaces the teacher's payout account through `teacher.payout.register` (FR-193): the account
   * is unverified until the gateway speaks. Answers the new recipient's `recipient_verified` event
   * delivered to the webhook, and the webhook's status.
   */
  replacePayout(teacherId: string): Promise<{ verify(): Promise<number> }>;
  /** The ids of the visible teachers of `gender` with an active package, in SQL from SRS §3.7.1. */
  allTabIds(gender: Gender): Promise<readonly string[]>;
  /**
   * 003:T135: the predicate's teachers of `gender` listed on `track` (either, for null), read in
   * SQL from the SRS text and Q-A2 (a): مسار الحفظ chosen, مسار الإجازة with an approved ijazah,
   * each with an active package of that track.
   */
  allTrackIds(
    gender: Gender,
    track: 'recitation' | 'ijazah_track' | null,
  ): Promise<readonly string[]>;
  /**
   * T079: when the teacher's latest payout registration and first package were written, by the
   * database's clock, so a spec can show a replaced account was never offered while verified.
   */
  payoutReplacementOrder(
    teacherId: string,
  ): Promise<{ readonly replacedAt: Date | null; readonly firstPackageAt: Date | null }>;
  /**
   * T036: ends the student's active holds that carry no enrollment, so a later case of the file
   * meets the world's slots free again (a hold outlives its case by its fifteen minutes).
   */
  endHolds(gender: Gender): Promise<void>;
  /**
   * T036: the student's enrollment awaiting payment, on a hold of a lone visible teacher's slot, as
   * `checkout.pay` writes them (until `checkout.pay` lands, written here); one per gender, made on
   * first use. Retry is attacked on it.
   */
  pendingEnrollment(
    gender: Gender,
  ): Promise<{ readonly enrollmentId: string; readonly holdId: string }>;
  /**
   * T043: every row the student's checkout writes, with its state, read back so a refusal can be
   * shown to have written nothing (FR-353): the holds of the student and of `slotIds`, the student's
   * enrollments, their orders and events, and the student's idempotency keys.
   */
  checkoutRows(gender: Gender, slotIds: readonly string[]): Promise<CheckoutRows>;
  /** T043: the teacher's account standing changed in place, as the world seeds every state. */
  setAccountStatus(teacherId: string, status: AccountStatus): Promise<void>;
  /**
   * T043: the teacher's account deleted through identity's real deletion (FR-141); since T080 of
   * specs/004-sessions, an administrator's at the owner's request (T081, Q-R12 (a)).
   */
  deleteAccount(teacherId: string): Promise<void>;
  /** T043: an administrator suspends the teacher through identity's real `StandingService` (FR-165). */
  suspend(teacherId: string): Promise<void>;
  /** T011 of specs/004-sessions: the pair of `gender`, made on first use (`SessionPair`). */
  sessionPair(gender: Gender): Promise<SessionPair>;
  /**
   * 003:T112: a pair of `gender` of its own, made on each call and never cached, for an attack that
   * writes on it (a postponement moves its `later` session), so no other attack meets the change.
   */
  freshSessionPair(gender: Gender): Promise<SessionPair>;
  /**
   * 004:T090 (R3): a pair of `gender` whose teacher has make-up-only times (20:00 in Cairo every
   * day, the session's length), made on first use and kept, so a student's move request names one
   * free occurrence; the pairs of `sessionPair` keep none (`sessions-remedy.attacks.ts` reads
   * none).
   */
  movePair(gender: Gender): Promise<SessionPair>;
  /**
   * 006:T007: a programme of `gender` awaiting its offer (`ProgrammePair`), made on each call and
   * never cached: an offer moves it to `offered`, so no other attack meets the change.
   */
  programmePair(gender: Gender): Promise<ProgrammePair>;
  /**
   * 006:T009: a programme of `gender` its teacher offered (40 sessions of 45 minutes at 400 EGP,
   * 16,000 EGP), its assessment order paid at the world's 500 EGP and processed by the confirm step
   * (70 %, 25 %), so `programme.pay` can be taken; made on each call, since a payment's order makes
   * another checkout of the student wait.
   */
  offeredProgramme(gender: Gender): Promise<ProgrammePair>;
  /**
   * 006:T029 (B-FA, rule d): a programme of `gender` awaiting its offer (`AssessmentProgramme`), made
   * on each call and never cached: a claim is written once per assessment, so an attack that claims
   * keeps the programme it made.
   */
  assessmentProgramme(gender: Gender): Promise<AssessmentProgramme>;
  /**
   * 006:T041 (B-MW lane e1): a programme of `gender` in its first month (`SubscriptionPair`), made
   * on each call and never cached: a time request writes on it.
   */
  subscriptionPair(gender: Gender): Promise<SubscriptionPair>;
  /**
   * 006:T042 (B-MW lane e2): a recitation `SubscriptionPair` of `gender` whose next-month section
   * is open: its renewal switch on and its last session four days ahead (11:00 in Cairo, apart from
   * the slots), so a next-month request is sent before the cut-off. Made on each call.
   */
  nextMonthPair(gender: Gender): Promise<SubscriptionPair>;
  /**
   * T031 of specs/004-sessions: a new session of the pair of `gender`, a Teacher-No-Show over ten
   * days before, with its remedy `proposed`: offered an hour ago, its choice window open a week, its
   * proposal on a Sunday of its own years ahead, so booking it meets no other session. Each call a
   * new one, so an attack that books keeps no other attack's remedy from being open.
   */
  remedySession(gender: Gender): Promise<string>;
  /** T011: the video stand-in the sessions services ask, with its calls. */
  readonly video: RecordedVideo;
  /** T011 (K2): the account's gender changed in place, as the server's record after a correction. */
  setGender(userId: string, gender: Gender): Promise<void>;
  /**
   * R3 004:T095: a dispute or complaint closed by the world's administrator with its note, the
   * columns T034's and T060's closings write, for `decision-note.spec.ts`.
   */
  closeCase(
    disputeId: string,
    closing: {
      readonly status: 'resolved' | 'dismissed';
      readonly resolution?: 'upheld' | 're_marked' | 'enrollment_ended';
      readonly notes: string;
    },
  ): Promise<void>;
  /**
   * T038 of specs/004-sessions: `POST /uploads/chat` on the world's server, as the phone sends it:
   * the bearer, then the fields in order, then one file.
   */
  uploadChat(
    accessToken: string,
    fields: Readonly<Record<string, string>>,
    file: Buffer,
  ): Promise<Response>;
  /** T038: the chat's in-memory storage, each operation recorded. */
  readonly chatStorage: ReturnType<typeof storageStub>;
  /**
   * 006:T022 (B-P4 update 2; Q-i1 (a), the owner, 2026-11-25; SC-707): every line the world's
   * services logged, as the platform's logger writes it (redacted, JSON), from `debug` up, kept in
   * memory only, so the suite-level card-detail check reads them; nothing reaches stdout.
   */
  readonly logLines: readonly string[];
  /** T038: removes a spec's chat documents, their rows by id and their files by their exact keys. */
  discardChatDocuments(messageIds: readonly string[]): Promise<void>;
  /**
   * T006 of specs/005-certification: `teacher.ijazahRequests` as a bearer reaches it, over the
   * module's router mounted under `teacher.ijazahRequests` as `app.router.ts` mounts it (the
   * integration's line), on this world's services and caller kinds.
   */
  ijazahRequests(accessToken: string): Promise<IjazahRequestsCaller>;
  /**
   * T006 of specs/005-certification: the teacher's application marked approved, as an approved
   * teacher's is (a world teacher is seeded with none), so the teacher kind's `admits: 'approved'`
   * reads the session's standing as approved (`session.service.ts`, the teacher standing).
   */
  approveApplication(teacherId: string): Promise<void>;
  /**
   * 005:T009: `certificates` as a bearer reaches it, over the module's router mounted under
   * `certificates` as `app.router.ts` will mount it, on this world's services and caller kinds.
   */
  certificates(accessToken: string): Promise<CertificatesCaller>;
  /**
   * 005:T009: an ijazah of the pair's enrollment written as T007 to T010 would leave it: rendered,
   * then signed off (`signed`), not yet (`unsigned`), or signed off and revoked (`revoked`), by
   * the world's administrator; soft-deleted when the world closes (no DELETE on `ijazahs`).
   */
  issueIjazah(pair: SessionPair, state: IjazahState): Promise<string>;
  /** 005:T029: an unread notification of `userId`'s, already pushed, so no job sends it. */
  issueNotification(userId: string): Promise<string>;
  /** 005:T009: the certificates' in-memory storage, each signed link recorded. */
  readonly certificateStorage: ReturnType<typeof storageStub>;
  /**
   * 005:T011: `reports` as a bearer reaches it, over the module's router mounted under `reports` as
   * `app.router.ts` will mount it, on this world's services and caller kinds.
   */
  reports(accessToken: string): Promise<ReportsCaller>;
  /**
   * 005:T013: `genderFlags` as a bearer reaches it, over the module's router mounted under
   * `genderFlags` as `app.router.ts` will mount it, on this world's services and caller kinds.
   */
  genderFlags(accessToken: string): Promise<GenderFlagsCaller>;
}

/** 005:T013: `genderFlags.raise`, as a bearer calls it. */
export interface GenderFlagsCaller {
  readonly genderFlags: {
    raise(input: GenderFlagsRaiseInput): Promise<GenderFlagsRaiseOutput>;
  };
}

/** 005:T011: `reports.create`, as a bearer calls it. */
export interface ReportsCaller {
  readonly reports: {
    create(input: ReportsCreateInput): Promise<ReportsCreateOutput>;
  };
}

/** 005:T009: the states an ijazah of the world is written in. */
export type IjazahState = 'signed' | 'unsigned' | 'revoked';

/** 005:T009: the parties' certificates, as a bearer calls them. */
export interface CertificatesCaller {
  readonly certificates: {
    list(): Promise<CertificatesListOutput>;
    link(input: CertificatesLinkInput): Promise<CertificatesLinkOutput>;
  };
}

/** T006 of specs/005-certification: the ijazah request's procedures, as a bearer calls them. */
export interface IjazahRequestsCaller {
  readonly teacher: {
    readonly ijazahRequests: {
      preview(input: IjazahRequestsPreviewInput): Promise<IjazahRequestsPreviewOutput>;
      previewImage(input: IjazahRequestsPreviewInput): Promise<IjazahRequestsPreviewImageOutput>;
      send(input: IjazahRequestsSendInput): Promise<IjazahRequestsSendOutput>;
      get(input: IjazahRequestsGetInput): Promise<IjazahRequestsGetOutput>;
    };
  };
}

/** An account standing a case moves a teacher to (SRS §3.7.1, `002:T143`). */
export type AccountStatus = 'active' | 'suspended' | 'verification_required';

/** The rows of `checkoutRows`, each a row's id and its state, in id order. */
export interface CheckoutRows {
  readonly holds: readonly string[];
  readonly enrollments: readonly string[];
  readonly payments: readonly string[];
  readonly events: readonly string[];
  readonly idempotencyKeys: readonly string[];
}

interface Built extends DiscoverySurface {
  readonly database: Database;
  readonly server: Server;
  readonly created: {
    readonly users: string[];
    readonly subjects: string[];
    /** 005:T009: the ijazahs `issueIjazah` wrote, soft-deleted when the world closes. */
    readonly ijazahs: string[];
  };
}

let building: Promise<Built> | undefined;

/** The world and the real surface, built once per spec file on its first use. */
export function discoverySurface(): Promise<DiscoverySurface> {
  building ??= build();
  return building;
}

afterAll(async () => {
  if (building === undefined) return;
  const built = await building;
  const at = new Date();
  await built.database.user.updateMany({
    where: { id: { in: built.created.users }, deletedAt: null },
    data: { deletedAt: at },
  });
  await built.database.subject.updateMany({
    where: { id: { in: built.created.subjects } },
    data: { isActive: false },
  });
  // 005:T009: the application role holds no DELETE on `ijazahs`, so they are soft-deleted.
  await built.database.ijazah.updateMany({
    where: { id: { in: built.created.ijazahs }, deletedAt: null },
    data: { deletedAt: at },
  });
  await new Promise((resolve) => built.server.close(resolve));
  await closeDatabase(built.database);
});

async function build(): Promise<Built> {
  const database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: POOL_MAX,
    ...TIMEOUTS,
  });
  const created = { users: [] as string[], subjects: [] as string[], ijazahs: [] as string[] };
  // 006:T022 (B-P4 update 2; Q-i1 (a)): `logLines`, kept from `debug` up and written nowhere else.
  const logLines: string[] = [];
  const log = createLogger({
    level: 'debug',
    destination: {
      write: (line: string) => {
        logLines.push(line);
      },
    },
  });
  const encryptionKey = randomBytes(32).toString('base64');

  // The webhook is bound once the origin is known: the stand-in's port is built from it.
  let route: ReturnType<typeof createPaymentWebhookRoute> | undefined;
  // T038 of specs/004-sessions: the chat's upload route, bound once the services are.
  let chatUpload: ReturnType<typeof createChatUploadRoute> | undefined;
  const server = createServer((request, response) => {
    const url = request.url ?? '/';
    if (chatUpload !== undefined && url === CHAT_UPLOAD_PATH) {
      request.url = '/';
      chatUpload(request, response);
      return;
    }
    if (
      route === undefined ||
      (url !== PAYMENT_WEBHOOK_PATH && !url.startsWith(`${PAYMENT_WEBHOOK_PATH}/`))
    ) {
      response.statusCode = 404;
      response.end();
      return;
    }
    request.url = url.slice(PAYMENT_WEBHOOK_PATH.length) || '/';
    route(request, response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  const config: PaymentConfig = {
    PAYMENT_GATEWAY: 'fake',
    PAYMENT_MODE: 'test',
    ENCRYPTION_KEY: encryptionKey,
    API_PUBLIC_ORIGIN: origin,
  };
  const payment = createPaymentPort(config);
  route = createPaymentWebhookRoute({
    notices: NO_PUSH,
    database,
    payment,
    log,
    maxBodyBytes: MAX_BODY_BYTES,
    // Only recipient events are delivered here; a paid order event would be T038's.
    confirmations: { enqueue: () => Promise.reject(new Error('discovery world: not reached')) },
  });
  const stand: GatewayStandIn = gatewayStandIn({ origin, config, payment });

  // The recipient reference the port answered each registration, so the case can verify it.
  const recipients = new Map<string, string>();
  const unreachable = () => Promise.reject(new Error('discovery world: not reached'));
  const identityBase = { database, settings, encryptionKey };
  const cipher = new ColumnCipher(encryptionKey);
  const idempotency = new IdempotencyService<Transaction>({
    store: new IdempotencyRepository(database),
    settings,
  });
  // The one registry of an account's end, booking's T041 subscriber bound as `main.ts` binds it.
  const consequences = new AccountConsequences();
  consequences.subscribe(
    terminationSubscriber({
      orders: orderStandingsOf,
      // 006:T022 (B-P4 update 2): the world's one logger, so its lines are read too.
      log,
    }),
  );
  const identity: IdentityServices = {
    ...createIdentityServices({
      ...identityBase,
      cipher,
      marks: new MemorySingleUseMarks(() => new Date()),
      signIn: {
        verifyIdentityToken: unreachable,
        exchangeAuthorization: unreachable,
        revoke: unreachable,
      },
      email: { deliver: async () => undefined },
      storage,
      // 006:T022 (B-P4 update 2): the world's one logger.
      log,
      payment: {
        async registerPayoutRecipient(teacherUserId, details) {
          const recipientRef = await payment.registerPayoutRecipient(teacherUserId, details);
          recipients.set(teacherUserId, recipientRef);
          return recipientRef;
        },
      },
      idempotency,
      consequences,
      report: () => undefined,
      // T080 of specs/004-sessions (rule d): booking's count bound as `main.ts` binds it.
      // 005:T031 (rule d, as Q-D6 (a) keeps `termination.spec.ts`): `checkout-standing.spec.ts`
      // deletes a teacher over an enrollment awaiting payment to prove what the buyer reads after
      // it, so an administrator's `live` and the two counts answer none here; the refusals are
      // `tests/db-integrity/teacher-deletion.spec.ts`'.
      ongoingEnrollments: { ...createOngoingEnrollments({ settings }), live: async () => false },
      openIjazahRequests: { count: async () => 0 },
      openCases: { count: async () => 0 },
    }),
    // T004 of specs/005-certification (rule d): the certificate name, its port a no-op as `main.ts`
    // binds it until T006.
    certificateName: createCertificateNameService({
      idempotency,
      // 006:T022 (B-P4 update 2): the world's one logger.
      log,
      awaitingNameRelease: { release: async () => undefined },
    }),
  };
  // T043: the suspension as the panel's admin services build it, on the same registry (FR-165).
  const standing = new StandingService({
    store: standingStoreOver(database),
    consequences,
    revokeSubjects,
    // Read by a reinstatement only (T113), which no case here makes.
    hasOpenIdentityRequest: async () => false,
  });

  // As `main.ts` binds them (T025, T026, T027): catalog's discovery through catalog's entry, each
  // call in a read transaction of its own, composed by booking with the nearest free slots.
  const catalog = createDiscoveryCatalog(settings, storage, WORLD_PRICING);
  const reads = transactionsOver(database);
  const video = recordedVideo(encryptionKey);
  // T038: the chat's documents and their links, in memory.
  const chatStorage = storageStub();
  // T006 of specs/005-certification (rule d): the ijazah request over its own in-memory storage,
  // the enrollment reads' port bound to it, as `main.ts` binds them.
  const certification = createIjazahRequestService({
    database,
    // No world teacher holds a signature, so nothing is ever read or put.
    storage: {
      read: () => Promise.reject(new Error('no signature in this world')),
      put: () => Promise.reject(new Error('no signature in this world')),
      remove: async () => undefined,
    },
    idempotency,
    log,
    // 005:T032 (rule d): no world ijazah is re-frozen, so nothing is enqueued.
    renders: { enqueue: () => Promise.reject(new Error('no ijazah in this world')) },
  });
  // 005:T036: the request's picture. No world request passes its checks, so nothing is queued.
  const certificatePreviews = createCertificatePreviewService({
    requests: certification,
    previews: new MemoryCertificatePreviews(),
    queue: { enqueue: () => Promise.reject(new Error('no preview is drawn in this world')) },
    log,
  });
  // 005:T009 (rule d): the parties' certificates over their own in-memory storage.
  const certificateStorage = storageStub();
  const certificates = createCertificatesService({
    database,
    storage: certificateStorage,
    settings,
    log,
  });
  const services: AppServices = {
    settings,
    publicConfig: { supportEmail: 'support@ijazah.invalid' },
    subjects: { listActive: unreachable },
    identity,
    verification: unusedVerificationServices,
    catalog: unusedCatalogServices,
    teacherProfile: unusedTeacherProfileServices,
    discovery: createDiscoveryServices({
      catalog: {
        // 006:T059 (rule d): priced for the reader, as `main.ts` passes it.
        browse: (requester, input, reader) =>
          reads.run((tx) => catalog.browse(tx, requester, input, reader)),
        filters: (requester, input) => reads.run((tx) => catalog.filters(tx, requester, input)),
        teacher: (requester, input, reader) =>
          reads.run((tx) => catalog.teacher(tx, requester, input, reader)),
      },
      database,
      settings,
    }),
    // As `main.ts` binds it (T032): the booking sheet's slots over the owners' entries.
    booking: createBookingServices({
      database,
      settings,
      ijazahRequests: {
        of: (tx, enrollmentIds) => certification.of(tx, enrollmentIds),
        awaitingName: (tx, studentUserId) => certification.awaitingName(tx, studentUserId),
      },
      // 006:T007: `programme.offer`, keyed, its amounts payments', as `main.ts` binds it.
      idempotency,
      log,
      programmeAmounts: programmeOfferAmountsOf,
      // 006:T018: `programme.get`'s payments reads, as `main.ts` binds them (test mode).
      programmeReads: {
        payee: createProgrammePayee({ paymentMode: 'test', cipher }),
        monthOrders: programmeMonthOrdersOf,
        cardOf: programmeCardOf,
        assessmentPaidOf,
      },
    }),
    // 006:T026 (B-FA): `booking.assessment`, as `main.ts` binds it: keyed, session 1 sessions',
    // Pay's check payments'; no gateway handed in.
    freeAssessment: createFreeAssessmentServices({
      database,
      idempotency,
      settings,
      log,
      generate: (tx, schedule, confirmedAt, leadHours) =>
        generateForEnrollment(tx, schedule, confirmedAt, leadHours, {
          count: 1,
          firstSequenceNumber: 1,
        }),
      programmeOrders: payableProgrammeOrderAmong,
    }),
    // 006:T028 (B-FA): `booking.programme.bookAgain`, as `main.ts` binds it.
    bookAgain: createBookAgainServices({
      database,
      idempotency,
      settings,
      log,
      programmeOrders: payableProgrammeOrderAmong,
    }),
    // As `main.ts` binds it (T036): the checkout over the stand-in gateway, keyed in two steps.
    checkout: createCheckoutServices({
      notices: NO_PUSH,
      database,
      settings,
      idempotency,
      payment,
      cipher,
      gateway: 'fake',
      // 006:T016 (rule d): the payment mode the payee read is bound over.
      paymentMode: 'test',
    }),
    // As `main.ts` binds it (T011 of specs/004-sessions): over the video port and booking's side.
    sessions: createSessionsServices({
      notifications: NO_PUSH,
      transactions: reads,
      settings,
      video,
      enrollmentSide: createEnrollmentSide({ settings }),
      store: sessionsStore,
      // T021: `sessions.cancellation.request` keyed as `main.ts` keys it; T026: `sessions.dispute.raise`
      // run in its transaction.
      idempotency,
    }),
    // As `main.ts` binds it (T037 of specs/004-sessions): over booking's side, `chat.send` keyed.
    chat: createChatServices({
      transactions: reads,
      idempotency,
      settings,
      enrollments: createEnrollmentSide({ settings }),
      // T038: `chat.attachmentLink`'s signed links.
      storage: chatStorage,
    }),
    // T006 of specs/005-certification (rule d).
    certification: { ijazahRequests: certification, certificates, certificatePreviews },
    // 005:T011 (Q-X1): `reports.create` over the `Pairings` bodies, as `main.ts` will bind them
    // (`AppServices.moderation` is the integration's line in `context.ts`).
    moderation: {
      reports: createUserReports({
        idempotency,
        pairings: { partyOfSession, partyOfEnrollment, paired },
        settings,
      }),
      // 005:T013 (rule d): `genderFlags.raise` over `Pairings.paired`, as `main.ts` will bind it.
      genderFlags: createGenderFlags({ idempotency, pairings: { paired }, settings }),
    },
    // 005:T029: the notification centre, as `main.ts` binds it.
    notifications: createNotificationCentre({
      database,
      settings,
      timezoneOf: accountTimezone,
      // 002:T248: its rows' names and times.
      detailsOf: createNotificationDetails({ settings }).detailsOf,
    }),
  };
  const rateLimiter = new RateLimiter({
    settings,
    counter: { hit: async () => 1 },
    subjectKey: Buffer.alloc(32, 1),
  });
  const resolve = resolveUserSession(identityBase);
  // As `main.ts` mounts it (T038 of specs/004-sessions): over the identity resolver and the guard.
  chatUpload = createChatUploadRoute({
    sessions: resolve,
    guard: { settings, rateLimiter },
    log,
    storage: chatStorage,
    transactions: reads,
    enrollments: createEnrollmentSide({ settings }),
    // T086 of specs/004-sessions (rule d): the image line, as `main.ts` hands it.
    turns: new PhotoTurns({ atOnce: 1, waitMs: 5000, waitingMax: 10 }),
    idempotency,
  });
  const bearing = async (accessToken: string): Promise<AppCaller> =>
    callerFactory(
      createAppContext({
        session: await resolve(accessToken),
        log,
        rateLimiter,
        clientAddress: SPEC_CLIENT,
        services,
      }),
    );

  const registerReplacement = async (teacherId: string): Promise<string> => {
    await identity.payout.register(teacherId, {
      details: { holderName: 'Adversarial', method: 'bank_account', accountNumber: 'EG0028T028' },
      idempotencyKey: randomUUID(),
    });
    const recipientRef = recipients.get(teacherId);
    if (recipientRef === undefined) throw new Error('the payout port was not asked to register');
    return recipientRef;
  };

  const prefix = randomUUID().slice(0, 8);
  const seeder = new Seeder(database, created, registerReplacement, prefix);
  const [admin, shared] = await Promise.all([
    seeder.admin(),
    seeder.subject({
      nameAr: SUBJECT_VARIANT,
      nameEn: SUBJECT_ENGLISH,
    }),
  ]);
  const teachers: SeededTeacher[] = [];
  for (const gender of GENDERS) {
    for (const role of VISIBLE_ROLES) {
      teachers.push(await seeder.teacher({ gender, state: role, shared, admin }));
    }
    for (const state of EXCLUDED_STATES) {
      teachers.push(await seeder.teacher({ gender, state, shared, admin }));
    }
  }

  const signedIn = async (userId: string, email: string): Promise<SessionParty> => {
    const { accessToken } = await identity.emailAuth.signIn(email, PASSWORD);
    const session = await resolve(accessToken);
    if (session === null) throw new Error('the issued token did not resolve');
    return {
      userId,
      accessToken,
      sessionId: session.sessionId,
      caller: await bearing(accessToken),
    };
  };
  const pairs = new Map<Gender, Promise<SessionPair>>();
  // 004:T090 (R3): `movePair`'s.
  const movePairs = new Map<Gender, Promise<SessionPair>>();
  // T031: `remedySession`'s calls, one after the other.
  let remedies: Promise<unknown> = Promise.resolve();
  const makePair = async (gender: Gender): Promise<SessionPair> => {
    const { userId: studentId, email: studentEmail } = await seeder.student(
      gender,
      `${prefix} طالب`,
    );
    const subject = await seeder.subject();
    const teacher = await seeder.teacher({
      gender,
      state: 'plainName',
      shared: subject,
      admin,
      sharedRiwaya: `رواية ${randomUUID()}`,
    });
    // A world teacher has no password; one is set so the pair's teacher signs in (as `deleteAccount`).
    const { email: teacherEmail } = await database.user.update({
      where: { id: teacher.id },
      data: { passwordHash: await hashPassword(PASSWORD) },
      select: { email: true },
    });
    if (teacherEmail === null) throw new Error('a world teacher without an address');
    const [packageId] = teacher.packageIds;
    if (packageId === undefined) throw new Error('a world teacher without a package');
    const now = new Date();
    const { id: enrollmentId } = await database.enrollment.create({
      data: {
        studentUserId: studentId,
        teacherUserId: teacher.id,
        packageId,
        slotId: teacher.slotId,
        snapshotPricePiasters: BigInt(100_000),
        snapshotSessionCount: 4,
        snapshotDurationMinutes: SESSION_MINUTES,
        snapshotSubjectId: subject.id,
        snapshotSlotTimezone: 'Africa/Cairo',
        snapshotTrack: 'recitation',
        status: 'confirmed',
        confirmedAt: now,
        purchasedAt: now,
        quotedFirstSessionLocalDate: new Date('2026-12-03T00:00:00Z'),
      },
      select: { id: true },
    });
    const session = async (sequenceNumber: number, startsInMinutes: number): Promise<string> => {
      const startsAt = new Date(addMinutes(now, startsInMinutes));
      const { id } = await database.session.create({
        data: {
          enrollmentId,
          teacherUserId: teacher.id,
          studentUserId: studentId,
          sequenceNumber,
          // The local fields as the schedule's text; the join reads the instants (R-TIME-1).
          scheduledDateLocal: new Date('2026-12-03T00:00:00Z'),
          scheduledStartTimeLocal: SLOT_START,
          timezone: 'Africa/Cairo',
          scheduledStartAt: startsAt,
          scheduledEndAt: new Date(addMinutes(startsAt, SESSION_MINUTES)),
          status: 'scheduled',
        },
        select: { id: true },
      });
      return id;
    };
    const sessions = {
      past: await session(1, PAST_SESSION_STARTS_IN_MINUTES),
      open: await session(2, OPEN_SESSION_STARTS_IN_MINUTES),
      later: await session(3, LATER_SESSION_STARTS_IN_MINUTES),
      ended: await session(4, ENDED_SESSION_STARTS_IN_MINUTES),
    };
    return {
      enrollmentId,
      sessions,
      student: await signedIn(studentId, studentEmail),
      teacher: await signedIn(teacher.id, teacherEmail),
    };
  };

  // 006:T007: `ProgrammePair`, each call a new one.
  const makeProgramme = async (gender: Gender): Promise<ProgrammePair> => {
    const { userId: studentId, email: studentEmail } = await seeder.student(
      gender,
      `${prefix} طالب برنامج`,
    );
    const subject = await seeder.subject();
    const teacher = await seeder.teacher({
      gender,
      state: 'plainName',
      shared: subject,
      admin,
      sharedRiwaya: `رواية ${randomUUID()}`,
    });
    const { email: teacherEmail } = await database.user.update({
      where: { id: teacher.id },
      data: { passwordHash: await hashPassword(PASSWORD) },
      select: { email: true },
    });
    if (teacherEmail === null) throw new Error('a world teacher without an address');
    await database.teacherProfile.update({
      where: { userId: teacher.id },
      data: { applicationStatus: 'approved' },
      select: { id: true },
    });
    const now = new Date();
    const { id: enrollmentId } = await database.enrollment.create({
      data: {
        studentUserId: studentId,
        teacherUserId: teacher.id,
        packageId: teacher.programmePackageId,
        slotId: teacher.slotId,
        snapshotPricePiasters: BigInt(WORLD_ASSESSMENT_PRICE),
        snapshotSessionCount: 1,
        snapshotDurationMinutes: 30,
        snapshotSubjectId: subject.id,
        snapshotSlotTimezone: 'Africa/Cairo',
        snapshotTrack: 'ijazah_track',
        status: 'confirmed',
        confirmedAt: now,
        purchasedAt: now,
        quotedFirstSessionLocalDate: new Date('2026-12-03T00:00:00Z'),
      },
      select: { id: true },
    });
    await database.programme.create({
      data: {
        enrollmentId,
        state: 'awaiting_offer',
        // 006:T024 (rule d): the track and the rates every programme carries.
        track: 'ijazah_track',
        teacherSharePercent: 70,
        assessmentTeacherPercent: 70,
        halfReleasePercent: 25,
      },
    });
    // B-FA lane x (rule d): its assessment order as the confirm step leaves it (paid, its marker
    // set), by SQL (the amount column is named only in payments, R-MONEY-6), as a paid programme has
    // it. It was `makeOfferedProgramme`'s before.
    await database.$executeRaw`
      INSERT INTO payments (enrollment_id, gateway, gateway_order_id, gross_piasters, currency,
                            status, expires_at, updated_at, kind, confirmed_at,
                            teacher_share_rate_percent, teacher_share_piasters,
                            half_release_rate_percent)
      VALUES (${enrollmentId}::uuid, 'fake', ${`world-assessment-${randomUUID()}`},
              ${WORLD_ASSESSMENT_PRICE}, 'EGP', 'paid'::payment_status, now(), now(),
              'assessment'::order_kind, now(), 70, 35000, 25)`;
    // Session 1, the assessment, `done`: it ended an hour ago, so the offer's 24 hours are open.
    const startsAt = new Date(addMinutes(now, -90));
    await database.session.create({
      data: {
        enrollmentId,
        teacherUserId: teacher.id,
        studentUserId: studentId,
        sequenceNumber: 1,
        scheduledDateLocal: new Date('2026-12-03T00:00:00Z'),
        scheduledStartTimeLocal: SLOT_START,
        timezone: 'Africa/Cairo',
        scheduledStartAt: startsAt,
        scheduledEndAt: new Date(addMinutes(startsAt, 30)),
        status: 'done',
      },
    });
    return {
      enrollmentId,
      student: await signedIn(studentId, studentEmail),
      teacher: await signedIn(teacher.id, teacherEmail),
    };
  };

  // 006:T041 (B-MW lane e1): `SubscriptionPair`, each call a new one, over `makeProgramme`'s.
  const makeSubscription = async (gender: Gender): Promise<SubscriptionPair> => {
    const pair = await makeProgramme(gender);
    const { enrollmentId } = pair;
    const { teacherUserId, studentUserId, slotId } = await database.enrollment.update({
      where: { id: enrollmentId },
      data: { snapshotSessionCount: 9, snapshotDurationMinutes: 60 },
      select: { teacherUserId: true, studentUserId: true, slotId: true },
    });
    await database.programme.update({
      where: { enrollmentId },
      data: { state: 'active', offeredAt: new Date(), monthCount: 2, monthsPaid: 1 },
      select: { state: true },
    });
    await database.enrollmentSlot.create({
      data: { enrollmentId, slotId, dayOfWeek: SLOT_DAY, position: 1 },
      select: { id: true },
    });
    const slot = async (dayOfWeek: number) =>
      (
        await database.availabilitySlot.create({
          data: {
            teacherUserId,
            dayOfWeek,
            startTimeLocal: SLOT_START,
            durationMinutes: 60,
            timezone: 'Africa/Cairo',
            isActive: true,
          },
          select: { id: true },
        })
      ).id;
    const [proposedSlotId, otherSlotId] = [await slot(0), await slot(6)];
    // The first Thursday three days or more ahead: every session after the swap's 24 hours.
    const first = new Date(addDays(new Date(), 3));
    const month = resolveOccurrences(
      {
        dayOfWeek: SLOT_DAY,
        startTimeLocal: '09:00:00',
        durationMinutes: 60,
        timezone: 'Africa/Cairo',
      },
      { fromLocalDate: first.toISOString().slice(0, 10), count: 4 },
    );
    await database.session.createMany({
      data: month.map((occurrence, index) => ({
        enrollmentId,
        teacherUserId,
        studentUserId,
        sequenceNumber: index + 2,
        programmeMonth: 1,
        scheduledDateLocal: dateColumnOf(occurrence.requestedLocalDate),
        scheduledStartTimeLocal: SLOT_START,
        timezone: 'Africa/Cairo',
        scheduledStartAt: new Date(occurrence.startsAt),
        scheduledEndAt: new Date(occurrence.endsAt),
        status: 'scheduled' as const,
      })),
    });
    return { ...pair, replacedSlotId: slotId, proposedSlotId, otherSlotId };
  };

  // 006:T042 (B-MW lane e2): `nextMonthPair` over `makeSubscription`'s: a recitation programme
  // whose month ends four days ahead, its weekly sessions moved to end there.
  const makeNextMonth = async (gender: Gender): Promise<SubscriptionPair> => {
    const pair = await makeSubscription(gender);
    const { enrollmentId } = pair;
    // One statement: the programme's track follows the enrollment's by a cascading key, and its
    // checks refuse a recitation row with a half rate or a month count, so both move at once.
    await database.$executeRaw`
      WITH moved AS (
        UPDATE enrollments SET snapshot_track = 'recitation'::package_track
        WHERE id = ${enrollmentId}::uuid RETURNING id)
      UPDATE programmes SET track = 'recitation'::package_track, half_release_percent = NULL,
                            payment_plan = NULL, month_count = NULL, months_paid = 0,
                            renewal_enabled = true
      WHERE enrollment_id = (SELECT id FROM moved)`;
    const zone = 'Africa/Cairo';
    const last = localDateIn(new Date(addDays(new Date(), 4)), zone);
    const lastDay = dayOfWeekOfDate(last);
    const weeks = resolveOccurrences(
      { dayOfWeek: lastDay, startTimeLocal: '11:00:00', durationMinutes: 60, timezone: zone },
      { fromLocalDate: localDateIn(new Date(addDays(new Date(), -17)), zone), count: 4 },
    );
    // The month's four (sequence 2 on); session 1 is the assessment, already held.
    const sessions = await database.session.findMany({
      where: { enrollmentId, sequenceNumber: { gte: 2 } },
      orderBy: { sequenceNumber: 'asc' },
      select: { id: true },
    });
    for (const [index, { id }] of sessions.entries()) {
      const occurrence = weeks[index];
      if (occurrence === undefined) continue;
      await database.session.update({
        where: { id },
        data: {
          scheduledDateLocal: dateColumnOf(occurrence.requestedLocalDate),
          scheduledStartTimeLocal: new Date('1970-01-01T11:00:00Z'),
          scheduledStartAt: new Date(occurrence.startsAt),
          scheduledEndAt: new Date(occurrence.endsAt),
        },
        select: { id: true },
      });
    }
    return pair;
  };

  // 006:T009: `offeredProgramme`, each call a new one: offered through the real procedure; its
  // assessment order is `makeProgramme`'s since B-FA lane x (rule d).
  const makeOfferedProgramme = async (gender: Gender): Promise<ProgrammePair> => {
    const pair = await makeProgramme(gender);
    await pair.teacher.caller.programme.offer({
      enrollmentId: pair.enrollmentId,
      assessmentNotes: 'يحفظ جزء عم',
      durationMinutes: 45,
      sessionCount: 40,
      idempotencyKey: randomUUID(),
    });
    return pair;
  };

  const students = new Map<Gender, Student>();
  const egyptStudents = new Map<Gender, Promise<Student>>();
  const pending = new Map<Gender, Promise<{ enrollmentId: string; holdId: string }>>();
  for (const gender of GENDERS) {
    const { userId, email } = await seeder.student(gender);
    const { accessToken } = await identity.emailAuth.signIn(email, PASSWORD);
    const session = await resolve(accessToken);
    if (session === null) throw new Error('the issued token did not resolve');
    students.set(gender, {
      userId,
      accessToken,
      sessionId: session.sessionId,
      caller: await bearing(accessToken),
    });
  }

  return {
    database,
    server,
    created,
    world: { prefix, shared, teachers },
    // 006:T022 (B-P4 update 2; Q-i1 (a)).
    logLines,
    student(gender) {
      const student = students.get(gender);
      if (student === undefined) throw new Error(`no ${gender} student`);
      return student;
    },
    egyptStudent(gender) {
      const known = egyptStudents.get(gender);
      if (known !== undefined) return known;
      const made = (async (): Promise<Student> => {
        const { userId, email } = await seeder.student(gender);
        EGYPT_READERS.add(userId);
        const { accessToken } = await identity.emailAuth.signIn(email, PASSWORD);
        const session = await resolve(accessToken);
        if (session === null) throw new Error('the issued token did not resolve');
        return {
          userId,
          accessToken,
          sessionId: session.sessionId,
          caller: await bearing(accessToken),
        };
      })();
      egyptStudents.set(gender, made);
      return made;
    },
    bearing,
    async loneTeacher(gender) {
      const subject = await seeder.subject();
      const teacher = await seeder.teacher({
        gender,
        state: 'plainName',
        shared: subject,
        admin,
        sharedRiwaya: `رواية ${randomUUID()}`,
      });
      return { teacher, subject };
    },
    async replacePayout(teacherId) {
      const recipientRef = await registerReplacement(teacherId);
      return { verify: () => stand.deliver(stand.recipientVerified(recipientRef)) };
    },
    async endHolds(gender) {
      const student = students.get(gender);
      if (student === undefined) throw new Error(`no ${gender} student`);
      await database.slotHold.updateMany({
        where: { studentUserId: student.userId, releasedAt: null, enrollmentId: null },
        data: { releasedAt: new Date() },
      });
    },
    pendingEnrollment(gender) {
      const made = pending.get(gender);
      if (made !== undefined) return made;
      const making = (async () => {
        const student = students.get(gender);
        if (student === undefined) throw new Error(`no ${gender} student`);
        const subject = await seeder.subject();
        const teacher = await seeder.teacher({
          gender,
          state: 'plainName',
          shared: subject,
          admin,
          sharedRiwaya: `رواية ${randomUUID()}`,
        });
        const [packageId] = teacher.packageIds;
        if (packageId === undefined) throw new Error('a world teacher without a package');
        await database.slotHold.updateMany({
          where: { studentUserId: student.userId, releasedAt: null, enrollmentId: null },
          data: { releasedAt: new Date() },
        });
        return database.$transaction(async (tx) => {
          const { id: enrollmentId } = await tx.enrollment.create({
            data: {
              studentUserId: student.userId,
              teacherUserId: teacher.id,
              packageId,
              slotId: teacher.slotId,
              snapshotPricePiasters: BigInt(100_000),
              snapshotSessionCount: 4,
              snapshotDurationMinutes: 60,
              snapshotSubjectId: subject.id,
              snapshotSlotTimezone: 'Africa/Cairo',
              snapshotTrack: 'recitation',
              status: 'pending_payment',
              purchasedAt: new Date(),
              quotedFirstSessionLocalDate: new Date('2026-12-03T00:00:00Z'),
            },
            select: { id: true },
          });
          const { id: holdId } = await tx.slotHold.create({
            data: {
              slotId: teacher.slotId,
              studentUserId: student.userId,
              packageId,
              sessionCount: 4,
              enrollmentId,
              // The checkout's ten minutes and the grace's five, from now (FR-BOOK-9).
              expiresAt: new Date(addMinutes(new Date(), HOLD_MINUTES)),
            },
            select: { id: true },
          });
          return { enrollmentId, holdId };
        });
      })();
      pending.set(gender, making);
      return making;
    },
    async checkoutRows(gender, slotIds) {
      const student = students.get(gender);
      if (student === undefined) throw new Error(`no ${gender} student`);
      const byId = { orderBy: { id: 'asc' as const } };
      const [holds, enrollments, keys] = await Promise.all([
        database.slotHold.findMany({
          where: { OR: [{ studentUserId: student.userId }, { slotId: { in: [...slotIds] } }] },
          select: { id: true, releasedAt: true, enrollmentId: true },
          ...byId,
        }),
        database.enrollment.findMany({
          where: { studentUserId: student.userId },
          select: { id: true, status: true, cancellationReason: true },
          ...byId,
        }),
        database.idempotencyKey.findMany({
          where: { actorId: student.userId },
          select: { id: true },
          ...byId,
        }),
      ]);
      const enrollmentIds = enrollments.map(({ id }) => id);
      const [payments, events] = await Promise.all([
        database.payment.findMany({
          where: { enrollmentId: { in: enrollmentIds } },
          select: { id: true, status: true },
          ...byId,
        }),
        database.enrollmentEvent.findMany({
          where: { enrollmentId: { in: enrollmentIds } },
          select: { id: true },
          ...byId,
        }),
      ]);
      return {
        holds: holds.map(
          (row) =>
            `${row.id} ${row.releasedAt?.toISOString() ?? 'active'} ${row.enrollmentId ?? '-'}`,
        ),
        enrollments: enrollments.map(
          (row) => `${row.id} ${row.status} ${row.cancellationReason ?? '-'}`,
        ),
        payments: payments.map((row) => `${row.id} ${row.status}`),
        events: events.map(({ id }) => id),
        idempotencyKeys: keys.map(({ id }) => id),
      };
    },
    async setAccountStatus(teacherId, status) {
      await database.user.update({ where: { id: teacherId }, data: { accountStatus: status } });
    },
    async deleteAccount(teacherId) {
      // T081 of specs/004-sessions: as the administrator kind runs `users.delete`, on its
      // transaction with its request's list bound, flushed after the commit.
      const live = new RequestLive(unboundBus, { warn: () => undefined });
      await database.$transaction(async (tx) => {
        const unbind = bindToTransaction(tx, live);
        try {
          await identity.deletion.deleteByAdministrator(tx, admin, {
            targetUserId: teacherId,
            reason: 'طلب صاحب الحساب الحذف عبر الدعم',
            idempotencyKey: randomUUID(),
          });
        } finally {
          unbind();
        }
      });
      live.flush();
    },
    async suspend(teacherId) {
      await database.$transaction((tx) => standing.suspend(tx, admin, teacherId));
    },
    freshSessionPair: (gender) => makePair(gender),
    programmePair: (gender) => makeProgramme(gender),
    // 006:T009.
    offeredProgramme: (gender) => makeOfferedProgramme(gender),
    // 006:T041 (B-MW lane e1).
    subscriptionPair: (gender) => makeSubscription(gender),
    nextMonthPair: (gender) => makeNextMonth(gender),
    // 006:T029 (B-FA, rule d): the programme pair and its session 1, read back by its number.
    async assessmentProgramme(gender) {
      const pair = await makeProgramme(gender);
      const { id } = await database.session.findFirstOrThrow({
        where: { enrollmentId: pair.enrollmentId, sequenceNumber: 1 },
        select: { id: true },
      });
      return { ...pair, assessmentSessionId: id };
    },
    sessionPair(gender) {
      const made = pairs.get(gender);
      if (made !== undefined) return made;
      const making = makePair(gender);
      pairs.set(gender, making);
      return making;
    },
    // 004:T090 (R3).
    movePair(gender) {
      const made = movePairs.get(gender);
      if (made !== undefined) return made;
      const making = makePair(gender).then(async (pair) => {
        for (let dayOfWeek = 0; dayOfWeek < 7; dayOfWeek += 1) {
          await database.makeupTime.create({
            data: {
              teacherUserId: pair.teacher.userId,
              dayOfWeek,
              startTimeLocal: MAKEUP_TIME_START,
              durationMinutes: SESSION_MINUTES,
              timezone: 'Africa/Cairo',
            },
          });
        }
        return pair;
      });
      movePairs.set(gender, making);
      return making;
    },
    remedySession(gender) {
      // One at a time, so two calls never draw the same sequence number.
      const making = remedies.then(async () => {
        let pairMaking = pairs.get(gender);
        if (pairMaking === undefined) {
          pairMaking = makePair(gender);
          pairs.set(gender, pairMaking);
        }
        const pair = await pairMaking;
        const { _max } = await database.session.aggregate({
          where: { enrollmentId: pair.enrollmentId },
          _max: { sequenceNumber: true },
        });
        const sequenceNumber = (_max.sequenceNumber ?? 0) + 1;
        const now = new Date();
        const startsAt = new Date(addMinutes(now, -(14_400 + 120 * sequenceNumber)));
        const { id: sessionId } = await database.session.create({
          data: {
            enrollmentId: pair.enrollmentId,
            teacherUserId: pair.teacher.userId,
            studentUserId: pair.student.userId,
            sequenceNumber,
            scheduledDateLocal: new Date('2026-12-03T00:00:00Z'),
            scheduledStartTimeLocal: SLOT_START,
            timezone: 'Africa/Cairo',
            scheduledStartAt: startsAt,
            scheduledEndAt: new Date(addMinutes(startsAt, SESSION_MINUTES)),
            status: 'teacher_no_show',
          },
          select: { id: true },
        });
        await database.sessionRemedy.create({
          data: {
            sessionId,
            kind: 'makeup',
            status: 'proposed',
            offeredAt: new Date(addMinutes(now, -60)),
            choiceClosesAt: new Date(addDays(now, 7)),
            snapshotAnswerWindowHours: 72,
            snapshotFirstSessionLeadHours: 24,
            proposedDate: new Date(addDays(new Date('2040-01-01T00:00:00Z'), 7 * sequenceNumber)),
          },
        });
        return sessionId;
      });
      remedies = making.catch(() => undefined);
      return making;
    },
    video,
    async setGender(userId, gender) {
      await database.user.update({ where: { id: userId }, data: { gender } });
    },
    async closeCase(disputeId, { status, resolution, notes }) {
      await database.dispute.update({
        where: { id: disputeId },
        data: {
          status,
          resolution: resolution ?? null,
          resolutionNotes: notes,
          resolvedByAdminId: admin,
          resolvedAt: new Date(),
        },
      });
    },
    uploadChat(accessToken, fields, file) {
      const payload = multipart([
        ...Object.entries(fields).map(([name, value]) => ({ name, value })),
        { name: 'file', filename: 'upload.bin', type: 'application/octet-stream', bytes: file },
      ]);
      return fetch(`${origin}${CHAT_UPLOAD_PATH}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${accessToken}`, 'content-type': payload.contentType },
        body: new Uint8Array(payload.body),
      });
    },
    chatStorage,
    async approveApplication(teacherId) {
      await database.teacherProfile.update({
        where: { userId: teacherId },
        data: { applicationStatus: 'approved' },
        select: { id: true },
      });
    },
    // T006 of specs/005-certification: the module's router on this world's context.
    ijazahRequests: async (accessToken) =>
      ijazahRequestsCallerFactory(
        createAppContext({
          session: await resolve(accessToken),
          log,
          rateLimiter,
          clientAddress: SPEC_CLIENT,
          services,
        }),
      ),
    // 005:T009: the module's router on this world's context.
    certificates: async (accessToken) =>
      certificatesCallerFactory(
        createAppContext({
          session: await resolve(accessToken),
          log,
          rateLimiter,
          clientAddress: SPEC_CLIENT,
          services,
        }),
      ),
    certificateStorage,
    // 005:T011: the module's router on this world's context.
    reports: async (accessToken) =>
      reportsCallerFactory(
        createAppContext({
          session: await resolve(accessToken),
          log,
          rateLimiter,
          clientAddress: SPEC_CLIENT,
          services,
        }),
      ),
    // 005:T013: the module's router on this world's context.
    genderFlags: async (accessToken) =>
      genderFlagsCallerFactory(
        createAppContext({
          session: await resolve(accessToken),
          log,
          rateLimiter,
          clientAddress: SPEC_CLIENT,
          services,
        }),
      ),
    async issueNotification(userId) {
      const { id } = await database.notification.create({
        data: {
          userId,
          type: 'session_reminder',
          titleKey: 'notifications.push.session_reminder.title',
          bodyKey: 'notifications.push.session_reminder.body',
          payload: {},
          pushedAt: new Date(),
        },
        select: { id: true },
      });
      return id;
    },
    async issueIjazah(pair, state) {
      const enrollment = await database.enrollment.findUniqueOrThrow({
        where: { id: pair.enrollmentId },
        select: { snapshotSubjectId: true },
      });
      const at = new Date();
      const { id } = await database.ijazah.create({
        data: {
          certificateNumber: `adversarial-${randomUUID()}`,
          enrollmentId: pair.enrollmentId,
          studentUserId: pair.student.userId,
          teacherUserId: pair.teacher.userId,
          subjectId: enrollment.snapshotSubjectId,
          mode: 'generated',
          language: 'ar',
          chainSnapshot: [['محمد ﷺ'], ['المجيز']],
          certificateStorageKey: `certificates/${randomUUID()}/0.pdf`,
          paperCopyIntended: false,
          verificationTokenHash: `adversarial-${randomUUID()}`,
          grantedAt: at,
          studentNamePrinted: 'الطالب',
          teacherNamePrinted: 'المجيز',
          riwayaPrinted: 'حفص عن عاصم',
          tariqPrinted: null,
          completionDate: new Date('2026-11-01T00:00:00Z'),
          renderedAt: at,
          ...(state === 'unsigned' ? {} : { signedOffAt: at, signedOffByAdminId: admin }),
          ...(state === 'revoked'
            ? { revokedAt: at, revokedReason: 'adversarial', revokedByAdminId: admin }
            : {}),
        },
        select: { id: true },
      });
      created.ijazahs.push(id);
      return id;
    },
    async discardChatDocuments(messageIds) {
      if (messageIds.length === 0) return;
      const rows = await database.chatMessage.findMany({
        where: { id: { in: [...messageIds] } },
        select: { attachmentKey: true },
      });
      await database.chatMessage.deleteMany({ where: { id: { in: [...messageIds] } } });
      for (const { attachmentKey } of rows) {
        if (attachmentKey !== null) await chatStorage.remove(attachmentKey);
      }
    },
    async allTabIds(gender) {
      // SRS §3.7.1's five conjuncts as written, and FR-332's "with an active package"; 006:T059
      // (FR-805, rule d): a programme package counts by its own track's fee, and this world's
      // recitation fee is 0, so only its packages of the old fixed shape count on that track.
      const rows = await database.$queryRaw<{ id: string }[]>`
        SELECT u.id::text AS id FROM users u JOIN teacher_profiles t ON t.user_id = u.id
         WHERE u.gender::text = ${gender}
           AND t.verification_status::text = 'approved'
           AND u.deleted_at IS NULL
           AND u.deletion_requested_at IS NULL
           AND t.payout_verified_at IS NOT NULL
           AND u.account_status::text NOT IN ('suspended', 'banned')
           AND EXISTS (SELECT 1 FROM packages p WHERE p.teacher_user_id = u.id AND p.is_active
                        AND (NOT p.is_programme OR p.track = 'ijazah_track'))
         ORDER BY u.id`;
      return rows.map(({ id }) => id);
    },
    async allTrackIds(gender, track) {
      const rows = await database.$queryRaw<{ id: string }[]>`
        SELECT u.id::text AS id FROM users u JOIN teacher_profiles t ON t.user_id = u.id
         WHERE u.gender::text = ${gender}
           AND t.verification_status::text = 'approved'
           AND u.deleted_at IS NULL
           AND u.deletion_requested_at IS NULL
           AND t.payout_verified_at IS NOT NULL
           AND u.account_status::text NOT IN ('suspended', 'banned')
           AND (((${track}::text IS NULL OR ${track}::text = 'recitation')
                 AND 'recitation' = ANY (t.chosen_tracks)
                 AND EXISTS (SELECT 1 FROM packages p WHERE p.teacher_user_id = u.id AND p.is_active
                              AND p.track = 'recitation' AND NOT p.is_programme))
             OR ((${track}::text IS NULL OR ${track}::text = 'ijazah_track')
                 AND EXISTS (SELECT 1 FROM teacher_credentials c WHERE c.teacher_user_id = u.id
                              AND c.status = 'approved')
                 AND EXISTS (SELECT 1 FROM packages p WHERE p.teacher_user_id = u.id AND p.is_active
                              AND p.track = 'ijazah_track')))
         ORDER BY u.id`;
      return rows.map(({ id }) => id);
    },
    async payoutReplacementOrder(teacherId) {
      const [row] = await database.$queryRaw<
        { replaced_at: Date | null; first_package_at: Date | null }[]
      >`
        SELECT (SELECT max(k.created_at) FROM idempotency_keys k
                 WHERE k.actor_id = ${teacherId} AND k.scope = 'teacher.payout.register') AS replaced_at,
               (SELECT min(p.created_at) FROM packages p
                 WHERE p.teacher_user_id = ${teacherId}::uuid) AS first_package_at`;
      return {
        replacedAt: row?.replaced_at ?? null,
        firstPackageAt: row?.first_package_at ?? null,
      };
    },
  };
}

/** What a seeded teacher's rows hold, by its state. */
function columnsOf(state: SeededTeacher['state']) {
  return {
    accountStatus:
      state === 'accountSuspended'
        ? ('suspended' as const)
        : state === 'accountBanned'
          ? ('banned' as const)
          : ('active' as const),
    verificationStatus:
      state === 'verificationPending'
        ? ('pending' as const)
        : state === 'verificationRejected'
          ? ('rejected' as const)
          : state === 'verificationSuspended'
            ? ('suspended' as const)
            : state === 'verificationRevoked'
              ? ('revoked' as const)
              : state === 'verificationBanned'
                ? ('banned' as const)
                : ('approved' as const),
    // A replaced account was verified before; `Seeder.teacher` clears it through the real path.
    payoutVerifiedAt: state === 'payoutUnverified' ? null : new Date('2026-10-20T09:00:00Z'),
    deletedAt: state === 'softDeleted' ? new Date('2026-10-30T09:00:00Z') : null,
  };
}

function nameOf(prefix: string, state: SeededTeacher['state'], index: number): string {
  return `${prefix} ${spellingOf(state, index)}`;
}

function spellingOf(state: SeededTeacher['state'], index: number): string {
  if (state === 'variantName') return VARIANT_NAME;
  if (state === 'plainName') return PLAIN_NAME;
  if (state === 'otherName') return OTHER_NAME;
  // Every excluded name begins with the visible prefix, in one spelling or the other (SC-314).
  return `${index % 2 === 0 ? VARIANT_NAME : PLAIN_NAME} ${state}`;
}

/** Writes and commits the world's rows, remembering each account and subject it creates. */
class Seeder {
  readonly #database: Database;
  readonly #created: { readonly users: string[]; readonly subjects: string[] };
  readonly #replacePayout: (teacherId: string) => Promise<unknown>;
  readonly #prefix: string;
  #count = 0;

  constructor(
    database: Database,
    created: { users: string[]; subjects: string[] },
    replacePayout: (teacherId: string) => Promise<unknown>,
    prefix: string,
  ) {
    this.#database = database;
    this.#created = created;
    this.#replacePayout = replacePayout;
    this.#prefix = prefix;
  }

  async admin(): Promise<string> {
    const { id } = await this.#database.adminUser.create({
      data: {
        email: `adversarial-${randomUUID()}@example.invalid`,
        mfaSecretEncrypted: Buffer.from('spec'),
        displayName: 'Adversarial administrator',
        isActive: true,
      },
      select: { id: true },
    });
    return id;
  }

  /** An active subject, its names `names` (by default «مادة», "Subject") then a tag of its own. */
  async subject(names = { nameAr: 'مادة', nameEn: 'Subject' }): Promise<SubjectRow> {
    const tag = randomUUID().slice(0, 8);
    const row = await this.#database.subject.create({
      data: { nameAr: `${names.nameAr} ${tag}`, nameEn: `${names.nameEn} ${tag}`, isActive: true },
      select: { id: true, nameAr: true, nameEn: true },
    });
    this.#created.subjects.push(row.id);
    return row;
  }

  async student(gender: Gender, displayName = 'طالب'): Promise<{ userId: string; email: string }> {
    const email = `adversarial-${randomUUID()}@example.invalid`;
    const { id } = await this.#database.user.create({
      data: {
        email,
        passwordHash: await hashPassword(PASSWORD),
        gender,
        dateOfBirth: new Date('2004-05-01'),
        displayName,
        preferredLanguage: 'ar',
        timezone: 'Africa/Cairo',
        accountStatus: 'active',
        roles: { create: { role: 'student', status: 'active' } },
        // R1 T205 (rule d): the Terms in force accepted, as onboarding leaves an account.
        termsAcceptances: { create: { termsVersion: '2026-10' } },
      },
      select: { id: true },
    });
    this.#created.users.push(id);
    return { userId: id, email };
  }

  async teacher({
    gender,
    state,
    shared,
    admin,
    sharedRiwaya,
  }: {
    readonly gender: Gender;
    readonly state: SeededTeacher['state'];
    readonly shared: SubjectRow;
    readonly admin: string;
    readonly sharedRiwaya?: string;
  }): Promise<SeededTeacher> {
    this.#count += 1;
    const columns = columnsOf(state);
    const displayName = nameOf(this.#prefix, state, this.#count);
    const { id } = await this.#database.user.create({
      data: {
        email: `adversarial-${randomUUID()}@example.invalid`,
        gender,
        dateOfBirth: new Date('1985-03-01'),
        displayName,
        preferredLanguage: 'ar',
        timezone: 'Africa/Cairo',
        accountStatus: columns.accountStatus,
        deletedAt: columns.deletedAt,
        roles: { create: { role: 'teacher', status: 'active' } },
        // R1 T205 (rule d): the Terms in force accepted, as onboarding leaves an account.
        termsAcceptances: { create: { termsVersion: '2026-10' } },
      },
      select: { id: true },
    });
    this.#created.users.push(id);
    await this.#database.teacherProfile.create({
      data: {
        chosenTracks: ['recitation', 'ijazah_track'],
        userId: id,
        bio: 'نبذة',
        qualificationSummary: 'إجازة',
        verificationStatus: columns.verificationStatus,
        payoutVerifiedAt: columns.payoutVerifiedAt,
        averageRating: WORLD_RATING,
        reviewCount: WORLD_REVIEW_COUNT,
      },
      select: { id: true },
    });
    // T079: replaced before any package exists, so no world, this one or another run's, ever lists
    // the teacher as verified and offered under a name the excluded checks refuse.
    if (state === 'payoutReplaced') await this.#replacePayout(id);
    const privateSubject = await this.subject();
    const riwaya =
      sharedRiwaya ??
      (state === 'otherName'
        ? OTHER_RIWAYA
        : isVisibleRole(state)
          ? COMMON_RIWAYA
          : `رواية ${state} ${gender} ${randomUUID().slice(0, 8)}`);
    await this.#database.teacherSubject.createMany({
      data: [shared, privateSubject].map((subject) => ({
        teacherUserId: id,
        subjectId: subject.id,
      })),
    });
    const packages = await this.#database.package.createManyAndReturn({
      select: { id: true },
      data: [
        { subjectId: shared.id, track: 'recitation' as const },
        { subjectId: shared.id, track: 'ijazah_track' as const },
        { subjectId: privateSubject.id, track: 'recitation' as const },
      ].map(({ subjectId, track }) => ({
        teacherUserId: id,
        subjectId,
        track,
        sessionCount: 4,
        sessionDurationMinutes: 60,
        pricePiasters: BigInt(100_000),
        isActive: true,
      })),
    });
    // 006:T004: a programme package in the shared subject, its three prices and no count.
    const { id: programmePackageId } = await this.#database.package.create({
      data: {
        teacherUserId: id,
        subjectId: shared.id,
        track: 'ijazah_track',
        isProgramme: true,
        price30UsdCents: BigInt(WORLD_PROGRAMME_PRICES.m30_piasters / 50),
        price45UsdCents: BigInt(WORLD_PROGRAMME_PRICES.m45_piasters / 50),
        price60UsdCents: BigInt(WORLD_PROGRAMME_PRICES.m60_piasters / 50),
        isActive: true,
      },
      select: { id: true },
    });
    // T032: one slot of the packages' length, whatever the teacher's state, for `booking.slots`.
    const { id: slotId } = await this.#database.availabilitySlot.create({
      data: {
        teacherUserId: id,
        dayOfWeek: SLOT_DAY,
        startTimeLocal: SLOT_START,
        durationMinutes: 60,
        timezone: 'Africa/Cairo',
        isActive: true,
      },
      select: { id: true },
    });
    const chainName = `سند ${this.#prefix} ${state} ${gender} ${randomUUID().slice(0, 8)}`;
    const pendingTariq = `طريق معلقة ${this.#prefix} ${randomUUID().slice(0, 8)}`;
    await this.#credential(id, shared, riwaya, admin, chainName);
    await this.#credential(id, privateSubject, COMMON_RIWAYA, admin);
    await this.#pendingCredential(id, shared, pendingTariq);
    return {
      id,
      gender,
      state,
      displayName,
      sharedRiwaya: riwaya,
      privateSubject,
      packageIds: packages.map((row) => row.id),
      programmePackageId,
      slotId,
      chainName,
      pendingTariq,
    };
  }

  /** 003:T136: a credential still pending, its tariq typed, so no answer may read it. */
  async #pendingCredential(teacherId: string, on: SubjectRow, tariq: string): Promise<void> {
    const { id: documentId } = await this.#database.verificationDocument.create({
      data: {
        userId: teacherId,
        documentType: 'credential',
        storageKeyEncrypted: Buffer.from('spec'),
      },
      select: { id: true },
    });
    await this.#database.teacherCredential.create({
      data: {
        teacherUserId: teacherId,
        subjectId: on.id,
        documentId,
        status: 'pending',
        riwayaId: LISTED_RIWAYAT.qalun.id,
        tariq,
        submittedWithApplication: false,
      },
      select: { id: true },
    });
  }

  async #credential(
    teacherId: string,
    on: SubjectRow,
    riwaya: string,
    adminId: string,
    chainName?: string,
  ): Promise<void> {
    const { id: documentId } = await this.#database.verificationDocument.create({
      data: {
        userId: teacherId,
        documentType: 'credential',
        storageKeyEncrypted: Buffer.from('spec'),
      },
      select: { id: true },
    });
    await this.#database.teacherCredential.create({
      data: {
        teacherUserId: teacherId,
        subjectId: on.id,
        documentId,
        status: 'approved',
        riwaya,
        // 003:T135: its riwaya of the list too.
        riwayaId: listedRiwayaOf(riwaya),
        submittedWithApplication: true,
        reviewedByAdminId: adminId,
        reviewedAt: new Date('2026-10-18T09:00:00Z'),
        // 003:T136: the shared credential's tariq and one generation of its chain.
        ...(chainName === undefined
          ? {}
          : {
              tariq: 'طريق الشاطبية',
              isnadEntries: {
                create: { position: 1, names: [chainName], createdByAdminId: adminId },
              },
            }),
      },
      select: { id: true },
    });
  }
}

/** The tab of `subjectId` in a first page's tabs, or of all subjects when null. */
export function tabCount(answer: DiscoveryBrowseOutput, subjectId: string | null): number {
  const tab = answer.tabs?.find((entry) => entry.subjectId === subjectId);
  if (tab === undefined) throw new Error(`no tab ${String(subjectId)} in the answer`);
  return tab.count;
}
