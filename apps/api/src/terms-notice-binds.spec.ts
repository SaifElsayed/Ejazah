// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143): the Terms notice
// sweep is registered among the worker's jobs, over the database, the admin module's settings reader
// (which says when `terms_version` last changed), the process's email port, the API's public origin
// for the page's link and the process's log; loaded after the configuration, as every other part.
// Parsed, as deletion-sweep-binds.spec.ts parses the entry points.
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

describe('the Terms notice sweep, registered in the worker (R1 T205 as amended)', () => {
  it('worker.ts runs mail-terms-notice among its jobs, over its parts', () => {
    const [job, ...more] = callsOf('worker.ts', 'mailTermsNotice');
    expect(more).toEqual([]);
    expect(job).toBeDefined();
    if (job === undefined) return;
    expect(inArray(job, 'jobs')).toBe(true);
    expect(Object.fromEntries(job.properties)).toEqual({
      database: 'database',
      settings: 'settings',
      email: 'ports.email',
      origin: 'config.WEB_PUBLIC_ORIGIN ?? config.API_PUBLIC_ORIGIN',
      log: 'log',
    });
  });

  it('worker.ts loads the job’s module after the configuration, as every other part', () => {
    const text = sourceOf('worker.ts').getText();
    expect(text).toContain("import('./jobs/mail-terms-notice.js')");
    expect(text).not.toMatch(/^import .*mail-terms-notice/m);
  });
});
