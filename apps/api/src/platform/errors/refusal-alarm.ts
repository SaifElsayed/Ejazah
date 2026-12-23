// 002:T221 (the owner's decision 17 of 2026-12-16; ARCHITECTURE §12, «Alerts that matter»): an error
// report for refused webhooks, beside each route's own warn line. Anyone can post a bad webhook, so the
// number of reports is bounded: the first refusal at once, then at most one an hour, with the count
// since the last. The report carries the webhook's kind, the last code and that count; never a body, a
// header or an address. Kept by the process: after a restart the first refusal is reported again.
//
// L5-1, L5-5 (the owner's decision 17 of 2026-12-16, «or the mail stops»; the third deep review,
// 2026-12-23): the same bound on what this server hands to an outside service and the service refuses:
// a mail (its HTTP status, `timeout` or `unreachable`) and a push read as refused in its receipt (its
// code). The adapters note them, whoever sent, so no caller can forget to; never an address, a token, a
// code or a user's id.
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

/** What this server sends through an outside service. */
export type DeliveryKind = 'mail' | 'push';

/** Mails or pushes the provider refused since the last report. */
export class DeliveryRefusedError extends Error {
  readonly delivery: DeliveryKind;
  readonly errorCode: string;
  readonly count: number;

  constructor(delivery: DeliveryKind, errorCode: string, count: number) {
    super(`The ${delivery} provider refused ${String(count)} of them; the last one: ${errorCode}.`);
    this.name = 'DeliveryRefusedError';
    this.delivery = delivery;
    this.errorCode = errorCode;
    this.count = count;
  }
}

/** Where each refusal is noted. */
export interface RefusalNotes {
  note(errorCode: string): void;
}

function refusedError(kind: WebhookKind | DeliveryKind, errorCode: string, count: number): Error {
  return kind === 'mail' || kind === 'push'
    ? new DeliveryRefusedError(kind, errorCode, count)
    : new WebhookRefusedError(kind, errorCode, count);
}

export class RefusalAlarm implements RefusalNotes {
  readonly #kind: WebhookKind | DeliveryKind;
  readonly #report: (error: Error) => void;
  readonly #now: () => Date;
  #count = 0;
  #reportedAt: number | undefined;

  constructor(
    kind: WebhookKind | DeliveryKind,
    options: { readonly report?: (error: Error) => void; readonly now?: () => Date } = {},
  ) {
    this.#kind = kind;
    this.#report = options.report ?? ((error) => reportError(error));
    this.#now = options.now ?? (() => new Date());
  }

  note(errorCode: string): void {
    this.#count += 1;
    const now = this.#now().getTime();
    if (this.#reportedAt !== undefined && now - this.#reportedAt < HOUR_MS) return;
    this.#report(refusedError(this.#kind, errorCode, this.#count));
    this.#reportedAt = now;
    this.#count = 0;
  }
}
