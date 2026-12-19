// 006:T075 (batch B; R-GENDER-1, R-GENDER-2, R-GENDER-5; R-PROC-5): a student who reads pounds (a
// payable Egypt) is answered a fixed package's price and a session's in pounds, on the teacher's page
// and the card, and the other gender's teachers and every excluded one stay hidden from that student
// exactly as from any other: no card, no price, a teacher's page answering as a nonexistent one. A
// student whose country is not known is answered no pounds, so the prices come only through the
// country. Over the real `discovery.browse` and `discovery.teacher`, in both directions.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  discoverySurface,
  excludedFrom,
  nameQuery,
  PLAIN_NAME,
  visibleTo,
} from './discovery-world.js';
import { directions, expectAnswersAsNonexistent } from './procedure-harness.js';

const POUNDS_TIMEOUT_MS = 180_000;

/** The world's fixed packages: 4 sessions for 1 000 EGP (discovery-world.ts). */
const FIXED_PRICE = { price: { currency: 'EGP', amount_minor: 100_000 } };
const FIXED_PER_SESSION = { price: { currency: 'EGP', amount_minor: 25_000 } };

describe.each(directions)(
  '006:T075 pounds, $name',
  { timeout: POUNDS_TIMEOUT_MS },
  ({ requester }) => {
    it('answers the pounds of a fixed package on the teacher page of the same gender only', async () => {
      const surface = await discoverySurface();
      const { world } = surface;
      const { caller } = await surface.egyptStudent(requester);
      const visible = visibleTo(world, requester);
      expect(visible.length).toBeGreaterThan(0);

      for (const one of visible) {
        const profile = await caller.discovery.teacher({ teacherId: one.id });
        expect(profile).toMatchObject({ teacherId: one.id, gender: requester });
        const fixed = profile.packages.filter((pkg) => !pkg.isProgramme);
        expect(fixed.length, `${one.state}: its fixed packages`).toBeGreaterThan(0);
        for (const pkg of fixed) {
          expect(pkg).toMatchObject({ price: FIXED_PRICE, perSession: FIXED_PER_SESSION });
        }
      }

      const excluded = excludedFrom(world, requester);
      expect(excluded.some((one) => one.gender !== requester)).toBe(true);
      for (const one of excluded) {
        await expectAnswersAsNonexistent(
          () => caller.discovery.teacher({ teacherId: one.id }),
          () => caller.discovery.teacher({ teacherId: randomUUID() }),
        );
      }
    });

    it('lists no card of the other gender or of an excluded teacher, priced or not', async () => {
      const surface = await discoverySurface();
      const { world } = surface;
      const { caller } = await surface.egyptStudent(requester);
      const visibleIds = new Set(visibleTo(world, requester).map(({ id }) => id));

      const inSubject = await caller.discovery.browse({ subjectId: world.shared.id });
      const everywhere = await caller.discovery.browse({ query: nameQuery(world, PLAIN_NAME) });
      const cards = [...inSubject.cards, ...everywhere.cards];
      expect(cards.length).toBeGreaterThan(0);
      for (const card of cards) {
        expect(visibleIds.has(card.teacherId), `${card.displayName}: a visible teacher`).toBe(true);
        expect(card.lowestPerSession, `${card.displayName}: in pounds`).toMatchObject({
          price: { currency: 'EGP' },
        });
      }

      const answers = JSON.stringify([inSubject, everywhere]);
      for (const one of excludedFrom(world, requester)) {
        expect(answers, `${one.gender} ${one.state}`).not.toContain(one.id);
      }
    });

    it('answers no pounds to a student whose country is not known', async () => {
      const surface = await discoverySurface();
      const { world } = surface;
      const { caller } = surface.student(requester);
      const [one] = visibleTo(world, requester);
      if (one === undefined) throw new Error('no visible teacher');

      const profile = await caller.discovery.teacher({ teacherId: one.id });
      for (const pkg of profile.packages.filter((each) => !each.isProgramme)) {
        expect(pkg).not.toHaveProperty('price');
        expect(pkg).not.toHaveProperty('perSession');
      }
    });
  },
);
