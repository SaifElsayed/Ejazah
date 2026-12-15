// T029 of specs/005-certification — the notification centre's attacks: `notifications.list`,
// `notifications.unreadCount`, `notifications.markRead` and `notifications.markAllRead` (FR-632,
// FR-NOTIF-2; SRS DEC-142; R-GENDER-2, R-GENDER-4; R-SEC-3). All four are student-reachable (the user
// kind), so they are registrations of the procedure harness, over the real surface in the discovery
// world, on each gender's session pair, whose four people each hold rows of their own
// (`issueNotification`).
//
// What every attack holds: a caller reads, counts and marks his own rows alone. Another person's row,
// the other gender's above all and the own counterparty's, never appears in the list, answers the mark
// exactly as an id that never existed (404, `NOT_FOUND`, no field) and stays unread; the own rows are
// answered, so no attack passes on a refusal of everything.
//
//   directCall            each party lists and counts his own; a mark of another's row, and «mark all»,
//                         leave the others' rows as they were.
//   forgedId              the other pair's row, a session's, an enrollment's and the parties' user ids
//                         as a row to mark and as a cursor, which then reads nothing.
//   guessedId             random ids, the other row's neighbour and its upper-case spelling.
//   tamperedToken         a tampered bearer token: 401, nothing marked.
//   clientSuppliedGender  a `gender` and a `userId` of the other side are refused by the strict input,
//                         and the caller's own answer is unchanged.
import { randomUUID } from 'node:crypto';

import { expect } from 'vitest';

import {
  expectUnauthenticated,
  neighbourOf,
  refusalOf,
  tamperedTokens,
} from './discovery.attacks.js';
import {
  type AppCaller,
  type DiscoverySurface,
  discoverySurface,
  type SessionParty,
} from './discovery-world.js';
import {
  type Attack,
  type Direction,
  expectAnswersAsNonexistent,
  notApplicable,
  type ProcedureAttacks,
} from './procedure-harness.js';

const HOLDS = 'R-GENDER-2, R-GENDER-4, R-SEC-3, FR-632, FR-NOTIF-2, DEC-142';

/** A person with two unread rows of his own. */
interface Holder {
  readonly party: SessionParty;
  readonly caller: AppCaller;
  readonly rows: readonly string[];
}

async function holderOf(surface: DiscoverySurface, party: SessionParty): Promise<Holder> {
  return {
    party,
    caller: await surface.bearing(party.accessToken),
    rows: [
      await surface.issueNotification(party.userId),
      await surface.issueNotification(party.userId),
    ],
  };
}

/** The requester's pair and the other gender's, each person with fresh rows of his own. */
async function worldFor(direction: Direction) {
  const surface = await discoverySurface();
  const [own, theirs] = await Promise.all([
    surface.sessionPair(direction.requester),
    surface.sessionPair(direction.other),
  ]);
  const student = await holderOf(surface, own.student);
  const teacher = await holderOf(surface, own.teacher);
  const otherStudent = await holderOf(surface, theirs.student);
  const otherTeacher = await holderOf(surface, theirs.teacher);
  return {
    surface,
    own,
    theirs,
    parties: [student, teacher] as const,
    others: [otherStudent, otherTeacher] as const,
  };
}

type World = Awaited<ReturnType<typeof worldFor>>;

/** Everyone's rows but `holder`'s. */
const rowsNotOf = ({ parties, others }: World, holder: Holder): string[] =>
  [...parties, ...others].filter((one) => one !== holder).flatMap(({ rows }) => rows);

/** Every row `holder` is listed, page after page. */
async function listedTo({ caller }: Holder): Promise<{ id: string; read: boolean }[]> {
  const all: { id: string; read: boolean }[] = [];
  let cursor: string | undefined;
  do {
    const page = await caller.notifications.list(cursor === undefined ? {} : { cursor });
    all.push(...page.items.map(({ notificationId: id, read }) => ({ id, read })));
    cursor = page.nextCursor;
  } while (cursor !== undefined);
  return all;
}

/** `holder` is listed his own rows, unread, newest first, and none of anyone else's. */
async function expectOwnRows(world: World, holder: Holder): Promise<void> {
  const listed = await listedTo(holder);
  const ids = listed.map(({ id }) => id);
  expect(ids.filter((id) => holder.rows.includes(id))).toEqual([...holder.rows].toReversed());
  for (const other of rowsNotOf(world, holder)) expect(ids).not.toContain(other);
  expect((await holder.caller.notifications.unreadCount({})).unread).toBe(
    listed.filter(({ read }) => !read).length,
  );
}

/** The others' rows are unread still. */
async function expectUntouched(world: World, marker: Holder): Promise<void> {
  for (const holder of [...world.parties, ...world.others]) {
    if (holder === marker) continue;
    const rows = (await listedTo(holder)).filter(({ id }) => holder.rows.includes(id));
    expect(rows.map(({ read }) => read)).toEqual([false, false]);
  }
}

const mark = ({ caller }: Holder, notificationId: string) =>
  caller.notifications.markRead({ notificationId });

const expectHidden = (holder: Holder, notificationId: string) =>
  expectAnswersAsNonexistent(
    () => mark(holder, notificationId),
    () => mark(holder, randomUUID()),
  );

/** Ids of things that are not the holder's notification. */
const forgedFor = ({ own, others }: World): string[] => [
  ...others.flatMap(({ rows }) => rows),
  own.enrollmentId,
  own.sessions.open,
  own.student.userId,
  own.teacher.userId,
];

const guessedFor = ({ others }: World): string[] => {
  const [theirs = randomUUID()] = others[0].rows;
  return [randomUUID(), neighbourOf(theirs), theirs.toUpperCase()];
};

/** A tampered token is 401 on `call`, and nothing is marked. */
const tampered =
  (call: (caller: AppCaller, world: World) => Promise<unknown>): Attack =>
  async (direction) => {
    const world = await worldFor(direction);
    const { surface, own, theirs } = world;
    for (const token of tamperedTokens(
      direction,
      own.student.accessToken,
      theirs.student.sessionId,
    )) {
      const caller = await surface.bearing(token);
      await expectUnauthenticated(() => call(caller, world));
    }
    for (const holder of world.parties) await expectOwnRows(world, holder);
  };

/** The other side named in the input is refused by its schema, and the own answer is unchanged. */
const namedGender =
  (call: (caller: AppCaller, extra: object, world: World) => Promise<unknown>): Attack =>
  async (direction) => {
    const world = await worldFor(direction);
    for (const holder of world.parties) {
      for (const extra of [{ gender: direction.other }, { userId: world.others[0].party.userId }]) {
        const refusal = await refusalOf(() => call(holder.caller, extra, world));
        expect(refusal.status).toBe(400);
      }
      await expectOwnRows(world, holder);
    }
    for (const holder of world.others) await expectOwnRows(world, holder);
  };

const ownOnly: Attack = async (direction) => {
  const world = await worldFor(direction);
  for (const holder of [...world.parties, ...world.others]) await expectOwnRows(world, holder);
};

const cursorsReadNothing =
  (idsOf: (world: World) => string[]): Attack =>
  async (direction) => {
    const world = await worldFor(direction);
    for (const holder of world.parties) {
      for (const cursor of idsOf(world)) {
        const page = await holder.caller.notifications.list({ cursor });
        expect(page.items).toEqual([]);
        expect(page.nextCursor).toBeUndefined();
      }
      await expectOwnRows(world, holder);
    }
  };

const NO_ID = 'it takes the empty object alone (its schema refuses any field), so no id can be';

const listAttacks: ProcedureAttacks = {
  path: 'notifications.list',
  holds: HOLDS,
  attacks: {
    directCall: ownOnly,
    forgedId: cursorsReadNothing(forgedFor),
    guessedId: cursorsReadNothing(guessedFor),
    tamperedToken: tampered((caller) => caller.notifications.list({})),
    clientSuppliedGender: namedGender((caller, extra) => caller.notifications.list(extra)),
  },
};

const unreadCountAttacks: ProcedureAttacks = {
  path: 'notifications.unreadCount',
  holds: HOLDS,
  attacks: {
    directCall: ownOnly,
    forgedId: notApplicable(`${NO_ID} forged; the caller is the bearer’s (tamperedToken)`),
    guessedId: notApplicable(`${NO_ID} guessed`),
    tamperedToken: tampered((caller) => caller.notifications.unreadCount({})),
    clientSuppliedGender: namedGender((caller, extra) =>
      caller.notifications.unreadCount(extra as Record<string, never>),
    ),
  },
};

/** Every id is hidden from each party, and nobody's row is marked. */
const marksHidden =
  (idsOf: (world: World, holder: Holder) => string[]): Attack =>
  async (direction) => {
    const world = await worldFor(direction);
    for (const holder of world.parties) {
      for (const id of idsOf(world, holder)) await expectHidden(holder, id);
    }
    for (const holder of [...world.parties, ...world.others]) await expectOwnRows(world, holder);
    await expectUntouched(world, world.parties[0]);
    await expectUntouched(world, world.parties[1]);
  };

const markReadAttacks: ProcedureAttacks = {
  path: 'notifications.markRead',
  holds: HOLDS,
  attacks: {
    directCall: async (direction) => {
      const world = await worldFor(direction);
      const [student] = world.parties;
      for (const id of rowsNotOf(world, student)) await expectHidden(student, id);
      const [first = ''] = student.rows;
      const before = (await student.caller.notifications.unreadCount({})).unread;
      expect((await mark(student, first)).notificationId).toBe(first);
      expect((await student.caller.notifications.unreadCount({})).unread).toBe(before - 1);
      await expectUntouched(world, student);
    },
    forgedId: marksHidden(forgedFor),
    guessedId: marksHidden(guessedFor),
    tamperedToken: tampered((caller, { parties }) =>
      caller.notifications.markRead({ notificationId: parties[0].rows[0] ?? '' }),
    ),
    clientSuppliedGender: namedGender((caller, extra, { others }) =>
      caller.notifications.markRead({ notificationId: others[0].rows[0] ?? '', ...extra }),
    ),
  },
};

const markAllReadAttacks: ProcedureAttacks = {
  path: 'notifications.markAllRead',
  holds: HOLDS,
  attacks: {
    directCall: async (direction) => {
      const world = await worldFor(direction);
      const [student] = world.parties;
      const { marked } = await student.caller.notifications.markAllRead({});
      expect(marked).toBeGreaterThanOrEqual(student.rows.length);
      expect(await student.caller.notifications.unreadCount({})).toEqual({ unread: 0 });
      await expectUntouched(world, student);
    },
    forgedId: notApplicable(`${NO_ID} forged; the caller is the bearer’s (tamperedToken)`),
    guessedId: notApplicable(`${NO_ID} guessed`),
    tamperedToken: tampered((caller) => caller.notifications.markAllRead({})),
    clientSuppliedGender: namedGender((caller, extra) =>
      caller.notifications.markAllRead(extra as Record<string, never>),
    ),
  },
};

export const notificationsAttacks: readonly ProcedureAttacks[] = [
  listAttacks,
  unreadCountAttacks,
  markReadAttacks,
  markAllReadAttacks,
];
