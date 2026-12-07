// 002:T154: what the administrator surface takes. Every input refuses a field it does not name, at
// every depth, where `z.object` would drop it unsaid; and every list an input carries is bounded,
// the chain's generations excepted (FR-ISNAD-3: no fixed maximum). A settings value is any JSON, the
// registry's to refuse, so it is not read here. The outputs are the server's own, stripped of what
// their schema does not name (R-HONEST-4), never refused.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import * as admin from './index.js';

const inputs: readonly (readonly [string, z.ZodType])[] = Object.entries(admin).flatMap(
  ([name, schema]) =>
    name.endsWith('Input') && schema instanceof z.ZodType ? [[name, schema]] : [],
);

interface Node {
  readonly [key: string]: unknown;
}

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;

/** Every schema of an input, by its path, its recursive ones (any JSON) left out. */
function nodesOf(node: Node, path: string): (readonly [string, Node])[] {
  if ('$ref' in node) return [];
  const properties = isNode(node['properties']) ? Object.entries(node['properties']) : [];
  const members = ['anyOf', 'oneOf', 'allOf'].flatMap((key) =>
    Array.isArray(node[key]) ? (node[key] as unknown[]) : [],
  );
  return [
    [path, node] as const,
    ...properties.flatMap(([key, value]) =>
      isNode(value) ? nodesOf(value, `${path}.${key}`) : [],
    ),
    ...(isNode(node['items']) ? nodesOf(node['items'], `${path}[]`) : []),
    ...members.flatMap((member) => (isNode(member) ? nodesOf(member, path) : [])),
  ];
}

const nodes = inputs.flatMap(([name, schema]) =>
  nodesOf(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }), name),
);

/** FR-ISNAD-3's lists. */
const UNBOUNDED = [
  'chainInput',
  'adminCredentialsApproveInput.chain',
  'adminCredentialsCorrectInput.chain',
];

describe('the administrator surface’s inputs (T154)', () => {
  it('reads them all', () => {
    expect(inputs.length).toBeGreaterThan(80);
    expect(nodes.some(([, node]) => node['type'] === 'array')).toBe(true);
  });

  it('each refuses a field it does not name, at every depth', () => {
    const open = nodes.filter(
      ([, node]) => node['type'] === 'object' && node['additionalProperties'] !== false,
    );
    expect(open.map(([path]) => path)).toEqual([]);
  });

  it('each list is bounded, the chain’s generations alone without a maximum (FR-ISNAD-3)', () => {
    const unbounded = nodes.filter(
      ([, node]) => node['type'] === 'array' && node['maxItems'] === undefined,
    );
    expect(unbounded.map(([path]) => path).toSorted()).toEqual(UNBOUNDED.toSorted());
  });

  it('a field added to a decision is refused, not dropped', () => {
    const asked = { adminId: '0193a6f0-0000-7000-8000-0000000000a1', reason: 'left the team' };
    expect(admin.adminsDisableInput.safeParse(asked).success).toBe(true);
    expect(admin.adminsDisableInput.safeParse({ ...asked, role: 'owner' }).success).toBe(false);
  });

  it('a chain of any length is taken, a generation of one name or of twenty', () => {
    const generation = (names: number) => ({ names: Array.from({ length: names }, () => 'حفص') });
    const chain = Array.from({ length: 500 }, () => generation(1));
    expect(admin.chainInput.safeParse(chain).success).toBe(true);
    expect(admin.chainInput.safeParse([generation(20)]).success).toBe(true);
    expect(admin.chainInput.safeParse([generation(21)]).success).toBe(false);
  });

  it('a request for more information names each choice once at most', () => {
    const asked = (needed: readonly string[]) =>
      admin.applicationsRequestInfoInput.safeParse({
        teacherUserId: '0193a6f0-0000-7000-8000-0000000000a1',
        needed,
        note: 'أرسل صورة أوضح',
      }).success;
    expect(asked(admin.requestInfoChoice.options)).toBe(true);
    expect(asked([...admin.requestInfoChoice.options, 'other'])).toBe(false);
  });
});
