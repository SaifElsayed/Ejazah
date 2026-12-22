// R3 T094 of specs/004-sessions — the chat's block as the service decides it (SRS DEC-137,
// FR-SESS-22, FR-ADMIN-4 as amended; FR-518; ADR 0015 as amended). Written before the code, red first.
//
// Over a store and an enrollment side that record what they are asked, in order, beside the
// transaction's begin and commit:
//
//   - `chat.block` by a party: the enrollment read with no lock to learn its parties, then both
//     parties' `users` rows locked in one call (the block references both, `003:T005` rule 2), then
//     the enrollment, the parties read again under them, the standing blocks read, the database's
//     clock, and one block inserted naming the blocker and the other party; a block of the caller's
//     already standing answers it and writes nothing;
//   - the switch `chat_block_enabled` off: a new block refused `CONFLICT` `feature_off`, nothing
//     written, one line; a block standing stays, and its lift still goes through;
//   - `chat.unblock` lifts the caller's own standing block, never the other party's;
//   - a stranger and the other gender `NOT_FOUND` on both, before any lock, nothing written;
//   - `chat.send` while any block stands on the chat, the blocker's own included: `FORBIDDEN`, cause
//     `chat_blocked`, nothing written, one line; after the lift it goes through;
//   - `chat.list` says a standing block and whose it is, and whether a new block can be made;
//   - the administrator's reads, a page of `admin_list_page_size` newest first, and the lift: the
//     block's enrollment locked first, the block read again under it, lifted with the
//     administrator's id; a lifted one answers as it is; a missing one `NOT_FOUND`.
import { Writable } from 'node:stream';

import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import { isRefusalLogged } from '../../platform/errors/logged-refusal.js';
import type { IdempotentRequest } from '../../platform/idempotency/idempotency.service.js';
import { createLogger, type Logger } from '../../platform/logging/logger.js';
import type { LivePublisher } from '../../platform/live/live-publisher.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import type { ChatBlockRow, ChatMessageRow, NewChatBlock } from './chat.repository.js';
import {
  CHAT_BLOCK_SETTING,
  CHAT_PAGE_SIZE_SETTING,
  type ChatBlockAdminStore,
  type ChatEnrollments,
  type ChatEnrollmentTerms,
  type ChatServices,
  type ChatStore,
  createChatBlockAdministration,
  createChatServices,
} from './chat.service.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-00000000e001';
const STUDENT = '0199d0a0-0000-7000-8000-00000000c002';
const TEACHER = '0199d0a0-0000-7000-8000-00000000c001';
const STRANGER = '0199d0a0-0000-7000-8000-00000000c003';
const ADMIN = '0199d0a0-0000-7000-8000-00000000ad01';
const NEW_MESSAGE = '0199d0a0-0000-7000-8000-00000000f0ff';
const KEY = 'chat-send-0199d0a0-0000-7000';
const AT = new Date('2026-12-14T10:00:00.000Z');
const LATER = new Date('2026-12-14T11:00:00.000Z');

let trace: string[];
let terms: Map<string, ChatEnrollmentTerms>;
let genders: Map<string, 'male' | 'female'>;
let blocks: ChatBlockRow[];
let nextBlock: number;
let messagesWritten: unknown[];
let switchOn: number;
let lines: Record<string, unknown>[];
let log: Logger;
let services: ChatServices;

const tx = {} as Transaction;

const transactions: Transactions = {
  run: async (work) => {
    trace.push('begin');
    try {
      const answer = await work(tx);
      trace.push('commit');
      return answer;
    } catch (error) {
      trace.push('rollback');
      throw error;
    }
  },
};

const idempotency = {
  run: <T>(_keyed: IdempotentRequest, effect: (tx: Transaction) => Promise<T>) =>
    transactions.run(effect),
};

const settings: SettingsReader = {
  read: async (key, schema) => {
    trace.push(`setting ${key}`);
    if (key === CHAT_BLOCK_SETTING) return schema.parse(switchOn);
    if (key === CHAT_PAGE_SIZE_SETTING) return schema.parse(50);
    if (key === 'admin_list_page_size') return schema.parse(2);
    throw new Error(`unexpected setting ${key}`);
  },
};

const enrollments: ChatEnrollments = {
  enrollmentFor: async (_tx, id) => {
    trace.push(`read enrollment ${id}`);
    return terms.get(id) ?? null;
  },
  lockEnrollments: async (_tx, ids) => {
    trace.push(`lock enrollments ${[...ids].join(',')}`);
  },
};

const blockId = (n: number) => `0199d0a0-0000-7000-8000-00000000b0${String(n).padStart(2, '0')}`;

const standing = () => blocks.filter((block) => block.liftedAt === null);

const store: ChatStore = {
  partiesOf: async (_tx, userIds) => {
    trace.push(`read parties ${[...userIds].join(',')}`);
    return new Map(
      userIds.flatMap((id) => {
        const gender = genders.get(id);
        return gender === undefined ? [] : [[id, { gender }] as const];
      }),
    );
  },
  lockSender: async (_tx, userId) => {
    trace.push(`lock users ${userId}`);
  },
  lockParties: async (_tx, userIds) => {
    trace.push(`lock users ${[...userIds].join(',')}`);
  },
  messagePage: async () => [],
  insertMessage: async (_tx, row) => {
    trace.push(`insert message by ${row.senderUserId}`);
    messagesWritten.push(row);
    const written: ChatMessageRow = {
      id: NEW_MESSAGE,
      senderUserId: row.senderUserId,
      body: row.body,
      attachmentFilename: null,
      attachmentMime: null,
      attachmentSizeBytes: null,
      sentAt: row.sentAt,
      purgedAt: null,
    };
    return written;
  },
  messageById: async () => null,
  attachmentOf: async () => null,
  insertAttachment: async () => {
    throw new Error('no upload in this spec');
  },
  standingBlocksOf: async (_tx, enrollmentId) => {
    trace.push(`read standing blocks of ${enrollmentId}`);
    return standing()
      .filter((block) => block.enrollmentId === enrollmentId)
      .map(({ id, blockerUserId }) => ({ id, blockerUserId }));
  },
  insertBlock: async (_tx, row: NewChatBlock) => {
    trace.push(`insert block by ${row.blockerUserId} of ${row.blockedUserId}`);
    nextBlock += 1;
    blocks.push({ ...row, id: blockId(nextBlock), liftedAt: null, liftedByAdminId: null });
  },
  liftBlock: async (_tx, lift) => {
    trace.push(`lift block ${lift.blockId} by ${String(lift.liftedByAdminId)}`);
    const found = blocks.find((block) => block.id === lift.blockId && block.liftedAt === null);
    if (found === undefined) return false;
    blocks = blocks.map((block) =>
      block === found
        ? { ...block, liftedAt: lift.liftedAt, liftedByAdminId: lift.liftedByAdminId }
        : block,
    );
    return true;
  },
};

const adminStore: ChatBlockAdminStore = {
  blocksPage: async (_tx, owner, before, take) => {
    trace.push(`read blocks of ${JSON.stringify(owner)} before ${String(before)} take ${take}`);
    return [...blocks]
      .filter((block) =>
        'userId' in owner
          ? block.blockerUserId === owner.userId || block.blockedUserId === owner.userId
          : block.enrollmentId === owner.enrollmentId,
      )
      .sort((a, b) => b.id.localeCompare(a.id))
      .filter((block) => before === undefined || block.id < before)
      .slice(0, take);
  },
  blockById: async (_tx, id) => {
    trace.push(`read block ${id}`);
    return blocks.find((block) => block.id === id) ?? null;
  },
  lockBlockEnrollment: async (_tx, enrollmentId) => {
    trace.push(`lock enrollments ${enrollmentId}`);
  },
  liftBlock: store.liftBlock,
};

const quiet: LivePublisher = { afterCommit: () => undefined };

beforeEach(() => {
  trace = [];
  terms = new Map([
    [
      ENROLLMENT,
      { id: ENROLLMENT, status: 'confirmed', studentUserId: STUDENT, teacherUserId: TEACHER },
    ],
  ]);
  genders = new Map([
    [STUDENT, 'male'],
    [TEACHER, 'male'],
    [STRANGER, 'male'],
  ]);
  blocks = [];
  nextBlock = 0;
  messagesWritten = [];
  switchOn = 1;
  lines = [];
  log = createLogger({
    level: 'info',
    destination: new Writable({
      write(chunk: Buffer, _encoding, done) {
        lines.push(JSON.parse(chunk.toString('utf8')) as Record<string, unknown>);
        done();
      },
    }),
  });
  services = createChatServices({
    transactions,
    idempotency,
    settings,
    enrollments,
    store,
    storage: { temporaryLink: async () => 'https://files.invalid/x' },
    clock: async () => {
      trace.push('clock');
      return AT;
    },
  });
});

async function refusalOf(call: Promise<unknown>): Promise<DomainError> {
  try {
    await call;
  } catch (error) {
    if (error instanceof DomainError) {
      expect(isRefusalLogged(error), `${error.code} marked «logged»`).toBe(true);
      return error;
    }
    throw error;
  }
  throw new Error('answered where it must be refused');
}

function refusalLines(): Record<string, unknown>[] {
  return lines
    .filter((line) => typeof line['errorCode'] === 'string')
    .map(({ msg: _msg, level: _level, time: _time, pid: _pid, hostname: _host, ...rest }) => rest);
}

const block = (userId: string) => services.block({ userId }, { enrollmentId: ENROLLMENT }, log);
const unblock = (userId: string) => services.unblock({ userId }, { enrollmentId: ENROLLMENT }, log);
const send = (userId: string) =>
  services.send(
    { userId },
    { enrollmentId: ENROLLMENT, body: 'السلام عليكم', idempotencyKey: KEY },
    log,
    quiet,
  );

describe('chat.block (FR-518)', () => {
  it('locks both parties, then the enrollment, reads them again, and inserts one block naming both', async () => {
    expect(await block(STUDENT)).toEqual({ blockedByMe: true });
    expect(trace).toEqual([
      `setting ${CHAT_BLOCK_SETTING}`,
      'begin',
      `read enrollment ${ENROLLMENT}`,
      `lock users ${TEACHER},${STUDENT}`,
      `lock enrollments ${ENROLLMENT}`,
      `read enrollment ${ENROLLMENT}`,
      `read parties ${TEACHER},${STUDENT}`,
      `read standing blocks of ${ENROLLMENT}`,
      'clock',
      `insert block by ${STUDENT} of ${TEACHER}`,
      'commit',
    ]);
    expect(blocks).toEqual([
      {
        id: blockId(1),
        enrollmentId: ENROLLMENT,
        blockerUserId: STUDENT,
        blockedUserId: TEACHER,
        blockedAt: AT,
        liftedAt: null,
        liftedByAdminId: null,
      },
    ]);
  });

  it('answers a block of the caller’s already standing, writing nothing', async () => {
    await block(TEACHER);
    trace = [];
    expect(await block(TEACHER)).toEqual({ blockedByMe: true });
    expect(blocks).toHaveLength(1);
    expect(trace.some((step) => step.startsWith('insert'))).toBe(false);
  });

  it('lets each party block the same chat', async () => {
    await block(TEACHER);
    expect(await block(STUDENT)).toEqual({ blockedByMe: true });
    expect(standing().map((row) => row.blockerUserId)).toEqual([TEACHER, STUDENT]);
  });

  it('refuses a new block CONFLICT feature_off while the switch is off, writing nothing, one line', async () => {
    switchOn = 0;
    const refused = await refusalOf(block(STUDENT));
    expect(refused.code).toBe('CONFLICT');
    expect(refused.details).toEqual([{ path: 'cause', code: 'feature_off' }]);
    expect(blocks).toEqual([]);
    expect(refusalLines()).toEqual([
      { enrollmentId: ENROLLMENT, userId: STUDENT, errorCode: 'CONFLICT', reason: 'feature_off' },
    ]);
  });

  it('keeps a standing block while the switch is off, and answers it', async () => {
    await block(STUDENT);
    switchOn = 0;
    expect(await block(STUDENT)).toEqual({ blockedByMe: true });
    expect(standing()).toHaveLength(1);
  });

  it.each([
    ['a stranger', STRANGER, () => undefined],
    [
      'a party whose counterpart is of the other gender',
      STUDENT,
      () => genders.set(TEACHER, 'female'),
    ],
    ['an enrollment that does not exist', STUDENT, () => terms.clear()],
  ])('answers %s NOT_FOUND before any lock, writing nothing', async (_name, caller, arrange) => {
    arrange();
    const refused = await refusalOf(block(caller));
    expect(refused.code).toBe('NOT_FOUND');
    expect(blocks).toEqual([]);
    expect(trace.filter((step) => step.startsWith('lock users'))).toEqual(
      caller === STRANGER || terms.size === 0 ? [] : [`lock users ${TEACHER},${STUDENT}`],
    );
    expect(refusalLines()).toHaveLength(1);
  });

  it('never touches a session, the room or the enrollment: it locks and reads, and writes the block alone', async () => {
    await block(STUDENT);
    expect(trace.filter((step) => /^(insert|lift|update|move|cancel)/.test(step))).toEqual([
      `insert block by ${STUDENT} of ${TEACHER}`,
    ]);
  });
});

describe('chat.unblock (FR-518)', () => {
  it('lifts the caller’s own standing block, the database’s clock its instant', async () => {
    await block(STUDENT);
    trace = [];
    expect(await unblock(STUDENT)).toEqual({ blockedByMe: false });
    expect(blocks[0]).toMatchObject({ liftedAt: AT, liftedByAdminId: null });
    expect(trace).toContain(`lift block ${blockId(1)} by null`);
  });

  it('never lifts the other party’s block', async () => {
    await block(TEACHER);
    expect(await unblock(STUDENT)).toEqual({ blockedByMe: false });
    expect(standing().map((row) => row.blockerUserId)).toEqual([TEACHER]);
  });

  it('lifts while the switch is off', async () => {
    await block(STUDENT);
    switchOn = 0;
    await unblock(STUDENT);
    expect(standing()).toEqual([]);
  });

  it('answers a stranger NOT_FOUND, lifting nothing', async () => {
    await block(STUDENT);
    const refused = await refusalOf(unblock(STRANGER));
    expect(refused.code).toBe('NOT_FOUND');
    expect(standing()).toHaveLength(1);
  });
});

describe('chat.send while a block stands (FR-SESS-22, ADR 0015)', () => {
  it.each([
    ['the blocked party', TEACHER],
    ['the blocker, their own message included', STUDENT],
  ])('refuses %s FORBIDDEN chat_blocked, writing nothing, one line', async (_name, sender) => {
    await block(STUDENT);
    lines = [];
    const refused = await refusalOf(send(sender));
    expect(refused.code).toBe('FORBIDDEN');
    expect(refused.details).toEqual([{ path: 'cause', code: 'chat_blocked' }]);
    expect(messagesWritten).toEqual([]);
    expect(refusalLines()).toEqual([
      { enrollmentId: ENROLLMENT, userId: sender, errorCode: 'FORBIDDEN', reason: 'chat_blocked' },
    ]);
  });

  it('reads the standing blocks under the sender’s and the enrollment’s locks', async () => {
    await block(STUDENT);
    trace = [];
    await refusalOf(send(TEACHER));
    const lockAt = trace.indexOf(`lock enrollments ${ENROLLMENT}`);
    const readAt = trace.lastIndexOf(`read standing blocks of ${ENROLLMENT}`);
    expect(lockAt).toBeGreaterThan(-1);
    expect(readAt).toBeGreaterThan(lockAt);
  });

  it('goes through once the block is lifted', async () => {
    await block(STUDENT);
    await unblock(STUDENT);
    expect((await send(TEACHER)).messageId).toBe(NEW_MESSAGE);
    expect(messagesWritten).toHaveLength(1);
  });
});

describe('chat.list’s block (FR-518)', () => {
  const list = (userId: string) => services.list({ userId }, { enrollmentId: ENROLLMENT }, log);

  it('says no block, and a new block possible, while none stands and the switch is on', async () => {
    expect(await list(STUDENT)).toEqual({ messages: [], blockEnabled: true });
  });

  it('tells the blocker the block is theirs, and the other party only that one stands', async () => {
    await block(STUDENT);
    expect(await list(STUDENT)).toEqual({
      messages: [],
      block: { byMe: true },
      blockEnabled: false,
    });
    expect(await list(TEACHER)).toEqual({
      messages: [],
      block: { byMe: false },
      blockEnabled: true,
    });
  });

  it('offers no new block while the switch is off', async () => {
    switchOn = 0;
    expect(await list(TEACHER)).toEqual({ messages: [], blockEnabled: false });
  });
});

describe('the administrator’s blocks (FR-ADMIN-4 as amended)', () => {
  const admin = () =>
    createChatBlockAdministration({
      settings,
      store: adminStore,
      clock: async () => {
        trace.push('clock');
        return LATER;
      },
    });

  it('pages a user’s blocks, placed and received, newest first, the cursor while more follow', async () => {
    await block(STUDENT);
    await unblock(STUDENT);
    await block(TEACHER);
    await block(STUDENT);
    const first = await admin().ofUser(tx, { targetUserId: STUDENT });
    expect(first.blocks.map((row) => row.blockId)).toEqual([blockId(3), blockId(2)]);
    expect(first.nextCursor).toBe(blockId(2));
    const rest = await admin().ofUser(tx, { targetUserId: STUDENT, cursor: blockId(2) });
    expect(rest).toEqual({
      blocks: [
        {
          blockId: blockId(1),
          enrollmentId: ENROLLMENT,
          blockerUserId: STUDENT,
          blockedUserId: TEACHER,
          blockedAt: AT.toISOString(),
          liftedAt: AT.toISOString(),
          liftedBy: 'blocker',
        },
      ],
    });
  });

  it('pages an enrollment’s blocks', async () => {
    await block(TEACHER);
    const page = await admin().ofEnrollment(tx, { enrollmentId: ENROLLMENT });
    expect(page).toEqual({
      blocks: [
        {
          blockId: blockId(1),
          enrollmentId: ENROLLMENT,
          blockerUserId: TEACHER,
          blockedUserId: STUDENT,
          blockedAt: AT.toISOString(),
        },
      ],
    });
  });

  it('lifts a standing block under its enrollment’s lock, with the administrator’s id', async () => {
    await block(TEACHER);
    trace = [];
    const done = await admin().lift(tx, ADMIN, { blockId: blockId(1), reason: 'سبب' }, log);
    expect(done).toEqual({
      lifted: true,
      block: {
        blockId: blockId(1),
        enrollmentId: ENROLLMENT,
        blockerUserId: TEACHER,
        blockedUserId: STUDENT,
        blockedAt: AT.toISOString(),
        liftedAt: LATER.toISOString(),
        liftedBy: 'admin',
      },
    });
    expect(trace).toEqual([
      `read block ${blockId(1)}`,
      `lock enrollments ${ENROLLMENT}`,
      `read block ${blockId(1)}`,
      'clock',
      `lift block ${blockId(1)} by ${ADMIN}`,
      `read block ${blockId(1)}`,
    ]);
  });

  it('answers a block already lifted as it is, lifting nothing', async () => {
    await block(TEACHER);
    await services.unblock({ userId: TEACHER }, { enrollmentId: ENROLLMENT }, log);
    trace = [];
    const done = await admin().lift(tx, ADMIN, { blockId: blockId(1), reason: 'سبب' }, log);
    expect(done.lifted).toBe(false);
    expect(done.block.liftedBy).toBe('blocker');
    expect(trace.some((step) => step.startsWith('lift') || step === 'clock')).toBe(false);
  });

  it('answers a missing block NOT_FOUND, one line', async () => {
    const refused = await refusalOf(
      admin().lift(tx, ADMIN, { blockId: blockId(9), reason: 'سبب' }, log),
    );
    expect(refused.code).toBe('NOT_FOUND');
    expect(refusalLines()).toEqual([
      { blockId: blockId(9), adminId: ADMIN, errorCode: 'NOT_FOUND', reason: 'no_block' },
    ]);
  });
});
