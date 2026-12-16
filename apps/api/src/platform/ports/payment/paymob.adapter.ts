// T056 (FR-371, R-221): Paymob behind the payment port, selected by `PAYMENT_GATEWAY=paymob`. Built
// from Paymob's developer documentation (developers.paymob.com, 2026-11-04) and tried on its test
// account; what the test account does not offer is settled at contracting (OPEN-11).
//
// CHECKOUT. One intention per order (`POST /v1/intention/`, "Create Intention"), authorised by the
// secret key as `Authorization: Token <key>`: the gross on the card integration, the order's
// lifetime in whole seconds (`expiration`) and the webhook's address (`notification_url`). Paymob
// requires `billing_data`; the port carries nothing of the student (no data leaves for a third party
// that the checkout does not need). The email is the platform's own address (`SUPPORT_EMAIL`, as
// `billingEmail`), never the student's, as Paymob refuses "NA" there (its test account,
// 2026-11-04); the name and phone are Paymob's "NA". The order's id is Paymob's
// `intention_order_id`, the id its callbacks name under `obj.order.id`; the hosted page is the
// Unified Checkout under the public key and the intention's client secret, an address that carries a
// payment token and is stored encrypted only (R-DB-8). The expiry answered is the latest expiry's
// whole second, never after it (FR-355): Paymob counts its lifetime from when the request arrives,
// so its own expiry falls at most the request's travel after that, inside the hold's grace (ADR 0010
// D4). With a recipient named, the teacher's share the payee carries is split to the teacher's
// account (`split_amounts`, Paymob's "Split Features Implementation") on the auth integration; the
// rest of the gross stays with the platform's merchant account (T104, ADR 0025 D1). The share is
// computed by `packages/money` before the port, never here.
//
// THE CALLBACK. Paymob signs a processed callback ("HMAC Transaction Callback") with HMAC-SHA512 under
// the HMAC secret over twenty fields of the transaction, concatenated in a documented order, and
// appends the digest to the callback's query as `hmac`; the body is JSON. Only those twenty fields
// are trusted: the mapping reads nothing else, so a field outside the signature cannot steer it. The
// digests are compared in constant time. Every refusal is `EventSignatureError` (no or a wrong hmac,
// or a body from which the message cannot be built) or `MalformedEventError` (signed, but a state
// the port does not record), and neither carries the body or the digest (R-SEC-2). A signed pending
// or authorise-only transaction is `NonFinalEventError`: Paymob sends the final state in a callback
// of its own, so the webhook acknowledges it and records nothing (the owner's decision of
// 2026-11-04). The callback
// carries no fee and no net (`merchant_commission` is null on the documented sample), so a paid event
// reports neither: they are never computed here (R-MONEY-5). A transaction's id and the state read
// from it form the provider event id, so a callback Paymob sends again is a replay (R-MONEY-8).
//
// THE TOKEN CALLBACK (006:T013; R-510, FR-713, FR-719, SC-707; "HMAC for Card Tokens", read for
// B-P3 in `track2\b-p3\paymob-docs.md` §1). A card the customer chose to save on Paymob's page
// arrives as a callback of `type` `TOKEN`, signed with HMAC-SHA512 under the same secret over eight
// fields of `obj` in their documented order, the digest in the query's `hmac` as above. It is off,
// refused as a body this port does not record before anything of it is read, while no saved-card
// integration is set (`savedCardIntegrationId`). On, the digest is compared in constant time and
// only the eight fields are read: the order (`order_id`, our order's gateway id), the token, the last
// four digits of `masked_pan` and the brand (`card_subtype`); the holder's name and the expiry the
// body also carries are never read, so no event, log or row can hold them. The provider event id is
// `paymob:<obj.id>:token`, so a token callback sent again is a replay. Refusals are the transaction
// callback's: neither carries the body, the token or the digest. The message has no separators and
// three read boundaries stay open (`id` | `masked_pan`, `masked_pan` | `merchant_id`, `merchant_id` |
// `order_id`): a digit moved across one changes the last four digits or names another order id, but
// only in a body Paymob itself signed; the payments module writes a card only for an order that
// carries the student's consent to save it, on a programme not closed (T013).
//
// THE AUTOMATIC CHARGE (006:T014; R-509, FR-714; SRS DEC-113 (2), Q-2 (a) amended; "Pay with Saved
// Card (MIT)", `paymob-docs.md` row 4). Two steps, never retried. Off (`charge_off`, nothing sent)
// unless both the Moto integration and the API key are set (lane b's Q-b1 (a): a payment left with no
// answer must be one the inquiry can ask about); in live mode a charge naming no payee is refused (`no_payee`,
// nothing sent), as a checkout is. Step 1: an intention on the Moto integration for the gross, with
// the split as a checkout's and the platform's payment id as `special_reference`; its
// `intention_order_id` is the order the callbacks name, and `payment_keys[0].key` the payment token.
// An intention with no readable answer charged nothing: `order_unanswered`. The order's id is then
// handed to the caller, which records it; only once it answers that it did is step 2 sent:
// `api/acceptance/payments/pay` with the card token as a `TOKEN` source, once. Its synchronous answer
// is not documented and nothing of it is read: the result is the signed callback's (matched by its
// signed `order.id`) or the inquiry's. The card token is sent in that request alone, and reaches no
// log, no error and no answer (SC-707). UNVERIFIED (closed-test checklist): the pay request's
// authorisation (the secret key is sent, as the intention's), and the Moto split's
// `split_payment_methods` (the auth integration's, as a checkout's).
//
// THE INQUIRY (006:T014; SRS DEC-110, DEC-113 (1); Q-10 (a) adjusted, Q-11 (a); "Transaction
// Inquiry", `paymob-docs.md` row 6). Off (`no_answer`, nothing sent) while no API key is set. An auth
// token is made from the API key, then the order is asked by its order id; the answer is the order's
// last transaction, read only when it is final and the order's own on this adapter's integrations:
// paid as the paid event its callback carries (the same provider event id, so whichever is recorded
// first makes the other a replay), failed with its decline kind from Visa's categories
// (`declineKindOf`: soft only for Category 2, anything else, unknown or absent hard). Anything else
// (pending, a refund or a void, an authorisation alone, another order, an unreadable answer, no
// answer at all) is `no_answer`. Paymob's answer for an order with no transaction is not documented,
// so it is never read as «none»: this adapter does not answer `none` (closed-test checklist).
//
// NOT OFFERED (OPEN-11): no documented call cancels an unpaid intention, so `cancelCheckout` answers
// `unsupported` (ADR 0010 D6, FR-BOOK-12 then waits for the order's expiry). A teacher's onboarding
// is Paymob's partner onboarding ("Register Merchant" with a phone, an email and documents, under a
// partner key), which the port's payout details do not carry; it is settled at contracting, so both
// recipient operations refuse.
//
// Every request has a timeout and is aborted when it passes (R-API rules: no outbound call without
// one). A refusal by the gateway carries its status alone, never its answer or the key.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { piasters, type Piasters } from '@ijazah/money';
import { addSeconds, unixSeconds } from '@ijazah/time';
import { z } from 'zod';
import {
  ChargeRefusedError,
  EventSignatureError,
  MalformedEventError,
  NonFinalEventError,
  chargedMinorOf,
  type CancelOutcome,
  type ChargedMinor,
  type Checkout,
  type CheckoutPayee,
  type DeclineKind,
  type GatewayEvent,
  type OrderInquiry,
  type PaymentPort,
  type PayoutDetails,
  type RecipientStatus,
  type SavedCardCharge,
} from './payment.port.js';

/**
 * 006:T014 (SRS DEC-113; Q-10 (a) adjusted, the owner, 2026-11-24): the issuer's answers that may be
 * retried, Visa's Category 2, «issuer cannot approve at this time» (Visa's rules for retrying
 * declined transactions). Every other code, Category 1 (never approve), Category 3 (not with these
 * details, 54 expired among them), Category 4 (generic) and any unknown one, is hard: no retry ever
 * reaches a card the issuer will not approve. The list matches Visa's Category 2 as Adyen's «Visa
 * integrity fees» page gives it (docs.adyen.com/development-resources/raw-acquirer-responses/
 * visa-integrity-fees, last modified 2026-11-23; checked by B-P3's review session on 2026-11-24);
 * the closed-test checklist checks it against Visa's own publication.
 */
const SOFT_DECLINE_CODES: ReadonlySet<string> = new Set([
  '03', // invalid merchant
  '19', // re-enter transaction
  '51', // insufficient funds, or over the credit limit
  '59', // suspected fraud
  '61', // exceeds the approval amount limit
  '62', // restricted card
  '65', // exceeds the withdrawal frequency limit
  '75', // allowable number of PIN tries exceeded
  '78', // blocked, first used
  '86', // cannot verify PIN
  '91', // issuer or switch inoperative
  '93', // transaction cannot be completed, violation of law
  '96', // system malfunction
  'N3', // cash service not available
  'N4', // cash request exceeds the issuer's or approved limit
]);

/** 006:T014: an issuer's response code as soft or hard (above); absent or unknown is hard. */
export function declineKindOf(code: string | undefined): DeclineKind {
  return code !== undefined && SOFT_DECLINE_CODES.has(code) ? 'soft' : 'hard';
}

/** Egypt's API host (Paymob's regional base URL; test and live share it, the keys decide the mode). */
const API_ORIGIN = 'https://accept.paymob.com';
const INTENTION_PATH = '/v1/intention/';
/** Egypt's Unified Checkout host. */
const CHECKOUT_ORIGIN = 'https://eg.checkout.paymob.com';

/** How long a request to Paymob waits before it is aborted. */
const DEFAULT_TIMEOUT_MS = 10_000;

/** What the student buys, as the intention's item and the split's description name it. */
const ITEM_NAME = 'Package';
/** Paymob's word for a billing field the platform does not send. */
const NOT_GIVEN = 'NA';

const ONE_SECOND = 1;

/** Why a request to Paymob did not answer an order: its HTTP status, or what kept it from one. */
export type GatewayRequestStatus = number | 'timeout' | 'unreachable' | 'unreadable';

/** Paymob did not create what was asked. Carries the status alone (R-SEC-2). */
export class GatewayRequestError extends Error {
  constructor(
    readonly status: GatewayRequestStatus,
    options?: ErrorOptions,
  ) {
    super(`The payment gateway did not complete the request: ${String(status)}.`, options);
    this.name = 'GatewayRequestError';
  }
}

/** The documented order of the processed callback's HMAC fields, as paths into `obj`. */
const HMAC_FIELDS: readonly (readonly string[])[] = [
  ['amount_cents'],
  ['created_at'],
  ['currency'],
  ['error_occured'],
  ['has_parent_transaction'],
  ['id'],
  ['integration_id'],
  ['is_3d_secure'],
  ['is_auth'],
  ['is_capture'],
  ['is_refunded'],
  ['is_standalone_payment'],
  ['is_voided'],
  ['order', 'id'],
  ['owner'],
  ['pending'],
  ['source_data', 'pan'],
  ['source_data', 'sub_type'],
  ['source_data', 'type'],
  ['success'],
];

function fieldAt(obj: Record<string, unknown>, path: readonly string[]): unknown {
  let value: unknown = obj;
  for (const key of path) {
    value =
      typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)[key]
        : undefined;
  }
  return value;
}

/** A field as it enters the message: a boolean in lower case, a number as written, none as empty. */
function asMessagePart(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

/** The message Paymob signs for a processed callback's transaction (`obj`). */
export function paymobHmacMessage(obj: Record<string, unknown>): string {
  return HMAC_FIELDS.map((path) => asMessagePart(fieldAt(obj, path))).join('');
}

// The signed fields the mapping reads, and only those (the HMAC covers nothing else). The message
// has no separators, so a character could move across the boundary of two neighbouring fields and
// leave the digest as it was; each boundary the mapping depends on is closed by a shape a moved
// character breaks: the time must start as a timestamp (after the amount), the currency is three
// capitals, and the integration (after the transaction id) must be this adapter's. One boundary
// stays open here, the order id's and the owner's (a digit moved between them names a shorter
// order id); it is closed by the payments module, which refuses a paid event whose amount or
// currency is not its order's (T056, `order-events.service.ts`).
const signedTransaction = z.object({
  id: z.number().int(),
  amount_cents: z.number(),
  created_at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  integration_id: z.number().int(),
  success: z.boolean(),
  pending: z.boolean(),
  is_auth: z.boolean(),
  is_capture: z.boolean(),
  is_refunded: z.boolean(),
  is_voided: z.boolean(),
  has_parent_transaction: z.boolean(),
  order: z.object({ id: z.number().int() }),
});

type SignedTransaction = z.infer<typeof signedTransaction>;

const callbackBody = z.object({ type: z.string(), obj: z.record(z.string(), z.unknown()) });

/** 006:T013: the token callback's type, and its HMAC fields in their documented order. */
const TOKEN_TYPE = 'TOKEN';
const TOKEN_HMAC_FIELDS: readonly (readonly string[])[] = [
  ['card_subtype'],
  ['created_at'],
  ['email'],
  ['id'],
  ['masked_pan'],
  ['merchant_id'],
  ['order_id'],
  ['token'],
];

/** The message Paymob signs for a token callback's card (`obj`). */
export function paymobTokenHmacMessage(obj: Record<string, unknown>): string {
  return TOKEN_HMAC_FIELDS.map((path) => asMessagePart(fieldAt(obj, path))).join('');
}

/** The token callback's signed fields the mapping reads, and only those (no holder, no expiry). */
const signedCard = z.object({
  id: z.number().int(),
  token: z.string().min(1),
  masked_pan: z.string().regex(/\d{4}$/),
  card_subtype: z.string().min(1),
  order_id: z.union([z.string().regex(/^\d+$/), z.number().int()]),
});

type SignedCard = z.infer<typeof signedCard>;

const LAST_FOUR = 4;

const intentionAnswer = z.object({
  client_secret: z.string().min(1),
  intention_order_id: z.number().int(),
});

/** 006:T014: the token payment ("Pay with Saved Card", MIT) and the source's subtype. */
const PAY_PATH = '/api/acceptance/payments/pay';
const TOKEN_SUBTYPE = 'TOKEN';
/**
 * 006:T014: the auth token ("Authentication Request (Generate Auth Token)", read for B-P3 on
 * 2026-11-24: `POST api/auth/tokens {api_key}` → 200 `{profile, token}`, only `token` read; the page
 * gives no lifetime, so a fresh token is made for each inquiry, and the lifetime is on the
 * closed-test checklist) and the inquiry ("Transaction Inquiry by order id").
 */
const AUTH_TOKEN_PATH = '/api/auth/tokens';
const INQUIRY_PATH = '/api/ecommerce/orders/transaction_inquiry';

/** 006:T014: the Moto intention's answer: its order, and the payment key the token payment uses. */
const motoIntentionAnswer = z.object({
  intention_order_id: z.number().int(),
  payment_keys: z.tuple([z.object({ key: z.string().min(1) })]).rest(z.unknown()),
});

const authTokenAnswer = z.object({ token: z.string().min(1) });

/** An issuer's response code as an answer carries it: a string, or a number written as two digits. */
const responseCode = z
  .union([z.string(), z.number().int().nonnegative()])
  .transform((code) => (typeof code === 'number' ? String(code).padStart(2, '0') : code))
  .optional();

/**
 * 006:T014: the inquiry's answer, the order's last transaction (authenticated by the auth token over
 * TLS, so every field is the gateway's word), read for what the port records; the issuer's code from
 * `data.acq_response_code`, or `acq_response_code` (which of the two Paymob fills is on the
 * closed-test checklist). `txn_response_code` is not an issuer's code and is not read.
 */
const inquiredTransaction = signedTransaction.extend({
  data: z.object({ acq_response_code: responseCode }).optional(),
  acq_response_code: responseCode,
});

type InquiredTransaction = z.infer<typeof inquiredTransaction>;

const NO_ANSWER: OrderInquiry = { answer: 'no_answer' };

export interface PaymobOptions {
  readonly secretKey: string;
  readonly publicKey: string;
  readonly hmacSecret: string;
  /** The card integration the intention is paid on: the pound's. */
  readonly integrationId: number;
  /** 006:T056 (ADR 0031 D9): the card integrations of the other currencies; one absent is not charged. */
  readonly currencyIntegrations?: Readonly<Partial<Record<string, number>>>;
  /** The auth integration a split is paid on; without it, a split is refused. */
  readonly splitIntegrationId?: number;
  /** 006:T061: the split integrations of the other currencies; one absent has no split. */
  readonly currencySplitIntegrations?: Readonly<Partial<Record<string, number>>>;
  /**
   * 006:T013 (R-510): the saved-card integration. Without it the token callback is off: every
   * `TOKEN` callback is refused (`MalformedEventError`) and no card is saved.
   */
  readonly savedCardIntegrationId?: number;
  /**
   * 006:T014 (R-509): the Moto integration a saved card is charged on (MIT). Without it, or without
   * `apiKey`, the automatic charge is off: `chargeSavedCard` refuses `charge_off` before any request.
   */
  readonly motoIntegrationId?: number;
  /** 006:T061: the Moto integrations of the other currencies; one absent has no automatic charge. */
  readonly currencyMotoIntegrations?: Readonly<Partial<Record<string, number>>>;
  /**
   * 006:T014 (Q-11 (a)): the API key the inquiry's auth token is made from. Without it the live
   * inquiry is off: `inquireOrder` answers `no_answer`, sending nothing.
   */
  readonly apiKey?: string;
  /** Where Paymob posts its processed callbacks: the webhook on `PUBLIC_WEBHOOK_ORIGIN`. */
  readonly notificationUrl: string;
  /** The billing email every intention carries: the platform's `SUPPORT_EMAIL`, never a student's. */
  readonly billingEmail: string;
  /**
   * 003:T109 (SRS DEC-87): the payment mode. In `live` mode a checkout must name its payee, so no
   * payment settles whole into the platform's own account (R-MONEY-6); in `test` mode a payee's order
   * goes with no split while no auth integration is set (003:T101).
   */
  readonly mode: 'test' | 'live';
  /** 003:T101: one warn line, ids and a reason only, when a test-mode order goes with no split. */
  readonly log?: { warn(fields: object, message: string): void };
  readonly timeoutMs?: number;
  readonly fetch?: typeof fetch;
  readonly now?: () => Date;
}

export class PaymobPaymentAdapter implements PaymentPort {
  readonly #options: PaymobOptions;
  readonly #fetch: typeof fetch;
  readonly #now: () => Date;
  readonly #timeoutMs: number;

  constructor(options: PaymobOptions) {
    this.#options = options;
    // Called as a plain function, never as a method of this adapter.
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.#now = options.now ?? (() => new Date());
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  canCharge(currency: string): boolean {
    const { integrationId, currencyIntegrations } = this.#options;
    return idOf(currency, integrationId, currencyIntegrations) !== undefined;
  }

  // 006:T013: `saveCard` adds nothing to the intention. Paymob takes no field that asks to save a card:
  // the customer chooses it on Paymob's page, and the token callback is recorded as a card only for
  // an order that carries the student's consent (`paymob-docs.md` §1).
  async createCheckout(
    enrollmentId: string,
    charged_minor: ChargedMinor,
    currency: string,
    latestExpiry: Date,
    payee?: CheckoutPayee,
  ): Promise<Checkout> {
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new RangeError('A currency is three capital letters (ISO 4217).');
    }
    // 003:T101: in live mode every checkout names its payee, or nothing is sent.
    if (this.#options.mode === 'live' && payee === undefined) {
      throw new Error('Live mode refuses a checkout that names no payee (R-MONEY-6, T101).');
    }
    const now = this.#now();
    const lifetimeSeconds = unixSeconds(latestExpiry) - unixSeconds(now);
    if (lifetimeSeconds < ONE_SECOND) {
      throw new RangeError('The latest expiry leaves the order less than a second.');
    }
    const amount: number = charged_minor;
    const answer = intentionAnswer.safeParse(
      await this.#post(INTENTION_PATH, {
        amount,
        currency,
        payment_methods: [this.#integrationOf(currency)],
        items: [{ name: ITEM_NAME, amount, quantity: 1 }],
        billing_data: {
          first_name: NOT_GIVEN,
          last_name: NOT_GIVEN,
          email: this.#options.billingEmail,
          phone_number: NOT_GIVEN,
        },
        expiration: lifetimeSeconds,
        notification_url: this.#options.notificationUrl,
        ...this.#split({ enrollmentId }, currency, payee),
      }),
    );
    if (!answer.success) throw new GatewayRequestError('unreadable');
    const checkoutUrl = new URL('/', CHECKOUT_ORIGIN);
    checkoutUrl.searchParams.set('publicKey', this.#options.publicKey);
    checkoutUrl.searchParams.set('clientSecret', answer.data.client_secret);
    return {
      gatewayOrderId: String(answer.data.intention_order_id),
      checkoutUrl: checkoutUrl.toString(),
      expiresAt: new Date(addSeconds(now, lifetimeSeconds)),
    };
  }

  cancelCheckout(_gatewayOrderId: string): Promise<CancelOutcome> {
    return Promise.resolve('unsupported');
  }

  // 006:T014: this file's head, THE AUTOMATIC CHARGE.
  async chargeSavedCard(
    paymentId: string,
    charged_minor: ChargedMinor,
    currency: string,
    latestExpiry: Date,
    cardToken: string,
    payee: CheckoutPayee | undefined,
    recordOrder: (gatewayOrderId: string) => Promise<boolean>,
  ): Promise<SavedCardCharge> {
    const options = this.#options;
    const motoIntegrationId = idOf(
      currency,
      options.motoIntegrationId,
      options.currencyMotoIntegrations,
    );
    // Off unless both are set: a payment with no answer must be one the inquiry can ask about.
    if (motoIntegrationId === undefined || options.apiKey === undefined) {
      options.log?.warn(
        {
          paymentId,
          reason: motoIntegrationId === undefined ? 'no_moto_integration' : 'no_api_key',
        },
        'An automatic charge is off: the student pays by hand',
      );
      throw new ChargeRefusedError('charge_off');
    }
    if (this.#options.mode === 'live' && payee === undefined) {
      throw new ChargeRefusedError('no_payee');
    }
    if (!/^[A-Z]{3}$/.test(currency)) {
      throw new RangeError('A currency is three capital letters (ISO 4217).');
    }
    const now = this.#now();
    const lifetimeSeconds = unixSeconds(latestExpiry) - unixSeconds(now);
    if (lifetimeSeconds < ONE_SECOND) {
      throw new RangeError('The latest expiry leaves the order less than a second.');
    }
    const amount: number = charged_minor;
    const split = this.#split({ paymentId }, currency, payee);
    let order: z.infer<typeof motoIntentionAnswer>;
    try {
      const answer = motoIntentionAnswer.safeParse(
        await this.#post(INTENTION_PATH, {
          amount,
          currency,
          payment_methods: [motoIntegrationId],
          items: [{ name: ITEM_NAME, amount, quantity: 1 }],
          billing_data: {
            first_name: NOT_GIVEN,
            last_name: NOT_GIVEN,
            email: this.#options.billingEmail,
            phone_number: NOT_GIVEN,
          },
          expiration: lifetimeSeconds,
          notification_url: this.#options.notificationUrl,
          special_reference: paymentId,
          ...split,
        }),
      );
      if (!answer.success) return { step: 'order_unanswered' };
      order = answer.data;
    } catch (error: unknown) {
      if (error instanceof GatewayRequestError) return { step: 'order_unanswered' };
      throw error;
    }
    const gatewayOrderId = String(order.intention_order_id);
    if (!(await recordOrder(gatewayOrderId))) return { step: 'order_not_recorded', gatewayOrderId };
    try {
      await this.#post(PAY_PATH, {
        source: { identifier: cardToken, subtype: TOKEN_SUBTYPE },
        payment_token: order.payment_keys[0].key,
      });
    } catch (error: unknown) {
      // Sent: whether it was charged is the callback's or the inquiry's to say, never a resend.
      if (!(error instanceof GatewayRequestError)) throw error;
    }
    return { step: 'payment_sent', gatewayOrderId };
  }

  // 006:T014: this file's head, THE INQUIRY.
  async inquireOrder(gatewayOrderId: string): Promise<OrderInquiry> {
    const { apiKey } = this.#options;
    if (apiKey === undefined) return NO_ANSWER;
    try {
      const auth = authTokenAnswer.safeParse(
        JSON.parse(await this.#send(AUTH_TOKEN_PATH, { api_key: apiKey }, false)),
      );
      if (!auth.success) return NO_ANSWER;
      const rawBody = Buffer.from(
        await this.#send(
          INQUIRY_PATH,
          { auth_token: auth.data.token, order_id: Number(gatewayOrderId) },
          false,
        ),
        'utf8',
      );
      const inquired = inquiredTransaction.safeParse(JSON.parse(rawBody.toString('utf8')));
      if (
        !inquired.success ||
        String(inquired.data.order.id) !== gatewayOrderId ||
        !this.#integrations().includes(inquired.data.integration_id)
      ) {
        return NO_ANSWER;
      }
      const event = inquiredEventOf(inquired.data);
      return event === null ? NO_ANSWER : { answer: 'transaction', event, rawBody };
    } catch (error: unknown) {
      if (error instanceof GatewayRequestError || error instanceof SyntaxError) return NO_ANSWER;
      throw error;
    }
  }

  verifyAndParseEvent(
    rawBody: Buffer,
    _headers: Readonly<Record<string, string | undefined>>,
    query: Readonly<Record<string, string | undefined>> = {},
  ): Promise<GatewayEvent> {
    try {
      return Promise.resolve(this.#verified(rawBody, query.hmac));
    } catch (error: unknown) {
      return Promise.reject(
        error instanceof MalformedEventError || error instanceof NonFinalEventError
          ? error
          : new EventSignatureError(),
      );
    }
  }

  registerPayoutRecipient(_teacherUserId: string, _details: PayoutDetails): Promise<string> {
    return Promise.reject(new Error(ONBOARDING_AT_CONTRACTING));
  }

  getRecipientStatus(_recipientRef: string): Promise<RecipientStatus> {
    return Promise.reject(new Error(ONBOARDING_AT_CONTRACTING));
  }

  /** 006:T061 (ADR 0031 D9): the card integration of a currency; one without is refused unsent. */
  #integrationOf(currency: string): number {
    const id = idOf(currency, this.#options.integrationId, this.#options.currencyIntegrations);
    if (id === undefined) throw new Error('No card integration is set for the order’s currency.');
    return id;
  }

  /** The integrations this adapter's orders are paid on. */
  #integrations(): readonly number[] {
    const options = this.#options;
    // 006:T014: an automatic charge's transaction is paid on the Moto integration.
    return [
      options.integrationId,
      options.splitIntegrationId,
      options.motoIntegrationId,
      ...Object.values(options.currencyIntegrations ?? {}),
      ...Object.values(options.currencySplitIntegrations ?? {}),
      ...Object.values(options.currencyMotoIntegrations ?? {}),
    ].filter((id): id is number => id !== undefined);
  }

  /**
   * The teacher's share to the teacher's recipient (T104): the payee's share, never the gross. In
   * test mode with no auth integration set, the order goes with no split and one warn line of ids
   * and the reason (003:T101): the gateway's test account has no split integration, and refusing
   * would fail every checkout there. Live mode always has one (the env schema, T109); its absence
   * there is refused, sending nothing. 006:T061: on the order's currency's own integration, under the
   * same rule.
   */
  #split(ids: object, currency: string, payee: CheckoutPayee | undefined): Record<string, unknown> {
    if (payee === undefined) return {};
    const { splitIntegrationId: pounds, currencySplitIntegrations } = this.#options;
    const splitIntegrationId = idOf(currency, pounds, currencySplitIntegrations);
    const key =
      currency === POUNDS
        ? 'PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID'
        : 'PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS';
    if (splitIntegrationId === undefined) {
      if (this.#options.mode === 'test') {
        this.#options.log?.warn(
          { ...ids, reason: 'no_split_integration' },
          `A test-mode checkout goes with no split: ${key} names no integration for it`,
        );
        return {};
      }
      throw new Error(`A split needs its integration, which ${key} does not name.`);
    }
    return {
      split_amounts: [
        {
          mid: payee.recipientRef,
          amount_cents: Number(payee.share_minor),
          description: ITEM_NAME,
        },
      ],
      split_payment_methods: [splitIntegrationId],
    };
  }

  async #post(path: string, body: object): Promise<unknown> {
    const text = await this.#send(path, body, true);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new GatewayRequestError('unreadable');
    }
  }

  /**
   * The answer's text to a POST of `body`, authorised by the secret key when `authorised` (006:T014:
   * the auth token's and the inquiry's requests carry their credential in the body instead).
   */
  async #send(path: string, body: object, authorised: boolean): Promise<string> {
    let response: Response;
    try {
      response = await this.#fetch(new URL(path, API_ORIGIN), {
        method: 'POST',
        headers: {
          ...(authorised ? { authorization: `Token ${this.#options.secretKey}` } : {}),
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
    } catch (error: unknown) {
      const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
      throw new GatewayRequestError(timedOut ? 'timeout' : 'unreachable');
    }
    if (!response.ok) {
      // The answer may quote what was sent; nothing of it is kept.
      await response.body?.cancel();
      throw new GatewayRequestError(response.status);
    }
    try {
      return await response.text();
    } catch {
      throw new GatewayRequestError('unreadable');
    }
  }

  /** The event a callback reports, once its hmac holds; throws a refusal otherwise. */
  #verified(rawBody: Buffer, hmac: string | undefined): GatewayEvent {
    if (hmac === undefined || !/^[0-9a-fA-F]+$/.test(hmac)) throw new EventSignatureError();
    const body = callbackBody.parse(JSON.parse(rawBody.toString('utf8')));
    if (body.type === TOKEN_TYPE) return this.#savedCard(body.obj, hmac);
    this.#refuseUnlessSigned(paymobHmacMessage(body.obj), hmac);
    // Signed from here: what cannot be read is a body this port does not record.
    const transaction = signedTransaction.safeParse(body.obj);
    if (
      body.type !== 'TRANSACTION' ||
      !transaction.success ||
      !this.#integrations().includes(transaction.data.integration_id)
    ) {
      throw new MalformedEventError();
    }
    return eventOf(transaction.data);
  }

  /** 006:T013: the card a token callback saved (this file's head); off with no saved-card integration. */
  #savedCard(obj: Record<string, unknown>, hmac: string): GatewayEvent {
    // PR #160 r1 Minor 2: signed first, so «off» is told only to a holder of the secret (401 before 400).
    this.#refuseUnlessSigned(paymobTokenHmacMessage(obj), hmac);
    if (this.#options.savedCardIntegrationId === undefined) throw new MalformedEventError();
    const saved = signedCard.safeParse(obj);
    if (!saved.success) throw new MalformedEventError();
    return cardEventOf(saved.data);
  }

  /** `EventSignatureError` unless `hmac` is the secret's digest of `message`, compared in constant time. */
  #refuseUnlessSigned(message: string, hmac: string): void {
    const expected = createHmac('sha512', this.#options.hmacSecret).update(message).digest();
    const given = Buffer.from(hmac, 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new EventSignatureError();
    }
  }
}

const POUNDS = 'EGP';

/** 006:T061 (ADR 0031 D9): a currency's integration: the pound's own key, or the list's entry. */
function idOf(
  currency: string,
  pounds: number | undefined,
  others: Readonly<Partial<Record<string, number>>> | undefined,
): number | undefined {
  if (currency === POUNDS) return pounds;
  return others !== undefined && Object.hasOwn(others, currency) ? others[currency] : undefined;
}

/** 006:T013: the port's `card_saved` for a signed card, read from its signed fields alone. */
function cardEventOf(saved: SignedCard): GatewayEvent {
  return {
    type: 'card_saved',
    providerEventId: `paymob:${String(saved.id)}:token`,
    gatewayOrderId: String(saved.order_id),
    token: saved.token,
    last4: saved.masked_pan.slice(-LAST_FOUR),
    brand: saved.card_subtype,
  };
}

const ONBOARDING_AT_CONTRACTING =
  "Paymob's recipient onboarding is settled at contracting (OPEN-11); the test account does not offer it.";

/** The port's event for a signed transaction, read from its signed fields alone. */
function eventOf(transaction: SignedTransaction): GatewayEvent {
  const gatewayOrderId = String(transaction.order.id);
  const transactionId = String(transaction.id);
  const providerEventId = (type: GatewayEvent['type']): string => `paymob:${transactionId}:${type}`;
  if (transaction.pending) throw new NonFinalEventError();
  // 003:T103 (DEC-82): a failed refund or void is not the order's failure; acknowledged, nothing
  // recorded.
  if (!transaction.success && transaction.has_parent_transaction) throw new NonFinalEventError();
  if (!transaction.success) {
    return { type: 'failed', providerEventId: providerEventId('failed'), gatewayOrderId };
  }
  // 003:T102 (Q-2 (a), DEC-82): only a child carries a refund, its signed amount, a void child the
  // whole order. A parent's flag reports its own original amount, never the refunded one (Paymob's
  // HMAC leaves `refunded_amount_cents` out), so it is reported with no money.
  if (transaction.has_parent_transaction && !transaction.is_capture) {
    return {
      type: 'refunded',
      providerEventId: providerEventId('refunded'),
      gatewayOrderId,
      refunded_piasters: transaction.is_voided ? 'whole_order' : signedPiasters(transaction),
    };
  }
  if (!transaction.has_parent_transaction && (transaction.is_refunded || transaction.is_voided)) {
    return {
      type: 'refund_reported',
      providerEventId: providerEventId('refund_reported'),
      gatewayOrderId,
    };
  }
  // An authorisation alone has taken nothing yet; its capture is the payment.
  if (transaction.is_auth && !transaction.is_capture) throw new NonFinalEventError();
  return {
    type: 'paid',
    providerEventId: providerEventId('paid'),
    gatewayOrderId,
    gatewayTransactionId: transactionId,
    charged_minor: signedAmount(transaction),
    gateway_fee_piasters: null,
    net_piasters: null,
    currency: transaction.currency,
  };
}

/**
 * 006:T014: the event an inquired transaction reports, under the provider event id its callback
 * carries; null for any transaction this port does not decide on (this file's head, THE INQUIRY).
 */
function inquiredEventOf(
  transaction: InquiredTransaction,
): Extract<GatewayEvent, { readonly type: 'paid' | 'failed' }> | null {
  if (
    transaction.pending ||
    transaction.has_parent_transaction ||
    transaction.is_refunded ||
    transaction.is_voided ||
    (transaction.is_auth && !transaction.is_capture)
  ) {
    return null;
  }
  const gatewayOrderId = String(transaction.order.id);
  const transactionId = String(transaction.id);
  if (!transaction.success) {
    return {
      type: 'failed',
      providerEventId: `paymob:${transactionId}:failed`,
      gatewayOrderId,
      declineKind: declineKindOf(
        transaction.data?.acq_response_code ?? transaction.acq_response_code,
      ),
    };
  }
  let charged_minor: ChargedMinor;
  try {
    charged_minor = chargedMinorOf(transaction.currency, transaction.amount_cents);
  } catch {
    return null;
  }
  return {
    type: 'paid',
    providerEventId: `paymob:${transactionId}:paid`,
    gatewayOrderId,
    gatewayTransactionId: transactionId,
    charged_minor,
    gateway_fee_piasters: null,
    net_piasters: null,
    currency: transaction.currency,
  };
}

/**
 * The transaction's signed `amount_cents` in its currency's smallest units; a body this port does not
 * record otherwise.
 */
function signedAmount(transaction: SignedTransaction): ChargedMinor {
  try {
    return chargedMinorOf(transaction.currency, transaction.amount_cents);
  } catch {
    throw new MalformedEventError();
  }
}

/** A refund's signed amount, recorded in pounds until a refund in another currency is (006:T063). */
function signedPiasters(transaction: SignedTransaction): Piasters {
  try {
    return piasters(transaction.amount_cents);
  } catch {
    throw new MalformedEventError();
  }
}
