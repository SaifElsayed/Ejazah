// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143; the reviewer's
// refinements (2) of 2026-12-13), on the database: which accounts the notice is due to, the claim that
// makes a mail once per account and version, its release after a failed send, today's count for the
// daily cap, and the panel's outlook. Due: live, neither banned nor stopped (suspended), no deletion
// pending, an address, no acceptance of the version and not mailed for it, so a gender review's
// \`verification_required\` account is mailed (lane D4's Q-e, the reviewer's exclusion list); never a
// banned, stopped or in-grace account, one already on the version, or one already mailed for it.
//
// The table holds other specs' accounts, so each spec raises a version of its own (no account has
// accepted or been mailed for it) and reads the page from a marker taken just before its accounts
// were made (\`uuidv7()\`, time-ordered ids), keeping only its own.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { addHours } from '@ijazah/time';
import { afterAll, describe, expect, it } from 'vitest';

import { transactionTimestamp } from '../../platform/db/db-clock.js';
import { closeDatabase, type Transaction } from '../../platform/db/prisma.repository.js';
import { drawRowId } from '../../platform/db/row-id.js';
import { createAccount, openSpecDatabase, rowsOf } from './__fixtures__/identity.js';
import { TermsNoticeRepository, termsNoticeOutlook } from './terms-notice.repository.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

const repository = new TermsNoticeRepository(database);

/**
 * PR #172 r3, Minor 11: a count over the whole `users` table, read before and after this spec's own
 * change, on one REPEATABLE READ transaction, so another spec file's account, claim or ban committed in
 * between is invisible and the exact difference is this spec's alone.
 */
const isolated = <T>(work: (tx: Transaction) => Promise<T>): Promise<T> =>
  database.$transaction(work, { isolationLevel: 'RepeatableRead' });

/** A version no other spec's account accepted or was mailed for. */
const freshVersion = () => `spec-${randomUUID().slice(0, 8)}`;

/** A time-ordered id drawn by the database (`uuidv7()`, the kernel's `drawRowId`). */
const marker = (): Promise<string> => drawRowId(database);

/** One account of each kind, made after a marker. */
async function accounts(version: string) {
  const after = await marker();
  const due = (await createAccount(database)).userId;
  const mailedEarlier = (await createAccount(database)).userId;
  await database.user.update({
    where: { id: mailedEarlier },
    data: { termsNoticeVersion: 'an-older-version', termsNoticeMailedAt: new Date() },
  });
  // Lane D4's Q-e: a gender review's account is neither banned nor stopped, so it is due.
  const underReview = (await createAccount(database, { accountStatus: 'verification_required' }))
    .userId;
  const accepted = (await createAccount(database)).userId;
  await database.termsAcceptance.create({ data: { userId: accepted, termsVersion: version } });
  const mailed = (await createAccount(database)).userId;
  await database.user.update({
    where: { id: mailed },
    data: { termsNoticeVersion: version, termsNoticeMailedAt: new Date() },
  });
  const suspended = (await createAccount(database, { accountStatus: 'suspended' })).userId;
  const banned = (await createAccount(database)).userId;
  await database.user.update({
    where: { id: banned },
    data: { accountStatus: 'banned', bannedAt: new Date() },
  });
  const inGrace = (await createAccount(database)).userId;
  await database.user.update({ where: { id: inGrace }, data: { deletionRequestedAt: new Date() } });
  const deleted = (await createAccount(database)).userId;
  await rowsOf(database).softDelete(deleted);
  return {
    after,
    due: [due, mailedEarlier, underReview],
    excluded: { accepted, mailed, suspended, banned, inGrace, deleted },
  };
}

describe('the Terms notice’s candidates (R1 T205 as amended)', () => {
  it('pages the live accounts neither banned nor stopped, not on the version and not mailed for it, by id', async () => {
    const version = freshVersion();
    const { after, due, excluded } = await accounts(version);
    const page = await repository.duePage(version, { after, take: 1_000 });
    const mine = new Set([...due, ...Object.values(excluded)]);
    expect(page.filter(({ userId }) => mine.has(userId)).map(({ userId }) => userId)).toEqual(due);
    expect(page.find(({ userId }) => userId === due[0])).toMatchObject({
      timezone: 'Africa/Cairo',
      email: expect.stringContaining('@'),
    });
    const ids = page.map(({ userId }) => userId);
    expect(ids).toEqual([...ids].sort());
  });

  it('reads one page at most `take` long, after the id it is given', async () => {
    const version = freshVersion();
    const { after, due } = await accounts(version);
    const [first] = await repository.duePage(version, { after, take: 1 });
    expect(first?.userId).toBeDefined();
    const next = await repository.duePage(version, { after: first?.userId ?? after, take: 1 });
    expect(next).toHaveLength(1);
    expect(String(next[0]?.userId) > String(first?.userId)).toBe(true);
    expect(due).toHaveLength(3);
  });

  it.each(['accepted', 'mailed', 'suspended', 'banned', 'inGrace', 'deleted'] as const)(
    'never claims a %s account',
    async (kind) => {
      const version = freshVersion();
      const { excluded } = await accounts(version);
      await expect(repository.claim(excluded[kind], version)).resolves.toBeNull();
    },
  );

  it('claims a gender review’s verification_required account (lane D4’s Q-e)', async () => {
    const version = freshVersion();
    const { due } = await accounts(version);
    await expect(repository.claim(due[2] as string, version)).resolves.toMatchObject({
      userId: due[2],
      version,
    });
  });
});

describe('the claim that makes the notice once (R1 T205 as amended)', () => {
  it('claims a due account once: the version and the instant written, a second claim refused', async () => {
    const version = freshVersion();
    const { due } = await accounts(version);
    const now = await transactionTimestamp(database);
    const claim = await repository.claim(due[1] as string, version);
    expect(claim).toMatchObject({
      userId: due[1],
      version,
      previous: { version: 'an-older-version', mailedAt: expect.any(Date) },
    });
    expect((claim?.mailedAt.getTime() ?? 0) >= now.getTime()).toBe(true);
    const row = await rowsOf(database).user(due[1] as string);
    expect(row?.termsNoticeVersion).toBe(version);
    expect(row?.termsNoticeMailedAt).toEqual(claim?.mailedAt);
    await expect(repository.claim(due[1] as string, version)).resolves.toBeNull();
  });

  it('gives a claim back: the values it replaced, then the account is due again', async () => {
    const version = freshVersion();
    const { after, due } = await accounts(version);
    const before = await rowsOf(database).user(due[0] as string);
    const claim = await repository.claim(due[0] as string, version);
    if (claim === null) throw new Error('not claimed');
    await repository.release(claim);
    const row = await rowsOf(database).user(due[0] as string);
    expect([row?.termsNoticeVersion, row?.termsNoticeMailedAt]).toEqual([
      before?.termsNoticeVersion,
      before?.termsNoticeMailedAt,
    ]);
    const page = await repository.duePage(version, { after, take: 1_000 });
    expect(page.map(({ userId }) => userId)).toContain(due[0]);
  });

  it('counts today’s notice mails, a claim among them', async () => {
    const version = freshVersion();
    const { due } = await accounts(version);
    const { before, after } = await isolated(async (tx) => {
      const own = new TermsNoticeRepository(tx);
      const before = await own.mailedToday();
      await own.claim(due[0] as string, version);
      return { before, after: await own.mailedToday() };
    });
    expect(after).toBe(before + 1);
  });
});

describe('the panel’s outlook of a version’s notice (R1 T205 as amended)', () => {
  it('counts the accounts mailed for it and those still to mail, the days left and the next run', async () => {
    const version = freshVersion();
    const { due } = await accounts(version);
    // The instants on the database's clock: three and a half days on, and an hour on.
    const now = await transactionTimestamp(database);
    const effectiveOn = addHours(now, 3 * 24 + 12);
    const hourOn = new Date(addHours(now, 1));
    const asked = { version, effectiveOn, schedule: '20 * * * *' };
    const { before, after } = await isolated(async (tx) => {
      const before = await termsNoticeOutlook(tx, asked);
      await new TermsNoticeRepository(tx).claim(due[0] as string, version);
      return { before, after: await termsNoticeOutlook(tx, asked) };
    });
    // The fresh version's only mails are this spec's: its one earlier "mailed" account and its claim.
    expect([before.mailed, after.mailed]).toEqual([1, 2]);
    expect(after.toMail).toBe(before.toMail - 1);
    expect(before.toMail).toBeGreaterThanOrEqual(2);
    expect(after.daysLeft).toBe(4);
    expect(after.nextRunAt.getUTCMinutes()).toBe(20);
    expect(after.nextRunAt > now).toBe(true);
    expect(after.nextRunAt <= hourOn).toBe(true);
  });

  // Lane D4's Q-e: the outlook counts by the sweep's own predicate: an account under a gender review
  // is still to mail, and the same account banned is not.
  it('counts a verification_required account among those still to mail, and a banned one not', async () => {
    const version = freshVersion();
    const { userId } = await createAccount(database, { accountStatus: 'verification_required' });
    const asked = { version, effectiveOn: '2030-01-01T00:00:00Z', schedule: '20 * * * *' };
    const { underReview, banned } = await isolated(async (tx) => {
      const underReview = await termsNoticeOutlook(tx, asked);
      await tx.user.update({
        where: { id: userId },
        data: { accountStatus: 'banned', bannedAt: new Date() },
      });
      return { underReview, banned: await termsNoticeOutlook(tx, asked) };
    });
    expect(banned.toMail).toBe(underReview.toMail - 1);
  });

  it('answers no days left once the effective day has passed', async () => {
    const outlook = await termsNoticeOutlook(database, {
      version: freshVersion(),
      effectiveOn: '2020-01-01T00:00:00Z',
      schedule: '20 * * * *',
    });
    expect(outlook.daysLeft).toBe(0);
    expect(outlook.mailed).toBe(0);
  });
});
