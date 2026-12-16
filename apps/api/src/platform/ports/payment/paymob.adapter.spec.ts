// T056 (FR-371, R-221): the Paymob adapter behind the payment port, with no network. Every request is
// answered by a recording `fetch`, and every callback is built by hand from the shape Paymob's
// documentation gives ("HMAC Transaction Callback"), signed here under a placeholder secret. No value
// below is a real key (R-SEC-1).
import { createHmac } from 'node:crypto';
import { money, piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';
import { EventSignatureError, MalformedEventError, NonFinalEventError } from './payment.port.js';
import { GatewayRequestError, PaymobPaymentAdapter, paymobHmacMessage } from './paymob.adapter.js';

const SECRET_KEY = 'egy_sk_test_placeholder';
const PUBLIC_KEY = 'egy_pk_test_placeholder';
const HMAC_SECRET = 'hmac-secret-placeholder';
const INTEGRATION_ID = 1_000_001;
const SPLIT_INTEGRATION_ID = 1_000_002;
const NOTIFICATION_URL = 'https://tunnel.example.com/webhooks/payment';
const BILLING_EMAIL = 'support@ijazah.invalid';
const NOW = new Date('2026-11-04T10:00:00.400Z');
const PAY_BY = new Date('2026-11-04T10:15:00.900Z');

interface Recorded {
  readonly url: string;
  readonly method: string | undefined;
  readonly headers: Record<string, string>;
  readonly body: unknown;
}

/** A `fetch` that records each request and answers `answer`. */
function recordingFetch(answer: () => Promise<Response>): {
  fetch: typeof fetch;
  requests: Recorded[];
} {
  const requests: Recorded[] = [];
  const fetchDouble = (async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({
      url: String(input),
      method: init?.method,
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : init?.body,
    });
    return answer();
  }) as typeof fetch;
  return { fetch: fetchDouble, requests };
}

const intentionAnswer = (): Promise<Response> =>
  Promise.resolve(
    Response.json(
      {
        id: 'pi_test_placeholder',
        client_secret: 'egy_csk_test_placeholder',
        intention_order_id: 217_503_754,
        status: 'intended',
      },
      { status: 201 },
    ),
  );

function adapter(
  options: {
    fetch?: typeof fetch;
    timeoutMs?: number;
    splitIntegrationId?: number;
    /** 003:T109: the payment mode; test unless a case says live. */
    mode?: 'test' | 'live';
    log?: { warn(fields: object, message: string): void };
    /** 006:T013: the saved-card integration; none (the token callback off) unless a case sets it. */
    savedCardIntegrationId?: number;
    /** 006:T061: the other currencies' card integrations; none unless a case sets them. */
    currencyIntegrations?: Readonly<Record<string, number>>;
    currencySplitIntegrations?: Readonly<Record<string, number>>;
  } = {},
): PaymobPaymentAdapter {
  return new PaymobPaymentAdapter({
    secretKey: SECRET_KEY,
    publicKey: PUBLIC_KEY,
    hmacSecret: HMAC_SECRET,
    integrationId: INTEGRATION_ID,
    notificationUrl: NOTIFICATION_URL,
    billingEmail: BILLING_EMAIL,
    mode: options.mode ?? 'test',
    ...(options.log === undefined ? {} : { log: options.log }),
    ...(options.currencyIntegrations === undefined
      ? {}
      : { currencyIntegrations: options.currencyIntegrations }),
    ...(options.currencySplitIntegrations === undefined
      ? {}
      : { currencySplitIntegrations: options.currencySplitIntegrations }),
    now: () => NOW,
    ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    ...(options.splitIntegrationId === undefined
      ? {}
      : { splitIntegrationId: options.splitIntegrationId }),
    ...(options.savedCardIntegrationId === undefined
      ? {}
      : { savedCardIntegrationId: options.savedCardIntegrationId }),
  });
}

// The documented sample's transaction, trimmed to what the callback's HMAC and the mapping read plus
// a few fields the HMAC does not cover.
type Transaction = Record<string, unknown> & {
  order: Record<string, unknown>;
  source_data: Record<string, unknown>;
};

function transaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 192_036_465,
    pending: false,
    amount_cents: 100_000,
    success: true,
    is_auth: false,
    is_capture: false,
    is_standalone_payment: true,
    is_voided: false,
    is_refunded: false,
    is_3d_secure: true,
    integration_id: INTEGRATION_ID,
    profile_id: 164_295,
    has_parent_transaction: false,
    order: { id: 217_503_754, amount_cents: 100_000, currency: 'EGP', paid_amount_cents: 100_000 },
    created_at: '2024-06-13T11:33:44.592345',
    currency: 'EGP',
    source_data: { pan: '2346', type: 'card', sub_type: 'MasterCard', tenure: null },
    error_occured: false,
    is_live: false,
    owner: 302_852,
    merchant_commission: null,
    ...overrides,
  };
}

/** Paymob's processed callback: the body, and the `hmac` it appends to the callback's query. */
function callback(
  obj: Transaction,
  secret = HMAC_SECRET,
): { rawBody: Buffer; query: Record<string, string> } {
  const rawBody = Buffer.from(JSON.stringify({ type: 'TRANSACTION', obj, issuer_bank: null }));
  const hmac = createHmac('sha512', secret).update(paymobHmacMessage(obj)).digest('hex');
  return { rawBody, query: { hmac } };
}

describe('the callback HMAC message (Paymob, "HMAC Transaction Callback")', () => {
  it('concatenates the twenty documented fields in their documented order, booleans in lower case', () => {
    // The documentation's own sample string, value by value.
    expect(paymobHmacMessage(transaction({ integration_id: 4_097_558 }))).toBe(
      [
        '100000',
        '2024-06-13T11:33:44.592345',
        'EGP',
        'false',
        'false',
        '192036465',
        '4097558',
        'true',
        'false',
        'false',
        'false',
        'true',
        'false',
        '217503754',
        '302852',
        'false',
        '2346',
        'MasterCard',
        'card',
        'true',
      ].join(''),
    );
  });
});

describe('verifying a callback (FR-372, R-MONEY-9)', () => {
  it('takes a callback whose hmac holds, and reads a paid order as reported, no fee or net reported', async () => {
    const { rawBody, query } = callback(transaction());

    await expect(adapter().verifyAndParseEvent(rawBody, {}, query)).resolves.toEqual({
      type: 'paid',
      providerEventId: 'paymob:192036465:paid',
      gatewayOrderId: '217503754',
      gatewayTransactionId: '192036465',
      charged_minor: money('EGP', 100_000).amount_minor,
      gateway_fee_piasters: null,
      net_piasters: null,
      currency: 'EGP',
    });
  });

  it('takes the hmac in upper case as Paymob may send hex', async () => {
    const { rawBody, query } = callback(transaction());

    await expect(
      adapter().verifyAndParseEvent(rawBody, {}, { hmac: (query.hmac ?? '').toUpperCase() }),
    ).resolves.toMatchObject({ type: 'paid' });
  });

  it('refuses a callback with no hmac, in the query or anywhere else', async () => {
    const { rawBody, query } = callback(transaction());

    await expect(adapter().verifyAndParseEvent(rawBody, {})).rejects.toThrow(EventSignatureError);
    await expect(adapter().verifyAndParseEvent(rawBody, query, {})).rejects.toThrow(
      EventSignatureError,
    );
  });

  it('refuses a callback signed under another secret', async () => {
    const { rawBody, query } = callback(transaction(), 'another-secret');

    await expect(adapter().verifyAndParseEvent(rawBody, {}, query)).rejects.toThrow(
      EventSignatureError,
    );
  });

  it.each([
    ['amount_cents', { amount_cents: 1 }],
    ['success', { success: false }],
    ['is_refunded', { is_refunded: true }],
    ['currency', { currency: 'USD' }],
  ])('refuses a callback whose %s changed after signing', async (_field, change) => {
    const { query } = callback(transaction());
    const rawBody = Buffer.from(
      JSON.stringify({ type: 'TRANSACTION', obj: transaction(change), issuer_bank: null }),
    );

    await expect(adapter().verifyAndParseEvent(rawBody, {}, query)).rejects.toThrow(
      EventSignatureError,
    );
  });

  it('refuses a callback whose order id changed after signing', async () => {
    const signed = transaction();
    const { query } = callback(signed);
    const rawBody = Buffer.from(
      JSON.stringify({ type: 'TRANSACTION', obj: { ...signed, order: { id: 1 } } }),
    );

    await expect(adapter().verifyAndParseEvent(rawBody, {}, query)).rejects.toThrow(
      EventSignatureError,
    );
  });

  it('refuses an hmac that is not hex or not whole, and a body that is not JSON, as unsigned', async () => {
    const { rawBody, query } = callback(transaction());
    const hmac = query.hmac ?? '';

    for (const forged of ['zz', hmac.slice(0, -2), `${hmac}00`, '']) {
      await expect(adapter().verifyAndParseEvent(rawBody, {}, { hmac: forged })).rejects.toThrow(
        EventSignatureError,
      );
    }
    await expect(adapter().verifyAndParseEvent(Buffer.from('not json'), {}, query)).rejects.toThrow(
      EventSignatureError,
    );
  });

  it('never quotes the body or the hmac in a refusal (R-SEC-2)', async () => {
    const { rawBody } = callback(transaction(), 'another-secret');
    const refusal = await adapter()
      .verifyAndParseEvent(rawBody, {}, { hmac: 'ab'.repeat(64) })
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(EventSignatureError);
    expect(String((refusal as Error).message)).not.toContain('192036465');
    expect(String((refusal as Error).message)).not.toContain('abab');
  });
});

describe("mapping Paymob's transaction states to the port's events", () => {
  async function eventOf(obj: Transaction) {
    const { rawBody, query } = callback(obj);
    return adapter().verifyAndParseEvent(rawBody, {}, query);
  }

  it('a declined or erred transaction is a failed order', async () => {
    await expect(eventOf(transaction({ success: false }))).resolves.toEqual({
      type: 'failed',
      providerEventId: 'paymob:192036465:failed',
      gatewayOrderId: '217503754',
    });
    await expect(
      eventOf(transaction({ success: false, error_occured: true, id: 7 })),
    ).resolves.toMatchObject({ type: 'failed', providerEventId: 'paymob:7:failed' });
  });

  // 003:T102 (B-M2, Q-2 (a) with its safety net; DEC-82): a parent flagged refunded or voided
  // reports its own original amount, and the refunded amount is not among the signed fields, so it
  // records no money: it is its own event, `refund_reported`, with no amount.
  it('a parent transaction flagged refunded or voided is a reported refund, with no amount', async () => {
    await expect(eventOf(transaction({ is_refunded: true }))).resolves.toEqual({
      type: 'refund_reported',
      providerEventId: 'paymob:192036465:refund_reported',
      gatewayOrderId: '217503754',
    });
    await expect(eventOf(transaction({ is_voided: true }))).resolves.toEqual({
      type: 'refund_reported',
      providerEventId: 'paymob:192036465:refund_reported',
      gatewayOrderId: '217503754',
    });
  });

  // 003:T102 (DEC-82, ADR 0025 D3): only a child transaction carries a refund, its signed
  // `amount_cents`; a void child is the whole order.
  it("a successful child transaction is the order's refund of its signed amount, or its payment when it is a capture", async () => {
    await expect(
      eventOf(
        transaction({
          id: 9,
          amount_cents: 30_000,
          has_parent_transaction: true,
          is_standalone_payment: false,
        }),
      ),
    ).resolves.toEqual({
      type: 'refunded',
      providerEventId: 'paymob:9:refunded',
      gatewayOrderId: '217503754',
      refunded_minor: 30_000,
      currency: 'EGP',
    });
    await expect(
      eventOf(
        transaction({
          id: 11,
          amount_cents: 100_000,
          has_parent_transaction: true,
          is_voided: true,
          is_standalone_payment: false,
        }),
      ),
    ).resolves.toEqual({
      type: 'refunded',
      providerEventId: 'paymob:11:refunded',
      gatewayOrderId: '217503754',
      refunded_minor: 'whole_order',
      currency: 'EGP',
    });
    await expect(
      eventOf(
        transaction({
          id: 10,
          has_parent_transaction: true,
          is_capture: true,
          is_standalone_payment: false,
        }),
      ),
    ).resolves.toMatchObject({ type: 'paid', gatewayTransactionId: '10' });
  });

  it('refuses, as a signed body it cannot read, a refund child whose amount is not a piaster amount', async () => {
    await expect(
      eventOf(transaction({ id: 12, amount_cents: 10.5, has_parent_transaction: true })),
    ).rejects.toThrow(MalformedEventError);
  });

  // 003:T103 (DEC-82, ADR 0025 D3): a failed refund or void is not the order's failure; it is
  // acknowledged and nothing is recorded.
  it('answers a failed child transaction, a refund or a void, as not final', async () => {
    for (const obj of [
      transaction({ id: 13, success: false, has_parent_transaction: true }),
      transaction({ id: 14, success: false, has_parent_transaction: true, is_voided: true }),
    ]) {
      await expect(eventOf(obj)).rejects.toThrow(NonFinalEventError);
    }
  });

  it('the same transaction reported twice carries the same provider event id, so the second is a replay (R-MONEY-8)', async () => {
    const first = await eventOf(transaction());
    const second = await eventOf(transaction());

    expect(second.providerEventId).toBe(first.providerEventId);
  });

  // The owner's decision of 2026-11-04: Paymob sends a new callback once the state is final, so a
  // pending or authorise-only one is acknowledged and changes nothing.
  it('answers a signed pending or authorise-only transaction as not final', async () => {
    for (const obj of [transaction({ pending: true }), transaction({ is_auth: true })]) {
      await expect(eventOf(obj)).rejects.toThrow(NonFinalEventError);
    }
  });

  it('still refuses a pending transaction that is not signed, or signed under another secret', async () => {
    const pending = transaction({ pending: true });
    const { rawBody, query } = callback(pending, 'another-secret');

    await expect(adapter().verifyAndParseEvent(rawBody, {}, query)).rejects.toThrow(
      EventSignatureError,
    );
    await expect(adapter().verifyAndParseEvent(rawBody, {})).rejects.toThrow(EventSignatureError);
  });

  it('refuses, as a signed body it cannot read, an unknown type', async () => {
    const obj = transaction();
    const { query } = callback(obj);
    // Since 006:T013 `TOKEN` is a type this port reads (its own eight signed fields); a type it does
    // not read stands here instead (PR #160 r1 Minor 2 checks the token's signature first).
    const rawBody = Buffer.from(JSON.stringify({ type: 'DELIVERY_STATUS', obj }));
    await expect(adapter().verifyAndParseEvent(rawBody, {}, query)).rejects.toThrow(
      MalformedEventError,
    );
  });

  // The message has no separators, so a digit could move across a boundary between two fields and
  // leave the digest unchanged. Each such move is refused: the time must be a timestamp, the currency
  // three capitals, and the integration the one this adapter pays on.
  it('refuses a digit moved from the time into the amount, though the digest still holds', async () => {
    const forged = transaction({
      amount_cents: 1_000_002,
      created_at: '024-06-13T11:33:44.592345',
    });
    expect(paymobHmacMessage(forged)).toBe(paymobHmacMessage(transaction()));

    await expect(eventOf(forged)).rejects.toThrow(MalformedEventError);
  });

  it('refuses a digit moved from the integration into the transaction id, or another integration', async () => {
    const forged = transaction({ id: 19_203_646, integration_id: 51_000_001 });
    expect(paymobHmacMessage(forged)).toBe(paymobHmacMessage(transaction()));

    await expect(eventOf(forged)).rejects.toThrow(MalformedEventError);
    await expect(eventOf(transaction({ integration_id: 1 }))).rejects.toThrow(MalformedEventError);
  });

  it('refuses a signed currency that is not three capitals', async () => {
    await expect(eventOf(transaction({ currency: 'EGPx' }))).rejects.toThrow(MalformedEventError);
  });

  it('refuses a signed amount that is not a whole number of piasters', async () => {
    await expect(eventOf(transaction({ amount_cents: 10.5 }))).rejects.toThrow(MalformedEventError);
  });
});

// 006:T013 (R-510, FR-713, FR-719, SC-707): Paymob's token callback ("HMAC for Card Tokens",
// `track2\b-p3\paymob-docs.md` §1): `type` `TOKEN`, the card under `obj`, signed with HMAC-SHA512
// under the HMAC secret over eight fields in this order, the digest in the query's `hmac`.
const SAVED_CARD_INTEGRATION_ID = 1_000_003;
const TOKEN = 'placeholder-card-token';
const HOLDER = 'PLACEHOLDER HOLDER';
const TOKEN_FIELDS = [
  'card_subtype',
  'created_at',
  'email',
  'id',
  'masked_pan',
  'merchant_id',
  'order_id',
  'token',
] as const;

type Card = Record<string, unknown>;

function card(overrides: Card = {}): Card {
  return {
    id: 3_115_421,
    token: TOKEN,
    masked_pan: 'xxxx-xxxx-xxxx-2346',
    merchant_id: 302_852,
    card_subtype: 'MasterCard',
    created_at: '2026-11-24T10:00:00.123456',
    email: BILLING_EMAIL,
    order_id: '217503754',
    user_added: false,
    next_payment_intention: null,
    cardholder_name: HOLDER,
    expiry_month: '12',
    expiry_year: '30',
    ...overrides,
  };
}

/** The token callback's message, written out from the documented order (not the adapter's). */
function tokenMessage(obj: Card): string {
  return TOKEN_FIELDS.map((field) => {
    const value = obj[field];
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  }).join('');
}

function tokenCallback(
  obj: Card,
  secret = HMAC_SECRET,
): { rawBody: Buffer; query: Record<string, string> } {
  const rawBody = Buffer.from(JSON.stringify({ type: 'TOKEN', obj }));
  const hmac = createHmac('sha512', secret).update(tokenMessage(obj)).digest('hex');
  return { rawBody, query: { hmac } };
}

const savingCards = (): PaymobPaymentAdapter =>
  adapter({ savedCardIntegrationId: SAVED_CARD_INTEGRATION_ID });

describe("Paymob's token callback (006:T013, R-510; the saved card)", () => {
  it('takes a token callback whose hmac holds over its eight fields, the card read from them alone', async () => {
    const { rawBody, query } = tokenCallback(card());

    await expect(savingCards().verifyAndParseEvent(rawBody, {}, query)).resolves.toEqual({
      type: 'card_saved',
      providerEventId: 'paymob:3115421:token',
      gatewayOrderId: '217503754',
      token: TOKEN,
      last4: '2346',
      brand: 'MasterCard',
    });
  });

  it('carries the same provider event id when Paymob sends the same token callback again (R-MONEY-8)', async () => {
    const { rawBody, query } = tokenCallback(card());
    const first = await savingCards().verifyAndParseEvent(rawBody, {}, query);
    const again = await savingCards().verifyAndParseEvent(rawBody, {}, query);

    expect(again.providerEventId).toBe(first.providerEventId);
  });

  // PR #160 r1 Minor 2: the signature is checked before «off», so an unsigned body is 401, never 400.
  it('refuses every token callback while no saved-card integration is set (off): signed → malformed, unsigned → signature', async () => {
    const signed = tokenCallback(card());
    const unsigned = tokenCallback(card(), 'another-secret');

    await expect(adapter().verifyAndParseEvent(signed.rawBody, {}, signed.query)).rejects.toThrow(
      MalformedEventError,
    );
    await expect(
      adapter().verifyAndParseEvent(unsigned.rawBody, {}, unsigned.query),
    ).rejects.toThrow(EventSignatureError);
  });

  it('refuses a token callback signed under another secret, or with no hmac', async () => {
    const { rawBody, query } = tokenCallback(card(), 'another-secret');

    await expect(savingCards().verifyAndParseEvent(rawBody, {}, query)).rejects.toThrow(
      EventSignatureError,
    );
    await expect(savingCards().verifyAndParseEvent(rawBody, {}, {})).rejects.toThrow(
      EventSignatureError,
    );
  });

  it.each(TOKEN_FIELDS.map((field) => [field] as const))(
    'refuses a token callback whose %s changed after signing',
    async (field) => {
      const signed = card();
      const { query } = tokenCallback(signed);
      const changed = typeof signed[field] === 'number' ? 9 : 'changed@ijazah.invalid9';
      const rawBody = Buffer.from(
        JSON.stringify({ type: 'TOKEN', obj: card({ [field]: changed }) }),
      );

      await expect(savingCards().verifyAndParseEvent(rawBody, {}, query)).rejects.toThrow(
        EventSignatureError,
      );
    },
  );

  it('refuses a token callback signed over the transaction’s fields instead of its own', async () => {
    const obj = card();
    const rawBody = Buffer.from(JSON.stringify({ type: 'TOKEN', obj }));
    const hmac = createHmac('sha512', HMAC_SECRET).update(paymobHmacMessage(obj)).digest('hex');

    await expect(savingCards().verifyAndParseEvent(rawBody, {}, { hmac })).rejects.toThrow(
      EventSignatureError,
    );
  });

  it('never reads the holder’s name or the expiry: changing them changes nothing, and no event carries them (SC-707)', async () => {
    const plain = tokenCallback(card());
    const other = tokenCallback(
      card({ cardholder_name: 'ANOTHER NAME', expiry_month: '01', expiry_year: '29' }),
    );
    const event = await savingCards().verifyAndParseEvent(plain.rawBody, {}, plain.query);

    await expect(
      savingCards().verifyAndParseEvent(other.rawBody, {}, other.query),
    ).resolves.toEqual(event);
    const carried = JSON.stringify(event);
    expect(carried).not.toContain(HOLDER);
    expect(carried).not.toContain('expiry');
    expect(carried).not.toContain('xxxx');
  });

  it.each([
    ['a masked pan that does not end in four digits', { masked_pan: 'xxxx-xxxx-xxxx-23' }],
    ['an order id that is not a whole number', { order_id: '2175x3754' }],
    ['an empty token', { token: '' }],
    ['no card brand', { card_subtype: '' }],
    ['a transaction id that is not a whole number', { id: 'abc' }],
  ])('refuses, as a signed body it cannot read, %s', async (_case, change) => {
    const { rawBody, query } = tokenCallback(card(change));

    await expect(savingCards().verifyAndParseEvent(rawBody, {}, query)).rejects.toThrow(
      MalformedEventError,
    );
  });

  it('never quotes the body, the token or the hmac in a refusal (R-SEC-2, SC-707)', async () => {
    const unsigned = tokenCallback(card(), 'another-secret');
    const unreadable = tokenCallback(card({ masked_pan: 'none' }));
    const refusals = await Promise.all([
      savingCards()
        .verifyAndParseEvent(unsigned.rawBody, {}, unsigned.query)
        .catch((error: unknown) => error),
      savingCards()
        .verifyAndParseEvent(unreadable.rawBody, {}, unreadable.query)
        .catch((error: unknown) => error),
    ]);

    for (const refusal of refusals) {
      expect(refusal).toBeInstanceOf(Error);
      const text = `${String((refusal as Error).message)} ${String((refusal as Error).stack)}`;
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(HOLDER);
      expect(text).not.toContain(unsigned.query.hmac ?? '');
    }
  });
});

describe('creating a checkout (the Intention API, Unified Checkout)', () => {
  it('sends one intention for the gross on the card integration, authorised by the secret key', async () => {
    const recorder = recordingFetch(intentionAnswer);

    await adapter({ fetch: recorder.fetch }).createCheckout(
      'enr-1',
      piasters(25_000),
      'EGP',
      PAY_BY,
    );

    expect(recorder.requests).toHaveLength(1);
    const [request] = recorder.requests;
    expect(request?.url).toBe('https://accept.paymob.com/v1/intention/');
    expect(request?.method).toBe('POST');
    expect(request?.headers).toMatchObject({
      authorization: `Token ${SECRET_KEY}`,
      'content-type': 'application/json',
    });
    expect(request?.body).toEqual({
      amount: 25_000,
      currency: 'EGP',
      payment_methods: [INTEGRATION_ID],
      items: [{ name: 'Package', amount: 25_000, quantity: 1 }],
      // The platform's email from the option (Paymob refuses "NA" there); the name and phone "NA".
      billing_data: {
        first_name: 'NA',
        last_name: 'NA',
        email: BILLING_EMAIL,
        phone_number: 'NA',
      },
      // From now, 10:00:00.400, to the latest expiry, 10:15:00.900, in whole seconds (900).
      expiration: 900,
      notification_url: NOTIFICATION_URL,
    });
  });

  it("answers the order's id, the hosted page under the public key and client secret, and an expiry no later than the latest", async () => {
    const recorder = recordingFetch(intentionAnswer);

    const checkout = await adapter({ fetch: recorder.fetch }).createCheckout(
      'enr-1',
      piasters(25_000),
      'EGP',
      PAY_BY,
    );

    expect(checkout.gatewayOrderId).toBe('217503754');
    const url = new URL(checkout.checkoutUrl);
    expect(url.origin).toBe('https://eg.checkout.paymob.com');
    expect(url.searchParams.get('publicKey')).toBe(PUBLIC_KEY);
    expect(url.searchParams.get('clientSecret')).toBe('egy_csk_test_placeholder');
    expect(checkout.expiresAt).toEqual(new Date('2026-11-04T10:15:00.000Z'));
    expect(checkout.expiresAt.getTime()).toBeLessThanOrEqual(PAY_BY.getTime());
  });

  // 006:T061 (ADR 0031 D6, D9).
  it('charges another currency on its own integration, the amount and the split in its units', async () => {
    const recorder = recordingFetch(intentionAnswer);

    await adapter({
      fetch: recorder.fetch,
      splitIntegrationId: SPLIT_INTEGRATION_ID,
      currencyIntegrations: { SAR: 1_000_009, KWD: 1_000_010 },
      currencySplitIntegrations: { SAR: 1_000_012 },
    }).createCheckout('enr-1', money('SAR', 7_600).amount_minor, 'SAR', PAY_BY, {
      recipientRef: '600001',
      share_minor: money('SAR', 5_236).amount_minor,
    });

    expect(recorder.requests[0]?.body).toMatchObject({
      amount: 7_600,
      currency: 'SAR',
      payment_methods: [1_000_009],
      items: [{ name: 'Package', amount: 7_600, quantity: 1 }],
      split_amounts: [{ mid: '600001', amount_cents: 5_236, description: 'Package' }],
      split_payment_methods: [1_000_012],
    });
  });

  // 006:T061 (the review at 18280864): the pound's rule (003:T101), and never the pound's integration.
  it('with no split integration of the currency, goes unsplit in test and is refused in live, unsent', async () => {
    const checkout = async (mode: 'test' | 'live') => {
      const recorder = recordingFetch(intentionAnswer);
      const warned: unknown[] = [];
      const answer = await adapter({
        fetch: recorder.fetch,
        mode,
        log: { warn: (fields) => void warned.push(fields) },
        splitIntegrationId: SPLIT_INTEGRATION_ID,
        currencyIntegrations: { SAR: 1_000_009 },
        currencySplitIntegrations: { KWD: 1_000_013 },
      })
        .createCheckout('enr-1', money('SAR', 7_600).amount_minor, 'SAR', PAY_BY, {
          recipientRef: '600001',
          share_minor: money('SAR', 5_236).amount_minor,
        })
        .catch((error: unknown) => error);
      return { answer, warned, requests: recorder.requests };
    };
    const test = await checkout('test');
    expect(test.requests).toHaveLength(1);
    expect(test.requests[0]?.body).not.toHaveProperty('split_payment_methods');
    expect(test.requests[0]?.body).not.toHaveProperty('split_amounts');
    expect(test.warned).toMatchObject([{ reason: 'no_split_integration' }]);
    const live = await checkout('live');
    expect(live.requests).toEqual([]);
    expect(String(live.answer)).toContain('PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS');
  });

  it('refuses a currency with no integration, sending nothing (006:T061)', async () => {
    const recorder = recordingFetch(intentionAnswer);

    await expect(
      adapter({
        fetch: recorder.fetch,
        currencyIntegrations: { KWD: 1_000_010 },
      }).createCheckout('enr-1', money('SAR', 7_600).amount_minor, 'SAR', PAY_BY),
    ).rejects.toThrow(/integration/);
    expect(recorder.requests).toEqual([]);
  });

  it('reads a paid callback of a currency’s integration, in its own units (006:T061)', async () => {
    const { rawBody, query } = callback(
      transaction({ amount_cents: 7_600, currency: 'SAR', integration_id: 1_000_009 }),
    );

    await expect(
      adapter({ currencyIntegrations: { SAR: 1_000_009 } }).verifyAndParseEvent(rawBody, {}, query),
    ).resolves.toMatchObject({ type: 'paid', charged_minor: 7_600, currency: 'SAR' });
    await expect(adapter().verifyAndParseEvent(rawBody, {}, query)).rejects.toThrow(
      MalformedEventError,
    );
  });

  it("splits the teacher's share, not the gross, to the teacher's recipient, on the auth integration (T104)", async () => {
    const recorder = recordingFetch(intentionAnswer);

    await adapter({
      fetch: recorder.fetch,
      splitIntegrationId: SPLIT_INTEGRATION_ID,
    }).createCheckout('enr-1', piasters(25_000), 'EGP', PAY_BY, {
      recipientRef: '600001',
      share_minor: money('EGP', 17_500).amount_minor,
    });

    expect(recorder.requests[0]?.body).toMatchObject({
      amount: 25_000,
      items: [{ name: 'Package', amount: 25_000, quantity: 1 }],
      split_amounts: [{ mid: '600001', amount_cents: 17_500, description: 'Package' }],
      split_payment_methods: [SPLIT_INTEGRATION_ID],
    });
  });

  it('in live mode, refuses a split without the auth integration, sending nothing', async () => {
    const recorder = recordingFetch(intentionAnswer);

    await expect(
      adapter({ fetch: recorder.fetch, mode: 'live' }).createCheckout(
        'enr-1',
        piasters(25_000),
        'EGP',
        PAY_BY,
        { recipientRef: '600001', share_minor: money('EGP', 17_500).amount_minor },
      ),
    ).rejects.toThrow(/PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID/);
    expect(recorder.requests).toEqual([]);
  });

  it('in test mode, sends a payee’s order with no split when no auth integration is set, logging ids and the reason (003:T101)', async () => {
    const recorder = recordingFetch(intentionAnswer);
    const warned: unknown[][] = [];

    await adapter({
      fetch: recorder.fetch,
      log: { warn: (fields, message) => void warned.push([fields, message]) },
    }).createCheckout('enr-1', piasters(25_000), 'EGP', PAY_BY, {
      recipientRef: '600001',
      share_minor: money('EGP', 17_500).amount_minor,
    });

    expect(recorder.requests).toHaveLength(1);
    expect(recorder.requests[0]?.body).not.toHaveProperty('split_amounts');
    expect(recorder.requests[0]?.body).not.toHaveProperty('split_payment_methods');
    expect(warned).toEqual([
      [{ enrollmentId: 'enr-1', reason: 'no_split_integration' }, expect.any(String)],
    ]);
    expect(JSON.stringify(warned)).not.toContain('600001');
  });

  it('in live mode, refuses a checkout that names no payee, sending nothing (003:T101)', async () => {
    const recorder = recordingFetch(intentionAnswer);

    await expect(
      adapter({
        fetch: recorder.fetch,
        mode: 'live',
        splitIntegrationId: SPLIT_INTEGRATION_ID,
      }).createCheckout('enr-1', piasters(25_000), 'EGP', PAY_BY),
    ).rejects.toThrow(/payee/);
    expect(recorder.requests).toEqual([]);
  });

  it('in test mode, sends a checkout that names no payee with no split, as before (003:T101)', async () => {
    const recorder = recordingFetch(intentionAnswer);

    await adapter({ fetch: recorder.fetch }).createCheckout(
      'enr-1',
      piasters(25_000),
      'EGP',
      PAY_BY,
    );

    expect(recorder.requests).toHaveLength(1);
    expect(recorder.requests[0]?.body).not.toHaveProperty('split_amounts');
  });

  it('refuses a latest expiry less than a second away, and a currency that is not three capitals, sending nothing', async () => {
    const recorder = recordingFetch(intentionAnswer);
    const payment = adapter({ fetch: recorder.fetch });

    await expect(
      payment.createCheckout('enr-1', piasters(1), 'EGP', new Date('2026-11-04T10:00:00.900Z')),
    ).rejects.toThrow(RangeError);
    await expect(payment.createCheckout('enr-1', piasters(1), 'egp', PAY_BY)).rejects.toThrow(
      RangeError,
    );
    expect(recorder.requests).toEqual([]);
  });

  it("rejects with the gateway's status alone when it refuses, quoting neither its answer nor the key", async () => {
    const recorder = recordingFetch(() =>
      Promise.resolve(
        Response.json({ detail: 'Integration ID/Name does not exist' }, { status: 404 }),
      ),
    );

    const refusal = await adapter({ fetch: recorder.fetch })
      .createCheckout('enr-1', piasters(1), 'EGP', PAY_BY)
      .catch((error: unknown) => error);

    expect(refusal).toBeInstanceOf(GatewayRequestError);
    expect((refusal as GatewayRequestError).status).toBe(404);
    expect((refusal as Error).message).not.toContain('Integration');
    expect((refusal as Error).message).not.toContain(SECRET_KEY);
  });

  it('rejects an answer it cannot read', async () => {
    const recorder = recordingFetch(() =>
      Promise.resolve(Response.json({ id: 'pi_test_placeholder' }, { status: 201 })),
    );

    await expect(
      adapter({ fetch: recorder.fetch }).createCheckout('enr-1', piasters(1), 'EGP', PAY_BY),
    ).rejects.toMatchObject({ status: 'unreadable' });
  });

  it('gives up after its timeout, aborting the request (R-API rules: every outbound call has one)', async () => {
    let aborted = false;
    const hanging = ((_input: string | URL | Request, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(init.signal?.reason as Error);
        });
      })) as typeof fetch;

    const refusal = await adapter({ fetch: hanging, timeoutMs: 20 })
      .createCheckout('enr-1', piasters(1), 'EGP', PAY_BY)
      .catch((error: unknown) => error);

    expect(aborted).toBe(true);
    expect(refusal).toBeInstanceOf(GatewayRequestError);
    expect((refusal as GatewayRequestError).status).toBe('timeout');
  });

  it('rejects as unreachable when the request fails before an answer', async () => {
    const failing = (() => Promise.reject(new TypeError('fetch failed'))) as typeof fetch;

    await expect(
      adapter({ fetch: failing }).createCheckout('enr-1', piasters(1), 'EGP', PAY_BY),
    ).rejects.toMatchObject({ status: 'unreachable' });
  });
});

describe('the operations the test account does not offer (OPEN-11, settled at contracting)', () => {
  it('cannot cancel an unpaid order, so it answers unsupported and calls nothing (ADR 0010 D6)', async () => {
    const recorder = recordingFetch(intentionAnswer);

    await expect(adapter({ fetch: recorder.fetch }).cancelCheckout('217503754')).resolves.toBe(
      'unsupported',
    );
    expect(recorder.requests).toEqual([]);
  });

  it("refuses the recipient's registration and its status, calling nothing", async () => {
    const recorder = recordingFetch(intentionAnswer);
    const payment = adapter({ fetch: recorder.fetch });

    await expect(
      payment.registerPayoutRecipient('teacher-1', {
        holderName: 'Placeholder',
        method: 'bank_account',
        accountNumber: '0000',
      }),
    ).rejects.toThrow(/contracting/);
    await expect(payment.getRecipientStatus('600001')).rejects.toThrow(/contracting/);
    expect(recorder.requests).toEqual([]);
  });
});
