# Ijazah — System Architecture

_Version 3.2 · Companion to SRS v1.4, ERD v1.15, Constitution 2.6.2 · September 2026_
_Adds ports-and-adapters for external capabilities. Supersedes v3.0. Amended by [ADR 0007](adr/0007-direct-gateway-checkout.md): direct gateway checkout with 0% commission and zero custody, payment port and payments module, post-approval payout gate; by [ADR 0005](adr/0005-phase-0-document-amendments.md): eleven modules with unified table ownership, worker as a second process of the API, `surfaces/` router directory, per-path coverage floor, `develop` as the integration branch; by [ADR 0009](adr/0009-reresolve-sessions-on-tzdata-change.md): a session's local time is the schedule and its UTC instants are recomputed when time zone rules change; and by [ADR 0010](adr/0010-database-refuses-double-booking.md): the database refuses double booking, the slot hold outlives the gateway order, and the payment port can cancel an unpaid order._
_Amended 2026-10-18 by the Phase 1 ERD pass and document pass (batch B3, [PR #78](https://github.com/SaifElsayed/Ejazah/pull/78), `specs/002-identity/`, tasks T014 and T015): §3.2 gains the sign-in port and §3.4 counts seven ports; §4 lists the six Phase 1 tables under their modules; §7.2 states the caller kinds Phase 1 adds; §12 says what `/ready` checks today; §14 names the secret nets that exist._
_Amended 2026-11-05 by Phase 3's plan (`specs/004-sessions/`, T106 of `specs/003-booking/tasks.md`; the owner's approval of 2026-11-05): §3.4 shows the video port as it stands and names the LiveKit adapter Phase 3 writes (ADR 0003 D2); §4 gives `sessions` its two new tables and states the module graph Phase 3 builds, with the `EnrollmentSide` port; §11 makes the evaluation delay a setting (R-SESS-2 as amended)._
_Amended 2026-11-05 by Phase 3's analysis (`specs/004-sessions/plan.md`, «Decisions on the analysis»; the owner's decisions): §4's Phase 3 graph gains `verification` → `sessions` and the `DisputeChat` port; the header names constitution 2.5.1 (ADR 0022)._
_Amended 2026-11-06 by Phase 3's fifth analysis (`specs/004-sessions/plan.md`, «Decisions on the fifth analysis»; the owner's decisions of 2026-11-06): §4's Phase 3 graph names the `DisputeHeldFiles` port (sessions declares it, verification implements it) and identity's `FileHold` port (identity declares it, booking implements it), the sixth and seventh dependencies handed in against the arrows (D1); the header names constitution 2.6.1._
_Amended 2026-11-05 by the live channel (`specs/004-sessions/research.md` R-324; the owner's decision): §3.2's chat row says Server-Sent Events through tRPC subscriptions instead of WebSocket; §4 places the live channel in the kernel, with no new module edge, and says why it is one process for now._

## 0. How to use this document

You have no tech lead. This document is the tech lead. When two of you disagree about where something goes, the answer is here. If it isn't here, that's a gap — raise it, decide it together, write it down. Never settle it silently at the keyboard.

Read §1, §2 and §3 before writing any code. All three of you. §3 in particular, because it's the part that decides whether "modular" makes this codebase easier or harder to work in.

## 1. The shape of this system

A modular monolith in a monorepo. One repository, one database, one schema, three deployable applications — of which the API runs as two processes (request and worker).

Not microservices — deliberately.

Modules are drawn where service boundaries would go if you ever split them out. That's the point: extraction stays possible without being paid for now.

### The ten principles

1. **The server decides. The client displays.** Every rule is enforced server-side. A hidden button is a courtesy, never a control.
2. **The platform never holds money. It routes it.** The student pays the gateway; the gateway settles the net straight to the teacher's payout account; the platform takes 0% and keeps only a record of what the gateway did. No wallet, no ledger, no balance, no escrow. A payment is "confirmed" only when the gateway's signed webhook says so, or, for an automatic charge only, the gateway's authenticated answer to the platform's own inquiry ([ADR 0026](adr/0026-inquiry-answer-confirms-an-automatic-charge.md)) — never from a client redirect, a toggle or an upload (R-HONEST-1, ADR 0007).
3. **Store what happened, derive what is true.** Derived values that get stored will drift, and you won't notice until someone shouts.
4. **Snapshot anything a parent can change.** If a mutable row could rewrite history, copy what you need at the time it mattered.
5. **Every external call is idempotent and retryable.** Webhooks arrive twice. Networks time out after success. Users double-tap.
6. **One concept, one place.** One function decides gender pairing. One decides whether an enrollment may generate sessions. One resolves slots to UTC. One file defines a colour.
7. **Modules own their data.** A module reaches into another's tables only through that module's public entry point. Lint-enforced.
8. **Abstract across boundaries, not within them.** A port exists for things that cross to the outside world or have a real second implementation. Never for your own domain. See §3.
9. **Structured, not clever.** Real patterns applied consistently. If you can't explain a file to the other two in a minute, rewrite it.
10. **If the spec doesn't say, stop.** Don't invent business rules while coding. Raise it, decide it, write it down, then implement.

## 2. Containers

| Container | Technology                                    | Responsibility                                            |
| --------- | --------------------------------------------- | --------------------------------------------------------- |
| Mobile    | Expo · React Native · TypeScript · NativeWind | Student and Teacher. One binary, one store listing.       |
| Admin     | Vite · React · shadcn/ui                      | Internal operations. Arabic and English, the app's design system (ADR 0014). |
| API       | NestJS · tRPC                                 | All business logic. The only thing touching the database. |
| Worker    | NestJS · BullMQ                               | Scheduled and deferred work. Second process of `apps/api` (`src/worker.ts`), same modules. |
| Database  | PostgreSQL · Prisma · one schema              | Single source of truth.                                                                    |
| Queue     | Redis                                         | BullMQ queues and rate limiting only. Slot holds live in Postgres (`slot_holds`).          |

Why the worker is a separate process: a slow PDF render or a stuck notification batch must never block an HTTP request, and a crashed worker must never take the API down. Why it is not a separate application: it imports the same modules as the request process, which is what stops a background job from carrying its own divergent copy of a rule (ADR 0005 D3).

Redis holds nothing whose loss would diverge from the database. A slot hold that disappeared on a cache flush would release a slot a student is in the middle of booking, so holds are rows in `slot_holds` with an expiry job, not keys with a TTL (ADR 0005 D4).

## 3. Ports and adapters — read this carefully

You want modules you can swap. Correct instinct, but it must be applied selectively, or "modular" becomes a maze of indirection where every change requires opening five files to find the code that actually runs.

### 3.1 The rule

A port exists only where there is a real second implementation — one that exists today or is concretely planned.

A port with exactly one implementation, forever, is an extra file, an extra indirection, and an extra thing to understand, buying nothing. That is speculative generality, and it is the specific way a modular codebase becomes an unreadable one.

### 3.2 What is a port — and what is not

| Capability                                          | Port? | Reasoning                                                                                                                                                                                                                                                                                                              |
| --------------------------------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Payment                                             | ✓     | Direct gateway checkout (ADR 0007). The port speaks the domain: create a checkout for an enrollment, verify and parse an inbound event, register a payout recipient, report its status. Gateways are interchangeable on price and KYC reach (OPEN-11); a recording stand-in is the second implementation from day one. |
| Video                                               | ✓     | Daily / LiveKit / Agora are interchangeable; you may switch on price or reliability.                                                                  |
| Push                                                | ✓     | Expo Notifications now, direct FCM/APNs later.                                                                                                        |
| File storage                                        | ✓     | Local disk in dev, S3-compatible in prod. Two implementations from day one.                                                                           |
| Email                                               | ✓     | One-time codes for email verification and password reset (ADR 0012). Providers change on price; a stand-in in development. Built in Phase 1. |
| Sign-in (Google, Apple)                             | ✓     | Identity tokens verified on the server against the providers' published keys (ADR 0012 D2); the device holds no provider secret. The live adapter and the stand-in share one interface (`specs/002-identity/contracts/ports.md`); the stand-in is what development and tests run. Built in Phase 1. |
| SMS / OTP                                           | ✓     | Providers change on price. Trivial interface. Unused in MVP: phone sign-up is deferred (ADR 0012); the port and its stand-in stay.                                                                                                         |
| Exchange rates                                      | ✓     | One published source a day, asked by `fetch-exchange-rates` alone (ADR 0031 D8); a source changes on terms and reach, and the stand-in is what development and tests run. Built in the country batch (amended 2026-12-16). |
| Chat                                                | ✗     | Built in-house on Postgres + Server-Sent Events (tRPC subscriptions on the user surface, `live.events`; amended 2026-11-05, R-324 of `specs/004-sessions/research.md`). A port would abstract your own code from itself. Add one if Stream or Sendbird ever becomes real. |
| Search                                              | ✗     | A filtered Postgres query. The repository already is the port. Moving to Meilisearch means swapping the repository implementation — that seam exists. |
| Profiles, booking, sessions, certification, reviews | ✗     | Core domain. There is nothing to swap them for. Abstracting your own domain behind an adapter is the classic over-abstraction mistake.                |

### 3.3 Why domain modules don't need ports

Your module structure already gives you swappability. A module with a public `index.ts` and a service interface can have its entire internals rewritten — different queries, different algorithm, different tables — without any other module noticing. That is open/closed. Adding an adapter layer on top would be a second seam where one already works.

The distinction that matters: ports abstract **who** you talk to. Modules abstract **how** you do it. You need both, but not in the same place.

### 3.4 How adapters are structured

```
apps/api/src/platform/ports/
├── ports.module.ts                   selects every adapter by config
├── payment/
│   ├── payment.port.ts               the interface — THE contract
│   ├── paymob.adapter.ts             Paymob, the gateway (OPEN-11), Phase 2 (T056)
│   └── fake.adapter.ts               recording stand-in; can be told to fail
├── storage/
│   ├── storage.port.ts               the interface — THE contract
│   ├── local.adapter.ts              development
│   ├── s3.adapter.ts                 deployed environments
│   └── in-memory.adapter.ts          stand-in for tests
├── video/    video.port.ts · livekit.adapter.ts (Phase 3, ADR 0003 D2) · fake.adapter.ts
├── push/     push.port.ts · expo.adapter.ts · fake.adapter.ts
├── email/    email.port.ts · provider.adapter.ts · fake.adapter.ts   (Phase 1, ADR 0012)
├── sign-in/  sign-in.port.ts · live.adapter.ts · fake.adapter.ts      (Phase 1, ADR 0012 D2)
└── sms/      sms.port.ts · provider.adapter.ts · fake.adapter.ts
```

Seven ports: the five of Phase 0, email since ADR 0012, and sign-in since the Phase 1 ports contract (`specs/002-identity/contracts/ports.md`). Selection is configuration, never a code change:

```ts
providers: [
  {
    provide: STORAGE_PORT,
    useClass: config.storageDriver === 's3' ? S3StorageAdapter : LocalStorageAdapter,
  },
];
```

```ts
export interface PaymentPort {
  createCheckout(
    enrollmentId: string,
    amount: Piasters,
    currency: string,
    latestExpiry: Date,
  ): Promise<CheckoutRef>; // order id + hosted checkout URL + the order's expiry, no later than latestExpiry (ADR 0010 D4)
  cancelCheckout(
    gatewayOrderId: string,
  ): Promise<'cancelled' | 'paid' | 'in_progress' | 'unsupported'>; // cancels an unpaid order, moves no money; an order already cancelled or expired answers 'cancelled' (ADR 0010 D6)
  verifyAndParseEvent(rawBody: Buffer, headers: Record<string, string>): Promise<GatewayEvent>; // throws on bad signature
  registerPayoutRecipient(teacherUserId: string, details: PayoutDetails): Promise<RecipientRef>;
  getRecipientStatus(recipientRef: RecipientRef): Promise<'pending' | 'verified' | 'rejected'>;
}

export interface VideoPort {
  createRoom(sessionId: string): Promise<string>; // the provider's room reference
  createSessionToken(sessionId: string, participantUserId: string): Promise<JoinToken>; // Phase 3 adds { validUntil }, the scheduled end; JoinToken carries the session's media key, HMAC-SHA-256 of the session id under the platform's own VIDEO_MEDIA_KEY_SECRET, never sent to the provider (004:T084, SRS DEC-102)
  verifyAndParseParticipantEvent(
    rawBody: Buffer,
    headers: Readonly<Record<string, string | undefined>>,
  ): Promise<ParticipantEvent>; // throws on a bad signature, before any handler (R-SESS-7)
  endRoom(sessionId: string): Promise<void>; // ending an ended room is not an error
}
```

The video port as it stands in `platform/ports/video/video.port.ts` (amended 2026-11-05): there is no `recordParticipantEvent`. The port verifies and reads an attendance event; recording it is the `sessions` module's write, under the unique provider event id (R-SESS-1). Phase 3 widens the event with `room_ended` and the connection, and adds the LiveKit adapter beside the stand-in (`specs/004-sessions/contracts/video.md`).

Three rules that keep ports honest:

1. Every module depends on the port token, never on a concrete adapter. Importing `LiveKitAdapter` outside `platform/ports/video/` is a lint error.
2. The port interface speaks your domain, not the vendor's. `video.createSessionToken(sessionId, userId)` — not `daily.createMeetingToken()`. If vendor concepts leak into the interface, swapping vendors changes every caller, and the port has failed at its only job.
3. Every port has a fake adapter for tests. `InMemoryStorageAdapter`, `FakePaymentAdapter`. This is half the value: your test suite never touches a network.

### 3.5 The payment port specifically

The port has exactly the operations the domain needs and nothing the gateway happens to offer. Note what is absent: no "get balance", no "transfer", no "refund" — the platform holds nothing to balance or transfer, and any reimbursement is an admin decision executed by Platform Administration outside the code path (FR-DISPUTE-6). `cancelCheckout` is not a refund: it cancels an order nobody has paid, so no money moves; a student's new checkout uses it to end the old one (FR-BOOK-12, ADR 0010 D6). If a vendor concept ever appears in this interface, the port has failed at its only job (R-API-5).

The enforcement rule: money-carrying records (gateway order, gross, fee, net) exist only in the `payments` module. Any other module that mentions a wallet, ledger, balance, escrow or payout amount is the bug (R-MONEY-6). `booking` learns that an enrollment is confirmed through `payments` calling its public entry; it never reads a `payments` row.

## 4. Backend modules

Each module has a service (all rules), a repository (all queries), a router (thin tRPC procedures), an `index.ts` (public entry), and a README. Thirteen modules, one per data-model domain (`pricing` the thirteenth, amended 2026-12-16 by the country batch, ADR 0031); the machine-readable form is `packages/config/module-tables.json`, which the table-ownership lint rule reads (R-API-6, ADR 0005 D2).

| Module        | Owns                                                                                                                                                                     | Tables                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| identity      | users, roles, auth, device sessions and provider identities, gender declaration, the visibility predicate (SRS §3.7.1, its one repository filter, R-GENDER-5; amended 2026-11-01), teacher profile record incl. the application state and the payout readiness columns (written via its public entry by `verification` and `payments`) | `users` `user_roles` `teacher_profiles` `otp_codes` `device_push_tokens` `terms_acceptances` `user_sessions` `user_session_retired_tokens` `auth_identities` `banned_identifiers` |
| verification  | teacher applications, documents, admin decisions                                                                                                                         | `verification_documents` `verification_requests`                                                   |
| catalog       | subjects, packages, availability, teacher credentials and the isnad chain under them (ADR 0017), signatures; the discovery cards (search and browse over its own tables, filtered by identity's visible ids; amended 2026-11-01) | `subjects` `teacher_subjects` `packages` `availability_slots` `isnad_entries` `teacher_signatures` `teacher_credentials` |
| booking       | slot holds, enrollments, enrollment confirmation (called by `payments` on a paid event), the outcomes kept for notifications, the discovery router (a card's nearest slot needs holds and enrollments; amended 2026-11-01) | `slot_holds` `enrollments` `enrollment_events` |
| payments      | gateway orders, signed-webhook ingestion (raw-body HTTP endpoint outside tRPC), payout recipient onboarding, the `confirm-enrollment` and `expire-pending-payments` jobs | `payments` `payment_events`                                                                        |
| pricing       | the countries a student may pay from, the exchange rates and their daily fetch, the country discounts and their uses, the quotes a price is frozen in (ADR 0031)                 | `pricing_countries` `pricing_country_overrides` `exchange_rates` `country_discounts` `discount_uses` `price_quotes` |
| sessions      | session generation, live lifecycle, attendance evidence, mutual cancellation, completion, remedies for a session not consumed (ADR 0018), the outage windows and the durable session events (Phase 3, amended 2026-11-05) | `sessions` `session_participant_events` `cancellation_requests` `session_remedies` `session_events` `provider_outages` |
| chat          | in-session messaging, retention, moderation access                                                                                                                       | `chat_messages`                                                                                    |
| certification | the teacher's ijazah requests and their review, ijazah granting, PDF, public verification, bars (amended 2026-11-19, Phase 4's close, 005:T026)                          | `ijazahs` `ijazah_bars` `ijazah_requests`                                                          |
| reviews       | ratings, aggregates, moderation                                                                                                                                          | `reviews`                                                                                          |
| moderation    | disputes, compensation cases (opened automatically on termination), gender flags, reports, admin actions                                                                 | `disputes` `gender_flags` `user_reports`                                                           |
| notifications | templating, delivery, notification centre, the session reminders' one row per (session, user, offset) (amended 2026-11-19, Phase 4's close, 005:T026)                  | `notifications` `session_reminders`                                                                |
| admin         | admin auth with its own sessions and recovery codes, queues, settings, audit log                                                                                         | `admin_users` `audit_logs` `settings` `admin_sessions` `admin_recovery_codes`                      |
| platform      | config (incl. `SUPPORT_EMAIL`, served by `platform.publicConfig`, ADR 0021 D4), logging, errors, db, idempotency, guards, PORTS (§3)                                     | `idempotency_keys` (ADR 0008 D2)                                                                   |

Discovery is not a module: a module owning no tables would have to read another module's tables to do anything, which R-API-6 forbids. The visibility predicate reads only `users` and `teacher_profiles`, so it lives in `identity`'s repository, which also orders and pages the visible teachers; `catalog` filters its own tables by the ids it returns and builds the cards; the discovery router lives in `booking`, whose holds and enrollments give each card its nearest free slot (amended 2026-11-01, the owner's approval of the Phase 2 analysis, C2; `specs/003-booking/` R-201, R-204, R-205). Session generation is triggered by `booking` when an enrollment is marked paid, but the rows are written by `sessions` through its public entry — `booking` never touches the `sessions` table. Certification reads the isnad chain through `catalog`'s public entry. `payments` is the only module with an HTTP endpoint outside tRPC: the gateway's webhook is a plain POST whose raw body must reach the signature check untouched (§8).

**The module graph** (amended 2026-11-04 by Phase 2's document pass, T055 of `specs/003-booking/tasks.md`; the Structure Decisions of `specs/002-identity/plan.md` and `specs/003-booking/plan.md`, research R-207, R-208 and R-219). Whose `index.ts` each module imports, as the code stands at the end of Phase 2; the rows of chat, certification, reviews and notifications as it stands at Phase 4's close (amended 2026-11-19, 005:T026):

| Module                                      | Imports                                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------ |
| identity                                    | none                                                                           |
| verification                                | identity, catalog, booking                                                     |
| catalog                                     | identity                                                                       |
| booking                                     | identity, catalog, sessions                                                    |
| payments                                    | identity, booking                                                              |
| sessions                                    | none                                                                           |
| moderation                                  | identity (005:T011, B47: `visibleTeachers` for a profile report, R-408)        |
| chat                                        | booking, identity, moderation, sessions (Phase 3)                              |
| certification                               | identity, catalog, booking (Phase 4)                                           |
| reviews                                     | none (no code yet)                                                             |
| notifications                               | none; no module imports it (Phase 4: its writer is handed in, below)           |
| admin                                       | any (today identity, verification, catalog, payments); no module imports admin |

The jobs (`apps/api/src/jobs/`, run by the worker) are not a module: each reaches the modules it needs through their entries. `confirm-enrollment` goes through booking, catalog, identity, moderation, payments and sessions; `expire-pending-payments` through booking, moderation and payments; `expire-holds` through booking and payments; `reresolve-session-instants` through booking and sessions. So the compensation case a refused confirmation opens reaches `moderation` from the job, and `modules/payments` imports no moderation (research R-208 lists that edge; the job carries it).

Three dependencies run against these arrows. Each is handed in as a function by a caller above both modules, so no import cycle exists: catalog's `CatalogUse` port (whether a slot or a package is in use) is bound to booking's `createCatalogUse` in `main.ts` (R-207); identity's `AccountConsequences` registry is subscribed to in `main.ts` by verification's document erasure and booking's `terminationSubscriber` (Phase 1's R-121, R-219); and booking's hold functions take payments' `orderStandingsOf` from their callers (payments' checkout, the jobs, the termination subscriber's binding), so booking reads no `payments` row and imports nothing of payments (R-208). An edge that would close a cycle is a design question for the rules below, never an import.

**The graph Phase 3 builds** (amended 2026-11-05, the owner's approval of 2026-11-05; `specs/004-sessions/research.md` R-301). `sessions` imports identity, moderation and catalog; booking adds moderation; chat imports booking and moderation; moderation still imports none. No new edge closes a cycle. Sessions needs booking's enrollments while booking imports sessions, so sessions declares an `EnrollmentSide` port and `main.ts` binds it to booking's `createEnrollmentSide()`, the fourth dependency handed in against the arrows, as catalog's `CatalogUse` is. On Phase 3's analysis (the owner's decisions of 2026-11-05): `verification` adds `sessions`, whose entry gives the user directory's `users.get` the cancellation-request counts (FR-ADMIN-4, FR-CANCEL-5); and the dispute's chat read is a second port sessions declares, `DisputeChat`, bound in `main.ts` to chat's implementation, since `sessions` importing `chat` would close the cycle chat → booking → sessions. On the owner's decisions of 2026-11-05 and 2026-11-06 (R-327; named on Phase 3's fifth analysis, D1): a deleted party's held files are read inside an open matter through a third port sessions declares, `DisputeHeldFiles`, bound in `main.ts` to verification's implementation, since `sessions` importing `verification` would close the cycle verification → sessions; and identity's deletion asks whether a deleted person's files are held through a port identity declares, `FileHold`, bound in `main.ts` to booking's `heldFileOwnersAmong`, since `identity` importing `booking` would close the cycle booking → identity. With `EnrollmentSide` and `DisputeChat` they are the fourth to seventh dependencies handed in against the arrows. On the owner's decision of 2026-11-08 on B35's lane D questions (T016 of `specs/004-sessions/tasks.md`, Q6): the outage windows' list names each window's recorder through a function sessions declares, `AdminNames` (`apps/api/src/modules/sessions/outages.service.ts`), which the admin module hands in from its own `admin_users` (`createAdminServices` in `apps/api/src/modules/admin/index.ts`), since no module imports admin: the eighth dependency handed in against the arrows. On the owner's decision of 2026-11-13 on B42a's conflict check (T071 of `specs/004-sessions/tasks.md`, Q6 (a)): a teacher's reinstatement resumes the enrollments the suspension paused through `StandingService`'s `reinstatement` (`ReinstatementDependency`, `apps/api/src/modules/identity/standing.service.ts`: the paused enrollments' students, then the offers and the cases' closing, on the reinstatement's transaction), which the admin module hands in from sessions' `createTeacherReinstatement` beside `revokeSubjects`, since `identity` importing `sessions` or `booking` would close the cycle sessions → identity: the ninth dependency handed in against the arrows. On the owner's decision of 2026-11-13 on B42a's conflict check (T073 of `specs/004-sessions/tasks.md`, Q6 (a)): the restore asks whether an order of the enrollment was refunded through a port sessions declares, `EnrollmentPayments` (`apps/api/src/modules/sessions/enrollment-payments.port.ts`, `refundedOf`), which payments implements and `main.ts` hands to the admin module's `createAdminServices` (`AdminServiceDependencies.enrollmentPayments`) for `createRestore`, since `sessions` importing `payments` would close the cycle payments → booking → sessions: the tenth dependency handed in against the arrows. On the owner's decision of 2026-11-13 on B42a's conflict check (T072 of `specs/004-sessions/tasks.md`, Q6 (a); B42a lane D's Q-D1, «موافق»): a ban's or a revocation's lift restores the enrollments it closed through `StandingService`'s `lift` (`LiftDependency`, `apps/api/src/modules/identity/standing.service.ts`: the closed enrollments' counterparties, read with no lock, then each enrollment through T073's `restoreClosed`, and the subjects the approved credentials grant), which the admin module hands in from sessions' `createBanLift` (`apps/api/src/modules/sessions/ban-lift.service.ts`, over the one `createRestore`) and catalog's `credentialsOfTeachers` and `grantSubjects`, since `identity` importing `sessions` or `catalog` would close the cycle sessions → identity; the same `createBanLift` answers `users.get`'s `enrollmentsSlotHeldUntil`, handed to verification's `createUserDirectory` as `slotHeldUntilOf`: the eleventh dependency handed in against the arrows. On the owner's decisions of 2026-11-14 on B42c's conflict check (T080 of `specs/004-sessions/tasks.md`, Q-R11 (a)): a person's own deletion asks whether they have an ongoing enrollment through a port identity declares, `OngoingEnrollments` (`apps/api/src/modules/identity/deletion.service.ts`, `hasOngoing(tx, userId)`, on the deletion's transaction after the account's lock), which `main.ts` binds to booking's `createOngoingEnrollments` (`apps/api/src/modules/booking/ongoing-enrollments.repository.ts`), as `FileHold` is bound, since `identity` importing `booking` would close the cycle booking → identity: the twelfth dependency handed in against the arrows. On the owner's decisions of 2026-11-18 on B47's conflict check (T031 of `specs/005-certification/tasks.md`, Q-D1 (a)): a teacher's deletion asks for their open ijazah requests through a port identity declares, `OpenIjazahRequests` (`count(tx, teacherUserId)`), which `main.ts` binds to certification's `openRequestCountOfTeacher`, and an administrator's deletion of a teacher for their open compensation cases through a second, `OpenCases`, which `main.ts` composes from booking's `enrollmentIdsOfTeacher` and moderation's `openCompensationCasesAmong`, since `identity` importing any of the three would close a cycle: the thirteenth and fourteenth dependencies handed in against the arrows. On the same decisions (T011, R-408), moderation reads sessions' and booking's parties through a port it declares, `Pairings`, bound in `main.ts` to sessions' `partyOfSession` and booking's `partyOfEnrollment` and `paired`, since both import moderation: the fifteenth. `sessions` gains the second raw-body route outside tRPC, `POST /webhooks/video`, verified before any handler (R-SESS-7). The table above is updated from the code at Phase 3's close.

**The graph Phase 4 builds** (amended 2026-11-19 by Phase 4's close, T026 of `specs/005-certification/tasks.md`; the owner's decision of 2026-11-19 on B49's conflict check, Q-C3 (a); `specs/005-certification/plan.md:101-122`, written from the code at `73ce0d86`). `certification` imports identity, catalog and booking. `moderation` imports identity alone (the visibility predicate and the standing) and reads sessions' and booking's rows only through its `Pairings` port below. The gender decisions (`genderFlags.get`'s list of the enrollments a correction would end, `.correct` and `.fraudBan`) are composed in the admin module (`modules/admin/gender-decisions.service.ts`, over the entries of booking, catalog, identity, moderation and sessions), which no module imports. No module imports `notifications`: plan.md:108's «sessions and payments import notifications» is built as two ports (below). No new edge closes a cycle.

Six ports run against the arrows, each declared by a module the implementer imports and bound in `main.ts` (plan.md:110-120; the task line's «five» predates B46's sixth, `090e7722`):

| Port                                                         | Declared in                                                    | Implemented by                                                                            | Bound at                                                                                                                                     |
| ------------------------------------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `AwaitingNameRelease` (`release`)                            | identity, `modules/identity/certificate-name.service.ts:39`    | certification's request service (`release`)                                               | `main.ts:341`                                                                                                                                |
| `OpenRequestsRefreeze` (`refreeze`)                          | catalog, `modules/catalog/credential-review.service.ts:164`    | certification's request service (`refreeze`)                                              | `main.ts:565`, handed to `createAdminServices`, which gives it to catalog's `createCredentialReviewService` (`modules/admin/index.ts:458`) |
| `OpenIjazahRequests` (`count`)                               | identity, `modules/identity/deletion.service.ts:175`           | certification's `openRequestCountOfTeacher`                                               | `main.ts:327`                                                                                                                                |
| `OpenCases` (`count`)                                        | identity, `modules/identity/deletion.service.ts:184`           | booking's `enrollmentIdsOfTeacher` composed with moderation's `openCompensationCasesAmong` | `main.ts:328`                                                                                                                                |
| `Pairings` (`partyOfSession`, `partyOfEnrollment`, `paired`) | moderation, `modules/moderation/pairings.port.ts:21`           | sessions' `partyOfSession`; booking's `partyOfEnrollment` and `paired`                    | `main.ts:269` (the reports); `main.ts:280` (the gender flags, `paired` alone)                                                               |
| `EnrollmentIjazahRequests` (`of`)                            | booking, `modules/booking/enrollment-lists.service.ts:148`     | certification's request service (`of`)                                                    | `main.ts:394`                                                                                                                                |

`OpenIjazahRequests`, `OpenCases` and `Pairings` are the thirteenth to fifteenth counted above; `AwaitingNameRelease`, `OpenRequestsRefreeze` and `EnrollmentIjazahRequests` carry no number in this section's count. Identity's `OngoingEnrollments` (the twelfth, `modules/identity/deletion.service.ts:156`) gains `live` (`:164`), asked by an administrator's deletion of a teacher; `main.ts:322` binds both its methods to booking's `createOngoingEnrollments` (`modules/booking/ongoing-enrollments.repository.ts:91`). The administrators' names on certification's barred list (T022, Q-P2 (b)) come through a function certification's ijazahs service declares, `IjazahsAdminNames` (`modules/certification/ijazahs.service.ts:137`), which the admin module hands in from its own `admin_users` (`readAdministratorNames`, `modules/admin/index.ts:588`), as sessions' outage list gets them (`:488`), since no module imports admin: the sixteenth dependency handed in against the arrows.

The two notice ports take the place of plan.md:108's imports. Each producer declares where it records a push, and `main.ts` and `worker.ts` bind it to the notifications module's one writer (`createNotificationWriter`, `main.ts:219`, `worker.ts:219`): sessions' `CancellationNotices` (`modules/sessions/cancellation.service.ts:217`; a cancellation request and its answer), the sessions services' `notifications` at `main.ts:420`; and booking's `PaymentOutcomeNotices` (`modules/booking/payment-outcome-notices.port.ts:38`; a payment confirmed, failed or expired), the `notices` of payments' checkout (`main.ts:407`) and webhook (`main.ts:520`), which hand it to booking's functions, and of the jobs `confirm-enrollment` (`worker.ts:248`), `expire-holds` (`worker.ts:253`) and `expire-pending-payments` (`worker.ts:254`). No arrow joins notifications to either module, in either direction. The jobs reach notifications' entry directly, as every job reaches the modules it needs: `send-reminder` the `session_reminders` rows, beside sessions' scheduled sessions, its writer handed in (`worker.ts:318`, `:321`); `deliver-notification` the rows it delivers (`worker.ts:292`, `:293`), with identity's `createPushRecipients` as its recipients (`:294`).

**The graph the programme builds** (amended 2026-11-25 by the programme's close, T023 of `specs/006-programme/tasks.md`; B-P4's conflict check, the owner's answers of 2026-11-25; written from the code at `ecbb0acd`). The programme adds no edge between modules. Booking owns the programme (`programmes`, `programme_requests`) and its programme files import only what booking already imported (catalog, identity, moderation, sessions); payments owns the orders and the saved card (`programme_cards`) and its programme files import only booking and identity, as before: `programme-cards.ts` booking's `activeProgrammeEnrollmentsOf` and `orderEnrollmentPartiesAmong`, `automatic-charge.ts` booking's `readHoldTerms` and identity's `payoutRecipientOf`, `programme-payee.ts` identity's `payoutRecipientOf`. Booking imports nothing of payments: every payments read or write the programme needs from booking's side is a function booking declares and the composition root hands in from payments' entry, under `006:` comments, as `orderStandingsOf` is (R-208):

| Booking declares (`modules/booking/`)                                                                                                     | Payments' entry handed in                                                                                                | Bound at                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DeleteProgrammeCard` (`programme-close.service.ts:41`), the close hook's card deletion                                                   | `deleteProgrammeCard`                                                                                                    | `main.ts:192` (the termination subscriber), `:265` (`createEnrollmentSide`), `:422` (`programme.cancel`), `:668` (the decisions); `worker.ts:239` (`createEnrollmentSide`), `:362` (the sweep) |
| `ProgrammeServiceDependencies.amounts` (`programmes.service.ts:524`), the offer's total and months                                        | `programmeOfferAmountsOf`                                                                                                | `main.ts:420`                                                                                                                                                                                  |
| `CheckoutOrdersAmong` (`programmes.service.ts:1118`), a payable or paid order not yet processed                                           | `checkoutOrdersAmong`                                                                                                    | `main.ts:425`; `worker.ts:363`                                                                                                                                                                 |
| `ProgrammeReadPayments` (`programmes.service.ts:1887`), `programme.get`'s payee, month orders and card (last four and brand only, SC-707) | `createProgrammePayee`, `programmeMonthOrdersOf`, `programmeCardOf`                                                      | `main.ts:305`, `:428-432`                                                                                                                                                                      |
| `ProgrammeChargeDecisionPayments` (`programme-requests.service.ts:367`), the `charge_unknown` decision                                    | `programmeMonthOrdersOf`, `lockedAutomaticOrderStatus`, `expireAutomaticOrder`                                           | `main.ts:672-676`                                                                                                                                                                              |
| `ProgrammeAdminReadPayments` (`programmes.service.ts:2128`), `programmes.queue` and `programmes.get`                                      | `createProgrammePayee`, `programmeMonthOrdersOf`, `enrollmentOrdersOf`, `releasesOf`                                     | `main.ts:678-688`                                                                                                                                                                              |
| `ProgrammeWindowDependencies` (`programmes.service.ts:959`) and `ProgrammeCharges` (`:1328`), the sweep's steps                           | `createProgrammePayee`, `deleteProgrammeCard`, `checkoutOrdersAmong`, `programmeMonthOrdersOf`, `createProgrammeCharges` | `worker.ts:356-378`, through `programmeSweepOver` (`jobs/advance-programmes.ts:165`)                                                                                                           |

The other direction is payments calling booking's entry with a function of its own, as before the programme: payments' checkout hands booking's hold placement `payableProgrammeOrderAmong` as its `PayableProgrammeOrderOf` (`modules/booking/checkout-holds.service.ts:111`; `modules/payments/checkout.service.ts:567`). The webhook's order branch writes a saved card through payments' own writer (`createProgrammeCardWriter`, `modules/payments/index.ts:104`), its token encrypted with the column cipher `main.ts:569` hands in (R-DB-8). The programmes' sweep is a job, not a module: `advance-programmes` reaches booking, moderation (`compensationCasesAmong`) and payments through their entries, as every job does. The administrator's programme procedures are booking's (`createProgrammeDecisions`, `createProgrammeAdminReads`), mounted on the admin surface by `main.ts:664-690`. At this commit payments also imports moderation and sessions, for the share releases and the case amounts of track 2's earlier batches, which the table above does not show; the programme adds neither edge. No new edge closes a cycle.

**The graph the country batch builds** (amended 2026-12-16, T066 of `specs/006-programme/tasks.md`; ADR 0031). `pricing` imports identity alone. Catalog, booking, payments, sessions and admin import it: catalog for a teacher's dollar prices in the student's currency, booking and payments for the frozen quotes and the discounts' uses, sessions for a subscription's country on the panel. `main.ts` and `worker.ts` bind its ports, and `apps/api/src/pricing-binds.spec.ts` fails where one is left out. The rates come through the `exchange-rate` port (§3), asked by the job `fetch-exchange-rates` alone. No edge closes a cycle.

**The live channel** (amended 2026-11-05, the owner's decision; `specs/004-sessions/research.md` R-324). One tRPC subscription on the user surface, `live.events`, served as Server-Sent Events by the existing `/trpc` mount: no WebSocket server, no second auth path. The registry of open streams, the bus and the after-commit publisher live in the kernel (`platform/live/`), and each module that produces an event — `sessions`, `chat`, `identity` (standing, deletion, sign-out) — calls the publisher its context carries, so the channel adds no edge to the graph above. Every producer runs in the API process and the bus is in-process: correct while the API is one process. A bus between processes (Redis pub/sub) comes before a second API process, before any event of the worker is made live, and before the payment confirmation is made live; until then the worker publishes nothing. On shutdown the API ends every live stream before it closes the server, which would otherwise wait on them.

**Configuration the clients read (ADR 0021 D4).** `SUPPORT_EMAIL` is a required key of `env.schema.ts` with no default, a valid address, validated at startup like every other key. It is not a row of `settings` (§3.14 of the SRS) and not a string in either catalogue: no admin edits it from the panel, so a taken-over admin account cannot point users at another mailbox; a change of address is a configuration change, not a release. The kernel serves it through `platform.publicConfig`, a `publicProcedure` with a declared rate limit (T170) and an `.output(schema)`, returning `{ supportEmail }`; the phone app and the public pages read it at start-up, cache the last value and never block start-up on it. The admin panel has no support link. The key enters `.env.example` with the Phase 2 task that declares it in `env.schema.ts`, since `config.spec.ts` keeps the two equal.

Lint-enforced dependency rules:

- Modules depend sideways and downward, never upward into admin.
- `platform` depends on nothing; everything may depend on `platform`.
- A module is imported only through `index.ts`. Reaching into internals is a build error.
- Concrete adapters are imported only inside their own port folder.
- Circular dependency needed? The logic belongs in `platform` or in a new module.

## 5. Repository layout

```
ijazah/
├── apps/
│   ├── api/src/
│   │   ├── main.ts                  request process entrypoint
│   │   ├── worker.ts                queue process entrypoint — same modules, no second copy of a rule
│   │   ├── surfaces/
│   │   │   ├── app.router.ts        user surface (mobile)
│   │   │   ├── admin.router.ts      administrator surface — mounted SEPARATELY
│   │   │   ├── context.ts           identity, role, gender, locale, correlation id — all server-resolved
│   │   │   └── procedures.ts        the six caller kinds (§7.2)
│   │   ├── platform/
│   │   │   ├── ports/               §3.4
│   │   │   └── config/ logging/ errors/ guards/ crypto/ db/ idempotency/ health/
│   │   ├── modules/                 thirteen, one per domain (§4)
│   │   │   └── booking/
│   │   │       ├── booking.service.ts       ALL rules
│   │   │       ├── booking.repository.ts    ALL queries
│   │   │       ├── booking.router.ts        thin procedures
│   │   │       ├── booking.service.spec.ts
│   │   │       ├── index.ts                 PUBLIC ENTRY
│   │   │       └── README.md                owns / never / SRS IDs
│   │   └── jobs/               expire-holds · expire-pending-payments · confirm-enrollment · expire-idempotency-keys
│   │                           evaluate-session · send-reminder · render-certificate
│   │                           purge-chat · deliver-notification · reencrypt-columns
│   │                           purge-otp-codes · purge-stale-push-tokens · purge-expired-sessions (Phase 1)
│   │                           deliver-admin-invite · purge-unreferenced-documents · erase-deleted-files (Phase 1)
│   │                           reresolve-session-instants (Phase 2)
│   ├── mobile/             §6
│   └── admin/              §6.5
│
├── packages/
│   ├── tokens/     — tokens.json + icons.json: THE design source (ADR 0020); nothing reads them at runtime
│   ├── contracts/  — tRPC types, Zod schemas, shared enums
│   ├── money/      — the branded Piasters type, dollars and the 20 currencies, every price rule (ADR 0031). NOTHING else touches money
│   ├── time/       — slot → UTC, DST-safe. NOTHING else does timezone maths
│   └── config/     eslint (incl. boundary rules and the internal plugin) · tsconfig · prettier · module-tables.json
│
├── prisma/
│   ├── schema/     — MULTI-FILE — base.prisma plus one file per module
│   │   ├── base.prisma            datasource, generator, every enum
│   │   ├── identity.prisma        verification.prisma   catalog.prisma
│   │   ├── booking.prisma         payments.prisma       sessions.prisma       chat.prisma
│   │   ├── pricing.prisma
│   │   ├── platform.prisma        (idempotency_keys — the kernel's one table)
│   │   ├── certification.prisma   reviews.prisma        moderation.prisma
│   │   └── notifications.prisma   admin.prisma
│   ├── migrations/  never edited after merge
│   └── seed.ts      identical fixtures everywhere
│
├── scripts/          schema-check · seed-checksum · contract-snapshot · build-tokens · generated-file-check · branch-spec-check
├── tests/            violations · db-integrity · seed · pipeline · ports · adversarial
├── specs/            Spec Kit
├── docker-compose.yml   postgres · redis
└── docs/             SRS · ARCHITECTURE · ERD · RUNBOOK · adr/ · design/ (design.md · components.md · screens.md · frames/ · source/)
```

Why the schema is split per module: forty-two tables in one file, edited daily by three people, produces constant merge conflicts in the most dangerous file in the repo. Prisma's multi-file schema folder removes that entirely, and the file boundaries reinforce module ownership.

**The public web pages are routes of the API (ADR 0021 D5).** The certificate verification page (`/verify/:code`, `?lang=en` for English), the account deletion page (`/delete-account`, its code step and its done step) and the Terms body (the version FR-AUTH-11 records in `terms_acceptances`) are server-rendered pages of `apps/api` on its own origin, under their own paths and never mixed with the procedure routes. They are rendered from templates that escape every value by default (a name, a code, a reason are untrusted data) and load the design stylesheet (§6.3); they send the NFR-SEC-11 (its header set and the CORS origin allowlist) header set with a strict `Content-Security-Policy`, set no cookie, and run under the same rate limits as the anonymous procedures. An unknown or malformed verification code answers 404; a revoked ijazah answers 200 with its revocation state and the public reason (FR-IJAZAH-8). The signed PDF URLs and the deletion code come from the same services the procedures use. No separate deploy, no public route in the admin SPA, no paid hosting before launch; moving the pages to a static site later relocates templates, nothing else.

## 6. The mobile app

### 6.1 Three trees, one wall

```
apps/mobile/src/
├── app/            expo-router — file tree IS the nav tree
│   └── (auth)/  (student)/  (teacher)/  _layout.tsx
│
├── features/
│   ├── student/   — NEVER imports from teacher/
│   │   └── discovery/ booking/ enrollments/ credentials/ reviews/
│   ├── teacher/   — NEVER imports from student/
│   │   └── application/ payout-setup/ packages/ availability/ isnad/ granting/
│   └── shared/    — both may import · imports from NEITHER
│       ├── session-room/    the live call — genuinely identical
│       ├── chat/            genuinely identical
│       ├── account/         language, theme, password, notifications
│       └── notifications/   notification centre
│
├── design/         — SINGLE SOURCE — §6.3
├── i18n/           ar.json · en.json · RTL helpers
└── lib/            trpc client, storage, guards
```

Note what is deliberately absent: there is no wallet, balance or earnings screen on either side, because the platform holds no money (ADR 0007). The teacher's `payout-setup/` feature registers a payout account with the gateway after approval and shows its verification state; it never shows a balance, because there is none to show.

The rule for `shared/`: genuinely identical flows and primitives only. When student and teacher code starts to look alike, stop and decide deliberately — same concept (→ shared) or coincidentally similar (→ leave duplicated)? Duplication is cheaper than a wrong abstraction. The wall's real value is forcing that conversation instead of letting an import happen by accident at 11pm.

### 6.2 The wall is a lint rule, not a promise

The six `boundaries/*` rules of `eslint-plugin-ijazah` in `packages/config`, with the wall data in `packages/config/eslint.boundaries.js`:

| From                  | May import                                                  |
| --------------------- | ----------------------------------------------------------- |
| `features/student/**` | `features/shared/**`, `design/**`, `lib/**`, `packages/*`   |
| `features/teacher/**` | `features/shared/**`, `design/**`, `lib/**`, `packages/*`   |
| `features/shared/**`  | `design/**`, `lib/**`, `packages/*` — nothing role-specific |

A violation is a build error. This is the whole mechanism. Without it the wall erodes in three weeks.

Each feature folder has the same internal shape — `api.ts`, `hooks.ts`, `components/`, `screens/`, `index.ts` — so seeing one is seeing all of them.

### 6.3 The design system — one file changes everything

```
packages/tokens/
├── tokens.json         — THE source: palette, light and dark semantic colours, spacing, radii,
│                         type, sizes, shadows, motion, density (ADR 0020 D1)
└── icons.json          — the icon registry (Lucide names)

apps/mobile/src/design/
├── tokens.ts           GENERATED from tokens.json by `pnpm tokens:build` — typed, resolved
├── tailwind.theme.json GENERATED — tailwind.config.js consumes it; never hardcodes
├── icons.ts            GENERATED — the icon names, and the directional ones
├── tailwind.config.js  consumes tailwind.theme.json
├── theme.tsx            light/dark + direction providers
└── primitives/          the contracts of every primitive the design uses (docs/design/components.md)

apps/admin/src/design/
├── tokens.css          GENERATED — the same tokens as CSS variables (ADR 0014 D1)
└── icons.ts            GENERATED
```

- A raw colour or spacing value never appears in a feature file. Only tokens.
- Features compose primitives. They don't build buttons. The primitives are the design's set
  (ADR 0020 D4), not a fixed six.
- Changing the brand colour is one line in `tokens.json`, one `pnpm tokens:build`, one commit;
  `pnpm check:generated` refuses a generated file edited by hand (R-PROC-9).
- Lint bans hex colours and raw numeric spacing outside `design/`.
- NativeWind makes it real: Tailwind class names in React Native, same config.
- The design itself — every board, its source and its tooling — is `docs/design/` (ADR 0020 D3);
  `screens.md` maps every board to its route, feature folder and requirement ids.

### 6.4 RTL is logical, never directional

- Always `ms-4` / `me-4`. Never `ml-4` / `mr-4`.
- Always `text-start`. Never `text-left`.
- Directional icons flip via `useDirection()`.
- Lint bans `ml-*`, `mr-*`, `left-*`, `right-*`, `text-left`, `text-right` in `features/**`.

Get this wrong for two weeks and fixing it is a rewrite of every screen.

### 6.5 Admin — a separate app on the shared design system

Vite SPA. Routes mirror the admin queues. It uses the app's design system: the same token source, read as CSS variables, and the same component contracts, with shadcn/ui as the behaviour base themed by those tokens (ADR 0014). Arabic (default, RTL) and English.

Beyond the design system (§6.3, ADR 0014 D1), the only shared code is `packages/contracts`, and even there it consumes a separate router.

## 7. The API layer

### 7.1 NestJS holds structure, tRPC is transport

```
tRPC procedure → NestJS service → repository → Prisma
     (thin)         (all rules)     (all SQL)
```

A tRPC procedure contains no business logic. Validate, call one service method, return. If a procedure has an `if` about business rules, that logic is in the wrong file.

### 7.2 Two routers, six caller kinds

`appRouter` and `adminRouter` are entirely separate surfaces. An admin capability is unreachable from mobile even with a forged role claim, because the procedure does not exist there.

| Procedure              | Guarantees                                                                                                                                                                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `publicProcedure`      | No auth. Signup, login, certificate verification. Declares its rate limit (ADR 0011 D3).                                                                                                                            |
| `userProcedure`        | Authed, either role (Phase 1): the account's own data, language, deletion.                                                                                                                                         |
| `studentProcedure`     | Authed, Student role active. Injects gender into context.                                                                                                                                                           |
| `teacherProcedure`     | Authed, Teacher role, and declares what standing it admits — `admits: 'applicant' \| 'approved' \| 'publishable'` — so an applicant reaches only the application, and a teacher without a verified payout account cannot publish (Phase 1, `specs/002-identity/contracts/kernel.md`). |
| `adminPublicProcedure` | Admin router only, no session, rate-limited: the administrator's sign-in, the second factor, the password-set link (Phase 1).                                                                                        |
| `adminProcedure`       | Admin router only. A session whose second factor passed. Writes an audit entry.                                                                                                                                     |

Role, standing and gender come from the server-held session, resolved on every request, never from client input; every kind that carries an account refuses a suspended or banned one unless it says it admits one.

The audit entry an `adminProcedure` writes carries a non-personal label of its target (ADR 0021 D2). The audit writer in `admin` renders `targetLabel` in Arabic once, at write time, from the target's type and id — the kind word and the stable identifier or public number — never from a name or anything a user or an admin typed, and refuses an empty label or one over 200 characters. The label is never rewritten (ERD §15 rule 21). The admin audit query resolves the target's current display name at read time, beside the stored label, and shows the role word for a person whose account was deleted; the fused Arabic forms («للشيخ …») are produced by that server-side renderer, which also owns the two other fused labels the design found (`admin.credentials.a11y.documentPage`, `admin.dialogs.mfaReset.title`).

### 7.3 Version skew — the tRPC tax

You cannot force a mobile update. Three mitigations, all required:

> **Amended 2026-11-21 (SRS DEC-99; `specs/002-identity/tasks.md` T184).** v1.0 ships mitigations 2 and 3. EAS Update (1) is deferred to v1.1 by the owner's decision.
>
> **Note 2026-11-21 (the full-codebase review, L5-1).** This document's money text (§1 principle 2, §3.5, §6.1, §8 and §17: «0%», «no refund path in code», «payout amount is the bug») and §4's graph row for `payments` predate ADR 0025, which governs: the platform takes a commission, the teacher's share is held to milestones, refunds are recorded, and `modules/payments` imports `moderation` and `sessions`. To be rewritten; a task when the owner schedules it.

1. **EAS Update** — OTA JS pushes, no store review.
2. **Minimum-version gate** — server rejects clients below a floor.
3. **Additive-only rule** — never remove or rename a procedure, field or enum value. Add and deprecate.

The additive-only rule is the one that gets broken. Put it in `constitution.md` and check it at review.

## 8. Payment

Direct gateway checkout, 0% commission, zero custody (ADR 0007). Read this before touching `booking`, `payments` or anything that displays a paid state.

### 8.1 Checkout and confirmation

```
student confirms enrollment
   │  booking: enrollment = pending_payment, linked to the slot hold placed on entering checkout
   │  payments: PaymentPort.createCheckout(…, latestExpiry), outside any transaction → payments row (created)
   │     recorded, and the hosted checkout URL handed to the client, only in a transaction whose conditional
   │     update of the hold row finds it still active; otherwise the checkout is withheld and the order
   │     cancelled where the gateway allows (ADR 0010 D6). Retry creates its order on the same hold the same way
   ▼
student pays on the gateway's hosted page          (the platform never sees card data)
   │
   ▼
gateway POSTs a signed webhook  →  payments.webhook endpoint (raw body, outside tRPC)
   │  1. PaymentPort.verifyAndParseEvent — bad signature → 401, nothing else happens   (R-MONEY-9)
   │  2. insert payment_events (provider_event_id unique) — duplicate → 200, no effect   (R-MONEY-8)
   │  3. update payments.status / fee / net from the event
   │  4. enqueue confirm-enrollment(paymentId), job id = paymentId; a duplicate paid    (R-API-15 pattern: side effects in jobs)
   │     event enqueues it again, so a lost enqueue is recovered (amended 2026-11-01)
   ▼
confirm-enrollment job (idempotent, double-run safe)
   │  if enrollment already confirmed by this order, or a compensation case of it covers this order → no-op
   │     (a case covers an order paid before it was opened, while it is open, or before its resolved_at;
   │     an order paid after every case of the enrollment was closed → one new duplicate_payment case,
   │     jobs/case-cover.ts, amended 2026-11-04)
   │  confirmed by another order (the student paid twice) → compensation case, enrollment unchanged
   │  cancelled because a party's account was suspended, banned, revoked or deleted → refusal branch
   │     at once: it stays cancelled with its reason, one compensation case (amended 2026-11-01)
   │  before a late branch: identity's isBookablePair(student, teacher) false → refusal branch (party_restricted)
   │  one transaction (ADR 0010 D5, FR-PAYG-19), the branch decided by writing, not by reading:
   │     booking.confirmEnrollment(id)  →  hold converted by a conditional update (released_at IS NULL);
   │        status = confirmed only from pending_payment or cancelled, confirmed_at
   │     conversion matched no row (late payment) → release the expired holds on the slot and the student's
   │        own expired hold (their enrollments cancelled, D7), insert a new active hold for the enrollment
   │        on its slot, convert it
   │     sessions.generateForEnrollment(id)
   │  refused by the database — slot held by another student, the student holding another slot,
   │  or an overlapping session (ERD §15.17–19) → nothing of it kept; refusal branch, new transaction:
   │     release the hold if still active, enrollment = cancelled (slot_unavailable),
   │     moderation opens a compensation case, student notified — stop here
   │  notifications: both parties
   ▼
net proceeds settle to the teacher's payout account, gateway-side
   │
   ▼
client: after the hosted checkout returns, the app subscribes to enrollments.status through the API
        and renders "Payment successful" only on confirmed (FR-PAYG-17). Past the confirmation timeout
        it releases the student with a "Confirming" badge; the push resolves it (FR-PAYG-18, ADR 0008)
```

The gateway order expires at the checkout TTL; the slot hold outlives it by a grace ([ADR 0010](adr/0010-database-refuses-double-booking.md) D4). A failed or cancelled event marks that order failed and keeps the hold, so the student may Retry on it or choose another slot. A hold is released only by conversion, by its expiry, by the student's own new checkout (which releases the old hold first and then checks its orders; an order on it that is still payable (`created`) must first be cancelled by the gateway, `PaymentPort.cancelCheckout`, and a `paid` or `in_progress` answer writes nothing and refuses the new checkout, D6), by the refusal branch above, or by a suspension, ban, revocation or deletion of either party's account (SRS FR-PAYG-6 as amended 2026-11-01), and a release without conversion cancels its enrollment in the same transaction (D7). `expire-pending-payments` is keyed on the enrollment: a `pending_payment` enrollment with no `paid` order whose hold has expired gets its hold released by a conditional update (`released_at IS NULL`) and is cancelled only from `pending_payment` (`payment_failed` if its last order failed, else `payment_expired`); the student starts again from package selection. A lost enqueue is recovered by the order, not by the enrollment's status (amended 2026-11-01, PR #109's review): on each run every `paid` order older than `checkout_confirmation_timeout_seconds` whose enrollment is `pending_payment` or `cancelled` and that no compensation case of that enrollment covers (the job's own rule, `jobs/case-cover.ts`, amended 2026-11-04) is handed to `confirm-enrollment` (job id `paymentId`, through `payments`' entry), since a new checkout or another student's hold may have cancelled it meanwhile; the job then confirms it by the late branch or opens a compensation case by the refusal branch, so a paid enrollment never stays cancelled without one. `expire-holds` releases expired holds that carry no enrollment yet, its conditional update requiring `released_at IS NULL` and `enrollment_id IS NULL`. A paid event that still arrives takes the late-payment branch above. The database refuses a second active hold on a slot or for a student, and overlapping sessions for a teacher or a student (ERD §15.17–19).

### 8.2 Payout onboarding gate

Teachers apply with credentials only. After approval, `payout-setup` registers a recipient with the gateway through `PaymentPort.registerPayoutRecipient`; the platform stores the gateway's recipient reference encrypted plus `payout_configured_at`. When the gateway reports the recipient verified (signed `recipient_verified` event, or a poll on `getRecipientStatus`), `identity` sets `payout_verified_at`. Until then the teacher is invisible and unbookable: `payout_verified_at IS NOT NULL` is the fourth conjunct of the visibility predicate (SRS §3.7.1) and gates publishing packages and availability.

### 8.3 What is not here

No wallet, no balance, no escrow, no ledger, no per-session share, no commission, and no refund path in code. When a termination leaves paid-for sessions undelivered, `moderation` opens a compensation case automatically (FR-DISPUTE-5); an admin decides it in the moderation queue; Platform Administration executes any reimbursement through the gateway outside the platform's code path, and `payments` records the gateway's refunded event when it arrives (FR-DISPUTE-6). Reimbursement is never a negotiation between student and teacher. A "paid" state has exactly one write path (§8.1 step 4) and no manual override — not for the teacher, not for an admin (FR-PAYG-8, R-HONEST-1). Amounts on a `payments` row are what the gateway reported, never computed here (R-MONEY-5).

## 9. Time

Store UTC. Compute in the teacher's zone. Display in the viewer's zone.

`AvailabilitySlot` holds local wall-clock time + IANA timezone. `Session` holds its own local date, local start time and IANA zone, plus UTC instants derived from them (ADR 0009).

The DST trap. Wrong: add 7×24 hours per occurrence — across Egypt's transition every later session silently shifts an hour. Right: for each occurrence, resolve that week's local date + slot time in the teacher's zone to a UTC instant, independently.

Handle spring-forward gaps (shift forward) and autumn ambiguity (take the first) explicitly. Unit-test against real Cairo transition dates. All of it lives in `packages/time`.

A future instant is only as right as the time zone rules that produced it, and governments change those rules. So a session keeps what the teacher chose, its local date, local start time and IANA zone, and that is the schedule. Its UTC start and end are a derived cache, recomputed from the local fields whenever the server's time zone data changes, as calendar systems do ([ADR 0009](adr/0009-reresolve-sessions-on-tzdata-change.md), FR-SESS-20).

## 10. Gender enforcement

Every session is same-gender. Exactly one legal pairing.

- **Layer 1 — Data access.** Every teacher-returning query goes through a repository method taking the requester's gender and filtering in SQL. No unfiltered method exists to call.
- **Layer 2 — Service guards.** Booking and join re-assert from server-held records.
- **Layer 3 — Response shaping.** Forbidden profile returns 404, not 403. Counts and facets computed post-filter.

Adversarial suite, blocking in CI: profile by ID → 404 · crafted pagination → absent · count comparison → no inference · direct booking call → rejected · token replay → rejected · gender corrected mid-enrollment → handled · image renamed .pdf → rejected.

## 11. Session lifecycle

```
Scheduled ───► Cancelled-By-Agreement · Cancelled-By-Admin
   │  scheduled_end passes → worker evaluates
   ▼
   both ≥ threshold simultaneous       → Done
   student absent, teacher present     → Student-No-Show
   teacher absent, student present     → Teacher-No-Show
   neither present                     → Both-No-Show (= mutual cancellation)
   under threshold / provider outage   → Admin review
```

Attendance comes from provider webhooks written to `SessionParticipantEvent` — never from the client.

Simultaneous time accumulates across reconnections, so a dropped 4G connection costs nobody their session.

Evaluation is a scheduled job at `scheduled_end` plus the configured evaluation delay (a setting, default 2 minutes; R-SESS-2 as amended 2026-11-05, SRS §3.14), not a webhook reaction — so a session is always evaluated even if the final webhook never arrives.

## 12. Observability

Three people, no ops experience. Without this, your first production bug is a user saying "it didn't work" and no stack trace.

- **Error tracking:** Sentry (free tier) in API, worker, mobile and admin. Source maps uploaded on build.
- **Structured logging:** JSON, with a request ID threaded through every log line in a request. Never log full request bodies — payment payloads, OTPs and document URLs end up in logs, and logs end up in screenshots.
- **Health endpoints:** `/health` (process alive) and `/ready` (the database reachable as the application role). Redis is not checked by `/ready` today (note under T110 in `specs/001-foundations/tasks.md`); adding it, with a cheaper path than a round trip per call, is open.
- **Alerts that matter at your size:** unhandled exception rate, failed job count, webhook signature failures (gateway and video), payments `paid` with the enrollment still `pending_payment` after five minutes. Four alerts you'll actually read beats forty you'll mute. Since 002:T221 the last two are error reports (`WebhookRefusedError`, at most one an hour a webhook; `PaidOrderUnconfirmedError`, once an order), and outside checks watch `/ready`, the worker's beat (`beat-heartbeat`) and the backup's (`docs/RUNBOOK.md`, «Alarms»).

## 13. Testing

| Layer                | Requirement                                                                                                                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend services     | Unit tests mandatory, no exceptions                                                                                                                                                                                                                   |
| Repositories         | Integration tests against real Postgres in CI                                                                                                                                                                                                         |
| Ports                | Fake adapters; no test touches a network                                                                                                                                                                                                              |
| Frontend             | Component tests for logic and conditional rendering — not pure layout                                                                                                                                                                                 |
| Adversarial (gender) | Mandatory, blocking, every commit                                                                                                                                                                                                                     |
| E2E                  | The eight use cases in SRS §9, at phase gates                                                                                                                                                                                                         |
| Coverage floor       | Per path, never global (research R-13, ADR 0005 D7): 80% on `packages/money`, `packages/time` and the kernel's guard and error paths from Phase 0; each domain module joins the covered set when it is created. A floor is never lowered (R-PROC-10). |

No global coverage number — chasing coverage on config files teaches people to write worthless tests.

Vitest throughout. React Native Testing Library on mobile.

## 14. Security baseline — week one, before feature code

- Gitleaks pre-commit and in CI. A key-shaped string does not land. GitHub's push protection is not available to this private, personally owned repository (RUNBOOK, "Leaked credential"); it is revisited when the repository moves to an organisation.
- `.env` gitignored from commit one; `.env.example` committed empty.
- Branch protection on `main` and `develop`: no direct pushes, one review, CI green. Feature branches (`specs/NNN-*` names) merge into `develop`; `develop` merges into `main` by release PR (ADR 0005 D9).
- Secrets in the host's secret manager, injected at runtime. Never in repo, Slack, Jira or a screenshot.
- If a key leaks: rotate first, investigate second. Runbook holds per-provider steps.

From day one: rate limiting on auth/OTP/search/payment initiation · Zod on every input · parameterised queries · signed expiring URLs · MFA on admin · audit log on every admin action · security headers and a CORS origin allowlist on every browser-facing surface (NFR-SEC-11) · Dependabot.

## 15. Local development

One command, a new machine runs, identical across all three of you.

Preventing schema drift: migrations committed and never edited after merge · nobody hand-edits their local schema · one `seed.ts` · a diverged database is reset, not patched.

Webhooks need a public URL. Cloudflare Tunnel or ngrok, treated as configuration. Without this, attendance cannot be built.

Test video on real devices over mobile data at least once per phase.

Hosting becomes mandatory at Week 14 — store reviewers open your app from their own network.

```
pnpm infra:up        # postgres · redis (docker compose)
pnpm dev             # api (request + worker processes) and admin — hot reload; mobile joins when the first task importing Expo declares it (tasks.md, note under T076)
```

## 16. Conventions

Files kebab-case.ts · classes PascalCase · functions camelCase · database snake_case · booleans as assertions (`is_minor`).

Every money variable ends `_piasters`. Every timestamp column ends `_at` and stores UTC (`timestamptz`); local wall-clock values end `_local` and always carry an IANA timezone alongside (ERD conventions).

Comments explain why, never what. One error shape everywhere: `{ code, message, details? }`.

**Definition of done:** implements the cited SRS requirement ID · unit tests on the service · adversarial tests updated if it touches gender, money or time · module README updated · no new lint or type errors · reviewed by one other person.

## 17. What we deliberately did not build

- No microservices. Modular monolith, boundaries drawn for later extraction.
- No schema-per-module in the database. One schema; joins stay simple.
- No ports for chat, search or domain modules. §3.2 explains why.
- No event bus beyond notifications and audit. Direct service calls.
- No GraphQL. tRPC gives the same safety with fewer concepts.
- No Redux. TanStack Query for server state; Zustand only for auth, locale, theme.
- No custom auth. Proven library.
- No second design system. Admin and mobile share one token source and one set of component contracts (ADR 0014).
- No caching layer until something is measurably slow.
- No wallet, ledger, escrow or balance. The gateway settles directly to the teacher; the platform keeps a record and 0% (ADR 0007).

_End of document._
