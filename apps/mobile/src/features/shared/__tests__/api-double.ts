// B10b: the API as the screens' specs see it (B11b adds the teacher's application and credentials,
// the subjects, and the documents upload; B15 the payout account; B16 the profile editor, its photo
// upload and the deletion). `useApi()` is replaced by a client whose procedures
// are mocks answering what each case says, and a session store in memory; an API refusal is the
// tRPC client error the real client raises, carrying the code and details the screens read.
import type { PublicConfig } from '@ijazah/contracts';
import { jest } from '@jest/globals';
import { TRPCClientError } from '@trpc/client';

import type { SessionStore, SessionTokens } from '../../../lib/storage';

export type Procedure = jest.Mock<(input?: unknown) => Promise<unknown>>;

const procedure = (): Procedure => jest.fn(async () => undefined);

/** A read refused NOT_FOUND unless a case plants an answer (006:T019). */
const notFound = (): Procedure =>
  jest.fn(async (): Promise<unknown> => {
    throw apiError('NOT_FOUND');
  });

/** A subscription's mock: the stream it opens never says anything (T065). */
export type Subscription = jest.Mock<
  (input: unknown, handlers: unknown) => { unsubscribe: jest.Mock<() => void> }
>;

const subscription = (): Subscription => jest.fn(() => ({ unsubscribe: jest.fn<() => void>() }));

/** 006:T030 (B-FA): `booking.assessment.freeStatus` answers no open offer unless a case plants one. */
const freeOff = (): Procedure => jest.fn(async (): Promise<unknown> => ({ state: 'off' }));

/** R1 T194: a one-time code request answers the wait before the next one, 120 s as seeded. */
const codeRequest = (): Procedure =>
  jest.fn(async (): Promise<unknown> => ({ retryAfterSeconds: 120 }));

/** 002:T285: nobody asks to sign in elsewhere unless a case plants a request. */
const nobodyAsks = (): Procedure => jest.fn(async (): Promise<unknown> => ({ request: null }));

/** Every procedure the B10b, B11b, B15 and B16 screens call, each a mock. */
export function fakeProcedures() {
  return {
    // 003:T109: read by the trial mark alone; unread unless a case plants an answer.
    platform: { publicConfig: { query: procedure() } },
    auth: {
      providerNonce: { mutate: procedure() },
      signInWithProvider: { mutate: procedure() },
      signOut: { mutate: procedure() },
      // 002:T285: a sign-in held by the account's other device, and that device's question.
      signInRequest: {
        wait: { mutate: procedure() },
        cancel: { mutate: procedure() },
        pending: { query: nobodyAsks() },
        answer: { mutate: procedure() },
      },
      email: {
        requestSignUpCode: { mutate: codeRequest() },
        verifySignUpCode: { mutate: procedure() },
        signIn: { mutate: procedure() },
        requestPasswordReset: { mutate: codeRequest() },
        resetPassword: { mutate: procedure() },
        // R1 T202: the reset in two steps, the code for a permit, then the new password.
        verifyResetCode: { mutate: procedure() },
        setNewPassword: { mutate: procedure() },
      },
    },
    onboarding: {
      requestEmailCode: { mutate: codeRequest() },
      complete: { mutate: procedure() },
    },
    account: {
      me: { query: procedure() },
      setLanguage: { mutate: procedure() },
      setTimezone: { mutate: procedure() },
      reportDeviceTimezone: { mutate: procedure() },
      updateProfile: { mutate: procedure() },
      // 002:T263: the photo taken off the account.
      removePhoto: { mutate: procedure() },
      delete: { mutate: procedure() },
      // 002:T234: the deletion page's pre-check; no answer unless a case plants one.
      deletionCheck: { query: procedure() },
      // R1 T206: a pending deletion cancelled, from its landing.
      cancelDeletion: { mutate: procedure() },
      // R1 T205: the version the person read, accepted from the Terms notice.
      acceptTerms: { mutate: procedure() },
      identityVerification: {
        get: { query: procedure() },
        submit: { mutate: procedure() },
      },
    },
    catalog: { subjects: { list: { query: procedure() } } },
    // B28 (T029, T030): the student's discovery.
    discovery: {
      browse: { query: procedure() },
      filters: { query: procedure() },
      teacher: { query: procedure() },
      // 003:T137: «معلمون متاحون هذا الأسبوع» on the first-time home.
      available: { query: procedure() },
    },
    // B30: the booking sheet (T044); Checkout, `CheckoutPrevious` and `CheckoutExpired` (T045),
    // and the outcomes (T046).
    booking: {
      slots: { query: procedure() },
      // 006:T030 (B-FA; FR-738 to FR-745, FR-761): the free assessment and a later package with the
      // same teacher; no open offer unless a case plants one.
      assessment: { bookFree: { mutate: procedure() }, freeStatus: { query: freeOff() } },
      programme: { bookAgain: { mutate: procedure() } },
    },
    checkout: {
      hold: { mutate: procedure() },
      current: { query: procedure() },
      pay: { mutate: procedure() },
      continue: { query: procedure() },
      status: { query: procedure() },
      retry: { mutate: procedure() },
    },
    // B31 (T050): the student's enrollments and home.
    enrollments: {
      list: { query: procedure() },
      get: { query: procedure() },
      // 003:T137: the student's home.
      home: { query: procedure() },
    },
    // 006:T019 (B-P4 lane a): the programme. `get` answers NOT_FOUND, the server's answer for an
    // enrollment that is not a programme, unless a case plants one.
    programme: {
      get: { query: notFound() },
      pay: { mutate: procedure() },
      renew: { mutate: procedure() },
      autoRenewOff: { mutate: procedure() },
      cancel: { mutate: procedure() },
      // 006:T020 (B-P4 lane b): the teacher's offer and stop request.
      offer: { mutate: procedure() },
      request: { mutate: procedure() },
      // 006:T030 (B-FA; FR-757, FR-758): the student's ends of an assessment that will not happen.
      noSuitableTime: { mutate: procedure() },
      requestRefund: { mutate: procedure() },
      // 006:T030 (B-FA; FR-754 amended 2026-12-01): each recitation enrollment's renewal switch.
      setRenewal: { mutate: procedure() },
    },
    teacher: {
      application: {
        get: { query: procedure() },
        submit: { mutate: procedure() },
        resubmit: { mutate: procedure() },
        reapply: { mutate: procedure() },
        markApprovedShown: { mutate: procedure() },
      },
      credentials: {
        list: { query: procedure() },
        add: { mutate: procedure() },
        replaceDocument: { mutate: procedure() },
        documentLink: { query: procedure() },
      },
      payout: {
        get: { query: procedure() },
        register: { mutate: procedure() },
      },
      // B26 (T023): the public profile.
      profile: {
        get: { query: procedure() },
        update: { mutate: procedure() },
      },
      // B26 (T021): the teacher's packages.
      packages: {
        list: { query: procedure() },
        create: { mutate: procedure() },
        update: { mutate: procedure() },
        // 003:T113: the editor's average-price hint.
        averagePrice: { query: procedure() },
      },
      // B26 (T022): the teacher's availability.
      slots: {
        list: { query: procedure() },
        create: { mutate: procedure() },
        update: { mutate: procedure() },
      },
      // 003:T132: the teacher's make-up-only times; the list refused NOT_FOUND unless a case plants
      // an answer (006:T019's precedent), so a screen that reads it beside another draws nothing.
      makeupTimes: {
        list: { query: notFound() },
        create: { mutate: procedure() },
        delete: { mutate: procedure() },
      },
      // B31 (T051): the teacher's students and day.
      students: {
        list: { query: procedure() },
        get: { query: procedure() },
      },
      today: { query: procedure() },
    },
    // 005:T029: the notification centre; nothing recorded unless a case plants rows.
    notifications: {
      list: {
        query: jest.fn(async (): Promise<unknown> => ({
          items: [],
          timezone: 'Africa/Cairo',
          answeredAt: '2026-12-15T10:00:00.000Z',
        })) as Procedure,
      },
      unreadCount: { query: jest.fn(async (): Promise<unknown> => ({ unread: 0 })) as Procedure },
      markRead: { mutate: procedure() },
      markAllRead: { mutate: procedure() },
    },
    // B40a (T065): the live channel the root opens while signed in; a stream that never says anything.
    live: {
      events: { subscribe: subscription() },
    },
  };
}

export type FakeProcedures = ReturnType<typeof fakeProcedures>;

/** The session store in memory, with what it holds. */
export function memorySessions(initial: SessionTokens | null = null) {
  let current = initial;
  const store: SessionStore = {
    read: async () => current,
    write: async (tokens) => {
      current = tokens;
    },
    clear: async () => {
      current = null;
    },
  };
  return { store, current: () => current };
}

export interface FakeApi {
  readonly api: FakeProcedures;
  readonly sessions: ReturnType<typeof memorySessions>;
  /** What `useApi()` returns. */
  readonly value: {
    readonly client: {
      readonly api: FakeProcedures;
      readonly publicConfig: jest.Mock<() => Promise<PublicConfig>>;
      /** The documents upload: a fresh document id for each file unless a case says otherwise. */
      readonly uploadDocument: jest.Mock<
        (kind: 'identity' | 'credential', file: { uri: string; name: string }) => Promise<string>
      >;
      /** The photo upload: a signed link to the new photo unless a case says otherwise (B16). */
      readonly uploadPhoto: jest.Mock<
        (file: { uri: string; name: string; mimeType: string }) => Promise<string>
      >;
    };
    readonly sessions: SessionStore;
  };
}

/** `platform.publicConfig`'s checkout numbers at their seeded defaults (B30, T046; FR-383). */
export const CHECKOUT_POLLING: PublicConfig['checkout'] = {
  confirmationTimeoutSeconds: 15,
  processingPollSeconds: 2,
  confirmingPollSeconds: 30,
  confirmingPollWindowMinutes: 10,
};

/** What `useApi()` answers in a spec. */
export function fakeApi(termsVersion = '2026-10'): FakeApi {
  const api = fakeProcedures();
  const sessions = memorySessions();
  const publicConfig = jest.fn(async (): Promise<PublicConfig> => ({
    supportEmail: 'support@ijazah.test',
    termsVersion,
    checkout: CHECKOUT_POLLING,
    teacherSharePercent: 70,
    paymentMode: 'test',
    // B-P4 round 2 (Q-B1 (a); rule d): the programme's switch, off as seeded.
    programmeEnabled: false,
  }));
  let uploaded = 0;
  const uploadDocument = jest.fn(
    async (_kind: 'identity' | 'credential', _file: { uri: string; name: string }) => {
      uploaded += 1;
      return `0193a6f0-0000-7000-8000-${String(uploaded).padStart(12, '0')}`;
    },
  );
  const uploadPhoto = jest.fn(
    async (_file: { uri: string; name: string; mimeType: string }) =>
      'https://files.ijazah.test/photos/new.jpg?signature=1',
  );
  return {
    api,
    sessions,
    value: { client: { api, publicConfig, uploadDocument, uploadPhoto }, sessions: sessions.store },
  };
}

/** The error the client raises for an API refusal of `code`. */
export function apiError(
  code: string,
  details: readonly { path: string; code: string }[] = [],
): TRPCClientError<never> {
  return new TRPCClientError('refused', {
    meta: { responseJSON: { error: { code, message: 'refused', details } } },
  });
}

export const tokens = { accessToken: 'access-1', refreshToken: 'refresh-1' };

/** 002:T255: `platform.publicConfig` as a server that takes real payments. */
export function livePayments(fake: FakeApi): void {
  const { publicConfig } = fake.value.client;
  const trial = publicConfig.getMockImplementation();
  if (trial === undefined) throw new Error('no public configuration to set the payment mode in');
  publicConfig.mockImplementation(async () => ({ ...(await trial()), paymentMode: 'live' }));
}

/** 002:T250 (SRS DEC-165): `platform.publicConfig` as a server whose new bookings are turned off. */
export function newBookingsOff(fake: FakeApi): void {
  const { publicConfig } = fake.value.client;
  const on = publicConfig.getMockImplementation();
  if (on === undefined) throw new Error('no public configuration to turn new bookings off in');
  publicConfig.mockImplementation(async () => ({ ...(await on()), newBookings: false }));
}

/** 002:T250: a new booking's refusal while they are off. */
export const NEW_BOOKINGS_OFF = [
  { path: 'cause', code: 'feature_off' },
  { path: 'switch', code: 'new_bookings' },
] as const;
