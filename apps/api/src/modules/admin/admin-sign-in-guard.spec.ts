// T149 (the full review of 2026-10-24, W2 to W6; the owner's decisions of 2026-12-07): the
// administrator's sign-in is audited, its token replaced, and the three actions on another
// administrator ask a fresh code.
//
// - AUDITED: a failed sign-in of a known administrator, a lockout, a recovery code's use, the second
//   factor's enrolment and the password's setting, each a row naming the account itself, written with
//   what it records. An unknown address is one log line without the address: `audit_logs.admin_id`
//   names an administrator.
// - REPLACED: the token the password opened names nothing once the second factor has passed; the
//   answer carries the one that does, for the same session and the same end.
// - FRESH: `admins.add`, `disable` and `resetMfa` ask a current code as T096's regeneration does.
//
// The limit per client address is `auth.router.spec.ts`'s. Over the real database and the spec's own
// clock.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { totpCode } from '../../platform/crypto/totp.js';
import { closeDatabase } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import {
  type AdminWorld,
  buildAdmin,
  inTransaction,
  openSpecDatabase,
  type SpecAdmin,
  uniqueEmail,
} from './__fixtures__/admin.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

let world: AdminWorld;
beforeEach(() => {
  world = buildAdmin(database);
});

const WRONG_CODE = '000000';
const STEP = 30;

/** The code of the domain error `work` rejects with. */
async function refused(work: Promise<unknown>): Promise<string> {
  const error: unknown = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof DomainError)) throw new Error(`expected a refusal, got ${String(error)}`);
  return error.code;
}

/** What the log holds on the administrator: who acted, the action and what it left. */
async function audited(adminId: string) {
  const entries = await world.rows.auditEntriesOf(adminId);
  return entries.map(({ adminId: actor, action, targetType, after }) => ({
    actor,
    action,
    targetType,
    after,
  }));
}

const own = (admin: SpecAdmin, action: string, after: unknown = null) => ({
  actor: admin.adminId,
  action,
  targetType: 'admin',
  after,
});

const failed = (admin: SpecAdmin, cause: string) => own(admin, 'admin.sign_in_failed', { cause });

describe('a failed sign-in is audited (T149, W2)', () => {
  it('a wrong password of a known administrator', async () => {
    const admin = await world.createAdministrator();
    await refused(world.auth.signIn(admin.email, 'a wrong password'));
    expect(await audited(admin.adminId)).toEqual([failed(admin, 'wrong_password')]);
  });

  it('a right password of a disabled administrator', async () => {
    const admin = await world.createAdministrator({ isActive: false });
    await refused(world.auth.signIn(admin.email, admin.password));
    expect(await audited(admin.adminId)).toEqual([failed(admin, 'disabled')]);
  });

  it('a password for an administrator who has set none', async () => {
    const admin = await world.createAdministrator({ password: null });
    await refused(world.auth.signIn(admin.email, 'any password at all'));
    expect(await audited(admin.adminId)).toEqual([failed(admin, 'password_not_set')]);
  });

  it('a right password of a locked administrator', async () => {
    const admin = await world.createAdministrator({
      failedSignInCount: 5,
      lockedUntilAt: new Date('2026-10-20T08:10:00Z'),
    });
    await refused(world.auth.signIn(admin.email, admin.password));
    expect(await audited(admin.adminId)).toEqual([failed(admin, 'locked')]);
  });

  it('an unknown address is one log line, without the address', async () => {
    const email = uniqueEmail();
    await refused(world.auth.signIn(email, 'whatever password'));
    expect(world.warnings).toEqual([
      [{ reason: 'unknown_email' }, 'An administrator’s sign-in was refused'],
    ]);
    expect(JSON.stringify(world.warnings)).not.toContain(email);
  });

  it('a wrong code of the second factor', async () => {
    const admin = await world.createAdministrator();
    const { sessionToken } = await world.auth.signIn(admin.email, admin.password);
    await refused(world.auth.verifyMfa(sessionToken, WRONG_CODE));
    expect(await audited(admin.adminId)).toEqual([failed(admin, 'wrong_code')]);
  });

  it('a wrong recovery code', async () => {
    const admin = await world.createAdministrator();
    const { sessionToken } = await world.auth.signIn(admin.email, admin.password);
    await refused(world.auth.recover(sessionToken, '0000000000'));
    expect(await audited(admin.adminId)).toEqual([failed(admin, 'wrong_recovery_code')]);
  });

  it('a wrong code of the second factor’s setup', async () => {
    const admin = await world.createAdministrator({ enrolled: false });
    const { sessionToken } = await world.auth.signIn(admin.email, admin.password);
    await world.auth.beginSetup(sessionToken);
    await refused(world.auth.confirmSetup(sessionToken, WRONG_CODE));
    expect(await audited(admin.adminId)).toEqual([failed(admin, 'wrong_setup_code')]);
  });

  it('a right code of an account locked since its password', async () => {
    const admin = await world.createAdministrator();
    const { sessionToken } = await world.auth.signIn(admin.email, admin.password);
    await world.rows.setAdministrator(admin.adminId, {
      failedSignInCount: 5,
      lockedUntilAt: new Date('2026-10-20T08:10:00Z'),
    });
    const code = await world.currentCode(admin.adminId);
    expect(await refused(world.auth.verifyMfa(sessionToken, code))).toBe('ADMIN_SIGN_IN_FAILED');
    expect(await audited(admin.adminId)).toEqual([failed(admin, 'locked')]);
  });

  it('a sign-in that passes writes no failure', async () => {
    const admin = await world.createAdministrator();
    const { sessionToken } = await world.auth.signIn(admin.email, admin.password);
    await world.auth.verifyMfa(sessionToken, await world.currentCode(admin.adminId));
    expect(await audited(admin.adminId)).toEqual([]);
    expect(world.warnings).toEqual([]);
  });
});

describe('a lockout is audited (T149, W2)', () => {
  const LOCKED_OUT = { lockedUntilAt: '2026-10-20T08:15:00.000Z' };

  it('once, by the failure that reached the count', async () => {
    const admin = await world.createAdministrator({ failedSignInCount: 3 });
    const lockouts = async () =>
      (await audited(admin.adminId)).filter(({ action }) => action === 'admin.locked_out');
    await refused(world.auth.signIn(admin.email, 'a wrong password'));
    expect(await lockouts()).toEqual([]);
    await refused(world.auth.signIn(admin.email, 'a wrong password'));
    expect(await lockouts()).toEqual([own(admin, 'admin.locked_out', LOCKED_OUT)]);
    await refused(world.auth.signIn(admin.email, 'a wrong password'));
    expect(await lockouts()).toHaveLength(1);
  });

  it('by the wrong codes of the admins page too', async () => {
    const admin = await world.createAdministrator({ failedSignInCount: 4 });
    await refused(
      inTransaction(database, (tx) =>
        world.admins.regenerateRecoveryCodes(tx, admin.adminId, WRONG_CODE),
      ),
    );
    expect(await audited(admin.adminId)).toEqual([own(admin, 'admin.locked_out', LOCKED_OUT)]);
  });
});

// Each enrolment hashes ten codes with Argon2id (as `admin-auth.service.spec.ts`'s recovery codes).
describe(
  'what the second factor and the invite link change is audited (T149, W2)',
  { timeout: 15_000 },
  () => {
    async function enrolling() {
      const admin = await world.createAdministrator({ enrolled: false });
      const { sessionToken } = await world.auth.signIn(admin.email, admin.password);
      const { manualKey } = await world.auth.beginSetup(sessionToken);
      return { admin, sessionToken, code: await totpCode(manualKey, world.clock.now()) };
    }

    it('the enrolment', async () => {
      const { admin, sessionToken, code } = await enrolling();
      await world.auth.confirmSetup(sessionToken, code);
      expect(await audited(admin.adminId)).toEqual([own(admin, 'admin.mfa_enrolled')]);
    });

    it('a recovery code’s use, with how many are left and never the code', async () => {
      const { admin, sessionToken, code } = await enrolling();
      const { recoveryCodes } = await world.auth.confirmSetup(sessionToken, code);
      const [spent = ''] = recoveryCodes;
      const next = await world.auth.signIn(admin.email, admin.password);
      await world.auth.recover(next.sessionToken, spent);
      const entries = await audited(admin.adminId);
      expect(entries).toContainEqual(own(admin, 'admin.recovery_code_used', { remainingCodes: 9 }));
      expect(JSON.stringify(entries)).not.toContain(spent);
    });

    async function inviteOf() {
      const inviter = await world.createAdministrator();
      const admin = await world.createAdministrator({
        password: null,
        enrolled: false,
        invitedAt: world.clock.now(),
        invitedByAdminId: inviter.adminId,
      });
      const prepared = await world.invites.prepare(admin.adminId);
      if (prepared === null) throw new Error('the invite was not prepared');
      return { admin, token: new URL(prepared.link).hash.replace('#token=', '') };
    }

    it('the password’s setting, once, and not the link’s second use', async () => {
      const { admin, token } = await inviteOf();
      await world.auth.setPassword(token, 'a new admin passphrase');
      await refused(world.auth.setPassword(token, 'another passphrase'));
      expect(await audited(admin.adminId)).toEqual([own(admin, 'admin.password_set')]);
    });

    it('keeps nothing it could not audit: the enrolment, the recovery code and the password', async () => {
      const { admin, sessionToken, code } = await enrolling();
      const { recoveryCodes } = await world.auth.confirmSetup(sessionToken, code);
      const signedIn = await world.auth.signIn(admin.email, admin.password);
      const other = await enrolling();
      const invite = await inviteOf();
      const unaudited = world.unaudited();
      const failure = 'no audit row';

      await expect(unaudited.confirmSetup(other.sessionToken, other.code)).rejects.toThrow(failure);
      expect((await world.rows.administrator(other.admin.adminId)).mfaEnrolledAt).toBeNull();

      await expect(
        unaudited.recover(signedIn.sessionToken, recoveryCodes[0] ?? ''),
      ).rejects.toThrow(failure);
      const codes = await world.rows.recoveryCodes(admin.adminId);
      expect(codes.filter(({ usedAt }) => usedAt !== null)).toEqual([]);

      await expect(unaudited.setPassword(invite.token, 'a new admin passphrase')).rejects.toThrow(
        failure,
      );
      expect((await world.rows.administrator(invite.admin.adminId)).passwordSetAt).toBeNull();
    });
  },
);

describe('the token the password opened is replaced (T149, W4)', { timeout: 15_000 }, () => {
  /** Checks the token handed out names the same session to the same end, and the old one nothing. */
  async function expectReplaced(admin: SpecAdmin, pending: string, replaced: string) {
    expect(replaced).not.toBe(pending);
    expect(await world.sessions.resolve(pending)).toBeNull();
    expect(await world.sessions.resolve(replaced)).toMatchObject({
      adminId: admin.adminId,
      mfaVerified: true,
    });
    const [session, ...more] = await world.rows.sessions(admin.adminId);
    expect(more).toEqual([]);
    // Twelve hours after the password, as before (`admin_session_max_hours`).
    expect(session?.expiresAt).toEqual(new Date('2026-10-20T20:00:00Z'));
  }

  it('by the code of the second factor', async () => {
    const admin = await world.createAdministrator();
    const { sessionToken } = await world.auth.signIn(admin.email, admin.password);
    world.clock.advance(STEP);
    const answer = await world.auth.verifyMfa(sessionToken, await world.currentCode(admin.adminId));
    expect(answer).toEqual({ sessionToken: expect.any(String) });
    await expectReplaced(admin, sessionToken, answer.sessionToken);
  });

  it('by a recovery code', async () => {
    const admin = await world.createAdministrator();
    const { recoveryCodes } = await inTransaction(database, async (tx) =>
      world.admins.regenerateRecoveryCodes(
        tx,
        admin.adminId,
        await world.currentCode(admin.adminId),
      ),
    );
    const { sessionToken } = await world.auth.signIn(admin.email, admin.password);
    const answer = await world.auth.recover(sessionToken, recoveryCodes[0] ?? '');
    expect(answer).toEqual({ remainingCodes: 9, sessionToken: expect.any(String) });
    await expectReplaced(admin, sessionToken, answer.sessionToken);
  });

  it('by the setup’s code', async () => {
    const admin = await world.createAdministrator({ enrolled: false });
    const { sessionToken } = await world.auth.signIn(admin.email, admin.password);
    const { manualKey } = await world.auth.beginSetup(sessionToken);
    const answer = await world.auth.confirmSetup(
      sessionToken,
      await totpCode(manualKey, world.clock.now()),
    );
    expect(answer).toEqual({
      recoveryCodes: expect.any(Array),
      sessionToken: expect.any(String),
    });
    await expectReplaced(admin, sessionToken, answer.sessionToken);
  });
});

describe('adding, disabling and resetting an administrator ask a fresh code (T149, W5)', () => {
  let actor: SpecAdmin;
  let target: SpecAdmin;
  beforeEach(async () => {
    actor = await world.createAdministrator();
    target = await world.createAdministrator();
  });

  const actions = {
    add: (code?: string) =>
      inTransaction(database, (tx) =>
        world.admins.add(tx, actor.adminId, {
          displayName: 'منى خليل',
          email: uniqueEmail(),
          code,
        }),
      ),
    disable: (code?: string) =>
      inTransaction(database, (tx) =>
        world.admins.disable(tx, actor.adminId, target.adminId, code),
      ),
    resetMfa: (code?: string) =>
      inTransaction(database, (tx) =>
        world.admins.resetMfa(tx, actor.adminId, target.adminId, code),
      ),
  };

  /** Whether the target is as it was, and nobody was invited. */
  async function expectUntouched() {
    const row = await world.rows.administrator(target.adminId);
    expect(row.isActive).toBe(true);
    expect(row.mfaEnrolledAt).not.toBeNull();
    expect(world.queued).toEqual([]);
  }

  describe.each(Object.keys(actions) as (keyof typeof actions)[])('admins.%s', (name) => {
    it('without a code is refused and counts nothing', async () => {
      expect(await refused(actions[name]())).toBe('CODE_INVALID');
      await expectUntouched();
      expect((await world.rows.administrator(actor.adminId)).failedSignInCount).toBe(0);
    });

    it('with a wrong code is refused and counts toward the lockout', async () => {
      expect(await refused(actions[name](WRONG_CODE))).toBe('CODE_INVALID');
      await expectUntouched();
      expect((await world.rows.administrator(actor.adminId)).failedSignInCount).toBe(1);
    });

    it('with the target’s own code is refused', async () => {
      expect(await refused(actions[name](await world.currentCode(target.adminId)))).toBe(
        'CODE_INVALID',
      );
      await expectUntouched();
    });

    it('with a current code is done, and the code is spent', async () => {
      const code = await world.currentCode(actor.adminId);
      await actions[name](code);
      const row = await world.rows.administrator(target.adminId);
      expect({
        add: world.queued.length,
        disable: row.isActive ? 0 : 1,
        resetMfa: row.mfaEnrolledAt === null ? 1 : 0,
      }).toEqual({ add: 0, disable: 0, resetMfa: 0, [name]: 1 });
      expect(await refused(actions.add(code))).toBe('CODE_INVALID');
    });

    it('is refused while the account is locked, the code right', async () => {
      await world.rows.setAdministrator(actor.adminId, {
        failedSignInCount: 5,
        lockedUntilAt: new Date('2026-10-20T08:10:00Z'),
      });
      expect(await refused(actions[name](await world.currentCode(actor.adminId)))).toBe(
        'CODE_INVALID',
      );
      await expectUntouched();
    });
  });

  it('a refused action spends no code: an address taken, then a free one', async () => {
    const code = await world.currentCode(actor.adminId);
    const taken = inTransaction(database, (tx) =>
      world.admins.add(tx, actor.adminId, { displayName: 'Twice', email: target.email, code }),
    );
    expect(await refused(taken)).toBe('CONFLICT');
    await actions.add(code);
    expect(world.queued).toHaveLength(1);
  });

  it('two administrators acting on each other never deadlock', async () => {
    const [first, second] = [actor, target];
    const codes = [await world.currentCode(first.adminId), await world.currentCode(second.adminId)];
    const reset = (by: SpecAdmin, on: SpecAdmin, code = '') =>
      inTransaction(database, (tx) => world.admins.resetMfa(tx, by.adminId, on.adminId, code));
    // Both rows are held until both calls wait, so each would take its own row first and then the
    // other's, unless both take them in one order.
    const both = await world.rows.holdingAdministrators([first.adminId, second.adminId], () => [
      reset(first, second, codes[0]),
      reset(second, first, codes[1]),
    ]);
    const outcomes = await Promise.allSettled(both);
    const reasons = outcomes.flatMap((outcome) =>
      outcome.status === 'rejected' ? [outcome.reason as unknown] : [],
    );
    expect(reasons.filter((reason) => !(reason instanceof DomainError))).toEqual([]);
  });
});
