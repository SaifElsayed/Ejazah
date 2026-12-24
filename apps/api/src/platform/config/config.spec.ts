import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigError, loadConfig, loadConfigOrExit } from './config.module.js';
import { columnKeyId } from '../crypto/encryption.js';
import { envKeys, platformKeys, providerKeys } from './env.schema.js';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');

// 32 zero bytes, base64. A stand-in shape, never a real key (R-SEC-1).
const thirtyTwoBytesBase64 = Buffer.alloc(32).toString('base64');

const validEnv: Record<string, string> = {
  NODE_ENV: 'test',
  PORT: '3000',
  LOG_LEVEL: 'debug',
  DATABASE_URL_OWNER: 'postgresql://ijazah_owner:owner@localhost:5432/ijazah',
  DATABASE_URL: 'postgresql://ijazah_app:app@localhost:5432/ijazah',
  REDIS_URL: 'redis://localhost:6379',
  ENCRYPTION_KEY: thirtyTwoBytesBase64,
  STORAGE_DRIVER: 'local',
  STORAGE_LOCAL_ROOT: '.storage',
  PAYMENT_GATEWAY: 'fake',
  // 003:T109 (SRS DEC-87): required, no default; the stand-in runs only in test mode.
  PAYMENT_MODE: 'test',
  SUPPORT_EMAIL: 'support@ijazah.invalid',
};

function without(env: Record<string, string>, ...keys: string[]): Record<string, string> {
  const copy = { ...env };
  for (const key of keys) delete copy[key];
  return copy;
}

describe('env.schema (T015, FR-039)', () => {
  it('covers exactly the keys .env.example names, so the two cannot drift', () => {
    const example = readFileSync(resolve(repositoryRoot, '.env.example'), 'utf8');
    const exampleKeys = example
      .split('\n')
      .map((line) => /^([A-Z0-9_]+)=/.exec(line)?.[1])
      .filter((key): key is string => key !== undefined)
      .sort();

    expect([...envKeys].sort()).toEqual(exampleKeys);
  });

  it('names the two values T010 left unnamed', () => {
    expect(envKeys).toContain('PUBLIC_WEBHOOK_ORIGIN');
    // T009: LiveKit has no separate webhook secret; its API secret verifies the video webhook (R-302).
    expect(envKeys).toContain('LIVEKIT_API_SECRET');
  });

  it('accepts the stand-in adapter and refuses an unknown gateway naming the key, never the value', () => {
    expect(loadConfig(validEnv).PAYMENT_GATEWAY).toBe('fake');

    const unknown = 'not-a-gateway-xyz';
    let failure: unknown;
    try {
      loadConfig({ ...validEnv, PAYMENT_GATEWAY: unknown });
    } catch (error: unknown) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(ConfigError);
    const configError = failure as ConfigError;
    expect(configError.offendingKeys).toEqual(['PAYMENT_GATEWAY']);
    expect(configError.message).toContain('PAYMENT_GATEWAY');
    expect(configError.message).not.toContain(unknown);
  });

  // T168 (review finding SEC-1): a stand-in confirms whatever it is told, so it is accepted only
  // where NODE_ENV says development or test, and refused in every other mode, not only the one
  // named `production`. The enum admits one other mode today; the rule is written as "not the two".
  const modesOutsideDevelopmentAndTest = ['production'];

  it('refuses the payment stand-in in every mode but development and test, naming PAYMENT_GATEWAY (T146, T168, R-HONEST-1)', () => {
    for (const nodeEnv of modesOutsideDevelopmentAndTest) {
      let failure: unknown;
      try {
        loadConfig({ ...validEnv, NODE_ENV: nodeEnv });
      } catch (error: unknown) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(ConfigError);
      // Beside the other stand-ins' keys (T153), which such a configuration also refuses.
      expect((failure as ConfigError).offendingKeys).toContain('PAYMENT_GATEWAY');
      expect((failure as ConfigError).message).toMatch(/PAYMENT_GATEWAY \(the stand-in gateway/);
    }

    for (const nodeEnv of ['development', 'test']) {
      expect(loadConfig({ ...validEnv, NODE_ENV: nodeEnv }).PAYMENT_GATEWAY).toBe('fake');
    }
  });

  // T153 (FR-056): the video, push and messaging stand-ins are refused as the payment one is
  // (T146), each on its own key, in every mode but development and test (T168). While every key's
  // only member is `fake`, such a configuration also carries PAYMENT_GATEWAY's refusal, so each case
  // asserts its key is among the offending ones; development and test accept every stand-in.
  // T001 (Phase 1) adds the sign-in and email selectors to the same rule (contracts/ports.md).
  // 002:T177: SMS_PROVIDER leaves it (the case below): no module calls the messaging port.
  // 006:T055: the exchange rates' selector joins it.
  it.each([
    'VIDEO_PROVIDER',
    'PUSH_PROVIDER',
    'SIGN_IN_PROVIDER',
    'EMAIL_PROVIDER',
    'EXCHANGE_RATE_PROVIDER',
  ] as const)(
    'refuses %s=fake in every mode but development and test, naming the key (T153, T168, T001)',
    (key) => {
      for (const nodeEnv of modesOutsideDevelopmentAndTest) {
        for (const value of [{ [key]: 'fake' }, {}]) {
          let failure: unknown;
          try {
            loadConfig({ ...validEnv, NODE_ENV: nodeEnv, ...value });
          } catch (error: unknown) {
            failure = error;
          }
          expect(failure).toBeInstanceOf(ConfigError);
          expect((failure as ConfigError).offendingKeys).toContain(key);
          expect((failure as ConfigError).message).toMatch(new RegExp(`${key} \\(the stand-in`));
        }
      }

      for (const nodeEnv of ['development', 'test']) {
        const config = loadConfig({ ...validEnv, NODE_ENV: nodeEnv, [key]: 'fake' });
        expect(config[key]).toBe('fake');
      }
    },
  );

  // 002:T177 (the full-codebase review's M5, L5-4): the messaging port has only its stand-in and
  // no module calls it (phone sign-up is deferred, ADR 0012), so a hosted server is no longer
  // refused for it; SMS_PROVIDER stays `fake` only, with its port.
  it('takes SMS_PROVIDER=fake, named or by default, on a hosted server: the unused port is out of the stand-in check (002:T177)', () => {
    for (const nodeEnv of modesOutsideDevelopmentAndTest) {
      for (const value of [{ SMS_PROVIDER: 'fake' }, {}]) {
        let offending: readonly string[] = [];
        try {
          loadConfig({ ...validEnv, NODE_ENV: nodeEnv, ...value });
        } catch (error: unknown) {
          if (!(error instanceof ConfigError)) throw error;
          // Production still refuses the other stand-ins of `validEnv`; none is the messaging port's.
          offending = error.offendingKeys;
        }
        expect(offending).not.toContain('SMS_PROVIDER');
      }
    }
    expect(loadConfig(validEnv).SMS_PROVIDER).toBe('fake');
  });

  // 002:T147 (M6): local storage writes the PDFs to disk as plaintext, so it is refused outside
  // development and test as the stand-ins are, with its own message; the default stays `local`, so
  // a configuration that names no driver is refused there too.
  it('refuses STORAGE_DRIVER=local, named or by default, in every mode but development and test, with its own message (T147)', () => {
    for (const nodeEnv of modesOutsideDevelopmentAndTest) {
      for (const env of [
        { ...validEnv, NODE_ENV: nodeEnv },
        without({ ...validEnv, NODE_ENV: nodeEnv }, 'STORAGE_DRIVER'),
      ]) {
        let failure: unknown;
        try {
          loadConfig(env);
        } catch (error: unknown) {
          failure = error;
        }
        expect(failure).toBeInstanceOf(ConfigError);
        expect((failure as ConfigError).offendingKeys).toContain('STORAGE_DRIVER');
        expect((failure as ConfigError).message).toMatch(
          /STORAGE_DRIVER \(local storage writes the files to disk as plaintext/,
        );
      }
    }
  });

  it('takes STORAGE_DRIVER=local in development and test, and s3 with its keys in every mode (T147)', () => {
    for (const nodeEnv of ['development', 'test']) {
      expect(loadConfig({ ...validEnv, NODE_ENV: nodeEnv }).STORAGE_DRIVER).toBe('local');
      expect(
        loadConfig(without({ ...validEnv, NODE_ENV: nodeEnv }, 'STORAGE_DRIVER')).STORAGE_DRIVER,
      ).toBe('local');
    }
    const s3 = {
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: 'https://s3.storage-placeholder.example.net',
      S3_BUCKET: 'ijazah-placeholder',
      S3_REGION: 'eu-west-3',
      S3_ACCESS_KEY_ID: 'AKIAPLACEHOLDER',
      S3_SECRET_ACCESS_KEY: 'secret-placeholder',
    };
    for (const nodeEnv of ['development', 'test', ...modesOutsideDevelopmentAndTest]) {
      let offending: readonly string[] = [];
      try {
        expect(loadConfig({ ...validEnv, ...s3, NODE_ENV: nodeEnv }).STORAGE_DRIVER).toBe('s3');
      } catch (error: unknown) {
        if (!(error instanceof ConfigError)) throw error;
        // Production also refuses the other ports' stand-ins (T153); none of them is storage's.
        offending = error.offendingKeys;
      }
      for (const key of Object.keys(s3)) expect(offending, nodeEnv).not.toContain(key);
    }
  });

  // T168 (review finding SEC-1): a configuration copied onto a server without NODE_ENV used to
  // default to development, where every stand-in is accepted. There is no default now.
  it('refuses a configuration without NODE_ENV, naming it, and one naming a mode it does not know', () => {
    let failure: unknown;
    try {
      loadConfig(without(validEnv, 'NODE_ENV'));
    } catch (error: unknown) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(ConfigError);
    expect((failure as ConfigError).offendingKeys).toEqual(['NODE_ENV']);
    expect((failure as ConfigError).message).toMatch(/NODE_ENV/);

    expect(() => loadConfig({ ...validEnv, NODE_ENV: '' })).toThrow(/NODE_ENV/);
    expect(() => loadConfig({ ...validEnv, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
    expect(() => loadConfig({ ...validEnv, NODE_ENV: 'staging' })).not.toThrow(/staging/);
  });
});

describe('loadConfig (T015, FR-039)', () => {
  it('parses a valid environment', () => {
    const config = loadConfig(validEnv);

    expect(config.NODE_ENV).toBe('test');
    expect(config.PORT).toBe(3000);
    expect(config.DATABASE_URL).toBe(validEnv['DATABASE_URL']);
    expect(config.STORAGE_DRIVER).toBe('local');
    expect(config.PAYMENT_GATEWAY).toBe('fake');
  });

  it('passes with every provider variable unset, so the suite needs no credential (FR-054)', () => {
    const config = loadConfig(
      without(
        validEnv,
        'PAYMENT_GATEWAY_API_KEY',
        'PAYMENT_GATEWAY_WEBHOOK_SECRET',
        'LIVEKIT_URL',
        'LIVEKIT_API_KEY',
        'LIVEKIT_API_SECRET',
        'SMS_PROVIDER_KEY',
        'EXPO_ACCESS_TOKEN',
        'S3_ACCESS_KEY_ID',
        'SENTRY_DSN',
        'PUBLIC_WEBHOOK_ORIGIN',
        'GOOGLE_CLIENT_IDS',
        'APPLE_CLIENT_ID',
        'APPLE_TEAM_ID',
        'APPLE_KEY_ID',
        'APPLE_PRIVATE_KEY',
      ),
    );

    expect(config.PAYMENT_GATEWAY_API_KEY).toBeUndefined();
    expect(config.LIVEKIT_API_SECRET).toBeUndefined();
    expect(config.GOOGLE_CLIENT_IDS).toBeUndefined();
    expect(config.APPLE_PRIVATE_KEY).toBeUndefined();
  });

  it('applies the declared defaults when a defaulted value is absent', () => {
    // NODE_ENV has no default (T168): it is in `validEnv` and stays.
    const config = loadConfig(
      without(validEnv, 'PORT', 'LOG_LEVEL', 'STORAGE_DRIVER', 'STORAGE_LOCAL_ROOT'),
    );

    expect(config.NODE_ENV).toBe('test');
    expect(config.PORT).toBe(3000);
    expect(config.LOG_LEVEL).toBe('info');
    expect(config.STORAGE_DRIVER).toBe('local');
    expect(config.STORAGE_LOCAL_ROOT).toBe('.storage');
  });

  it('treats an empty value as unset, as a copied .env.example leaves it', () => {
    const config = loadConfig({ ...validEnv, SENTRY_DSN: '', LIVEKIT_API_KEY: '' });

    expect(config.SENTRY_DSN).toBeUndefined();
    expect(config.LIVEKIT_API_KEY).toBeUndefined();
  });

  it('requires ENCRYPTION_KEY in every environment, development included, naming it', () => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      const env = without({ ...validEnv, NODE_ENV: nodeEnv }, 'ENCRYPTION_KEY');

      expect(() => loadConfig(env)).toThrow(ConfigError);
      expect(() => loadConfig(env)).toThrow(/ENCRYPTION_KEY/);
    }
  });

  it('refuses an ENCRYPTION_KEY that is not 32 bytes of base64, naming it', () => {
    const shortKey = Buffer.alloc(16).toString('base64');

    expect(() => loadConfig({ ...validEnv, ENCRYPTION_KEY: shortKey })).toThrow(/ENCRYPTION_KEY/);
    expect(() => loadConfig({ ...validEnv, ENCRYPTION_KEY: 'not base64!' })).toThrow(
      /ENCRYPTION_KEY/,
    );
  });

  // T155: the previous key, held only while a rotation runs.
  it('accepts no ENCRYPTION_KEY_PREVIOUS, or an empty one, as no rotation running', () => {
    expect(loadConfig(validEnv).ENCRYPTION_KEY_PREVIOUS).toBeUndefined();
    expect(
      loadConfig({ ...validEnv, ENCRYPTION_KEY_PREVIOUS: '' }).ENCRYPTION_KEY_PREVIOUS,
    ).toBeUndefined();
  });

  it('carries an ENCRYPTION_KEY_PREVIOUS of 32 bytes of base64 beside ENCRYPTION_KEY', () => {
    const previous = Buffer.alloc(32, 9).toString('base64');
    const config = loadConfig({ ...validEnv, ENCRYPTION_KEY_PREVIOUS: previous });

    expect(config.ENCRYPTION_KEY_PREVIOUS).toBe(previous);
    expect(config.ENCRYPTION_KEY).toBe(thirtyTwoBytesBase64);
  });

  it('refuses an ENCRYPTION_KEY_PREVIOUS that is not 32 bytes of base64, naming it', () => {
    const shortKey = Buffer.alloc(16).toString('base64');

    expect(() => loadConfig({ ...validEnv, ENCRYPTION_KEY_PREVIOUS: shortKey })).toThrow(
      /ENCRYPTION_KEY_PREVIOUS/,
    );
    expect(() => loadConfig({ ...validEnv, ENCRYPTION_KEY_PREVIOUS: 'not base64!' })).toThrow(
      /ENCRYPTION_KEY_PREVIOUS/,
    );
  });

  it('refuses an ENCRYPTION_KEY_PREVIOUS that shares the key id of ENCRYPTION_KEY, echoing neither', () => {
    const current = validEnv['ENCRYPTION_KEY'] ?? '';
    // A key id is one byte, so a few thousand candidate keys hold one that shares it.
    const shared = [...Array(4096).keys()]
      .map((counter) => {
        const key = Buffer.alloc(32);
        key.writeUInt32BE(counter + 1);
        return key.toString('base64');
      })
      .find((key) => columnKeyId(key) === columnKeyId(current));
    let message = '';
    try {
      loadConfig({ ...validEnv, ENCRYPTION_KEY_PREVIOUS: shared ?? current });
    } catch (error: unknown) {
      message = String(error);
    }

    expect(shared).toBeDefined();
    expect(message).toMatch(/ENCRYPTION_KEY_PREVIOUS/);
    expect(message).toMatch(/key id/);
    expect(message).not.toContain(current);
    expect(message).not.toContain(shared);
    expect(() => loadConfig({ ...validEnv, ENCRYPTION_KEY_PREVIOUS: current })).toThrow(/key id/);
  });

  it('refuses a malformed PORT, naming it', () => {
    expect(() => loadConfig({ ...validEnv, PORT: 'abc' })).toThrow(/PORT/);
    expect(() => loadConfig({ ...validEnv, PORT: '70000' })).toThrow(/PORT/);
  });

  it('refuses a missing runtime DATABASE_URL, naming it', () => {
    expect(() => loadConfig(without(validEnv, 'DATABASE_URL'))).toThrow(/DATABASE_URL/);
  });

  it('never carries the owner connection string into the runtime (research R-5)', () => {
    const config = loadConfig(validEnv);

    expect(config).not.toHaveProperty('DATABASE_URL_OWNER');
    expect(JSON.stringify(config)).not.toContain('ijazah_owner');
  });

  it('starts without DATABASE_URL_OWNER, which only db:migrate and the pipeline carry', () => {
    expect(() => loadConfig(without(validEnv, 'DATABASE_URL_OWNER'))).not.toThrow();
  });

  describe('the runtime URL never carries the owner role (research R-5)', () => {
    const ownerUrl = validEnv['DATABASE_URL_OWNER'] as string;

    it('refuses a DATABASE_URL whose username is the owner username, naming DATABASE_URL only', () => {
      const env = {
        ...validEnv,
        DATABASE_URL: 'postgresql://ijazah_owner:other@db.internal:5432/ijazah',
      };

      let message = '';
      try {
        loadConfig(env);
      } catch (error: unknown) {
        message = error instanceof Error ? error.message : String(error);
      }

      expect(message).toMatch(/DATABASE_URL \(/);
      expect(message).not.toMatch(/DATABASE_URL_OWNER/);
      expect(message).not.toContain('ijazah_owner');
      expect(message).not.toContain('other');
    });

    it('refuses a DATABASE_URL identical to DATABASE_URL_OWNER', () => {
      expect(() => loadConfig({ ...validEnv, DATABASE_URL: ownerUrl })).toThrow(/DATABASE_URL/);
    });

    it('accepts two URLs with different usernames', () => {
      expect(() => loadConfig(validEnv)).not.toThrow();
    });

    it('accepts any application URL when the owner URL is absent', () => {
      expect(() =>
        loadConfig({ ...without(validEnv, 'DATABASE_URL_OWNER'), DATABASE_URL: ownerUrl }),
      ).not.toThrow();
    });

    // A malformed string must surface as ConfigError, never as a raw TypeError/URIError whose crash
    // output would print the credential-bearing input (FR-039, R-SEC-2).
    function failure(env: Record<string, string>): ConfigError {
      try {
        loadConfig(env);
      } catch (error: unknown) {
        if (error instanceof ConfigError) return error;
        throw error;
      }
      throw new Error('expected loadConfig to throw');
    }

    it('reports an unparseable DATABASE_URL as ConfigError naming the key, not the value', () => {
      const error = failure({ ...validEnv, DATABASE_URL: 'garbage' });
      expect(error.offendingKeys).toEqual(['DATABASE_URL']);
      expect(error.message).not.toContain('garbage');
    });

    it('reports an unparseable DATABASE_URL_OWNER as ConfigError naming only that key', () => {
      const error = failure({ ...validEnv, DATABASE_URL_OWNER: 'garbage' });
      expect(error.offendingKeys).toEqual(['DATABASE_URL_OWNER']);
      expect(error.message).not.toContain('garbage');
    });

    it('survives a username that is not valid percent-encoding', () => {
      const badUser = 'postgresql://%zz:secret@localhost:5432/ijazah';
      expect(() => loadConfig({ ...validEnv, DATABASE_URL: badUser })).not.toThrow(URIError);
      let message = '';
      try {
        loadConfig({ ...validEnv, DATABASE_URL: badUser });
      } catch (error: unknown) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).not.toContain('secret');
    });
  });

  it('requires every S3 value when the storage driver is s3 (FR-055)', () => {
    const s3Env = { ...validEnv, STORAGE_DRIVER: 's3', S3_BUCKET: 'ijazah' };

    expect(() => loadConfig(s3Env)).toThrow(/S3_ENDPOINT/);
    expect(() => loadConfig(s3Env)).toThrow(/S3_REGION/);
    expect(() => loadConfig(s3Env)).toThrow(/S3_ACCESS_KEY_ID/);
    expect(() => loadConfig(s3Env)).toThrow(/S3_SECRET_ACCESS_KEY/);
    expect(() => loadConfig(s3Env)).not.toThrow(/S3_BUCKET/);
  });

  // 002:T267: the site's origin, never needed to start.
  it('accepts WEB_PUBLIC_ORIGIN only as a bare origin, and starts without it', () => {
    const site = 'https://ijazahapp.com';
    expect(loadConfig(validEnv).WEB_PUBLIC_ORIGIN).toBeUndefined();
    expect(loadConfig({ ...validEnv, WEB_PUBLIC_ORIGIN: site }).WEB_PUBLIC_ORIGIN).toBe(site);
    expect(() => loadConfig({ ...validEnv, WEB_PUBLIC_ORIGIN: `${site}/terms` })).toThrow(
      /WEB_PUBLIC_ORIGIN/,
    );
  });

  it('accepts API_PUBLIC_ORIGIN only as a bare origin (T095)', () => {
    expect(
      loadConfig({ ...validEnv, API_PUBLIC_ORIGIN: 'http://localhost:3000' }).API_PUBLIC_ORIGIN,
    ).toBe('http://localhost:3000');
    expect(() => loadConfig({ ...validEnv, API_PUBLIC_ORIGIN: 'http://localhost:3000/' })).toThrow(
      /API_PUBLIC_ORIGIN/,
    );
  });

  it('accepts PUBLIC_WEBHOOK_ORIGIN only as a bare origin', () => {
    expect(
      loadConfig({ ...validEnv, PUBLIC_WEBHOOK_ORIGIN: 'https://x.example' }).PUBLIC_WEBHOOK_ORIGIN,
    ).toBe('https://x.example');
    expect(() => loadConfig({ ...validEnv, PUBLIC_WEBHOOK_ORIGIN: 'https://x.example/' })).toThrow(
      /PUBLIC_WEBHOOK_ORIGIN/,
    );
    expect(() => loadConfig({ ...validEnv, PUBLIC_WEBHOOK_ORIGIN: 'x.example' })).toThrow(
      /PUBLIC_WEBHOOK_ORIGIN/,
    );
  });

  it('accepts ADMIN_PANEL_ORIGIN only as a bare origin, and leaves it unset by default (T066)', () => {
    expect(loadConfig(validEnv).ADMIN_PANEL_ORIGIN).toBeUndefined();
    expect(
      loadConfig({ ...validEnv, ADMIN_PANEL_ORIGIN: 'https://admin.example' }).ADMIN_PANEL_ORIGIN,
    ).toBe('https://admin.example');
    expect(() =>
      loadConfig({ ...validEnv, ADMIN_PANEL_ORIGIN: 'https://admin.example/set-password' }),
    ).toThrow(/ADMIN_PANEL_ORIGIN/);
  });

  it('limits a request body to 1 MiB by default, and refuses a limit that is not a positive integer (T150)', () => {
    expect(loadConfig(validEnv).MAX_REQUEST_BODY_BYTES).toBe(1_048_576);
    expect(loadConfig({ ...validEnv, MAX_REQUEST_BODY_BYTES: '2048' }).MAX_REQUEST_BODY_BYTES).toBe(
      2048,
    );
    for (const value of ['0', '-1', '1.5', 'one megabyte']) {
      expect(() => loadConfig({ ...validEnv, MAX_REQUEST_BODY_BYTES: value })).toThrow(
        /MAX_REQUEST_BODY_BYTES/,
      );
    }
  });

  // T171 (FR-052): how many deliveries the worker runs at once, a positive integer, four unless set.
  it('runs four deliveries at once by default, and refuses a concurrency that is not a positive integer (T171)', () => {
    expect(loadConfig(validEnv).QUEUE_CONCURRENCY).toBe(4);
    expect(loadConfig({ ...validEnv, QUEUE_CONCURRENCY: '8' }).QUEUE_CONCURRENCY).toBe(8);
    expect(loadConfig({ ...validEnv, QUEUE_CONCURRENCY: '' }).QUEUE_CONCURRENCY).toBe(4);
    for (const value of ['0', '-1', '1.5', 'four-workers']) {
      expect(() => loadConfig({ ...validEnv, QUEUE_CONCURRENCY: value })).toThrow(
        /QUEUE_CONCURRENCY/,
      );
    }
    expect(() => loadConfig({ ...validEnv, QUEUE_CONCURRENCY: 'four-workers' })).not.toThrow(
      /four-workers/,
    );
  });

  // T172 (R-DB-8, review finding SC-5): the pool's size and the session's two timeouts, each a
  // positive integer with a default, so no connection runs a statement or idles in a transaction
  // without a limit.
  it.each([
    ['DATABASE_POOL_MAX', 10],
    // 002:T217: the settings reader's own pool.
    ['DATABASE_SETTINGS_POOL_MAX', 2],
    ['DATABASE_STATEMENT_TIMEOUT_MS', 30_000],
    ['DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS', 60_000],
  ] as const)(
    '%s defaults to %i, takes a positive integer, and refuses anything else naming the key (T172)',
    (key, fallback) => {
      expect(loadConfig(validEnv)[key]).toBe(fallback);
      expect(loadConfig({ ...validEnv, [key]: '' })[key]).toBe(fallback);
      expect(loadConfig({ ...validEnv, [key]: '7' })[key]).toBe(7);
      for (const value of ['0', '-1', '1.5', 'ten-ish']) {
        expect(() => loadConfig({ ...validEnv, [key]: value })).toThrow(new RegExp(key));
      }
      expect(() => loadConfig({ ...validEnv, [key]: 'ten-ish' })).not.toThrow(/ten-ish/);
    },
  );

  it('reports every offending key at once, and never a value (R-SEC-2)', () => {
    const env = without({ ...validEnv, PORT: 'abc', REDIS_URL: 'mysql://nope' }, 'ENCRYPTION_KEY');

    let message = '';
    try {
      loadConfig(env);
    } catch (error: unknown) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toMatch(/ENCRYPTION_KEY/);
    expect(message).toMatch(/PORT/);
    expect(message).toMatch(/REDIS_URL/);
    expect(message).not.toContain('abc');
    expect(message).not.toContain('mysql://nope');
    expect(message).not.toContain(thirtyTwoBytesBase64);
  });
});

// T001 — the keys Phase 1 declares (specs/002-identity: FR-145, contracts/ports.md, contracts/kernel.md).
describe('the Phase 1 keys (T001)', () => {
  function failure(env: Record<string, string>): ConfigError {
    try {
      loadConfig(env);
    } catch (error: unknown) {
      if (error instanceof ConfigError) return error;
      throw error;
    }
    throw new Error('expected loadConfig to throw');
  }

  it('requires SUPPORT_EMAIL in every mode, naming it and never a value (FR-145)', () => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      const error = failure(without({ ...validEnv, NODE_ENV: nodeEnv }, 'SUPPORT_EMAIL'));
      expect(error.offendingKeys).toContain('SUPPORT_EMAIL');
    }
    expect(failure({ ...validEnv, SUPPORT_EMAIL: '' }).offendingKeys).toContain('SUPPORT_EMAIL');
    const notAnAddress = 'help-desk-7f3e';
    const error = failure({ ...validEnv, SUPPORT_EMAIL: notAnAddress });
    expect(error.offendingKeys).toEqual(['SUPPORT_EMAIL']);
    expect(error.message).not.toContain(notAnAddress);
    expect(loadConfig(validEnv).SUPPORT_EMAIL).toBe('support@ijazah.invalid');
  });

  it('keeps the public site closed until it is opened, and takes a phone, a place and Google Play’s link alone (002:T290)', () => {
    const { PUBLIC_SITE, PUBLIC_SITE_PHONE, PUBLIC_SITE_STORE_URL } = loadConfig({
      ...validEnv,
      PUBLIC_SITE_PHONE: '',
      PUBLIC_SITE_STORE_URL: '',
    });
    expect([PUBLIC_SITE, PUBLIC_SITE_PHONE, PUBLIC_SITE_STORE_URL]).toEqual([
      'off',
      undefined,
      undefined,
    ]);
    const open = {
      PUBLIC_SITE: 'on',
      PUBLIC_SITE_PHONE: '+20 100 000 0000',
      PUBLIC_SITE_ADDRESS: 'الجيزة، مصر',
      PUBLIC_SITE_STORE_URL: 'https://play.google.com/store/apps/details?id=com.ijazah.app',
    };
    expect(loadConfig({ ...validEnv, ...open })).toMatchObject(open);
    // The two phones are apart: the policy's in the app, and the page's, which the owner leaves unset.
    const inTheApp = loadConfig({ ...validEnv, SUPPORT_PHONE: '+20 100 000 0000' });
    expect(inTheApp.SUPPORT_PHONE).toBe('+20 100 000 0000');
    expect(inTheApp.PUBLIC_SITE_PHONE).toBeUndefined();
    for (const [key, value] of [
      ['PUBLIC_SITE_PHONE', 'call us'],
      ['SUPPORT_PHONE', 'call us'],
      ['PUBLIC_SITE_STORE_URL', 'https://example.com/app'],
      ['PUBLIC_SITE_STORE_URL', 'http://play.google.com/store'],
    ] as const) {
      expect(failure({ ...validEnv, [key]: value }).offendingKeys).toEqual([key]);
    }
  });

  it('refuses a SUPPORT_EMAIL or EMAIL_FROM under a reserved domain outside development and test, naming the key and never the value (T023, PR #75 follow-up 3)', () => {
    const production = { ...validEnv, NODE_ENV: 'production' };
    const error = failure(production);
    expect(error.offendingKeys).toContain('SUPPORT_EMAIL');
    expect(error.offendingKeys).toContain('EMAIL_FROM');
    expect(error.message).not.toContain('ijazah.invalid');
    for (const reserved of [
      'help@ijazah.test',
      'help@ijazah.example',
      'help@ijazah.localhost',
      'help@example.com',
      'help@mail.example.net',
      'help@example.org',
    ]) {
      expect(failure({ ...production, SUPPORT_EMAIL: reserved }).offendingKeys).toContain(
        'SUPPORT_EMAIL',
      );
    }
    const real = {
      ...production,
      SUPPORT_EMAIL: 'help@ijazah.app',
      EMAIL_FROM: 'no-reply@ijazah.app',
    };
    const remaining = failure(real).offendingKeys;
    expect(remaining).not.toContain('SUPPORT_EMAIL');
    expect(remaining).not.toContain('EMAIL_FROM');
    // Development and test keep the placeholders, as they keep the stand-ins.
    expect(loadConfig(validEnv).SUPPORT_EMAIL).toBe('support@ijazah.invalid');
    expect(loadConfig({ ...validEnv, NODE_ENV: 'development' }).EMAIL_FROM).toBe(
      'no-reply@ijazah.invalid',
    );
  });

  it('selects the sign-in and email stand-ins by default, and records a reserved sender', () => {
    const config = loadConfig(validEnv);
    expect(config.SIGN_IN_PROVIDER).toBe('fake');
    expect(config.EMAIL_PROVIDER).toBe('fake');
    expect(config.EMAIL_FROM).toBe('no-reply@ijazah.invalid');
    expect(loadConfig({ ...validEnv, EMAIL_FROM: 'codes@ijazah.invalid' }).EMAIL_FROM).toBe(
      'codes@ijazah.invalid',
    );
    const notAnAddress = 'the-platform';
    const error = failure({ ...validEnv, EMAIL_FROM: notAnAddress });
    expect(error.offendingKeys).toEqual(['EMAIL_FROM']);
    expect(error.message).not.toContain(notAnAddress);
    expect(failure({ ...validEnv, SIGN_IN_PROVIDER: 'google' }).offendingKeys).toEqual([
      'SIGN_IN_PROVIDER',
    ]);
    expect(failure({ ...validEnv, EMAIL_PROVIDER: 'acme-mail' }).offendingKeys).toEqual([
      'EMAIL_PROVIDER',
    ]);
  });

  it('reads TRUSTED_PROXY as one header name, absent or empty as none (contracts/kernel.md)', () => {
    // T147: the header comes with the proxy's address (the case below).
    const proxied = { ...validEnv, TRUSTED_PROXY_ADDRESS: '10.0.0.2' };
    expect(loadConfig(validEnv).TRUSTED_PROXY).toBeUndefined();
    expect(loadConfig({ ...validEnv, TRUSTED_PROXY: '' }).TRUSTED_PROXY).toBeUndefined();
    expect(loadConfig({ ...proxied, TRUSTED_PROXY: 'X-Forwarded-For' }).TRUSTED_PROXY).toBe(
      'X-Forwarded-For',
    );
    for (const value of ['X-Forwarded-For: 203.0.113.9', 'x forwarded for', '203.0.113.9']) {
      const error = failure({ ...proxied, TRUSTED_PROXY: value });
      expect(error.offendingKeys).toEqual(['TRUSTED_PROXY']);
      expect(error.message).not.toContain('203.0.113.9');
    }
  });

  // T147 (W8): the proxy's own address, the one peer whose header is read (contracts/kernel.md).
  it('reads TRUSTED_PROXY_ADDRESS as one IP address, v4, v6 or IPv4-mapped, absent or empty as none (T147)', () => {
    expect(loadConfig(validEnv).TRUSTED_PROXY_ADDRESS).toBeUndefined();
    expect(loadConfig({ ...validEnv, TRUSTED_PROXY_ADDRESS: '' }).TRUSTED_PROXY_ADDRESS).toBe(
      undefined,
    );
    for (const address of ['10.0.0.2', '2001:db8::5', '::ffff:10.0.0.2']) {
      const config = loadConfig({
        ...validEnv,
        TRUSTED_PROXY: 'X-Forwarded-For',
        TRUSTED_PROXY_ADDRESS: address,
      });
      expect(config.TRUSTED_PROXY_ADDRESS).toBe(address);
    }
  });

  it('refuses a TRUSTED_PROXY_ADDRESS that is not one IP address, naming it and never the value (T147)', () => {
    for (const value of ['proxy.internal', '10.0.0.2/32', '10.0.0.2:443', '10.0.0.2, 10.0.0.3']) {
      const error = failure({
        ...validEnv,
        TRUSTED_PROXY: 'X-Forwarded-For',
        TRUSTED_PROXY_ADDRESS: value,
      });
      expect(error.offendingKeys).toEqual(['TRUSTED_PROXY_ADDRESS']);
      expect(error.message).not.toContain(value);
    }
  });

  it('refuses TRUSTED_PROXY without TRUSTED_PROXY_ADDRESS, naming the address, in every mode (T147)', () => {
    for (const nodeEnv of ['development', 'test']) {
      const error = failure({ ...validEnv, NODE_ENV: nodeEnv, TRUSTED_PROXY: 'X-Forwarded-For' });
      expect(error.offendingKeys).toEqual(['TRUSTED_PROXY_ADDRESS']);
      expect(error.message).toMatch(/TRUSTED_PROXY_ADDRESS \(required when TRUSTED_PROXY is set/);
    }
    const production = failure({
      ...validEnv,
      NODE_ENV: 'production',
      TRUSTED_PROXY: 'X-Forwarded-For',
    });
    expect(production.offendingKeys).toContain('TRUSTED_PROXY_ADDRESS');
  });

  // 002:T172 (SRS DEC-103): the anonymous paths count the client's address before the platform's
  // budgets, so a hosted server without the proxy would count every person as the proxy's one
  // address. Outside development and test both keys are required; T147's rule stays beside it.
  it('refuses a hosted server without both proxy keys, naming each missing one; development and test need neither (T172)', () => {
    const proxyKeysIn = (env: Record<string, string>): readonly string[] => {
      try {
        loadConfig(env);
        return [];
      } catch (error: unknown) {
        if (!(error instanceof ConfigError)) throw error;
        return error.offendingKeys.filter((key) => key.startsWith('TRUSTED_PROXY'));
      }
    };
    const production = { ...validEnv, NODE_ENV: 'production' };
    const proxied = { TRUSTED_PROXY: 'X-Forwarded-For', TRUSTED_PROXY_ADDRESS: '10.0.0.2' };

    expect(proxyKeysIn(production)).toEqual(['TRUSTED_PROXY', 'TRUSTED_PROXY_ADDRESS']);
    expect(
      proxyKeysIn({ ...production, TRUSTED_PROXY_ADDRESS: proxied.TRUSTED_PROXY_ADDRESS }),
    ).toEqual(['TRUSTED_PROXY']);
    expect(proxyKeysIn({ ...production, TRUSTED_PROXY: proxied.TRUSTED_PROXY })).toEqual([
      'TRUSTED_PROXY_ADDRESS',
    ]);
    expect(proxyKeysIn({ ...production, ...proxied })).toEqual([]);
    expect(failure(production).message).toMatch(
      /TRUSTED_PROXY \(required outside development and test/,
    );
    for (const nodeEnv of ['development', 'test']) {
      expect(loadConfig({ ...validEnv, NODE_ENV: nodeEnv }).TRUSTED_PROXY).toBeUndefined();
    }
  });

  // 002:T222 (the owner's decision 18): without them a hosted server starts and then fails its people:
  // the panel is refused, an invitation points nowhere, a mail's link and a certificate are missing.
  it.each([
    ['ADMIN_ALLOWED_ORIGINS', 'https://admin.ijazah.app'],
    ['ADMIN_PANEL_ORIGIN', 'https://admin.ijazah.app'],
    ['API_PUBLIC_ORIGIN', 'https://api.ijazah.app'],
    ['TYPST_BIN', '/usr/local/bin/typst'],
  ])(
    'refuses a hosted server without %s, naming it; development and test start without it (T222)',
    (key, value) => {
      const production = { ...validEnv, NODE_ENV: 'production' };
      expect(failure(production).offendingKeys).toContain(key);
      expect(failure({ ...production, [key]: '' }).message).toContain(
        `${key} (required on a hosted server (002:T222))`,
      );
      expect(failure({ ...production, [key]: value }).offendingKeys).not.toContain(key);
      for (const nodeEnv of ['development', 'test']) {
        expect(() => loadConfig({ ...validEnv, NODE_ENV: nodeEnv })).not.toThrow();
      }
    },
  );

  it('reads GOOGLE_CLIENT_IDS as a list of audiences and the Apple keys as they are', () => {
    const config = loadConfig({
      ...validEnv,
      GOOGLE_CLIENT_IDS: ' one.apps.example , two.apps.example,',
      APPLE_CLIENT_ID: 'com.example.ijazah',
      APPLE_TEAM_ID: 'TEAM',
      APPLE_KEY_ID: 'KEY',
      APPLE_PRIVATE_KEY: 'apple-key-material-7f3e',
    });
    expect(config.GOOGLE_CLIENT_IDS).toEqual(['one.apps.example', 'two.apps.example']);
    expect(config.APPLE_CLIENT_ID).toBe('com.example.ijazah');
    expect(config.APPLE_PRIVATE_KEY).toBe('apple-key-material-7f3e');
    expect(failure({ ...validEnv, GOOGLE_CLIENT_IDS: ' , ' }).offendingKeys).toEqual([
      'GOOGLE_CLIENT_IDS',
    ]);
  });

  it('classifies each new key once, so the test setup strips the provider ones and none else (T114)', () => {
    for (const key of [
      'GOOGLE_CLIENT_IDS',
      'APPLE_CLIENT_ID',
      'APPLE_TEAM_ID',
      'APPLE_KEY_ID',
      'APPLE_PRIVATE_KEY',
    ]) {
      expect(providerKeys).toContain(key);
      expect(platformKeys).not.toContain(key);
    }
    for (const key of [
      'SUPPORT_EMAIL',
      'SIGN_IN_PROVIDER',
      'EMAIL_PROVIDER',
      'EMAIL_FROM',
      // 006:T055: which source of exchange rates serves is the platform's choice; it has no key.
      'EXCHANGE_RATE_PROVIDER',
      'TRUSTED_PROXY',
      // T147: the proxy's address is the platform's own, as its header is.
      'TRUSTED_PROXY_ADDRESS',
    ]) {
      expect(platformKeys).toContain(key);
      expect(providerKeys).not.toContain(key);
    }
  });
});

// T056 (FR-371, R-221): the gateway's member and its keys. Every value below is a placeholder of
// the shape the gateway gives, never a real key (R-SEC-1): a test key carries `sk_test`/`pk_test`,
// a live one `sk_live`/`pk_live`.
describe('the gateway (T056)', () => {
  const paymobTest: Record<string, string> = {
    ...validEnv,
    PAYMENT_GATEWAY: 'paymob',
    PAYMENT_GATEWAY_SECRET_KEY: 'egy_sk_test_placeholder',
    PAYMENT_GATEWAY_PUBLIC_KEY: 'egy_pk_test_placeholder',
    PAYMENT_GATEWAY_WEBHOOK_SECRET: 'hmac-placeholder',
    PAYMENT_GATEWAY_INTEGRATION_ID: '1000001',
    PUBLIC_WEBHOOK_ORIGIN: 'https://tunnel.example.com',
  };
  const paymobLive: Record<string, string> = {
    ...paymobTest,
    PAYMENT_MODE: 'live',
    PAYMENT_GATEWAY_SECRET_KEY: 'egy_sk_live_placeholder',
    PAYMENT_GATEWAY_PUBLIC_KEY: 'egy_pk_live_placeholder',
    PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID: '1000002',
  };
  // Production also refuses the other ports' stand-ins (T153), so each case looks for its own keys.
  const productionBase: Record<string, string> = { NODE_ENV: 'production' };

  function refusal(env: Record<string, string>): ConfigError {
    try {
      loadConfig(env);
    } catch (error: unknown) {
      if (error instanceof ConfigError) return error;
      throw error;
    }
    throw new Error('the configuration was accepted');
  }

  it('selects the gateway with its keys, the integration id read as a number', () => {
    const config = loadConfig(paymobTest);

    expect(config.PAYMENT_GATEWAY).toBe('paymob');
    expect(config.PAYMENT_GATEWAY_INTEGRATION_ID).toBe(1_000_001);
    expect(config.PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID).toBeUndefined();
    expect(
      loadConfig({ ...paymobTest, PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID: '1000002' })
        .PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID,
    ).toBe(1_000_002);
  });

  // 006:T013 (R-510): the saved-card integration, optional in both modes; unset, Paymob takes no
  // token callback.
  it('reads the saved-card integration id as a number, unset by default, refusing one not whole (006:T013)', () => {
    expect(loadConfig(paymobTest).PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID).toBeUndefined();
    expect(loadConfig(paymobLive).PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID).toBeUndefined();
    expect(
      loadConfig({ ...paymobTest, PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID: '1000003' })
        .PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID,
    ).toBe(1_000_003);
    for (const value of ['card', '0', '1.5']) {
      expect(
        refusal({ ...paymobTest, PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID: value }).offendingKeys,
      ).toEqual(['PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID']);
    }
  });

  // 006:T014 (R-509; lane b's Q-b1 (a)): the Moto integration a saved card is charged on, optional
  // in both modes; unset, the automatic charge is off.
  it('reads the Moto integration id as a number, unset by default, refusing one not whole (006:T014)', () => {
    expect(loadConfig(paymobTest).PAYMENT_GATEWAY_MOTO_INTEGRATION_ID).toBeUndefined();
    expect(loadConfig(paymobLive).PAYMENT_GATEWAY_MOTO_INTEGRATION_ID).toBeUndefined();
    expect(
      loadConfig({ ...paymobTest, PAYMENT_GATEWAY_MOTO_INTEGRATION_ID: '1000004' })
        .PAYMENT_GATEWAY_MOTO_INTEGRATION_ID,
    ).toBe(1_000_004);
    for (const value of ['moto', '0', '1.5']) {
      expect(
        refusal({ ...paymobTest, PAYMENT_GATEWAY_MOTO_INTEGRATION_ID: value }).offendingKeys,
      ).toEqual(['PAYMENT_GATEWAY_MOTO_INTEGRATION_ID']);
    }
  });

  // 006:T056 (ADR 0031 D9): the other currencies' integrations.
  const CURRENCY_LISTS = [
    'PAYMENT_GATEWAY_CURRENCY_INTEGRATIONS',
    // 006:T061 (the review at 18280864): the split's and the saved card's, by currency too.
    'PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS',
    'PAYMENT_GATEWAY_CURRENCY_MOTO_INTEGRATIONS',
  ] as const;

  it.each(CURRENCY_LISTS)('reads %s, none by default (006:T056, T061)', (key) => {
    const read = (value: string) => loadConfig({ ...paymobTest, [key]: value })[key];
    expect(loadConfig(paymobTest)[key]).toBeUndefined();
    expect(read('')).toBeUndefined();
    expect(read('SAR=1000001, KWD=1000002')).toEqual({ SAR: 1_000_001, KWD: 1_000_002 });
  });

  // 006:T061: the pound's rule in live (003:T109), currency by currency.
  it('refuses in live a currency charged with no split integration of its own, naming the key', () => {
    const live = {
      ...paymobLive,
      PAYMENT_GATEWAY_CURRENCY_INTEGRATIONS: 'SAR=1000001,KWD=1000002',
    };
    const split = 'PAYMENT_GATEWAY_CURRENCY_SPLIT_INTEGRATIONS';
    expect(refusal(live).offendingKeys).toEqual([split]);
    expect(refusal({ ...live, [split]: 'SAR=1000003' }).offendingKeys).toEqual([split]);
    expect(loadConfig({ ...live, [split]: 'SAR=1000003,KWD=1000004' }).PAYMENT_MODE).toBe('live');
  });

  it.each([
    ['the pound, which has its own key', 'EGP=1000001'],
    ['a currency not supported', 'EUR=1000001'],
    ['a currency named twice', 'SAR=1000001,SAR=1000002'],
    ['an id not whole', 'SAR=1.5'],
    ['no id', 'SAR='],
    ['a second sign', 'SAR=1000001=2'],
    ['a hanging comma', 'SAR=1000001,'],
  ])('refuses in a list of the currencies’ integrations %s', (_name, value) => {
    for (const key of CURRENCY_LISTS) {
      expect(refusal({ ...paymobTest, [key]: value }).offendingKeys).toEqual([key]);
    }
  });

  it.each([
    'PAYMENT_GATEWAY_SECRET_KEY',
    'PAYMENT_GATEWAY_PUBLIC_KEY',
    'PAYMENT_GATEWAY_WEBHOOK_SECRET',
    'PAYMENT_GATEWAY_INTEGRATION_ID',
    'PUBLIC_WEBHOOK_ORIGIN',
  ])('refuses the gateway without %s, naming it and never a value', (key) => {
    const failure = refusal(without(paymobTest, key));

    expect(failure.offendingKeys).toEqual([key]);
    expect(failure.message).toContain(`${key} (required when PAYMENT_GATEWAY=paymob`);
    expect(failure.message).not.toContain('placeholder');
  });

  it('refuses an integration id that is not a positive whole number', () => {
    for (const value of ['card', '0', '-4', '1.5']) {
      expect(
        refusal({ ...paymobTest, PAYMENT_GATEWAY_INTEGRATION_ID: value }).offendingKeys,
      ).toEqual(['PAYMENT_GATEWAY_INTEGRATION_ID']);
    }
  });

  // 003:T109 (SRS DEC-87, ADR 0025 D7): the payment mode replaces the two refusals of T056 and
  // PR #125's review (Paymob, and its test keys, outside development and test): the mode decides
  // which keys a deployment takes, in every NODE_ENV, so the hosted closed test runs test keys and
  // flipping to live needs no code change.
  const PAYMENT_KEYS = [
    'PAYMENT_MODE',
    'PAYMENT_GATEWAY',
    'PAYMENT_GATEWAY_SECRET_KEY',
    'PAYMENT_GATEWAY_PUBLIC_KEY',
    'PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID',
  ];
  const paymentKeysIn = (env: Record<string, string>): string[] => {
    try {
      loadConfig(env);
      return [];
    } catch (error: unknown) {
      if (!(error instanceof ConfigError)) throw error;
      return error.offendingKeys.filter((key) => PAYMENT_KEYS.includes(key));
    }
  };

  it('requires the payment mode, test or live, with no default, naming it (003:T109)', () => {
    for (const env of [
      without(validEnv, 'PAYMENT_MODE'),
      { ...validEnv, PAYMENT_MODE: 'sandbox' },
    ]) {
      const failure = refusal(env);
      expect(failure.offendingKeys).toEqual(['PAYMENT_MODE']);
    }
    expect(loadConfig(validEnv).PAYMENT_MODE).toBe('test');
  });

  it('takes the test keys in test mode in every NODE_ENV, the hosted closed test included (003:T109)', () => {
    for (const nodeEnv of ['development', 'test', 'production']) {
      expect(paymentKeysIn({ ...paymobTest, NODE_ENV: nodeEnv })).toEqual([]);
    }
  });

  it('refuses a live key in test mode, naming the key and never its value (003:T109)', () => {
    const failure = refusal({
      ...paymobTest,
      PAYMENT_GATEWAY_SECRET_KEY: 'egy_sk_live_placeholder',
    });
    expect(failure.offendingKeys).toEqual(['PAYMENT_GATEWAY_SECRET_KEY']);
    expect(failure.message).toMatch(
      /PAYMENT_GATEWAY_SECRET_KEY \(a live key is refused in test mode/,
    );
    expect(failure.message).not.toContain('placeholder');
  });

  it('takes a hosted live configuration: live keys and the split integration, no payment key refused (003:T109)', () => {
    expect(paymentKeysIn({ ...paymobLive, ...productionBase })).toEqual([]);
    expect(paymentKeysIn(paymobLive)).toEqual([]);
  });

  // 003:T116 (PR #144's review, round 1, nit 4; the review session's (a)): T109's «A spec starts a
  // hosted `live` configuration», every port's values given. 002:T148 (B50) gave the sign-in port
  // its `live` member; 002:T177 gives the email port Resend and takes the messaging port, which no
  // module calls, out of the stand-in check, so the configuration is now accepted whole, the SMS
  // stand-in included. Every value is a placeholder of the shape the provider gives, never a real
  // key (R-SEC-1).
  it('accepts a complete hosted live configuration: every port live, the unused SMS port on its stand-in (003:T116, 002:T148, 002:T177)', () => {
    const hostedLive: Record<string, string> = {
      NODE_ENV: 'production',
      PORT: '3000',
      LOG_LEVEL: 'info',
      DATABASE_URL_OWNER: 'postgresql://ijazah_owner:owner-placeholder@db.internal:5432/ijazah',
      DATABASE_URL: 'postgresql://ijazah_app:app-placeholder@db.internal:5432/ijazah',
      REDIS_URL: 'rediss://redis.internal:6380',
      ENCRYPTION_KEY: thirtyTwoBytesBase64,
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: 'https://s3.storage-placeholder.example.net',
      S3_BUCKET: 'ijazah-placeholder',
      S3_REGION: 'eu-west-3',
      S3_ACCESS_KEY_ID: 'AKIAPLACEHOLDER',
      S3_SECRET_ACCESS_KEY: 'secret-placeholder',
      API_PUBLIC_ORIGIN: 'https://api.ijazah.app',
      PUBLIC_WEBHOOK_ORIGIN: 'https://api.ijazah.app',
      ADMIN_PANEL_ORIGIN: 'https://admin.ijazah.app',
      ADMIN_ALLOWED_ORIGINS: 'https://admin.ijazah.app',
      PAYMENT_GATEWAY: 'paymob',
      PAYMENT_MODE: 'live',
      PAYMENT_GATEWAY_SECRET_KEY: 'egy_sk_live_placeholder',
      PAYMENT_GATEWAY_PUBLIC_KEY: 'egy_pk_live_placeholder',
      PAYMENT_GATEWAY_WEBHOOK_SECRET: 'hmac-placeholder',
      PAYMENT_GATEWAY_INTEGRATION_ID: '1000001',
      PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID: '1000002',
      VIDEO_PROVIDER: 'livekit',
      LIVEKIT_URL: 'wss://ejazah-placeholder.livekit.cloud',
      LIVEKIT_API_KEY: 'APIplaceholder',
      LIVEKIT_API_SECRET: 'secret-placeholder',
      // 004:T084: the session media keys' secret, required on a hosted server; a stand-in shape.
      VIDEO_MEDIA_KEY_SECRET: Buffer.alloc(32, 1).toString('base64'),
      PUSH_PROVIDER: 'expo',
      EXPO_ACCESS_TOKEN: 'expo-placeholder',
      SMS_PROVIDER: 'fake',
      SMS_PROVIDER_KEY: 'sms-placeholder',
      SIGN_IN_PROVIDER: 'live',
      GOOGLE_CLIENT_IDS: 'placeholder.apps.googleusercontent.com',
      APPLE_CLIENT_ID: 'app.ijazah.placeholder',
      APPLE_TEAM_ID: 'TEAMPLACEHOLDER',
      APPLE_KEY_ID: 'KEYPLACEHOLDER',
      APPLE_PRIVATE_KEY: 'apple-key-placeholder',
      EMAIL_PROVIDER: 'resend',
      EXCHANGE_RATE_PROVIDER: 'frankfurter',
      EMAIL_PROVIDER_KEY: 're_placeholder',
      EMAIL_FROM: 'no-reply@ijazah.app',
      EMAIL_FROM_NAME: 'إجازة',
      SUPPORT_EMAIL: 'help@ijazah.app',
      TRUSTED_PROXY: 'X-Forwarded-For',
      TRUSTED_PROXY_ADDRESS: '10.0.0.2',
      API_BIND_ADDRESS: '127.0.0.1',
      SENTRY_DSN: 'https://placeholder@sentry.example.net/1',
      // 002:T222: the worker draws the certificates with it.
      TYPST_BIN: '/usr/local/bin/typst',
    };

    const config = loadConfig(hostedLive);

    expect(config.EMAIL_PROVIDER).toBe('resend');
    expect(config.SMS_PROVIDER).toBe('fake');
  });

  it('refuses a key not marked live in live mode, naming it and never its value: the rule is "live", never "not test" (003:T109)', () => {
    const failure = refusal({ ...paymobLive, PAYMENT_GATEWAY_PUBLIC_KEY: 'egy_pk_placeholder' });
    expect(failure.offendingKeys).toEqual(['PAYMENT_GATEWAY_PUBLIC_KEY']);
    expect(failure.message).toMatch(/PAYMENT_GATEWAY_PUBLIC_KEY \(live mode takes only a live key/);
    expect(failure.message).not.toContain('placeholder');
  });

  it('refuses live mode without the split integration, naming it (003:T109)', () => {
    const failure = refusal(without(paymobLive, 'PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID'));
    expect(failure.offendingKeys).toEqual(['PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID']);
  });

  it('refuses live mode on the stand-in, and keeps the stand-in refused outside development and test (003:T109)', () => {
    expect(refusal({ ...validEnv, PAYMENT_MODE: 'live' }).offendingKeys).toEqual(['PAYMENT_MODE']);
    expect(paymentKeysIn({ ...validEnv, NODE_ENV: 'production' })).toEqual(['PAYMENT_GATEWAY']);
  });

  it('classifies the gateway keys as provider keys, so no test run holds one (T114, SC-005)', () => {
    for (const key of [
      'PAYMENT_GATEWAY_SECRET_KEY',
      'PAYMENT_GATEWAY_PUBLIC_KEY',
      'PAYMENT_GATEWAY_INTEGRATION_ID',
      'PAYMENT_GATEWAY_SPLIT_INTEGRATION_ID',
      'PAYMENT_GATEWAY_SAVED_CARD_INTEGRATION_ID',
      'PAYMENT_GATEWAY_MOTO_INTEGRATION_ID',
      ...CURRENCY_LISTS,
    ]) {
      expect(providerKeys).toContain(key);
      expect(platformKeys).not.toContain(key);
    }
  });
});

// T009 (R-302, contracts/video.md): LiveKit behind the video port. Every value below is a
// placeholder, never a real key (R-SEC-1). The stand-in stays refused outside development and test
// (T153); LiveKit is not a stand-in, and cannot start without its address, its key and its secret.
describe('the video provider (T009)', () => {
  const livekit: Record<string, string> = {
    ...validEnv,
    VIDEO_PROVIDER: 'livekit',
    LIVEKIT_URL: 'wss://ejazah-placeholder.livekit.cloud',
    LIVEKIT_API_KEY: 'APIplaceholder',
    LIVEKIT_API_SECRET: 'secret-placeholder',
  };

  function refusal(env: Record<string, string>): ConfigError {
    try {
      loadConfig(env);
    } catch (error: unknown) {
      if (error instanceof ConfigError) return error;
      throw error;
    }
    throw new Error('the configuration was accepted');
  }

  it('selects LiveKit with its address, its key and its secret', () => {
    const config = loadConfig(livekit);

    expect(config.VIDEO_PROVIDER).toBe('livekit');
    expect(config.LIVEKIT_URL).toBe('wss://ejazah-placeholder.livekit.cloud');
    expect(config.LIVEKIT_API_KEY).toBe('APIplaceholder');
    expect(config.LIVEKIT_API_SECRET).toBe('secret-placeholder');
  });

  it('keeps the stand-in by default, reading none of the three', () => {
    expect(loadConfig(validEnv).VIDEO_PROVIDER).toBe('fake');
  });

  it.each(['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'])(
    'refuses LiveKit without %s, naming it and never a value',
    (key) => {
      const failure = refusal(without(livekit, key));

      expect(failure.offendingKeys).toEqual([key]);
      expect(failure.message).toContain(`${key} (required when VIDEO_PROVIDER=livekit`);
      expect(failure.message).not.toContain('placeholder');
    },
  );

  it("refuses a LIVEKIT_URL that is not the project's wss:// address, never echoing it", () => {
    for (const value of [
      'https://ejazah-placeholder.livekit.cloud',
      'ws://ejazah-placeholder.livekit.cloud',
      'ejazah-placeholder.livekit.cloud',
    ]) {
      const failure = refusal({ ...livekit, LIVEKIT_URL: value });
      expect(failure.offendingKeys).toEqual(['LIVEKIT_URL']);
      expect(failure.message).not.toContain('placeholder');
    }
  });

  it('refuses an unknown provider, naming the key and never the value', () => {
    const failure = refusal({ ...validEnv, VIDEO_PROVIDER: 'daily-placeholder' });

    expect(failure.offendingKeys).toEqual(['VIDEO_PROVIDER']);
    expect(failure.message).not.toContain('placeholder');
  });

  it('refuses the stand-in outside development and test, and takes LiveKit there (FR-056, T153)', () => {
    for (const env of [validEnv, { ...validEnv, VIDEO_PROVIDER: 'fake' }]) {
      const failure = refusal({ ...env, NODE_ENV: 'production' });
      expect(failure.offendingKeys).toContain('VIDEO_PROVIDER');
      expect(failure.message).toMatch(/VIDEO_PROVIDER \(the stand-in is refused/);
    }

    // The configuration is still refused for the other ports' stand-ins (T153), never for video.
    const production = refusal({ ...livekit, NODE_ENV: 'production' });
    expect(production.offendingKeys).not.toContain('VIDEO_PROVIDER');
    expect(production.offendingKeys).not.toContain('LIVEKIT_URL');
    expect(production.offendingKeys).not.toContain('LIVEKIT_API_KEY');
    expect(production.offendingKeys).not.toContain('LIVEKIT_API_SECRET');
  });

  it('classifies the three as provider keys, so no test run holds one (T114, SC-005)', () => {
    for (const key of ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET']) {
      expect(providerKeys).toContain(key);
      expect(platformKeys).not.toContain(key);
    }
    expect(platformKeys).toContain('VIDEO_PROVIDER');
  });
});

// T005 of specs/005-certification (R-405, P2 (a)): Expo's push service behind the push port. It
// starts without a credential: `EXPO_ACCESS_TOKEN` is sent only when the project turns it on, and
// stays optional. The stand-in stays refused outside development and test (T153).
describe('the push provider (T005)', () => {
  function refusal(env: Record<string, string>): ConfigError {
    try {
      loadConfig(env);
    } catch (error: unknown) {
      if (error instanceof ConfigError) return error;
      throw error;
    }
    throw new Error('the configuration was accepted');
  }

  it('selects Expo, with or without its access token', () => {
    expect(loadConfig({ ...validEnv, PUSH_PROVIDER: 'expo' }).PUSH_PROVIDER).toBe('expo');
    const withToken = loadConfig({
      ...validEnv,
      PUSH_PROVIDER: 'expo',
      EXPO_ACCESS_TOKEN: 'expo-placeholder',
    });
    expect(withToken.EXPO_ACCESS_TOKEN).toBe('expo-placeholder');
  });

  it('keeps the stand-in by default', () => {
    expect(loadConfig(validEnv).PUSH_PROVIDER).toBe('fake');
  });

  it('refuses an unknown provider, naming the key and never the value', () => {
    const failure = refusal({ ...validEnv, PUSH_PROVIDER: 'fcm-placeholder' });

    expect(failure.offendingKeys).toEqual(['PUSH_PROVIDER']);
    expect(failure.message).not.toContain('placeholder');
  });

  it('refuses the stand-in outside development and test, and takes Expo there (FR-056, T153)', () => {
    for (const env of [validEnv, { ...validEnv, PUSH_PROVIDER: 'fake' }]) {
      const failure = refusal({ ...env, NODE_ENV: 'production' });
      expect(failure.offendingKeys).toContain('PUSH_PROVIDER');
    }

    // Still refused for the other ports' stand-ins (T153), never for push.
    const production = refusal({ ...validEnv, PUSH_PROVIDER: 'expo', NODE_ENV: 'production' });
    expect(production.offendingKeys).not.toContain('PUSH_PROVIDER');
    expect(production.offendingKeys).not.toContain('EXPO_ACCESS_TOKEN');
  });
});

// 002:T148 (B50, the note under T148, (2) and (3); Q-T4 (a)): the live sign-in adapter verifies
// Google's token against Google's published keys, and cannot start without the audiences it accepts.
// Apple waits for iOS, so no Apple key is required. The stand-in stays refused outside development
// and test (T168).
describe('the sign-in provider (002:T148)', () => {
  const live: Record<string, string> = {
    ...validEnv,
    SIGN_IN_PROVIDER: 'live',
    GOOGLE_CLIENT_IDS: 'placeholder.apps.googleusercontent.com',
  };

  function refusal(env: Record<string, string>): ConfigError {
    try {
      loadConfig(env);
    } catch (error: unknown) {
      if (error instanceof ConfigError) return error;
      throw error;
    }
    throw new Error('the configuration was accepted');
  }

  it('selects the live adapter with the audiences it accepts, and no Apple key', () => {
    const config = loadConfig(live);

    expect(config.SIGN_IN_PROVIDER).toBe('live');
    expect(config.GOOGLE_CLIENT_IDS).toEqual(['placeholder.apps.googleusercontent.com']);
    expect(config.APPLE_CLIENT_ID).toBeUndefined();
  });

  it('refuses the live adapter without GOOGLE_CLIENT_IDS, absent or empty, naming it and never a value', () => {
    for (const env of [without(live, 'GOOGLE_CLIENT_IDS'), { ...live, GOOGLE_CLIENT_IDS: '' }]) {
      const failure = refusal({ ...env, APPLE_CLIENT_ID: 'app.ijazah.placeholder' });

      expect(failure.offendingKeys).toEqual(['GOOGLE_CLIENT_IDS']);
      expect(failure.message).toContain('GOOGLE_CLIENT_IDS (required when SIGN_IN_PROVIDER=live');
      expect(failure.message).not.toContain('placeholder');
    }
  });

  it('refuses the stand-in outside development and test, and takes the live adapter there (FR-056, T168)', () => {
    for (const env of [validEnv, { ...validEnv, SIGN_IN_PROVIDER: 'fake' }]) {
      const failure = refusal({ ...env, NODE_ENV: 'production' });
      expect(failure.offendingKeys).toContain('SIGN_IN_PROVIDER');
      expect(failure.message).toMatch(/SIGN_IN_PROVIDER \(the stand-in is refused/);
    }

    // Still refused for the other ports' stand-ins (T153), never for sign-in.
    const production = refusal({ ...live, NODE_ENV: 'production' });
    expect(production.offendingKeys).not.toContain('SIGN_IN_PROVIDER');
    expect(production.offendingKeys).not.toContain('GOOGLE_CLIENT_IDS');
  });
});

// 002:T177 (SRS DEC-108; the note under T177, (2) and (3)): Resend behind the email port, its key
// required with it in every mode, and the sender's name the adapter joins to EMAIL_FROM. Every value
// is a placeholder, never a real key (R-SEC-1).
describe('the email sender (002:T177)', () => {
  const resend: Record<string, string> = {
    ...validEnv,
    EMAIL_PROVIDER: 'resend',
    EMAIL_PROVIDER_KEY: 're_placeholder',
  };

  function refusal(env: Record<string, string>): ConfigError {
    try {
      loadConfig(env);
    } catch (error: unknown) {
      if (error instanceof ConfigError) return error;
      throw error;
    }
    throw new Error('the configuration was accepted');
  }

  const emailKeysIn = (env: Record<string, string>): readonly string[] => {
    try {
      loadConfig(env);
      return [];
    } catch (error: unknown) {
      if (!(error instanceof ConfigError)) throw error;
      return error.offendingKeys.filter((key) => key.startsWith('EMAIL_'));
    }
  };

  it('selects Resend with its key in every mode, a hosted server included', () => {
    for (const nodeEnv of ['development', 'test']) {
      const config = loadConfig({ ...resend, NODE_ENV: nodeEnv });
      expect(config.EMAIL_PROVIDER).toBe('resend');
      expect(config.EMAIL_PROVIDER_KEY).toBe('re_placeholder');
    }
    // Production refuses the other stand-ins of `validEnv`, never the email port's keys.
    expect(
      emailKeysIn({ ...resend, NODE_ENV: 'production', EMAIL_FROM: 'no-reply@ijazah.app' }),
    ).toEqual([]);
  });

  it('refuses Resend without EMAIL_PROVIDER_KEY, absent or empty, in every mode, naming it and never a value', () => {
    for (const nodeEnv of ['development', 'test']) {
      for (const env of [
        without({ ...resend, NODE_ENV: nodeEnv }, 'EMAIL_PROVIDER_KEY'),
        { ...resend, NODE_ENV: nodeEnv, EMAIL_PROVIDER_KEY: '' },
      ]) {
        const failure = refusal(env);
        expect(failure.offendingKeys).toEqual(['EMAIL_PROVIDER_KEY']);
        expect(failure.message).toContain(
          'EMAIL_PROVIDER_KEY (required when EMAIL_PROVIDER=resend (002:T177))',
        );
      }
    }
    expect(
      emailKeysIn(
        without(
          { ...resend, NODE_ENV: 'production', EMAIL_FROM: 'no-reply@ijazah.app' },
          'EMAIL_PROVIDER_KEY',
        ),
      ),
    ).toEqual(['EMAIL_PROVIDER_KEY']);
    // The stand-in reads no key.
    expect(loadConfig(validEnv).EMAIL_PROVIDER_KEY).toBeUndefined();
  });

  it('names the sender «إجازة» by default, an empty value included, and takes another one-line name of at most 64 characters', () => {
    expect(loadConfig(validEnv).EMAIL_FROM_NAME).toBe('إجازة');
    expect(loadConfig({ ...validEnv, EMAIL_FROM_NAME: '' }).EMAIL_FROM_NAME).toBe('إجازة');
    expect(loadConfig({ ...validEnv, EMAIL_FROM_NAME: 'منصة إجازة' }).EMAIL_FROM_NAME).toBe(
      'منصة إجازة',
    );
    const longest = 'ن'.repeat(64);
    expect(loadConfig({ ...validEnv, EMAIL_FROM_NAME: longest }).EMAIL_FROM_NAME).toBe(longest);
  });

  it.each([
    ['an opening angle bracket', 'إجازة <x'],
    ['a closing angle bracket', 'إجازة> x'],
    ['a double quote', 'إجازة "x"'],
    ['a newline', 'إجازة\nBcc: x'],
    ['a carriage return', 'إجازة\rx'],
    ['65 characters', 'ن'.repeat(65)],
  ])('refuses an EMAIL_FROM_NAME with %s, naming the key and never the value', (_case, name) => {
    const failure = refusal({ ...validEnv, EMAIL_FROM_NAME: name });
    expect(failure.offendingKeys).toEqual(['EMAIL_FROM_NAME']);
    expect(failure.message).not.toContain(name);
  });

  it('refuses an unknown member, naming the key and never the value', () => {
    const failure = refusal({ ...validEnv, EMAIL_PROVIDER: 'postmark-placeholder' });
    expect(failure.offendingKeys).toEqual(['EMAIL_PROVIDER']);
    expect(failure.message).not.toContain('placeholder');
  });

  it('classifies the key as a provider key, so the test setup strips it, and the name as the platform’s own (T114, SC-005)', () => {
    expect(providerKeys).toContain('EMAIL_PROVIDER_KEY');
    expect(platformKeys).not.toContain('EMAIL_PROVIDER_KEY');
    expect(platformKeys).toContain('EMAIL_FROM_NAME');
    expect(providerKeys).not.toContain('EMAIL_FROM_NAME');
  });
});

// 002:T181 (R2's note, Q-7 (a)): the address the API listens on, optional; unset, every interface,
// which the phone on the same network needs in development. One IP address, never a host name.
describe('the bind address (002:T181)', () => {
  function refusal(env: Record<string, string>): ConfigError {
    try {
      loadConfig(env);
    } catch (error: unknown) {
      if (error instanceof ConfigError) return error;
      throw error;
    }
    throw new Error('the configuration was accepted');
  }

  it('is unset by default, an empty value included', () => {
    expect(loadConfig(validEnv).API_BIND_ADDRESS).toBeUndefined();
    expect(loadConfig({ ...validEnv, API_BIND_ADDRESS: '' }).API_BIND_ADDRESS).toBeUndefined();
  });

  it('takes one IP address, v4 or v6', () => {
    for (const address of ['127.0.0.1', '10.0.0.5', '::1']) {
      expect(loadConfig({ ...validEnv, API_BIND_ADDRESS: address }).API_BIND_ADDRESS).toBe(address);
    }
  });

  it('refuses a host name or any other text, naming the key and never the value', () => {
    for (const value of ['localhost', 'every-interface', '127.0.0.1:3000', '10.0.0.0/8']) {
      const failure = refusal({ ...validEnv, API_BIND_ADDRESS: value });
      expect(failure.offendingKeys).toEqual(['API_BIND_ADDRESS']);
      expect(failure.message).not.toContain(value);
    }
  });

  it('classifies it as the platform’s own key', () => {
    expect(platformKeys).toContain('API_BIND_ADDRESS');
    expect(providerKeys).not.toContain('API_BIND_ADDRESS');
  });
});

describe('the crash reports’ environment and release (R3 T183, Q-5 (a))', () => {
  function refusal(env: Record<string, string>): ConfigError {
    try {
      loadConfig(env);
    } catch (error: unknown) {
      if (error instanceof ConfigError) return error;
      throw error;
    }
    throw new Error('the configuration was accepted');
  }

  it('leaves both unset by default, an empty value included', () => {
    const config = loadConfig({ ...validEnv, SENTRY_ENVIRONMENT: '', SENTRY_RELEASE: '' });
    expect(config.SENTRY_ENVIRONMENT).toBeUndefined();
    expect(config.SENTRY_RELEASE).toBeUndefined();
    expect(loadConfig(validEnv).SENTRY_ENVIRONMENT).toBeUndefined();
  });

  it('takes the three environments Sentry is told apart by', () => {
    for (const environment of ['development', 'closed-test', 'production']) {
      expect(loadConfig({ ...validEnv, SENTRY_ENVIRONMENT: environment }).SENTRY_ENVIRONMENT).toBe(
        environment,
      );
    }
  });

  it('refuses any other environment, naming the key and never the value', () => {
    for (const value of ['staging', 'qa', 'Production']) {
      const failure = refusal({ ...validEnv, SENTRY_ENVIRONMENT: value });
      expect(failure.offendingKeys).toEqual(['SENTRY_ENVIRONMENT']);
      expect(failure.message).not.toContain(value);
    }
  });

  it('takes a git SHA as the release, short or whole', () => {
    for (const sha of ['deb6b02', 'deb6b02b4c1f5e6a7b8c9d0e1f2a3b4c5d6e7f80']) {
      expect(loadConfig({ ...validEnv, SENTRY_RELEASE: sha }).SENTRY_RELEASE).toBe(sha);
    }
  });

  it('refuses a release that is not 7 to 40 hex characters, naming the key and never the value', () => {
    for (const value of ['not-a-sha', 'deb6b0', 'a'.repeat(41), 'v1.0.0', 'deb6b02 ']) {
      const failure = refusal({ ...validEnv, SENTRY_RELEASE: value });
      expect(failure.offendingKeys).toEqual(['SENTRY_RELEASE']);
      expect(failure.message).not.toContain(value);
    }
  });

  it('classifies both as the platform’s own keys', () => {
    for (const key of ['SENTRY_ENVIRONMENT', 'SENTRY_RELEASE']) {
      expect(platformKeys).toContain(key);
      expect(providerKeys).not.toContain(key);
    }
  });
});

describe('loadConfigOrExit (T015, FR-039)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('exits with status 1 naming the offending key, and writes nothing else', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    loadConfigOrExit(without(validEnv, 'ENCRYPTION_KEY'));

    expect(exit).toHaveBeenCalledWith(1);
    expect(stderr).toHaveBeenCalledTimes(1);
    expect(String(stderr.mock.calls[0]?.[0])).toMatch(/ENCRYPTION_KEY/);
  });

  it('returns the configuration and touches neither exit nor stderr when valid', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

    expect(loadConfigOrExit(validEnv).PORT).toBe(3000);
    expect(exit).not.toHaveBeenCalled();
    expect(stderr).not.toHaveBeenCalled();
  });
});

// T093 — the two processes themselves (FR-039; contracts/kernel.md "Configuration"). Each entrypoint
// is started as it is in production, with a configuration missing `ENCRYPTION_KEY` and carrying a
// malformed `PORT`: it must exit 1 naming both keys, print neither value, and write nothing to
// standard output, so nothing was logged as listening or started before the refusal. Red until the
// entrypoints call `loadConfigOrExit` first (note under T015; batch K2).
describe('the entrypoints refuse to start on an invalid configuration (T093, FR-039)', () => {
  const malformedPort = 'not-a-port-7f3e';
  const invalidEnv: Record<string, string> = {
    ...without(validEnv, 'ENCRYPTION_KEY'),
    PORT: malformedPort,
  };
  // Only what the operating system needs to start Node; nothing from the developer's own shell.
  const system: Record<string, string> = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE']) {
    const value = process.env[key];
    if (value !== undefined) system[key] = value;
  }

  it.each(['apps/api/src/main.ts', 'apps/api/src/worker.ts'])(
    '%s exits 1 naming the offending keys, before anything else',
    (entrypoint) => {
      // The workspace packages from source, as `dev:worker` runs: this stage builds none of them, and the
      // configuration reads the currencies from `packages/money` (006:T061).
      const node = ['--conditions=@ijazah/source', '--import', 'tsx', entrypoint];
      const result = spawnSync(process.execPath, node, {
        cwd: repositoryRoot,
        env: { ...system, ...invalidEnv },
        encoding: 'utf8',
        timeout: 60_000,
      });

      expect(result.status, result.stderr).toBe(1);
      expect(result.stderr).toMatch(/ENCRYPTION_KEY/);
      expect(result.stderr).toMatch(/PORT/);
      expect(result.stderr).not.toContain(malformedPort);
      expect(result.stdout).toBe('');
    },
  );
});

// T008 of specs/005-certification (R-401): the Typst binary's path, read by the worker's
// `render-certificate` job only. Optional: a missing binary fails the job, never the request, and
// the API process never reads it. An empty value, as a copied .env.example leaves it, is unset.
describe('the certificate renderer (T008)', () => {
  it('starts without TYPST_BIN', () => {
    expect(loadConfig(validEnv).TYPST_BIN).toBeUndefined();
  });

  it('takes the binary’s path', () => {
    const config = loadConfig({ ...validEnv, TYPST_BIN: '/usr/local/bin/typst' });
    expect(config.TYPST_BIN).toBe('/usr/local/bin/typst');
  });

  it('reads an empty value as unset', () => {
    expect(loadConfig({ ...validEnv, TYPST_BIN: '' }).TYPST_BIN).toBeUndefined();
  });
});

// 004:T084 (SRS DEC-102, NFR-SEC-13; the note under T084, (2)): the secret the session media keys are
// keyed under, the platform's own. A hosted server refuses to start without it (T172's pattern); in
// development and test, unset, the video port derives a stand-in from ENCRYPTION_KEY. The key is
// named in a refusal, never its value.
describe('the session media key secret (T084)', () => {
  const mediaKeyRefusals = (env: Record<string, string>): readonly string[] => {
    try {
      loadConfig(env);
      return [];
    } catch (error: unknown) {
      if (!(error instanceof ConfigError)) throw error;
      return error.offendingKeys.filter((key) => key === 'VIDEO_MEDIA_KEY_SECRET');
    }
  };
  // A stand-in shape, never a real secret (R-SEC-1).
  const secret = Buffer.alloc(32, 3).toString('base64');

  it('refuses a hosted server without VIDEO_MEDIA_KEY_SECRET, naming the key', () => {
    const production = { ...validEnv, NODE_ENV: 'production' };

    expect(mediaKeyRefusals(production)).toEqual(['VIDEO_MEDIA_KEY_SECRET']);
    expect(mediaKeyRefusals({ ...production, VIDEO_MEDIA_KEY_SECRET: '' })).toEqual([
      'VIDEO_MEDIA_KEY_SECRET',
    ]);
    expect(mediaKeyRefusals({ ...production, VIDEO_MEDIA_KEY_SECRET: secret })).toEqual([]);
  });

  it('starts in development and test without it', () => {
    for (const nodeEnv of ['development', 'test']) {
      expect(loadConfig({ ...validEnv, NODE_ENV: nodeEnv }).VIDEO_MEDIA_KEY_SECRET).toBeUndefined();
    }
  });

  it('takes 32 bytes of base64 and refuses another length, never quoting the value', () => {
    expect(loadConfig({ ...validEnv, VIDEO_MEDIA_KEY_SECRET: secret }).VIDEO_MEDIA_KEY_SECRET).toBe(
      secret,
    );
    const short = Buffer.alloc(16, 3).toString('base64');
    let refused: unknown;
    try {
      loadConfig({ ...validEnv, VIDEO_MEDIA_KEY_SECRET: short });
    } catch (error: unknown) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(ConfigError);
    expect((refused as ConfigError).offendingKeys).toEqual(['VIDEO_MEDIA_KEY_SECRET']);
    expect((refused as ConfigError).message).not.toContain(short);
  });

  it('classifies it as the platform’s own key, so a test run may hold it', () => {
    expect(platformKeys).toContain('VIDEO_MEDIA_KEY_SECRET');
    expect(providerKeys).not.toContain('VIDEO_MEDIA_KEY_SECRET');
  });

  // 002:T177 (PR #159's review, round 1, follow-up 4): «never the provider's own secret» is met by
  // the separate key, and an operator's copy-paste of another secret into it is refused on a hosted
  // server: the column key's 32 bytes, or LiveKit's secret as text. Neither is named by value.
  describe('a hosted server refuses another secret copied into it (002:T177, PR #159 FU4)', () => {
    const fu4 = '(002:T177, PR #159 FU4)';
    const productionLivekit = {
      ...validEnv,
      NODE_ENV: 'production',
      VIDEO_PROVIDER: 'livekit',
      LIVEKIT_URL: 'wss://ejazah-placeholder.livekit.cloud',
      LIVEKIT_API_KEY: 'APIplaceholder',
      LIVEKIT_API_SECRET: 'secret-placeholder',
    };
    const messageOf = (env: Record<string, string>): string => {
      try {
        loadConfig(env);
        return '';
      } catch (error: unknown) {
        if (!(error instanceof ConfigError)) throw error;
        return error.message;
      }
    };

    it('refuses the 32 bytes of ENCRYPTION_KEY, whatever their spelling, naming neither value', () => {
      const current = validEnv['ENCRYPTION_KEY'] ?? '';
      // The same 32 bytes in another text: the last character's two unused bits set.
      const sameBytes = `${current.slice(0, -2)}D=`;
      expect(sameBytes).not.toBe(current);
      expect(Buffer.from(sameBytes, 'base64').equals(Buffer.from(current, 'base64'))).toBe(true);
      for (const copied of [current, sameBytes]) {
        const env = { ...productionLivekit, VIDEO_MEDIA_KEY_SECRET: copied };
        expect(mediaKeyRefusals(env)).toEqual(['VIDEO_MEDIA_KEY_SECRET']);
        expect(messageOf(env)).toContain(fu4);
        expect(messageOf(env)).toMatch(/VIDEO_MEDIA_KEY_SECRET \(holds ENCRYPTION_KEY's bytes/);
        expect(messageOf(env)).not.toContain(current);
        expect(messageOf(env)).not.toContain(sameBytes);
      }
      expect(mediaKeyRefusals({ ...productionLivekit, VIDEO_MEDIA_KEY_SECRET: secret })).toEqual(
        [],
      );
    });

    it("refuses LiveKit's secret as text, naming neither value", () => {
      const env = {
        ...productionLivekit,
        LIVEKIT_API_SECRET: secret,
        VIDEO_MEDIA_KEY_SECRET: secret,
      };
      expect(mediaKeyRefusals(env)).toEqual(['VIDEO_MEDIA_KEY_SECRET']);
      expect(messageOf(env)).toContain(fu4);
      expect(messageOf(env)).toMatch(/VIDEO_MEDIA_KEY_SECRET \(equals LIVEKIT_API_SECRET/);
      expect(messageOf(env)).not.toContain(secret);
    });

    it('refuses neither in development or test, where the stand-ins run', () => {
      for (const nodeEnv of ['development', 'test']) {
        const current = validEnv['ENCRYPTION_KEY'] ?? '';
        expect(
          loadConfig({ ...validEnv, NODE_ENV: nodeEnv, VIDEO_MEDIA_KEY_SECRET: current })
            .VIDEO_MEDIA_KEY_SECRET,
        ).toBe(current);
        expect(
          loadConfig({
            ...productionLivekit,
            NODE_ENV: nodeEnv,
            LIVEKIT_API_SECRET: secret,
            VIDEO_MEDIA_KEY_SECRET: secret,
          }).VIDEO_MEDIA_KEY_SECRET,
        ).toBe(secret);
      }
    });

    it('compares no malformed value: the format refusal alone, never a throw', () => {
      // Both malformed alike: their decoded bytes would match, so only the guard keeps FU4 quiet.
      for (const malformed of ['not base64!', Buffer.alloc(16, 5).toString('base64')]) {
        const message = messageOf({
          ...productionLivekit,
          ENCRYPTION_KEY: malformed,
          VIDEO_MEDIA_KEY_SECRET: malformed,
        });
        expect(message).toMatch(/VIDEO_MEDIA_KEY_SECRET \(/);
        expect(message).not.toContain(fu4);
      }
    });
  });
});
