// 006:T004 (R-503, FR-704; data-model.md «packages»; ERD section 15 rules 73 and 74) — the
// `packages` queries over both shapes. A package with a count, a length and a total (recitation, or
// an ijazah-track one made while `programme_enabled` was off) reads as today with `isProgramme`
// false; a programme package reads its three session prices and none of the old three. A row whose
// columns break the shape the database checks is never answered as either. Queries only, over a
// recording stand-in of the client; the rows against Postgres are `tests/db-integrity`'s.
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import {
  bookablePackageOf,
  changePackage,
  insertPackage,
  packageRiwayasOf,
  packagesOf,
  peerPackagesOf,
} from './packages.repository.js';

const TEACHER = '0199d0a0-0000-7000-8000-0000000004d1';
const PACKAGE = '0199d0a0-0000-7000-8000-0000000004e1';
const SUBJECT = { id: '0199d0a0-0000-7000-8000-000000000461', nameAr: 'القرآن', nameEn: "Qur'an" };

/** A row as the client answers it: today's three set, the three prices NULL. */
const FIXED_COLUMNS = {
  id: PACKAGE,
  subject: SUBJECT,
  track: 'recitation',
  sessionCount: 4,
  sessionDurationMinutes: 45,
  pricePiasters: 100_000n,
  isActive: true,
  isProgramme: false,
  price30Piasters: null,
  price45Piasters: null,
  price60Piasters: null,
  // 003:T135: the ijazah it names, none.
  credential: null,
} as const;

/** A programme package's row: the three prices set, today's three NULL. */
const PROGRAMME_COLUMNS = {
  ...FIXED_COLUMNS,
  track: 'ijazah_track',
  sessionCount: null,
  sessionDurationMinutes: null,
  pricePiasters: null,
  isProgramme: true,
  price30Piasters: 20_000n,
  price45Piasters: 28_000n,
  price60Piasters: 35_000n,
} as const;

function clientOf(rows: readonly unknown[], credentials: readonly unknown[] = []) {
  const calls: [string, unknown][] = [];
  const answer =
    (name: string, value: () => unknown) =>
    async (query: unknown): Promise<unknown> => {
      calls.push([name, query]);
      return value();
    };
  const client = {
    package: {
      findMany: answer('findMany', () => rows),
      findFirst: answer('findFirst', () => rows[0] ?? null),
      create: answer('create', () => ({ id: PACKAGE })),
      updateMany: answer('updateMany', () => ({ count: 1 })),
    },
    // 003:T135: the teacher's approved ijazah, as the insert asks for it.
    teacherCredential: {
      findFirst: answer('credential.findFirst', () => credentials[0] ?? null),
    },
  } as unknown as Pick<Transaction, 'package' | 'teacherCredential'>;
  return { client, calls };
}

describe('the teacher’s packages read by shape (006:T004)', () => {
  it('reads a package with a count, a length and a total as today, `isProgramme` false', async () => {
    const { client } = clientOf([FIXED_COLUMNS]);
    await expect(packagesOf(client, TEACHER)).resolves.toStrictEqual([
      {
        id: PACKAGE,
        subject: SUBJECT,
        track: 'recitation',
        isActive: true,
        ijazah: null,
        isProgramme: false,
        sessionCount: 4,
        sessionDurationMinutes: 45,
        price_piasters: piasters(100_000),
      },
    ]);
  });

  it('reads a programme package’s three session prices and none of the old three', async () => {
    const { client } = clientOf([PROGRAMME_COLUMNS]);
    await expect(packagesOf(client, TEACHER)).resolves.toStrictEqual([
      {
        id: PACKAGE,
        subject: SUBJECT,
        track: 'ijazah_track',
        isActive: true,
        ijazah: null,
        isProgramme: true,
        prices: {
          m30_piasters: piasters(20_000),
          m45_piasters: piasters(28_000),
          m60_piasters: piasters(35_000),
        },
      },
    ]);
  });

  it('refuses a row whose columns break the shape check (rule 73): a programme package with a price missing', async () => {
    const { client } = clientOf([{ ...PROGRAMME_COLUMNS, price45Piasters: null }]);
    await expect(packagesOf(client, TEACHER)).rejects.toThrow(/shape/);
  });

  it('refuses a package with no programme mark and its count missing', async () => {
    const { client } = clientOf([{ ...FIXED_COLUMNS, sessionCount: null }]);
    await expect(packagesOf(client, TEACHER)).rejects.toThrow(/shape/);
  });
});

describe('the booking sheet’s package by its id (006:T004)', () => {
  it('answers a package with a count and a length as today, `isProgramme` false', async () => {
    const { client, calls } = clientOf([
      { id: PACKAGE, teacherUserId: TEACHER, ...pick(FIXED_COLUMNS) },
    ]);
    await expect(bookablePackageOf(client, PACKAGE)).resolves.toStrictEqual({
      id: PACKAGE,
      teacherUserId: TEACHER,
      isProgramme: false,
      sessionCount: 4,
      sessionDurationMinutes: 45,
    });
    expect(calls[0]?.[1]).toMatchObject({ where: { id: PACKAGE, isActive: true } });
  });

  it('answers a programme package with its three prices and no count or length', async () => {
    const { client } = clientOf([
      { id: PACKAGE, teacherUserId: TEACHER, ...pick(PROGRAMME_COLUMNS) },
    ]);
    await expect(bookablePackageOf(client, PACKAGE)).resolves.toStrictEqual({
      id: PACKAGE,
      teacherUserId: TEACHER,
      isProgramme: true,
      // 006:T028 (rule d): whose switch, fee and length the booking reads.
      track: 'ijazah_track',
      prices: {
        m30_piasters: piasters(20_000),
        m45_piasters: piasters(28_000),
        m60_piasters: piasters(35_000),
      },
    });
  });
});

describe('the writes by shape (006:T004)', () => {
  it('inserts a programme package with its three prices and the old three NULL', async () => {
    const { client, calls } = clientOf([PROGRAMME_COLUMNS]);
    await insertPackage(client, {
      teacherUserId: TEACHER,
      subjectId: SUBJECT.id,
      credentialId: null,
      track: 'ijazah_track',
      isProgramme: true,
      prices: {
        m30_piasters: piasters(20_000),
        m45_piasters: piasters(28_000),
        m60_piasters: piasters(35_000),
      },
      isActive: false,
    });
    expect(calls[0]).toEqual([
      'create',
      {
        data: {
          teacherUserId: TEACHER,
          subjectId: SUBJECT.id,
          credentialId: null,
          track: 'ijazah_track',
          isActive: false,
          isProgramme: true,
          sessionCount: null,
          sessionDurationMinutes: null,
          pricePiasters: null,
          price30Piasters: 20_000n,
          price45Piasters: 28_000n,
          price60Piasters: 35_000n,
        },
        select: { id: true },
      },
    ]);
  });

  it('inserts a package with a count, a length and a total as today, no price of the three', async () => {
    const { client, calls } = clientOf([FIXED_COLUMNS]);
    await insertPackage(client, {
      teacherUserId: TEACHER,
      subjectId: SUBJECT.id,
      credentialId: null,
      track: 'recitation',
      isProgramme: false,
      sessionCount: 4,
      sessionDurationMinutes: 45,
      price_piasters: piasters(100_000),
      isActive: true,
    });
    expect(calls[0]).toEqual([
      'create',
      {
        data: {
          teacherUserId: TEACHER,
          subjectId: SUBJECT.id,
          credentialId: null,
          track: 'recitation',
          isActive: true,
          isProgramme: false,
          sessionCount: 4,
          sessionDurationMinutes: 45,
          pricePiasters: 100_000n,
        },
        select: { id: true },
      },
    ]);
  });

  it('changes a programme package’s three prices', async () => {
    const { client, calls } = clientOf([]);
    await changePackage(client, TEACHER, PACKAGE, {
      prices: {
        m30_piasters: piasters(21_000),
        m45_piasters: piasters(29_000),
        m60_piasters: piasters(36_000),
      },
    });
    expect(calls[0]).toEqual([
      'updateMany',
      {
        where: { id: PACKAGE, teacherUserId: TEACHER },
        data: { price30Piasters: 21_000n, price45Piasters: 29_000n, price60Piasters: 36_000n },
      },
    ]);
  });

  it('turns a package into a programme package: the mark and the prices set, the old three NULL', async () => {
    const { client, calls } = clientOf([]);
    await changePackage(client, TEACHER, PACKAGE, {
      track: 'ijazah_track',
      isProgramme: true,
      prices: {
        m30_piasters: piasters(21_000),
        m45_piasters: piasters(29_000),
        m60_piasters: piasters(36_000),
      },
    });
    expect(calls[0]).toEqual([
      'updateMany',
      {
        where: { id: PACKAGE, teacherUserId: TEACHER },
        data: {
          track: 'ijazah_track',
          isProgramme: true,
          sessionCount: null,
          sessionDurationMinutes: null,
          pricePiasters: null,
          price30Piasters: 21_000n,
          price45Piasters: 29_000n,
          price60Piasters: 36_000n,
        },
      },
    ]);
  });
});

describe('the average’s pool by shape (006:T004, SRS DEC-88 as amended, FR-704a)', () => {
  it('reads the other teachers’ packages of the length, and the programme packages’ price of that length', async () => {
    const { client, calls } = clientOf([
      {
        ...NO_PRICES,
        teacherUserId: 'a',
        isProgramme: false,
        sessionCount: 4,
        pricePiasters: 100_000n,
      },
      { ...PRICES, teacherUserId: 'b', isProgramme: true, sessionCount: null, pricePiasters: null },
    ]);
    await expect(
      peerPackagesOf(client, {
        viewer: TEACHER,
        track: 'ijazah_track',
        sessionDurationMinutes: 45,
      }),
    ).resolves.toStrictEqual([
      {
        teacherUserId: 'a',
        isProgramme: false,
        price_piasters: piasters(100_000),
        sessionCount: 4,
      },
      { teacherUserId: 'b', isProgramme: true, sessionPrice_piasters: piasters(28_000) },
    ]);
    expect(calls[0]).toEqual([
      'findMany',
      {
        where: {
          isActive: true,
          track: 'ijazah_track',
          teacherUserId: { not: TEACHER },
          OR: [{ isProgramme: false, sessionDurationMinutes: 45 }, { isProgramme: true }],
        },
        select: {
          teacherUserId: true,
          isProgramme: true,
          sessionCount: true,
          pricePiasters: true,
          price30Piasters: true,
          price45Piasters: true,
          price60Piasters: true,
        },
      },
    ]);
  });
});

const NO_PRICES = { price30Piasters: null, price45Piasters: null, price60Piasters: null };
const PRICES = { price30Piasters: 20_000n, price45Piasters: 28_000n, price60Piasters: 35_000n };

/** The columns `bookablePackageOf` reads besides the id and the teacher. */
function pick(columns: typeof FIXED_COLUMNS | typeof PROGRAMME_COLUMNS) {
  const {
    track,
    isProgramme,
    sessionCount,
    sessionDurationMinutes,
    price30Piasters,
    price45Piasters,
    price60Piasters,
  } = columns;
  return {
    track,
    isProgramme,
    sessionCount,
    sessionDurationMinutes,
    price30Piasters,
    price45Piasters,
    price60Piasters,
  };
}

// 003:T135 (ERD §4 row 106; Q5 (a), F2): the ijazah an ijazah-track package names.
describe('a package naming an ijazah (003:T135)', () => {
  const CREDENTIAL = '0199d0a0-0000-7000-8000-0000000004c1';
  const RIWAYA = {
    id: '01a1231c-0000-7000-8000-000000000210',
    nameAr: 'حفص عن عاصم',
    nameEn: 'Hafs from Asim',
  };
  const NAMING = { ...PROGRAMME_COLUMNS, credential: { id: CREDENTIAL, listedRiwaya: RIWAYA } };
  const ROW = {
    teacherUserId: TEACHER,
    subjectId: SUBJECT.id,
    credentialId: CREDENTIAL,
    track: 'ijazah_track',
    isProgramme: true,
    prices: {
      m30_piasters: piasters(20_000),
      m45_piasters: piasters(28_000),
      m60_piasters: piasters(35_000),
    },
    isActive: true,
  } as const;

  it('reads the ijazah and its listed riwaya', async () => {
    const { client } = clientOf([NAMING]);
    const [row] = await packagesOf(client, TEACHER);
    expect(row?.ijazah).toEqual({ credentialId: CREDENTIAL, riwaya: RIWAYA });
  });

  it('asks for the teacher’s own approved ijazah, then writes the link', async () => {
    const { client, calls } = clientOf([NAMING], [{ id: CREDENTIAL }]);
    await expect(insertPackage(client, ROW)).resolves.toMatchObject({
      ijazah: { credentialId: CREDENTIAL },
    });
    expect(calls[0]).toEqual([
      'credential.findFirst',
      {
        where: { id: CREDENTIAL, teacherUserId: TEACHER, status: 'approved' },
        select: { id: true },
      },
    ]);
    expect(calls[1]?.[0]).toBe('create');
    expect(calls[1]?.[1]).toMatchObject({ data: { credentialId: CREDENTIAL } });
  });

  it('answers null and writes nothing for a credential that is not the teacher’s approved one', async () => {
    const { client, calls } = clientOf([NAMING], []);
    await expect(insertPackage(client, ROW)).resolves.toBeNull();
    expect(calls.map(([name]) => name)).toEqual(['credential.findFirst']);
  });
});

// 003:T135 (FR-358 as amended; the owner's «أ», 2026-12-14): the riwaya each package names for the
// checkout's and the enrollments' lines, in one read for every package asked: only an approved
// ijazah's riwaya of the list, as the profile answers it.
describe('packageRiwayasOf (003:T135)', () => {
  const HAFS = {
    id: '01a1231c-0000-7000-8000-000000000210',
    nameAr: 'حفص عن عاصم',
    nameEn: 'Hafs from Asim',
  };
  const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;

  it('reads nothing for no package', async () => {
    const { client, calls } = clientOf([]);
    await expect(packageRiwayasOf(client, [])).resolves.toEqual(new Map());
    expect(calls).toEqual([]);
  });

  it('asks every package in one read and answers only an approved ijazah’s listed riwaya', async () => {
    const { client, calls } = clientOf([
      { id: id(1), credential: { status: 'approved', listedRiwaya: HAFS } },
      { id: id(2), credential: { status: 'approved', listedRiwaya: null } },
      { id: id(3), credential: { status: 'rejected', listedRiwaya: HAFS } },
      { id: id(4), credential: null },
    ]);
    await expect(packageRiwayasOf(client, [id(1), id(2), id(3), id(4), id(1)])).resolves.toEqual(
      new Map([[id(1), HAFS]]),
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[1]).toMatchObject({ where: { id: { in: [id(1), id(2), id(3), id(4)] } } });
  });
});
