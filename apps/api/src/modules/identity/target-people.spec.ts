// T152 (R-DB-9): `readTargetPeople`, the people a page of the audit log names, read together: one
// statement over the accounts and one over their roles, whatever the page's length, each person as
// `readTargetPerson` reads one (FR-181: a live person's name, a deleted one's role).
import { describe, expect, it } from 'vitest';

import { readTargetPeople } from './identity.repository.js';

const LIVE = '0199d0a0-0000-7000-8000-0000000000a1';
const DELETED = '0199d0a0-0000-7000-8000-0000000000a2';
const ROLELESS = '0199d0a0-0000-7000-8000-0000000000a3';
const NOBODY = '0199d0a0-0000-7000-8000-0000000000a9';

function client() {
  const asked: string[] = [];
  const among = (ids: readonly string[], rows: readonly { id: string }[]) =>
    rows.filter(({ id }) => ids.includes(id));
  const tx = {
    user: {
      // The ordinary client hides a soft-deleted row, so the deleted person has none here.
      findMany: async ({ where }: { where: { id: { in: string[] } } }) => {
        asked.push(`user:${where.id.in.length}`);
        return among(where.id.in, [
          { id: LIVE, displayName: 'سارة' },
          { id: ROLELESS, displayName: 'منى' },
        ] as { id: string; displayName: string }[]);
      },
    },
    userRole: {
      findMany: async ({ where }: { where: { userId: { in: string[] } } }) => {
        asked.push(`userRole:${where.userId.in.length}`);
        return [
          { userId: LIVE, role: 'teacher' },
          { userId: DELETED, role: 'student' },
        ].filter(({ userId }) => where.userId.in.includes(userId));
      },
    },
  } as unknown as Parameters<typeof readTargetPeople>[0];
  return { tx, asked };
}

describe('readTargetPeople (T152)', () => {
  it('reads every person of the page in one statement per table, each id once', async () => {
    const { tx, asked } = client();
    const people = await readTargetPeople(tx, [LIVE, DELETED, LIVE, ROLELESS, NOBODY]);
    expect(asked).toEqual(['user:4', 'userRole:4']);
    expect(people).toEqual(
      new Map([
        [LIVE, { displayName: 'سارة', role: 'teacher', deleted: false }],
        [DELETED, { displayName: null, role: 'student', deleted: true }],
        [ROLELESS, { displayName: 'منى', role: null, deleted: false }],
      ]),
    );
  });

  it('reads nothing for a page that names nobody', async () => {
    const { tx, asked } = client();
    expect(await readTargetPeople(tx, [])).toEqual(new Map());
    expect(asked).toEqual([]);
  });
});
