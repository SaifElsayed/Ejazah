// R1 T206 (SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended; ADR 0015 as amended; lane B6's Q3): the
// worker registers `erase-deleted-accounts` over identity's `deletion`, built as the API builds it.
// - Both entry points compose a deletion's consequences and file erasures through one builder,
//   `account-deletion.ts`'s `composeAccountDeletion`, and spread its `identity` into identity's
//   services, so the sweep's erasure in the worker runs the same consequences as `account.delete`
//   in the API, and neither entry point subscribes or lists them itself.
// - `worker.ts` builds identity's services over it and hands their `deletion` to the job, which is
//   among its jobs beside `eraseKeptData`.
// The entrypoints start a process when imported, so their source is read, parsed with TypeScript
// (as `advance-programmes-binds.spec.ts`, 006:T015's precedent).
//
// Observed red: `main.ts` and `worker.ts` before the builder.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

function sourceOf(file: string): ts.SourceFile {
  const text = readFileSync(path.join(here, file), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** A call found in a file: its callee's text and its first argument, an object literal or not. */
interface Call {
  readonly node: ts.CallExpression;
  /** Each property's name and its value's text; a spread as `...<text>`. */
  readonly properties: ReadonlyMap<string, string>;
  readonly spreads: readonly string[];
}

/** Every call in the file whose callee prints as `callee`. */
function callsOf(file: string, callee: string): Call[] {
  const source = sourceOf(file);
  const found: Call[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === callee) {
      const [argument] = node.arguments;
      const properties = new Map<string, string>();
      const spreads: string[] = [];
      if (argument !== undefined && ts.isObjectLiteralExpression(argument)) {
        for (const property of argument.properties) {
          if (ts.isPropertyAssignment(property)) {
            properties.set(property.name.getText(source), property.initializer.getText(source));
          } else if (ts.isShorthandPropertyAssignment(property)) {
            properties.set(property.name.text, property.name.text);
          } else if (ts.isSpreadAssignment(property)) {
            spreads.push(property.expression.getText(source));
          }
        }
      }
      found.push({ node, properties, spreads });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The name a call's result is bound to (`const <name> = <call>`), when it is. */
function boundName(call: Call): string | undefined {
  const parent = call.node.parent;
  return ts.isVariableDeclaration(parent) && ts.isIdentifier(parent.name)
    ? parent.name.text
    : undefined;
}

/** Whether the call is an element of the array literal `const <array> = [ … ]`. */
function inArray(call: Call, array: string): boolean {
  const parent = call.node.parent;
  if (!ts.isArrayLiteralExpression(parent)) return false;
  const declaration = parent.parent;
  return (
    ts.isVariableDeclaration(declaration) &&
    ts.isIdentifier(declaration.name) &&
    declaration.name.text === array
  );
}

const ENTRY_POINTS = ['main.ts', 'worker.ts'] as const;

describe('the deletion sweep, registered in the worker (R1 T206, lane B6’s Q3)', () => {
  it('worker.ts runs erase-deleted-accounts among its jobs, over identity’s deletion', () => {
    const [job, ...more] = callsOf('worker.ts', 'eraseDeletedAccounts');
    expect(more).toEqual([]);
    expect(job).toBeDefined();
    if (job === undefined) return;
    expect(inArray(job, 'jobs')).toBe(true);
    const [services] = callsOf('worker.ts', 'identity.createIdentityServices');
    const name = services === undefined ? undefined : boundName(services);
    expect(name).toBeDefined();
    expect(job.properties.get('deletion')).toBe(`${name}.deletion`);
    for (const key of ['database', 'settings', 'log']) {
      expect(job.properties.get(key)).toBe(key);
    }
  });

  it('worker.ts loads the job’s module after the configuration, as every other part', () => {
    const text = sourceOf('worker.ts').getText();
    expect(text).toContain("import('./jobs/erase-deleted-accounts.js')");
    expect(text).not.toMatch(/^import .*erase-deleted-accounts/m);
  });
});

describe('one composition of a deletion’s consequences for both entry points (R1 T206)', () => {
  it.each(ENTRY_POINTS)('%s builds it through composeAccountDeletion, once', (file) => {
    const text = sourceOf(file).getText();
    expect(text).toContain("import('./account-deletion.js')");
    expect(callsOf(file, 'composeAccountDeletion')).toHaveLength(1);
  });

  it.each(ENTRY_POINTS)('%s builds identity’s services over its identity part', (file) => {
    const [composition] = callsOf(file, 'composeAccountDeletion');
    const name = composition === undefined ? undefined : boundName(composition);
    expect(name).toBeDefined();
    const services = callsOf(file, 'identity.createIdentityServices');
    expect(services).toHaveLength(1);
    expect(services[0]?.spreads).toContain(`${name}.identity`);
  });

  it.each(ENTRY_POINTS)('%s composes none of it itself', (file) => {
    const text = sourceOf(file).getText();
    expect(text).not.toContain('new identity.AccountConsequences');
    expect(text).not.toMatch(/consequences\.subscribe\(/);
    const [services] = callsOf(file, 'identity.createIdentityServices');
    for (const key of [
      'consequences',
      'fileErasures',
      'fileHold',
      'ongoingEnrollments',
      'openIjazahRequests',
      'openCases',
    ]) {
      expect(services?.properties.has(key)).toBe(false);
    }
  });
});
