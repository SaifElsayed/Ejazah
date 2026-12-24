// T015: declared configuration schema. Validated at startup by config.module.ts; on failure the process
// exits naming the value, before traffic (FR-039). Every key in .env.example is declared here and the
// spec asserts the two sets are equal, so neither can drift from the other.
import { Buffer } from 'node:buffer';
import { isIP } from 'node:net';
import { type Currency, isCurrency } from '@ijazah/money';
import { z } from 'zod';
import { columnKeyId } from '../crypto/encryption.js';

const nonEmpty = z.string().min(1);
const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });
const redisUrl = z.url({ protocol: /^rediss?$/ });
const httpUrl = z.url({ protocol: /^https?$/ });

// T001 (Phase 1): one email address, as `SUPPORT_EMAIL` (FR-145) and `EMAIL_FROM` (contracts/ports.md)
// each are. The message never echoes the value (R-SEC-2).
const emailAddress = z.email({ error: 'must be one email address' });

// T001 (contracts/kernel.md, "Session resolution"): the one proxy header whose LAST hop, the one the
// single trusted proxy appended, is the client address; the first hop is written by the client
// itself. A header name and nothing else; set only when exactly one proxy stands in front of the
// API. Absent before launch (research R-18 left the host open), so the socket's peer is used.
const headerName = z
  .string()
  .regex(/^[A-Za-z0-9-]+$/, { error: 'must be one HTTP header name, such as X-Forwarded-For' });

// 002:T147 (W8; contracts/kernel.md): the proxy's own address as the API's socket sees it, the one
// peer whose `TRUSTED_PROXY` header is read; 002:T181 (R2): also the address the API binds to. One IP
// address, v4 or v6, and nothing else.
const ipAddress = z.string().refine((value) => isIP(value) !== 0, {
  error: 'must be one IP address, such as 10.0.0.2',
});

// T001 (contracts/ports.md): the audiences a Google identity token may name, comma-separated.
const googleClientIds = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry !== ''),
  )
  .pipe(z.array(nonEmpty).min(1, { error: 'must list at least one client id' }));

// 32 bytes, base64 (research R-8). Required in EVERY environment; there is no development bypass and no
// unencrypted code path (decided 2026-09-07). The message never echoes the value (R-SEC-2).
const encryptionKey = z
  .base64({ error: 'must be base64 (openssl rand -base64 32)' })
  .refine((value) => Buffer.from(value, 'base64').byteLength === 32, {
    error: 'must decode to exactly 32 bytes (openssl rand -base64 32)',
  });

// T056: a gateway's integration id, a positive whole number as its dashboard shows it.
const integrationId = z.coerce
  .number()
  .int({ error: 'must be a whole number' })
  .positive({ error: 'must be a positive whole number' });

// 006:T056 (ADR 0031 D9): the integrations of the currencies beside the pound, `SAR=1000001,KWD=1000002`.
// Each a currency of `packages/money` named once; the pound's ids have their own keys.
const currencyIntegrations = z.string().transform((text, context) => {
  const integrations: Partial<Record<Currency, number>> = {};
  for (const entry of text.split(',')) {
    const [currency = '', id = '', ...rest] = entry.trim().split('=');
    const number = integrationId.safeParse(id);
    if (
      !isCurrency(currency) ||
      currency === 'EGP' ||
      currency in integrations ||
      !number.success ||
      rest.length > 0
    ) {
      context.addIssue({
        code: 'custom',
        message:
          'must list each currency beside the pound once, as SAR=1000001,KWD=1000002 (the pound has its own key)',
      });
      return z.NEVER;
    }
    integrations[currency] = number.data;
  }
  return integrations;
});

// T056 (R-HONEST-1): the keys the gateway selected by `PAYMENT_GATEWAY=paymob` cannot start without.
const paymobKeys = [
  'PAYMENT_GATEWAY_SECRET_KEY',
  'PAYMENT_GATEWAY_PUBLIC_KEY',
  'PAYMENT_GATEWAY_WEBHOOK_SECRET',
  'PAYMENT_GATEWAY_INTEGRATION_ID',
  'PUBLIC_WEBHOOK_ORIGIN',
] as const;

// T056: what marks a live key from the gateway's dashboard (`sk_live`, `pk_live`, under a region's
// prefix such as `egy_`). 003:T109: in live mode a key must carry it (the rule is "live", so a key of
// a shape nobody named is refused as a test key is), and in test mode no key may.
const paymobLiveMarks = {
  PAYMENT_GATEWAY_SECRET_KEY: 'sk_live',
  PAYMENT_GATEWAY_PUBLIC_KEY: 'pk_live',
} as const;

function isEncryptionKey(value: unknown): value is string {
  return encryptionKey.safeParse(value).success;
}

// 002:T177 (Q-2 (a)): the name the inbox shows beside EMAIL_FROM, which the live sender joins into
// `<name> <address>`. One line of at most 64 characters, with nothing that would end the name or
// the header: no `<`, `>`, `"` and no line break. The message never echoes the value.
const senderName = z
  .string()
  .max(64, { error: 'must be at most 64 characters' })
  .refine((value) => !/[<>"\r\n]/.test(value), {
    error: 'must be one line without <, > or "',
  });

// Scheme and host only, no path, no trailing slash: the value is joined to webhook routes.
// Checks keep running after the URL check fails, so the refine must not throw on garbage.
const origin = httpUrl.refine((value) => URL.canParse(value) && new URL(value).origin === value, {
  error: 'must be a bare origin: scheme and host, no path, no trailing slash',
});

// T136 (FR-076, NFR-SEC-11): the origins a browser may call the API from, as a comma-separated
// list of bare origins; empty or absent is none. A wildcard is refused here, in the schema itself,
// so no configuration can express one: `*`, or `*` inside an origin, which a URL parser accepts as
// a host. Checked before the origin check, so the refusal says why.
const allowedOrigins = z
  .string()
  .transform((value) => value.split(',').map((entry) => entry.trim()))
  .pipe(
    z.array(
      z
        .string()
        .refine((entry) => !entry.includes('*'), {
          error: 'a wildcard origin is refused; list each origin (NFR-SEC-11)',
          abort: true,
        })
        .pipe(origin),
    ),
  );

// T001 adds the sign-in port's and the email port's selectors (contracts/ports.md): each stand-in is
// refused outside development and test as the three Phase 0 ones are, until its live adapter's task
// adds one (T148 adds `live` to `SIGN_IN_PROVIDER`, 002:T177 `resend` to `EMAIL_PROVIDER`). T009 adds
// LiveKit to `VIDEO_PROVIDER`; its stand-in stays refused. 002:T177 takes `SMS_PROVIDER` out: no
// module calls the messaging port (phone sign-up is deferred, ADR 0012), so its stand-in sends
// nothing a hosted server needs.
const standInProviderKeys = [
  'VIDEO_PROVIDER',
  'PUSH_PROVIDER',
  'SIGN_IN_PROVIDER',
  'EMAIL_PROVIDER',
  'EXCHANGE_RATE_PROVIDER',
] as const;

// T009 (research R-302): the keys the provider selected by `VIDEO_PROVIDER=livekit` cannot start
// without. The secret signs the tokens and verifies the webhooks; LiveKit has no other.
const livekitKeys = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const;

/** 002:T290: a phone as a person writes it, shown as written. */
const phoneNumber = z
  .string()
  .regex(/^\+?\d[\d ]{6,18}\d$/, 'a phone number: digits and spaces, a + first at most');

// T009: the LiveKit project's address, which `sessions.join` hands the app (R-302): `wss://` only.
const livekitUrl = z.url({
  protocol: /^wss$/,
  error: "must be the LiveKit project's wss:// address",
});

const s3Keys = [
  'S3_ENDPOINT',
  'S3_BUCKET',
  'S3_REGION',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
] as const;

/** The two modes in which a stand-in adapter may run (T168, review finding SEC-1). */
const standInModes: readonly string[] = ['development', 'test'];

// T023 (B5's watch line; PR #75 review, follow-up 3): the reserved domains an address may carry in
// development and test only, as `.env.example` spells them. Outside those modes an address under
// one is refused as a stand-in is: a copied example would otherwise show the placeholder on four
// screens and send from it. RFC 2606 and RFC 6761 name them.
const reservedTopLevelDomains = /\.(invalid|test|example|localhost)$/;
const reservedExampleDomains = /(^|\.)example\.(com|net|org)$/;
const addressKeys = ['SUPPORT_EMAIL', 'EMAIL_FROM'] as const;

/** Whether `address` is under a reserved domain. */
function isReservedAddress(address: string): boolean {
  const domain = address.slice(address.lastIndexOf('@') + 1).toLowerCase();
  return reservedTopLevelDomains.test(domain) || reservedExampleDomains.test(domain);
}

const envObject = z.object({
  // T168: no default. A configuration copied onto a server without it used to run as development,
  // where every stand-in is accepted; now it is refused naming the key (FR-039, R-HONEST-1).
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  // 002:T181 (Q-7 (a)): the address the API listens on, one IP address. Unset, every interface,
  // which the phone on the same network needs in development; `127.0.0.1` on a host whose proxy
  // runs beside the API (docs/RUNBOOK.md, «Hosted deploy»).
  API_BIND_ADDRESS: ipAddress.optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  // T150 (FR-077): the largest request body either tRPC surface reads; a larger one answers 413.
  // 1 MiB by default. Uploads keep their own limit (NFR-SEC-9).
  MAX_REQUEST_BODY_BYTES: z.coerce.number().int().positive().default(1_048_576),

  // Two roles, two connection strings (research R-5). The owner URL is accepted so a copied .env parses,
  // but the runtime never carries it: config.module.ts strips it from the loaded configuration.
  DATABASE_URL_OWNER: postgresUrl.optional(),
  DATABASE_URL: postgresUrl,
  // T172 (R-DB-8, review finding SC-5): the pool's size and the two session timeouts every
  // connection of the process carries, so no statement runs and no transaction idles without a
  // limit. Milliseconds, as pg sends them to the server.
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
  // 002:T217: the settings reader's own pool, beside DATABASE_POOL_MAX: a process opens the two sums.
  DATABASE_SETTINGS_POOL_MAX: z.coerce.number().int().positive().default(2),
  DATABASE_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
  REDIS_URL: redisUrl,

  // T171 (FR-052): how many queue deliveries the worker runs at once; four unless set.
  QUEUE_CONCURRENCY: z.coerce.number().int().positive().default(4),

  ENCRYPTION_KEY: encryptionKey,
  // T155: the key ENCRYPTION_KEY replaced, set only while a rotation runs. Values written under it
  // stay readable until the `reencrypt-columns` job has written each again under ENCRYPTION_KEY;
  // then it is removed (docs/RUNBOOK.md, "Leaked credential").
  ENCRYPTION_KEY_PREVIOUS: encryptionKey.optional(),

  // Storage is the one port with two real implementations from day one (FR-055).
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_ROOT: nonEmpty.default('.storage'),
  // T095: the API's own origin, which local storage's links start with so a contract's `z.url()`
  // takes them and the panel can fetch them. Unset, a local link stays relative.
  API_PUBLIC_ORIGIN: origin.optional(),
  // 002:T267: the public site's origin, whose `/terms` a mail links; the same pages answer on the
  // API's own, which is used while this is unset.
  WEB_PUBLIC_ORIGIN: origin.optional(),
  S3_ENDPOINT: httpUrl.optional(),
  S3_BUCKET: nonEmpty.optional(),
  S3_REGION: nonEmpty.optional(),
  S3_ACCESS_KEY_ID: nonEmpty.optional(),
  S3_SECRET_ACCESS_KEY: nonEmpty.optional(),

  // Selects the adapter behind the payment port (R-API-4). Real gateway names are added here by their
  // Phase 2 adapter task, together with the DB enum in T059. No default: a deployment must say which
  // gateway it runs (R-HONEST-1). T056 adds Paymob (FR-371, R-221): its secret key authorises the
  // calls, its public key opens the hosted checkout, the webhook secret is its HMAC secret, and the
  // integration ids name the card integration and, for the split, the auth integration.
  PAYMENT_GATEWAY: z.enum(['fake', 'paymob']),
  // 003:T109 (SRS DEC-87, ADR 0025 D7): the payment mode, required, no default, an environment value
  // the owner sets. `test` takes only the gateway's test keys (and the stand-in) and every app shows
  // «نسخة تجريبية»; `live` takes only live keys and the split integration, and every checkout names
  // a payee (T101). Flipping to `live` during the closed test needs no code change.
  PAYMENT_MODE: z.enum(['test', 'live']),
  PAYMENT_GATEWAY_API_KEY: nonEmpty.optional(),
  PAYMENT_GATEWAY_WEBHOOK_SECRET: nonEmpty.optional(),
  PAYMENT_GATEWAY_SECRET_KEY: nonEmpty.optional(),
  PAYMENT_GATEWAY_PUBLIC_KEY: nonEmpty.optional(),
  PAYMENT_GATEWAY_INTEGRATION_ID: integrationId.optional(),
  PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID: integrationId.optional(),
  // 006:T013 (R-510): Paymob's integration a card is saved on, optional in both modes; unset,
  // Paymob's token callback is refused and no card is saved.
  PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID: integrationId.optional(),
  // 006:T014 (R-509; SRS DEC-113): Paymob's Moto integration a saved card is charged on, optional in
  // both modes; the automatic charge runs only with it and PAYMENT_GATEWAY_API_KEY both set.
  PAYMENT_GATEWAY_MOTO_INTEGRATION_ID: integrationId.optional(),
  // 006:T056 (ADR 0031 D9): the other currencies' integrations; a currency absent cannot be charged,
  // and a country paying in it is refused before any order.
  PAYMENT_GATEWAY_CURRENCY_INTEGRATIONS: currencyIntegrations.optional(),
  // 006:T061 (ADR 0031 D9): an order's currency must be its integration's, so the split and the
  // automatic charge have theirs by currency too. With no Moto id the student pays by hand; with no
  // split id an order goes unsplit in test and is refused in live.
  PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS: currencyIntegrations.optional(),
  PAYMENT_GATEWAY_CURRENCY_MOTO_INTEGRATIONS: currencyIntegrations.optional(),

  // Select the adapter behind the video, push and messaging ports (T121, FR-056). Each has only its
  // stand-in until the phase that first calls the port adds its real member (FR-054), so each
  // defaults to it. Every mode but development and test refuses each stand-in below, as it refuses
  // PAYMENT_GATEWAY's (T153, T168). T009 adds LiveKit to the video port (research R-302). T005 of
  // specs/005-certification adds Expo's push service to the push port (R-405); EXPO_ACCESS_TOKEN
  // stays optional, sent only when the project turns it on.
  VIDEO_PROVIDER: z.enum(['fake', 'livekit']).default('fake'),
  PUSH_PROVIDER: z.enum(['fake', 'expo']).default('fake'),
  SMS_PROVIDER: z.enum(['fake']).default('fake'),

  // T001 (Phase 1, contracts/ports.md): the sign-in port and the email port, `fake` the only member
  // of each until the live adapter's task adds it. `EMAIL_FROM` is the sender the stand-in records: a
  // reserved address by default (RFC 2606); the live sender arrives with the provider chosen at launch.
  // 002:T148 (B50): `live` verifies Google's token against Google's published keys, and requires
  // GOOGLE_CLIENT_IDS; Apple waits for iOS (Q-T4 (a)). 002:T177 (SRS DEC-108): `resend` sends through
  // Resend with EMAIL_PROVIDER_KEY, from EMAIL_FROM under EMAIL_FROM_NAME, replies to SUPPORT_EMAIL.
  SIGN_IN_PROVIDER: z.enum(['fake', 'live']).default('fake'),
  EMAIL_PROVIDER: z.enum(['fake', 'resend']).default('fake'),
  EMAIL_FROM: emailAddress.default('no-reply@ijazah.invalid'),
  EMAIL_FROM_NAME: senderName.default('إجازة'),
  // 002:T177: Resend's API key, made on the server by the owner; required with `resend` (below).
  EMAIL_PROVIDER_KEY: nonEmpty.optional(),

  // 006:T055 (SRS DEC-149; ADR 0031 D8): the source of the daily exchange rates. `frankfurter` asks
  // for no key; the stand-in is refused on a hosted server as the others are.
  EXCHANGE_RATE_PROVIDER: z.enum(['fake', 'frankfurter']).default('fake'),

  // T001 (FR-145, ADR 0021 D4): the support address four screens show, served by the public
  // configuration query. Required in every mode, a valid address, no default, never an admin setting.
  SUPPORT_EMAIL: emailAddress,
  // 002:T290 (the owner, 2026-12-24): shown under it in the privacy policy as the app opens it, once set.
  SUPPORT_PHONE: phoneNumber.optional(),

  // 002:T290: the public site on the domain, closed until the owner opens it. Its phone and its store
  // link show once set, the phone being the page's alone (the owner wants none there: the mail is the way
  // to reach us); its place is the pages' own words («الجيزة، مصر») unless given here.
  PUBLIC_SITE: z.enum(['on', 'off']).default('off'),
  PUBLIC_SITE_PHONE: phoneNumber.optional(),
  PUBLIC_SITE_ADDRESS: nonEmpty.optional(),
  PUBLIC_SITE_STORE_URL: z.url({ protocol: /^https$/, hostname: /^play\.google\.com$/ }).optional(),

  // T001 (contracts/kernel.md): the one proxy header the contexts read the client address from, by
  // its last hop; optional in development and test, required on a hosted server (002:T172).
  TRUSTED_PROXY: headerName.optional(),
  // 002:T147: the proxy's own address; the header is read only from it. Required with TRUSTED_PROXY,
  // and on a hosted server (002:T172).
  TRUSTED_PROXY_ADDRESS: ipAddress.optional(),

  // Provider credentials are optional: the suite passes with every one unset (FR-054).
  // T009: LiveKit's, read only while VIDEO_PROVIDER is `livekit` (ADR 0003, the Daily rename).
  LIVEKIT_URL: livekitUrl.optional(),
  LIVEKIT_API_KEY: nonEmpty.optional(),
  LIVEKIT_API_SECRET: nonEmpty.optional(),
  // 004:T084 (SRS DEC-102): the platform's own secret the session media keys are keyed under, never
  // LiveKit's; 32 bytes of base64 (openssl rand -base64 32). Required outside development and test
  // (below); there, unset, the video port derives a stand-in from ENCRYPTION_KEY.
  VIDEO_MEDIA_KEY_SECRET: encryptionKey.optional(),
  SMS_PROVIDER_KEY: nonEmpty.optional(),
  EXPO_ACCESS_TOKEN: nonEmpty.optional(),

  // T008 of specs/005-certification (R-401): the Typst CLI's path, pinned at 0.15.1, which the
  // worker's `render-certificate` job runs. Optional: a missing binary fails the job into its
  // retries, never a request, and the API process never reads it.
  TYPST_BIN: nonEmpty.optional(),

  // T001 (contracts/ports.md): the live sign-in adapter's credentials, each optional and stripped
  // from every test run; nothing reads them while SIGN_IN_PROVIDER is `fake`. 002:T148: `live`
  // requires GOOGLE_CLIENT_IDS (below); no code reads the Apple keys until iOS (Q-T4 (a)).
  GOOGLE_CLIENT_IDS: googleClientIds.optional(),
  APPLE_CLIENT_ID: nonEmpty.optional(),
  APPLE_TEAM_ID: nonEmpty.optional(),
  APPLE_KEY_ID: nonEmpty.optional(),
  APPLE_PRIVATE_KEY: nonEmpty.optional(),

  PUBLIC_WEBHOOK_ORIGIN: origin.optional(),

  ADMIN_ALLOWED_ORIGINS: allowedOrigins.default([]),

  // T066 (research R-110): the Admin panel's own origin, where an invited administrator's password-set
  // link points. Unset, the invite job fails each delivery, visibly, rather than mail a dead link.
  ADMIN_PANEL_ORIGIN: origin.optional(),

  SENTRY_DSN: httpUrl.optional(),
  // 002:T221: where the worker's beat calls every 5 minutes; unset, there is no beat. Never logged.
  WORKER_HEARTBEAT_URL: httpUrl.optional(),
  // R3 T183 (Q-5 (a)): the environment the API's crash reports go to (in place of NODE_ENV's, which
  // has no closed test), and the deploy's release, its git SHA. Unset, NODE_ENV's and none.
  SENTRY_ENVIRONMENT: z.enum(['development', 'closed-test', 'production']).optional(),
  SENTRY_RELEASE: z
    .string()
    .regex(/^[0-9a-f]{7,40}$/i, { error: 'must be a git SHA, 7 to 40 hex characters' })
    .optional(),
});

export const envKeys: readonly string[] = Object.keys(envObject.shape);

// T114 (PR #49 review m1): every key is classified once, here. A provider key is a third-party
// service's credential or location; a platform key is the process's own, its database and queue,
// and which adapter serves a port. `satisfies` makes `tsc` refuse a key of the schema left out, or
// one named that the schema does not have, so a new key cannot arrive unclassified. The test runs
// remove every provider key before any test file loads (`tests/support/no-provider-keys.setup.ts`),
// so the suite never sees one (SC-005).
const envKeyKinds = {
  NODE_ENV: 'platform',
  PORT: 'platform',
  // 002:T181: the process's own listening address, as its port is.
  API_BIND_ADDRESS: 'platform',
  LOG_LEVEL: 'platform',
  MAX_REQUEST_BODY_BYTES: 'platform',
  DATABASE_URL_OWNER: 'platform',
  DATABASE_URL: 'platform',
  DATABASE_POOL_MAX: 'platform',
  DATABASE_SETTINGS_POOL_MAX: 'platform',
  DATABASE_STATEMENT_TIMEOUT_MS: 'platform',
  DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: 'platform',
  REDIS_URL: 'platform',
  QUEUE_CONCURRENCY: 'platform',
  ENCRYPTION_KEY: 'platform',
  ENCRYPTION_KEY_PREVIOUS: 'platform',
  STORAGE_DRIVER: 'platform',
  STORAGE_LOCAL_ROOT: 'platform',
  API_PUBLIC_ORIGIN: 'platform',
  WEB_PUBLIC_ORIGIN: 'platform',
  S3_ENDPOINT: 'provider',
  S3_BUCKET: 'provider',
  S3_REGION: 'provider',
  S3_ACCESS_KEY_ID: 'provider',
  S3_SECRET_ACCESS_KEY: 'provider',
  PAYMENT_GATEWAY: 'platform',
  // 003:T109: the owner's environment value, as the gateway's selection is.
  PAYMENT_MODE: 'platform',
  PAYMENT_GATEWAY_API_KEY: 'provider',
  PAYMENT_GATEWAY_WEBHOOK_SECRET: 'provider',
  PAYMENT_GATEWAY_SECRET_KEY: 'provider',
  PAYMENT_GATEWAY_PUBLIC_KEY: 'provider',
  PAYMENT_GATEWAY_INTEGRATION_ID: 'provider',
  PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID: 'provider',
  PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID: 'provider',
  PAYMENT_GATEWAY_MOTO_INTEGRATION_ID: 'provider',
  PAYMENT_GATEWAY_CURRENCY_INTEGRATIONS: 'provider',
  PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS: 'provider',
  PAYMENT_GATEWAY_CURRENCY_MOTO_INTEGRATIONS: 'provider',
  VIDEO_PROVIDER: 'platform',
  PUSH_PROVIDER: 'platform',
  SMS_PROVIDER: 'platform',
  SIGN_IN_PROVIDER: 'platform',
  EMAIL_PROVIDER: 'platform',
  EXCHANGE_RATE_PROVIDER: 'platform',
  EMAIL_FROM: 'platform',
  // 002:T177: the sender's name is the platform's own; Resend's key is a third party's credential.
  EMAIL_FROM_NAME: 'platform',
  EMAIL_PROVIDER_KEY: 'provider',
  SUPPORT_EMAIL: 'platform',
  SUPPORT_PHONE: 'platform',
  PUBLIC_SITE: 'platform',
  PUBLIC_SITE_PHONE: 'platform',
  PUBLIC_SITE_ADDRESS: 'platform',
  PUBLIC_SITE_STORE_URL: 'platform',
  TRUSTED_PROXY: 'platform',
  TRUSTED_PROXY_ADDRESS: 'platform',
  LIVEKIT_URL: 'provider',
  LIVEKIT_API_KEY: 'provider',
  LIVEKIT_API_SECRET: 'provider',
  // 004:T084: the platform's own secret, no third party's, as ENCRYPTION_KEY is.
  VIDEO_MEDIA_KEY_SECRET: 'platform',
  SMS_PROVIDER_KEY: 'provider',
  EXPO_ACCESS_TOKEN: 'provider',
  // 005:T008: a path on the worker's own machine, no third party's: the template spec reads it in CI.
  TYPST_BIN: 'platform',
  GOOGLE_CLIENT_IDS: 'provider',
  APPLE_CLIENT_ID: 'provider',
  APPLE_TEAM_ID: 'provider',
  APPLE_KEY_ID: 'provider',
  APPLE_PRIVATE_KEY: 'provider',
  PUBLIC_WEBHOOK_ORIGIN: 'provider',
  ADMIN_ALLOWED_ORIGINS: 'platform',
  ADMIN_PANEL_ORIGIN: 'platform',
  SENTRY_DSN: 'provider',
  WORKER_HEARTBEAT_URL: 'provider',
  SENTRY_ENVIRONMENT: 'platform',
  SENTRY_RELEASE: 'platform',
} as const satisfies Record<keyof typeof envObject.shape, 'provider' | 'platform'>;

type EnvKey = keyof typeof envKeyKinds;

function keysOfKind(kind: 'provider' | 'platform'): readonly EnvKey[] {
  return (Object.keys(envKeyKinds) as EnvKey[]).filter((key) => envKeyKinds[key] === kind);
}

/** Credentials and locations of third-party services: what no test run may hold (SC-005). */
export const providerKeys: readonly EnvKey[] = keysOfKind('provider');

/** The platform's own values. */
export const platformKeys: readonly EnvKey[] = keysOfKind('platform');

// Total: object-level checks keep running after a failed URL check, so the input may be unparseable.
// Undefined means "cannot compare"; the base z.url() check already reports the malformed key.
function username(url: string): string | undefined {
  if (!URL.canParse(url)) return undefined;
  try {
    return decodeURIComponent(new URL(url).username);
  } catch {
    return undefined;
  }
}

export const envSchema = envObject.superRefine((env, ctx) => {
  // The runtime never connects as the owner: a runtime URL copied from the owner line would silently
  // undo every revocation the role migration makes (research R-5). The message never echoes a value.
  const appUser = username(env.DATABASE_URL);
  const ownerUser =
    env.DATABASE_URL_OWNER === undefined ? undefined : username(env.DATABASE_URL_OWNER);
  if (
    env.DATABASE_URL_OWNER !== undefined &&
    (env.DATABASE_URL === env.DATABASE_URL_OWNER ||
      (appUser !== undefined && ownerUser !== undefined && appUser === ownerUser))
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['DATABASE_URL'],
      message:
        'must not use the owner role; runtime connects as the application role (research R-5)',
    });
  }

  // A stored value names its key by a one-byte id (T155), so the previous key must not share the
  // current key's. Compared only when both keys are well formed; the key check reports the rest.
  if (
    env.ENCRYPTION_KEY_PREVIOUS !== undefined &&
    isEncryptionKey(env.ENCRYPTION_KEY) &&
    isEncryptionKey(env.ENCRYPTION_KEY_PREVIOUS) &&
    columnKeyId(env.ENCRYPTION_KEY) === columnKeyId(env.ENCRYPTION_KEY_PREVIOUS)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['ENCRYPTION_KEY_PREVIOUS'],
      message:
        'has the same key id as ENCRYPTION_KEY; generate another ENCRYPTION_KEY (openssl rand -base64 32)',
    });
  }

  // The stand-in confirms whatever it is told to, so a deployment running it would take bookings
  // that nobody paid for (R-HONEST-1, T146). Refused here, not in the schema's enum: its rows are
  // real in development and tests (note under T059). The test is "not development or test", never
  // "is production" (T168): a mode added later is refused until it is named as one of the two.
  const standInsAllowed = standInModes.includes(env.NODE_ENV);
  if (!standInsAllowed && env.PAYMENT_GATEWAY === 'fake') {
    ctx.addIssue({
      code: 'custom',
      path: ['PAYMENT_GATEWAY'],
      message: 'the stand-in gateway is refused outside development and test (R-HONEST-1)',
    });
  }

  // 003:T109 (SRS DEC-87): the stand-in confirms whatever it is told to, so it is never live.
  if (env.PAYMENT_GATEWAY === 'fake' && env.PAYMENT_MODE === 'live') {
    ctx.addIssue({
      code: 'custom',
      path: ['PAYMENT_MODE'],
      message: 'live mode is refused on the stand-in gateway (R-HONEST-1, T109)',
    });
  }

  // T056: Paymob cannot start without its keys and the origin its events are sent to. The key is
  // named, never its value (R-SEC-2).
  //
  // 003:T109 (SRS DEC-87, ADR 0025 D7) replaces PR #125's refusal of Paymob outside development and
  // test, and T056's refusal of its test keys there: the payment mode decides, in every NODE_ENV, so
  // the hosted closed test runs the gateway's test keys. Test mode takes no live key, so no real
  // payment is taken while every app says «نسخة تجريبية»; live mode takes only live keys, and the
  // split integration that sends the teacher's share (T104), so no payment settles whole into the
  // platform's own account (R-MONEY-6). The rule is "live" in live mode, never "not test": a key of a
  // shape nobody named is refused there as a test key is.
  if (env.PAYMENT_GATEWAY === 'paymob') {
    for (const key of paymobKeys) {
      if (env[key] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'required when PAYMENT_GATEWAY=paymob (T056)',
        });
      }
    }
    for (const [key, mark] of Object.entries(paymobLiveMarks) as [
      keyof typeof paymobLiveMarks,
      string,
    ][]) {
      const value = env[key];
      if (value === undefined) continue;
      if (env.PAYMENT_MODE === 'test' && value.includes(mark)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `a live key is refused in test mode; set PAYMENT_MODE=live to take it (T109)`,
        });
      }
      if (env.PAYMENT_MODE === 'live' && !value.includes(mark)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `live mode takes only a live key, which carries ${mark} (R-HONEST-1, T109)`,
        });
      }
    }
    if (env.PAYMENT_MODE === 'live' && env.PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID'],
        message:
          "required in live mode: the split sends the teacher's share to the teacher (R-MONEY-6, T104, T109)",
      });
    }
    // 006:T061: the same rule, currency by currency.
    const split = env.PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS ?? {};
    const charged = Object.keys(env.PAYMENT_GATEWAY_CURRENCY_INTEGRATIONS ?? {});
    if (
      env.PAYMENT_MODE === 'live' &&
      charged.some((currency) => !Object.hasOwn(split, currency))
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS'],
        message:
          'must name in live mode every currency of PAYMENT_GATEWAY_CURRENCY_INTEGRATIONS (R-MONEY-6, T109)',
      });
    }
  }

  // 002:T148 (B50): the live sign-in adapter accepts a Google token only for an audience it is
  // given, so it cannot start without one. The key is named, never its value (R-SEC-2).
  if (env.SIGN_IN_PROVIDER === 'live' && env.GOOGLE_CLIENT_IDS === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['GOOGLE_CLIENT_IDS'],
      message: 'required when SIGN_IN_PROVIDER=live (002:T148)',
    });
  }

  // 002:T177 (SRS DEC-108): Resend refuses a request without its key, so the sender cannot start
  // without it, in every mode. The key is named, never its value (R-SEC-2).
  if (env.EMAIL_PROVIDER === 'resend' && env.EMAIL_PROVIDER_KEY === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['EMAIL_PROVIDER_KEY'],
      message: 'required when EMAIL_PROVIDER=resend (002:T177)',
    });
  }

  // T009: LiveKit cannot start without its address, its key and its secret. The key is named, never
  // its value (R-SEC-2).
  if (env.VIDEO_PROVIDER === 'livekit') {
    for (const key of livekitKeys) {
      if (env[key] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'required when VIDEO_PROVIDER=livekit (T009)',
        });
      }
    }
  }

  // The same for the video, push, sign-in and email stand-ins (T153, FR-056): each answers without
  // reaching anyone, so a deployment would hold no lesson, send no notification and deliver no
  // one-time code while reporting success. Each is refused on its own key. The messaging port's is
  // not among them since 002:T177: nothing sends through it.
  if (!standInsAllowed) {
    for (const key of standInProviderKeys) {
      if (env[key] === 'fake') {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'the stand-in is refused outside development and test (FR-056)',
        });
      }
    }
  }

  // 002:T147 (M6): local storage writes the documents and certificates to disk as plaintext, with
  // no encryption at rest, so it is refused where the stand-ins are; the default stays `local`.
  if (!standInsAllowed && env.STORAGE_DRIVER === 'local') {
    ctx.addIssue({
      code: 'custom',
      path: ['STORAGE_DRIVER'],
      message:
        'local storage writes the files to disk as plaintext; refused outside development and test, set STORAGE_DRIVER=s3 (T147)',
    });
  }

  // 002:T147 (W8): the header is trusted only from the proxy's own address, so the header without
  // the address is refused rather than read from any peer. The key is named, never a value.
  if (env.TRUSTED_PROXY !== undefined && env.TRUSTED_PROXY_ADDRESS === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['TRUSTED_PROXY_ADDRESS'],
      message: "required when TRUSTED_PROXY is set: the proxy's own IP address (T147)",
    });
  }

  // 002:T172 (SRS DEC-103): the anonymous paths count the client's address before the platform's
  // budgets, and without the proxy's header every person is the proxy's one address, so a hosted
  // server refuses to start without both keys. Each missing key is named, never a value.
  if (!standInsAllowed) {
    for (const key of ['TRUSTED_PROXY', 'TRUSTED_PROXY_ADDRESS'] as const) {
      if (env[key] === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message:
            "required outside development and test: the client's address is read through the proxy (T172)",
        });
      }
    }
  }

  // 002:T222 (the owner's decision 18): each is optional in development, and a hosted server without
  // one starts and fails its people later: the panel is refused, an invitation and a mail have no link,
  // a certificate is never drawn. Both processes read this schema, so both refuse.
  if (!standInsAllowed) {
    for (const key of [
      'ADMIN_ALLOWED_ORIGINS',
      'ADMIN_PANEL_ORIGIN',
      'API_PUBLIC_ORIGIN',
      'TYPST_BIN',
    ] as const) {
      const value = env[key];
      if (value === undefined || value.length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'required on a hosted server (002:T222)',
        });
      }
    }
  }

  // 004:T084 (SRS DEC-102, NFR-SEC-13): a hosted server keys the session media keys under its own
  // secret, never a stand-in derived from ENCRYPTION_KEY, so it refuses to start without it. The key
  // is named, never a value.
  if (!standInsAllowed && env.VIDEO_MEDIA_KEY_SECRET === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['VIDEO_MEDIA_KEY_SECRET'],
      message:
        'required outside development and test: the session media keys are keyed under it (T084)',
    });
  }

  // 002:T177 (PR #159's review, round 1, follow-up 4): «never the provider's own secret» holds only
  // while the operator copies no other secret into it, so a hosted server refuses the column key's
  // 32 bytes, however spelled, and LiveKit's secret as text. Compared only when well formed, as the
  // key-id check above is; the format checks report the rest. No value is named (R-SEC-2).
  if (!standInsAllowed && env.VIDEO_MEDIA_KEY_SECRET !== undefined) {
    if (
      isEncryptionKey(env.VIDEO_MEDIA_KEY_SECRET) &&
      isEncryptionKey(env.ENCRYPTION_KEY) &&
      Buffer.from(env.VIDEO_MEDIA_KEY_SECRET, 'base64').equals(
        Buffer.from(env.ENCRYPTION_KEY, 'base64'),
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['VIDEO_MEDIA_KEY_SECRET'],
        message:
          "holds ENCRYPTION_KEY's bytes; generate its own (openssl rand -base64 32) (002:T177, PR #159 FU4)",
      });
    }
    if (env.VIDEO_MEDIA_KEY_SECRET === env.LIVEKIT_API_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['VIDEO_MEDIA_KEY_SECRET'],
        message:
          'equals LIVEKIT_API_SECRET; generate its own (openssl rand -base64 32) (002:T177, PR #159 FU4)',
      });
    }
  }

  // T023: a reserved address is for development and test only; the key is named, never the value.
  if (!standInsAllowed) {
    for (const key of addressKeys) {
      if (isReservedAddress(env[key])) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'is under a reserved domain, refused outside development and test (T023)',
        });
      }
    }
  }

  if (env.STORAGE_DRIVER !== 's3') return;
  for (const key of s3Keys) {
    if (env[key] === undefined) {
      ctx.addIssue({ code: 'custom', path: [key], message: 'required when STORAGE_DRIVER=s3' });
    }
  }
});

export type Env = z.infer<typeof envSchema>;
