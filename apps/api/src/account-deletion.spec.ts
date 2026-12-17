// R1 T206 (SRS DEC-136; FR-AUTH-14 as amended; lane B6's Q3): the one composition of a deletion's
// consequences and file erasures, which `main.ts` and `worker.ts` both build identity's services over
// (`deletion-sweep-binds.spec.ts`). It is what `main.ts` built inline before (`main.ts:205-225`,
// `:269-283`, `:358-385` at 9dda93e5), unchanged: the four consequences in the order they
// subscribed (verification's document erasure, booking's termination over payments' order standing
// and card entry, catalog's credentials, certification's open requests), the two file erasures, the
// file hold, the ongoing enrollments, the undecided ijazah requests and the open compensation cases.
//
// The modules are replaced by recorders: what is checked is which entry each binding is built from
// and over what, and the order the consequences run in. Written before the builder, run red on a stub.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const recorded = vi.hoisted(() => ({
  ran: [] as string[],
  built: [] as { readonly entry: string; readonly over: unknown }[],
  reset(): void {
    this.ran.length = 0;
    this.built.length = 0;
  },
}));

/** A consequence that records its module's name when it runs. */
const consequenceOf = (module: string) => async (): Promise<void> => {
  recorded.ran.push(module);
};

vi.mock('./modules/verification/index.js', () => ({
  documentErasureConsequence: () => consequenceOf('verification'),
  createDocumentErasure: (over: unknown) => {
    recorded.built.push({ entry: 'verification.createDocumentErasure', over });
    return { erasure: 'documents' };
  },
  createKeptSignatureErasure: (over: unknown) => {
    recorded.built.push({ entry: 'verification.createKeptSignatureErasure', over });
    return { erasure: 'kept signature' };
  },
}));

vi.mock('./modules/booking/index.js', () => ({
  terminationSubscriber: (over: unknown) => {
    recorded.built.push({ entry: 'booking.terminationSubscriber', over });
    return consequenceOf('booking');
  },
  heldFileOwnersAmong: async (database: unknown, userIds: readonly string[]) => {
    recorded.built.push({ entry: 'booking.heldFileOwnersAmong', over: { database, userIds } });
    return new Set(userIds.filter((userId) => userId === 'held'));
  },
  createOngoingEnrollments: (over: unknown) => {
    recorded.built.push({ entry: 'booking.createOngoingEnrollments', over });
    return { ongoing: 'booking' };
  },
  enrollmentIdsOfTeacher: async (tx: unknown, teacherUserId: string) => [`${teacherUserId}-e1`],
}));

vi.mock('./modules/payments/index.js', () => ({
  orderStandingsOf: 'payments.orderStandingsOf',
  deleteProgrammeCard: 'payments.deleteProgrammeCard',
  paidAdditionsOf: 'payments.paidAdditionsOf',
}));

vi.mock('./modules/catalog/index.js', () => ({
  catalogDeletionConsequence: () => consequenceOf('catalog'),
}));

vi.mock('./modules/certification/index.js', () => ({
  createIjazahRequestService: (over: unknown) => {
    recorded.built.push({ entry: 'certification.createIjazahRequestService', over });
    return {
      service: 'ijazah requests',
      deletionConsequence: () => consequenceOf('certification'),
    };
  },
  openRequestCountOfTeacher: 'certification.openRequestCountOfTeacher',
}));

vi.mock('./modules/moderation/index.js', () => ({
  openCompensationCasesAmong: async (tx: unknown, enrollmentIds: readonly string[]) =>
    enrollmentIds.length * 10,
}));

const { composeAccountDeletion } = await import('./account-deletion.js');

const dependencies = {
  database: { database: 'the process’s' },
  settings: { read: vi.fn() },
  cipher: { encrypt: vi.fn(), decrypt: vi.fn() },
  storage: { storage: 'the port' },
  idempotency: { idempotency: 'the kernel’s' },
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  renders: { enqueue: vi.fn() },
  nameNotices: { record: vi.fn() },
} as unknown as Parameters<typeof composeAccountDeletion>[0];

/** What the builder handed `entry`, the one time it was built. */
function builtOver(entry: string): unknown {
  const found = recorded.built.filter((built) => built.entry === entry);
  expect(found).toHaveLength(1);
  return found[0]?.over;
}

beforeEach(() => {
  recorded.reset();
});

describe('composeAccountDeletion (R1 T206, the API’s composition unchanged)', () => {
  it('runs the four consequences of an account’s end in the API’s order', async () => {
    const { consequences } = composeAccountDeletion(dependencies);
    await consequences.onAccountTerminated({} as never, 'u1', 'account_deleted');
    expect(recorded.ran).toEqual(['verification', 'booking', 'catalog', 'certification']);
  });

  it('builds booking’s termination over payments’ order standing, the log and the card entry', () => {
    composeAccountDeletion(dependencies);
    expect(builtOver('booking.terminationSubscriber')).toEqual({
      orders: 'payments.orderStandingsOf',
      log: dependencies.log,
      deleteProgrammeCard: 'payments.deleteProgrammeCard',
      paidAdditions: 'payments.paidAdditionsOf',
    });
  });

  it('builds certification’s request service once, over the process’s parts, and hands it back', () => {
    const { ijazahRequests } = composeAccountDeletion(dependencies);
    expect(builtOver('certification.createIjazahRequestService')).toEqual({
      database: dependencies.database,
      storage: dependencies.storage,
      idempotency: dependencies.idempotency,
      log: dependencies.log,
      renders: dependencies.renders,
      nameNotices: dependencies.nameNotices,
    });
    expect(ijazahRequests).toMatchObject({ service: 'ijazah requests' });
  });

  it('gives identity’s services the same registry and the two file erasures, in order', () => {
    const { consequences, identity } = composeAccountDeletion(dependencies);
    expect(identity.consequences).toBe(consequences);
    expect(identity.fileErasures).toEqual([
      { erasure: 'documents' },
      { erasure: 'kept signature' },
    ]);
    expect(builtOver('verification.createDocumentErasure')).toEqual({
      database: dependencies.database,
      cipher: dependencies.cipher,
      storage: dependencies.storage,
    });
    expect(builtOver('verification.createKeptSignatureErasure')).toEqual({
      database: dependencies.database,
      storage: dependencies.storage,
    });
  });

  it('asks booking whether an open matter holds a person’s files, over the database', async () => {
    const { identity } = composeAccountDeletion(dependencies);
    expect(await identity.fileHold?.filesHeld('held')).toBe(true);
    expect(await identity.fileHold?.filesHeld('free')).toBe(false);
    expect(recorded.built.filter((built) => built.entry === 'booking.heldFileOwnersAmong')).toEqual(
      [
        {
          entry: 'booking.heldFileOwnersAmong',
          over: { database: dependencies.database, userIds: ['held'] },
        },
        {
          entry: 'booking.heldFileOwnersAmong',
          over: { database: dependencies.database, userIds: ['free'] },
        },
      ],
    );
  });

  it('binds the refusals’ counts: booking’s ongoing enrollments, certification’s and moderation’s', async () => {
    const { identity } = composeAccountDeletion(dependencies);
    expect(identity.ongoingEnrollments).toEqual({ ongoing: 'booking' });
    expect(builtOver('booking.createOngoingEnrollments')).toEqual({
      settings: dependencies.settings,
    });
    expect(identity.openIjazahRequests).toEqual({
      count: 'certification.openRequestCountOfTeacher',
    });
    expect(await identity.openCases.count({} as never, 't1')).toBe(10);
  });
});
