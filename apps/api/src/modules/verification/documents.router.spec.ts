// T068 — the administrator surface's `documents` and `users` namespaces as they are served
// (admin-surface.md "`documents`"; FR-160, FR-166, NFR-SEC-3). Every procedure is the administrator
// kind (refusals, one transaction, the entry with the session's actor, nothing of a refused call).
// Viewing a document is audited as `document.view` on the document; the identity request's three
// actions on the person (with the reason and the new request) and on the request (with the note).
// What the requests do is `verification-request.service.spec.ts`'s.
import type { UsersGetOutput, UsersListOutput } from '@ijazah/contracts/admin';
import { describe, expect, it } from 'vitest';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { RateLimiter } from '../../platform/guards/rate-limit.guard.js';
import { publisherOn } from '../../platform/live/live-publisher.js';
import { createLogger } from '../../platform/logging/logger.js';
import { adminContextsOver, SPEC_ADMIN, VERIFIED } from '../../surfaces/admin-surface.fixtures.js';
import { type AdminSurfaceServices, createAdminContext } from '../../surfaces/context.js';
import {
  createAdminCallerFactory,
  createAdminRouter,
  toErrorShape,
} from '../../surfaces/procedures.js';
import { unusedAdminServices } from '../../surfaces/services.fixtures.js';
import { documentsRouter, usersRouter } from './documents.router.js';

const callerFor = createAdminCallerFactory(
  createAdminRouter({ documents: documentsRouter, users: usersRouter }),
);

const DOCUMENT = '0199d0a0-0000-7000-8000-0000000000d1';
const REQUEST = '0199d0a0-0000-7000-8000-0000000000e1';
const PERSON = '0199d0a0-0000-7000-8000-0000000000c1';
/** T081 of specs/004-sessions: an administrator's deletion at the owner's request. */
const DELETION = {
  targetUserId: PERSON,
  reason: 'طلب صاحب الحساب الحذف عبر الدعم',
  idempotencyKey: 'users-delete-key-0001',
};
const NEXT_REQUEST = '0199d0a0-0000-7000-8000-0000000000e2';
/** R1 T207: an administrator's removal of a linked sign-in. */
const IDENTITY = '0199d0a0-0000-7000-8000-0000000207a1';
const REMOVING = {
  targetUserId: PERSON,
  identityId: IDENTITY,
  reason: 'طلب صاحب الحساب إزالة الدخول بجوجل عبر الدعم',
  idempotencyKey: 'users-remove-identity-key-0001',
};
const REMOVED = { provider: 'google', linkedAt: '2026-12-13T09:00:00.000Z' } as const;
/** L3-2 of the third review: an administrator opens a profile photo, and takes it off. */
const VIEWING = { targetUserId: PERSON, reason: 'بلاغ من طالب عن الصورة' };
const PHOTO_LINK = {
  url: 'https://storage.ijazah.test/photos/key-of-the-photo.jpg',
  expiresAt: '2026-12-23T10:05:00.000Z',
};
/** 002:T285 (SRS FR-ADMIN-23): a person signed out of every device. */
const SIGNING_OUT = {
  targetUserId: PERSON,
  reason: 'رفض جهاز آخر دخول صاحب الحساب',
  idempotencyKey: 'users-sign-out-everywhere-key-0001',
};
const UNPICTURING = { ...VIEWING, idempotencyKey: 'users-remove-photo-key-0001' };
/** R1 T206: an administrator's cancel of a pending deletion. */
const CANCELLING = {
  targetUserId: PERSON,
  reason: 'طلب صاحب الحساب إلغاء الحذف عبر الدعم',
  idempotencyKey: 'users-cancel-deletion-key-0001',
};
/** T004 of specs/005-certification: an administrator's change of a student's certificate name. */
const NAMING = {
  targetUserId: PERSON,
  name: 'مريم بنت أحمد بن علي',
  reason: 'طلب الطالبة تصحيح الاسم عبر الدعم',
  idempotencyKey: 'users-name-key-0001',
};

// T058 of specs/004-sessions: what the user directory's stand-in answers.
const USERS_PAGE: UsersListOutput = {
  items: [
    {
      userId: PERSON,
      displayName: 'مريم',
      deleted: false,
      role: 'student',
      accountStatus: 'active',
    },
  ],
  nextCursor: PERSON,
};
const USER_RECORD: UsersGetOutput = {
  userId: PERSON,
  profile: {
    displayName: 'مريم',
    email: null,
    joinedAt: '2026-09-01T08:00:00.000Z',
    deleted: false,
  },
  role: 'student',
  gender: 'female',
  isMinor: true,
  verificationStatus: null,
  accountStatus: 'active',
  cancellationRequests: { total: 2, recent: 1 },
  // T072 of specs/004-sessions: the hold's end, none here (rule d).
  enrollmentsSlotHeldUntil: null,
  // B42b, T075 of specs/004-sessions (rule d): the ban restore window's days (Q-O2 (a)).
  banRestoreWindowDays: 14,
};

function surface() {
  const reached: unknown[][] = [];
  const record =
    <T>(name: string, answer: T) =>
    async (...args: unknown[]): Promise<T> => {
      reached.push([name, ...args.slice(1)]);
      return answer;
    };
  const documents: AdminSurfaceServices['documents'] = {
    link: record('link', {
      url: `https://storage.ijazah.test/${DOCUMENT}`,
      expiresAt: '2026-10-22T10:05:00.000Z',
    }),
    requireIdentity: record('requireIdentity', { requestId: REQUEST }),
    accept: record('accept', { userId: PERSON }),
    requestAnother: record('requestAnother', {
      userId: PERSON,
      requestId: NEXT_REQUEST,
      documentId: DOCUMENT,
    }),
  };
  // T058 of specs/004-sessions: the user directory, answering a page and a record.
  const users: AdminSurfaceServices['users'] = {
    list: record('users.list', USERS_PAGE),
    get: record('users.get', USER_RECORD),
    // T081 of specs/004-sessions: the administrator's deletion, its first run.
    delete: record('users.delete', { replayed: false }),
    // T004 of specs/005-certification: the certificate name's change, its first run.
    setCertificateName: record('users.setCertificateName', { replayed: false }),
    // R1 T206: the cancel of a pending deletion, its first run.
    cancelDeletion: record('users.cancelDeletion', { replayed: false }),
    // R1 T207: the removal of a linked sign-in, its first run.
    removeSignInIdentity: record('users.removeSignInIdentity', {
      replayed: false,
      removed: REMOVED,
    }),
    // L3-2: a photo's link, and its removal's first run.
    photoLink: record('users.photoLink', PHOTO_LINK),
    removePhoto: record('users.removePhoto', { replayed: false }),
    // 002:T285: a person signed out of every device, its first run.
    signOutEverywhere: record('users.signOutEverywhere', { replayed: false }),
  };
  const contexts = adminContextsOver({ documents, users });
  return {
    reached,
    written: contexts.written,
    as: (session: Parameters<typeof contexts.contextFor>[0]) =>
      callerFor(contexts.contextFor(session)),
  };
}

async function codeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (thrown === undefined) throw new Error('expected a refusal');
  return (toErrorShape(thrown as Parameters<typeof toErrorShape>[0]).body as { code: string }).code;
}

type Caller = ReturnType<typeof callerFor>;

/** T081 of specs/004-sessions: a deletion no case of the directory reaches. */
const unusedDeletion = async (): Promise<never> => {
  throw new Error('users.delete is not reached here');
};

/** T004 of specs/005-certification: a certificate name's change no case of the directory reaches. */
const unusedNaming = async (): Promise<never> => {
  throw new Error('users.setCertificateName is not reached here');
};

/** R1 T206: a deletion's cancel no other case reaches. */
const unusedCancel = async (): Promise<never> => {
  throw new Error('users.cancelDeletion is not reached here');
};

/** R1 T207: a sign-in's removal no other case reaches. */
const unusedRemoval = async (): Promise<never> => {
  throw new Error('users.removeSignInIdentity is not reached here');
};

/** L3-2 of the third review: a photo's link and removal no other case reaches. */
const unusedPhoto = {
  photoLink: async (): Promise<never> => {
    throw new Error('users.photoLink is not reached here');
  },
  removePhoto: async (): Promise<never> => {
    throw new Error('users.removePhoto is not reached here');
  },
  // 002:T285 (rule d): not reached here either.
  signOutEverywhere: async (): Promise<never> => {
    throw new Error('users.signOutEverywhere is not reached here');
  },
};

const CALLS: Record<string, (caller: Caller) => Promise<unknown>> = {
  'documents.link': (caller) => caller.documents.link({ documentId: DOCUMENT }),
  'users.requireIdentity': (caller) =>
    caller.users.requireIdentity({ targetUserId: PERSON, reason: 'بلاغ من طالب' }),
  'documents.accept': (caller) => caller.documents.accept({ requestId: REQUEST }),
  'documents.requestAnother': (caller) =>
    caller.documents.requestAnother({ requestId: REQUEST, note: 'الوجه الخلفي غير واضح' }),
  'users.list': (caller) => caller.users.list({ name: 'مر' }),
  'users.get': (caller) => caller.users.get({ targetUserId: PERSON }),
  // T081 of specs/004-sessions.
  'users.delete': (caller) => caller.users.delete(DELETION),
  // T004 of specs/005-certification.
  'users.setCertificateName': (caller) => caller.users.setCertificateName(NAMING),
  // R1 T206.
  'users.cancelDeletion': (caller) => caller.users.cancelDeletion(CANCELLING),
  // R1 T207.
  'users.removeSignInIdentity': (caller) => caller.users.removeSignInIdentity(REMOVING),
  // L3-2.
  'users.photoLink': (caller) => caller.users.photoLink(VIEWING),
  'users.removePhoto': (caller) => caller.users.removePhoto(UNPICTURING),
  // 002:T285.
  'users.signOutEverywhere': (caller) => caller.users.signOutEverywhere(SIGNING_OUT),
};

describe('the administrator kind', () => {
  it.each(Object.keys(CALLS))(
    '%s refuses an anonymous caller and an unverified second factor, writing nothing',
    async (path) => {
      const { as, written, reached } = surface();
      const call = CALLS[path]!;
      expect(await codeOf(call(as(null)))).toBe('UNAUTHENTICATED');
      expect(await codeOf(call(as({ ...VERIFIED, mfaVerified: false })))).toBe('MFA_REQUIRED');
      expect(written).toEqual([]);
      expect(reached).toEqual([]);
    },
  );
});

describe('the audit entries', () => {
  it('documents.link answers the signed link and audits document.view on the document', async () => {
    const { as, written, reached } = surface();
    expect(await CALLS['documents.link']!(as(VERIFIED))).toEqual({
      url: `https://storage.ijazah.test/${DOCUMENT}`,
      expiresAt: '2026-10-22T10:05:00.000Z',
    });
    expect(reached).toEqual([['link', SPEC_ADMIN, DOCUMENT]]);
    expect(written).toEqual([
      { adminId: SPEC_ADMIN, action: 'document.view', targetType: 'document', targetId: DOCUMENT },
    ]);
  });

  it('users.requireIdentity audits on the person with the reason and the new request', async () => {
    const { as, written } = surface();
    await CALLS['users.requireIdentity']!(as(VERIFIED));
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'user.require_identity',
        targetType: 'user',
        targetId: PERSON,
        reason: 'بلاغ من طالب',
        after: { requestId: REQUEST },
      },
    ]);
  });

  it('documents.accept and requestAnother audit on the request, with the note', async () => {
    const { as, written } = surface();
    await as(VERIFIED).documents.accept({ requestId: REQUEST, note: 'مطابقة' });
    await CALLS['documents.requestAnother']!(as(VERIFIED));
    const target = { adminId: SPEC_ADMIN, targetType: 'verification_request', targetId: REQUEST };
    expect(written).toEqual([
      { ...target, action: 'verification_request.accept', reason: 'مطابقة' },
      {
        ...target,
        action: 'verification_request.request_another',
        reason: 'الوجه الخلفي غير واضح',
        before: { documentId: DOCUMENT },
        after: { requestId: NEXT_REQUEST },
      },
    ]);
  });
});

describe('the inputs', () => {
  it.each([
    [
      'a request for identity without a reason',
      (caller: Caller) => caller.users.requireIdentity({ targetUserId: PERSON, reason: '' }),
    ],
    [
      'a request for another document without a note',
      (caller: Caller) => caller.documents.requestAnother({ requestId: REQUEST, note: ' ' }),
    ],
    [
      'a document id that is not one',
      (caller: Caller) => caller.documents.link({ documentId: 'x' }),
    ],
  ])('refuses %s as VALIDATION_FAILED, reaching nothing', async (_case, call) => {
    const { as, written, reached } = surface();
    expect(await codeOf(call(as(VERIFIED)))).toBe('VALIDATION_FAILED');
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });
});

// T058 of specs/004-sessions (FR-481, FR-459; SRS FR-ADMIN-4; contracts/admin-surface.md, "`users`"):
// the user directory's two reads. `users.list` is audited `users.listed` on the reader (the `admin`
// target of every list read), `users.get` `user.viewed` on the user, neither with a before or an
// after; a service's refusal is answered as it is and writes nothing. What each reads is
// `user-directory.service.spec.ts`'.
describe('the user directory (T058 of specs/004-sessions)', () => {
  it('users.list hands the reader and the input to the directory and audits users.listed on the reader', async () => {
    const { as, written, reached } = surface();
    expect(await CALLS['users.list']!(as(VERIFIED))).toEqual(USERS_PAGE);
    expect(reached).toEqual([['users.list', SPEC_ADMIN, { name: 'مر' }]]);
    expect(written).toEqual([
      { adminId: SPEC_ADMIN, action: 'users.listed', targetType: 'admin', targetId: SPEC_ADMIN },
    ]);
  });

  it('users.get hands the reader and the person to the directory and audits user.viewed on the user', async () => {
    const { as, written, reached } = surface();
    expect(await CALLS['users.get']!(as(VERIFIED))).toEqual(USER_RECORD);
    expect(reached).toEqual([['users.get', SPEC_ADMIN, { targetUserId: PERSON }]]);
    expect(written).toEqual([
      { adminId: SPEC_ADMIN, action: 'user.viewed', targetType: 'user', targetId: PERSON },
    ]);
  });

  it('users.get answers no date of birth, even one a service leaked, and its audit entry carries none (PDPL)', async () => {
    const leaked = { ...USER_RECORD, dateOfBirth: '2012-03-04' } as UsersGetOutput;
    const contexts = adminContextsOver({
      // T081 (rule d): the deletion, never reached here.
      users: {
        list: async () => USERS_PAGE,
        get: async () => leaked,
        delete: unusedDeletion,
        // T004 of specs/005-certification (rule d): never reached here.
        setCertificateName: unusedNaming,
        // R1 T206 (rule d): not reached here.
        cancelDeletion: unusedCancel,
        // R1 T207 (rule d): not reached here.
        removeSignInIdentity: unusedRemoval,
        ...unusedPhoto,
      },
    });
    const answer = await callerFor(contexts.contextFor(VERIFIED)).users.get({
      targetUserId: PERSON,
    });
    expect(JSON.stringify(answer)).not.toMatch(/birth|2012-03-04/);
    expect(JSON.stringify(contexts.written)).not.toMatch(/birth|2012-03-04/);
    expect(contexts.written).toEqual([
      { adminId: SPEC_ADMIN, action: 'user.viewed', targetType: 'user', targetId: PERSON },
    ]);
  });

  it('users.get answers the directory refusal NOT_FOUND, writing nothing', async () => {
    const contexts = adminContextsOver({
      users: {
        list: async () => USERS_PAGE,
        get: async () => {
          throw new DomainError('NOT_FOUND');
        },
        // T081 (rule d): the deletion, never reached here.
        delete: unusedDeletion,
        // T004 of specs/005-certification (rule d): never reached here.
        setCertificateName: unusedNaming,
        // R1 T206 (rule d): not reached here.
        cancelDeletion: unusedCancel,
        // R1 T207 (rule d): not reached here.
        removeSignInIdentity: unusedRemoval,
        ...unusedPhoto,
      },
    });
    expect(
      await codeOf(callerFor(contexts.contextFor(VERIFIED)).users.get({ targetUserId: PERSON })),
    ).toBe('NOT_FOUND');
    expect(contexts.written).toEqual([]);
  });

  it.each([
    ['a user id that is not one', (caller: Caller) => caller.users.get({ targetUserId: 'x' })],
    ['a blank name', (caller: Caller) => caller.users.list({ name: '  ' })],
    ['a cursor that is no id', (caller: Caller) => caller.users.list({ cursor: 'x' })],
  ])('refuses %s as VALIDATION_FAILED, reaching nothing', async (_case, call) => {
    const { as, written, reached } = surface();
    expect(await codeOf(call(as(VERIFIED)))).toBe('VALIDATION_FAILED');
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });

  it('users.list over rate_limit_search is refused RATE_LIMITED, opening no transaction and writing nothing (R-SEC-6, C2)', async () => {
    const counted: unknown[][] = [];
    const written: unknown[] = [];
    let opened = 0;
    const rateLimiter = {
      check: async (key: string, subject: unknown, procedure: string) => {
        counted.push([key, subject, procedure]);
        throw new DomainError('RATE_LIMITED');
      },
    } as unknown as RateLimiter;
    const context = createAdminContext({
      session: VERIFIED,
      log: createLogger({ level: 'info', destination: { write: () => undefined } }),
      administration: {
        transactions: {
          run: async () => {
            opened += 1;
            throw new Error('no transaction may open');
          },
        },
        auditWriter: {
          write: async (_tx, entry) => {
            written.push(entry);
          },
        },
      },
      services: unusedAdminServices,
      rateLimiter,
      clientAddress: '203.0.113.9',
    });
    expect(await codeOf(callerFor(context).users.list({ name: 'مر' }))).toBe('RATE_LIMITED');
    expect(counted).toEqual([
      ['rate_limit_search', { kind: 'administrator', adminId: SPEC_ADMIN }, 'users.list'],
    ]);
    expect(opened).toBe(0);
    expect(written).toEqual([]);
  });
});

// T081 of specs/004-sessions (FR-512; SRS FR-ADMIN-22; the notes under T081, Q-O2 (a), Q-R13 (a)):
// `users.delete` beside `users.get`, an administrator kind keyed by its service on the kind's
// transaction, with its own limit, `rate_limit_admin_user_delete`, checked before the transaction;
// audited `user.deleted_by_admin` on the person with the reason on its first run only. The work the
// deletion queues on the transaction's list (`publisherOn(tx)`'s `afterCommitDo`) runs once the
// kind's transaction has committed, and never after a rollback. What the deletion does is
// `deletion.service.spec.ts`' and the db-integrity specs'.
describe('the administrator’s deletion (T081 of specs/004-sessions)', () => {
  function deletingWith(remove: AdminSurfaceServices['users']['delete']) {
    return adminContextsOver({
      users: {
        list: async () => USERS_PAGE,
        get: async () => USER_RECORD,
        delete: remove,
        // T004 of specs/005-certification (rule d): not reached by the deletion's cases.
        setCertificateName: unusedNaming,
        // R1 T206 (rule d): not reached here.
        cancelDeletion: unusedCancel,
        // R1 T207 (rule d): not reached here.
        removeSignInIdentity: unusedRemoval,
        ...unusedPhoto,
      },
    });
  }

  it('users.delete hands the reader and the input to the deletion and audits user.deleted_by_admin on the person, with the reason', async () => {
    const { as, written, reached } = surface();
    expect(await CALLS['users.delete']!(as(VERIFIED))).toBeUndefined();
    expect(reached).toEqual([['users.delete', SPEC_ADMIN, DELETION]]);
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'user.deleted_by_admin',
        targetType: 'user',
        targetId: PERSON,
        reason: DELETION.reason,
      },
    ]);
  });

  it('a replay of the key records no second entry', async () => {
    const contexts = deletingWith(async () => ({ replayed: true }));
    await callerFor(contexts.contextFor(VERIFIED)).users.delete(DELETION);
    expect(contexts.written).toEqual([]);
  });

  it('answers the deletion’s NOT_FOUND, writing nothing', async () => {
    const contexts = deletingWith(async () => {
      throw new DomainError('NOT_FOUND');
    });
    expect(await codeOf(callerFor(contexts.contextFor(VERIFIED)).users.delete(DELETION))).toBe(
      'NOT_FOUND',
    );
    expect(contexts.written).toEqual([]);
  });

  it('runs the work the deletion queued on the transaction once the call has committed, and never after a rollback', async () => {
    const done: string[] = [];
    const queueing = deletingWith(async (tx) => {
      publisherOn(tx)?.afterCommitDo?.(() => void done.push('after the commit'));
      done.push('in the transaction');
      return { replayed: false };
    });
    await callerFor(queueing.contextFor(VERIFIED)).users.delete(DELETION);
    expect(done).toEqual(['in the transaction', 'after the commit']);

    const rolledBack: string[] = [];
    const refusing = deletingWith(async (tx) => {
      publisherOn(tx)?.afterCommitDo?.(() => void rolledBack.push('after the commit'));
      throw new DomainError('NOT_FOUND');
    });
    await codeOf(callerFor(refusing.contextFor(VERIFIED)).users.delete(DELETION));
    expect(rolledBack).toEqual([]);
  });

  it.each([
    ['a blank reason', { ...DELETION, reason: '  ' }],
    ['no idempotency key', { targetUserId: PERSON, reason: DELETION.reason }],
    ['a person who is no id', { ...DELETION, targetUserId: 'x' }],
  ])('refuses %s as VALIDATION_FAILED, reaching nothing', async (_case, input) => {
    const { as, written, reached } = surface();
    expect(
      await codeOf(as(VERIFIED).users.delete(input as Parameters<Caller['users']['delete']>[0])),
    ).toBe('VALIDATION_FAILED');
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });

  it('over rate_limit_admin_user_delete is refused RATE_LIMITED, opening no transaction and writing nothing', async () => {
    const counted: unknown[][] = [];
    let opened = 0;
    const context = createAdminContext({
      session: VERIFIED,
      log: createLogger({ level: 'info', destination: { write: () => undefined } }),
      administration: {
        transactions: {
          run: async () => {
            opened += 1;
            throw new Error('no transaction may open');
          },
        },
        auditWriter: { write: async () => undefined },
      },
      services: unusedAdminServices,
      rateLimiter: {
        check: async (key: string, subject: unknown, procedure: string) => {
          counted.push([key, subject, procedure]);
          throw new DomainError('RATE_LIMITED');
        },
      } as unknown as RateLimiter,
      clientAddress: '203.0.113.9',
    });
    expect(await codeOf(callerFor(context).users.delete(DELETION))).toBe('RATE_LIMITED');
    expect(counted).toEqual([
      [
        'rate_limit_admin_user_delete',
        { kind: 'administrator', adminId: SPEC_ADMIN },
        'users.delete',
      ],
    ]);
    expect(opened).toBe(0);
  });
});

// T004 of specs/005-certification (FR-602; ADR 0019 D1; admin-surface.md, `users.setCertificateName`;
// the note under T004, Q4 (a)): an administrator sets or changes a student's certificate name at the
// student's request, through identity's certificate-name service (`ctx.services.users`, as
// `users.delete`), under `rate_limit_ijazah_decision`, keyed, and audited
// `user.certificate_name_set` on the person with the reason and **no name** in the entry, on its
// first run only. What the service does (the student only, the port on this transaction) is
// `certificate-name.service.spec.ts`'s; that an issued certificate keeps its printed name is
// `tests/db-integrity/certificate-name.spec.ts`'s.
describe('an administrator’s certificate name (T004 of specs/005-certification)', () => {
  function namingWith(setCertificateName: AdminSurfaceServices['users']['setCertificateName']) {
    return adminContextsOver({
      users: {
        list: async () => USERS_PAGE,
        get: async () => USER_RECORD,
        delete: unusedDeletion,
        setCertificateName,
        // R1 T206 (rule d): not reached here.
        cancelDeletion: unusedCancel,
        // R1 T207 (rule d): not reached here.
        removeSignInIdentity: unusedRemoval,
        ...unusedPhoto,
      },
    });
  }

  it('users.setCertificateName hands the reader and the input to the service and audits user.certificate_name_set on the person, with the reason', async () => {
    const { as, written, reached } = surface();
    expect(await CALLS['users.setCertificateName']!(as(VERIFIED))).toBeUndefined();
    expect(reached).toEqual([['users.setCertificateName', SPEC_ADMIN, NAMING]]);
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'user.certificate_name_set',
        targetType: 'user',
        targetId: PERSON,
        reason: NAMING.reason,
      },
    ]);
  });

  it('writes no name into the audit entry', async () => {
    const { as, written } = surface();
    await CALLS['users.setCertificateName']!(as(VERIFIED));
    expect(written).toHaveLength(1);
    expect(JSON.stringify(written)).not.toContain(NAMING.name);
    expect(written[0]).not.toHaveProperty('before');
    expect(written[0]).not.toHaveProperty('after');
  });

  it('a replay of the key records no second entry', async () => {
    const contexts = namingWith(async () => ({ replayed: true }));
    await callerFor(contexts.contextFor(VERIFIED)).users.setCertificateName(NAMING);
    expect(contexts.written).toEqual([]);
  });

  it('answers the service’s NOT_FOUND, writing nothing', async () => {
    const contexts = namingWith(async () => {
      throw new DomainError('NOT_FOUND');
    });
    expect(
      await codeOf(callerFor(contexts.contextFor(VERIFIED)).users.setCertificateName(NAMING)),
    ).toBe('NOT_FOUND');
    expect(contexts.written).toEqual([]);
  });

  it.each([
    ['a blank reason', { ...NAMING, reason: '  ' }],
    ['a blank name', { ...NAMING, name: '  ' }],
    ['no idempotency key', { targetUserId: PERSON, name: NAMING.name, reason: NAMING.reason }],
    ['a person who is no id', { ...NAMING, targetUserId: 'x' }],
    // #145 r2 nit 3: the shared constant pinned on this surface too (a schema of its own goes red).
    ['a name holding a right-to-left override (U+202E)', { ...NAMING, name: 'مريم ‮أحمد' }],
    // #145 r2 Follow-up 1: the line and paragraph separators and the invisible format characters.
    ['a name holding a line separator (U+2028)', { ...NAMING, name: 'مريم أحمد' }],
    ['a name holding a zero-width space (U+200B)', { ...NAMING, name: 'مريم​أحمد' }],
  ])('refuses %s as VALIDATION_FAILED, reaching nothing', async (_case, input) => {
    const { as, written, reached } = surface();
    expect(
      await codeOf(
        as(VERIFIED).users.setCertificateName(
          input as Parameters<Caller['users']['setCertificateName']>[0],
        ),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });

  // #145 r2 Follow-up 1: Arabic and Persian spelling needs the zero-width non-joiner and joiner, so
  // the format characters' refusal keeps them.
  it.each([
    ['a zero-width non-joiner (U+200C)', 'مريم‌أحمد'],
    ['a zero-width joiner (U+200D)', 'مريم‍أحمد'],
  ])('admits a name holding %s, handing it to the service', async (_case, name) => {
    const { as, reached } = surface();
    await as(VERIFIED).users.setCertificateName({ ...NAMING, name });
    expect(reached).toEqual([['users.setCertificateName', SPEC_ADMIN, { ...NAMING, name }]]);
  });

  it('over rate_limit_ijazah_decision is refused RATE_LIMITED, opening no transaction and writing nothing', async () => {
    const counted: unknown[][] = [];
    let opened = 0;
    const context = createAdminContext({
      session: VERIFIED,
      log: createLogger({ level: 'info', destination: { write: () => undefined } }),
      administration: {
        transactions: {
          run: async () => {
            opened += 1;
            throw new Error('no transaction may open');
          },
        },
        auditWriter: { write: async () => undefined },
      },
      services: unusedAdminServices,
      rateLimiter: {
        check: async (key: string, subject: unknown, procedure: string) => {
          counted.push([key, subject, procedure]);
          throw new DomainError('RATE_LIMITED');
        },
      } as unknown as RateLimiter,
      clientAddress: '203.0.113.9',
    });
    expect(await codeOf(callerFor(context).users.setCertificateName(NAMING))).toBe('RATE_LIMITED');
    expect(counted).toEqual([
      [
        'rate_limit_ijazah_decision',
        { kind: 'administrator', adminId: SPEC_ADMIN },
        'users.setCertificateName',
      ],
    ]);
    expect(opened).toBe(0);
  });
});

// R1 T206 (SRS DEC-136; the administrator can cancel a pending deletion, audited; lane B6's Q2):
// `users.cancelDeletion` beside `users.delete`, the administrator kind, keyed by identity's
// `cancelByAdministrator` on the kind's transaction, audited `user.deletion_cancelled_by_admin` on the
// person with the reason on its first run only; identity's `CONFLICT` (none pending) is answered as it
// is and writes nothing. What the cancel does is `deletion.service.spec.ts`'.
describe('the administrator’s cancel of a pending deletion (R1 T206)', () => {
  function cancellingWith(cancelDeletion: AdminSurfaceServices['users']['cancelDeletion']) {
    return adminContextsOver({
      users: {
        list: async () => USERS_PAGE,
        get: async () => USER_RECORD,
        delete: unusedDeletion,
        setCertificateName: unusedNaming,
        cancelDeletion,
        // R1 T207 (rule d): not reached here.
        removeSignInIdentity: unusedRemoval,
        ...unusedPhoto,
      },
    });
  }

  it('hands the reader and the input to identity’s cancel and audits user.deletion_cancelled_by_admin on the person, with the reason', async () => {
    const { as, written, reached } = surface();
    expect(await CALLS['users.cancelDeletion']!(as(VERIFIED))).toBeUndefined();
    expect(reached).toEqual([['users.cancelDeletion', SPEC_ADMIN, CANCELLING]]);
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'user.deletion_cancelled_by_admin',
        targetType: 'user',
        targetId: PERSON,
        reason: CANCELLING.reason,
      },
    ]);
  });

  it('a replay of the key records no second entry', async () => {
    const contexts = cancellingWith(async () => ({ replayed: true }));
    await callerFor(contexts.contextFor(VERIFIED)).users.cancelDeletion(CANCELLING);
    expect(contexts.written).toEqual([]);
  });

  it('answers the cancel’s CONFLICT when no deletion is pending, writing nothing', async () => {
    const contexts = cancellingWith(async () => {
      throw new DomainError('CONFLICT', undefined, {
        details: [{ path: 'deletion', code: 'not_pending' }],
      });
    });
    expect(
      await codeOf(callerFor(contexts.contextFor(VERIFIED)).users.cancelDeletion(CANCELLING)),
    ).toBe('CONFLICT');
    expect(contexts.written).toEqual([]);
  });

  it.each([
    ['a blank reason', { ...CANCELLING, reason: '  ' }],
    ['no idempotency key', { targetUserId: PERSON, reason: CANCELLING.reason }],
    ['a person who is no id', { ...CANCELLING, targetUserId: 'x' }],
  ])('refuses %s as VALIDATION_FAILED, reaching nothing', async (_case, input) => {
    const { as, written, reached } = surface();
    expect(
      await codeOf(
        as(VERIFIED).users.cancelDeletion(
          input as Parameters<Caller['users']['cancelDeletion']>[0],
        ),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });
});

// L3-2 of the third review (the owner's choice of 2026-12-23): `users.photoLink` and `users.removePhoto`,
// both the administrator kind over identity's service, audited `user.photo_viewed` and
// `user.photo_removed` on the person with the reason and nothing of the photo, neither its key nor its
// link; the removal keyed, its first run alone recorded. What they do is
// `profile-photo-administration.spec.ts`'.
describe('the administrator’s acts on a profile photo (L3-2)', () => {
  const photosWith = (acts: Partial<typeof unusedPhoto> | object) =>
    adminContextsOver({
      users: {
        list: async () => USERS_PAGE,
        get: async () => USER_RECORD,
        delete: unusedDeletion,
        setCertificateName: unusedNaming,
        cancelDeletion: unusedCancel,
        removeSignInIdentity: unusedRemoval,
        ...unusedPhoto,
        ...acts,
      },
    });

  it('users.photoLink answers the link and audits user.photo_viewed on the person, with the reason and no link', async () => {
    const { as, written, reached } = surface();
    expect(await CALLS['users.photoLink']!(as(VERIFIED))).toEqual(PHOTO_LINK);
    expect(reached).toEqual([['users.photoLink', SPEC_ADMIN, VIEWING]]);
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'user.photo_viewed',
        targetType: 'user',
        targetId: PERSON,
        reason: VIEWING.reason,
      },
    ]);
  });

  it('users.removePhoto answers nothing and audits user.photo_removed on the person, with the reason alone', async () => {
    const { as, written, reached } = surface();
    expect(await CALLS['users.removePhoto']!(as(VERIFIED))).toBeUndefined();
    expect(reached).toEqual([['users.removePhoto', SPEC_ADMIN, UNPICTURING]]);
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'user.photo_removed',
        targetType: 'user',
        targetId: PERSON,
        reason: UNPICTURING.reason,
      },
    ]);
  });

  it('a replay of the removal’s key records no second entry', async () => {
    const contexts = photosWith({ removePhoto: async () => ({ replayed: true }) });
    await callerFor(contexts.contextFor(VERIFIED)).users.removePhoto(UNPICTURING);
    expect(contexts.written).toEqual([]);
  });

  it.each([
    [
      'CONFLICT',
      new DomainError('CONFLICT', undefined, { details: [{ path: 'photo', code: 'no_photo' }] }),
    ],
    ['NOT_FOUND', new DomainError('NOT_FOUND')],
  ])('answers %s of either as it is, writing nothing', async (code, refusal) => {
    const refused = async () => {
      throw refusal;
    };
    const contexts = photosWith({ photoLink: refused, removePhoto: refused });
    const caller = callerFor(contexts.contextFor(VERIFIED));
    expect(await codeOf(caller.users.photoLink(VIEWING))).toBe(code);
    expect(await codeOf(caller.users.removePhoto(UNPICTURING))).toBe(code);
    expect(contexts.written).toEqual([]);
  });

  it('refuses either without a reason, and a removal without a key, reaching nothing', async () => {
    const { as, written, reached } = surface();
    const { users } = as(VERIFIED);
    for (const call of [
      users.photoLink({ ...VIEWING, reason: '  ' }),
      users.photoLink({ ...VIEWING, targetUserId: 'x' }),
      users.removePhoto({ ...UNPICTURING, reason: '  ' }),
      users.removePhoto(VIEWING as typeof UNPICTURING),
    ]) {
      expect(await codeOf(call)).toBe('VALIDATION_FAILED');
    }
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });
});

// 002:T285 (SRS FR-ADMIN-23, DEC-190): `users.signOutEverywhere`, the administrator kind, keyed by
// identity's service on the kind's transaction, audited `user.signed_out_everywhere` on the person with
// the reason alone, on its first run only. What it ends is `sign-out-everywhere.spec.ts`'.
describe('the administrator’s sign-out of a person from every device (002:T285)', () => {
  const signingOutWith = (signOutEverywhere: AdminSurfaceServices['users']['signOutEverywhere']) =>
    adminContextsOver({
      users: {
        list: async () => USERS_PAGE,
        get: async () => USER_RECORD,
        delete: unusedDeletion,
        setCertificateName: unusedNaming,
        cancelDeletion: unusedCancel,
        removeSignInIdentity: unusedRemoval,
        ...unusedPhoto,
        signOutEverywhere,
      },
    });

  it('answers nothing and audits user.signed_out_everywhere on the person, with the reason alone', async () => {
    const { as, written, reached } = surface();
    expect(await CALLS['users.signOutEverywhere']!(as(VERIFIED))).toBeUndefined();
    expect(reached).toEqual([['users.signOutEverywhere', SPEC_ADMIN, SIGNING_OUT]]);
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'user.signed_out_everywhere',
        targetType: 'user',
        targetId: PERSON,
        reason: SIGNING_OUT.reason,
      },
    ]);
  });

  it('a replay of its key records no second entry, and NOT_FOUND is answered as it is', async () => {
    const replayed = signingOutWith(async () => ({ replayed: true }));
    await callerFor(replayed.contextFor(VERIFIED)).users.signOutEverywhere(SIGNING_OUT);
    expect(replayed.written).toEqual([]);
    const unknown = signingOutWith(async () => {
      throw new DomainError('NOT_FOUND');
    });
    const call = callerFor(unknown.contextFor(VERIFIED)).users.signOutEverywhere(SIGNING_OUT);
    expect(await codeOf(call)).toBe('NOT_FOUND');
    expect(unknown.written).toEqual([]);
  });

  it('refuses a call without a reason or a key, reaching nothing', async () => {
    const { as, written, reached } = surface();
    const { users } = as(VERIFIED);
    for (const call of [
      users.signOutEverywhere({ ...SIGNING_OUT, reason: '  ' }),
      users.signOutEverywhere({ ...SIGNING_OUT, targetUserId: 'x' }),
      users.signOutEverywhere(VIEWING as typeof SIGNING_OUT),
    ]) {
      expect(await codeOf(call)).toBe('VALIDATION_FAILED');
    }
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });
});

// R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): `users.removeSignInIdentity`, the
// administrator kind, keyed by identity's removal on the kind's transaction, audited
// `user.sign_in_identity_removed` on the person with the reason and, as `before`, the identity, its
// provider and the instant it was linked, on its first run only; identity's `CONFLICT` (the only
// sign-in method) and `NOT_FOUND` are answered as they are and write nothing. What the removal does is
// `sign-in-identity-removal.spec.ts`'.
describe('the administrator’s removal of a linked sign-in (R1 T207)', () => {
  function removingWith(
    removeSignInIdentity: AdminSurfaceServices['users']['removeSignInIdentity'],
  ) {
    return adminContextsOver({
      users: {
        list: async () => USERS_PAGE,
        get: async () => USER_RECORD,
        delete: unusedDeletion,
        setCertificateName: unusedNaming,
        cancelDeletion: unusedCancel,
        removeSignInIdentity,
        ...unusedPhoto,
      },
    });
  }

  it('hands the reader and the input to identity’s removal and audits user.sign_in_identity_removed on the person, with the reason and the identity', async () => {
    const { as, written, reached } = surface();
    expect(await CALLS['users.removeSignInIdentity']!(as(VERIFIED))).toBeUndefined();
    expect(reached).toEqual([['users.removeSignInIdentity', SPEC_ADMIN, REMOVING]]);
    expect(written).toEqual([
      {
        adminId: SPEC_ADMIN,
        action: 'user.sign_in_identity_removed',
        targetType: 'user',
        targetId: PERSON,
        reason: REMOVING.reason,
        before: { identityId: IDENTITY, ...REMOVED },
      },
    ]);
  });

  it('a replay of the key records no second entry', async () => {
    const contexts = removingWith(async () => ({ replayed: true, removed: REMOVED }));
    await callerFor(contexts.contextFor(VERIFIED)).users.removeSignInIdentity(REMOVING);
    expect(contexts.written).toEqual([]);
  });

  it.each([
    [
      'CONFLICT',
      new DomainError('CONFLICT', undefined, {
        details: [{ path: 'identityId', code: 'only_sign_in_method' }],
      }),
    ],
    ['NOT_FOUND', new DomainError('NOT_FOUND')],
  ])('answers the removal’s %s as it is, writing nothing', async (code, refusal) => {
    const contexts = removingWith(async () => {
      throw refusal;
    });
    expect(
      await codeOf(callerFor(contexts.contextFor(VERIFIED)).users.removeSignInIdentity(REMOVING)),
    ).toBe(code);
    expect(contexts.written).toEqual([]);
  });

  it.each([
    ['a blank reason', { ...REMOVING, reason: '  ' }],
    ['no idempotency key', { targetUserId: PERSON, identityId: IDENTITY, reason: REMOVING.reason }],
    ['an identity that is no id', { ...REMOVING, identityId: 'x' }],
    ['a person who is no id', { ...REMOVING, targetUserId: 'x' }],
  ])('refuses %s as VALIDATION_FAILED, reaching nothing', async (_case, input) => {
    const { as, written, reached } = surface();
    expect(
      await codeOf(
        as(VERIFIED).users.removeSignInIdentity(
          input as Parameters<Caller['users']['removeSignInIdentity']>[0],
        ),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(written).toEqual([]);
    expect(reached).toEqual([]);
  });
});
