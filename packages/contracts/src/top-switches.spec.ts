// B-FA lane k (2026-12-01; the owner's «موافق على كله», typed in B-FA's implementing session; SRS
// DEC-94's, DEC-116's and DEC-118's notes; FR-763, FR-756's note; T033, T029's amendment; the owner's
// Q-p9 (a), «موافق»): the contract's additions, each additive (R-API-9). Written before them and run
// red first, each case on its own assertion:
//   - `booking.programme.bookAgain`'s `feature_off` (the switch `book_again_enabled` off);
//   - `settings.update`'s `confirmation`, the typed word of a top switch (FR-736's words, either
//     language), its refusal `confirmation_word`, and `settings.list`'s `topSwitches`;
//   - the «did not happen» answer's `not_held_offer_sent`;
//   - the lists' `listedSession.notHeldAgreed`.
import { describe, expect, it } from 'vitest';

import {
  adminSettingsListOutput,
  adminSettingsUpdateInput,
  settingWordRefusal,
} from './admin/settings.js';
import { listedSession } from './enrollments.js';
import { packageCreateRefusal } from './packages.js';
import { publicConfigOutput } from './platform.js';
import { bookAgainRefusal, programmeOfferRefusal, programmeOfferTerms } from './programme.js';
import { sessionsAssessmentNotHeldRefusalCause, sessionsGetOutput } from './sessions.js';

const KEY = '0199d0a0-0000-7000-8000-00000000c033';

describe('bookAgain’s feature_off (T033, FR-763)', () => {
  it('names feature_off among its causes', () => {
    expect(bookAgainRefusal.options).toContain('feature_off');
  });
});

describe('settings.update’s typed word (T033, FR-763)', () => {
  const asked = { key: 'programme_enabled', value: 0, reason: 'ثغرة', idempotencyKey: KEY };

  it.each(['تشغيل', 'turn on', 'إيقاف', 'turn off'])('carries the word «%s»', (word) => {
    expect(adminSettingsUpdateInput.parse({ ...asked, confirmation: word }).confirmation).toBe(
      word,
    );
  });

  it('still parses a change with no word (every other key)', () => {
    expect(adminSettingsUpdateInput.safeParse(asked).success).toBe(true);
  });

  it('refuses a word that is no action’s', () => {
    expect(adminSettingsUpdateInput.safeParse({ ...asked, confirmation: 'نعم' }).success).toBe(
      false,
    );
  });

  it('names the word’s refusal confirmation_word', () => {
    expect(settingWordRefusal.options).toEqual(['confirmation_word']);
  });

  it('lists the top switches by key', () => {
    const listed = adminSettingsListOutput.parse({
      items: [],
      topSwitches: ['programme_enabled', 'recitation_programme_enabled', 'book_again_enabled'],
    });
    expect(listed.topSwitches).toEqual([
      'programme_enabled',
      'recitation_programme_enabled',
      'book_again_enabled',
    ]);
  });
});

describe('the «did not happen» answer’s not_held_offer_sent (T029 amended, FR-756)', () => {
  it('names not_held_offer_sent among its causes', () => {
    expect(sessionsAssessmentNotHeldRefusalCause.options).toContain('not_held_offer_sent');
  });
});

describe('the lists’ notHeldAgreed (Q-p9 (a))', () => {
  const LISTED = {
    sessionId: KEY,
    sequenceNumber: 1,
    localDate: '2026-12-02',
    startTimeLocal: '17:00',
    timezone: 'Africa/Cairo',
    startsAt: '2026-12-02T15:00:00.000Z',
    endsAt: '2026-12-02T15:30:00.000Z',
    status: 'cancelled_by_agreement',
    pendingCancellation: false,
    disputed: false,
  } as const;

  it('carries notHeldAgreed on an agreed session', () => {
    expect(listedSession.parse({ ...LISTED, notHeldAgreed: true }).notHeldAgreed).toBe(true);
  });

  it('still parses a session with none', () => {
    expect(listedSession.parse(LISTED).notHeldAgreed).toBeUndefined();
  });
});

// B-FA lane k, second run (the owner's «أيوة الاتنين» on lane p's Q-p10 (a), 2026-12-01): `sessions.get`'s
// `notHeldClaimOpen`, whether a claim by the caller would be admitted now. Red first.
describe('sessions.get’s notHeldClaimOpen (Q-p10 (a))', () => {
  const GOT = {
    sessionId: KEY,
    enrollmentId: '0199d0a0-0000-7000-8000-00000000c034',
    sequenceNumber: 1,
    localDate: '2026-12-02',
    startTimeLocal: '17:00',
    timezone: 'Africa/Cairo',
    startsAt: '2026-12-02T15:00:00.000Z',
    endsAt: '2026-12-02T15:30:00.000Z',
    lengthMinutes: 30,
    status: 'done',
    counterparty: {
      userId: '0199d0a0-0000-7000-8000-00000000c035',
      displayName: 'أحمد سالم',
      deleted: false,
    },
    join: { opensAt: '2026-12-02T14:50:00.000Z', closesAt: '2026-12-02T15:30:00.000Z' },
    counterpartyInRoom: false,
  } as const;

  it('carries true and false', () => {
    expect(sessionsGetOutput.parse({ ...GOT, notHeldClaimOpen: true }).notHeldClaimOpen).toBe(true);
    expect(sessionsGetOutput.parse({ ...GOT, notHeldClaimOpen: false }).notHeldClaimOpen).toBe(
      false,
    );
  });

  it('still parses an answer with none', () => {
    expect(sessionsGetOutput.parse(GOT).notHeldClaimOpen).toBeUndefined();
  });
});

// B-FA lane k, third run (006:T034; FR-764; the owner's «ايوة صح» and «موافق عالاتنين», 2026-12-01; the
// review session's decision on the public config): the creation switches' contract. Red first.
describe('the per-track creation switches (006:T034, FR-764)', () => {
  it('names the create refusal package_creation_off', () => {
    // 003:T135 (R3, rule d): + `ijazah_not_approved`, additive.
    expect(packageCreateRefusal.options).toEqual([
      'package_creation_off',
      'ijazah_not_approved',
      // 006:T058 (rule d).
      'dollar_prices_required',
      'rate_missing',
    ]);
  });

  it('answers packageCreation per track on the public config, and recitationProgrammeEnabled no more', () => {
    const shape = publicConfigOutput.shape as Record<string, unknown>;
    expect(Object.keys(shape)).toContain('packageCreation');
    expect(Object.keys(shape)).not.toContain('recitationProgrammeEnabled');
  });

  it('drops bookAgain’s programme_disabled: the switch no longer closes the booking', () => {
    expect(bookAgainRefusal.options).not.toContain('programme_disabled');
  });
});

// B-FA lane k, fourth run (006:T035; FR-765; the owner's «التسميع بيبقى بالشهر … فالحصص المختارة تبقى جوه نطاق
// الشهر», 2026-12-01): a recitation offer is one month. Red first.
describe('the recitation offer’s month (006:T035, FR-765)', () => {
  it('names the offer’s refusal recitation_sessions_above_month', () => {
    expect(programmeOfferRefusal.options).toContain('recitation_sessions_above_month');
  });

  it('carries the offer form’s maximum on the teacher’s terms', () => {
    const terms = {
      slotMinutes: 45,
      prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
      maxSessionCount: 4,
    };
    expect(programmeOfferTerms.parse(terms).maxSessionCount).toBe(4);
  });
});
