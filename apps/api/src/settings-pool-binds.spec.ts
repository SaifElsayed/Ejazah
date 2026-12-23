// 002:T217: `main.ts` and `worker.ts` build the settings reader over a pool of its own,
// `settingsDatabase`, sized by `DATABASE_SETTINGS_POOL_MAX`, and close it after the calls' pool. The
// entrypoints start a process when imported, so their source is read and parsed with TypeScript, as
// `settings-report-binds.spec.ts` does.
//
// L4-1 (the third deep review): the pounds view of a price is read by a transaction already open (the
// booking sheet, a hold), so it is bound to that second pool too.
//
// Observed red: both files before the second pool; the pounds view bound to `database`.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

/** Every call in `file`, in order: its callee and its arguments, as written. */
function callsOf(file: string): { callee: string; args: string[] }[] {
  const text = readFileSync(path.join(here, file), 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: { callee: string; args: string[] }[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      found.push({
        callee: node.expression.getText(source),
        args: node.arguments.map((argument) => argument.getText(source)),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('the settings reader has its own pool in both processes (002:T217)', () => {
  it.each(['main.ts', 'worker.ts'])('%s', (file) => {
    const calls = callsOf(file);
    const readers = calls.filter(({ callee }) => callee.endsWith('createSettingsReader'));
    expect(readers.map(({ args }) => args)).toEqual([['settingsDatabase']]);
    const pools = calls
      .filter(({ callee }) => callee === 'openDatabase')
      .map(({ args }) => args[1]);
    expect(pools).toHaveLength(2);
    expect(pools[1]).toContain('poolMax: config.DATABASE_SETTINGS_POOL_MAX');
    const closed = calls.filter(({ callee }) => callee === 'closeDatabase');
    expect(closed.map(({ args }) => args)).toEqual([['database'], ['settingsDatabase']]);
  });

  it.each(['main.ts', 'worker.ts'])('%s reads the pounds view on it too (L4-1)', (file) => {
    const views = callsOf(file).filter(({ callee }) => callee.endsWith('bindEgpView'));
    expect(views).toHaveLength(1);
    expect(views[0]?.args[0]).toContain('database: settingsDatabase');
  });
});
