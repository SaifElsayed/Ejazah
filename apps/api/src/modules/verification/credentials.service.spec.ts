// T054 — the teacher's credentials after approval (FR-153, FR-PROFILE-11, FR-ISNAD-5;
// app-surface.md "`teacher.credentials`").
//
// An approved teacher adds a subject by its ijazah PDF; the credential waits for review, and a
// subject that already has an approved or a waiting credential is refused. The list answers every
// credential with its subject, its status and its dates; the chain and the transcription an
// administrator wrote are answered on an approved credential only, the reviewer's reason while it
// waits on a document or after a rejection. A credential waiting on a document takes a new PDF and
// waits for review again; a link to the PDF is minted for its owner only. Over the stores in memory
// (`__fixtures__/stores.ts`) and a recorded link minting (`verification.service.ts`, T024).
import { beforeEach, describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { DocumentViewer } from './verification.service.js';
import { CredentialsService } from './credentials.service.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  LAUNCH_SUBJECT,
  MemoryStores,
  RIWAYAT,
  SUBJECTS,
  UNLISTED_RIWAYA,
} from './__fixtures__/stores.js';

const TEACHER = '0199d0a0-0000-7000-8000-00000000000a';
const OTHER = '0199d0a0-0000-7000-8000-00000000000b';
const NOW = new Date('2026-10-21T09:00:00Z');
const REVIEWED = new Date('2026-10-22T10:15:00Z');

const [quran] = SUBJECTS;
const [qalun, warsh, hafs] = RIWAYAT;

/** 002:T209: `teacher_ijazahs_max` as given, the only setting the service reads. */
function capOf(max: number): SettingsReader {
  return {
    read: async (key, schema) => {
      if (key !== 'teacher_ijazahs_max') throw new Error(`no setting ${key} in this spec`);
      return schema.parse(max);
    },
  };
}

let links: ConstructorParameters<typeof CredentialsService>[0]['links'];

function serviceWithCap(max: number): CredentialsService {
  return new CredentialsService({ stores, links, settings: capOf(max), now: () => NOW });
}

let stores: MemoryStores;
let minted: { documentId: string; viewer: DocumentViewer }[];
let service: CredentialsService;

beforeEach(() => {
  stores = new MemoryStores();
  minted = [];
  links = {
    documentLinkFor: async (_tx: Transaction, documentId: string, viewer: DocumentViewer) => {
      minted.push({ documentId, viewer });
      return { url: `https://storage.invalid/${documentId}`, expiresAt: '2026-10-21T09:05:00Z' };
    },
  };
  service = serviceWithCap(10);
});

const refused = (code: string) => expect.objectContaining({ code });

async function added(riwayaId: string = hafs.id, userId = TEACHER) {
  const documentId = stores.upload(userId);
  const { credentialId } = await service.add(userId, { riwayaId, documentId });
  return { credentialId, documentId };
}

// 002:T209 (rule d; SRS DEC-131, FR-153 as amended): an ijazah is added by its riwaya from the
// seeded list and one PDF, on the launch subject (Q-A1 (a)); several in the same riwaya are taken, up
// to `teacher_ijazahs_max` held (pending, waiting on a document or approved), the account's lock
// first so two adds cannot both pass the cap; one more is refused `CONFLICT` `ijazahs_cap`.
describe('add (FR-153, FR-PROFILE-11; 002:T209)', () => {
  it('writes a pending credential of the riwaya on the launch subject, not sent with an application', async () => {
    const { credentialId, documentId } = await added();
    expect(stores.credentialsFor(TEACHER)).toEqual([
      expect.objectContaining({
        id: credentialId,
        subjectId: LAUNCH_SUBJECT.id,
        riwayaId: hafs.id,
        documentId,
        status: 'pending',
        submittedWithApplication: false,
        createdAt: NOW,
      }),
    ]);
    expect(stores.journal.slice(0, 1)).toEqual([`lock-account:${TEACHER}`]);
  });

  it('takes a second ijazah in the same riwaya while the first waits or is approved', async () => {
    const { credentialId } = await added(hafs.id);
    await expect(added(hafs.id)).resolves.toMatchObject({ credentialId: expect.any(String) });
    stores.review(credentialId, {
      status: 'approved',
      at: REVIEWED,
      holderName: 'سارة عادل',
      riwaya: 'حفص عن عاصم',
      tariq: null,
      chain: [{ position: 1, names: ['النبي ﷺ'] }],
    });
    await expect(added(hafs.id)).resolves.toMatchObject({ credentialId: expect.any(String) });
    expect(stores.credentialsFor(TEACHER)).toHaveLength(3);
  });

  it('refuses the ijazah past the cap CONFLICT ijazahs_cap, writing nothing; a rejected one does not count', async () => {
    service = serviceWithCap(2);
    const { credentialId } = await added(hafs.id);
    await added(warsh.id);
    const writes = stores.writes.length;
    await expect(added(hafs.id)).rejects.toEqual(
      expect.objectContaining({
        code: 'CONFLICT',
        details: [{ path: 'riwayaId', code: 'ijazahs_cap' }],
      }),
    );
    expect(stores.writes).toHaveLength(writes);
    stores.review(credentialId, { status: 'rejected', reason: 'غير مقروء', at: REVIEWED });
    await expect(added(hafs.id)).resolves.toMatchObject({ credentialId: expect.any(String) });
  });

  it('refuses a riwaya missing or not on the list VALIDATION_FAILED, and another person’s document DOCUMENT_NOT_OWNED', async () => {
    await expect(
      service.add(TEACHER, { subjectId: quran.id, documentId: stores.upload(TEACHER) }),
    ).rejects.toEqual(
      expect.objectContaining({ details: [{ path: 'riwayaId', code: 'required' }] }),
    );
    await expect(
      service.add(TEACHER, { riwayaId: UNLISTED_RIWAYA, documentId: stores.upload(TEACHER) }),
    ).rejects.toEqual(
      expect.objectContaining({ details: [{ path: 'riwayaId', code: 'unknown' }] }),
    );
    await expect(
      service.add(TEACHER, { riwayaId: hafs.id, documentId: stores.upload(OTHER) }),
    ).rejects.toEqual(refused('DOCUMENT_NOT_OWNED'));
    expect(stores.writes).toEqual([]);
  });
});

// 002:T209: the seeded list and the cap the add action hides at, read at the request.
describe('riwayat (002:T209)', () => {
  it('answers the list in its order and the cap', async () => {
    service = serviceWithCap(10);
    await expect(service.riwayat()).resolves.toEqual({
      riwayat: RIWAYAT.map((riwaya) => ({ ...riwaya })),
      ijazahsMax: 10,
    });
  });
});

describe('list (FR-153, FR-ISNAD-5)', () => {
  it('answers each credential with its subject and dates; the chain on an approved one only', async () => {
    const approved = await added(hafs.id);
    stores.review(approved.credentialId, {
      status: 'approved',
      at: REVIEWED,
      holderName: 'سارة عادل',
      riwaya: 'حفص عن عاصم',
      tariq: 'الشاطبية',
      chain: [
        { position: 1, names: ['النبي ﷺ'] },
        { position: 2, names: ['جبريل', 'عثمان بن عفان'] },
      ],
    });
    const pending = await added(qalun.id);

    await expect(service.list(TEACHER)).resolves.toEqual([
      {
        credentialId: approved.credentialId,
        subject: LAUNCH_SUBJECT,
        listedRiwaya: { id: hafs.id, nameAr: hafs.nameAr, nameEn: hafs.nameEn },
        status: 'approved',
        submittedAt: '2026-10-21T09:00:00.000Z',
        reviewedAt: '2026-10-22T10:15:00.000Z',
        holderName: 'سارة عادل',
        riwaya: 'حفص عن عاصم',
        tariq: 'الشاطبية',
        chain: [
          { position: 1, names: ['النبي ﷺ'] },
          { position: 2, names: ['جبريل', 'عثمان بن عفان'] },
        ],
        document: { sizeBytes: 2048 },
      },
      {
        credentialId: pending.credentialId,
        subject: LAUNCH_SUBJECT,
        listedRiwaya: { id: qalun.id, nameAr: qalun.nameAr, nameEn: qalun.nameEn },
        status: 'pending',
        submittedAt: '2026-10-21T09:00:00.000Z',
        document: { sizeBytes: 2048 },
      },
    ]);
  });

  it('answers the reviewer’s reason while waiting on a document and after a rejection, never the chain', async () => {
    const waiting = await added(hafs.id);
    stores.review(waiting.credentialId, {
      status: 'needs_document',
      reason: 'الملف غير واضح',
      at: REVIEWED,
    });
    const rejected = await added(warsh.id);
    stores.review(rejected.credentialId, {
      status: 'rejected',
      reason: 'لا تطابق الاسم',
      at: REVIEWED,
    });

    const list = await service.list(TEACHER);
    expect(list.map(({ status, note, chain }) => ({ status, note, chain }))).toEqual([
      { status: 'needs_document', note: 'الملف غير واضح', chain: undefined },
      { status: 'rejected', note: 'لا تطابق الاسم', chain: undefined },
    ]);
  });

  it('answers no size for a document uploaded before sizes were recorded, and nothing of another teacher', async () => {
    const documentId = stores.upload(TEACHER, null);
    await service.add(TEACHER, { riwayaId: hafs.id, documentId });
    await added(warsh.id, OTHER);
    const list = await service.list(TEACHER);
    expect(list).toHaveLength(1);
    expect(list[0]?.document).toEqual({});
  });
});

describe('replaceDocument (FR-153)', () => {
  it('takes a new PDF for a credential waiting on one, which waits for review again', async () => {
    const { credentialId } = await added();
    stores.review(credentialId, {
      status: 'needs_document',
      reason: 'الملف غير واضح',
      at: REVIEWED,
    });
    const documentId = stores.upload(TEACHER);
    await service.replaceDocument(TEACHER, { credentialId, documentId });
    expect(stores.credentialsFor(TEACHER)[0]).toMatchObject({ documentId, status: 'pending' });
  });

  it('refuses a credential waiting on nothing with CONFLICT', async () => {
    const { credentialId } = await added();
    await expect(
      service.replaceDocument(TEACHER, { credentialId, documentId: stores.upload(TEACHER) }),
    ).rejects.toEqual(refused('CONFLICT'));
  });

  it('refuses another teacher’s credential (NOT_FOUND) and another person’s document (DOCUMENT_NOT_OWNED)', async () => {
    const others = await added(hafs.id, OTHER);
    stores.review(others.credentialId, {
      status: 'needs_document',
      reason: 'ملف آخر',
      at: REVIEWED,
    });
    await expect(
      service.replaceDocument(TEACHER, {
        credentialId: others.credentialId,
        documentId: stores.upload(TEACHER),
      }),
    ).rejects.toEqual(refused('NOT_FOUND'));

    const { credentialId } = await added();
    stores.review(credentialId, { status: 'needs_document', reason: 'ملف آخر', at: REVIEWED });
    await expect(
      service.replaceDocument(TEACHER, { credentialId, documentId: stores.upload(OTHER) }),
    ).rejects.toEqual(refused('DOCUMENT_NOT_OWNED'));
    expect(stores.writes).not.toContain('credential.replaceDocument');
  });
});

describe('documentLink (NFR-SEC-3)', () => {
  it('mints a link to the owner’s own PDF, as its owner', async () => {
    const { credentialId, documentId } = await added();
    await expect(service.documentLink(TEACHER, { credentialId })).resolves.toEqual({
      url: `https://storage.invalid/${documentId}`,
      expiresAt: '2026-10-21T09:05:00Z',
    });
    expect(minted).toEqual([{ documentId, viewer: { kind: 'user', userId: TEACHER } }]);
  });

  it('refuses another teacher’s credential with NOT_FOUND, minting nothing', async () => {
    const { credentialId } = await added(hafs.id, OTHER);
    await expect(service.documentLink(TEACHER, { credentialId })).rejects.toEqual(
      refused('NOT_FOUND'),
    );
    expect(minted).toEqual([]);
  });
});
