// T038 — `platform.publicConfig` (FR-145, ADR 0021 D4; app-surface.md "`platform` and `catalog`").
//
// One public, rate-limited query answering `{ supportEmail, termsVersion, checkout }`: the address
// from the configuration (`SUPPORT_EMAIL`, never an admin setting), the version from the
// `terms_version` setting and (T002, FR-383, FR-412) the four checkout numbers the phone polls by,
// each from its setting, all read through the services the request context carries, so the router
// stays a static value the contract snapshot reads. It is a query, so an HTTP cache may hold it;
// the apps cache the last value and never block start-up on it (the phone foundation, B6).
import { describe, expect, it, vi } from 'vitest';
import type { RateLimiter } from '../platform/guards/rate-limit.guard.js';
import { createLogger } from '../platform/logging/logger.js';
import { SettingError, type SettingsReader } from '../platform/settings/settings-reader.js';
import { PUBLIC_PAGE_RATE_LIMIT } from '../platform/web/route.js';
import { type AppServices, createAppContext } from './context.js';
import { createAppCallerFactory, createAppRouter } from './procedures.js';
import { platformRouter } from './public-config.router.js';
import {
  unusedBookingServices,
  unusedCatalogServices,
  unusedCertificationServices,
  unusedModerationServices,
  unusedChatServices,
  unusedCheckoutServices,
  unusedDiscoveryServices,
  unusedIdentityServices,
  unusedSessionsServices,
  unusedTeacherProfileServices,
  unusedVerificationServices,
} from './services.fixtures.js';

const log = createLogger({ level: 'info', destination: { write: () => undefined } });
const CLIENT = '203.0.113.9';

// The checkout numbers differ from the seeded defaults, so the answer can only come from the rows.
const STORED: Readonly<Record<string, unknown>> = {
  terms_version: '2026-10',
  checkout_confirmation_timeout_seconds: 20,
  checkout_processing_poll_seconds: 3,
  checkout_confirming_poll_seconds: 45,
  checkout_confirming_poll_window_minutes: 12,
  // 003:T104 (Q-A3 (a)): not the seed's 70, so the answer can only come from the row.
  teacher_share_percent: 65,
  // B-P4 round 2 (Q-B1 (a)): on, not the seed's 0, so the answer can only come from the row.
  programme_enabled: 1,
  // 006:T034 (rule d): the recitation track's creation switch, on as seeded.
  recitation_programme_enabled: 1,
  // B-FA lane r2 (006:T028 amended): not the seed's 5, so the answer can only come from the row.
  renewal_pay_days: 6,
  // 006:T043/T044 (B-MW lane h, Q-f5): the weekly times' four switches, not all as seeded (1).
  multiple_weekly_times_enabled: 1,
  time_change_add_enabled: 0,
  time_change_swap_enabled: 1,
  time_change_remove_enabled: 0,
  // 004:T086: not the seed's 10485760, so the answer can only come from the row.
  upload_max_bytes: 5_242_880,
  // 004:T089: off, not the seed's 1, so the answer can only come from the row.
  chat_attachments_enabled: 0,
  // 004:T090 (R3): on, as seeded.
  move_request_enabled: 1,
  // 003:T138 (R3): on, not the seed's 0, so the answer can only come from the row.
  postponement_enabled: 1,
  // 005:T029: on, as seeded.
  notification_centre_enabled: 1,
  // 004:T093: not the seed's 5, so the answer can only come from the row.
  room_end_warning_minutes: 7,
  // 002:T250: off, not the seed's 1, so the answer can only come from the row.
  new_bookings_enabled: 0,
};

const CHECKOUT_KEYS = [
  'checkout_confirmation_timeout_seconds',
  'checkout_processing_poll_seconds',
  'checkout_confirming_poll_seconds',
  'checkout_confirming_poll_window_minutes',
] as const;

/** The stored rows; a key whose value is `undefined` is not stored. */
function settingsOf(stored: Readonly<Record<string, unknown>>): SettingsReader {
  return {
    read: async (key, schema) => {
      if (stored[key] === undefined) throw new SettingError(key, 'missing');
      const parsed = schema.safeParse(stored[key]);
      if (!parsed.success) throw new SettingError(key, 'invalid');
      return parsed.data;
    },
  };
}

function fixture(
  changes: Readonly<Record<string, unknown>> = {},
  publicConfig: AppServices['publicConfig'] = {
    supportEmail: 'support@ijazah.invalid',
    paymentMode: 'test',
  },
) {
  const check = vi.fn(async () => undefined);
  const rateLimiter = { check } as unknown as RateLimiter;
  const services: AppServices = {
    settings: settingsOf({ ...STORED, ...changes }),
    publicConfig,
    subjects: {
      listActive: async () => {
        throw new Error('not read here');
      },
    },
    identity: unusedIdentityServices,
    verification: unusedVerificationServices,
    catalog: unusedCatalogServices,
    teacherProfile: unusedTeacherProfileServices,
    discovery: unusedDiscoveryServices,
    booking: unusedBookingServices,
    checkout: unusedCheckoutServices,
    sessions: unusedSessionsServices,
    chat: unusedChatServices,
    certification: unusedCertificationServices,
    moderation: unusedModerationServices,
  };
  const router = createAppRouter({ platform: platformRouter });
  const caller = createAppCallerFactory(router)(
    createAppContext({ session: null, log, rateLimiter, clientAddress: CLIENT, services }),
  );
  return { caller, check, router };
}

describe('platform.publicConfig (T038, FR-145)', () => {
  it('answers the support address from the configuration and the terms version from the setting', async () => {
    const { caller } = fixture();
    await expect(caller.platform.publicConfig()).resolves.toMatchObject({
      supportEmail: 'support@ijazah.invalid',
      termsVersion: '2026-10',
    });
  });

  it('answers the four checkout numbers the phone polls by, each from its setting (T002, FR-383, FR-412)', async () => {
    const { caller } = fixture();
    await expect(caller.platform.publicConfig()).resolves.toEqual({
      supportEmail: 'support@ijazah.invalid',
      termsVersion: '2026-10',
      checkout: {
        confirmationTimeoutSeconds: 20,
        processingPollSeconds: 3,
        confirmingPollSeconds: 45,
        confirmingPollWindowMinutes: 12,
      },
      teacherSharePercent: 65,
      paymentMode: 'test',
      // B-P4 round 2 (Q-B1 (a)): the programme's switch, from its row.
      programmeEnabled: true,
      // 006:T034 (B-FA lane k, rule d; FR-764): each track's creation switch, from its row.
      packageCreation: { ijazah: true, recitation: true },
      // B-FA lane r2 (rule d; 006:T028 amended): the renewal's days to pay, from its row.
      renewalPayDays: 6,
      // 006:T043/T044 (B-MW lane h, rule d; Q-f5): the weekly times' four switches, from their rows.
      weeklyTimes: { multiple: true, add: false, swap: true, remove: false },
      // 004:T086 (rule d): the largest file an upload takes, from its row.
      uploadMaxBytes: 5_242_880,
      // 004:T089 (rule d): the chat's files, from their switch's row.
      chatAttachments: false,
      // 004:T090 (R3): the move request, from its switch's row.
      moveRequest: true,
      // 003:T138 (R3): the postponement without consent, from its switch's row.
      postponement: true,
      // 005:T029 (rule d): the notification centre, from its switch's row.
      notificationCentre: true,
      // 004:T093 (rule d): the room's end warning, from its row.
      roomEndWarningMinutes: 7,
      // 002:T250 (rule d): new bookings, off as the row says.
      newBookings: false,
    });
  });

  // B-P4 round 2 (the owner's delegation to the review session, 2026-11-25; Q-B1 (a); SRS §3.14,
  // DEC-94): whether the programme is turned on, read on every call from `programme_enabled` (1 on,
  // 0 off), so the phone shows the programme's entries only while it is on.
  // 006:T034 (B-FA lane k, rule d; FR-764; the owner's «ايوة صح», 2026-12-01): every package is a
  // programme one and the switch is the ijazah track's creation, so programmeEnabled is true whatever
  // it says; the switch reaches the phone as `packageCreation.ijazah`.
  it('answers programmeEnabled true whatever programme_enabled says (006:T034)', async () => {
    await expect(fixture().caller.platform.publicConfig()).resolves.toMatchObject({
      programmeEnabled: true,
    });
    await expect(
      fixture({ programme_enabled: 0 }).caller.platform.publicConfig(),
    ).resolves.toMatchObject({ programmeEnabled: true, packageCreation: { ijazah: false } });
  });

  it('fails closed when programme_enabled is not stored or is not 0 or 1 (B-P4, Q-B1 (a))', async () => {
    for (const value of [undefined, 2, true, '1']) {
      await expect(
        fixture({ programme_enabled: value }).caller.platform.publicConfig(),
      ).rejects.toMatchObject({ cause: expect.any(SettingError) });
    }
  });

  it('answers the payment mode the server runs in, so every app shows «نسخة تجريبية» in test mode (003:T109)', async () => {
    const live = fixture({}, { supportEmail: 'support@ijazah.invalid', paymentMode: 'live' });
    await expect(live.caller.platform.publicConfig()).resolves.toMatchObject({
      paymentMode: 'live',
    });
    await expect(fixture().caller.platform.publicConfig()).resolves.toMatchObject({
      paymentMode: 'test',
    });
  });

  it('fails closed when the payment mode is not wired, never answering a mode of its own (003:T109)', async () => {
    const unwired = fixture({}, { supportEmail: 'support@ijazah.invalid' });
    await expect(unwired.caller.platform.publicConfig()).rejects.toThrow();
  });

  it("answers the teacher's share rate from its setting, so the package editor shows the share as the price is typed (003:T104, Q-A3 (a))", async () => {
    const { caller } = fixture();
    await expect(caller.platform.publicConfig()).resolves.toMatchObject({
      teacherSharePercent: 65,
    });
    await expect(
      fixture({ teacher_share_percent: 0 }).caller.platform.publicConfig(),
    ).resolves.toMatchObject({ teacherSharePercent: 0 });
  });

  it("fails closed when the teacher's share rate is not stored or is not a whole percent from 0 to 100 (003:T104)", async () => {
    for (const value of [undefined, -1, 101, 70.5, '70']) {
      await expect(
        fixture({ teacher_share_percent: value }).caller.platform.publicConfig(),
      ).rejects.toMatchObject({ cause: expect.any(SettingError) });
    }
  });

  it('is public and counts the client address under rate_limit_public_page (T170)', async () => {
    const { caller, check, router } = fixture();
    await caller.platform.publicConfig();
    expect(check).toHaveBeenCalledWith(
      PUBLIC_PAGE_RATE_LIMIT,
      { kind: 'identifier', value: CLIENT },
      'platform.publicConfig',
    );
    const procedures = router._def.procedures as unknown as Record<
      string,
      { _def: { meta?: { surface: string; caller?: string; rateLimit?: string } } }
    >;
    const procedure = procedures['platform.publicConfig'];
    expect(procedure?._def.meta).toEqual({
      surface: 'app',
      caller: 'public',
      rateLimit: PUBLIC_PAGE_RATE_LIMIT,
    });
  });

  it('fails closed when the terms version is not stored or is not a version (FR-034)', async () => {
    await expect(
      fixture({ terms_version: undefined }).caller.platform.publicConfig(),
    ).rejects.toMatchObject({ cause: expect.any(SettingError) });
    await expect(
      fixture({ terms_version: '' }).caller.platform.publicConfig(),
    ).rejects.toMatchObject({ cause: expect.any(SettingError) });
  });

  it.each(CHECKOUT_KEYS)(
    'fails closed when %s is not stored or is not a positive whole number (T002, FR-412)',
    async (key) => {
      for (const value of [undefined, 0, 1.5, '2']) {
        await expect(
          fixture({ [key]: value }).caller.platform.publicConfig(),
        ).rejects.toMatchObject({ cause: expect.any(SettingError) });
      }
    },
  );
});

// 006:T034 (B-FA lane k; FR-764; the review session's decision of 2026-12-01): whether each track takes
// a new package, `packageCreation`, from the creation switches read on every call by catalog's own
// `switchOnOf` (1 on, 0 off), so the phone disables «create package» before a press; a missing or
// invalid row fails closed. Replaces lane x's unreleased `recitationProgrammeEnabled`. Red first.
describe('platform.publicConfig’s packageCreation (006:T034)', () => {
  it('answers both tracks on from their rows, and no recitationProgrammeEnabled', async () => {
    const answer = await fixture().caller.platform.publicConfig();
    expect(answer.packageCreation).toEqual({ ijazah: true, recitation: true });
    expect(answer).not.toHaveProperty('recitationProgrammeEnabled');
  });

  it('answers each track off from its own row, the other untouched', async () => {
    await expect(
      fixture({ recitation_programme_enabled: 0 }).caller.platform.publicConfig(),
    ).resolves.toMatchObject({ packageCreation: { ijazah: true, recitation: false } });
    await expect(
      fixture({ programme_enabled: 0 }).caller.platform.publicConfig(),
    ).resolves.toMatchObject({ packageCreation: { ijazah: false, recitation: true } });
  });

  it('fails closed when the recitation row is not stored or is not 0 or 1', async () => {
    for (const value of [undefined, 2, true, '1']) {
      await expect(
        fixture({ recitation_programme_enabled: value }).caller.platform.publicConfig(),
      ).rejects.toMatchObject({ cause: expect.any(SettingError) });
    }
  });
});

// B-FA lane r2 (006:T028 amended; the review session's rule, 2026-12-01): `renewal_pay_days`, so the
// phone says «محجوزًا له {days}» and reads no setting. Written before the field, run red first.
describe('platform.publicConfig’s renewalPayDays (B-FA lane r2)', () => {
  it('answers it from its row', async () => {
    await expect(fixture().caller.platform.publicConfig()).resolves.toMatchObject({
      renewalPayDays: 6,
    });
    await expect(
      fixture({ renewal_pay_days: 28 }).caller.platform.publicConfig(),
    ).resolves.toMatchObject({ renewalPayDays: 28 });
  });
});

// 006:T043/T044 (B-MW lane h, Q-f5; owner-decisions §H 63): the weekly times' four switches, each read
// on every call from its row (1 on, 0 off), so the phone hides an action the server refuses; a missing
// or invalid row fails closed. Written before the field, run red first.
describe('platform.publicConfig’s weeklyTimes (Q-f5)', () => {
  const KEYS = {
    multiple: 'multiple_weekly_times_enabled',
    add: 'time_change_add_enabled',
    swap: 'time_change_swap_enabled',
    remove: 'time_change_remove_enabled',
  } as const;
  const ALL_ON = Object.fromEntries(Object.values(KEYS).map((key) => [key, 1]));

  it('answers the four switches from their rows', async () => {
    await expect(fixture().caller.platform.publicConfig()).resolves.toMatchObject({
      weeklyTimes: { multiple: true, add: false, swap: true, remove: false },
    });
  });

  it.each(Object.keys(KEYS) as (keyof typeof KEYS)[])(
    'answers %s off from its own row, the other three on',
    async (field) => {
      const answer = await fixture({ ...ALL_ON, [KEYS[field]]: 0 }).caller.platform.publicConfig();
      expect(answer.weeklyTimes).toEqual({
        multiple: field !== 'multiple',
        add: field !== 'add',
        swap: field !== 'swap',
        remove: field !== 'remove',
      });
    },
  );

  it.each(Object.values(KEYS))(
    'fails closed when %s is not stored or is not 0 or 1',
    async (key) => {
      for (const value of [undefined, 2, true, '1']) {
        await expect(
          fixture({ [key]: value }).caller.platform.publicConfig(),
        ).rejects.toMatchObject({ cause: expect.any(SettingError) });
      }
    },
  );
});

// 004:T086 (FR-SESS-7 as amended on 2026-12-08; SRS §3.14): `upload_max_bytes`, so the phone refuses a
// larger file before it reads it; a missing or invalid row fails closed. Run red first.
describe('platform.publicConfig’s uploadMaxBytes (004:T086)', () => {
  it('answers it from its row', async () => {
    await expect(fixture().caller.platform.publicConfig()).resolves.toMatchObject({
      uploadMaxBytes: 5_242_880,
    });
  });

  it('fails closed when it is not stored or is not a positive whole number', async () => {
    for (const value of [undefined, 0, 1.5, '10']) {
      await expect(
        fixture({ upload_max_bytes: value }).caller.platform.publicConfig(),
      ).rejects.toMatchObject({ cause: expect.any(SettingError) });
    }
  });
});

// 004:T089 (SRS §3.14, DEC-129; «off = hide in the app + the server refuses»): `chat_attachments_enabled`,
// so the phone hides the attach button; a missing or invalid row fails closed. Run red first.
describe('platform.publicConfig’s chatAttachments (004:T089)', () => {
  it('answers the switch from its row', async () => {
    await expect(fixture().caller.platform.publicConfig()).resolves.toMatchObject({
      chatAttachments: false,
    });
    await expect(
      fixture({ chat_attachments_enabled: 1 }).caller.platform.publicConfig(),
    ).resolves.toMatchObject({ chatAttachments: true });
  });

  it('fails closed when it is not stored or is not 0 or 1', async () => {
    for (const value of [undefined, 2, true, '1']) {
      await expect(
        fixture({ chat_attachments_enabled: value }).caller.platform.publicConfig(),
      ).rejects.toMatchObject({ cause: expect.any(SettingError) });
    }
  });
});

// 004:T090 (R3; SRS §3.14, DEC-132, R3 (b); «off = hide in the app + the server refuses»):
// `move_request_enabled`, so the phone hides «حلقة واحدة فقط»; a missing or invalid row fails closed.
describe('platform.publicConfig’s moveRequest (004:T090)', () => {
  it('answers the switch from its row', async () => {
    await expect(fixture().caller.platform.publicConfig()).resolves.toMatchObject({
      moveRequest: true,
    });
    await expect(
      fixture({ move_request_enabled: 0 }).caller.platform.publicConfig(),
    ).resolves.toMatchObject({ moveRequest: false });
  });

  it('fails closed when it is not stored or is not 0 or 1', async () => {
    for (const value of [undefined, 2, true, '1']) {
      await expect(
        fixture({ move_request_enabled: value }).caller.platform.publicConfig(),
      ).rejects.toMatchObject({ cause: expect.any(SettingError) });
    }
  });
});

// 005:T029 (SRS §3.14, DEC-142; «off = hide in the app + the server refuses»):
// `notification_centre_enabled`, so the phone hides the bell and its page; a missing or invalid row
// fails closed.
describe('platform.publicConfig’s notificationCentre (005:T029)', () => {
  it('answers the switch from its row', async () => {
    await expect(fixture().caller.platform.publicConfig()).resolves.toMatchObject({
      notificationCentre: true,
    });
    await expect(
      fixture({ notification_centre_enabled: 0 }).caller.platform.publicConfig(),
    ).resolves.toMatchObject({ notificationCentre: false });
  });

  it('fails closed when it is not stored or is not 0 or 1', async () => {
    for (const value of [undefined, 2, true, '1']) {
      await expect(
        fixture({ notification_centre_enabled: value }).caller.platform.publicConfig(),
      ).rejects.toMatchObject({ cause: expect.any(SettingError) });
    }
  });
});

// 003:T138 (R3; SRS §3.14, DEC-132; «off = hide in the app + the server refuses»):
// `postponement_enabled`, so both phones hide the postpone entry; a missing or invalid row fails closed.
describe('platform.publicConfig’s postponement (003:T138)', () => {
  it('answers the switch from its row', async () => {
    await expect(fixture().caller.platform.publicConfig()).resolves.toMatchObject({
      postponement: true,
    });
    await expect(
      fixture({ postponement_enabled: 0 }).caller.platform.publicConfig(),
    ).resolves.toMatchObject({ postponement: false });
  });

  it('fails closed when it is not stored or is not 0 or 1', async () => {
    for (const value of [undefined, 2, true, '1']) {
      await expect(
        fixture({ postponement_enabled: value }).caller.platform.publicConfig(),
      ).rejects.toMatchObject({ cause: expect.any(SettingError) });
    }
  });
});

// 004:T093 (SRS DEC-144, FR-SESS-21 as amended; 004 FR-517): `room_end_warning_minutes`, so the room's
// timer turns into the warning that many minutes before the scheduled end; 0 is no warning; a missing
// or invalid row fails closed. Run red first.
describe('platform.publicConfig’s roomEndWarningMinutes (004:T093)', () => {
  it('answers it from its row, 0 included', async () => {
    await expect(fixture().caller.platform.publicConfig()).resolves.toMatchObject({
      roomEndWarningMinutes: 7,
    });
    await expect(
      fixture({ room_end_warning_minutes: 0 }).caller.platform.publicConfig(),
    ).resolves.toMatchObject({ roomEndWarningMinutes: 0 });
  });

  it('fails closed when it is not stored or is not a whole number of minutes', async () => {
    for (const value of [undefined, -1, 1.5, '5']) {
      await expect(
        fixture({ room_end_warning_minutes: value }).caller.platform.publicConfig(),
      ).rejects.toMatchObject({ cause: expect.any(SettingError) });
    }
  });
});

// 002:T250 (SRS §3.14, DEC-165): whether a new booking may start, from `new_bookings_enabled`; a
// missing or invalid row fails closed.
describe('platform.publicConfig’s newBookings (002:T250)', () => {
  it('answers it from its row, on and off', async () => {
    for (const [stored, newBookings] of [
      [1, true],
      [0, false],
    ] as const) {
      await expect(
        fixture({ new_bookings_enabled: stored }).caller.platform.publicConfig(),
      ).resolves.toMatchObject({ newBookings });
    }
  });

  it('fails closed on a missing and an invalid row', async () => {
    for (const stored of [undefined, 2]) {
      await expect(
        fixture({ new_bookings_enabled: stored }).caller.platform.publicConfig(),
      ).rejects.toThrow();
    }
  });
});
