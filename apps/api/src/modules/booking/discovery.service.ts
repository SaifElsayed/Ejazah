// T026 (R-204, R-205, FR-332 to FR-335): discovery composed in booking. Catalog must not depend on
// booking, which depends on catalog, so the procedures live on booking's router and this service
// composes the two: catalog's discovery service for the tabs, the cards and the cursor (T025, its
// `DiscoveryCatalog` seam, bound by `main.ts` through catalog's entry), then booking's nearest free
// slot for the teachers of that page and no other (`nearest-slot.service.ts`). Both are asked with
// the requester's gender the procedure took from the session (R-GENDER-4, R-GENDER-5), so the slots
// are computed under the same visible set as the cards, and a card is never added, only completed.
// The profile (T027, FR-336) is catalog's answer as it is, asked with the same gender: catalog asks
// the predicate first and answers NOT_FOUND, with no field, for an excluded or unknown teacher.
import type {
  DiscoveryBrowseInput,
  discoveryBrowseOutput,
  DiscoveryFiltersInput,
  discoveryFiltersOutput,
  DiscoveryTeacherInput,
  discoveryTeacherOutput,
} from '@ijazah/contracts';
import type { z } from 'zod';

import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { NearestSlots } from './nearest-slot.service.js';

export type { NearestSlots } from './nearest-slot.service.js';

type BrowseAnswer = z.input<typeof discoveryBrowseOutput>;

/** A result card as catalog builds it: everything but the nearest slot, which is booking's. */
export type CatalogDiscoveryCard = Omit<BrowseAnswer['cards'][number], 'nearestSlot'>;

/** One page as catalog answers it: the tabs on the first page, its cards, the cursor. */
export type CatalogDiscoveryPage = Omit<BrowseAnswer, 'cards'> & {
  readonly cards: readonly CatalogDiscoveryCard[];
};

/**
 * What booking asks of catalog's discovery service (T025), the seam `main.ts` binds through
 * catalog's entry. Each method takes the requester's gender from the session, never from input.
 */
export interface DiscoveryCatalog {
  browse(requester: RequesterGender, input: DiscoveryBrowseInput): Promise<CatalogDiscoveryPage>;
  filters(
    requester: RequesterGender,
    input: DiscoveryFiltersInput,
  ): Promise<z.input<typeof discoveryFiltersOutput>>;
  /** The teacher's profile (T027); NOT_FOUND, with no field, for an excluded or unknown teacher. */
  teacher(
    requester: RequesterGender,
    input: DiscoveryTeacherInput,
  ): Promise<z.input<typeof discoveryTeacherOutput>>;
}

/**
 * B-FA lane x (T030; Q-p4): `booking.programme.bookAgain`'s pair check (`heldAnAssessment`), each
 * call on a read transaction of its own; `index.ts` binds it over the process's client.
 */
export interface BookAgainPairs {
  heldWith(studentUserId: string, teacherUserId: string): Promise<boolean>;
  /** 006:T033 (FR-763): `book_again_enabled` on (`bookAgainSwitchOn`, `bookAgain`'s own rule). */
  switchOn(): Promise<boolean>;
}

/** The profile's package, as catalog answers it. */
type ProfilePackage = z.input<typeof discoveryTeacherOutput>['packages'][number];

export class DiscoveryService {
  readonly #catalog: DiscoveryCatalog;
  readonly #nearest: NearestSlots;
  readonly #bookAgain: BookAgainPairs | undefined;

  constructor({
    catalog,
    nearest,
    bookAgain,
  }: {
    catalog: DiscoveryCatalog;
    nearest: NearestSlots;
    /** B-FA lane x (Q-p4): absent, the profile is catalog's as it is. */
    bookAgain?: BookAgainPairs;
  }) {
    this.#catalog = catalog;
    this.#nearest = nearest;
    this.#bookAgain = bookAgain;
  }

  /** `discovery.browse`: catalog's page, each card with its teacher's nearest free slot when one is. */
  async browse(requester: RequesterGender, input: DiscoveryBrowseInput): Promise<BrowseAnswer> {
    const page = await this.#catalog.browse(requester, input);
    const nearest = await this.#nearest.of(
      requester,
      page.cards.map(({ teacherId }) => teacherId),
    );
    return {
      ...page,
      cards: page.cards.map((card) => {
        const nearestSlot = nearest.get(card.teacherId);
        return nearestSlot === undefined ? card : { ...card, nearestSlot };
      }),
    };
  }

  /** `discovery.filters`: the riwayas of the subject's filter, catalog's answer as it is. */
  filters(
    requester: RequesterGender,
    input: DiscoveryFiltersInput,
  ): Promise<z.input<typeof discoveryFiltersOutput>> {
    return this.#catalog.filters(requester, input);
  }

  /**
   * `discovery.teacher`: the profile, catalog's answer (T027, FR-331, FR-336). B-FA lane x (Q-p4):
   * each programme package completed with `bookAgainOpen`, `bookAgain`'s own pair check for the
   * asking student and the profile's teacher on a recitation one, false on an ijazah one (refused
   * `assessment_needed`); read once, only where a recitation programme package is shown. 006:T033
   * (FR-763): false on every one while `book_again_enabled` is off, the pair not read then.
   */
  async teacher(
    requester: RequesterGender,
    input: DiscoveryTeacherInput,
    studentUserId: string,
  ): Promise<z.input<typeof discoveryTeacherOutput>> {
    const profile = await this.#catalog.teacher(requester, input);
    const bookAgain = this.#bookAgain;
    if (bookAgain === undefined) return profile;
    const recitation = (one: ProfilePackage) =>
      one.isProgramme === true && one.track === 'recitation';
    const held =
      profile.packages.some(recitation) &&
      (await bookAgain.switchOn()) &&
      (await bookAgain.heldWith(studentUserId, profile.teacherId));
    return {
      ...profile,
      packages: profile.packages.map((one) =>
        one.isProgramme === true ? { ...one, bookAgainOpen: held && recitation(one) } : one,
      ),
    };
  }
}

/** The `discovery` procedures' services on the user surface (T026, T027). */
export type DiscoveryServices = Pick<DiscoveryService, 'browse' | 'filters' | 'teacher'>;
