// R3 PR #174 r1, Saif's B nit 2 (004:T091; the owner's «Add it now», 2026-12-14): the API binds its
// logger into the sessions services, so the remedy offer an accepted request, a postponement or
// «الحلقة لم تتم» makes writes its no-free-time warn line at the first attempt, not at the sweep's
// next one (`remedy-offer.service.ts`, `log?.warn`). `main.ts` starts a process when imported, so
// its composition is read as source, parsed with TypeScript (`weekly-times-refusal-log-binds.spec.ts`'
// precedent): every call of `sessionsModule.createSessionsServices(...)` must carry `log`.
//
// Observed red: `main.ts` before this binding (no log).
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

function sourceOf(file: string): ts.SourceFile {
  const text = readFileSync(path.join(here, file), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** A call's first argument, an object literal: each property's name and its value's text. */
type Bound = ReadonlyMap<string, string>;

/** Every call of `<object>.<method>({ … })` in the file, by its argument's properties. */
function callsOf(file: string, object: string, method: string): Bound[] {
  const found: Bound[] = [];
  const source = sourceOf(file);
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === method &&
      node.expression.expression.getText(source) === object
    ) {
      const [argument] = node.arguments;
      const properties = new Map<string, string>();
      if (argument !== undefined && ts.isObjectLiteralExpression(argument)) {
        for (const property of argument.properties) {
          if (ts.isPropertyAssignment(property)) {
            properties.set(property.name.getText(source), printed(property.initializer, source));
          } else if (ts.isShorthandPropertyAssignment(property)) {
            properties.set(property.name.text, property.name.text);
          }
        }
      }
      found.push(properties);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** A value as the printer writes it, comments left out, on one line. */
function printed(node: ts.Node, source: ts.SourceFile): string {
  return ts
    .createPrinter({ removeComments: true })
    .printNode(ts.EmitHint.Expression, node, source)
    .replace(/\s+/g, ' ');
}

describe('the sessions services’ logger, bound in the API (R3 PR #174 r1, B nit 2)', () => {
  it('red first: main.ts builds the sessions services with the process’s logger', () => {
    const calls = callsOf('main.ts', 'sessionsModule', 'createSessionsServices');
    expect(calls).toHaveLength(1);
    for (const properties of calls) {
      expect(properties.get('log')).toBe('log');
    }
  });
});
