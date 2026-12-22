# catalog

## Owns

`subjects, teacher_subjects, packages, availability_slots, makeup_times, isnad_entries, teacher_signatures, teacher_credentials, teacher_credential_history, riwayat`

`riwayat` (002:T209, seeded by migration `20261214100000_riwayat`, 20 rows, read-only). `packages.credential_id` (003:T135): an ijazah-track package's approved ijazah, checked in `insertPackage` after the account lock; every new package is on `LAUNCH_SUBJECT_ID`.

Listed in `packages/config/module-tables.json`. Reaching a table outside this list fails the build citing R-API-6.

## Never

Store an availability slot as an absolute instant; it is wall-clock plus IANA zone (R-TIME-3). Return teachers without the requester's gender in the repository signature (R-GENDER-5). Let a teacher edit a chain: only an administrator transcribes and corrects it (FR-163, FR-164). Move a credential before the locks below.

## Locks

The credential review locks the teacher's rows before the credential moves, through identity's entry: `lockAccount` locks the `users` row, `lockApplication` the `teacher_profiles` row; `lockCredential` locks the credential's own `teacher_credentials` row. The order is `row-lock.ts`'s: the account, the application, then the credential (T164, the owner's decision of 2026-11-01). Every decision locks the account first and then reads the credential again (rule 1; Q-A2-1, the owner's approval of 2026-11-22), so a never-approved teacher's deletion, which holds the account while it blanks the credentials, commits first and the decision answers NOT_FOUND, writing nothing. Each decision writes its `teacher_credential_history` row after its conditional write, which holds the credential's row (T174).

- `credentials.approve` locks the account, reads the credential again, then locks the application, before the credential moves and the subject is granted (T142, T164): a revocation meanwhile commits first or waits, and the grant's `teacher_subjects` row references the teacher's `users` row.
- `credentials.reject` locks the account and reads the credential again; its write is conditional on the state it moves from.
- `credentials.requestDocument` locks the account, reads the credential again, then locks the application before the credential moves (T161), so the applicant's resubmission meanwhile commits first or waits and then reads the credential waiting.
- `credentials.correct` locks the account, then the credential, then reads the transcription it replaces (T174), so two corrections at once chain their history, and then re-freezes the credential's open ijazah requests (005:T006).
- `teacher.packages.create` locks the account, then the application, before it reads the teacher's subjects (T018): its row references the teacher's `users` row, and a revocation meanwhile, which moves the application's row before it removes the subjects, commits first or waits.
- `teacher.packages.update` locks the account before it reads the package and asks booking whether it has an enrollment (T018): `checkout.pay` locks the same account before it reads the package and inserts its first enrollment (T036; the hold, T033, inserts none), so an edit of the track or the length and a first enrollment never cross.
- `teacher.slots.create` locks the account, then `lockKey('teacher-slots', teacherId)`, before it reads the zone and the active slots (T019): its row references the teacher's `users` row, and two saves of one teacher meet on the key.
- `teacher.slots.update` locks the account, then the key, then the slot's row, before it asks booking whether the slot is in use and reads the others (T019). The key is never taken after a slot's row, and `checkout.hold` takes the same key before it inserts a hold (R-207), so a save and a hold never cross.
- `teacher.makeupTimes.create` and `.delete` (003:T129, SRS DEC-111; kernel.md, the make-up time's row) lock the account, then the key, then the teacher's kept `makeup_times` rows in id order, and read the kept times, the active slots, the booking (sessions' answer through the `MakeupTimeBookings` port, `makeup-times.port.ts`, bound by `main.ts`) and the minimum again under them. `teacher.slots.create` reads `makeup_times_minimum` and the kept times under its account lock and key, and refuses `CONFLICT` `makeup_times_required` while fewer are kept; a slot's create, move or reactivation onto a kept make-up time and a make-up time onto an active slot or another time are refused `SLOT_OVERLAP` (`overlapsWeekly`). Package booking never reads `makeup_times`.
- `POST /uploads/signature` locks the account before it reads and writes the teacher's signature row (T003 of specs/005-certification): the row references the teacher's `users` row, two uploads of one teacher meet on that lock, and the old file is erased only after the commit.
- Beside the locks, every credential write is conditional on the state it moves from. §15 rule 23's partial unique was dropped by 002:T209 (R3): a teacher may hold more than one approved ijazah in a riwaya, within `teacher_ijazahs_max`.
- The deletion of a teacher never approved (`catalogDeletionConsequence`, on the deletion's transaction, under its account lock) blanks the teacher's credentials, deletes their chains and erases their history; `eraseOfTeacher` is the only DELETE on `teacher_credential_history` (rule 69) and refuses a teacher once approved.

## Discovery (Phase 2)

Discovery is not a module. Its catalog half is `discovery.service.ts` with `discovery.repository.ts` and `discovery-cursor.ts` (T025, T027): the cards, the subject tabs, the riwaya values and the teacher profile. The visibility predicate (same gender, verification approved, not soft-deleted, payout verified; SRS §3.7.1, ADR 0006, ADR 0007) reads only `users` and `teacher_profiles`, so it is identity's repository filter, which also orders and pages the visible teachers. This module filters its own tables by the ids identity returns and builds the cards; the discovery router is booking's (ARCHITECTURE §4, amended 2026-11-01).

## Shape

The rules live in the services: `credential-review.service.ts` (the administrator's credential review, T069, T155), `subjects.service.ts` (the public subjects list, T038), `packages.service.ts` (the teacher's packages, T018) and `slots.service.ts` (the teacher's weekly slots, T019). The queries live in `credential-review.repository.ts` (the review over `teacher_credentials` and `isnad_entries`), `credentials.repository.ts` (the credential rows as verification's application and credentials read and write them through this module's entry, the subjects an approval grants and a revocation removes, the admin home's credentials card), `subjects.repository.ts`, `packages.repository.ts` and `slots.repository.ts`. A router is thin: validate, call one service method, return: `subjects.router.ts` (under `catalog.subjects`), `credentials-admin.router.ts` (the administrator surface's `credentials` namespace, mounted by `admin.router.ts`, its service composed by the admin module), `packages.router.ts` (under `teacher.packages`) `slots.router.ts` (under `teacher.slots`) and, 003:T129, `makeup-times.router.ts` (under `teacher.makeupTimes`, over `makeup-times.service.ts` and `makeup-times.repository.ts`). What only booking can answer, whether a slot or a package is in use, comes through the `CatalogUse` port (`catalog-use.port.ts`, T020) that `main.ts` binds. `teacher_signatures` is written by `teacher-signature.service.ts` over `teacher-signature.repository.ts` (T003 of specs/005-certification, R-411): `POST /uploads/signature` (`signature-upload.controller.ts`) and `teacher.signature.get` (`teacher-signature.router.ts`). `index.ts` is the only import path.

006:T058, T059 (the country batch): a programme package's three prices are US cents (`price_*_usd_cents`), and an active one holds no price in pounds (ERD §15 rule 121). `discovery.prices.ts` answers a student each price in their own currency through pricing, or in dollars with no discount and the cause where they cannot pay; the cheapest is chosen on the dollars. `packages.service.ts` answers the teacher the dollars, with their equivalents at the day's rates. `packages.egp-view.ts` is what still reads a dollar price in pounds, over the rates `main.ts` and `worker.ts` bind; with no rate for the pound it is refused `rate_missing`.

## Public entry

Catalog imports identity (ARCHITECTURE §4, the module graph) and, since 006:T058, pricing (ADR 0031). What `index.ts` gives the others, each read or write on the caller's transaction:

- Booking (Phase 2): `offeredSlotsOf` (the active slots of the lengths of each teacher's active packages, for discovery's nearest slot and the booking sheet, T026, T032); `readSlot` (a slot by its id, active or not, read under the slot's lock by Pay and the confirm job, T036, T039); `lockTeacherSlots` and `teacherSlotsOf` (the slots' key and every slot of a teacher, for the release of an ended account's holds, after the account's lock and before the holds', T041); `bookablePackageOf`, `packageOwnerOf`, `teacherPackageOf` and `subjectSummariesOf` (the booking sheet's package, the checkout's summary, an enrollment's snapshot subject, T032, T036, T037); the `CatalogUse` type, which booking's `createCatalogUse` implements (R-207).
- The `confirm-enrollment` job: `readSlot`.
- Verification (Phase 1): the credential rows (`addCredential`, `listCredentials`, `replaceCredentialDocument`, `closeUndecidedCredentials`, `credentialsOfTeachers`, `grantSubjects`) and `activeSubjectsAmong`.
- The admin module: `createCredentialReviewService`, `readCredentialQueue`, `revokeSubjects`.
- `main.ts` (T003 of specs/005-certification): `createTeacherSignatureService`, `createSignatureUploadRoute` and `SIGNATURE_UPLOAD_PATH`; the app surface: `teacherSignatureRouter`.
- The composition root and the surfaces: `createCatalogServices` (over the `CatalogUse` that `main.ts` binds), `createDiscoveryCatalog` (handed to booking's `discovery` services, T026), `createSubjectsService`, `createDocumentReferences`, and the routers `packagesRouter`, `slotsRouter`, `subjectsRouter` and `credentialsAdminRouter`. The stores (`credentialReviewStore`, `packagesStore`, `discoveryStore`) are exported for the probes under `tests/db-integrity/`.

## Requirement ids

- FR-153 (a subject becomes an approved teacher's on its credential's approval): `credential-review.service.ts`, `credentials.repository.ts`.
- FR-163, FR-164 (the credential review and the chain's correction): `credential-review.service.ts`.
- FR-182 (the subjects list, both names): `subjects.service.ts`, `subjects.router.ts`.
- FR-331 to FR-336, FR-338 (discovery's cards, tabs, filters and the teacher profile): `discovery.service.ts`, `discovery.repository.ts`, `discovery-cursor.ts`.
- FR-311, FR-312, FR-314, FR-315 (the teacher's packages): `packages.service.ts`, `packages.repository.ts`, `packages.router.ts`.
- FR-313, FR-317, FR-318 (the teacher's weekly slots: no overlap on the week, a slot in use keeps its day, start and length): `slots.service.ts`, `slots.repository.ts`, `slots.router.ts`.
- FR-PROFILE-4 and FR-PROFILE-9 as amended by SRS DEC-111 (a teacher's make-up-only times; 003:T129): `makeup-times.service.ts`, `makeup-times.repository.ts`, `makeup-times.router.ts`, `slots.service.ts`.
- FR-804, FR-805, FR-807 (dollar prices, and each read in the student's currency): `packages.service.ts`, `packages.repository.ts`, `discovery.prices.ts`.
- FR-337 (a per-session price only from `packages/money`): `discovery.service.ts`, `packages.service.ts`.
- FR-350, FR-358 (the package, slots and subjects booking's sheet and checkout read through this entry): `packages.repository.ts`, `slots.repository.ts`, `subjects.repository.ts`.
- 002:T209 (R3): `riwayat.repository.ts`, the seeded riwayat list, read only (`listRiwayat`, `listedRiwayatAmong`, `listedRiwayaById`); the credential review sets and corrects `teacher_credentials.riwaya_id` from it. `credentials.riwayat`: the administration's read of the seeded list (`listRiwayat`), audited `credentials.read`; the queue's rows carry each credential's riwaya of the list.
- 003:T135 (R3): discovery reads identity's `chosenTracksOf` and the approved credentials with their `riwaya_id` and `isnad_entries`, after the visibility predicate; `packageRiwayasOf` (one read of the riwaya of the approved, listed ijazah each package names), for booking's checkout and enrollment lines.
- 002:T209 and 003:T135 (R3): `teacher-tracks.ts`, the one rule of the tracks a teacher is shown on (`tracksShownOf`, `teacherTracksOf`: مسار الحفظ when chosen, مسار الإجازة only with an approved ijazah), shared by discovery, `teacher.profile.get` (bound by `main.ts`) and `users.get`; `teacherIjazahsOf` (`credentials.repository.ts`), a teacher's ijazahs by listed riwaya and status, one query, for `users.get`.
- 002:T245: the catalog-use port has `bookingsOf`; `teacher.slots.list` asks it once per read.
