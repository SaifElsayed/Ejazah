// 005:T036 (SRS DEC-141; FR-603, FR-606; the owner's approval of 2026-12-15 and the reviewer's
// conditions): the ijazah request's preview over the real tables, a real Redis and a real queue.
//
// - The store's rules (`platform/redis/__fixtures__/certificate-previews.ts`), over Redis.
// - The whole way: the read's checks, the job, the rows it draws, the pages back; on a database pool
//   of one connection, so a transaction held open while the read waits would leave the job none.
// - Each refusal the send would answer, with nothing queued; another teacher's enrollment answers as
//   one that never existed.
// - An issued certificate's render, queued after a preview, goes before it.
//
// The runner is a stand-in, never the binary: what it is handed is the case. The queue is this spec's
// own, by a random name, and removed at the end; every Redis key of a preview lapses by itself. The
// database keeps its committed worlds, with accounts of their own, as its neighbours' do.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as after } from 'node:timers/promises';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { connectionFor, openQueue, startWorker } from '../../apps/api/src/jobs/queue';
import {
  previewJobOf,
  renderCertificatePreview,
} from '../../apps/api/src/jobs/render-certificate-preview';
import {
  createCertificatePreviewService,
  createCertificatePreviewSource,
  createIjazahRequestService,
} from '../../apps/api/src/modules/certification/index';
import { ColumnCipher } from '../../apps/api/src/platform/crypto/encryption';
import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error';
import { createLogger } from '../../apps/api/src/platform/logging/logger';
import { previewRules } from '../../apps/api/src/platform/redis/__fixtures__/certificate-previews';
import {
  createRedisCertificatePreviews,
  PREVIEW_LIFE_MS,
  type PreviewCommands,
  type PreviewAsk,
  type PreviewOwner,
  RedisCertificatePreviews,
} from '../../apps/api/src/platform/redis/certificate-previews';
import { addSeconds } from '../../packages/time/src/index.js';
import {
  connectAsApplication,
  type Db,
  enrollmentValues,
  insertRow,
  makeAdmin,
  makeCredential,
  makeOffer,
  makeUser,
  namePackageIjazah,
} from './harness';

type Commands = PreviewCommands & { exists(...keys: string[]): Promise<number> };
// The API's own client, which the tests' workspace does not name.
const { Redis } = createRequire(new URL('../../apps/api/package.json', import.meta.url))(
  'ioredis',
) as { readonly Redis: new (url: string) => Commands };

const QUEUE = `certificate-preview-spec-${randomUUID()}`;
const cipher = new ColumnCipher(Buffer.alloc(32, 7).toString('base64'));
const COMPLETED = '2026-11-01';
const STUDENT_NAME = 'مريم بنت أحمد';

function redisUrl(): string {
  const url = process.env.REDIS_URL;
  if (url === undefined || url === '') throw new Error('REDIS_URL is not set in the environment');
  return url;
}

let db: Db;
let database: Database;
let redis: Commands;
let previews: RedisCertificatePreviews;
let queue: ReturnType<typeof openQueue>;
let worker: ReturnType<typeof startWorker>;
let service: ReturnType<typeof createCertificatePreviewService>;
/** Each case drawn, as the renderer was handed it. */
const cases: Record<string, unknown>[] = [];
/** Every job run, in order. */
const ran: string[] = [];
const lines: string[] = [];
const log = createLogger({ level: 'info', destination: { write: (line) => lines.push(line) } });
const ISSUED = 'issued-certificate';

const keysOf = (owner: PreviewOwner, asks: readonly PreviewAsk[]): string[] => [
  `ijazah:certificate-preview:ask:${owner.teacherUserId}:${owner.enrollmentId}`,
  ...asks.flatMap(({ token }) => [
    `ijazah:certificate-preview:waiting:${token}`,
    `ijazah:certificate-preview:picture:${token}`,
  ]),
];

beforeAll(async () => {
  db = await connectAsApplication();
  // One connection: whatever holds it while the read waits stops the job's own read.
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 1,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  previews = createRedisCertificatePreviews({
    redisUrl: redisUrl(),
    cipher,
    onError: () => undefined,
  });
  const connection = connectionFor(redisUrl());
  queue = openQueue(connection, QUEUE);
  redis = new Redis(redisUrl());
  worker = startWorker({
    connection,
    name: QUEUE,
    concurrency: 1,
    log,
    jobs: [
      renderCertificatePreview({
        previews,
        source: createCertificatePreviewSource(database),
        storage: { read: async () => ({ body: new Uint8Array([1]), contentType: 'image/png' }) },
        typstBin: 'typst',
        run: async ({ args }) => {
          const folder = args[args.indexOf('--root') + 1] ?? '';
          const drawn = JSON.parse(await readFile(join(folder, 'case.json'), 'utf8'));
          cases.push(drawn);
          ran.push('preview');
          await writeFile(join(folder, 'page-1.png'), `drawn for ${String(drawn.studentName)}`);
        },
        log,
      }),
      { name: ISSUED, schedule: undefined, handle: async () => void ran.push(ISSUED) },
    ],
  });
  service = createCertificatePreviewService({
    requests: createIjazahRequestService({
      database,
      storage: {
        read: () => Promise.reject(new Error('a preview reads no file')),
        put: () => Promise.reject(new Error('a preview writes no file')),
        remove: () => Promise.reject(new Error('a preview removes no file')),
      },
      idempotency: {
        completed: () => Promise.reject(new Error('a preview is not keyed')),
        run: () => Promise.reject(new Error('a preview is not keyed')),
      },
      log,
      renders: { enqueue: () => Promise.reject(new Error('a preview issues nothing')) },
    }),
    previews,
    queue: {
      enqueue: async (owner) => {
        const { name, data, options } = previewJobOf(owner);
        await queue.add(name, data, options);
      },
    },
    log,
  });
});

afterAll(async () => {
  await worker?.close();
  await queue?.obliterate({ force: true });
  await queue?.close();
  previews?.close();
  redis?.disconnect();
  await db?.end();
  if (database !== undefined) await closeDatabase(database);
});

/** A committed world: an approved teacher with a credential and a signature, an ended enrollment. */
async function world({ status = 'completed', signed = true } = {}) {
  const offer = await makeOffer(db);
  const adminId = await makeAdmin(db);
  const identityDocument = await insertRow(db, 'verification_documents', {
    user_id: offer.teacherId,
    document_type: 'national_id',
    storage_key_encrypted: Buffer.from('probe'),
  });
  await insertRow(db, 'teacher_profiles', {
    user_id: offer.teacherId,
    bio: '',
    qualification_summary: 'إجازة في حفص',
    verification_status: 'approved',
    application_status: 'approved',
    application_submitted_at: '2026-10-18T09:00:00Z',
    identity_document_id: identityDocument,
    identity_document_type: 'national_id',
  });
  const studentId = await makeUser(db, { certificate_name: STUDENT_NAME });
  await insertRow(db, 'user_roles', { user_id: studentId, role: 'student', status: 'active' });
  const enrollmentId = await insertRow(db, 'enrollments', {
    ...enrollmentValues(offer, studentId),
    status,
    confirmed_at: '2026-10-04T08:00:00Z',
    snapshot_track: 'ijazah_track',
  });
  const credentialId = await makeCredential(db, {
    teacherId: offer.teacherId,
    subjectId: offer.subjectId,
    status: 'approved',
    admin: adminId,
  });
  await db.query(`UPDATE teacher_credentials SET holder_name = $2, riwaya = $3 WHERE id = $1`, [
    credentialId,
    'عمر بن فاروق',
    'حفص عن عاصم',
  ]);
  await insertRow(db, 'isnad_entries', {
    credential_id: credentialId,
    position: 1,
    names: ['رسول الله ﷺ'],
    created_by_admin_id: adminId,
  });
  await namePackageIjazah(db, offer.packageId, credentialId);
  if (signed) {
    await insertRow(db, 'teacher_signatures', {
      teacher_user_id: offer.teacherId,
      storage_key: `signatures/${offer.teacherId}/${randomUUID()}.png`,
    });
  }
  return {
    teacherId: offer.teacherId,
    studentId,
    enrollmentId,
    subjectId: offer.subjectId,
    packageId: offer.packageId,
    credentialId,
    adminId,
  };
}

const read = ({ pages }: { pages: readonly string[] | null }) =>
  pages?.map((page) => Buffer.from(page, 'base64').toString()) ?? null;

async function refusalOf(call: Promise<unknown>) {
  const error: unknown = await call.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  if (!(error instanceof DomainError)) throw new Error(`expected a DomainError: ${String(error)}`);
  return { code: error.code, message: error.message, details: error.details };
}

describe('the previews’ store over Redis (T036)', { tags: ['database'] }, () => {
  previewRules(async () => {
    // A clock behind Redis' own, so an ask's end is two seconds away and not sixty.
    const left = 2_000;
    const store = new RedisCertificatePreviews(redis, cipher, () =>
      new Date(addSeconds(new Date(), (left - PREVIEW_LIFE_MS) / 1_000)).getTime(),
    );
    return {
      previews: store,
      held: (owner, asks) => redis.exists(...keysOf(owner, asks)),
      pastTheEnd: () => after(left + 100),
    };
  });
});

// PR #175 r1: what the worker reads for itself before it draws, whatever the read that queued it saw.
describe("the picture's source (T036)", { tags: ['database'] }, () => {
  const sourceOf = (teacherUserId: string, enrollmentId: string) =>
    createCertificatePreviewSource(database)({ teacherUserId, enrollmentId }, COMPLETED);

  // D1: the ijazah the package names, never another of the teacher's on the subject.
  it('draws the ijazah the package names, each of two in turn, and none when it names none', async () => {
    const w = await world();
    const warsh = await makeCredential(db, {
      teacherId: w.teacherId,
      subjectId: w.subjectId,
      status: 'approved',
      admin: w.adminId,
    });
    await db.query(`UPDATE teacher_credentials SET holder_name = $2, riwaya = $3 WHERE id = $1`, [
      warsh,
      'عمر بن فاروق',
      'ورش عن نافع',
    ]);
    for (const [named, riwaya] of [
      [w.credentialId, 'حفص عن عاصم'],
      [warsh, 'ورش عن نافع'],
      [null, undefined],
    ] as const) {
      await namePackageIjazah(db, w.packageId, named);
      const source = await sourceOf(w.teacherId, w.enrollmentId);
      expect(source?.certificate.riwaya).toBe(riwaya);
    }
  });

  // Review 3, L3-1: a corrected gender withholds the student's name from the teacher's picture.
  it('draws no name of a student whose gender was corrected after the enrollment', async () => {
    const w = await world();
    expect((await sourceOf(w.teacherId, w.enrollmentId))?.certificate.studentName).not.toBeNull();
    await db.query(`UPDATE users SET gender = 'female' WHERE id = $1`, [w.studentId]);
    expect((await sourceOf(w.teacherId, w.enrollmentId))?.certificate.studentName).toBeNull();
  });

  // D2: the second guard on a picture that holds names.
  it('answers null for another teacher and for an enrollment still running', async () => {
    const [mine, other, running] = [
      await world(),
      await world(),
      await world({ status: 'confirmed' }),
    ];
    expect(await sourceOf(mine.teacherId, mine.enrollmentId)).not.toBeNull();
    expect(await sourceOf(other.teacherId, mine.enrollmentId)).toBeNull();
    expect(await sourceOf(running.teacherId, running.enrollmentId)).toBeNull();
  });
});

describe(
  'previewImage over the database, Redis and the queue (T036)',
  { tags: ['database'] },
  () => {
    it('draws the rows as they are at each look, holds no transaction, and leaves nothing', async () => {
      const { teacherId, studentId, enrollmentId } = await world();
      const input = { enrollmentId, completionDate: COMPLETED };
      expect(read(await service.image(teacherId, input, undefined))).toEqual([
        `drawn for ${STUDENT_NAME}`,
      ]);
      expect(cases.at(-1)).toMatchObject({
        preview: true,
        language: 'ar',
        teacherName: 'عمر بن فاروق',
        riwaya: 'حفص عن عاصم',
        generations: [['رسول الله ﷺ'], ['عمر بن فاروق']],
        completionDate: { gregorian: '١ نوفمبر ٢٠٢٦' },
      });
      // The student renames themselves between two looks: the second shows the new name.
      await db.query(`UPDATE users SET certificate_name = $2 WHERE id = $1`, [
        studentId,
        'مريم المصرية',
      ]);
      expect(read(await service.image(teacherId, input, undefined))).toEqual([
        'drawn for مريم المصرية',
      ]);
      const owner = { teacherUserId: teacherId, enrollmentId };
      expect(await redis.exists(...keysOf(owner, []))).toBe(0);
      const { rows } = await db.query<{ requests: number }>(
        `SELECT count(*)::int AS requests FROM ijazah_requests WHERE enrollment_id = $1`,
        [enrollmentId],
      );
      expect(rows).toEqual([{ requests: 0 }]);
      expect(lines.join('')).not.toContain('مريم');
    });

    it('refuses what the send refuses, and queues nothing', async () => {
      const drawn = cases.length;
      for (const [of, code] of [
        [{ signed: false }, 'no_signature'],
        [{ status: 'confirmed' }, 'not_completed'],
      ] as const) {
        const { teacherId, enrollmentId } = await world(of);
        const image = service.image(
          teacherId,
          { enrollmentId, completionDate: COMPLETED },
          undefined,
        );
        expect((await refusalOf(image)).details).toEqual([{ path: 'enrollmentId', code }]);
      }
      expect(cases).toHaveLength(drawn);
      expect(await queue.getJobCountByTypes('waiting', 'prioritized', 'active', 'delayed')).toBe(0);
    });

    it('answers another teacher’s enrollment as one that never existed', async () => {
      const [mine, theirs] = [await world(), await world()];
      const drawn = cases.length;
      const hidden = await refusalOf(
        service.image(
          mine.teacherId,
          { enrollmentId: theirs.enrollmentId, completionDate: COMPLETED },
          undefined,
        ),
      );
      expect(hidden.code).toBe('NOT_FOUND');
      expect(hidden).toEqual(
        await refusalOf(
          service.image(
            mine.teacherId,
            { enrollmentId: randomUUID(), completionDate: COMPLETED },
            undefined,
          ),
        ),
      );
      expect(cases).toHaveLength(drawn);
    });

    it('runs an issued certificate’s render before a preview queued ahead of it', async () => {
      const { teacherId, enrollmentId } = await world();
      const owner = { teacherUserId: teacherId, enrollmentId };
      ran.length = 0;
      await queue.pause();
      const ask = await previews.ask(owner, COMPLETED);
      const { name, data, options } = previewJobOf(owner);
      await queue.add(name, data, options);
      // The same pair queued again is the one job.
      await queue.add(name, data, options);
      await queue.add(ISSUED, {});
      await queue.resume();
      await expect.poll(() => ran, { timeout: 10_000 }).toEqual([ISSUED, 'preview']);
      await expect.poll(() => previews.outcomeOf(owner, ask)).toMatchObject({ kind: 'drawn' });
      await previews.leave(owner, ask);
    });
  },
);
