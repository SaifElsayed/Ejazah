// 002:T251 (SRS DEC-166): both processes bind the payout requirement to the payment mode. Left out,
// it is required, which is safe and hides every teacher on the closed test's server; bound to
// anything but `config.PAYMENT_MODE`, `live` could show a teacher nobody can be paid for. The
// entrypoints start a process when imported, so their source is read, as `pricing-binds.spec.ts` does.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

/** The arguments of every call of `callee` in the file, as written. */
function argumentsOf(file: string, callee: string): string[][] {
  const text = readFileSync(path.join(here, file), 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: string[][] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === callee) {
      found.push(node.arguments.map((argument) => argument.getText(source)));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('the payout requirement follows the payment mode', () => {
  it.each(['main.ts', 'worker.ts'])('%s binds it once, to PAYMENT_MODE', (file) => {
    expect(argumentsOf(file, 'identity.bindPayoutRequirement')).toEqual([['config.PAYMENT_MODE']]);
  });
});
