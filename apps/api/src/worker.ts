// Queue process entrypoint (T008, T112). Imports the SAME modules as main.ts so no background job
// carries its own divergent copy of a rule. Every job satisfies a double-run assertion (R-API-14, FR-052).
//
// `loadConfigOrExit` is the first call (note under T015), so the worker refuses an invalid
// configuration exactly as the request process does (T093). Everything else is loaded only after it
// returns. Then reporting is started (T111), the logger created (T100), the database client opened
// (T102), the admin module's settings reader bound (T113), each port's provider selected (T121),
// the column cipher and every `_encrypted` column bound for the re-encryption sweep (T155), the
// purge stores of both modules bound for the three purge sweeps (T025), the verification module's
// store of unreferenced documents over the identity and catalog modules' pointers (Phase 1's T093),
// the admin module's invites with the email port and the invite marks for `deliver-admin-invite`
// (T066), the stores of deleted people's files for `erase-deleted-files` (B16), `confirm-enrollment`
// over the database and the settings reader (T039), the two expiry sweeps (T040), the time zone
// re-resolution over the kernel's record of its runs, added once at start (T048), `evaluate-sessions`
// over sessions' completion and booking's `EnrollmentSide` (T014, T015), identity's deletion over
// the deletion's composition shared with main.ts for `erase-deleted-accounts` (R1 T206), every sweep
// registered on its schedule, and the queue's deliveries run through the registered jobs (T112).
//
// The worker is a plain composition, not a Nest application context: no job resolves anything by
// injection, so each is handed what it needs here, and `dev:worker` runs this file under `tsx`.
import { loadConfigOrExit } from './platform/config/config.module.js';
import type { Job } from './jobs/job.js';

const config = loadConfigOrExit();

const [
  { initReporting },
  { createLogger },
  { closeDatabase, openDatabase },
  { onShutdown },
  { requireSettingsReader },
  admin,
  identity,
  verification,
  payments,
  { createColumnCipher },
  { IdempotencyService },
  { IdempotencyRepository },
  { expireIdempotencyKeys },
  { reencryptColumns },
  { purgeOtpCodes },
  { purgeStalePushTokens },
  { purgeExpiredSessions },
  { purgeUnreferencedDocuments },
  { eraseDeletedFiles },
  { deliverAdminInvite },
  { createRedisSingleUseMarks },
  catalog,
  booking,
  { selectPorts, selectPushPort },
  queueing,
  { CONFIRM_ENROLLMENT, confirmEnrollment },
  { expireHolds },
  { expirePendingPayments },
  { RERESOLVE_SESSION_INSTANTS, reresolveSessionInstants },
  { jobRunsOver },
  sessions,
  { evaluateSessions },
  { expireCancellationRequests },
  { advanceRemedies },
  { purgeChat },
  { closeSlotHolds },
  { eraseKeptData },
  // T005 of specs/005-certification: the push delivery job, its module and the generated copy.
  { deliverNotification, pushCopyRenderer, DELIVER_NOTIFICATION },
  notifications,
  { copyOf },
  // T008 of specs/005-certification: the certificate's rendering; R1 T206: its enqueue, as main.ts's.
  { certificateRenderSteps, renderCertificate, RENDER_CERTIFICATE, renderCertificatePayload },
  // 005:T036: the ijazah request's preview, where it waits and what it prints.
  { renderCertificatePreview },
  { createRedisCertificatePreviews },
  { createCertificatePreviewSource },
  // 004:T099: the standing blocks a renewal carries (`programmeSweepOver`).
  chat,
  // 003:T105 (track 2, B-M2): the due sweep of the releases of the teachers' shares.
  { releaseTeacherShares },
  // 005:T017 (B48): the reminder sweep and the re-send of a lost enqueue.
  { sendReminder },
  // R1a (002:T176): the identity documents' retention sweep.
  { eraseIdentityDocuments },
  // 006:T015 (R-508): the programmes' sweep and its composition.
  programmeJobs,
  // 006:T025 (B-FA; SRS DEC-115, FR-737): the free offers' end at their end date.
  { endFreeOffers },
  // 006:T041 (B-MW lane e1; SRS DEC-125): the time requests' sweep.
  { expireTimeRequests },
  // R1 T206 (lane B6's Q3): the deletion sweep and the deletion's composition, shared with main.ts.
  { eraseDeletedAccounts },
  { composeAccountDeletion },
  // R1 T205 as amended: the Terms notice sweep.
  { mailTermsNotice },
  // 006:T055 to T058 (SRS §3.6.4; ADR 0031): the rates and the discounts, the fetch and its source.
  pricing,
  { fetchExchangeRates },
  { createExchangeRatePort },
  // 002:T221: the worker's beat to the outside alarm.
  { beatHeartbeat },
] = await Promise.all([
  import('./platform/errors/reporting.js'),
  import('./platform/logging/logger.js'),
  import('./platform/db/prisma.repository.js'),
  import('./platform/lifecycle/shutdown.js'),
  import('./platform/settings/settings-reader.js'),
  import('./modules/admin/index.js'),
  import('./modules/identity/index.js'),
  import('./modules/verification/index.js'),
  import('./modules/payments/index.js'),
  import('./platform/crypto/encryption.js'),
  import('./platform/idempotency/idempotency.service.js'),
  import('./platform/idempotency/idempotency.repository.js'),
  import('./jobs/expire-idempotency-keys.js'),
  import('./jobs/reencrypt-columns.js'),
  import('./jobs/purge-otp-codes.js'),
  import('./jobs/purge-stale-push-tokens.js'),
  import('./jobs/purge-expired-sessions.js'),
  import('./jobs/purge-unreferenced-documents.js'),
  import('./jobs/erase-deleted-files.js'),
  import('./jobs/deliver-admin-invite.js'),
  import('./platform/redis/single-use-marks.js'),
  import('./modules/catalog/index.js'),
  import('./modules/booking/index.js'),
  import('./platform/ports/ports.module.js'),
  import('./jobs/queue.js'),
  import('./jobs/confirm-enrollment.js'),
  import('./jobs/expire-holds.js'),
  import('./jobs/expire-pending-payments.js'),
  import('./jobs/reresolve-session-instants.js'),
  import('./platform/idempotency/job-runs.repository.js'),
  import('./modules/sessions/index.js'),
  import('./jobs/evaluate-sessions.js'),
  import('./jobs/expire-cancellation-requests.js'),
  import('./jobs/advance-remedies.js'),
  import('./jobs/purge-chat.js'),
  import('./jobs/close-slot-holds.js'),
  import('./jobs/erase-kept-data.js'),
  import('./jobs/deliver-notification.js'),
  import('./modules/notifications/index.js'),
  import('./platform/web/copy.js'),
  import('./jobs/render-certificate.js'),
  import('./jobs/render-certificate-preview.js'),
  import('./platform/redis/certificate-previews.js'),
  import('./modules/certification/index.js'),
  import('./modules/chat/index.js'),
  // 003:T105 (track 2, B-M2).
  import('./jobs/release-teacher-shares.js'),
  import('./jobs/send-reminder.js'),
  // R1a (002:T176).
  import('./jobs/erase-identity-documents.js'),
  // 006:T015.
  import('./jobs/advance-programmes.js'),
  // 006:T025.
  import('./jobs/end-free-offers.js'),
  // 006:T041.
  import('./jobs/expire-time-requests.js'),
  // R1 T206.
  import('./jobs/erase-deleted-accounts.js'),
  import('./account-deletion.js'),
  // R1 T205 as amended.
  import('./jobs/mail-terms-notice.js'),
  import('./modules/pricing/index.js'),
  import('./jobs/fetch-exchange-rates.js'),
  import('./platform/ports/exchange-rate/index.js'),
  import('./jobs/beat-heartbeat.js'),
]);

// R3 T183 (Q-B3 (a), the owner's «worker أ»): the crash reports' environment and release, as the API's.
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
// 002:T217: the settings reader's own small pool, as main.ts opens it.
const settingsDatabase = openDatabase(config.DATABASE_URL, {
  ...databaseLimits,
  poolMax: config.DATABASE_SETTINGS_POOL_MAX,
});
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

// Every operational number a job reads comes through this reader (FR-034); the worker refuses to
// start without one. No value is read here: the store is filled by the seed (T074), and an empty
// store still boots; it is reported instead, just below.
const settings = requireSettingsReader(admin.createSettingsReader(settingsDatabase));
// 002:T180: one warn line `settings_missing` names every registry key no row holds (a deploy that
// skipped `pnpm db:seed`), or `settings_report_failed` the failed read; it never stops the boot.
await admin.reportMissingSettings(database, log);

// Each port's provider is chosen here, once, from the configuration (T121, FR-056), and handed to
// each job as it arrives. Push is the notification delivery job's alone (R-API-15).
// 003:T101 (track 2, B-M1): the payment gateway writes its warn line to the process's logger.
const ports = selectPorts(config, log);
const push = selectPushPort(config);

const idempotency = new IdempotencyService({
  store: new IdempotencyRepository(database),
  settings,
});

// The column cipher holds ENCRYPTION_KEY_PREVIOUS only while a rotation runs (T155); every
// `_encrypted` column comes from the module that owns its table (R-API-6).
const cipher = createColumnCipher(config);
const encryptedColumns = [
  ...admin.createEncryptedColumns(database),
  ...identity.createEncryptedColumns(database),
  ...verification.createEncryptedColumns(database),
  ...payments.createEncryptedColumns(database),
];

// The three purge sweeps (T025, FR-107) read their windows through the settings reader and delete
// through the stores of the modules that own the tables; the admin module's store is handed in
// here, as its column is, since a job may not import that module (R-API-4).
const purge = identity.createPurgeStores(database);
const adminSessions = admin.createAdminSessionPurgeStore(database);

// The unreferenced documents (T093): the verification module's store over the identity and catalog
// modules' pointers, the cipher decrypting each key for the one removal through the storage port.
const unreferencedDocuments = verification.createUnreferencedDocuments({
  database,
  cipher,
  references: [
    identity.createDocumentReferences(database),
    catalog.createDocumentReferences(database),
  ],
});

// A deleted person's files whose removal after the deletion's commit failed (B16, decision 1): the
// verification module's erased documents still holding a key and the identity module's deleted
// people still holding a photo key, each removed through the storage port before its key is cleared.
const erasedFiles = [
  verification.createDocumentErasure({ database, cipher, storage: ports.storage }),
  identity.createErasedPhotos(database),
  // 005:T031 (B47, Q-D3 (a)): a teacher's kept signature, the file then the row, once the kept data's
  // erasure is set (the administrator's date or «now»), never at an approved teacher's deletion.
  verification.createKeptSignatureErasure({ database, storage: ports.storage }),
];

// The administrator's invite (T066, R-110): the admin module prepares each mail, the link pointing
// at the panel's origin, and the job marks each one sent in Redis so a redelivery sends nothing more.
const adminInvites = admin.createAdminInvites({
  database,
  settings,
  encryptionKey: config.ENCRYPTION_KEY,
  panelOrigin: config.ADMIN_PANEL_ORIGIN,
});
const inviteMarks = createRedisSingleUseMarks({
  redisUrl: config.REDIS_URL,
  onError: (error) => log.warn({ err: error }, 'Single-use marks unreachable'),
});
// 005:T036: the ijazah request's previews, whose asks this process draws.
const certificatePreviews = createRedisCertificatePreviews({
  redisUrl: config.REDIS_URL,
  cipher,
  onError: (error) => log.warn({ err: error }, 'Certificate previews unreachable'),
});

// The queue, opened before the jobs: `expire-pending-payments` hands a paid order to
// `confirm-enrollment` on it, added under the payment's id or, when that job failed all its attempts,
// retried (`addOrRetry`, the owner's decision of 2026-11-03), as the webhook's enqueue in main.ts.
const connection = queueing.connectionFor(config.REDIS_URL);
const queue = queueing.openQueue(connection);
const confirmations = {
  enqueue: (paymentId: string) =>
    queueing.addOrRetry(
      queue,
      { name: CONFIRM_ENROLLMENT, data: { paymentId }, jobId: paymentId },
      log,
    ),
};
// 005:T016, T017 (B48): the push producers' one writer, as main.ts binds it: each push enqueued after
// its producer's commit under the notification's id (`addOrRetry`), the same queue `send-reminder`'s
// re-send uses for a lost enqueue.
const notificationQueue = {
  enqueue: (notificationId: string) =>
    queueing.addOrRetry(
      queue,
      { name: DELIVER_NOTIFICATION, data: { notificationId }, jobId: notificationId },
      log,
    ),
};
const notificationWriter = notifications.createNotificationWriter({
  database,
  queue: notificationQueue,
  log,
});

// Sessions' port to booking's enrollments (T008, the note under T015), bound once as main.ts binds
// it, and T015's completion check over it, which every path that settles calls.
// 006:T013 (R-510; SRS DEC-112, Q-B2 (a)): the close hook's card entry, payments', and the log, so a
// programme the worker closes has its card deleted and writes its line as the API's does.
const enrollmentSide = booking.createEnrollmentSide({
  settings,
  // 006:T028, PR #165 r1 Major 1: the close hook opens no renewal; the `advance-programmes` sweep
  // below does, in a transaction of its own (`programmeSweepOver`'s renewals).
  programmes: {
    deleteProgrammeCard: payments.deleteProgrammeCard,
    paidAdditions: payments.paidAdditionsOf,
    log,
  },
});
const completion = sessions.createCompletion({ enrollments: enrollmentSide, settings });

// 006:T060 (FR-808): the frozen quotes, built as main.ts builds them: a renewal the sweep opens, and the
// discount's use a late payment takes again.
const quotes = pricing.createQuotes({
  countries: pricing.createPricingCountries({
    gateway: ports.payment,
    paymentMode: config.PAYMENT_MODE,
  }),
  rates: pricing.ratesInForce,
  discounts: countryDiscounts,
  settings,
  paidAdditions: payments.paidAdditionsOf,
  log,
});

// R1 T206 (SRS DEC-136; lane B6's Q3): identity's deletion, for the `erase-deleted-accounts` sweep,
// built as main.ts builds it: over the one composition of its consequences, file erasures, file hold
// and refusals' counts (`account-deletion.ts`), the ports, the cipher and the idempotency above. An
// ijazah's render is enqueued on this process's queue as main.ts enqueues it. The invites' marks are
// the process's single-use marks; the worker binds no live bus (it publishes nothing live) and no
// failed-code cap (it issues no code).
const certificateRenders = {
  enqueue: async (ijazahId: string, generation: number): Promise<void> => {
    await queueing.addOrRetry(
      queue,
      {
        name: RENDER_CERTIFICATE,
        data: renderCertificatePayload(ijazahId, generation),
        jobId: `${ijazahId}-${generation}`,
      },
      log,
    );
  },
};
const accountDeletion = composeAccountDeletion({
  database,
  settings,
  cipher,
  storage: ports.storage,
  idempotency,
  log,
  renders: certificateRenders,
  nameNotices: notificationWriter,
});
const identityServices = identity.createIdentityServices({
  database,
  settings,
  encryptionKey: config.ENCRYPTION_KEY,
  cipher,
  marks: inviteMarks,
  signIn: ports.signIn,
  email: ports.email,
  storage: ports.storage,
  log,
  payment: ports.payment,
  idempotency,
  ...accountDeletion.identity,
});

// Every job the worker runs, each handed what it reads. A job is added here by the task that writes it.
const jobs: readonly Job[] = [
  expireIdempotencyKeys(idempotency),
  reencryptColumns({ cipher, columns: encryptedColumns, log }),
  purgeOtpCodes({ store: purge.otpCodes, settings }),
  purgeStalePushTokens({ store: purge.pushTokens, settings }),
  purgeExpiredSessions({ stores: { user: purge.userSessions, admin: adminSessions }, settings }),
  purgeUnreferencedDocuments({
    store: unreferencedDocuments,
    storage: ports.storage,
    settings,
    log,
  }),
  // T004 of specs/004-sessions (FR-487): a held owner's files wait for the last open matter.
  eraseDeletedFiles({
    stores: erasedFiles,
    storage: ports.storage,
    held: (userIds) => booking.heldFileOwnersAmong(database, userIds),
  }),
  deliverAdminInvite({ invites: adminInvites, email: ports.email, marks: inviteMarks }),
  // A paid order's confirmation (T039, R-215): the modules' entries on the job's transactions, the
  // hold's terms and the first session's lead read through the settings reader.
  // 005:T016: each attempt records `payment_confirmed` on its own transaction's list.
  confirmEnrollment({ database, settings, notices: notificationWriter, log, quotes }),
  // The expiry sweeps (T040, FR-364), every minute: the holds with no enrollment, booking's; the
  // orders past their expiry, the holds with an enrollment, and the hand-off of a paid order whose
  // confirmation was lost, payments', reading `checkout_confirmation_timeout_seconds`.
  // 005:T016: a page's `payment_expired` pushes on that page's transaction.
  expireHolds({ database, notices: notificationWriter }),
  // 002:T221: one report of a paid order still unconfirmed five minutes after its event.
  expirePendingPayments({ database, settings, confirmations, notices: notificationWriter, log }),
  // The time zone re-resolution (T048, R-210, ADR 0009 D3), daily and once at start below: it runs
  // when `process.versions.tz` differs from its last run's, kept by the kernel in `idempotency_keys`,
  // and stops, with one log line, when it sorts before it (003:T092).
  reresolveSessionInstants({ database, runs: jobRunsOver(database), settings, log }),
  // The sessions' sweep (T014, R-306), every minute: a cancelled session's room ended in its join
  // period, then every session due settled under its enrollment's and its own locks, then (T067)
  // every room due a close at its scheduled end plus the grace ended.
  evaluateSessions({
    database,
    settings,
    enrollments: enrollmentSide,
    completion,
    video: ports.video,
    log,
  }),
  // The cancellation requests' expiry (T022 of specs/004-sessions, FR-458), every minute: a request
  // still pending at its session's start written expired under its enrollment's lock.
  // 004:T090 (R3): the settings, for `move_request_notice_hours`, the lapse before the earlier time.
  expireCancellationRequests({ database, settings, enrollments: enrollmentSide, log }),
  // The remedies' sweep (T028 of specs/004-sessions, FR-462 to FR-464), every minute: each session owed
  // a make-up offered its remedy once its outcome is final, frozen remedies offered again, and the
  // completion check, which an open student_suspended or admin_cancellation case holds (Q3 (a)).
  // 004:T111 (SRS DEC-194): each make-up offered or booked by it is told.
  advanceRemedies({
    database,
    settings,
    enrollments: enrollmentSide,
    completion,
    notices: notificationWriter,
    log,
  }),
  // The chat purge (T039 of specs/004-sessions, FR-492), daily: each ended enrollment's chat once its
  // last disputable session's window and `chat_retention_days` have passed and nothing is open on
  // it, under its lock; the files removed after the commit and retried by the next run.
  purgeChat({ database, settings, storage: ports.storage, log }),
  // The held slots' hold ends (T074 of specs/004-sessions, FR-505), hourly at minute 35: each held
  // closing whose hold ran out by its date gets one `slot_hold_ended` row, under its enrollment's lock;
  // nothing else changes.
  closeSlotHolds({ database, settings, log }),
  // A deleted teacher's kept data erased on its date (T077 of specs/004-sessions, FR-509), daily at
  // 04:25 ⚠️ automatic and final: each profile whose `kept_erase_at` passed, one per transaction, under
  // its lock and its kept documents' locks; the files are left to `erase-deleted-files`.
  eraseKeptData({ database, log }),
  // R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended; ADR 0015 as amended), daily at 04:55
  // ⚠️ automatic and final: each closed account whose `account_deletion_grace_days` have passed, one
  // per transaction under its lock, judged again on the database's clock, the two refusals asked
  // again, then T080's erasure and its work after the commit (the consequences, the files, Apple's
  // revoke, the confirmation mail); a refused one stays closed for the next run.
  eraseDeletedAccounts({ database, settings, deletion: identityServices.deletion, log }),
  // R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143, §3.14 as amended),
  // hourly at minute 20 ⚠️ automatic, to every user, and a sent mail cannot be taken back: once
  // `terms_version` is raised, each active account that has not accepted it, with no deletion pending,
  // is mailed once that the Terms change and when (the raise plus `terms_notice_days`), with the
  // page's link on `WEB_PUBLIC_ORIGIN`, else `API_PUBLIC_ORIGIN` (neither: no mail); at most `terms_notice_mail_daily_cap` a UTC
  // day, nothing while `terms_notice_mail_enabled` is off; one info line of ids and the version each.
  mailTermsNotice({
    database,
    settings,
    email: ports.email,
    origin: config.WEB_PUBLIC_ORIGIN ?? config.API_PUBLIC_ORIGIN,
    log,
  }),
  // T005 of specs/005-certification (FR-620, R-405, R-406): one notification's push, enqueued by the
  // writer after its producer's commit; idempotent on `pushed_at`; the kind's fixed text in the user's
  // language from the generated copy (checked at start, every text present); a push that the other party
  // waits (005:T052) is dropped at minute 15, the join window and the wait after it (004:T110); ⚠️ the
  // tokens the provider no longer accepts removed through identity, automatically and for good.
  deliverNotification({
    notifications: notifications.createNotificationDeliveries(database),
    recipients: identity.createPushRecipients({ database, cipher }),
    push,
    render: pushCopyRenderer({ ar: copyOf('ar'), en: copyOf('en') }),
    settings,
    sessionStartOf: (userId, sessionId) => sessions.scheduledStartOf(database, userId, sessionId),
    log,
  }),
  // T008 of specs/005-certification (FR-606, R-401; Q6 (a)): one ijazah's certificate, enqueued after
  // the approval's (T007) or the re-render's (T032) commit with its generation; the PDF under
  // `certificates/<ijazahId>/<generation>.pdf`, marked under the ijazah's lock only while that
  // generation is current. ⚠️ automatic: a newer generation's file replaces the older one, which is
  // removed after the commit; a missing signature copy leaves the ijazah unrendered (`signature_missing`).
  renderCertificate({
    steps: certificateRenderSteps(database),
    storage: ports.storage,
    typstBin: config.TYPST_BIN,
    log,
  }),
  // 005:T036 (FR-603, FR-IJAZAH-15): the picture a Teacher sees before sending an ijazah request, after
  // every other job. ⚠️ automatic: an ask nobody waits for is skipped; nothing is stored.
  renderCertificatePreview({
    previews: certificatePreviews,
    source: createCertificatePreviewSource(database),
    storage: ports.storage,
    typstBin: config.TYPST_BIN,
    log,
  }),
  // 003:T105 (track 2, B-M2; ADR 0025 D2, SRS DEC-81): the releases of the teachers' shares, hourly at
  // minute 35 (close-slot-holds' schedule): each release due by its milestone written once (rule 62),
  // one info line of ids and the milestone. ⚠️ automatic: it records a release as due for an
  // administrator to execute in the gateway's dashboard; it moves no money and calls no gateway (N1).
  releaseTeacherShares({ database, settings, log }),
  // 005:T017 (FR-619, FR-622, FR-BOOK-8; R-407; SRS DEC-74), every minute ⚠️ automatic: each party's
  // reminder once per (session, user, offset) from the committed instants, then (005:T052) one push to a
  // party who has not entered a session the other waits in, then the unpushed
  // notifications between `notification_requeue_after_minutes` and `_max_age_minutes` old queued again.
  sendReminder({
    database,
    settings,
    writer: notificationWriter,
    queue: notificationQueue,
    log,
  }),
  // R1a (002:T176; SRS §3.14, DEC-100, DEC-67; Q-3 (a)), daily at 04:40 ⚠️ automatic: each identity
  // document on a live account marked erased once `identity_document_retention_days` have passed
  // since its decision (a rejected or banned application's, a ban never before its restore window;
  // a satisfied or replaced request's), a teacher once approved excepted, one held by an open matter
  // left; the file then removed by `erase-deleted-files`, the same `held` as its own.
  eraseIdentityDocuments({
    database,
    settings,
    held: (userIds) => booking.heldFileOwnersAmong(database, userIds),
    log,
  }),
  // 006:T055 (FR-809; ADR 0031 D8), every hour at :15 ⚠️ automatic: the day's exchange rates, asked
  // once a day of the source, and the alert of a stale one.
  fetchExchangeRates({ database, source: createExchangeRatePort(config), settings, log }),
  // 006:T015 (FR-714, FR-717, FR-721; R-508, R-509; SRS DEC-110, DEC-113; Q-1 (a), Q-3 (a), Q-8 (a);
  // the owner's Q-B3 (a), DEC-112), every minute ⚠️ automatic: the programmes' sweep. The windows'
  // step (T008: the `no_offer` and `pay_blocked` items, the lapse), with payments' «unverified in
  // live mode» over `PAYMENT_MODE`, its card entry and its orders (A-1, «pending»); the month steps
  // (the due charge, the retries, the `charge_unknown` item, the pause), with payments' month reader
  // and its automatic charge, whose answers are recorded through the webhook's own order branch (the
  // same confirmations and pushes as the webhook's). A charge is sent after its step's commit, once.
  programmeJobs.advanceProgrammes({
    sweep: programmeJobs.programmeSweepOver({
      database,
      settings,
      log,
      payee: payments.createProgrammePayee({ paymentMode: config.PAYMENT_MODE, cipher }),
      deleteProgrammeCard: payments.deleteProgrammeCard,
      paidAdditions: payments.paidAdditionsOf,
      quotes,
      // 004:T099: a renewal carries the student's and the teacher's standing chat blocks (R-208).
      chatBlocks: chat.enrollmentChatBlocks,
      orders: payments.checkoutOrdersAmong,
      monthOrders: payments.programmeMonthOrdersOf,
      // 006:T079: an awaited offer's, to the teacher; 005:T054: an opened renewal's, to the student.
      offerNotices: notificationWriter,
      charges: payments.createProgrammeCharges({
        database,
        payment: ports.payment,
        cipher,
        gateway: config.PAYMENT_GATEWAY,
        paymentMode: config.PAYMENT_MODE,
        settings,
        log,
        confirmations,
        notices: notificationWriter,
      }),
    }),
    log,
  }),
  // 006:T025 of specs/006-programme (B-FA; SRS DEC-115, FR-737; the owner's change to lane f's Q-f4,
  // 2026-12-01), every minute ⚠️ automatic: each open free offer whose end date has passed ended
  // (`end_date`, no administrator) under the track's key and its row, one info line and one
  // `audit_logs` row `free_offer.ended_on_date` by the offer's `started_by`, through the admin
  // module's writer; the panel's offers list shows it.
  endFreeOffers({
    ends: booking.createFreeOfferEnds({
      transactions: { run: (work) => database.$transaction(work) },
      audit: admin.createAuditWriter(),
      log,
    }),
  }),
  // 006:T041 of specs/006-programme (B-MW lane e1; SRS DEC-125; owner-decisions §C3 24), every minute
  // ⚠️ automatic: each open time request expired at its window's end, paused while a party is
  // suspended and restarted in full on the restore, closed as refused when its enrollment ends or its
  // proposed time is deactivated, one info line of ids and the reason each.
  expireTimeRequests({
    requests: booking.createTimeRequests({
      idempotency,
      transactions: { run: (work) => database.$transaction(work) },
      settings,
      log,
    }),
  }),
  // 002:T221 (the owner's decision 17), every five minutes ⚠️ automatic: one call to the outside
  // service that alarms when the worker, or Redis, stops; registered only with its address set.
  ...beatHeartbeat({ url: config.WORKER_HEARTBEAT_URL, log }),
];

await queueing.scheduleSweeps(queue, jobs);
// ADR 0009 D3: the worker reads the time zone data version at its start, so the re-resolution runs
// once now, through the queue (its retries and failure reporting), besides its daily schedule.
await queue.add(RERESOLVE_SESSION_INSTANTS, {});
const worker = queueing.startWorker({
  connection,
  jobs,
  log,
  concurrency: config.QUEUE_CONCURRENCY,
});
log.info({ queue: queueing.QUEUE_NAME, jobs: jobs.length }, 'Worker started');

// A deploy stops the process with SIGTERM: the running delivery finishes before the worker closes,
// and an unfinished one is delivered again, which is safe because every job is idempotent. The
// sequence runs once however many signals arrive, and the process exits with its outcome (T173).
onShutdown(
  async () => {
    await worker.close();
    await queue.close();
    // 002:T154: the invites' marks, once no delivery runs.
    inviteMarks.close();
    certificatePreviews.close();
    await closeDatabase(database);
    await closeDatabase(settingsDatabase);
  },
  { log },
);
