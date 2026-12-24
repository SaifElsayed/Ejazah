// Request process entrypoint (T008, T149). HTTP only. Refuses traffic until configuration validates
// (FR-039).
//
// `loadConfigOrExit` is the first call (note under T015): on an invalid configuration the process
// exits 1 naming the offending keys before anything is built, logged or listening (T093). Everything
// else is loaded only after it returns, so a refusal loads nothing but the configuration schema and
// stays quick. Then reporting is started (T111), the logger created (T100), the database client
// opened (T102), the admin module's settings reader bound (T113), the rate limiter built over it
// (T103), the admin module's audit writer bound (T108), each port's provider selected (T121), and the application with both surfaces mounted (T149) and the health routes registered
// (T110) made to listen. A deploy's SIGTERM, or an operator's SIGINT, stops it once and cleanly
// (T173): the application stops listening and closes, then the database client is closed, and the
// process exits with that sequence's outcome.
import { loadConfigOrExit } from './platform/config/config.module.js';

const config = loadConfigOrExit();

const [
  { initReporting },
  { createLogger },
  { closeDatabase, openDatabase },
  { apiStopSequence, onShutdown },
  { InProcessLiveBus },
  { LiveRegistry },
  { ReadinessRepository },
  { requireSettingsReader },
  { createRateLimiter },
  { transactionsOver },
  { requireAuditWriter },
  {
    createAdminServices,
    createAuditWriter,
    createSettingsReader,
    pricingReasons,
    // 002:T180: the start-up report of missing settings.
    reportMissingSettings,
    resolveAdminSession,
  },
  catalog,
  booking,
  identity,
  verification,
  { createColumnCipher },
  { IdempotencyService },
  { IdempotencyRepository },
  { createRedisSingleUseMarks },
  // 002:T285 (SRS DEC-190): the sign-ins waiting for an open device's answer.
  { createRedisSignInRequests },
  { selectPorts },
  { TERMS_PATH, termsRoute },
  // R3 T185: the privacy policy's page, beside the Terms.
  { PRIVACY_PATH, privacyRoute },
  // 002:T290: the public site's page.
  { SITE_PATH, siteRoute },
  { createApplication },
  { addOrRetry, connectionFor, openQueue },
  { DELIVER_ADMIN_INVITE },
  { filesRoutes },
  payments,
  { standInCheckoutRoutes },
  { CONFIRM_ENROLLMENT, createUngeneratedMonths, createZeroOrders },
  sessionsModule,
  chat,
  // T003 of specs/005-certification, the owner's Q16 (b): the image line's numbers (T073).
  { PHOTOS_PROCESSED_AT_ONCE, PHOTO_TURN_WAIT_MS, PHOTO_TURNS_WAITING_MAX },
  // T006 of specs/005-certification: the ijazah request's service and its router.
  certification,
  // T007 of specs/005-certification: approve's after-commit enqueue of the certificate's render.
  { RENDER_CERTIFICATE, renderCertificatePayload },
  // 005:T036: the preview's job, and where it waits.
  { previewJobOf },
  { createRedisCertificatePreviews },
  // 005:T011 (B47): the report service and the `Pairings` port it reads parties through.
  moderation,
  // 005:T016 (B48): the push producers' one writer and its delivery job's name.
  notifications,
  { DELIVER_NOTIFICATION },
  // R1 T206: the deletion's composition, shared with worker.ts.
  { composeAccountDeletion },
  // 006:T055 to T058 (SRS §3.6.4; ADR 0031): the rates, the countries and the discounts.
  pricing,
] = await Promise.all([
  import('./platform/errors/reporting.js'),
  import('./platform/logging/logger.js'),
  import('./platform/db/prisma.repository.js'),
  import('./platform/lifecycle/shutdown.js'),
  import('./platform/live/live-bus.js'),
  import('./platform/live/live-registry.js'),
  import('./platform/db/readiness.repository.js'),
  import('./platform/settings/settings-reader.js'),
  import('./platform/guards/rate-limit.guard.js'),
  import('./platform/db/transaction.repository.js'),
  import('./platform/audit/audit-writer.js'),
  import('./modules/admin/index.js'),
  import('./modules/catalog/index.js'),
  import('./modules/booking/index.js'),
  import('./modules/identity/index.js'),
  import('./modules/verification/index.js'),
  import('./platform/crypto/encryption.js'),
  import('./platform/idempotency/idempotency.service.js'),
  import('./platform/idempotency/idempotency.repository.js'),
  import('./platform/redis/single-use-marks.js'),
  import('./platform/redis/sign-in-requests.js'),
  import('./platform/ports/ports.module.js'),
  import('./platform/web/terms/terms.controller.js'),
  import('./platform/web/privacy/privacy.controller.js'),
  import('./platform/web/site/site.js'),
  import('./app.module.js'),
  import('./jobs/queue.js'),
  import('./jobs/deliver-admin-invite.js'),
  import('./platform/ports/storage/files.route.js'),
  import('./modules/payments/index.js'),
  import('./platform/web/stand-in-checkout.js'),
  import('./jobs/confirm-enrollment.js'),
  import('./modules/sessions/index.js'),
  import('./modules/chat/index.js'),
  import('./platform/guards/upload.middleware.js'),
  import('./modules/certification/index.js'),
  import('./jobs/render-certificate.js'),
  import('./jobs/render-certificate-preview.js'),
  import('./platform/redis/certificate-previews.js'),
  import('./modules/moderation/index.js'),
  import('./modules/notifications/index.js'),
  import('./jobs/deliver-notification.js'),
  import('./account-deletion.js'),
  import('./modules/pricing/index.js'),
]);

// R3 T183: the crash reports' environment and release (`SENTRY_ENVIRONMENT`, `SENTRY_RELEASE`).
initReporting({
  dsn: config.SENTRY_DSN,
  environment: config.NODE_ENV,
  sentryEnvironment: config.SENTRY_ENVIRONMENT,
  release: config.SENTRY_RELEASE,
});
const log = createLogger({ level: config.LOG_LEVEL });
const databaseLimits = {
  poolMax: config.DATABASE_POOL_MAX,
  statementTimeoutMs: config.DATABASE_STATEMENT_TIMEOUT_MS,
  idleInTransactionTimeoutMs: config.DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS,
};
const database = openDatabase(config.DATABASE_URL, databaseLimits);
// 002:T217: the settings reader's own small pool, so a setting read while a call's transaction is
// open never waits for a connection that such calls hold.
const settingsDatabase = openDatabase(config.DATABASE_URL, {
  ...databaseLimits,
  poolMax: config.DATABASE_SETTINGS_POOL_MAX,
});
// 006:T057 (FR-810): the country's discount in force.
const countryDiscounts = pricing.createCountryDiscounts();
// 006:T058 (FR-804): until T059 to T061, what still reads pounds reads a dollar price through this.
// L4-1: over the settings reader's pool, since a fee is read while its caller's transaction is open.
catalog.bindEgpView({
  database: settingsDatabase,
  rates: pricing.ratesInForce,
  discounts: countryDiscounts,
});
// 002:T251 (SRS DEC-166): in `test` payment mode an approved teacher is seen and booked with no payout
// account, which only the gateway's onboarding could verify; in `live` it is required.
identity.bindPayoutRequirement(config.PAYMENT_MODE);

// Every operational number is read through this reader (FR-034); the process refuses to start
// without one. It is handed to each kernel part that reads settings as that part arrives (T103's
// rate limits, the idempotent procedures of the surfaces). No value is read here: the store is
// filled by the seed (T074), and an empty store must not stop the process booting; it is reported
// instead, just below.
const settings = requireSettingsReader(createSettingsReader(settingsDatabase));
// 002:T180: one warn line `settings_missing` names every registry key no row holds (a deploy that
// skipped `pnpm db:seed`), or `settings_report_failed` the failed read; it never stops the boot.
await reportMissingSettings(database, log);

// The live channel (T063 of specs/004-sessions, R-324): one in-process bus and the registry of
// this process's open streams. Every request's context carries a publisher over the bus,
// `live.events` opens its streams in the registry, and shutdown ends them first. The worker
// publishes nothing live.
const liveBus = new InProcessLiveBus();
const liveRegistry = new LiveRegistry({ bus: liveBus, settings, log });

// The process's one rate limiter (T103, FR-043): it counts in Redis and reads each limit from the
// settings above on every call. Every user-surface request carries it in its context (T170), so a
// procedure's declared limit is applied by its caller kind; it connects to Redis on its first
// count, and hashes each subject under a key derived from ENCRYPTION_KEY.
const rateLimiter = createRateLimiter({
  redisUrl: config.REDIS_URL,
  settings,
  log,
  encryptionKey: config.ENCRYPTION_KEY,
});

// The process's single-use marks (002:T047), in the same Redis; closed with the limiter (002:T154).
const marks = createRedisSingleUseMarks({
  redisUrl: config.REDIS_URL,
  onError: (error) => log.warn({ err: error }, 'Single-use marks unreachable'),
});

// 002:T285 (SRS DEC-190): the sign-ins waiting for an open device's answer, in the same Redis; closed
// with the marks.
const signInRequests = createRedisSignInRequests({
  redisUrl: config.REDIS_URL,
  onError: (error) => log.warn({ err: error }, 'Waiting sign-ins unreachable'),
});

// Every administrative call runs in one transaction and writes its audit record there, through the
// admin module's writer (T108, FR-049); the process refuses to start without one, so no
// administrative route exists around it.
const administration = {
  transactions: transactionsOver(database),
  auditWriter: requireAuditWriter(createAuditWriter()),
};

// Each port's provider is chosen here, once, from the configuration (T121, FR-056), and handed to
// each module as its first consumer arrives. The request process never holds the push port
// (R-API-15).
// 003:T101 (track 2, B-M1): the payment gateway writes its warn line to the process's logger.
const ports = selectPorts(config, log);
// 006:T056 (FR-805): the country of a request or a hold, and the one check of the paying entries.
const pricingCountries = pricing.createPricingCountries({
  gateway: ports.payment,
  paymentMode: config.PAYMENT_MODE,
});
const payableCountries = pricing.payableCountriesOver(pricingCountries, log);
// 006:T060 (FR-808): the frozen quotes. Every service that prices takes them; unbound, it prices in
// pounds with no quote.
const quotes = pricing.createQuotes({
  countries: pricingCountries,
  rates: pricing.ratesInForce,
  discounts: countryDiscounts,
  settings,
  paidAdditions: payments.paidAdditionsOf,
  log,
});

// What the identity module's services are built over (T048): the database, the settings, the key
// its tokens are signed under, and the single-use marks of nonces and onboarding tokens in Redis,
// which connect on their first mark and report a lost connection as the limiter does.
const identityBase = {
  database,
  settings,
  encryptionKey: config.ENCRYPTION_KEY,
};

// The session resolvers (T017): the identity module's `resolveUserSession` (T047) reads a user's
// session and standing on every request, and the admin module's `resolveAdminSession` (T066) an
// administrator's session, whether its second factor passed, and the administrator's standing.
const sessions = {
  user: identity.resolveUserSession(identityBase),
  admin: resolveAdminSession({ database, settings }),
};

// The column cipher (R-DB-8): the documents route encrypts a document's storage key with it, and
// the credentials' links decrypt it (T024, T057); onboarding and deletion read Apple's grant, and
// the administrator's sign-in and admins page the second factor's secret, with it, so each reads a
// value under the previous key too while a rotation runs (T134).
const cipher = createColumnCipher(config);
// 005:T036: the ijazah request's previews while the worker draws them, in the same Redis, each picture
// encrypted; closed with the marks.
const certificatePreviews = createRedisCertificatePreviews({
  redisUrl: config.REDIS_URL,
  cipher,
  onError: (error) => log.warn({ err: error }, 'Certificate previews unreachable'),
});

// What the user surface's procedures read (T038): the settings reader, the support address from
// the configuration (FR-145, never an admin setting), the catalog module's subjects read, the
// identity module's services behind `auth`, `onboarding` and `account` (T048, T049), and the
// verification module's behind `teacher.application` and `teacher.credentials` (T056, T057), the
// application's submission and the payout registration keyed through the kernel's idempotency
// (FR-106), the payout registration over the payment port (T077), and the catalog module's behind
// `teacher.packages` and `teacher.slots`, whose `CatalogUse` port is bound to booking's entry
// (T020, R-207): catalog asks whether a slot or a package is in use without importing booking;
// and booking's `discovery` over catalog's discovery service (T026, R-205) and its `booking`
// namespace, the booking sheet's slots (T032).
const idempotency = new IdempotencyService({
  store: new IdempotencyRepository(database),
  settings,
});
// The queue (T112), opened on the first add, so a process that never adds a job never connects to it
// for that: `admins.add` queues `deliver-admin-invite` (T067), the webhook's paid events
// `confirm-enrollment` (T038), and the certificate's renders (005:T007, T032).
let jobQueue: ReturnType<typeof openQueue> | undefined;
const queue = (): ReturnType<typeof openQueue> =>
  (jobQueue ??= openQueue(connectionFor(config.REDIS_URL)));
// 005:T007, T032 (Q6 (a)): one ijazah's render, enqueued after its producer's commit under the job id
// `<ijazahId>-<generation>` (BullMQ refuses `:` in a custom id), through `addOrRetry`, so a failed job
// held under that id is retried rather than silently kept. Approve's, the re-render's and the two
// ports' re-freezes before the sign-off all enqueue here.
const certificateRenders = {
  enqueue: async (ijazahId: string, generation: number): Promise<void> => {
    await addOrRetry(
      queue(),
      {
        name: RENDER_CERTIFICATE,
        data: renderCertificatePayload(ijazahId, generation),
        jobId: `${ijazahId}-${generation}`,
      },
      log,
    );
  },
};
// 005:T016 (B48; the note under T016, Q-N1 (a), Q-N3 (a)): the one writer of the push producers,
// bound to sessions' `CancellationNotices` and booking's `PaymentOutcomeNotices` (as payments'
// `notices`), so no module imports notifications. Each push is enqueued after its producer's commit
// under the notification's id, through `addOrRetry`; a lost enqueue is `send-reminder`'s re-send.
const notificationWriter = notifications.createNotificationWriter({
  database,
  queue: {
    enqueue: async (notificationId: string): Promise<void> => {
      await addOrRetry(
        queue(),
        { name: DELIVER_NOTIFICATION, data: { notificationId }, jobId: notificationId },
        log,
      );
    },
  },
  log,
});
// R1 T206 (lane B6's Q3): the one registry of an account's end (FR-142), its four consequences, the
// ijazah request's one service (T006 of specs/005-certification) and what identity's deletion is
// built over (its file erasures, file hold and refusals' counts), composed once in
// `account-deletion.ts`, which `worker.ts` builds the deletion sweep over too. The admin module's
// standing actions call `consequences`; booking's `EnrollmentIjazahRequests` and catalog's
// `OpenRequestsRefreeze` are bound to `ijazahRequests` below.
const accountDeletion = composeAccountDeletion({
  database,
  settings,
  cipher,
  storage: ports.storage,
  idempotency,
  log,
  renders: certificateRenders,
  // 005:T047: the push asking the student for their name, recorded by `ijazahRequests.send`.
  nameNotices: notificationWriter,
});
const { consequences, ijazahRequests } = accountDeletion;
// Sessions' `EnrollmentSide` port bound to booking's side (T008, bound by T015 of specs/004-sessions,
// the note under T015): one instance, handed to the sessions services and the administrator's
// outages (T016), as `booking.createCatalogUse({ settings })` is bound below.
// 006:T008 (Q-2 (a)): the close hook's card entry (payments', T013: the card row deleted) and log,
// for the programme closed by `terminateNoShow`, `complete` and `cancel`.
const enrollmentSide = booking.createEnrollmentSide({
  settings,
  // 006:T028, PR #165 r1 Major 1: the close hook opens no renewal; the `advance-programmes` sweep does
  // (`worker.ts`, its own transaction).
  programmes: {
    deleteProgrammeCard: payments.deleteProgrammeCard,
    paidAdditions: payments.paidAdditionsOf,
    log,
  },
  // 006:T079 (SRS DEC-183): a ruling opens no case for a fee already refunded whole.
  feeStands: payments.assessmentFeeStandsOf,
  // 006:T082 (SRS DEC-199): and opens one where the teacher's dropout left the fee owed, its case closed.
  feeLeftByDropout: payments.feeLeftByDropoutOf,
  // 006:T084 (SRS DEC-203): and one for the lesson a ruling says was not taken, the end's case closed.
  refundLeftByEnd: payments.refundLeftByEndOf,
});
// T003 of specs/005-certification: the teacher's signature, one service for `POST /uploads/signature`
// and `teacher.signature.get` (R-411).
const teacherSignatures = catalog.createTeacherSignatureService({
  database,
  storage: ports.storage,
  settings,
  log,
});
// T003 of specs/005-certification, the owner's Q16 (b): one image line for the process, handed to the
// photos, the signature and (004:T086) the chat routes, so one image is decoded at a time across them
// (T073).
const imageTurns = new identity.PhotoTurns({
  atOnce: PHOTOS_PROCESSED_AT_ONCE,
  waitMs: PHOTO_TURN_WAIT_MS,
  waitingMax: PHOTO_TURNS_WAITING_MAX,
});
// 005:T011 (B47; FR-611, FR-612; research R-408; the note under T011): one report service for both
// surfaces, over the `Pairings` port bound here to sessions' and booking's entries, so moderation
// imports neither.
const userReports = moderation.createUserReports({
  idempotency,
  pairings: {
    partyOfSession: sessionsModule.partyOfSession,
    partyOfEnrollment: booking.partyOfEnrollment,
    paired: booking.paired,
  },
  settings,
});
// 005:T013 (B47; FR-613 to FR-615; research R-409; the note under T013, Q-G1 (a)): one gender-flag
// service for both surfaces, over the `Pairings` port's `paired`, bound here to booking's entry.
const genderFlags = moderation.createGenderFlags({
  idempotency,
  pairings: { paired: booking.paired },
  settings,
});
// 003:T105 (SRS DEC-81, DEC-89; the notes under T105): the releases of the teachers' shares, one
// service for both surfaces: the teacher's «مستحقاتي» and the administrators' «تحويلات المعلمين».
const payouts = payments.createPayoutServices({ database, settings, idempotency, cipher, log });
// 006:T018 (FR-726, FR-727): «unverified in live mode» (T008's payments entry) for the reads'
// `payeePending` and `payeeVerifiedNow`, over the payment mode.
const programmePayee = payments.createProgrammePayee({ paymentMode: config.PAYMENT_MODE, cipher });
const services = {
  settings,
  // 003:T109 (track 2, B-M1): the payment mode every app's «نسخة تجريبية» banner reads.
  publicConfig: { supportEmail: config.SUPPORT_EMAIL, paymentMode: config.PAYMENT_MODE },
  subjects: catalog.createSubjectsService(database),
  identity: {
    ...identity.createIdentityServices({
      ...identityBase,
      cipher,
      // T063: a deleted person's `account`, sent after the deletion's commit, ends their streams.
      live: liveBus,
      // 002:T173 (SRS §3.14, DEC-100): the failed one-time codes' cap, on the process's limiter.
      failedCodes: rateLimiter,
      // 002:T285: a sign-in asks the account's open device, this process's streams saying which is.
      openDevices: {
        requests: signInRequests,
        openAmong: (userId, live) => liveRegistry.openAmong(userId, live),
        inLesson: sessionsModule.createLessonPresence({ database, settings }),
      },
      marks,
      signIn: ports.signIn,
      email: ports.email,
      // R1 T207: the «already have an account» and «Google sign-in was added» mails name it.
      supportEmail: config.SUPPORT_EMAIL,
      storage: ports.storage,
      log,
      payment: ports.payment,
      idempotency,
      // R1 T206: the registry, the file erasures, the file hold and the refusals' counts
      // (`account-deletion.ts`), the same the worker's deletion sweep is built over.
      ...accountDeletion.identity,
    }),
    // T004 of specs/005-certification (FR-602): the certificate name. Its `AwaitingNameRelease` is
    // bound to certification's request service (T006), so identity imports no module.
    certificateName: identity.createCertificateNameService({
      idempotency,
      log,
      awaitingNameRelease: {
        release: (tx, studentUserId) => ijazahRequests.release(tx, studentUserId),
      },
    }),
  },
  verification: verification.createVerificationServices({
    database,
    storage: ports.storage,
    cipher,
    settings,
    idempotency,
  }),
  catalog: {
    ...catalog.createCatalogServices({
      database,
      idempotency,
      // 003:T113 (Q-T113-k): the average's `price_average_min_teachers`.
      settings,
      // A slot's release (T026, R-205) reads the clock and `slot_release_buffer_weeks`.
      use: booking.createCatalogUse({ settings }),
      // 003:T129 (SRS DEC-111): sessions' answer to the make-ups booked on a make-up time.
      makeupTimeBookings: { nextBookedOf: sessionsModule.makeupTimeBookingsOf },
      // 006:T058 (FR-804): the rates, the teacher's own country and the discounts they share.
      pricing: {
        rates: pricing.ratesInForce,
        countries: pricingCountries,
        discounts: countryDiscounts,
      },
    }),
    // T003 of specs/005-certification: `teacher.signature.get`.
    signature: teacherSignatures,
  },
  // `teacher.profile` (T017): the identity module's, the photo answered as the storage port's link.
  teacherProfile: identity.createTeacherProfileService({
    database,
    settings,
    storage: ports.storage,
    // 002:T209 (the owner's «Approve all six», 1): «مساراتك», catalog's one rule, in a read of its own.
    tracksOf: (teacherUserId) =>
      transactionsOver(database).run((tx) => catalog.teacherTracksOf(tx, teacherUserId)),
  }),
  // `discovery` (T026, T027): catalog's discovery service (T025) composed with booking's nearest
  // slots; the profile's photo is the storage port's signed link (T027).
  discovery: booking.createDiscoveryServices({
    // T025's catalog discovery through catalog's entry, each call in a transaction of its own (B27
    // integration), its settings read before it (002:T217).
    catalog: catalog.createDiscoveryReads({
      transactions: transactionsOver(database),
      settings,
      storage: ports.storage,
      pricing: {
        // 006:T059 (FR-805): each student's prices, by their country.
        rates: pricing.ratesInForce,
        countries: pricingCountries,
        discounts: countryDiscounts,
      },
    }),
    database,
    settings,
    // 006:T080 (SRS DEC-186): the earlier assessment's fee the package booked now would carry.
    assessmentFeeKept: payments.assessmentFeeKeptOf,
    quotes,
  }),
  // `booking` (T032): the booking sheet's slots, over catalog's, identity's and sessions' entries.
  // T006 of specs/005-certification (Q4 (a)): the enrollment details' `ijazahRequest`, through
  // booking's `EnrollmentIjazahRequests` port bound to certification's request service.
  booking: booking.createBookingServices({
    database,
    settings,
    ijazahRequests: {
      of: (tx, enrollmentIds) => ijazahRequests.of(tx, enrollmentIds),
      // 005:T047: the home's line for the name a request waits for.
      awaitingName: (tx, studentUserId) => ijazahRequests.awaitingName(tx, studentUserId),
    },
    // 005:T043, 004:T099: chat's blocks, read by the notes' edit and carried by a renewal (R-208).
    chatBlocks: chat.enrollmentChatBlocks,
    // 005:T047: the push telling the student the offer arrived; 005:T054: that a renewal the teacher
    // turned on late is open.
    offerNotices: notificationWriter,
    // 006:T007 (FR-705, K-5; Q-A1 (a)): `programme.offer`, keyed, its amounts payments'.
    idempotency,
    log,
    programmeAmounts: payments.programmeOfferAmountsOf,
    // 006:T013 (DEC-112 Q-B2 (a)): `programme.cancel`'s close hook deletes the saved card.
    deleteProgrammeCard: payments.deleteProgrammeCard,
    // 006:T057 (FR-814): and gives back the enrollment's use of a limited discount.
    paidAdditions: payments.paidAdditionsOf,
    quotes,
    // 006:T080 (SRS DEC-186): an earlier assessment's fee, taken off the package booked again.
    assessmentFeeKept: payments.assessmentFeeKeptOf,
    // 006:T015 (PR #158 r2 Follow-up 1, Q-8 (a)): `programme.cancel` refuses `payment_processing`
    // while a programme order is payable or paid and not yet processed.
    programmeOrders: payments.checkoutOrdersAmong,
    // 006:T018 (FR-726): `programme.get`'s payments reads: the payee, the month's orders and the
    // student's card (its last four digits and brand only, SC-707).
    programmeReads: {
      payee: programmePayee,
      monthOrders: payments.programmeMonthOrdersOf,
      cardOf: payments.programmeCardOf,
      // B-MW lane h (Q-h2 / Q-h4 (a)): the paid assessment's fee as paid.
      assessmentPaidOf: payments.assessmentPaidOf,
      // 006:T082: whether the administration is reviewing the return of the assessment's fee.
      feeReviewOf: payments.assessmentFeeReviewOf,
      // 006:T067, T073: whether the gateway charges the student's currency, itself or in pounds.
      chargeable: payments.chargeableCurrencyOf(ports.payment),
    },
  }),
  // `checkout` (T036): the payments module's, the gateway's orders created outside any transaction
  // over the payment port and recorded through booking's holds and enrollments (R-208), keyed in two
  // steps through the kernel's idempotency, the address encrypted with the column cipher (R-DB-8).
  checkout: payments.createCheckoutServices({
    database,
    settings,
    idempotency,
    payment: ports.payment,
    cipher,
    gateway: config.PAYMENT_GATEWAY,
    // 005:T016: the checkout's payment outcomes record their push.
    notices: notificationWriter,
    // 006:T016 (FR-716, FR-720): the payment mode T008's «unverified in live mode» is read over, so
    // `programme.pay` and `programme.renew` refuse `payee_unverified` before the gateway in live mode.
    paymentMode: config.PAYMENT_MODE,
    // 006:T039 of specs/006-programme (B-MW integration; FR-766, FR-767): the process's logger, to
    // which `checkout.hold` writes a refusal of the weekly times (ids and the cause).
    log,
    // 006:T056 (FR-805): the hold, Pay and a renewal's payment refused where nothing is payable.
    countries: payableCountries,
    // 006:T059 (FR-807): the summary's price in the hold's country.
    prices: {
      settings,
      countries: pricingCountries,
      terms: pricing.createPriceTerms({ rates: pricing.ratesInForce, discounts: countryDiscounts }),
    },
    quotes,
    // 006:T061 (FR-815): an order of 0 is settled by the confirm job's own step. An app from before
    // `paid` opens the address, a page of the platform's where nothing is paid.
    zeroOrders: createZeroOrders({
      settings,
      notices: notificationWriter,
      quotes,
      log,
      address: new URL(TERMS_PATH, config.API_PUBLIC_ORIGIN ?? `http://localhost:${config.PORT}`)
        .href,
    }),
  }),
  // `sessions.get` and `sessions.join` (T011 of specs/004-sessions): the session read under both
  // accounts' locks, the room and the token through the video port after the commit. The kernel's
  // idempotency keys `sessions.cancellation.request` (T021) and runs `sessions.dispute.raise` (T026).
  sessions: sessionsModule.createSessionsServices({
    transactions: transactionsOver(database),
    settings,
    video: ports.video,
    enrollmentSide,
    store: sessionsModule.sessionsStore,
    idempotency,
    // 005:T016: the cancellation request and its answer record their push.
    notifications: notificationWriter,
    // R3 PR #174 r1 (B nit 2): the remedy offer's no-free-time line at the first attempt.
    log,
  }),
  // `chat.list`, `chat.send` and `chat.attachmentLink` (T037, T038 of specs/004-sessions): the
  // enrollment's parties and status through booking's side (R-301), `chat.send` keyed by the
  // kernel's idempotency, an attachment's link through the storage port (R-SEC-3).
  chat: chat.createChatServices({
    transactions: transactionsOver(database),
    idempotency,
    settings,
    enrollments: enrollmentSide,
    storage: ports.storage,
  }),
  // `teacher.ijazahRequests.*` (T006 of specs/005-certification): the request's service above.
  // `certificates.list` and `.link` (T009 of specs/005-certification): the two parties' signed-off PDF
  // through a signed link under `document_link_ttl_seconds`, never a storage key (R-SEC-3, R-HONEST-6).
  certification: {
    ijazahRequests,
    certificates: certification.createCertificatesService({
      database,
      storage: ports.storage,
      settings,
      log,
    }),
    // 005:T036: `teacher.ijazahRequests.previewImage`, waiting for the worker's picture.
    certificatePreviews: certification.createCertificatePreviewService({
      requests: ijazahRequests,
      previews: certificatePreviews,
      queue: {
        enqueue: async (owner) => {
          const { name, data, options } = previewJobOf(owner);
          await queue().add(name, data, options);
        },
      },
      log,
    }),
  },
  // `reports.create` (005:T011, B47) and `genderFlags.raise` (005:T013, B47): the services above.
  moderation: { reports: userReports, genderFlags },
  // 003:T105: `teacher.dues.get`, the service above.
  teacherDues: payouts.teacher,
  // 005:T029 (FR-632; SRS DEC-142): `notifications.*`, the notification centre, in the account's own zone.
  // 002:T248 (SRS DEC-163): its rows' names and times, read by booking from the caller's own ids.
  notifications: notifications.createNotificationCentre({
    database,
    settings,
    timezoneOf: identity.accountTimezone,
    detailsOf: booking.createNotificationDetails({ settings }).detailsOf,
  }),
  // 006:T026 of specs/006-programme (B-FA; SRS DEC-115; FR-738 to FR-745; kernel.md's `bookFree`
  // row): `booking.assessment.*`, keyed through the kernel's idempotency; session 1 written by
  // sessions' generation at the assessment's plan (one session, numbered 1), and Pay's check of a
  // payable programme order payments' (booking imports neither). No gateway is handed in: the free
  // booking calls none.
  freeAssessment: booking.createFreeAssessmentServices({
    database,
    idempotency,
    settings,
    log,
    generate: (tx, schedule, confirmedAt, leadHours) =>
      sessionsModule.generateForEnrollment(tx, schedule, confirmedAt, leadHours, {
        count: 1,
        firstSequenceNumber: 1,
      }),
    programmeOrders: payments.payableProgrammeOrderAmong,
    countries: payableCountries,
    quotes,
  }),
  // 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-761; kernel.md's `bookAgain` row): a
  // later recitation package with the same teacher, keyed through the kernel's idempotency, Pay's
  // check of a payable programme order payments'. No gateway and no session generation are handed
  // in: `bookAgain` calls neither.
  bookAgain: booking.createBookAgainServices({
    database,
    idempotency,
    settings,
    log,
    programmeOrders: payments.payableProgrammeOrderAmong,
    countries: payableCountries,
    quotes,
    feeKept: payments.assessmentFeeKeptOf,
  }),
};

// The two upload routes (T024, public-pages.md "The uploads route"), each over the surfaces' upload
// helper with the user session resolver, T020's guard and the storage port; the documents route
// encrypts its key with the column cipher (R-DB-8) and refuses an uploader holding
// `document_unreferenced_max_per_user` documents nothing points at, read through the identity and
// catalog modules' pointers (T093, R-API-6). Beside them, over local storage alone, the route that
// serves its signed links (T095).
const documentReferences = [
  identity.createDocumentReferences(database),
  catalog.createDocumentReferences(database),
];
// T147: the one proxy's header, read only from the proxy's own address; the configuration refuses
// the header without the address.
const trustedProxy =
  config.TRUSTED_PROXY === undefined || config.TRUSTED_PROXY_ADDRESS === undefined
    ? {}
    : { trustedProxy: { header: config.TRUSTED_PROXY, address: config.TRUSTED_PROXY_ADDRESS } };
const uploads = {
  sessions: sessions.user,
  guard: { settings, rateLimiter },
  log,
  // T063: an upload's after-commit point flushes over the bus.
  live: liveBus,
  ...trustedProxy,
};
const routes = {
  [verification.DOCUMENTS_UPLOAD_PATH]: verification.createDocumentsUploadRoute({
    ...uploads,
    storage: ports.storage,
    cipher,
    database,
    settings,
    references: documentReferences,
  }),
  [identity.PHOTOS_UPLOAD_PATH]: identity.createPhotoUploadRoute({
    ...uploads,
    storage: ports.storage,
    settings,
    database,
    // T003 of specs/005-certification: the process's one image line, shared with the signature route.
    turns: imageTurns,
  }),
  // The upload route's third use (T038 and T086 of specs/004-sessions): `POST /uploads/chat`, a file of
  // any type sent in an enrollment's chat, its photos cleaned in the one image line (R-SEC-4).
  [chat.CHAT_UPLOAD_PATH]: chat.createChatUploadRoute({
    ...uploads,
    storage: ports.storage,
    transactions: transactionsOver(database),
    enrollments: enrollmentSide,
    turns: imageTurns,
    // 002:T242: a file sent again under its key leaves one message.
    idempotency,
  }),
  // T003 of specs/005-certification: `POST /uploads/signature`, an approved teacher's PNG or JPEG
  // signature decided by content (R-SEC-4), one current row, the old file erased after the commit.
  [catalog.SIGNATURE_UPLOAD_PATH]: catalog.createSignatureUploadRoute({
    ...uploads,
    signatures: teacherSignatures,
    turns: imageTurns,
  }),
  ...filesRoutes(ports.storage),
  // The gateway's signed webhook (T077): its raw body read under the request limit, verified by the
  // payment port, and a recipient event recorded and handed to identity's entries (R-121); an order
  // event recorded and its order moved, a paid one enqueueing `confirm-enrollment` by the payment's
  // id, under that id as the job's (T038, R-214).
  [payments.PAYMENT_WEBHOOK_PATH]: payments.createPaymentWebhookRoute({
    database,
    payment: ports.payment,
    log,
    maxBodyBytes: config.MAX_REQUEST_BODY_BYTES,
    confirmations: {
      enqueue: async (paymentId) => {
        await addOrRetry(
          queue(),
          { name: CONFIRM_ENROLLMENT, data: { paymentId }, jobId: paymentId },
          log,
        );
      },
    },
    // 005:T016: an order's failure records its push on the event's transaction.
    notices: notificationWriter,
    // 006:T013 (R-510, R-DB-8): a saved card's token encrypted on the event's transaction.
    cipher,
  }),
  // The video provider's signed webhook (T012 of specs/004-sessions, R-SESS-7): its raw body read
  // under the request limit, verified through the video port before anything runs, and an
  // attendance event recorded once under its provider id; T065: once it commits, the other
  // participant (both, for the room's end) is sent `session` over the bus.
  [sessionsModule.VIDEO_WEBHOOK_PATH]: sessionsModule.createVideoWebhookRoute({
    transactions: transactionsOver(database),
    video: ports.video,
    log,
    maxBodyBytes: config.MAX_REQUEST_BODY_BYTES,
    live: liveBus,
  }),
  // The stand-in's hosted page (T012, R-213): a route only while the payment port is the stand-in
  // (`PAYMENT_GATEWAY=fake`); it posts its signed events to the webhook above over HTTP.
  ...standInCheckoutRoutes({
    payment: ports.payment,
    rateLimiter,
    log,
    ...trustedProxy,
  }),
};

// The admin module's services behind the administrator surface (T067), bound to the surface's port.
// `admins.add` queues `deliver-admin-invite` with the id alone (R-110), on the queue above.
// 006:T055 (SRS DEC-149): the rates' acts, and their two counts on the admin home.
const exchangeRatesAdmin = pricing.createExchangeRatesAdmin({ idempotency, settings, log });
const adminModuleServices = createAdminServices({
  database,
  settings,
  encryptionKey: config.ENCRYPTION_KEY,
  storage: ports.storage,
  cipher,
  consequences,
  // T016 of specs/004-sessions: the outages' reclassification checks completion (T015) through the
  // one `EnrollmentSide` above, and logs a completion and a refusal.
  enrollmentSide,
  // T073 of specs/004-sessions: the restore's ninth cause `refunded`, payments' read handed in.
  enrollmentPayments: { refundedOf: payments.refundedOf },
  // 006:T048's follow-up (2): a paid month refused its sessions, generated from its case.
  ungeneratedMonths: createUngeneratedMonths({ settings, notices: notificationWriter, log }),
  // T081 of specs/004-sessions (FR-512): `users.delete`, identity's deletion without the
  // re-authentication and without T080's check, on the administrator's transaction.
  userDeletion: services.identity.deletion,
  exchangeRates: (tx) => exchangeRatesAdmin.home(tx),
  // T004 of specs/005-certification (FR-602): `users.setCertificateName`, identity's certificate-name
  // service on the administrator's transaction.
  certificateNames: services.identity.certificateName,
  // T006 of specs/005-certification (P4 (a), Q-A4 (a)): `credentials.correct` re-freezes the
  // corrected credential's open requests on its own transaction, after its conditional write.
  openRequestsRefreeze: {
    refreeze: (tx, credentialId) => ijazahRequests.refreeze(tx, credentialId),
  },
  // 004:T111 (SRS DEC-194): a make-up and a cancelled session told after an administrator's act.
  sessionNotices: notificationWriter,
  log,
  // B39 (the notes under T059 and T064; the owner's decision of 2026-11-11): the kernel's idempotency,
  // keyed on the administrator kind's transaction (`runOn`), for `disputes.revise`,
  // `sessions.review.revise` and `cases.openManual`.
  idempotency,
  // T040 of specs/004-sessions: the two ports of the reads inside an open matter (contracts/kernel.md,
  // "The composition root"), so sessions imports neither verification nor chat (R-301).
  disputeHeldFiles: verification.createDisputeHeldFiles({
    database,
    storage: ports.storage,
    cipher,
    settings,
  }),
  // T088: and the storage port, for the link to a chat file.
  disputeChat: chat.createDisputeChat({
    enrollments: enrollmentSide,
    settings,
    storage: ports.storage,
  }),
  inviteQueue: {
    queue: async (adminId) => {
      await queue().add(DELIVER_ADMIN_INVITE, { adminId });
    },
  },
  // 003:T109 (Q-B4 (a)): the console's «نسخة تجريبية» reads the mode from `home.summary`.
  paymentMode: config.PAYMENT_MODE,
  // T007 of specs/005-certification (Q6 (a)): `ijazahRequests.approve` enqueues generation 0's render
  // after its commit; T032's `ijazahs.rerender` the raised generation (the queue above).
  ijazahRenders: certificateRenders,
  // 005:T013 to T015 (B47; Q-G1 (a)): the administrators' `genderFlags.*`, over the same flag service
  // as the user surface's; the correction's hold release reads payments' order standing (Q-G2 (c)).
  genderFlags,
  orders: payments.orderStandingsOf,
});
// 005:T034 (R1a; SRS FR-SESS-13 as amended, DEC-100; the note under T034): `reports.chat`, an open
// report's enrollment chat, over moderation's `ReportChat` port bound here to chat's
// `createDisputeChat()`, as sessions' `disputeChat` is above, so moderation imports no chat.
const reportChat = moderation.createReportChat({
  // 004:T088: and the storage port, for the link to a chat file.
  chat: chat.createDisputeChat({ enrollments: enrollmentSide, settings, storage: ports.storage }),
});
// 005:T011 (B47): the administrators' `reports.*`, the same report service as the user surface's;
// 005:T034: and `reports.chat`, the read above.
const adminServices = {
  ...adminModuleServices,
  reports: { ...userReports, ...reportChat },
  // 003:T105: `payouts.*`, the service above.
  payouts: payouts.admin,
  // 006:T008 (Q-7 (a)): `programmes.decide`, keyed on the kind's transaction; the close hook's card
  // entry is payments' (T013: the card row deleted).
  // 006:T018 (FR-727): and `programmes.queue` and `programmes.get`, over payments' reads: the
  // payee, the month's orders (`cardSaved`), every order of the enrollment, and whether an
  // `assessment` release is written.
  programmes: {
    ...booking.createProgrammeDecisions({
      idempotency,
      settings,
      deleteProgrammeCard: payments.deleteProgrammeCard,
      paidAdditions: payments.paidAdditionsOf,
      log,
      // 006:T021 (SRS DEC-113; B-P4, Q-1 (a) amended; kernel.md 006:T021): a `charge_unknown`
      // decision's payments entries: the month's orders, the order's lock and status, the expiry.
      charges: {
        monthOrders: payments.programmeMonthOrdersOf,
        lockOrder: payments.lockedAutomaticOrderStatus,
        expireOrder: payments.expireAutomaticOrder,
      },
      // 006:T079 (SRS DEC-183): no case opens for a fee already refunded whole.
      feeStands: payments.assessmentFeeStandsOf,
    }),
    ...booking.createProgrammeAdminReads({
      settings,
      payments: {
        payee: programmePayee,
        monthOrders: payments.programmeMonthOrdersOf,
        ordersOf: payments.enrollmentOrdersOf,
        feeStands: payments.assessmentFeeStandsOf,
        feeKept: payments.assessmentFeeKeptOf,
        assessmentReleased: async (tx, enrollmentId) =>
          (await payments.releasesOf(tx, [enrollmentId])).some(
            ({ milestone }) => milestone === 'assessment',
          ),
      },
    }),
  },
  // 006:T025 of specs/006-programme (B-FA; SRS DEC-115; FR-735 to FR-737, FR-759): `freeOffers.*`,
  // a track's free offer turned on and off and an allowance's correction, keyed on the kind's
  // transaction, the track's fee and numbers read through the settings.
  freeOffers: booking.createFreeOfferAdmin({ idempotency, settings, log }),
  // 004:T090 of specs/004-sessions (R3; the owner's B1 (a1) of 2026-12-14): `sessions.moveRequests
  // .withdraw` (frees the held time) and `.return` (back to its sender's weekly count), keyed on the
  // call's transaction, booking's half through the bound `EnrollmentSide`.
  moveRequestsAdmin: sessionsModule.createMoveRequestsAdmin({
    enrollments: enrollmentSide,
    idempotency,
    log,
  }),
  // R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended): `chatBlocks.*`, a user's or an enrollment's
  // chat blocks, read audited, and the administrator's lift with its reason.
  chatBlocks: chat.createChatBlockAdministration({ settings }),
  // 006:T055 to T057 (FR-817): `exchangeRates.*`, `pricingCountries.*` and `discounts.*`, each act
  // with its reason.
  exchangeRates: exchangeRatesAdmin,
  pricingCountries: pricing.createPricingCountriesAdmin({
    idempotency,
    gateway: ports.payment,
    log,
    reasons: pricingReasons,
  }),
  countryDiscounts: pricing.createDiscountAdministration({
    settings,
    paidAdditions: payments.paidAdditionsOf,
    log,
    reasons: pricingReasons,
  }),
  // 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-125; owner-decisions §C3 23):
  // `enrollments.cancelTimeRequest` and `.returnTimeRequest`, keyed on the kind's transaction.
  enrollmentTimeRequests: booking.createTimeRequestAdmin({
    idempotency,
    transactions: { run: (work) => database.$transaction(work) },
    settings,
    log,
  }),
};

const application = await createApplication({
  log,
  // T063: the bus every request's publisher sends on, and the registry `live.events` opens in.
  live: { bus: liveBus, registry: liveRegistry },
  readiness: new ReadinessRepository(database),
  securityHeaders: { allowedOrigins: config.ADMIN_ALLOWED_ORIGINS, mode: config.NODE_ENV },
  maxRequestBodyBytes: config.MAX_REQUEST_BODY_BYTES,
  administration,
  rateLimiter,
  sessions,
  services,
  adminServices,
  // The public pages (T019, ADR 0021 D5): the Terms (T039), the privacy policy (R3 T185) and the
  // web deletion pages (T083).
  webRoutes: {
    [TERMS_PATH]: termsRoute({ settings }),
    [PRIVACY_PATH]: privacyRoute({ phone: config.PUBLIC_SITE_PHONE }),
    // 002:T290: the public site's page, closed until `PUBLIC_SITE` opens it.
    [SITE_PATH]: siteRoute({
      open: config.PUBLIC_SITE === 'on',
      supportEmail: config.SUPPORT_EMAIL,
      phone: config.PUBLIC_SITE_PHONE,
      address: config.PUBLIC_SITE_ADDRESS,
      storeUrl: config.PUBLIC_SITE_STORE_URL,
    }),
    ...identity.deleteAccountRoutes({
      deletion: services.identity.deletion,
      supportEmail: config.SUPPORT_EMAIL,
      rateLimiter,
    }),
  },
  routes,
  // The one proxy header whose last hop is the client's address, from the proxy's own address;
  // unset before a host is chosen.
  ...trustedProxy,
});
// 002:T181 (Q-7 (a)): on API_BIND_ADDRESS when set (127.0.0.1 behind a proxy on the same host),
// else on every interface, which the phone on the same network needs in development.
await (config.API_BIND_ADDRESS === undefined
  ? application.listen(config.PORT)
  : application.listen(config.PORT, config.API_BIND_ADDRESS));
log.info({ port: config.PORT }, 'Listening');

// Once, however many signals arrive: every live stream ended first (T063, FR-429, the owner's
// hard condition: `server.close()` would wait on an open stream), then the application stops
// listening and closes (Nest's shutdown hooks hear it), then the queue when an add opened it
// (T067, T038), then the rate limiter's, the marks' and the waiting sign-ins' Redis clients
// (002:T154, T285), then the database, the calls' pool before the settings' (002:T217);
// exit 0 when all closed, 1 when any failed (T173).
onShutdown(
  apiStopSequence({
    live: liveRegistry,
    application,
    afterwards: [
      () => jobQueue?.close(),
      () => rateLimiter.close(),
      () => marks.close(),
      () => signInRequests.close(),
      () => certificatePreviews.close(),
      () => closeDatabase(database),
      () => closeDatabase(settingsDatabase),
    ],
  }),
  { log },
);
