// 005:T036 (SRS DEC-141; FR-606; R-API-13; contracts/jobs.md): `render-certificate-preview
// { teacherUserId, enrollmentId }`, the picture a Teacher sees before sending an ijazah request, drawn
// by the worker while `teacher.ijazahRequests.previewImage` waits.
//
// WHAT A DELIVERY DOES. It reads the pair's ask (`platform/redis/certificate-previews.ts`). None, so
// it lapsed or its readers left, or one already drawn: it is skipped, nothing drawn. Otherwise it reads
// the rows as they are, draws through certification's one renderer, and hands the pages to the ask,
// which keeps them only while a read waits and never past its own end. A failure is told to the ask,
// so the reader falls back at once. It then looks again: an ask of another date may have taken the
// place while it drew, and one drawing at a time means this delivery draws that one too.
//
// QUEUED under one fixed id for the pair, with one attempt and no trace left, at a priority: BullMQ
// takes the jobs added with none first, so an issued certificate's render, and every other job, goes
// before a preview.
//
// IDEMPOTENT (R-API-14): a second delivery finds the ask drawn, or gone. It writes to no table and to
// no storage. ⚠️ AUTOMATIC: nothing is sent and nothing is final.
//
// The payload is two ids (R-SEC-2); the date is the ask's. LOGS carry ids and a reason, never a name.
import { z } from 'zod';

import {
  type PreviewSource,
  renderCertificatePreview as drawPreview,
} from '../modules/certification/index.js';
import type { StoragePort } from '../platform/ports/storage/storage.port.js';
import type {
  CertificatePreviews,
  PreviewAsk,
  PreviewOutcome,
  PreviewOwner,
} from '../platform/redis/certificate-previews.js';
import { runTypst, type TypstRunner } from '../platform/typst/run-typst.js';
import { defineJob, type Job } from './job.js';
import { type RenderLog, TypstNotConfigured } from './render-certificate.js';

/** The job's name, the one the waiting read queues it by. */
export const RENDER_CERTIFICATE_PREVIEW = 'render-certificate-preview';

/** Any priority puts a job after those added with none; a lower number would go first among them. */
const AFTER_EVERY_OTHER_JOB = 1;

/** The job for a pair as the queue takes it. */
export function previewJobOf({ teacherUserId, enrollmentId }: PreviewOwner) {
  return {
    name: RENDER_CERTIFICATE_PREVIEW,
    data: { teacherUserId, enrollmentId },
    options: {
      jobId: `preview-${teacherUserId}-${enrollmentId}`,
      priority: AFTER_EVERY_OTHER_JOB,
      // A failure is told to the waiting read at once; a retry would draw for nobody.
      attempts: 1,
      removeOnComplete: true,
      // A failed job held under the fixed id would stop the next look's.
      removeOnFail: true,
    },
  } as const;
}

export interface RenderCertificatePreviewOptions {
  readonly previews: Pick<CertificatePreviews, 'pending' | 'finish'>;
  /** Certification's read of what the certificate would print; null when it no longer may. */
  readonly source: (owner: PreviewOwner, completionDate: string) => Promise<PreviewSource | null>;
  readonly storage: Pick<StoragePort, 'read'>;
  /** `TYPST_BIN`; undefined fails every drawing. */
  readonly typstBin: string | undefined;
  /** The kernel's runner unless a spec hands in a stand-in. */
  readonly run?: TypstRunner;
  readonly log: RenderLog;
}

export function renderCertificatePreview({
  previews,
  source,
  storage,
  typstBin,
  run = runTypst,
  log,
}: RenderCertificatePreviewOptions): Job {
  async function draw(owner: PreviewOwner, completionDate: string): Promise<PreviewOutcome> {
    try {
      const printed = await source(owner, completionDate);
      if (printed === null) {
        log.info({ ...owner, reason: 'not_previewable' }, 'A certificate preview was skipped');
        return { kind: 'failed' };
      }
      if (typstBin === undefined) throw new TypstNotConfigured();
      const { certificate, signatureStorageKey } = printed;
      const signature = await storage.read(signatureStorageKey);
      const pages = await drawPreview({ run, bin: typstBin, certificate, signature });
      return { kind: 'drawn', pages: pages.map((page) => Buffer.from(page).toString('base64')) };
    } catch (error: unknown) {
      log.warn(
        {
          ...owner,
          reason: 'render_failed',
          errorName: error instanceof Error ? error.name : 'unknown',
        },
        'A certificate preview could not be drawn',
      );
      return { kind: 'failed' };
    }
  }

  return defineJob({
    name: RENDER_CERTIFICATE_PREVIEW,
    payload: z.object({ teacherUserId: z.uuid(), enrollmentId: z.uuid() }),
    run: async (owner) => {
      let ask = await previews.pending(owner);
      if (ask === null) {
        log.info({ ...owner, reason: 'no_reader' }, 'A certificate preview was skipped');
        return;
      }
      while (ask !== null) {
        const kept = await previews.finish(ask, await draw(owner, ask.completionDate));
        if (!kept)
          log.info({ ...owner, reason: 'reader_left' }, 'A certificate preview was dropped');
        const next: PreviewAsk | null = await previews.pending(owner);
        ask = next?.token === ask.token ? null : next;
      }
    },
  });
}
