// 002:T218 (N6): every input and every answer of both surfaces, read through each parser's JSON
// Schema as the contract snapshot reads it.
//   - a string a caller sends has a shape (a format, values or a pattern), or is named below, so a
//     later free text cannot miss `text.ts`'s rule: a NUL in it answers a 500;
//   - no answer carries that rule: a text stored before it must still be read.
import { describe, expect, it } from 'vitest';

import { typedLine, typedName, typedText } from '@ijazah/contracts';

import { adminRouter } from './admin.router.js';
import { appRouter } from './app.router.js';

interface Node {
  readonly type?: string | readonly string[];
  readonly pattern?: string;
  readonly [key: string]: unknown;
}

type Direction = 'input' | 'output';

function schemaOf(parser: unknown, direction: Direction): Node {
  const standard = (parser as { '~standard': { jsonSchema: Record<string, unknown> } })[
    '~standard'
  ];
  const read = standard.jsonSchema[direction] as (options: object) => Node;
  // As the contract snapshot reads one: a void answer is no field.
  return read({ target: 'draft-2020-12', libraryOptions: { unrepresentable: 'any' } });
}

/** Every string of `node` and its path. */
function stringsOf(node: unknown, path = '$'): { path: string; node: Node }[] {
  if (Array.isArray(node)) return node.flatMap((one) => stringsOf(one, path));
  if (typeof node !== 'object' || node === null) return [];
  const here = node as Node;
  const own = here.type === 'string' || (Array.isArray(here.type) && here.type.includes('string'));
  const nested = Object.entries(here).flatMap(([key, value]) => {
    if (key === 'properties' || key === '$defs') {
      return Object.entries(value as object).flatMap(([name, one]) =>
        stringsOf(one, `${path}.${name}`),
      );
    }
    return ['items', 'prefixItems', 'anyOf', 'oneOf', 'allOf', 'additionalProperties'].includes(key)
      ? stringsOf(value, path)
      : [];
  });
  return own ? [{ path, node: here }, ...nested] : nested;
}

const surfaces = { app: appRouter, admin: adminRouter };

function strings(direction: Direction) {
  return Object.entries(surfaces).flatMap(([surface, router]) =>
    Object.entries(router._def.procedures as Record<string, unknown>).flatMap(
      ([name, procedure]) => {
        const { inputs, output } = (
          procedure as { _def: { inputs: readonly unknown[]; output?: unknown } }
        )._def;
        const parsers = direction === 'input' ? inputs : output === undefined ? [] : [output];
        return parsers
          .flatMap((parser) => stringsOf(schemaOf(parser, direction)))
          .map(({ path, node }) => ({ at: `${surface}.${name} ${path}`, node }));
      },
    ),
  );
}

const SHAPES = ['format', 'enum', 'const', 'pattern'];

/** Strings that are no text a person writes to be read: each is verified, hashed or compared. */
const OPAQUE = new Set([
  // Signed or random tokens, and the passwords, which are hashed as typed.
  ...['identityToken', 'nonce', 'authorizationCode', 'resetToken', 'refreshToken', 'sessionToken'],
  ...['onboardingToken', 'inviteToken', 'token', 'recoveryCode', 'password', 'newPassword'],
  // Compared with what the server holds: a zone, a version, a page, a file, an id, the text read.
  ...['timezone', 'timeZone', 'termsVersion', 'textVersion', 'cursor', 'fileRef', 'targetId'],
  'textRead',
  // `settings.update`'s value: any JSON, judged by the registry.
  '__schema0',
]);

describe('what people type, on both surfaces (002:T218)', () => {
  it('every string a caller sends has a shape, or is named here as opaque', () => {
    const open = strings('input')
      .filter(({ node }) => !SHAPES.some((shape) => shape in node))
      .filter(({ at }) => !OPAQUE.has(at.slice(at.lastIndexOf('.') + 1)))
      .map(({ at }) => at);
    expect(open).toEqual([]);
  });

  it('no answer carries the rule of what is typed', () => {
    const rules = [typedText, typedLine, typedName].map(
      (rule) => schemaOf(rule({ max: 1 }), 'output').pattern,
    );
    expect(rules.every((rule) => typeof rule === 'string')).toBe(true);
    const narrowed = strings('output')
      .filter(({ node }) => rules.includes(node.pattern))
      .map(({ at }) => at);
    expect(narrowed).toEqual([]);
  });
});
