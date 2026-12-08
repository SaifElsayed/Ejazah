// T088 of specs/004-sessions (SRS FR-SESS-13 as amended, DEC-129): an administrator opens a chat file only
// inside an open matter of its own enrollment. `disputes.chatFileLink` and `reports.chatFileLink` over the
// real services, the real `createDisputeChat()` and Postgres, in both directions: the matter a
// men's enrollment's and the other message a women's, and the reverse.
//
//   - the matter's own file opens, the link naming that file's key;
//   - another enrollment's message, asked inside an open matter of this one: NOT_FOUND;
//   - the matter closed: CONFLICT not_open, for its own file;
//   - a message of text alone, and one whose file the retention purge removed: NOT_FOUND.
//
// Not a registration of `registered-attacks.ts`, which holds the user surface: the two are the
// administrator kind's, whose refusals of other callers are their routers' specs'. The rows are
// written on one transaction and rolled back; the storage port is a recorder.
//
// Observed red first, over a `chatFileLink` with no check of the message (the other enrollment's, the
// text alone and the purged one opened) and services with no check of the matter (the closed ones).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import { createDisputeChat } from '../../apps/api/src/modules/chat/index.js';
import { createReportChat } from '../../apps/api/src/modules/moderation/index.js';
import { createDisputeMatterReads } from '../../apps/api/src/modules/sessions/index.js';
import type { Database, Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import {
  SettingError,
  type SettingsReader,
} from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  closeDatabase,
  type Gender,
  openSpecDatabase,
  rolledBack,
  worldOn,
} from '../db-integrity/report-world.js';

const SETTINGS: Readonly<Record<string, unknown>> = {
  document_link_ttl_seconds: 300,
  slot_release_buffer_weeks: 1,
  chat_page_size: 50,
};
const settings: SettingsReader = {
  async read(key, schema) {
    if (!Object.hasOwn(SETTINGS, key)) throw new SettingError(key, 'missing');
    return schema.parse(SETTINGS[key]);
  },
};
const log = { info: () => undefined };
const ADMIN = '0199d0a0-0000-7000-8000-0000000000a1';
const SENT_AT = new Date('2026-12-01T09:00:00Z');

let database: Database;

beforeAll(() => {
  database = openSpecDatabase();
});

afterAll(async () => {
  if (database !== undefined) await closeDatabase(database);
});

/** Every key a link was signed for. */
const signed: string[] = [];
const enrollments = createEnrollmentSide({ settings });
const chat = createDisputeChat({
  enrollments,
  settings,
  storage: {
    temporaryLink: async (key) => {
      signed.push(key);
      return `https://storage.invalid/${key}`;
    },
  },
});
const disputes = createDisputeMatterReads({
  enrollments,
  heldFiles: { heldFilesOf: async () => [], heldFileLink: async () => null },
  chat,
  log,
});
const reports = createReportChat({ chat });

/** A pair of `gender` with a file, a text and a purged file in its chat. */
async function chatOf(tx: Transaction, gender: Gender) {
  const pair = await worldOn(tx).pair(gender);
  const base = { enrollmentId: pair.enrollmentId, senderUserId: pair.studentId, sentAt: SENT_AT };
  const key = `chat/${pair.enrollmentId}.pdf`;
  const insert = (data: object) =>
    tx.chatMessage.create({ data: { ...base, ...data }, select: { id: true } });
  const file = await insert({
    attachmentKey: key,
    attachmentFilename: 'ورد.pdf',
    attachmentMime: 'application/pdf',
  });
  const text = await insert({ body: 'السلام عليكم' });
  const purged = await insert({ purgedAt: new Date('2026-12-05T09:00:00Z') });
  return { ...pair, key, fileId: file.id, textId: text.id, purgedId: purged.id };
}

type Chat = Awaited<ReturnType<typeof chatOf>>;

/** The two matters, opened on an enrollment, asked for one message's file, and closed. */
const matters = {
  'disputes.chatFileLink': async (tx: Transaction, { enrollmentId }: Chat) => {
    const { id } = await tx.dispute.create({
      data: { enrollmentId, kind: 'compensation_case', reason: 'teacher_ended', status: 'open' },
      select: { id: true },
    });
    return {
      link: (messageId: string) => disputes.chatFileLink(tx, ADMIN, { disputeId: id, messageId }),
      close: async () => {
        await tx.dispute.update({
          where: { id },
          data: {
            status: 'dismissed',
            resolutionNotes: 'قرار',
            resolvedByAdminId: await worldOn(tx).admin(),
            resolvedAt: new Date('2026-12-08T09:00:00Z'),
          },
        });
      },
    };
  },
  'reports.chatFileLink': async (tx: Transaction, { enrollmentId, studentId, teacherId }: Chat) => {
    const { id } = await tx.userReport.create({
      data: {
        context: 'chat',
        enrollmentId,
        reporterUserId: studentId,
        reportedUserId: teacherId,
        reason: 'سبب',
        status: 'open',
      },
      select: { id: true },
    });
    return {
      link: (messageId: string) =>
        reports.chatFileLink(tx, ADMIN, { reportId: id, enrollmentId, messageId }, log),
      close: async () => {
        await tx.userReport.update({
          where: { id },
          data: {
            status: 'dismissed',
            resolutionNotes: 'قرار',
            resolvedByAdminId: await worldOn(tx).admin(),
            resolvedAt: new Date('2026-12-08T09:00:00Z'),
          },
        });
      },
    };
  },
} as const;

async function refusalOf(work: Promise<unknown>): Promise<{ code: string; cause?: string }> {
  const thrown: unknown = await work.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError))
    throw new Error(`expected a refusal, got ${String(thrown)}`);
  const cause = thrown.details?.find(({ path }) => path === 'cause')?.code;
  return cause === undefined ? { code: thrown.code } : { code: thrown.code, cause };
}

describe.each(Object.keys(matters) as (keyof typeof matters)[])('%s', (path) => {
  describe.each([
    ['male', 'female'],
    ['female', 'male'],
  ] as const)('a matter of a %s pair, another chat of a %s pair', (own, other) => {
    const probe = (
      work: (world: {
        mine: Chat;
        theirs: Chat;
        link(messageId: string): Promise<unknown>;
        close(): Promise<void>;
      }) => Promise<void>,
    ) =>
      rolledBack(database, async (tx) => {
        const mine = await chatOf(tx, own);
        const theirs = await chatOf(tx, other);
        const matter = await matters[path](tx, mine);
        signed.length = 0;
        await work({ mine, theirs, ...matter });
      });

    it('opens the matter’s own file, the enrollment named for the audit', () =>
      probe(async ({ mine, link }) => {
        expect(await link(mine.fileId)).toMatchObject({
          enrollmentId: mine.enrollmentId,
          link: { url: `https://storage.invalid/${mine.key}` },
        });
      }));

    it('another enrollment’s file: NOT_FOUND, nothing signed', () =>
      probe(async ({ theirs, link }) => {
        expect(await refusalOf(link(theirs.fileId))).toEqual({ code: 'NOT_FOUND' });
        expect(signed).toEqual([]);
      }));

    it('the matter closed: CONFLICT not_open for its own file, nothing signed', () =>
      probe(async ({ mine, link, close }) => {
        await close();
        expect(await refusalOf(link(mine.fileId))).toEqual({
          code: 'CONFLICT',
          cause: 'not_open',
        });
        expect(signed).toEqual([]);
      }));

    it('a message of text alone: NOT_FOUND, nothing signed', () =>
      probe(async ({ mine, link }) => {
        expect(await refusalOf(link(mine.textId))).toEqual({ code: 'NOT_FOUND' });
        expect(signed).toEqual([]);
      }));

    it('a file the retention purge removed: NOT_FOUND, nothing signed', () =>
      probe(async ({ mine, link }) => {
        expect(await refusalOf(link(mine.purgedId))).toEqual({ code: 'NOT_FOUND' });
        expect(signed).toEqual([]);
      }));
  });
});
