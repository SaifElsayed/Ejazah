// 002:T221 (the owner's decision 17 of 2026-12-16; ARCHITECTURE §12, «Alerts that matter»): an error
// report for refused webhooks, beside each route's own warn line. Anyone can post a bad webhook, so the
// number of reports is bounded: the first refusal at once, then at most one an hour, with the count
// since the last. The report carries the webhook's kind, the last code and that count; never a body, a
// header or an address. Kept by the process: after a restart the first refusal is reported again.
import { reportError } from './reporting.js';

/**
 * 002:T222: how many lessons settled in a row with no video event at all are reported
 * (`sessions/evaluation.service.ts`). An alarm's number (R-MONEY-12's exception), not a setting: it
 * changes no outcome.
 */
export const SILENT_LESSONS = 3;

/** The webhooks an outside service calls. */
export type WebhookKind = 'payment' | 'video';

const HOUR_MS = 3_600_000;

/** Webhook events this server refused since the last report. */
export class WebhookRefusedError extends Error {
  readonly webhook: WebhookKind;
  readonly errorCode: string;
  readonly count: number;

  constructor(webhook: WebhookKind, errorCode: string, count: number) {
    super(`The ${webhook} webhook refused ${String(count)} event(s); the last one: ${errorCode}.`);
    this.name = 'WebhookRefusedError';
    this.webhook = webhook;
    this.errorCode = errorCode;
    this.count = count;
  }
}

/** Where a webhook's route notes each refusal. */
export interface RefusalNotes {
  note(errorCode: string): void;
}

export class RefusalAlarm implements RefusalNotes {
  readonly #webhook: WebhookKind;
  readonly #report: (error: Error) => void;
  readonly #now: () => Date;
  #count = 0;
  #reportedAt: number | undefined;

  constructor(
    webhook: WebhookKind,
    options: { readonly report?: (error: Error) => void; readonly now?: () => Date } = {},
  ) {
    this.#webhook = webhook;
    this.#report = options.report ?? ((error) => reportError(error));
    this.#now = options.now ?? (() => new Date());
  }

  note(errorCode: string): void {
    this.#count += 1;
    const now = this.#now().getTime();
    if (this.#reportedAt !== undefined && now - this.#reportedAt < HOUR_MS) return;
    this.#report(new WebhookRefusedError(this.#webhook, errorCode, this.#count));
    this.#reportedAt = now;
    this.#count = 0;
  }
}
