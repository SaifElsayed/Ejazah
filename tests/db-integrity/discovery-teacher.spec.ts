// T027 — catalog's profile read for `discovery.teacher` over the real tables (FR-331, FR-336,
// R-GENDER-1, R-GENDER-2, R-GENDER-5; specs/003-booking/contracts/app-surface.md "`discovery`").
//
// What is probed: a visible teacher's profile, field by field: the display name, the gender, the
// photo as the storage port's signed link (never `users.photo_key`), the bio, the qualification, the
// subjects of `teacher_subjects` whose subject is active, the rating and the review count, and the
// active packages only, each with its subject, track, length, total and price per session. Until
// 003:T136 no riwaya, tariq or chain appeared; now the approved ijazahs answer theirs (FR-ISNAD-5)
// with the listed tracks (003:T135), and a pending one is never read. An
// excluded teacher (the other gender, a suspended or banned account, an application not approved, a
// payout account not verified, a soft-deleted account) answers exactly what an unknown id answers,
// NOT_FOUND with no field, in both directions. The router's refusals and its rate limit are
// `apps/api/src/modules/booking/discovery.router.spec.ts`'s; the adversarial cases are T028's.
//
// NOTHING IS LEFT BEHIND: every case runs inside one Prisma interactive transaction that always ends
// by throwing, so its rows roll back, as in `tests/db-integrity/discovery.spec.ts`.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, describe, expect, it } from 'vitest';

import {
  createDiscoveryCatalog,
  packageRiwayasOf,
  type DiscoveryCatalog,
} from '../../apps/api/src/modules/catalog/index.js';
import {
  closeDatabase,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import {
  specDatabaseUrl,
  whenDatabaseSpecs,
} from '../../apps/api/src/platform/db/spec-database.fixtures.js';
import { mapError } from '../../apps/api/src/platform/errors/error-filter.js';
import type { RequesterGender } from '../../apps/api/src/platform/guards/requester-gender.js';
import { SettingError } from '../../apps/api/src/platform/settings/settings-reader.js';
import { discoveryTeacherOutput } from '../../packages/contracts/src/index.js';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): a dollar package an earlier spec left reads in EGP at 50 to the dollar.
bindStandInEgpView();

const database = whenDatabaseSpecs(() =>
  openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  }),
);
afterAll(() => closeDatabase(database));

const ROLLBACK = new Error('rolled back on purpose: the case leaves no row behind');

async function inRollback(probe: (tx: Transaction) => Promise<void>): Promise<void> {
  try {
    await database.$transaction(
      async (tx) => {
        await probe(tx);
        throw ROLLBACK;
      },
      { timeout: 60_000 },
    );
  } catch (error: unknown) {
    if (error !== ROLLBACK) throw error;
  }
}

type Gender = 'male' | 'female';
type AccountStatus = 'active' | 'suspended' | 'verification_required' | 'banned';
type VerificationStatus = 'pending' | 'approved' | 'rejected' | 'suspended' | 'banned' | 'revoked';

// A spec file may mint the requester's gender; the request context is the only other place (T138).
const requesterOf = (gender: Gender) => gender as RequesterGender;
const otherOf = (gender: Gender): Gender => (gender === 'male' ? 'female' : 'male');

const DIRECTIONS: readonly { readonly name: string; readonly own: Gender }[] = [
  { name: 'a male requester', own: 'male' },
  { name: 'a female requester', own: 'female' },
];

const TTL_SECONDS = 900;
const RIWAYA = 'حفص عن عاصم';
const TARIQ = 'طريق الشاطبية';

/** The service over `document_link_ttl_seconds` alone and a storage port that signs a fixed link. */
const catalog: DiscoveryCatalog = createDiscoveryCatalog(
  {
    async read(key, schema) {
      // 006:T004 (rule d): the programme's switch off, as seeded, so no programme package shows.
      if (key === 'programme_enabled') return schema.parse(0);
      // 006:T034 (rule d; FR-764): the programme closes by the fee unset now, not the switch.
      if (/^assessment_price_(egypt_)?usd_cents$/.test(key)) return schema.parse(0);
      // 006:T059 (rule d): each track's own fee.
      if (/^recitation_assessment_price_(egypt_)?usd_cents$/.test(key)) return schema.parse(0);
      if (key !== 'document_link_ttl_seconds') throw new SettingError(key, 'missing');
      return schema.parse(TTL_SECONDS);
    },
  },
  {
    async temporaryLink(_key, seconds) {
      return `https://files.invalid/signed?expires=${String(seconds)}`;
    },
  },
);

interface TeacherValues {
  readonly gender: Gender;
  readonly photoKey?: string | null;
  readonly accountStatus?: AccountStatus;
  readonly verificationStatus?: VerificationStatus;
  readonly payoutVerified?: boolean;
  readonly deleted?: boolean;
  readonly averageRating?: string | null;
  readonly reviewCount?: number;
}

/** A teacher, visible to a requester of the same gender unless a field says otherwise. */
async function teacher(tx: Transaction, values: TeacherValues): Promise<string> {
  const { id } = await tx.user.create({
    data: {
      email: `discovery-teacher-${randomUUID()}@example.invalid`,
      gender: values.gender,
      dateOfBirth: new Date('1985-03-01'),
      displayName: 'معلم الملف',
      photoKey: values.photoKey === undefined ? `photos/${randomUUID()}.webp` : values.photoKey,
      preferredLanguage: 'ar',
      timezone: 'Africa/Cairo',
      accountStatus: values.accountStatus ?? 'active',
      deletedAt: values.deleted === true ? new Date('2026-10-30T09:00:00Z') : null,
    },
    select: { id: true },
  });
  await tx.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
      userId: id,
      bio: 'نبذة الملف\nسطرها الثاني',
      qualificationSummary: 'إجازة برواية حفص',
      // 002:T248.
      yearsTeaching: 12,
      verificationStatus: values.verificationStatus ?? 'approved',
      payoutVerifiedAt: values.payoutVerified === false ? null : new Date('2026-10-20T09:00:00Z'),
      averageRating: values.averageRating === undefined ? '4.25' : values.averageRating,
      reviewCount: values.reviewCount ?? 8,
    },
    select: { id: true },
  });
  return id;
}

interface SubjectRow {
  readonly id: string;
  readonly nameAr: string;
  readonly nameEn: string;
}

async function subject(tx: Transaction, isActive = true): Promise<SubjectRow> {
  const tag = randomUUID().slice(0, 8);
  return tx.subject.create({
    data: { nameAr: `مادة ${tag}`, nameEn: `Subject ${tag}`, isActive },
    select: { id: true, nameAr: true, nameEn: true },
  });
}

/** Makes `subjects` the teacher's `teacher_subjects`, as a credential's approval does. */
async function grant(tx: Transaction, teacherId: string, subjects: readonly SubjectRow[]) {
  await tx.teacherSubject.createMany({
    data: subjects.map(({ id }) => ({ teacherUserId: teacherId, subjectId: id })),
  });
}

interface PackageValues {
  readonly track?: 'recitation' | 'ijazah_track';
  readonly sessionCount?: number;
  readonly minutes?: 30 | 45 | 60;
  readonly price?: number;
  readonly isActive?: boolean;
  /** 003:T135: the approved ijazah an ijazah-track package names. */
  readonly credentialId?: string;
}

async function offer(
  tx: Transaction,
  teacherId: string,
  on: SubjectRow,
  values: PackageValues = {},
): Promise<string> {
  const { id } = await tx.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId: on.id,
      track: values.track ?? 'recitation',
      sessionCount: values.sessionCount ?? 4,
      sessionDurationMinutes: values.minutes ?? 60,
      pricePiasters: BigInt(values.price ?? 100_000),
      isActive: values.isActive ?? true,
      ...(values.credentialId === undefined ? {} : { credentialId: values.credentialId }),
    },
    select: { id: true },
  });
  return id;
}

/** An approved credential of the teacher on `on`, with a riwaya and a tariq as transcribed. */
async function approvedCredential(
  tx: Transaction,
  teacherId: string,
  on: SubjectRow,
  status: 'approved' | 'pending' = 'approved',
  tariq: string = TARIQ,
): Promise<string> {
  const { id: adminId } = await tx.adminUser.create({
    data: {
      email: `discovery-teacher-${randomUUID()}@example.invalid`,
      mfaSecretEncrypted: Buffer.from('spec'),
      displayName: 'Spec administrator',
      isActive: true,
    },
    select: { id: true },
  });
  const { id: documentId } = await tx.verificationDocument.create({
    data: {
      userId: teacherId,
      documentType: 'credential',
      storageKeyEncrypted: Buffer.from('spec'),
    },
    select: { id: true },
  });
  const { id } = await tx.teacherCredential.create({
    data: {
      teacherUserId: teacherId,
      subjectId: on.id,
      documentId,
      status,
      riwaya: RIWAYA,
      tariq,
      submittedWithApplication: true,
      ...(status === 'approved'
        ? { reviewedByAdminId: adminId, reviewedAt: new Date('2026-10-18T09:00:00Z') }
        : {}),
    },
    select: { id: true },
  });
  return id;
}

/** What the profile read answers, or how it was refused, as the error filter would send it. */
async function answerOf(tx: Transaction, own: Gender, teacherId: string) {
  return catalog.teacher(tx, requesterOf(own), { teacherId }).then(
    (profile) => ({ profile }),
    (error: unknown) => ({ refused: mapError(error) }),
  );
}

/** 003:T135: Hafs on the seeded list (migration `20261214100000_riwayat`). */
const HAFS_ID = '01a1231c-0000-7000-8000-000000000210';

const NOT_FOUND = {
  refused: {
    status: 404,
    body: { code: 'NOT_FOUND', message: 'Not found.' },
    unexpected: false,
  },
};

describe.each(DIRECTIONS)('discovery.teacher for $name (FR-336)', ({ own }) => {
  it('answers the profile: active packages only, approved subjects, the price per session, the photo as a link', async () => {
    await inRollback(async (tx) => {
      const [quran, tajweed, retired] = await Promise.all([
        subject(tx),
        subject(tx),
        subject(tx, false),
      ]);
      const photoKey = `photos/${randomUUID()}/kept-private.webp`;
      const id = await teacher(tx, { gender: own, photoKey });
      await grant(tx, id, [quran, tajweed, retired]);
      const credentialId = await approvedCredential(tx, id, quran);
      // 003:T136: a pending ijazah is never read.
      const pendingTariq = `طريق معلقة ${randomUUID()}`;
      await approvedCredential(tx, id, tajweed, 'pending', pendingTariq);
      const first = await offer(tx, id, quran, {
        track: 'ijazah_track',
        sessionCount: 3,
        minutes: 45,
        price: 100_000,
      });
      await offer(tx, id, quran, { track: 'recitation', isActive: false });
      const second = await offer(tx, id, tajweed, { sessionCount: 8, price: 160_000 });

      const answer = await answerOf(tx, own, id);
      expect(answer).toEqual({
        profile: {
          teacherId: id,
          displayName: 'معلم الملف',
          gender: own,
          photoUrl: `https://files.invalid/signed?expires=${String(TTL_SECONDS)}`,
          bio: 'نبذة الملف\nسطرها الثاني',
          qualificationSummary: 'إجازة برواية حفص',
          yearsTeaching: 12,
          subjects: expect.arrayContaining([quran, tajweed]),
          rating: 4.25,
          reviewCount: 8,
          packages: [
            {
              packageId: first,
              subject: quran,
              track: 'ijazah_track',
              sessionCount: 3,
              sessionDurationMinutes: 45,
              price_piasters: 100_000,
              perSession_piasters: 33_333,
            },
            {
              packageId: second,
              subject: tajweed,
              track: 'recitation',
              sessionCount: 8,
              sessionDurationMinutes: 60,
              price_piasters: 160_000,
              perSession_piasters: 20_000,
            },
          ],
          // 003:T135, 003:T136 (rule d over T027's «no riwaya, tariq or chain»): the tracks, and the
          // approved ijazah with its riwaya and tariq as transcribed and its chain (none here).
          tracks: ['recitation', 'ijazah_track'],
          ijazahs: [{ credentialId, riwayaText: RIWAYA, tariq: TARIQ, chain: [] }],
        },
      });
      if (!('profile' in answer)) throw new Error('the profile was refused');
      expect(answer.profile.subjects).toHaveLength(2);
      expect(discoveryTeacherOutput.strict().safeParse(answer.profile).success).toBe(true);
      const sent = JSON.stringify(answer);
      for (const hidden of [photoKey, pendingTariq, 'photoKey']) {
        expect(sent, hidden).not.toContain(hidden);
      }
    });
  });

  // 003:T135 (FR-358 as amended; Q5 (a)): an ijazah-track package answers the ijazah it names while
  // that ijazah is approved, and nothing of it once the administration rejected it.
  it('answers an ijazah-track package its approved ijazah, and none once that ijazah is rejected', async () => {
    await inRollback(async (tx) => {
      const id = await teacher(tx, {
        gender: own,
        photoKey: null,
        averageRating: null,
        reviewCount: 0,
      });
      const quran = await subject(tx);
      await grant(tx, id, [quran]);
      const credentialId = await approvedCredential(tx, id, quran);
      const packageId = await offer(tx, id, quran, { track: 'ijazah_track', credentialId });
      const named = await answerOf(tx, own, id);
      expect(
        'profile' in named
          ? named.profile.packages.map((pkg) => [pkg.packageId, pkg.ijazah])
          : named,
      ).toEqual([[packageId, { credentialId }]]);
      await tx.teacherCredential.update({
        where: { id: credentialId },
        data: { status: 'rejected' },
      });
      const rejected = await answerOf(tx, own, id);
      expect(
        'profile' in rejected
          ? rejected.profile.packages.map((pkg) => [pkg.packageId, 'ijazah' in pkg])
          : rejected,
      ).toEqual([[packageId, false]]);
    });
  });

  // 003:T135 (FR-358 as amended; the owner's «أ», 2026-12-14): the checkout's and the enrollments'
  // lines read each package's riwaya in one read: an approved ijazah's riwaya of the list only.
  it('answers the packages’ riwayas: an approved listed ijazah’s, none once rejected or unlisted', async () => {
    await inRollback(async (tx) => {
      const id = await teacher(tx, {
        gender: own,
        photoKey: null,
        averageRating: null,
        reviewCount: 0,
      });
      const quran = await subject(tx);
      await grant(tx, id, [quran]);
      const listed = await approvedCredential(tx, id, quran);
      await tx.teacherCredential.update({ where: { id: listed }, data: { riwayaId: HAFS_ID } });
      const unlisted = await approvedCredential(tx, id, quran);
      const named = await offer(tx, id, quran, { track: 'ijazah_track', credentialId: listed });
      const plain = await offer(tx, id, quran, { track: 'ijazah_track', credentialId: unlisted });
      const recitation = await offer(tx, id, quran);
      const riwayas = await packageRiwayasOf(tx, [named, plain, recitation]);
      expect([...riwayas.entries()]).toEqual([
        [named, { id: HAFS_ID, nameAr: 'حفص عن عاصم', nameEn: expect.any(String) }],
      ]);
      await tx.teacherCredential.update({ where: { id: listed }, data: { status: 'rejected' } });
      expect((await packageRiwayasOf(tx, [named])).size).toBe(0);
    });
  });

  it('answers no photo, no rating and no package for a teacher with none', async () => {
    await inRollback(async (tx) => {
      const id = await teacher(tx, {
        gender: own,
        photoKey: null,
        averageRating: null,
        reviewCount: 0,
      });
      const answer = await answerOf(tx, own, id);
      expect(answer).toEqual({
        profile: {
          teacherId: id,
          displayName: 'معلم الملف',
          gender: own,
          bio: 'نبذة الملف\nسطرها الثاني',
          qualificationSummary: 'إجازة برواية حفص',
          yearsTeaching: 12,
          subjects: [],
          reviewCount: 0,
          packages: [],
          tracks: [],
          ijazahs: [],
        },
      });
    });
  });

  const EXCLUDED: readonly { readonly state: string; readonly values: Partial<TeacherValues> }[] = [
    { state: 'of the other gender', values: { gender: otherOf(own) } },
    { state: 'suspended', values: { accountStatus: 'suspended' } },
    { state: 'banned', values: { accountStatus: 'banned' } },
    { state: 'with an application pending', values: { verificationStatus: 'pending' } },
    { state: 'with an application rejected', values: { verificationStatus: 'rejected' } },
    { state: 'with an approval suspended', values: { verificationStatus: 'suspended' } },
    { state: 'with an approval revoked', values: { verificationStatus: 'revoked' } },
    { state: 'banned by verification', values: { verificationStatus: 'banned' } },
    { state: 'with the payout unverified', values: { payoutVerified: false } },
    { state: 'soft-deleted', values: { deleted: true } },
  ];

  it.each(EXCLUDED)(
    'answers a teacher $state NOT_FOUND with no field, as an unknown id',
    async ({ values }) => {
      await inRollback(async (tx) => {
        const quran = await subject(tx);
        const id = await teacher(tx, { gender: own, ...values });
        await grant(tx, id, [quran]);
        await approvedCredential(tx, id, quran);
        await offer(tx, id, quran);
        await expect(answerOf(tx, own, id)).resolves.toEqual(NOT_FOUND);
        await expect(answerOf(tx, own, randomUUID())).resolves.toEqual(NOT_FOUND);
      });
    },
  );
});
