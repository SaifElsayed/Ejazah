// 002:T224 (the night review's C-1; FR-487, T004 of specs/004-sessions; R1a, 002:T176): the worker's two
// jobs that lead to a file's removal leave out the files of a person in an open matter. Both are handed
// `held`, booking's `heldFileOwnersAmong` over the process's client; were either line lost, a file that
// decides a dispute would be gone for good, with no other spec red. The entry point starts a process
// when imported, so its source is read, as `deletion-sweep-binds.spec.ts` reads it.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

/** The text of `property` in the one call of `callee` in the worker. */
function handed(callee: string, property: string): string | undefined {
  const text = readFileSync(path.join(here, 'worker.ts'), 'utf8');
  const source = ts.createSourceFile('worker.ts', text, ts.ScriptTarget.Latest, true);
  const calls: ts.CallExpression[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === callee) calls.push(node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  expect(calls, callee).toHaveLength(1);
  const [argument] = calls[0]?.arguments ?? [];
  if (argument === undefined || !ts.isObjectLiteralExpression(argument)) return undefined;
  return argument.properties
    .find((one) => one.name?.getText(source) === property)
    ?.getText(source)
    .replace(/\s+/g, ' ');
}

describe('a held owner’s files wait for the last open matter', () => {
  it.each(['eraseDeletedFiles', 'eraseIdentityDocuments'])(
    'the worker hands %s booking’s held owners',
    (job) => {
      expect(handed(job, 'held')).toBe(
        'held: (userIds) => booking.heldFileOwnersAmong(database, userIds)',
      );
    },
  );
});
