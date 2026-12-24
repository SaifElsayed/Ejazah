// 004:T113 (SRS DEC-196; PR #188's first review, finding 2), over the real tables and the real reads of
// every module: an ijazah programme whose half is reached by a lesson an administrator ruled held after
// its dispute window, so the half is due, and written, while the ruling may still be corrected. Corrected
// to one that delivers nothing, the half is held and its mark refused until the lessons reach it again.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import {
  createPayouts,
  createShareReleaseSweep,
  payoutsStoreOver,
  readPayableReleaseQueue,
  releasesOf,
} from '../../apps/api/src/modules/payments/index.js';
import { createRevisions } from '../../apps/api/src/modules/sessions/index.js';
import type { Transaction } from '../../apps/api/src/platform/db/prisma.repository.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { DomainError } from '../../apps/api/src/platform/errors/domain-error.js';
import { acts, key, type One } from './programme-acts.js';
import { type ProgrammeWorld, programmeWorld } from './programme-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
const WEEK_MINUTES = 7 * 24 * 60;
/** Past the window of 72 hours. */
const ENDED_MINUTES_AGO = 80 * 60;
const quiet = { info: () => undefined, warn: () => undefined, error: () => undefined };

describe.skipIf(!requested)(
  '004:T113: the half after the ruling that reached it is corrected',
  () => {
    let world: ProgrammeWorld;
    let act: ReturnType<typeof acts>;
    let admin = '';
    beforeAll(async () => {
      world = await programmeWorld();
      admin = await world.administrator();
      act = acts(world, () => admin);
    });
    afterAll(() => world.close());

    const store = payoutsStoreOver({ decrypt: () => '' });
    const idempotency = {
      runOn: async <T>(
        tx: Transaction,
        _key: unknown,
        effect: (on: Transaction) => Promise<T>,
      ) => ({
        outcome: await effect(tx),
        replayed: false,
      }),
    };
    const payouts = () =>
      createPayouts({
        settings: world.settings,
        idempotency: idempotency as never,
        store,
        log: quiet,
      });

    /** A programme paid whole whose last lesson so far, ruled held an hour ago, reaches its half. */
    async function atTheHalf(): Promise<One & { readonly lessonId: string }> {
      const one = await act.active(0, 'ijazah_track', 'in_full');
      const count = await world.database.session.count({
        where: { enrollmentId: one.id, sequenceNumber: { gt: 1 } },
      });
      const half = Math.ceil(count / 2);
      await act.shiftLessons(one.id, (count - half) * WEEK_MINUTES - ENDED_MINUTES_AGO);
      const { id: lessonId } = await world.database.session.findFirstOrThrow({
        where: { enrollmentId: one.id, sequenceNumber: half + 1 },
        select: { id: true },
      });
      await world.database.session.update({
        where: { id: lessonId },
        data: { settledByAdminId: admin, adminSettledAt: new Date() },
      });
      return { ...one, lessonId };
    }
    const correct = (sessionId: string, outcome: 'done' | 'both_no_show') =>
      world.database.$transaction((tx) =>
        createRevisions({
          enrollments: createEnrollmentSide({ settings: world.settings }),
          idempotency: idempotency as never,
          settings: world.settings,
          log: quiet,
          releases: { releasesOf },
        }).correctOutcome(tx, admin, {
          sessionId,
          outcome,
          reason: 'خطأ في الحكم',
          idempotencyKey: key(),
        }),
      );
    const sweep = ({ id }: One) =>
      createShareReleaseSweep({
        transactions: transactionsOver(world.database),
        settings: world.settings,
        log: quiet,
        pageSize: 10,
        report: (error) => {
          throw error;
        },
        reads: store.reads,
        ordersAfter: async (tx, after) =>
          after === undefined ? ((await store.reads.shareOrdersOf(tx, [id])).get(id) ?? []) : [],
      }).run();
    /** The half as the administrator's page shows it, and how many releases the home counts to pay. */
    async function shown({ id, on }: One) {
      const { releases } = await world.database.$transaction((tx) =>
        payouts().get(tx, admin, on.who.userId),
      );
      const half = releases.find((line) => line.enrollmentId === id && line.part === 'ijazah_half');
      if (half === undefined) throw new Error('no half on the page');
      const { open } = await world.database.$transaction((tx) =>
        readPayableReleaseQueue(tx, world.settings),
      );
      return { half, open };
    }
    const mark = (releaseId: string) =>
      world.database
        .$transaction((tx) => payouts().mark(tx, admin, { releaseId, idempotencyKey: key() }))
        .then(
          () => 'marked',
          (error: unknown) =>
            error instanceof DomainError ? error.details?.[0]?.code : String(error),
        );

    it('is held with no date while the lessons fall short, its mark refused; reached again, it is paid', async () => {
      const one = await atTheHalf();
      await sweep(one);
      const due = await shown(one);
      expect(due.half).toMatchObject({ state: 'due', waitsForCase: false });
      const releaseId = due.half.releaseId ?? '';

      await correct(one.lessonId, 'both_no_show');
      const held = await shown(one);
      expect(held.half).toMatchObject({ releaseId, state: 'held', waitsForCase: false });
      expect(held.half).not.toHaveProperty('fallsDueAt');
      expect(held.open).toBe(due.open - 1);
      expect(await mark(releaseId)).toBe('half_not_reached');

      await correct(one.lessonId, 'done');
      const again = await shown(one);
      expect(again.half).toMatchObject({ releaseId, state: 'due' });
      expect(again.open).toBe(due.open);
      expect(await mark(releaseId)).toBe('marked');
    });
  },
);
