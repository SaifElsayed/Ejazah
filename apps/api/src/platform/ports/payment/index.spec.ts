// T121: the payment port's entry picks the adapter from `PAYMENT_GATEWAY` and gives the stand-in its
// webhook secret (note under T117): `PAYMENT_GATEWAY_WEBHOOK_SECRET` when it is set, otherwise a
// secret derived from `ENCRYPTION_KEY`, so every process of one deployment verifies what another
// signed and no credential is needed (SC-005).
import { createHmac } from 'node:crypto';
import { money, piasters } from '@ijazah/money';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakePaymentAdapter } from './fake.adapter.js';
import { createPaymentPort, standInCheckoutOf, type PaymentConfig } from './index.js';
import { EventSignatureError, MalformedEventError, type PaymentPort } from './payment.port.js';
import { PaymobPaymentAdapter } from './paymob.adapter.js';

const KEY = Buffer.alloc(32, 7).toString('base64');
const OTHER_KEY = Buffer.alloc(32, 9).toString('base64');
const PAY_BY = new Date('2026-10-08T10:30:00Z');
/** Far enough ahead that an order created now has a lifetime. */
const PAY_BY_LATER = new Date('2099-01-01T00:00:00Z');

const base: PaymentConfig = { PAYMENT_GATEWAY: 'fake', PAYMENT_MODE: 'test', ENCRYPTION_KEY: KEY };

async function paidEventFrom(gateway: FakePaymentAdapter) {
  const { gatewayOrderId } = await gateway.createCheckout('enr-1', piasters(100), 'EGP', PAY_BY);
  return gateway.orderEvent(gatewayOrderId, 'paid');
}

describe('payment selection (T121, FR-056)', () => {
  it('serves the stand-in when PAYMENT_GATEWAY is fake', () => {
    expect(createPaymentPort(base)).toBeInstanceOf(FakePaymentAdapter);
  });

  it('verifies under PAYMENT_GATEWAY_WEBHOOK_SECRET when it is set', async () => {
    const port = createPaymentPort({ ...base, PAYMENT_GATEWAY_WEBHOOK_SECRET: 'configured' });
    const { rawBody, headers } = await paidEventFrom(
      new FakePaymentAdapter({ webhookSecret: 'configured' }),
    );

    await expect(port.verifyAndParseEvent(rawBody, headers)).resolves.toMatchObject({
      type: 'paid',
    });
  });

  it('without it, two processes holding one ENCRYPTION_KEY verify what the other signed', async () => {
    const signer = createPaymentPort(base) as FakePaymentAdapter;
    const { rawBody, headers } = await paidEventFrom(signer);

    await expect(
      createPaymentPort(base).verifyAndParseEvent(rawBody, headers),
    ).resolves.toMatchObject({ type: 'paid' });
    await expect(
      createPaymentPort({ ...base, ENCRYPTION_KEY: OTHER_KEY }).verifyAndParseEvent(
        rawBody,
        headers,
      ),
    ).rejects.toThrow(EventSignatureError);
  });

  it('derives a secret that is not the encryption key itself', async () => {
    const { rawBody, headers } = await paidEventFrom(
      new FakePaymentAdapter({ webhookSecret: KEY }),
    );

    await expect(createPaymentPort(base).verifyAndParseEvent(rawBody, headers)).rejects.toThrow(
      EventSignatureError,
    );
  });
});

it('the stand-in charges every supported currency, and no other (006:T056)', () => {
  const port = createPaymentPort(base);
  const asked = ['EGP', 'SAR', 'KWD', 'EUR', 'USD'];
  expect(asked.filter((currency) => port.canCharge(currency))).toEqual(['EGP', 'SAR', 'KWD']);
});

describe("the stand-in's hosted page (T012, R-213)", () => {
  it('places the page on API_PUBLIC_ORIGIN when it is set', async () => {
    const port = createPaymentPort({ ...base, API_PUBLIC_ORIGIN: 'http://192.168.1.20:3000' });
    const { gatewayOrderId, checkoutUrl } = await port.createCheckout(
      'enr-1',
      piasters(100),
      'EGP',
      PAY_BY,
    );

    expect(checkoutUrl).toBe(`http://192.168.1.20:3000/stand-in/checkout/${gatewayOrderId}`);
  });

  it('hands the page its order operations only when the port is the stand-in', () => {
    const stub: PaymentPort = {
      canCharge: () => false,
      createCheckout: () => Promise.reject(new Error('unused')),
      cancelCheckout: () => Promise.reject(new Error('unused')),
      verifyAndParseEvent: () => Promise.reject(new Error('unused')),
      registerPayoutRecipient: () => Promise.reject(new Error('unused')),
      getRecipientStatus: () => Promise.reject(new Error('unused')),
      chargeSavedCard: () => Promise.reject(new Error('unused')),
      inquireOrder: () => Promise.reject(new Error('unused')),
    };

    expect(standInCheckoutOf(createPaymentPort(base))).toBeDefined();
    expect(standInCheckoutOf(stub)).toBeUndefined();
  });
});

// T056 (FR-371): Paymob from its keys, no value real (R-SEC-1). Its callbacks reach the webhook on
// PUBLIC_WEBHOOK_ORIGIN, which every intention names; no hosted page of the stand-in is mounted.
describe('the gateway (T056)', () => {
  const paymob: PaymentConfig = {
    ...base,
    PAYMENT_GATEWAY: 'paymob',
    PAYMENT_MODE: 'test',
    PAYMENT_GATEWAY_SECRET_KEY: 'egy_sk_test_placeholder',
    PAYMENT_GATEWAY_PUBLIC_KEY: 'egy_pk_test_placeholder',
    PAYMENT_GATEWAY_WEBHOOK_SECRET: 'hmac-placeholder',
    PAYMENT_GATEWAY_INTEGRATION_ID: 1_000_001,
    PUBLIC_WEBHOOK_ORIGIN: 'https://tunnel.example.com',
    SUPPORT_EMAIL: 'support@ijazah.invalid',
  };

  // 006:T056 (ADR 0031 D9): no SAR integration, no Saudi payment.
  it('charges the pound and the currencies an integration is listed for (006:T056)', () => {
    const charged = (config: PaymentConfig) =>
      ['EGP', 'SAR', 'KWD', 'constructor'].filter((currency) =>
        createPaymentPort(config).canCharge(currency),
      );
    expect(charged(paymob)).toEqual(['EGP']);
    const listed = { ...paymob, PAYMENT_GATEWAY_CURRENCY_INTEGRATIONS: { SAR: 1_000_005 } };
    expect(charged(listed)).toEqual(['EGP', 'SAR']);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('serves Paymob when PAYMENT_GATEWAY is paymob, and hands no hosted page to the stand-in route', () => {
    const port = createPaymentPort(paymob);

    expect(port).toBeInstanceOf(PaymobPaymentAdapter);
    expect(standInCheckoutOf(port)).toBeUndefined();
  });

  it('names the webhook on PUBLIC_WEBHOOK_ORIGIN as every intention’s callback address', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', (_url: URL, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return Promise.resolve(
        Response.json({ client_secret: 'csk', intention_order_id: 1 }, { status: 201 }),
      );
    });

    await createPaymentPort(paymob).createCheckout('enr-1', piasters(100), 'EGP', PAY_BY_LATER);

    expect(bodies).toMatchObject([
      {
        notification_url: 'https://tunnel.example.com/webhooks/payment',
        payment_methods: [1_000_001],
        billing_data: { email: 'support@ijazah.invalid' },
      },
    ]);
  });

  it.each([
    'PAYMENT_GATEWAY_SECRET_KEY',
    'PAYMENT_GATEWAY_PUBLIC_KEY',
    'PAYMENT_GATEWAY_WEBHOOK_SECRET',
    'PAYMENT_GATEWAY_INTEGRATION_ID',
    'PUBLIC_WEBHOOK_ORIGIN',
    'SUPPORT_EMAIL',
  ] as const)('refuses to build Paymob without %s, naming it', (key) => {
    const { [key]: _omitted, ...config } = paymob;

    expect(() => createPaymentPort(config)).toThrow(key);
  });

  it('hands Paymob the payment mode: live refuses a checkout with no payee, sending nothing (003:T109, T101)', async () => {
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', (_url: URL, init: RequestInit) => {
      sent.push(init.body);
      return Promise.resolve(
        Response.json({ client_secret: 'csk', intention_order_id: 1 }, { status: 201 }),
      );
    });
    const live = createPaymentPort({
      ...paymob,
      PAYMENT_MODE: 'live',
      PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID: 1_000_002,
    });

    await expect(live.createCheckout('enr-1', piasters(100), 'EGP', PAY_BY_LATER)).rejects.toThrow(
      /payee/,
    );
    expect(sent).toEqual([]);
  });

  // 006:T013 (R-510): Paymob's token callback is taken only with the saved-card integration set,
  // signed as `paymob.adapter.spec.ts` signs it (HMAC-SHA512 over the eight fields, in the query).
  it('hands Paymob the saved-card integration: a signed token callback is taken only with it (006:T013)', async () => {
    const obj = {
      card_subtype: 'MasterCard',
      created_at: '2026-11-24T10:00:00.123456',
      email: 'support@ijazah.invalid',
      id: 3_115_421,
      masked_pan: 'xxxx-xxxx-xxxx-2346',
      merchant_id: 302_852,
      order_id: '217503754',
      token: 'placeholder-card-token',
    };
    const rawBody = Buffer.from(JSON.stringify({ type: 'TOKEN', obj }));
    const hmac = createHmac('sha512', 'hmac-placeholder')
      .update(Object.values(obj).map(String).join(''))
      .digest('hex');
    const saving = createPaymentPort({
      ...paymob,
      PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID: 1_000_003,
    });

    await expect(saving.verifyAndParseEvent(rawBody, {}, { hmac })).resolves.toMatchObject({
      type: 'card_saved',
      gatewayOrderId: '217503754',
      last4: '2346',
    });
    await expect(
      createPaymentPort(paymob).verifyAndParseEvent(rawBody, {}, { hmac }),
    ).rejects.toBeInstanceOf(MalformedEventError);
  });

  // 006:T014 (Q-11 (a)): the inquiry's auth token is made from PAYMENT_GATEWAY_API_KEY; without it
  // the live inquiry is off and sends nothing.
  it('hands Paymob the API key: the inquiry asks with it, and sends nothing without it (006:T014)', async () => {
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', (_url: URL, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return Promise.resolve(Response.json({ detail: 'refused' }, { status: 403 }));
    });

    await expect(createPaymentPort(paymob).inquireOrder('217503754')).resolves.toEqual({
      answer: 'no_answer',
    });
    expect(sent).toEqual([]);
    await createPaymentPort({
      ...paymob,
      PAYMENT_GATEWAY_API_KEY: 'placeholder-api-key',
    }).inquireOrder('217503754');
    expect(sent).toEqual([{ api_key: 'placeholder-api-key' }]);
  });

  // 006:T014 (Q-b1 (a) as adjusted): the automatic charge runs on PAYMENT_GATEWAY_MOTO_INTEGRATION_ID,
  // and only with PAYMENT_GATEWAY_API_KEY set too; with either missing it is off and sends nothing.
  const charge = (config: PaymentConfig) =>
    createPaymentPort(config).chargeSavedCard(
      'pay-1',
      piasters(100),
      'EGP',
      PAY_BY_LATER,
      'placeholder-card-token',
      undefined,
      () => Promise.resolve(true),
    );

  it('hands Paymob the Moto integration: with the API key the charge is sent on it (006:T014)', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', (_url: URL, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return Promise.resolve(Response.json({ detail: 'refused' }, { status: 400 }));
    });

    await expect(
      charge({
        ...paymob,
        PAYMENT_GATEWAY_MOTO_INTEGRATION_ID: 1_000_004,
        PAYMENT_GATEWAY_API_KEY: 'placeholder-api-key',
      }),
    ).resolves.toEqual({ step: 'order_unanswered' });
    expect(bodies).toMatchObject([{ payment_methods: [1_000_004] }]);
  });

  // 006:T061 (the review at 18280864): each currency's own Moto and split integrations reach Paymob.
  it('hands Paymob the currencies’ Moto and split integrations', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', (_url: URL, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return Promise.resolve(Response.json({ detail: 'refused' }, { status: 400 }));
    });
    await createPaymentPort({
      ...paymob,
      PAYMENT_GATEWAY_API_KEY: 'placeholder-api-key',
      PAYMENT_GATEWAY_CURRENCY_MOTO_INTEGRATIONS: { SAR: 1_000_014 },
      PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS: { SAR: 1_000_012 },
    }).chargeSavedCard(
      'pay-1',
      money('SAR', 7_600).amount_minor,
      'SAR',
      new Date('2099-01-01T00:00:00Z'),
      'token',
      { recipientRef: '600001', share_minor: money('SAR', 5_236).amount_minor },
      () => Promise.resolve(true),
    );
    expect(bodies).toMatchObject([
      { payment_methods: [1_000_014], split_payment_methods: [1_000_012] },
    ]);
  });

  it.each([
    ['neither', {}],
    ['the Moto integration alone', { PAYMENT_GATEWAY_MOTO_INTEGRATION_ID: 1_000_004 }],
    ['the API key alone', { PAYMENT_GATEWAY_API_KEY: 'placeholder-api-key' }],
  ])('refuses the charge charge_off, sending nothing, with %s set (006:T014)', async (_, keys) => {
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', (_url: URL, init: RequestInit) => {
      sent.push(init.body);
      return Promise.resolve(Response.json({}, { status: 201 }));
    });

    await expect(
      charge({ ...paymob, PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID: 1_000_003, ...keys }),
    ).rejects.toMatchObject({ name: 'ChargeRefusedError', reason: 'charge_off' });
    expect(sent).toEqual([]);
  });

  it('hands Paymob the logger: a test-mode payee with no split integration writes one warn line (003:T101)', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(
        Response.json({ client_secret: 'csk', intention_order_id: 1 }, { status: 201 }),
      ),
    );
    const warned: unknown[] = [];
    const port = createPaymentPort(paymob, { warn: (fields: object) => void warned.push(fields) });

    await port.createCheckout('enr-1', piasters(100), 'EGP', PAY_BY_LATER, {
      recipientRef: '600001',
      share_minor: money('EGP', 70).amount_minor,
    });
    expect(warned).toEqual([{ enrollmentId: 'enr-1', reason: 'no_split_integration' }]);
  });
});
