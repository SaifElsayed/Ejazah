// T066 (FR-174, research R-110): the admins page's actions as the service performs them. Adding an
// administrator writes the row with no password, a secret bound to it, who invited and when, and
// queues `deliver-admin-invite` with the id alone; disabling one ends its sign-in and its sessions;
// neither the disabling nor the second-factor reset may be turned on oneself. The reset itself and
// the recovery codes are `admin-auth.service.spec.ts`'s. T067 adds `me` and the admins page's
// list. Over the real database.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { totpCode } from '../../platform/crypto/totp.js';
import { closeDatabase } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import {
  type AdminWorld,
  buildAdmin,
  inTransaction,
  openSpecDatabase,
  uniqueEmail,
} from './__fixtures__/admin.js';

const database = openSpecDatabase();
afterAll(() => closeDatabase(database));

let world: AdminWorld;
beforeEach(() => {
  world = buildAdmin(database);
});

async function refusal(work: Promise<unknown>): Promise<DomainError> {
  const error: unknown = await work.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof DomainError))
    throw new Error(`expected a DomainError, got ${String(error)}`);
  return error;
}

describe('add', () => {
  it('writes the administrator unenrolled, without a password, invited by the actor, and queues the invite', async () => {
    const actor = await world.createAdministrator();
    const email = uniqueEmail();
    const code = await world.currentCode(actor.adminId);
    const { adminId } = await inTransaction(database, (tx) =>
      world.admins.add(tx, actor.adminId, {
        displayName: 'Hala Saeed',
        email: ` ${email.toUpperCase()} `,
        code,
      }),
    );
    const row = await world.rows.administrator(adminId);
    expect(row).toMatchObject({
      email,
      displayName: 'Hala Saeed',
      passwordHash: null,
      passwordSetAt: null,
      mfaEnrolledAt: null,
      isActive: true,
      invitedByAdminId: actor.adminId,
      invitedAt: world.clock.now(),
    });
    // The secret is bound to the row: it decrypts under this id and is a base32 TOTP secret.
    expect(await world.storedSecret(adminId)).toMatch(/^[A-Z2-7]{32}$/);
    expect(world.queued).toEqual([adminId]);
  });

  it('answers CONFLICT on the email field for an address another administrator holds', async () => {
    const actor = await world.createAdministrator();
    const code = await world.currentCode(actor.adminId);
    const answer = await refusal(
      inTransaction(database, (tx) =>
        world.admins.add(tx, actor.adminId, { displayName: 'Twice', email: actor.email, code }),
      ),
    );
    expect(answer.code).toBe('CONFLICT');
    expect(answer.details).toEqual([{ path: 'email', code: 'taken' }]);
    expect(world.queued).toEqual([]);
  });
});

describe('disable', () => {
  it('ends the sign-in and every session, and keeps the row and its name', async () => {
    const actor = await world.createAdministrator();
    const target = await world.createAdministrator();
    const { sessionToken } = await world.auth.signIn(target.email, target.password);
    const code = await world.currentCode(actor.adminId);
    await inTransaction(database, (tx) =>
      world.admins.disable(tx, actor.adminId, target.adminId, code),
    );
    const row = await world.rows.administrator(target.adminId);
    expect(row.isActive).toBe(false);
    expect(row.disabledAt).toEqual(world.clock.now());
    expect(row.displayName).toBe('Spec Administrator');
    expect(await world.sessions.resolve(sessionToken)).toBeNull();
    expect((await refusal(world.auth.signIn(target.email, target.password))).code).toBe(
      'ADMIN_SIGN_IN_FAILED',
    );
  });

  it('refuses the administrator’s own account', async () => {
    const actor = await world.createAdministrator();
    const answer = await refusal(
      inTransaction(database, (tx) => world.admins.disable(tx, actor.adminId, actor.adminId)),
    );
    expect(answer.code).toBe('FORBIDDEN');
    expect((await world.rows.administrator(actor.adminId)).isActive).toBe(true);
  });

  it('answers CONFLICT for an administrator already disabled, and NOT_FOUND for none', async () => {
    const actor = await world.createAdministrator();
    const target = await world.createAdministrator({ isActive: false });
    const code = await world.currentCode(actor.adminId);
    expect(
      (
        await refusal(
          inTransaction(database, (tx) =>
            world.admins.disable(tx, actor.adminId, target.adminId, code),
          ),
        )
      ).code,
    ).toBe('CONFLICT');
    expect(
      (
        await refusal(
          inTransaction(database, (tx) =>
            world.admins.disable(tx, actor.adminId, '00000000-0000-7000-8000-000000000000', code),
          ),
        )
      ).code,
    ).toBe('NOT_FOUND');
  });
});

describe('resetMfa and regenerateRecoveryCodes', () => {
  it('answers NOT_FOUND for an administrator who does not exist', async () => {
    const actor = await world.createAdministrator();
    const code = await world.currentCode(actor.adminId);
    const answer = await refusal(
      inTransaction(database, (tx) =>
        world.admins.resetMfa(tx, actor.adminId, '00000000-0000-7000-8000-000000000000', code),
      ),
    );
    expect(answer.code).toBe('NOT_FOUND');
  });

  it('refuses to regenerate the codes of an administrator not enrolled', async () => {
    const admin = await world.createAdministrator({ enrolled: false });
    const answer = await refusal(
      inTransaction(database, (tx) =>
        world.admins.regenerateRecoveryCodes(tx, admin.adminId, '000000'),
      ),
    );
    expect(answer.code).toBe('MFA_SETUP_REQUIRED');
  });
});

describe('regenerateRecoveryCodes asks the current second factor (T096)', () => {
  it('replaces the codes for a current code, and refuses the same code twice', async () => {
    const admin = await world.createAdministrator();
    const code = await world.currentCode(admin.adminId);
    const fresh = await inTransaction(database, (tx) =>
      world.admins.regenerateRecoveryCodes(tx, admin.adminId, code),
    );
    expect(fresh.recoveryCodes).toHaveLength(10);
    const again = await refusal(
      inTransaction(database, (tx) =>
        world.admins.regenerateRecoveryCodes(tx, admin.adminId, code),
      ),
    );
    expect(again.code).toBe('CODE_INVALID');
  });

  it('refuses a wrong code, keeps the codes, and counts it toward the lockout', async () => {
    const admin = await world.createAdministrator();
    await inTransaction(database, async (tx) =>
      world.admins.regenerateRecoveryCodes(
        tx,
        admin.adminId,
        await world.currentCode(admin.adminId),
      ),
    );
    world.clock.advance(30);
    const before = await world.rows.recoveryCodes(admin.adminId);
    const wrong = (await world.currentCode(admin.adminId)) === '000000' ? '111111' : '000000';
    const answer = await refusal(
      inTransaction(database, (tx) =>
        world.admins.regenerateRecoveryCodes(tx, admin.adminId, wrong),
      ),
    );
    expect(answer.code).toBe('CODE_INVALID');
    expect(await world.rows.recoveryCodes(admin.adminId)).toEqual(before);
    expect((await world.rows.administrator(admin.adminId)).failedSignInCount).toBe(1);
  });

  it('refuses even the right code while the account is locked, so a stolen session cannot keep guessing', async () => {
    const admin = await world.createAdministrator();
    const wrong = (await world.currentCode(admin.adminId)) === '000000' ? '111111' : '000000';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await refusal(
        inTransaction(database, (tx) =>
          world.admins.regenerateRecoveryCodes(tx, admin.adminId, wrong),
        ),
      );
    }
    expect((await world.rows.administrator(admin.adminId)).lockedUntilAt).not.toBeNull();
    const answer = await refusal(
      inTransaction(database, async (tx) =>
        world.admins.regenerateRecoveryCodes(
          tx,
          admin.adminId,
          await world.currentCode(admin.adminId),
        ),
      ),
    );
    expect(answer.code).toBe('CODE_INVALID');
  });

  it('locks again once a lock has run out, as the sign-in does (B14d-2 review, finding 1)', async () => {
    const admin = await world.createAdministrator();
    const wrongCode = async () =>
      (await world.currentCode(admin.adminId)) === '000000' ? '111111' : '000000';
    const guess = async () => {
      const wrong = await wrongCode();
      await refusal(
        inTransaction(database, (tx) =>
          world.admins.regenerateRecoveryCodes(tx, admin.adminId, wrong),
        ),
      );
    };
    for (let attempt = 0; attempt < 5; attempt += 1) await guess();
    expect((await world.rows.administrator(admin.adminId)).lockedUntilAt).not.toBeNull();
    world.clock.advance(16 * 60);
    for (let attempt = 0; attempt < 5; attempt += 1) await guess();
    const row = await world.rows.administrator(admin.adminId);
    expect(row.lockedUntilAt?.getTime()).toBeGreaterThan(world.clock.now().getTime());
  });

  it('forgets the failed codes once a right one is given (B14d-2 review, m1)', async () => {
    const admin = await world.createAdministrator();
    const wrong = (await world.currentCode(admin.adminId)) === '000000' ? '111111' : '000000';
    await refusal(
      inTransaction(database, (tx) =>
        world.admins.regenerateRecoveryCodes(tx, admin.adminId, wrong),
      ),
    );
    expect((await world.rows.administrator(admin.adminId)).failedSignInCount).toBe(1);
    const right = await world.currentCode(admin.adminId);
    await inTransaction(database, (tx) =>
      world.admins.regenerateRecoveryCodes(tx, admin.adminId, right),
    );
    expect((await world.rows.administrator(admin.adminId)).failedSignInCount).toBe(0);
  });

  it('reads a secret written under the previous key once ENCRYPTION_KEY is rotated (T134)', async () => {
    const rotated = buildAdmin(database, { rotated: true });
    const admin = await rotated.createAdministrator();
    const code = await totpCode(admin.secret, rotated.clock.now());
    const fresh = await inTransaction(database, (tx) =>
      rotated.admins.regenerateRecoveryCodes(tx, admin.adminId, code),
    );
    expect(fresh.recoveryCodes).toHaveLength(10);
  });
});

describe('me', () => {
  it('answers the sidebar’s administrator: the id, the name and the address', async () => {
    const admin = await world.createAdministrator({ displayName: 'منى خليل' });
    expect(await inTransaction(database, (tx) => world.admins.me(tx, admin.adminId))).toEqual({
      adminId: admin.adminId,
      displayName: 'منى خليل',
      email: admin.email,
    });
  });
});

describe('list', () => {
  /** Administrators whose addresses share `token`, so a search finds these and no other spec's. */
  const addressWith = (token: string) => `admin-${token}-${randomUUID()}@example.com`;

  it('lists the active tab with who invited, whether enrolled, the codes left, and which row is the reader’s', async () => {
    const token = randomUUID();
    const reader = await world.createAdministrator({
      email: addressWith(token),
      displayName: 'أ القارئ',
    });
    const readerCode = await world.currentCode(reader.adminId);
    await inTransaction(database, (tx) =>
      world.admins.regenerateRecoveryCodes(tx, reader.adminId, readerCode),
    );
    const invitedAt = new Date('2026-10-19T10:00:00Z');
    const invited = await world.createAdministrator({
      email: addressWith(token),
      displayName: 'ب المدعو',
      enrolled: false,
      password: null,
      invitedAt,
      invitedByAdminId: reader.adminId,
    });
    await world.createAdministrator({ email: addressWith(token), isActive: false });
    const answer = await inTransaction(database, (tx) =>
      world.admins.list(tx, reader.adminId, { tab: 'active', search: token, page: 1 }),
    );
    expect(answer.total).toBe(2);
    // The pager's size, as the other queues answer it (B14d).
    expect(answer.pageSize).toBeGreaterThan(0);
    expect(answer.rows).toEqual([
      {
        adminId: reader.adminId,
        displayName: 'أ القارئ',
        email: reader.email,
        self: true,
        mfaEnrolled: true,
        recoveryCodesLeft: 10,
      },
      {
        adminId: invited.adminId,
        displayName: 'ب المدعو',
        email: invited.email,
        self: false,
        mfaEnrolled: false,
        invitedAt: invitedAt.toISOString(),
        invitedByName: 'أ القارئ',
        recoveryCodesLeft: 0,
      },
    ]);
  });

  it('lists the disabled tab with when each was disabled', async () => {
    const token = randomUUID();
    const reader = await world.createAdministrator({ email: addressWith(token) });
    const disabled = await world.createAdministrator({
      email: addressWith(token),
      isActive: false,
    });
    const answer = await inTransaction(database, (tx) =>
      world.admins.list(tx, reader.adminId, { tab: 'disabled', search: token, page: 1 }),
    );
    expect(answer.rows).toEqual([
      expect.objectContaining({
        adminId: disabled.adminId,
        self: false,
        disabledAt: world.clock.now().toISOString(),
      }),
    ]);
  });

  it('searches the name and the address in any case, % and _ meaning themselves', async () => {
    const token = randomUUID();
    const reader = await world.createAdministrator({
      email: addressWith(token),
      displayName: `Nour_${token}`,
    });
    await world.createAdministrator({ email: addressWith(token), displayName: `NourX${token}` });
    const [byName, byAddress] = await inTransaction(database, async (tx) => [
      await world.admins.list(tx, reader.adminId, {
        tab: 'active',
        search: `nour_${token.toUpperCase()}`,
        page: 1,
      }),
      await world.admins.list(tx, reader.adminId, {
        tab: 'active',
        search: reader.email.toUpperCase(),
        page: 1,
      }),
    ]);
    expect(byName.rows.map((row) => row.adminId)).toEqual([reader.adminId]);
    expect(byAddress.rows.map((row) => row.adminId)).toEqual([reader.adminId]);
  });

  it('pages by admin_list_page_size, by name, the total counting every page', async () => {
    const paged = buildAdmin(database, { settings: { admin_list_page_size: 2 } });
    const token = randomUUID();
    const ids: string[] = [];
    for (const name of ['ج', 'ب', 'أ']) {
      ids.push(
        (await paged.createAdministrator({ email: addressWith(token), displayName: name })).adminId,
      );
    }
    const [first, second] = await inTransaction(database, async (tx) => [
      await paged.admins.list(tx, ids[0] ?? '', { tab: 'active', search: token, page: 1 }),
      await paged.admins.list(tx, ids[0] ?? '', { tab: 'active', search: token, page: 2 }),
    ]);
    expect(first.total).toBe(3);
    expect(first.rows.map((row) => row.displayName)).toEqual(['أ', 'ب']);
    expect(second.rows.map((row) => row.displayName)).toEqual(['ج']);
  });
});
