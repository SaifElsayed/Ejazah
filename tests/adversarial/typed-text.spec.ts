// 002:T218 (N6; the night review's B2-2): text no screen can show, sent by a signed-in student over
// the real router. Each is refused as input, never a 500, and writes nothing.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { toErrorShape } from '../../apps/api/src/surfaces/procedures.js';
import { discoverySurface } from './discovery-world.js';

/** The account's two calls of the same caller, which the world's own type does not name. */
interface AccountCaller {
  readonly account: {
    me(): Promise<unknown>;
    updateProfile(input: { readonly displayName: string }): Promise<unknown>;
  };
}

const key = () => ({ idempotencyKey: `typed-text-${randomUUID()}` });

describe('text that cannot be shown (002:T218)', { tags: ['database'], timeout: 120_000 }, () => {
  it('is refused in a message, a name, a search and a reason', async () => {
    const surface = await discoverySurface();
    const { enrollmentId, sessions, student } = await surface.freshSessionPair('male');
    const { caller } = student;
    const { account } = caller as unknown as AccountCaller;
    const before = await account.me();
    const renamed = (displayName: string) => () => account.updateProfile({ displayName });
    const attempts: Record<string, () => Promise<unknown>> = {
      'a NUL in a message': () => caller.chat.send({ enrollmentId, body: 'a\u0000b', ...key() }),
      'a NUL in a search': () => caller.discovery.browse({ query: 'a\u0000' }),
      'a NUL in a dispute': () =>
        caller.sessions.dispute.raise({ sessionId: sessions.ended, reason: 'a\u0000', ...key() }),
      'a NUL in the name': renamed('a\u0000b'),
      'a name of two zero-width spaces': renamed('\u200b\u200b'),
      'a name of two joiners': renamed('\u200d\u200d'),
      'a name turned round': renamed('\u202eمحمد'),
      'a name of two lines': renamed('محمد\nأحمد'),
    };
    const answers: Record<string, string> = {};
    for (const [name, attempt] of Object.entries(attempts)) {
      answers[name] = await attempt().then(
        () => 'answered',
        (error: unknown) => toErrorShape(error as never).body.code,
      );
    }
    expect(answers).toEqual(
      Object.fromEntries(Object.keys(attempts).map((name) => [name, 'VALIDATION_FAILED'])),
    );
    expect(await account.me()).toEqual(before);
    expect((await caller.chat.list({ enrollmentId })).messages).toEqual([]);

    // What people do write still passes.
    await caller.chat.send({ enrollmentId, body: 'السلام عليكم\nكيف حالك؟ 🙂', ...key() });
    await account.updateProfile({ displayName: 'محمد\u200cرضا' });
  });
});
