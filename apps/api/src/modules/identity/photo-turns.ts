// T073: the photos route's turns (PR #117's review, round 1, Minor 1; the owner's decision of
// 2026-11-02). Decoding a photo at `PHOTO_MAX_INPUT_PIXELS` holds up to about 551 MB, so the route
// processes at most `atOnce` photos together in a process (`PHOTOS_PROCESSED_AT_ONCE`, one). A
// request that finds no free turn waits in line and is served in the order it came; one still
// waiting after `waitMs` is refused with 429 `RATE_LIMITED` ("try again later") and leaves the
// line, so it never takes a turn later. A turn is given back however the work ends.
//
// T081 (PR #119's review, round 1, Warning 1; the owner's decision of 2026-12-08): the line holds at
// most `waitingMax` requests, each with its whole file in memory; one that finds it full is refused
// with `RATE_LIMITED` at once. The client is answered the same way for both; the log tells them apart,
// and both from an image whose processing timed out (`ImageRefusal`, `imageRefusalFields`).
//
// Beside the controller, not in the kernel: the photos route is the only one that decodes what it
// receives (the documents route stores its PDF as sent). One instance per route, which the process
// builds once; nothing here is per request or per user, and the line holds only requests in flight.
import { DomainError } from '../../platform/errors/domain-error.js';

export interface PhotoTurnsOptions {
  /** The most photos processed together. */
  readonly atOnce: number;
  /** How long a request may wait for its turn before it is refused. */
  readonly waitMs: number;
  /** The most requests that wait; the next is refused at once (T081). */
  readonly waitingMax: number;
}

/** Why an image was refused, as the log names it (T081): never on the wire. */
export type ImageRefusal = 'line_full' | 'waited_too_long' | 'processing_timed_out';

/** A refusal whose `reason` the route logs; the client sees the code and the message only. */
export class ImageRefusedError extends DomainError {
  constructor(
    code: 'RATE_LIMITED' | 'VALIDATION_FAILED',
    message: string,
    readonly reason: ImageRefusal,
    options: { readonly cause?: unknown } = {},
  ) {
    super(code, message, options);
  }
}

/** What a refused image upload's log line carries beside the uploader (T081): codes only. */
export function imageRefusalFields(error: unknown): {
  readonly errorCode: string;
  readonly reason?: ImageRefusal;
} {
  return {
    errorCode: error instanceof DomainError ? error.code : 'unexpected',
    ...(error instanceof ImageRefusedError ? { reason: error.reason } : {}),
  };
}

interface Waiter {
  readonly admit: () => void;
  readonly timer: NodeJS.Timeout;
}

function busy(reason: ImageRefusal): ImageRefusedError {
  return new ImageRefusedError(
    'RATE_LIMITED',
    'Too many photos are being processed. Try again shortly.',
    reason,
  );
}

export class PhotoTurns {
  private running = 0;
  private readonly line: Waiter[] = [];

  constructor(private readonly options: PhotoTurnsOptions) {}

  /** Runs `work` in a turn, after those already waiting; refused if no turn comes within the wait. */
  async take<T>(work: () => Promise<T>): Promise<T> {
    await this.turn();
    try {
      return await work();
    } finally {
      this.giveBack();
    }
  }

  private turn(): Promise<void> {
    if (this.running < this.options.atOnce && this.line.length === 0) {
      this.running += 1;
      return Promise.resolve();
    }
    if (this.line.length >= this.options.waitingMax) return Promise.reject(busy('line_full'));
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        admit: resolve,
        timer: setTimeout(() => {
          const place = this.line.indexOf(waiter);
          if (place !== -1) this.line.splice(place, 1);
          reject(busy('waited_too_long'));
        }, this.options.waitMs),
      };
      this.line.push(waiter);
    });
  }

  /** The turn goes straight to the first in line, so a newcomer cannot pass the waiting. */
  private giveBack(): void {
    const next = this.line.shift();
    if (next === undefined) {
      this.running -= 1;
      return;
    }
    clearTimeout(next.timer);
    next.admit();
  }
}
