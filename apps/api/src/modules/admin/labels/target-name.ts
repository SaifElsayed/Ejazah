// T021: the target's current name, resolved at read time beside the stored label (FR-181, ADR 0021
// D2, research R-108), and the Arabic that was the admin catalogue's three keys.
//
// The stored label never carries a name (`target-label.ts`); the admin pages show the name next to
// it, read when the page is read, so a renamed person reads under the new name and a deleted one
// under the role word (student, teacher), never under a name that no longer exists. The person is
// read through the identity module's public entry (R-API-3), the administrator through this
// module's own repository. A page's names are read together (T152): the people in one read and the
// administrators in one, whatever the page's length, never one read per row.
//
// THE FUSED FORM. Arabic joins «لـ» to a name; before the definite article «ال» the two fuse into
// «لل» («لـ» + «المعلم» → «للمعلم»). The three catalogue keys that carried this form
// (`admin.audit.targets.*`, `admin.credentials.a11y.documentPage`, `admin.dialogs.mfaReset.title`)
// live here now, as functions over the names, so one place owns the Arabic and the parity check
// of `apps/admin/src/i18n/` no longer sees them (ADR 0021 D2, research R-108).
//
// 002:T219 (T117): a credential, a document and a verification request read under the person they are
// of, whose id the module owning the row answers through its entry, one read for each kind a page
// holds; the people stay one read. A type that names no person (a setting, a session) resolves to no
// name.
import type { Transaction } from '../../../platform/db/prisma.repository.js';
import { readCredentialOwners } from '../../catalog/index.js';
import { readTargetPeople, type TargetPerson } from '../../identity/index.js';
import { readDocumentOwners, readRequestOwners } from '../../verification/index.js';
import { readAdministratorNames } from '../admin-users.repository.js';
import type { AuditTargetType } from './target-label.js';

/** The word shown for a deleted person, by the role the account held. */
export const roleWords = {
  student: 'طالب',
  teacher: 'معلم',
  unknown: 'مستخدم',
} as const;

/** «لـ» joined to a name; fused into «لل» before the definite article. */
export function withLam(name: string): string {
  const article = 'ال';
  return name.startsWith(article) ? `لل${name.slice(article.length)}` : `لـ${name}`;
}

/** The Arabic the admin catalogue's three keys carried, as functions over the names. */
export const arabic = {
  /** `admin.audit.targets.application` */
  application: (name: string): string => `طلب انضمام ${name}`,
  /** `admin.audit.targets.chatReport` */
  chatReport: (): string => 'بلاغ محادثة',
  /** `admin.audit.targets.credential` */
  credential: (subject: string, teacher: string): string => `إجازة ${subject} · ${teacher}`,
  /** `admin.audit.targets.ijazah` */
  ijazah: (student: string, code: string): string => `إجازة ${student} · ${code}`,
  /** `admin.audit.targets.review` */
  review: (student: string, teacher: string): string => `تقييم ${student} ${withLam(teacher)}`,
  /** `admin.credentials.a11y.documentPage` */
  documentPage: (subject: string, teacher: string, page: number): string =>
    `إجازة ${subject} ${withLam(teacher)}، الصفحة ${page}`,
  /** `admin.dialogs.mfaReset.title` */
  mfaResetTitle: (name: string): string => `إعادة ضبط التحقق بخطوتين ${withLam(name)}`,
} as const;

/** The name a person reads under: the display name, or the role word once the row is deleted. */
export function personName(person: TargetPerson): string {
  if (person.deleted || person.displayName === null) return roleWords[person.role ?? 'unknown'];
  return person.displayName;
}

/** 002:T219: the kinds whose row is a person's, its id not the person's. */
type OwnedTargetType = 'credential' | 'document' | 'verification_request';

/** Where the names are read from; the real readers unless a spec hands in its own. */
export interface TargetNameReaders {
  /** The people of `userIds` by id, an unknown one absent. */
  readonly people: (
    tx: Transaction,
    userIds: readonly string[],
  ) => Promise<ReadonlyMap<string, TargetPerson>>;
  /** The administrators' names by id, an unknown one absent or empty. */
  readonly administrators: (
    tx: Transaction,
    adminIds: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
  /** 002:T219: the person each row of `type` is of, by the row's id, an unknown one absent. */
  readonly owners: (
    tx: Transaction,
    type: OwnedTargetType,
    ids: readonly string[],
  ) => Promise<ReadonlyMap<string, string>>;
}

const OWNERS: Readonly<
  Record<
    OwnedTargetType,
    (tx: Transaction, ids: readonly string[]) => Promise<ReadonlyMap<string, string>>
  >
> = {
  credential: readCredentialOwners,
  document: readDocumentOwners,
  verification_request: readRequestOwners,
};

const readers: TargetNameReaders = {
  people: readTargetPeople,
  administrators: readAdministratorNames,
  owners: (tx, type, ids) => OWNERS[type](tx, ids),
};

/** What an audit entry names: its type and its id. */
export interface NamedTarget {
  readonly type: AuditTargetType;
  readonly id: string;
}

/** Whose row the target's name is, or null for a type that names no person this module can read. */
function holderOf(type: AuditTargetType): 'person' | 'administrator' | OwnedTargetType | null {
  switch (type) {
    case 'user':
    case 'teacher_application':
      return 'person';
    case 'admin':
      return 'administrator';
    case 'credential':
    case 'document':
    case 'verification_request':
      return type;
    case 'setting':
    case 'payment':
    case 'enrollment':
    case 'dispute':
    case 'session':
    case 'provider_outage':
    // 005:T007: a request and an ijazah name no person here.
    case 'ijazah_request':
    case 'ijazah':
    // 005:T011 (B47): a report names no person here.
    case 'user_report':
      return null;
  }
}

/**
 * Each target's current name, in the targets' order, or null when its type names no person this
 * module can read. Runs on the reading transaction, at read time, never at write time, with at most
 * one read for each owned kind, one of the people and one of the administrators (T152, T219).
 */
export async function resolveTargetNames(
  tx: Transaction,
  targets: readonly NamedTarget[],
  from: TargetNameReaders = readers,
): Promise<readonly (string | null)[]> {
  const idsOf = (holder: ReturnType<typeof holderOf>) => [
    ...new Set(targets.filter(({ type }) => holderOf(type) === holder).map(({ id }) => id)),
  ];
  const adminIds = idsOf('administrator');
  // One after another, on the one transaction.
  const owners = new Map<AuditTargetType, ReadonlyMap<string, string>>();
  for (const type of ['credential', 'document', 'verification_request'] as const) {
    const ids = idsOf(type);
    if (ids.length > 0) owners.set(type, await from.owners(tx, type, ids));
  }
  const personOf = ({ type, id }: NamedTarget): string | undefined =>
    holderOf(type) === 'person' ? id : owners.get(type)?.get(id);
  const userIds = [...new Set(targets.flatMap((target) => personOf(target) ?? []))];
  const people =
    userIds.length === 0 ? new Map<string, TargetPerson>() : await from.people(tx, userIds);
  const administrators =
    adminIds.length === 0 ? new Map<string, string>() : await from.administrators(tx, adminIds);
  return targets.map((target) => {
    if (holderOf(target.type) === 'administrator') return administrators.get(target.id) || null;
    const userId = personOf(target);
    const person = userId === undefined ? undefined : people.get(userId);
    return person === undefined ? null : personName(person);
  });
}
