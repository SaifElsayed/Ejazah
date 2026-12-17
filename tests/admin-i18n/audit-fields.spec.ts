// 002:T219 (V10; FR-181): the audit page says in words every action and every field the API writes to
// the log. Each write is read in the source: a call of `*.audit.record(…)`, or of `.write(tx, …)` on an
// audit writer, under `apps/api/src/modules`. A field with no word is named with its file. What the
// call does not spell out (a spread, a variable, a call) stands in `INDIRECT`, or the spec fails and
// names the file: the entry is checked here, not in the writer, where a missing word would roll an
// administrator's act back.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { ACTION_TEXT } from '../../apps/admin/src/pages/audit/actions';
import { fieldLabel } from '../../apps/admin/src/pages/audit/entry-fields';

const RELEASE = ['releaseId', 'enrollmentId', 'milestone', 'amount_piasters'];
const RECEIVED = ['paymentId', 'received_piasters', 'previous_piasters'];
const TRANSCRIPTION = ['riwaya', 'tariq', 'chainLength', 'holderNameChanged'];
const RETURN = ['freeReturnedAt', 'freeReturnReason'];
const OFFER_NUMBERS = ['count', 'everyDays', 'dailyCap'];
const LIFTED = ['accountStatus', 'verificationStatus', 'applicationStatus'];
const RATE = ['rate', 'source', 'rateId'];
const DISCOUNT = [
  'discountId',
  'countryCode',
  'percent',
  'bearer',
  'startsAt',
  'endsAt',
  'enabled',
  'explained',
  'maxSubscriptions',
  'maxAddition_piasters',
  'closedAt',
];

/** The fields an action writes through a spread, a variable or a call, beside those it spells out. */
const INDIRECT: Readonly<Record<string, readonly string[]>> = {
  'student.suspend': ['accountStatus'],
  'student.ban': ['accountStatus'],
  'student.reinstate': ['accountStatus'],
  'student.ban_lifted': LIFTED,
  'teacher.suspend': ['accountStatus'],
  'teacher.ban': ['accountStatus'],
  'teacher.reinstate': ['accountStatus'],
  'teacher.revoke': ['verificationStatus'],
  'teacher.ban_lifted': LIFTED,
  'teacher.revocation_lifted': LIFTED,
  'application.record_call': ['completedOn', 'outcome', 'historyId'],
  'application.approve': ['status'],
  'application.reject': ['status'],
  'application.request_info': ['status'],
  'application.ban': ['status'],
  'credential.approve': TRANSCRIPTION,
  'credential.correct': TRANSCRIPTION,
  'credential.request_document': ['applicationStatus'],
  'payout_release.marked': RELEASE,
  'payout_release.unmarked': RELEASE,
  'payout_release.excused_added': RELEASE,
  'payout_release.excused_cancelled': RELEASE,
  'payment.received_recorded': RECEIVED,
  'payment.received_corrected': RECEIVED,
  'free_offer.started': OFFER_NUMBERS,
  'free_offer.ended': OFFER_NUMBERS,
  'free_offer.allowance_returned': RETURN,
  'free_offer.allowance_counted_again': RETURN,
  'discount.created': DISCOUNT,
  'discount.replaced': DISCOUNT,
  'discount.ended': DISCOUNT,
  'discount.turned_on': DISCOUNT,
  'discount.turned_off': DISCOUNT,
  'exchange_rate.accepted': RATE,
  'exchange_rate.refused': RATE,
  'exchange_rate.set_by_hand': RATE,
  'exchange_rate.returned_to_source': RATE,
  'user.sign_in_identity_removed': ['provider', 'linkedAt'],
};

/** The actions a file records under a name it does not spell out. */
const INDIRECT_ACTIONS: Readonly<Record<string, readonly string[]>> = {
  'booking/programmes-admin.router.ts': [
    'programme_request.approved',
    'programme_request.declined',
    'programme_request.extended',
  ],
  'pricing/rates-admin.router.ts': [
    'exchange_rate.accepted',
    'exchange_rate.refused',
    'exchange_rate.set_by_hand',
    'exchange_rate.returned_to_source',
  ],
};

const MODULES = resolve(import.meta.dirname, '../../apps/api/src/modules');

interface Written {
  readonly at: string;
  readonly file: string;
  readonly actions: readonly string[] | null;
  readonly fields: readonly string[];
  readonly indirect: boolean;
}

function sources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__fixtures__' ? [] : sources(path);
    return /(?<!\.(?:spec|fixtures|d))\.ts$/.test(entry.name) ? [path] : [];
  });
}

/** The entry a call writes to the audit log, or null for any other call. */
function entryOf(call: ts.CallExpression): ts.Expression | null {
  if (!ts.isPropertyAccessExpression(call.expression)) return null;
  const { name, expression } = call.expression;
  const of = ts.isPropertyAccessExpression(expression)
    ? expression.name.text
    : expression.getText();
  const entry = call.arguments.at(-1) ?? null;
  if (name.text === 'record' && of === 'audit') return entry;
  return name.text === 'write' && /^#?audit(?:Writer)?$/.test(of) ? entry : null;
}

/** The texts an expression may be, or null when the source does not spell them out. */
function textsOf(expression: ts.Expression): string[] | null {
  if (ts.isParenthesizedExpression(expression)) return textsOf(expression.expression);
  if (ts.isStringLiteralLike(expression)) return [expression.text];
  if (!ts.isConditionalExpression(expression)) return null;
  const [one, other] = [textsOf(expression.whenTrue), textsOf(expression.whenFalse)];
  return one === null || other === null ? null : [...one, ...other];
}

/** What a write spells out of itself, gathered through its spreads. */
interface Read {
  actions: string[] | null;
  readonly fields: Set<string>;
  indirect: boolean;
}

function nameOf(property: ts.ObjectLiteralElementLike): string {
  return property.name === undefined || ts.isComputedPropertyName(property.name)
    ? ''
    : property.name.text;
}

/** A snapshot's fields into `read`; what it does not spell out marks the write indirect. */
function readSnapshot(snapshot: ts.Expression, read: Read): void {
  if (ts.isParenthesizedExpression(snapshot)) return readSnapshot(snapshot.expression, read);
  if (ts.isConditionalExpression(snapshot)) {
    readSnapshot(snapshot.whenTrue, read);
    return readSnapshot(snapshot.whenFalse, read);
  }
  if (!ts.isObjectLiteralExpression(snapshot)) {
    read.indirect = true;
    return;
  }
  for (const property of snapshot.properties) {
    if (ts.isSpreadAssignment(property)) readSnapshot(property.expression, read);
    else if (nameOf(property) === '') read.indirect = true;
    else read.fields.add(nameOf(property));
  }
}

/** An entry's action, `before` and `after` into `read`. */
function readEntry(entry: ts.Expression, read: Read): void {
  if (ts.isParenthesizedExpression(entry)) return readEntry(entry.expression, read);
  if (ts.isConditionalExpression(entry)) {
    readEntry(entry.whenTrue, read);
    return readEntry(entry.whenFalse, read);
  }
  // The sign-in's own entries: `ownEntry(adminId, 'admin.…')`, an action and no field.
  if (ts.isCallExpression(entry) && entry.expression.getText() === 'ownEntry') {
    const action = entry.arguments[1];
    read.actions = action === undefined ? null : textsOf(action);
    return;
  }
  if (!ts.isObjectLiteralExpression(entry)) {
    read.indirect = true;
    return;
  }
  for (const property of entry.properties) {
    if (ts.isSpreadAssignment(property)) {
      readEntry(property.expression, read);
      continue;
    }
    const name = nameOf(property);
    const value = ts.isPropertyAssignment(property) ? property.initializer : null;
    if (name === 'action') read.actions = value === null ? null : textsOf(value);
    if (name !== 'before' && name !== 'after') continue;
    if (value === null) read.indirect = true;
    else readSnapshot(value, read);
  }
}

function writesOf(path: string): Written[] {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const file = relative(MODULES, path).replaceAll('\\', '/');
  const writes: Written[] = [];
  const visit = (node: ts.Node): void => {
    const entry = ts.isCallExpression(node) ? entryOf(node) : null;
    if (entry !== null) {
      const read: Read = { actions: null, fields: new Set(), indirect: false };
      readEntry(entry, read);
      const { line } = source.getLineAndCharacterOfPosition(node.getStart());
      writes.push({
        at: `${file}:${line + 1}`,
        file,
        actions: read.actions,
        fields: [...read.fields],
        indirect: read.indirect,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return writes;
}

const writes = sources(MODULES).flatMap(writesOf);
const actionsOf = ({ actions, file }: Written) => actions ?? INDIRECT_ACTIONS[file] ?? [];

describe('the audit page’s words (002:T219)', () => {
  it('reads the log’s writers', () => {
    expect(writes.length).toBeGreaterThan(100);
  });

  it('finds every action spelled out, or the file’s in `INDIRECT_ACTIONS`', () => {
    expect(writes.filter((write) => actionsOf(write).length === 0).map(({ at }) => at)).toEqual([]);
    const unnamed = new Set(
      writes.filter(({ actions }) => actions === null).map(({ file }) => file),
    );
    expect(Object.keys(INDIRECT_ACTIONS).filter((file) => !unnamed.has(file))).toEqual([]);
  });

  it('names every action the log lists, a `.read` being in no list', () => {
    const silent = writes.flatMap((write) =>
      actionsOf(write)
        .filter((action) => !action.endsWith('.read') && ACTION_TEXT[action] === undefined)
        .map((action) => `${write.at} ${action}`),
    );
    expect(silent).toEqual([]);
  });

  it('finds every field spelled out, or the action’s in `INDIRECT`', () => {
    const hidden = writes.filter(({ indirect }) => indirect);
    const unlisted = hidden.flatMap((write) =>
      actionsOf(write)
        .filter((action) => INDIRECT[action] === undefined)
        .map((action) => `${write.at} ${action}`),
    );
    expect(unlisted).toEqual([]);
    const listed = new Set(hidden.flatMap(actionsOf));
    expect(Object.keys(INDIRECT).filter((action) => !listed.has(action))).toEqual([]);
  });

  it('has a word for every field', () => {
    const raw = writes.flatMap((write) =>
      actionsOf(write).flatMap((action) =>
        [...new Set([...write.fields, ...(write.indirect ? (INDIRECT[action] ?? []) : [])])]
          .filter((field) => fieldLabel(action, field) === undefined)
          .map((field) => `${write.at} ${action} ${field}`),
      ),
    );
    expect(raw).toEqual([]);
  });
});
