// T026 (R-204, R-205, FR-332 to FR-335): discovery composed in booking. Catalog must not depend on
// booking, which depends on catalog, so the procedures live on booking's router and this service
// composes the two: catalog's discovery service for the tabs, the cards and the cursor (T025, its
// `DiscoveryCatalog` seam, bound by `main.ts` through catalog's entry), then booking's nearest free
// slot for the teachers of that page and no other (`nearest-slot.service.ts`). Both are asked with
// the requester's gender the procedure took from the session (R-GENDER-4, R-GENDER-5), so the slots
// are computed under the same visible set as the cards, and a card is never added, only completed.
// The profile (T027, FR-336) is catalog's answer as it is, asked with the same gender: catalog asks
// the predicate first and answers NOT_FOUND, with no field, for an excluded or unknown teacher.
// 003:T137 (FR-416): «معلمون متاحون هذا الأسبوع» is booking's own read (`available-teachers.service.ts`),
// asked with the same gender; catalog is not asked. 006:T059 (FR-805): the cards and the profile are
// asked with the reader too, the account and the country the request claims, by which catalog prices.
// 002:T233 (diff A G7): `available` too, its teachers' tracks and lowest price from catalog's profile.
import type {
  DiscoveryAvailableOutput,
  DiscoveryAvailableTeacher,
  DiscoveryBrowseInput,
  discoveryBrowseOutput,
  DiscoveryFiltersInput,
  discoveryFiltersOutput,
  DiscoveryTeacherInput,
  discoveryTeacherOutput,
  MoneyAmount,
  PackageTrack,
} from '@ijazah/contracts';
import type { z } from 'zod';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { RequesterGender } from '../../platform/guards/requester-gender.js';
import type { PricedReader } from '../catalog/index.js';
import type { CountryClaim } from '../pricing/index.js';
import type { AvailableTeachers } from './available-teachers.service.js';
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
  browse(
    requester: RequesterGender,
    input: DiscoveryBrowseInput,
    reader: PricedReader,
  ): Promise<CatalogDiscoveryPage>;
  filters(
    requester: RequesterGender,
    input: DiscoveryFiltersInput,
  ): Promise<z.input<typeof discoveryFiltersOutput>>;
  /** The teacher's profile (T027); NOT_FOUND, with no field, for an excluded or unknown teacher. */
  teacher(
    requester: RequesterGender,
    input: DiscoveryTeacherInput,
    reader: PricedReader,
  ): Promise<z.input<typeof discoveryTeacherOutput>>;
}

/**
 * B-FA lane x (T030; Q-p4): `booking.programme.bookAgain`'s pair check (`heldAnAssessment`), each
 * call on a read transaction of its own; `index.ts` binds it over the process's client. 006:T046
 * (SRS DEC-127; FR-791, FR-793): per track, the pair check on that track's rule and its own switch.
 */
export interface BookAgainPairs {
  heldWith(studentUserId: string, teacherUserId: string, track: PackageTrack): Promise<boolean>;
  /** 006:T033 (FR-763), 006:T046 (FR-793): the track's switch on (`bookAgainSwitchOn`). */
  switchOn(track: PackageTrack): Promise<boolean>;
  /** 006:T080 (SRS DEC-186): the fee the pair's next package on the track would carry, or null. */
  carriedFee?(
    studentUserId: string,
    teacherUserId: string,
    track: PackageTrack,
  ): Promise<MoneyAmount | null>;
}

/** The profile's package, as catalog answers it. */
type ProfilePackage = z.input<typeof discoveryTeacherOutput>['packages'][number];

export class DiscoveryService {
  readonly #catalog: DiscoveryCatalog;
  readonly #nearest: NearestSlots;
  readonly #bookAgain: BookAgainPairs | undefined;
  readonly #available: AvailableTeachers;

  constructor({
    catalog,
    nearest,
    available,
    bookAgain,
  }: {
    catalog: DiscoveryCatalog;
    nearest: NearestSlots;
    /** 003:T137 (FR-416): booking's «معلمون متاحون هذا الأسبوع». */
    available: AvailableTeachers;
    /** B-FA lane x (Q-p4): absent, the profile is catalog's as it is. */
    bookAgain?: BookAgainPairs;
  }) {
    this.#catalog = catalog;
    this.#nearest = nearest;
    this.#bookAgain = bookAgain;
    this.#available = available;
  }

  /**
   * `discovery.available` (003:T137, FR-416): booking's read, with the requester's gender. 002:T233
   * (diff A G7): priced for a reader, each teacher answered completed from catalog's profile, asked
   * with the same gender and reader (`#pricedOf`).
   */
  async available(
    requester: RequesterGender,
    reader?: PricedReader,
  ): Promise<DiscoveryAvailableOutput> {
    const answer = await this.#available.of(requester);
    if (reader === undefined) return answer;
    const teachers: DiscoveryAvailableTeacher[] = [];
    // One teacher at a time: two at most (`AVAILABLE_TEACHERS_SHOWN`), each its own read.
    for (const teacher of answer.teachers) {
      teachers.push({
        ...teacher,
        ...(await this.#pricedOf(requester, teacher.teacherId, reader)),
      });
    }
    return { teachers };
  }

  /**
   * 002:T233: a teacher's tracks and lowest price per session as Explore's card answers them, read
   * from the profile (catalog's prices, never booking's): a programme's cheapest session first; else,
   * to a student who reads pounds, a fixed package's (catalog's `cheapestOf`). A teacher the profile
   * no longer admits (NOT_FOUND) answers neither; any other refusal is thrown.
   */
  async #pricedOf(
    requester: RequesterGender,
    teacherId: string,
    reader: PricedReader,
  ): Promise<Pick<DiscoveryAvailableTeacher, 'tracks' | 'lowestPerSession'>> {
    let profile: z.input<typeof discoveryTeacherOutput>;
    try {
      profile = await this.#catalog.teacher(requester, { teacherId }, reader);
    } catch (error) {
      if (error instanceof DomainError && error.code === 'NOT_FOUND') return {};
      throw error;
    }
    const cheapest = <T>(items: readonly T[], worth: (item: T) => number): T | undefined =>
      items.reduce<T | undefined>(
        (low, item) => (low === undefined || worth(item) < worth(low) ? item : low),
        undefined,
      );
    const programmes = profile.packages.flatMap((one) =>
      one.isProgramme === true && one.sessionPriceRange !== undefined ? [one] : [],
    );
    const fixed = profile.packages.flatMap((one) =>
      one.isProgramme !== true && one.perSession !== undefined ? [one] : [],
    );
    const lowestPerSession =
      cheapest(programmes, ({ priceRange }) => priceRange.lowest_piasters)?.sessionPriceRange
        ?.lowest ?? cheapest(fixed, ({ perSession_piasters }) => perSession_piasters)?.perSession;
    return {
      ...(profile.tracks === undefined ? {} : { tracks: profile.tracks }),
      ...(lowestPerSession === undefined ? {} : { lowestPerSession }),
    };
  }

  /** `discovery.browse`: catalog's page, each card with its teacher's nearest free slot when one is. */
  async browse(
    requester: RequesterGender,
    input: DiscoveryBrowseInput,
    reader: PricedReader,
  ): Promise<BrowseAnswer> {
    const page = await this.#catalog.browse(requester, input, reader);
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
   * asking student and the profile's teacher. 006:T046 (SRS DEC-127; FR-791, FR-793): per track,
   * each read once, only where a programme package of that track is shown and its own switch is on
   * (006:T033, FR-763: off, false on that track's, the pair not read then).
   */
  async teacher(
    requester: RequesterGender,
    input: DiscoveryTeacherInput,
    studentUserId: string,
    claim: CountryClaim | null = null,
  ): Promise<z.input<typeof discoveryTeacherOutput>> {
    const profile = await this.#catalog.teacher(requester, input, { userId: studentUserId, claim });
    const bookAgain = this.#bookAgain;
    if (bookAgain === undefined) return profile;
    const shown = (one: ProfilePackage): PackageTrack | null =>
      one.isProgramme === true ? one.track : null;
    const open = new Map<PackageTrack, boolean>();
    const fees = new Map<PackageTrack, MoneyAmount>();
    // One track at a time, in the order shown: two at most, each its own read transaction.
    for (const track of new Set(profile.packages.map(shown))) {
      if (track === null) continue;
      open.set(
        track,
        (await bookAgain.switchOn(track)) &&
          (await bookAgain.heldWith(studentUserId, profile.teacherId, track)),
      );
      if (open.get(track) !== true) continue;
      const fee = (await bookAgain.carriedFee?.(studentUserId, profile.teacherId, track)) ?? null;
      if (fee !== null) fees.set(track, fee);
    }
    return {
      ...profile,
      packages: profile.packages.map((one) =>
        one.isProgramme === true
          ? {
              ...one,
              bookAgainOpen: open.get(one.track) === true,
              ...(fees.has(one.track) ? { carriedFee: fees.get(one.track) } : {}),
            }
          : one,
      ),
    };
  }
}

/** The `discovery` procedures' services on the user surface (T026, T027; 003:T137 `available`). */
export type DiscoveryServices = Pick<
  DiscoveryService,
  'browse' | 'filters' | 'teacher' | 'available'
>;
