// 003:T148 (SRS DEC-159, FR-ADMIN-1; ADR 0019 D3 as amended): another administrator sends an
// administrator a new invitation, for a fresh code: the password is cleared, every session ended and
// every earlier link dead, the second factor kept; and at least one administrator who can sign in always
// remains. Two administrators acting on each other at once run one after the other under the kernel's
// `lockSigningAdministrators` (kernel.md), in both orders of their ids; the one who lost is told so.
// Over the real database. It sits in the module and not in `tests/db-integrity`: only the admin module may
// reach its services (R-API-4).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { hashPassword, verifyPassword } from '../../platform/crypto/hashing.js';
import { closeDatabase, type Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import {
  type AdminWorld,
  buildAdmin,
  inTransaction,
  openSpecDatabase,
  type SpecAdmin,
} from './__fixtures__/admin.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

let world: AdminWorld;
beforeEach(() => {
  world = buildAdmin(database);
});

const NEW_PASSWORD = 'a new admin passphrase';

async function refusal(work: Promise<unknown>): Promise<DomainError> {
  const error: unknown = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof DomainError))
    throw new Error(`expected a DomainError, got ${String(error)}`);
  return error;
}

async function linkOf(adminId: string): Promise<string> {
  const prepared = await world.invites.prepare(adminId);
  if (prepared === null) throw new Error('the invite was not prepared');
  return new URL(prepared.link).hash.replace('#token=', '');
}

const invitedAdministrator = () =>
  world.createAdministrator({ password: null, enrolled: false, invitedAt: world.clock.now() });

const reinvite = async (actor: SpecAdmin, target: SpecAdmin) => {
  const code = await world.currentCode(actor.adminId);
  return inTransaction(database, (tx) =>
    world.admins.reinvite(tx, actor.adminId, target.adminId, code),
  );
};

/** The first call's transaction held open after its work; the second sent, given time, then both ended. */
async function atOnce(
  first: (tx: Transaction) => Promise<unknown>,
  second: (tx: Transaction) => Promise<unknown>,
): Promise<unknown> {
  let letGo: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  let done: () => void = () => undefined;
  const acted = new Promise<void>((resolve) => {
    done = resolve;
  });
  const holding = inTransaction(database, async (tx) => {
    await first(tx);
    done();
    await held;
  });
  await Promise.race([acted, holding]);
  const outcome = inTransaction(database, second).then(
    () => 'done',
    (error: unknown) => error,
  );
  await new Promise((resolve) => setTimeout(resolve, 400));
  letGo();
  await holding;
  return outcome;
}

describe('one administrator who can sign in always remains (DEC-159)', () => {
  /** Two administrators by id, and the code each would send. */
  async function pair() {
    const made = [await world.createAdministrator(), await world.createAdministrator()];
    const [low, high] = made.sort((a, b) => (a.adminId < b.adminId ? -1 : 1));
    if (low === undefined || high === undefined) throw new Error('two administrators');
    return { low, high };
  }
  const CALLER_NOT_ACTIVE = {
    code: 'CONFLICT',
    details: [{ path: 'adminId', code: 'caller_not_active' }],
  };

  it.each(['low', 'high'] as const)(
    'two disable each other at once, the %s id first: the first is done, the second refused',
    async (which) => {
      const { low, high } = await pair();
      const [first, second] = which === 'low' ? [low, high] : [high, low];
      const codes = {
        first: await world.currentCode(first.adminId),
        second: await world.currentCode(second.adminId),
      };
      const outcome = await atOnce(
        (tx) => world.admins.disable(tx, first.adminId, second.adminId, codes.first),
        (tx) => world.admins.disable(tx, second.adminId, first.adminId, codes.second),
      );
      expect((await world.rows.administrator(first.adminId)).isActive).toBe(true);
      expect((await world.rows.administrator(second.adminId)).isActive).toBe(false);
      expect(outcome).toBeInstanceOf(DomainError);
      expect(outcome).toMatchObject(CALLER_NOT_ACTIVE);
    },
  );

  it('an administrator whose password is cleared meanwhile disables no one', async () => {
    const { low, high } = await pair();
    const codes = {
      low: await world.currentCode(low.adminId),
      high: await world.currentCode(high.adminId),
    };
    const outcome = await atOnce(
      (tx) => world.admins.reinvite(tx, low.adminId, high.adminId, codes.low),
      (tx) => world.admins.disable(tx, high.adminId, low.adminId, codes.high),
    );
    expect(outcome).toMatchObject(CALLER_NOT_ACTIVE);
    expect((await world.rows.administrator(low.adminId)).isActive).toBe(true);
  });

  it('an administrator disabled meanwhile invites no one, and the other keeps the password', async () => {
    const { low, high } = await pair();
    const codes = {
      low: await world.currentCode(low.adminId),
      high: await world.currentCode(high.adminId),
    };
    const outcome = await atOnce(
      (tx) => world.admins.disable(tx, high.adminId, low.adminId, codes.high),
      (tx) => world.admins.reinvite(tx, low.adminId, high.adminId, codes.low),
    );
    expect(outcome).toMatchObject(CALLER_NOT_ACTIVE);
    expect((await world.rows.administrator(high.adminId)).passwordSetAt).not.toBeNull();
    expect(world.queued).toEqual([]);
  });

  // The fresh code's count and the clearing of an expired lock are written on a connection of their own:
  // taken before them, the lock on the caller's row would make the call wait for itself.
  it('a wrong code is counted at once, and an expired lock cleared, before the lock is taken', async () => {
    const { low, high } = await pair();
    const wrong = (await world.currentCode(low.adminId)) === '000000' ? '111111' : '000000';
    const refused = await refusal(
      inTransaction(database, (tx) => world.admins.disable(tx, low.adminId, high.adminId, wrong)),
    );
    expect(refused.code).toBe('CODE_INVALID');
    expect((await world.rows.administrator(low.adminId)).failedSignInCount).toBe(1);

    await world.rows.setAdministrator(low.adminId, { lockedUntilAt: world.clock.now() });
    world.clock.advance(30);
    const code = await world.currentCode(low.adminId);
    await inTransaction(database, (tx) =>
      world.admins.disable(tx, low.adminId, high.adminId, code),
    );
    expect((await world.rows.administrator(low.adminId)).lockedUntilAt).toBeNull();
    expect((await world.rows.administrator(high.adminId)).isActive).toBe(false);
  });
});

describe('reinvite (DEC-159)', () => {
  it('a lost password: cleared, the sessions ended, the second factor and its codes kept', async () => {
    const actor = await world.createAdministrator();
    const target = await world.createAdministrator({ failedSignInCount: 3 });
    await inTransaction(database, async (tx) =>
      world.admins.regenerateRecoveryCodes(
        tx,
        target.adminId,
        await world.currentCode(target.adminId),
      ),
    );
    const { sessionToken } = await world.auth.signIn(target.email, target.password);
    await world.rows.setAdministrator(target.adminId, { failedSignInCount: 3 });
    const before = await world.rows.administrator(target.adminId);
    const codes = await world.rows.recoveryCodes(target.adminId);

    expect(await reinvite(actor, target)).toEqual({ passwordSet: true });

    const row = await world.rows.administrator(target.adminId);
    expect(row).toMatchObject({
      passwordHash: null,
      passwordSetAt: null,
      invitedAt: world.clock.now(),
      failedSignInCount: 0,
      lockedUntilAt: null,
      isActive: true,
      invitedByAdminId: before.invitedByAdminId,
      mfaEnrolledAt: before.mfaEnrolledAt,
      mfaLastAcceptedStep: before.mfaLastAcceptedStep,
      mfaSecretEncrypted: before.mfaSecretEncrypted,
    });
    expect(await world.rows.recoveryCodes(target.adminId)).toEqual(codes);
    expect(await world.sessions.resolve(sessionToken)).toBeNull();
    // L8-6: ended themselves, not only shut out while there is no password: the same session, with a
    // password back in the row, still answers nothing.
    const ended = await world.rows.sessions(target.adminId);
    expect(ended.map(({ revokedAt }) => revokedAt)).toEqual([world.clock.now()]);
    const { passwordHash, passwordSetAt } = before;
    await world.rows.setAdministrator(target.adminId, { passwordHash, passwordSetAt });
    expect(await world.sessions.resolve(sessionToken)).toBeNull();
    await world.rows.setAdministrator(target.adminId, { passwordHash: null, passwordSetAt: null });
    expect((await refusal(world.auth.signIn(target.email, target.password))).code).toBe(
      'ADMIN_SIGN_IN_FAILED',
    );
    expect(world.queued).toEqual([target.adminId]);

    await world.auth.setPassword(await linkOf(target.adminId), NEW_PASSWORD);
    expect((await world.auth.signIn(target.email, NEW_PASSWORD)).next).toBe('mfa');
  });

  it('an expired invitation: the old link stays dead, the new one sets the password', async () => {
    const actor = await world.createAdministrator();
    const target = await invitedAdministrator();
    const old = await linkOf(target.adminId);
    world.clock.advance(49 * 3600);
    expect(await reinvite(actor, target)).toEqual({ passwordSet: false });
    expect((await refusal(world.auth.setPassword(old, NEW_PASSWORD))).code).toBe('INVITE_INVALID');
    await world.auth.setPassword(await linkOf(target.adminId), NEW_PASSWORD);
    expect((await world.auth.signIn(target.email, NEW_PASSWORD)).next).toBe('setup');
  });

  it('a link read before a new invitation sets no password after it', async () => {
    const target = await invitedAdministrator();
    const link = await linkOf(target.adminId);
    // The new invitation lands while the old link's password is being hashed.
    const slow = buildAdmin(database, {
      passwords: {
        hash: async (password) => {
          world.clock.advance(60);
          await world.rows.setAdministrator(target.adminId, { invitedAt: world.clock.now() });
          return hashPassword(password);
        },
        verify: verifyPassword,
      },
    });
    expect((await refusal(slow.auth.setPassword(link, NEW_PASSWORD))).code).toBe('INVITE_INVALID');
    expect((await world.rows.administrator(target.adminId)).passwordSetAt).toBeNull();
  });

  it('an invitation written by a script, to the microsecond, still sets its password', async () => {
    const target = await invitedAdministrator();
    await world.rows.invitedToTheMicrosecond(target.adminId, world.clock.now());
    await world.auth.setPassword(await linkOf(target.adminId), NEW_PASSWORD);
    expect((await world.rows.administrator(target.adminId)).passwordSetAt).not.toBeNull();
  });

  it('refuses oneself, a disabled account and an unknown one, and queues nothing', async () => {
    const actor = await world.createAdministrator();
    expect((await refusal(reinvite(actor, actor))).code).toBe('FORBIDDEN');
    const gone = await world.createAdministrator({ isActive: false });
    const refused = await refusal(reinvite(actor, gone));
    expect(refused.code).toBe('CONFLICT');
    expect(refused.details).toBeUndefined();
    const none = { ...gone, adminId: '00000000-0000-7000-8000-000000000000' };
    expect((await refusal(reinvite(actor, none))).code).toBe('NOT_FOUND');
    expect((await world.rows.administrator(gone.adminId)).invitedAt).toBeNull();
    expect(world.queued).toEqual([]);
  });

  it('writes nothing for a wrong code', async () => {
    const actor = await world.createAdministrator();
    const target = await world.createAdministrator();
    const before = await world.rows.administrator(target.adminId);
    const wrong = (await world.currentCode(actor.adminId)) === '000000' ? '111111' : '000000';
    const refused = await refusal(
      inTransaction(database, (tx) =>
        world.admins.reinvite(tx, actor.adminId, target.adminId, wrong),
      ),
    );
    expect(refused.code).toBe('CODE_INVALID');
    expect(await world.rows.administrator(target.adminId)).toEqual(before);
    expect(world.queued).toEqual([]);
  });

  it('queues the mail only once the change has committed', async () => {
    const actor = await world.createAdministrator();
    const target = await world.createAdministrator();
    const code = await world.currentCode(actor.adminId);
    const rolledBack = new Error('rolled back');
    await expect(
      inTransaction(database, async (tx) => {
        await world.admins.reinvite(tx, actor.adminId, target.adminId, code);
        expect(world.queued).toEqual([]);
        throw rolledBack;
      }),
    ).rejects.toBe(rolledBack);
    expect(world.queued).toEqual([]);
    expect((await world.rows.administrator(target.adminId)).passwordSetAt).not.toBeNull();
  });
});
