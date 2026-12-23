// Batch A1: what the two processes hand a module that takes it as optional. Left out, nothing fails: a
// block is not read, a push is not sent, a paid month is never offered for generation. The type cannot
// say so, for the specs build the same services without them, so the two roots' source is read here.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

/** The names handed to the one call of `callee` in `file`, the nested ones as `outer.inner`. */
function handed(file: string, callee: string): readonly string[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(path.join(here, file), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
  );
  const calls: ts.CallExpression[] = [];
  const see = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText().split('.').at(-1) === callee) {
      calls.push(node);
    }
    ts.forEachChild(node, see);
  };
  see(source);
  expect(calls, `${file}: ${callee}`).toHaveLength(1);
  const namesOf = (node: ts.Node | undefined): string[] =>
    node !== undefined && ts.isObjectLiteralExpression(node)
      ? node.properties.flatMap((property) => {
          const name = property.name?.getText() ?? '';
          return ts.isPropertyAssignment(property)
            ? [name, ...namesOf(property.initializer).map((inner) => `${name}.${inner}`)]
            : [name];
        })
      : [];
  return namesOf(calls[0]?.arguments[0]);
}

describe('the optional dependencies the two processes hand in', () => {
  it.each([
    // 002:T285: unbound, a sign-in over a live session fails while one device at a time is on.
    ['main.ts', 'createIdentityServices', 'openDevices.requests'],
    ['main.ts', 'createIdentityServices', 'openDevices.openSessionsOf'],
    ['main.ts', 'createIdentityServices', 'openDevices.inLesson'],
    ['main.ts', 'createIdentityServices', 'live'],
    ['main.ts', 'createBookingServices', 'chatBlocks'],
    ['main.ts', 'createBookingServices', 'offerNotices'],
    ['main.ts', 'createBookingServices', 'programmeReads.chargeable'],
    ['main.ts', 'createAdminServices', 'ungeneratedMonths'],
    ['main.ts', 'composeAccountDeletion', 'nameNotices'],
    ['worker.ts', 'programmeSweepOver', 'chatBlocks'],
    ['worker.ts', 'composeAccountDeletion', 'nameNotices'],
  ])('%s hands %s its %s', (file, callee, name) => {
    expect(handed(file, callee)).toContain(name);
  });
});
