// T152 (the full review of 2026-10-24, W10): `admins.add` queues the invite once its transaction has
// committed, never inside it. The queue's connection waits for Redis (`maxRetriesPerRequest: null`),
// so a queueing inside the transaction held it, and the request, until Redis returned; now the add
// answers, the queueing waits on its own, a rolled-back add queues nothing, and one that fails is a
// warn line. Over a stand-in transaction and the request's own after-commit list (T063); what the
// add writes is `admins.service.spec.ts`'s.
import { describe, expect, it, vi } from 'vitest';

import { generateTotpSecret, totpCode } from '../../platform/crypto/totp.js';
import type { Database, Transaction } from '../../platform/db/prisma.repository.js';
import { bindToTransaction, RequestLive, unboundBus } from '../../platform/live/live-publisher.js';
import { type AdminInviteQueue, AdminsService } from './admins.service.js';

const ACTOR = '0199f6a0-0000-7000-8000-000000000001';
const NOW = new Date('2026-12-08T08:00:00Z');
const SECRET = generateTotpSecret();
/** The person, and a fresh code of the actor's (T149). */
const PERSON = {
  displayName: 'منى خليل',
  email: 'mona@example.invalid',
  code: await totpCode(SECRET, NOW),
};
/** The actor's row, as the fresh code reads it. */
const ACTOR_ROW = {
  id: ACTOR,
  mfaEnrolledAt: NOW,
  mfaLastAcceptedStep: null,
  mfaSecretEncrypted: new Uint8Array(1),
  lockedUntilAt: null,
};

function worldOf(queue: AdminInviteQueue['queue']) {
  const warn = vi.fn();
  const report = vi.fn();
  const admins = new AdminsService({
    database: {} as Database,
    settings: {
      read: () => Promise.reject(new Error('no setting is read')),
    },
    encryptionKey: Buffer.alloc(32, 5).toString('base64'),
    cipher: { encrypt: () => Buffer.alloc(1), decrypt: () => SECRET },
    sessions: { revokeAll: async () => 0 },
    inviteQueue: { queue },
    auditWriter: { write: () => Promise.reject(new Error('nothing is audited here')) },
    log: { warn },
    report,
    now: () => NOW,
  });
  const tx = {
    adminUser: {
      createMany: async () => ({ count: 1 }),
      findUnique: async () => ACTOR_ROW,
      updateMany: async () => ({ count: 1 }),
    },
  } as unknown as Transaction;
  const list = new RequestLive(unboundBus, { warn });
  return { admins, tx, list, bind: () => bindToTransaction(tx, list), warn, report };
}

describe('the invite of admins.add, after its commit (T152)', () => {
  it('queues nothing before the commit, then the new administrator’s id', async () => {
    const queue = vi.fn(async () => undefined);
    const { admins, tx, list, bind } = worldOf(queue);
    bind();
    const { adminId } = await admins.add(tx, ACTOR, PERSON);
    expect(queue).not.toHaveBeenCalled();
    list.flush();
    expect(queue.mock.calls).toEqual([[adminId]]);
  });

  it('answers while Redis is down, the queueing left waiting', async () => {
    const { admins, tx, list, bind } = worldOf(() => new Promise<never>(() => undefined));
    bind();
    await expect(admins.add(tx, ACTOR, PERSON)).resolves.toHaveProperty('adminId');
    list.flush();
  });

  it('queues nothing for an add rolled back', async () => {
    const queue = vi.fn(async () => undefined);
    const { admins, tx, list, bind } = worldOf(queue);
    bind();
    await admins.add(tx, ACTOR, PERSON);
    list.drop();
    list.flush();
    expect(queue).not.toHaveBeenCalled();
  });

  it('logs a queueing that fails by the id and reports it, the add kept', async () => {
    const failure = new Error('Connection is closed.');
    const { admins, tx, list, bind, warn, report } = worldOf(() => Promise.reject(failure));
    bind();
    const { adminId } = await admins.add(tx, ACTOR, PERSON);
    list.flush();
    await vi.waitFor(() => expect(report).toHaveBeenCalledWith(failure));
    expect(warn.mock.calls).toEqual([
      [
        { adminId, reason: 'enqueue_failed', errorName: 'Error' },
        'An administrator’s invite could not be queued; it is not retried',
      ],
    ]);
  });

  it('refuses a transaction no caller bound an after-commit list to', async () => {
    const queue = vi.fn(async () => undefined);
    const { admins, tx } = worldOf(queue);
    await expect(admins.add(tx, ACTOR, PERSON)).rejects.toThrow(/after-commit list/);
    expect(queue).not.toHaveBeenCalled();
  });
});
