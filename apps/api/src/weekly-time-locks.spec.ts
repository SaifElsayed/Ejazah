// 002:T224 (PR #167's review; specs/004-sessions/contracts/kernel.md): every path that gives a weekly
// time locks the teacher's `users` row before anything else. A hold, an enrollment, a changed time, a
// renewal and a restore each read whether a time is free and then take it; with one of them not holding
// the teacher's row first, two of them can give one time twice, or meet in two orders and deadlock.
//
// The source is read, not run. What gives a time is found in the repositories by what it writes, and who
// leads to it by the names called, up to the function that takes its locks. A new writer, a new path or
// one with no lock is red here until it is listed. What each lock waits for is the database specs' (`weekly-times-locks`, `booking-concurrency`, `account-locks`).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

const FILES: ReadonlyMap<string, ts.SourceFile> = new Map(
  ['modules', 'jobs']
    .flatMap((folder) =>
      readdirSync(path.join(here, folder), { recursive: true, encoding: 'utf8' }).map((file) =>
        `${folder}/${file}`.replaceAll('\\', '/'),
      ),
    )
    .filter((file) => file.endsWith('.ts') && !/\.(spec|fixtures)\.ts$|__fixtures__/.test(file))
    .map((file) => [
      file,
      ts.createSourceFile(
        file,
        readFileSync(path.join(here, file), 'utf8'),
        ts.ScriptTarget.Latest,
        true,
      ),
    ]),
);

const each = (node: ts.Node, see: (node: ts.Node) => void): void => {
  see(node);
  ts.forEachChild(node, (child) => each(child, see));
};

/** The last name of what a call calls: `this.#store.lockRows(…)` is `lockRows`. */
function calleeOf(call: ts.CallExpression): string {
  const { expression } = call;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  return ts.isIdentifier(expression) ? expression.text : '';
}

/** The named function, method or bound arrow a node stands in. */
function functionOf(node: ts.Node): { readonly name: string; readonly node: ts.Node } {
  for (let at: ts.Node | undefined = node.parent; at !== undefined; at = at.parent) {
    if ((ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at)) && at.name !== undefined) {
      return { name: at.name.getText(), node: at };
    }
    if (ts.isArrowFunction(at) || ts.isFunctionExpression(at)) {
      const { parent } = at;
      if (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) {
        return { name: parent.name.getText(), node: at };
      }
    }
  }
  return { name: '', node };
}

/** What gives a time: a hold's, an enrollment's or a weekly time's row, or an enrollment running again. */
function givesTime(call: ts.CallExpression): boolean {
  const callee = call.expression.getText();
  if (/\.(slotHold|enrollmentSlot|enrollment)\.(create|createMany|upsert)$/.test(callee))
    return true;
  if (!/\.enrollment\.(update|updateMany|upsert)$/.test(callee)) return false;
  const data = call.arguments[0]
    ?.getChildren()
    .flatMap((child) => child.getChildren())
    .find((child) => ts.isPropertyAssignment(child) && child.name.getText() === 'data');
  return /\bslotId\b|status: 'confirmed'/.test(data?.getText() ?? '');
}

const writers = new Set<string>();
for (const [file, source] of FILES) {
  if (!file.endsWith('.repository.ts')) continue;
  each(source, (node) => {
    if (ts.isCallExpression(node) && givesTime(node)) writers.add(functionOf(node).name);
  });
}

/** The writers, and the names a store gives them (`insertTimes: insertEnrollmentTimes`). */
const names = new Set(writers);
for (const source of FILES.values()) {
  each(source, (node) => {
    if (ts.isPropertyAssignment(node) && writers.has(node.initializer.getText())) {
      names.add(node.name.getText());
    }
  });
}

/** Calls that share a name with a step of these paths, or write nothing. */
const NOT_GIVING: readonly RegExp[] = [
  // Payments' mark of an order, not booking's of an enrollment.
  /^steps\.markConfirmed\(/,
  // The sessions' own restore, whose path is listed (`restoreLocked`), not booking's step of it.
  /^ctx\.services\.restore\.restore\(/,
  // The times read, with no row written for a renewal's `slot_id`.
  /^this\.#(currentTimes|nextTimes)\(.*\bfalse\b/s,
  /^this\.#(proposalChecked|nextProposalChecked)\(.*\bmaterialize: false\b/s,
];

interface Caller {
  readonly at: string;
  readonly file: string;
  readonly name: string;
  readonly call: ts.CallExpression;
  readonly body: ts.Node;
}

/** The calls outside the repositories by their name, read once: the walk asks for many names. */
const callsByName = new Map<string, { at: string; node: ts.CallExpression }[]>();
for (const [at, source] of FILES) {
  if (at.endsWith('.repository.ts')) continue;
  each(source, (node) => {
    if (!ts.isCallExpression(node)) return;
    const name = calleeOf(node);
    const calls = callsByName.get(name) ?? [];
    calls.push({ at, node });
    callsByName.set(name, calls);
  });
}

/** Who calls a name, outside the repositories; a private method's, in its own file. */
function callersOf(name: string, file: string): Caller[] {
  const found: Caller[] = [];
  for (const { at, node } of callsByName.get(name) ?? []) {
    if (name.startsWith('#') && at !== file) continue;
    const text = node.getText();
    if (NOT_GIVING.some((pattern) => pattern.test(text))) continue;
    const within = functionOf(node);
    found.push({
      at: `${at}#${within.name}`,
      file: at,
      name: within.name,
      call: node,
      body: within.node,
    });
  }
  return found;
}

/** A lock's name; `#answerable` locks the request it answers. */
const LOCK = /^#?(lock|answerable)/;

/** The first call in `body` that takes a lock, itself or through a step named for it. */
function firstLock(body: ts.Node): ts.CallExpression | undefined {
  let first: ts.CallExpression | undefined;
  each(body, (node) => {
    if (first === undefined && ts.isCallExpression(node) && LOCK.test(calleeOf(node))) {
      first = node;
    }
  });
  return first;
}

const compact = (node: ts.Node | undefined): string =>
  (node?.getText() ?? 'none')
    .replace(/\s+/g, ' ')
    .replace(/([([]) /g, '$1')
    .replace(/,? ([)\]])/g, '$1');

/** Each function that locks and leads to a writer, with the first lock it takes before it does. */
function guards(): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  const seen = new Set<string>();
  const walk = (name: string, file: string): void => {
    for (const caller of callersOf(name, file)) {
      const lock = firstLock(caller.body);
      if (lock !== undefined) {
        found.set(
          caller.at,
          lock.getStart() < caller.call.getStart() ? compact(lock) : 'after the time is given',
        );
        continue;
      }
      if (seen.has(caller.at)) continue;
      seen.add(caller.at);
      const above = caller.name === '' ? [] : callersOf(caller.name, caller.file);
      if (above.length === 0) found.set(caller.at, 'none');
      else walk(caller.name, caller.file);
    }
  };
  for (const name of names) walk(name, '');
  return found;
}

/** What each lock step takes first, its own step followed to the end. */
function firstLockIn(file: string, name: string): string {
  const source = FILES.get(file);
  let first: ts.CallExpression | undefined;
  if (source !== undefined) {
    each(source, (node) => {
      if (first !== undefined || !ts.isCallExpression(node) || !LOCK.test(calleeOf(node))) return;
      if (functionOf(node).name === name) first = node;
    });
  }
  return compact(first);
}

const BOTH = '[seen.studentUserId, seen.teacherUserId]';

describe('every path that gives a weekly time (002:T224)', () => {
  it('names every write that gives one', () => {
    expect([...writers].sort()).toEqual([
      'insertEnrollment',
      'insertEnrollmentTimes',
      'insertHold',
      'insertRenewal',
      'markConfirmed',
      'moveFirstTime',
      'reopenStoppedEnrollment',
      'restoreEnrollment',
      'swapOfferedTimes',
    ]);
  });

  it('locks the teacher’s account first, before the write, on each', () => {
    expect(Object.fromEntries(guards())).toEqual({
      // A booking, a checkout's order, and the two that take a free assessment.
      'modules/booking/holds.service.ts#placeHold':
        "store.lockRows(tx, 'users', await placementAccounts(tx, store, { studentUserId: student.userId, teacherUserId, slotIds }))",
      'modules/booking/pay.service.ts#enrollOnHold':
        "store.lockRows(tx, 'users', [...new Set([student.userId, teacherUserId])].sort())",
      'modules/booking/book-again.service.ts#bookAgainOn':
        "lockRows(tx, 'users', [...new Set([student.userId, target.teacherUserId])].sort())",
      'modules/booking/free-assessment.service.ts#bookFreeOn':
        "lockRows(tx, 'users', [...new Set([student.userId, target.teacherUserId])].sort())",
      // The confirmation, and its re-hold of an expired one.
      'jobs/confirm-enrollment.ts#settle': 'steps.lock(tx, parties)',
      // The offer's changed times, a stopped programme opened again, an enrollment restored.
      'modules/booking/programmes.service.ts##offerLocked':
        'store.lockAccounts(tx, [teacherUserId, seen.studentUserId].sort())',
      'modules/booking/programme-requests.service.ts#reopenLocked': `store.lockAccounts(tx, ${BOTH}.sort())`,
      'modules/sessions/restore.service.ts#restoreLocked': `store.lockAccounts(tx, sortedUnique(${BOTH}))`,
      // The renewal, at the month's end and late.
      'modules/booking/renewals.service.ts#openAtEnd': 'lockedRenewalSource(tx, seen, store)',
      'modules/booking/renewal-switch.service.ts#setRenewal':
        'lockedRenewalSource(tx, seen, store)',
      // The requests of another time, this month's and the next's.
      'modules/booking/time-requests.service.ts#send':
        'this.#lockParties(tx, seen, [input.proposedSlotId])',
      'modules/booking/time-requests.service.ts#accept':
        'this.#answerable(tx, input.requestId, userId)',
      'modules/booking/time-requests.service.ts#sendNext':
        'this.#lockParties(tx, seen, [input.proposedSlotId])',
      'modules/booking/time-requests.service.ts#nextLeaving':
        'this.#lockParties(tx, seen, input.leavingSlotIds)',
    });
  });

  it('and each step that locks for one of them takes the accounts first', () => {
    const requests = 'modules/booking/time-requests.service.ts';
    expect([
      firstLockIn('modules/booking/confirmation.service.ts', 'lockForConfirmation'),
      firstLockIn('modules/booking/renewal-locks.ts', 'lockedRenewalSource'),
      firstLockIn(requests, '#answerable'),
      firstLockIn(requests, '#lockedRequest'),
      firstLockIn(requests, '#lockParties'),
    ]).toEqual([
      "lockRows(tx, 'users', sortedUnique([parties.studentUserId, parties.teacherUserId, ...around.map(({ studentUserId }) => studentUserId)]))",
      "store.lockRows(tx, 'users', [seen.teacherUserId, seen.studentUserId].sort())",
      'this.#lockedRequest(tx, requestId, userId, [])',
      'this.#lockParties(tx, enrollmentSeen, [...slotIds, seen.proposedSlotId, ...(swapSeen === null ? [] : [swapSeen.proposedSlotId])])',
      "this.#store.lockRows(tx, 'users', [enrollment.studentUserId, enrollment.teacherUserId].sort())",
    ]);
  });
});
