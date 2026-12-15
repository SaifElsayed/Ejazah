// 005:T036 (SRS DEC-141; FR-603, FR-IJAZAH-15 as amended; the owner's approval of 2026-12-15, option
// A): `teacher.ijazahRequests.previewImage`, the certificate the request would issue, as the real
// picture. The worker alone draws it (R-API-13, FR-606), so this read waits for it.
//
// IN ORDER. The request's own checks run and their transaction ends (`checkPreview`); only then is
// anything asked of Redis or queued, so no transaction and no lock is open while the read waits. Then
// the ask (`platform/redis/certificate-previews.ts`: one drawing at a time for a teacher and an
// enrollment, a second read of the same date joining it), the job queued, and the wait.
//
// THE JOB IS QUEUED AGAIN AT EACH LOOK while there is no outcome. It has one fixed id, so an add does
// nothing while one is held; and an add that fell in the moment a finished job let go of the id, or
// after a worker died on it, is made good by the next.
//
// NO PICTURE IS NO ERROR: the time ended, Redis or the queue failed, the drawing failed, another date
// took the place, the phone left, or too many reads wait. Each answers `pages: null` with one line by
// ids and a reason (R-SEC-2), and the phone shows the text with «إرسال» enabled. A refusal of the
// checks is the send's own refusal, raised as it is.
//
// ⚠️ AUTOMATIC: the last read to leave removes the ask and its picture from Redis; nothing is written
// anywhere else.
import type {
  IjazahRequestsPreviewImageOutput,
  IjazahRequestsPreviewInput,
} from '@ijazah/contracts';

import {
  type CertificatePreviews,
  PREVIEW_POLL_MS,
  PREVIEW_WAIT_MS,
  PREVIEW_WAITING_MAX,
  type PreviewAsk,
  type PreviewOwner,
} from '../../platform/redis/certificate-previews.js';
import type { IjazahRequestLog, IjazahRequestService } from './ijazah-request.service.js';

/** `render-certificate-preview` for the pair, ids only, under one fixed id (`main.ts` binds it). */
export interface PreviewQueue {
  enqueue(owner: PreviewOwner): Promise<void>;
}

export interface CertificatePreviewDependencies {
  readonly requests: Pick<IjazahRequestService, 'checkPreview'>;
  readonly previews: CertificatePreviews;
  readonly queue: PreviewQueue;
  readonly log: IjazahRequestLog;
}

/** Why a read has no picture, as its line says it. */
type NoPicture = 'timeout' | 'reader_left' | 'replaced' | 'not_drawn' | 'unreachable';
type Collected =
  { readonly pages: readonly string[] } | { readonly none: NoPicture; readonly errorName?: string };

export class CertificatePreviewService {
  readonly #dependencies: CertificatePreviewDependencies;
  /** The reads of this process waiting now. */
  #waiting = 0;

  constructor(dependencies: CertificatePreviewDependencies) {
    this.#dependencies = dependencies;
  }

  async image(
    teacherUserId: string,
    input: IjazahRequestsPreviewInput,
    signal: AbortSignal | undefined,
  ): Promise<IjazahRequestsPreviewImageOutput> {
    const { requests, log } = this.#dependencies;
    await requests.checkPreview(teacherUserId, input);
    const owner = { teacherUserId, enrollmentId: input.enrollmentId };
    if (this.#waiting >= PREVIEW_WAITING_MAX) {
      log.warn({ ...owner, reason: 'too_many_waiting' }, 'A certificate preview was not drawn');
      return { pages: null };
    }
    this.#waiting += 1;
    try {
      const collected = await this.#wait(owner, input.completionDate, signal);
      if ('pages' in collected) return { pages: [...collected.pages] };
      const { none: reason, ...rest } = collected;
      log.warn({ ...owner, reason, ...rest }, 'A certificate preview was not drawn');
      return { pages: null };
    } finally {
      this.#waiting -= 1;
    }
  }

  /** The drawing's outcome, or why there is none, within `PREVIEW_WAIT_MS` whatever hangs. */
  async #wait(
    owner: PreviewOwner,
    completionDate: string,
    signal: AbortSignal | undefined,
  ): Promise<Collected> {
    const { previews, queue } = this.#dependencies;
    let over = false;
    let asked: PreviewAsk | undefined;
    /** Leaves the ask once, whichever ends first: the wait or the collecting. */
    const leave = async (): Promise<void> => {
      const ask = asked;
      asked = undefined;
      if (ask === undefined) return;
      try {
        await previews.leave(owner, ask);
      } catch {
        // Redis lets every key lapse at the ask's end.
      }
    };
    const collect = async (): Promise<Collected> => {
      const ask = await previews.ask(owner, completionDate);
      asked = ask;
      while (!over) {
        const outcome = await previews.outcomeOf(owner, ask);
        if (outcome?.kind === 'drawn') return { pages: outcome.pages };
        if (outcome?.kind === 'failed') return { none: 'not_drawn' };
        if (outcome?.kind === 'replaced') return { none: 'replaced' };
        await queue.enqueue(owner);
        await new Promise((resolve) => setTimeout(resolve, PREVIEW_POLL_MS));
      }
      return { none: 'timeout' };
    };
    let end: (reason: NoPicture) => void = () => undefined;
    const ended = new Promise<Collected>((resolve) => {
      end = (none) => resolve({ none });
    });
    const left = (): void => end('reader_left');
    const timer = setTimeout(() => end('timeout'), PREVIEW_WAIT_MS);
    if (signal?.aborted === true) left();
    signal?.addEventListener('abort', left, { once: true });
    const collecting = collect()
      .catch((error: unknown): Collected => ({
        none: 'unreachable',
        errorName: error instanceof Error ? error.name : 'unknown',
      }))
      // An ask answered after the wait had ended is left here.
      .finally(() => (over ? leave() : undefined));
    try {
      const collected = await Promise.race([collecting, ended]);
      if ('pages' in collected) await leave();
      return collected;
    } finally {
      over = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', left);
      void leave();
    }
  }
}
