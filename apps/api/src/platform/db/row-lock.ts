// T126: the row lock a read-then-write move takes at the start of its transaction, so a concurrent
// move on the same row waits until this one commits and then reads what it left (FR-166's identity
// request against a reinstatement; the audit's `before` of T116 read under the lock of the row it
// describes). It is raw SQL, so it lives in the kernel (R-API-6), and a module reaches it from the
// repository that owns the table, on the transaction it already holds. A module may also lock a row
// of another module's table that its own row references by a foreign key, through `lockRows` only
// and reading or writing no column of that table (the owner's decision of 2026-11-02). T035's
// `openCompensationCase` locks booking's `enrollments` row this way before it reads the open case
// its `disputes` row would join: a lock taken through booking would be a cycle, since booking calls
// moderation when a payment arrives late (FR-362, FR-375).
//
// The table is one of a closed union, each with its own tagged statement, so no table name is ever
// built from a string; T005 adds `availability_slots` and `enrollments` for Phase 2's moves
// (`specs/003-booking/contracts/kernel.md`). The rows are locked in id order, so two callers
// locking the same set take the locks in the same order and cannot deadlock on each other. T005
// adds `lockKey`, the transaction-scoped advisory lock of a scope and an id, for a decision over
// rows that may not exist yet, such as a teacher's slots before a new one is saved (R-206). T033 adds
// `slot_holds` and `payments`, so a path that releases holds or moves a payment locks their rows in
// rule 2's place (B29's conflict check, the owner's decision of 2026-11-03). Phase 3's T002
// (`specs/004-sessions/contracts/kernel.md`, "Locks and refusals") adds `sessions`,
// `session_remedies`, `cancellation_requests` and `disputes`, in data-model.md §5's one order, and
// `keyShareRows`, the `FOR KEY SHARE` a foreign key's check would take, taken first. T077 of
// specs/004-sessions (Q-R4 (a)) adds `verification_documents` after `teacher_profiles`: an
// administrator's action on a deleted teacher's kept data takes the profile, then its kept documents.
// B46 of specs/005-certification (Q3 (a), Q-A1 (a); contracts/kernel.md, the ijazah request's row)
// adds, after the payments, `teacher_credentials`, `ijazah_requests` and `ijazahs`, in that order.
// 003:T129 (SRS DEC-111; contracts/kernel.md, the make-up time's row) adds `makeup_times` after
// `availability_slots`: a teacher's make-up times, taken after the teacher's
// `lockKey('teacher-slots', …)`, in id order.
// 006:T049 (SRS DEC-140; specs/004-sessions/contracts/kernel.md, the notes' row) adds
// `assessment_notes` after `enrollments`: the pair's notes of a track, taken after both accounts.
// 006:T057 (SRS DEC-153, ADR 0031 D4 and D7; the same file, the discount use's row) adds
// `country_discounts` after the payments: a limited discount, locked to take one of its uses, two of
// them in id order. Giving a use back locks no discount.
//
// THE TWO RULES OF PHASE 2 (the owner's decision of 2026-11-01, the note under T005). The lock stays
// FOR UPDATE.
//
// (1) Lock, then read. A path that decides on a row's state (a slot, a hold, an application, an
// account; in Phase 3 a session, a remedy, a cancellation request, a dispute or a case) locks the
// row with `lockRows` first and reads its state again under the lock. It never
// relies on a foreign key making its insert wait (an insert referencing a row locked FOR UPDATE
// waits on its key-share check), since the waiting path then goes on with what it read before the
// lock.
//
// (2) One lock order. `users`, then `teacher_profiles` (then, T077, `verification_documents`),
// then the slot (`availability_slots`, or `lockKey('teacher-slots', …)`), then the hold, the
// enrollment, and Phase 3's `sessions`, `session_remedies`, `cancellation_requests` and
// `disputes`, then the payment. A path that inserts
// a row referencing `users` (a hold, an enrollment) locks that account with identity's
// `lockAccount` first; a row referencing several accounts (an enrollment: the student and the
// teacher) locks every one of them first, in id order, in one `lockRows(tx, 'users', ids)` call.
// `lockKey('teacher-slots', …)` comes before any `availability_slots` row; a path that takes more
// than one teacher's `lockKey('teacher-slots', …)` (a student's deletion, suspension or ban, a
// dispute resolved against a student) takes the keys in ascending teacher id order, as rows of one
// table are (Phase 3's second analysis, L1). Rows of one table are taken in id order in every
// table, holds, enrollments, sessions, remedies, requests, disputes and payments included, in one
// statement where it can. A termination path writes no row referencing an account it did not lock
// first. `LockedTable` lists its tables in this order; nothing here enforces it, so a transaction
// taking two of them takes them in the order they are listed.
//
// THE GENERAL RULE OF PHASE 3 (the owner's decisions of 2026-11-06 on the fifth and sixth
// analyses, L2 and M2; contracts/kernel.md). A path that locks, updates or inserts a row
// referencing a `sessions` row (a foreign key's key-share included) takes, before any session,
// every lock earlier in the one order that it will take. A path inserting a `session_events` row
// always takes the enrollment. No path waits on a lock earlier in the order while holding a
// session. A foreign key's check takes a key-share lock on the row it references, so an insert
// holds the session it names while its next check waits on another row; a path that holds a
// session while it waits on a lock earlier in the order can deadlock with one that takes them in
// the order. A path that inserts a row referencing an account and a session and changes neither
// (the video webhook's participant event) takes the account with `keyShareRows` first, in the
// account's place of the order; it does not stand in for `lockRows` where the path decides on
// the account's state (rule 1).
import type { Transaction } from './prisma.repository.js';

/** The tables a move locks rows of, listed in the one lock order (rule 2 above). */
export type LockedTable =
  | 'users'
  | 'teacher_profiles'
  // T077 of specs/004-sessions (Q-R4 (a)): a deleted teacher's kept documents, after the profile.
  | 'verification_documents'
  | 'availability_slots'
  // 003:T129 (SRS DEC-111; the owner's Q-1 (a) and Q-14 (a) of 2026-11-29; kernel.md, the make-up
  // time's row): a teacher's make-up times, after the weekly slots and after the teacher's
  // `lockKey('teacher-slots', …)`.
  | 'makeup_times'
  // 006:T024 of specs/006-programme (B-FA; SRS DEC-115; the conflict check's §2.6, kernel.md's
  // `bookFree` row): a track's open free offer, after the make-up times and before the holds.
  | 'free_assessment_offers'
  | 'slot_holds'
  // 006:T006 of specs/006-programme (the owner's approval of 2026-11-22; kernel.md, the confirm
  // step's row): a programme, keyed by its enrollment, after the holds and before the enrollments.
  | 'programmes'
  | 'enrollments'
  // 006:T049 of specs/006-programme (R4; SRS DEC-140; kernel.md, the notes' row): the pair's
  // assessment notes on a track, after the enrollment whose offer writes them.
  | 'assessment_notes'
  // 006:T041 of specs/006-programme (B-MW lane e1; ADR 0028 D6; kernel.md, T041's rows): a time
  // request, after its enrollment and before the sessions an accepted swap moves.
  | 'enrollment_time_requests'
  | 'sessions'
  | 'session_remedies'
  | 'cancellation_requests'
  | 'disputes'
  | 'payments'
  // 006:T057 of specs/006-programme (the country batch; kernel.md, the discount use's row): a limited
  // country discount, after the enrollment that takes a use of it and that enrollment's orders.
  | 'country_discounts'
  // B46 lane A (specs/005-certification T006, the owner's Q-A1 (a)): the approved credential a request
  // freezes, locked by catalog's chain read, before the request.
  | 'teacher_credentials'
  // B46 (specs/005-certification, Q3 (a); contracts/kernel.md, the ijazah row): a request, then its ijazah, after the payments.
  | 'ijazah_requests'
  | 'ijazahs';

/** Locks the rows of `table` whose id is in `ids`, FOR UPDATE, until the transaction ends. */
export async function lockRows(
  tx: Transaction,
  table: LockedTable,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  switch (table) {
    case 'users':
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'teacher_profiles':
      await tx.$queryRaw`SELECT 1 FROM teacher_profiles WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'verification_documents':
      await tx.$queryRaw`SELECT 1 FROM verification_documents WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'availability_slots':
      await tx.$queryRaw`SELECT 1 FROM availability_slots WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'makeup_times':
      await tx.$queryRaw`SELECT 1 FROM makeup_times WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'free_assessment_offers':
      await tx.$queryRaw`SELECT 1 FROM free_assessment_offers WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'slot_holds':
      await tx.$queryRaw`SELECT 1 FROM slot_holds WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'programmes':
      await tx.$queryRaw`SELECT 1 FROM programmes WHERE enrollment_id = ANY(${ids}::uuid[]) ORDER BY enrollment_id FOR UPDATE`;
      return;
    case 'enrollments':
      await tx.$queryRaw`SELECT 1 FROM enrollments WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'assessment_notes':
      await tx.$queryRaw`SELECT 1 FROM assessment_notes WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'enrollment_time_requests':
      await tx.$queryRaw`SELECT 1 FROM enrollment_time_requests WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'sessions':
      await tx.$queryRaw`SELECT 1 FROM sessions WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'session_remedies':
      await tx.$queryRaw`SELECT 1 FROM session_remedies WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'cancellation_requests':
      await tx.$queryRaw`SELECT 1 FROM cancellation_requests WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'disputes':
      await tx.$queryRaw`SELECT 1 FROM disputes WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'payments':
      await tx.$queryRaw`SELECT 1 FROM payments WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'country_discounts':
      await tx.$queryRaw`SELECT 1 FROM country_discounts WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'teacher_credentials':
      await tx.$queryRaw`SELECT 1 FROM teacher_credentials WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'ijazah_requests':
      await tx.$queryRaw`SELECT 1 FROM ijazah_requests WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
    case 'ijazahs':
      await tx.$queryRaw`SELECT 1 FROM ijazahs WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
      return;
  }
}

/** The tables `keyShareRows` takes rows of: the accounts only (contracts/kernel.md). */
export type KeySharedTable = 'users';

/**
 * Takes `FOR KEY SHARE` on the rows of `table` whose id is in `ids`, in id order, until the
 * transaction ends: the lock a foreign key's check would take, taken first and in the account's
 * place of the one order, by a path that inserts a row referencing an account and a session and
 * changes neither (the general rule above). It waits on a `FOR UPDATE` of the row and lets
 * another `FOR KEY SHARE` through.
 */
export async function keyShareRows(
  tx: Transaction,
  table: KeySharedTable,
  ids: readonly string[],
): Promise<void> {
  if (ids.length === 0) return;
  switch (table) {
    case 'users':
      await tx.$queryRaw`SELECT 1 FROM users WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR KEY SHARE`;
      return;
  }
}

/**
 * What an advisory lock is taken over: `'teacher-slots'`, a teacher's slots by the teacher's user
 * id, taken in rule 2's place of the slot (R-206); 006:T004 (SRS DEC-110, Q-D1 (a)):
 * `'programme-switch'`, the programme's switch, taken before it is read for a new old-style
 * ijazah-track package and before it is written, ahead of every row lock of either path.
 * 006:T025/T026 (B-FA; SRS DEC-115; kernel.md's `bookFree` and `freeOffers` rows):
 * `'free-assessment'`, a track's free offer by the track, taken after the accounts and before the
 * slot: it serializes the offer's turn-on and turn-off, the end-date job, an allowance's correction and
 * the free bookings; the track's open offer row (`FOR UPDATE`) serialises the free bookings, and for
 * them the key stays as a cheap first wait (PR #165 r1 nit 1).
 * 002:T194 (R1; PR #172 r1, Saif's half A #2): `'otp-code'`, one address's one-time codes of one
 * purpose, keyed `destination:purpose`, taken first in the request's write; the latest code is read
 * again under it, so two requests at the same instant pass the resend wait once. No row lock follows.
 * 006:T055 (PR #176 r1 Major 2; kernel.md's `exchange_rates` row): `'exchange-rates'`, the rates' turn,
 * one for every currency, taken by each writer of `exchange_rates` before it reads what it decides on.
 */
export type LockScope =
  'teacher-slots' | 'programme-switch' | 'free-assessment' | 'otp-code' | 'exchange-rates';

/**
 * Takes the advisory lock of `scope` and `id` until the transaction ends, at commit or rollback; a
 * second caller of the same pair waits until then (R-206).
 */
export async function lockKey(tx: Transaction, scope: LockScope, id: string): Promise<void> {
  // `$executeRaw`: the function answers a `void` column, which `$queryRaw` refuses to read.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${scope}), hashtext(${id}))`;
}

/**
 * 006:T037 of specs/006-programme (B-MW; SRS DEC-124; the owner's §H 42; kernel.md, the
 * `settings.update` row): locks the `settings` rows of `keys`, FOR UPDATE, in key order, until the
 * transaction ends. `settings` is keyed by its text `key`, not by a uuid, so it is not a
 * `LockedTable`. Taken by a change the cross-setting rules bind (002:T220), before its own row's write: two
 * changes of one pair take its rows in the same order and cannot deadlock, and the second reads
 * the first's committed value.
 */
export async function lockSettings(
  tx: Pick<Transaction, '$queryRaw'>,
  keys: readonly string[],
): Promise<void> {
  if (keys.length === 0) return;
  await tx.$queryRaw`SELECT 1 FROM settings WHERE key = ANY(${keys}::text[]) ORDER BY key FOR UPDATE`;
}

/**
 * 003:T148 (SRS DEC-159; ADR 0019 D3; kernel.md, the 003:T148 row): locks every administrator who can sign
 * in (active, with a password set, as `scripts/ops/first-admin.ts` counts them: the seeded one has none),
 * in id order, in one statement, until the transaction ends; answers their ids. Two calls wait for each
 * other, and the second reads the rows again and no longer finds one the first disabled. FOR NO KEY UPDATE,
 * so a foreign key's key share (an audit entry, a mark) never waits on it. Taken after the caller's fresh
 * code is judged: a wrong code is counted on a connection of its own, which would wait on this lock.
 */
export async function lockSigningAdministrators(
  tx: Pick<Transaction, '$queryRaw'>,
): Promise<ReadonlySet<string>> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM admin_users
     WHERE is_active AND password_set_at IS NOT NULL
     ORDER BY id FOR NO KEY UPDATE`;
  return new Set(rows.map(({ id }) => id));
}
