// 006:T021 (FR-727; admin-surface.md `programmes.*`): `/programmes`' reads and writes over the
// client, through TanStack Query (research R-113). Each read is audited on the server
// (`programmes.listed`, `programmes.viewed`), so a page is kept a little while. Every write is keyed
// by the dialog that sends it; after a decision, a reopen or a hide of the notes (006:T049), every `programmes` query is read again,
// and the payments monitor too (a `charge_unknown` approval expires the month's order). An open
// item's extension says its hours from the settings page's own read (`settings.list`, audited
// `settings.listed`), only while an extensible item is open.
import type {
  ProgrammesDecision,
  ProgrammesNotesHiddenOutput,
  ProgrammesQueueFilter,
  ProgrammesReopenOutput,
} from '@ijazah/contracts/admin';
import { isUsdCents, type UsdCents, usdCents } from '@ijazah/money';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { useAdmin } from '../../lib/admin-context';
import type { AdminClient } from '../../lib/client';
import { HOME } from '../home/queries';
import { SETTINGS } from '../settings/queries';
import type { ExtendSetting } from './words';

type Api = AdminClient['api'];
export type ProgrammesPage = Awaited<ReturnType<Api['programmes']['queue']['query']>>;
export type ProgrammeQueueRow = ProgrammesPage['items'][number];
export type ProgrammeDetail = Awaited<ReturnType<Api['programmes']['get']['query']>>;
export type ProgrammeRequest = ProgrammeDetail['requests'][number];

export const PROGRAMMES = ['programmes'] as const;
/** The payments monitor's cache key, read again after a decision. */
const PAYMENTS = ['payments'] as const;
/** How long a read stays fresh: going back to a page does not read it again at once. */
const FRESH_MS = 30_000;

export function useProgrammesPage(filter: ProgrammesQueueFilter, cursor: string | undefined) {
  const { client } = useAdmin();
  return useQuery({
    queryKey: [...PROGRAMMES, 'queue', filter, cursor ?? null],
    queryFn: () =>
      client.api.programmes.queue.query({
        filter,
        ...(cursor === undefined ? {} : { cursor }),
      }),
    staleTime: FRESH_MS,
  });
}

export function useProgramme(enrollmentId: string) {
  const { client } = useAdmin();
  return useQuery({
    queryKey: [...PROGRAMMES, 'get', enrollmentId],
    queryFn: () => client.api.programmes.get.query({ enrollmentId }),
    staleTime: FRESH_MS,
  });
}

/** The decision on an item and the reopen of a stopped programme, each with the dialog's key. */
export function useProgrammeActions() {
  const { client } = useAdmin();
  const queries = useQueryClient();
  const reread = async <T>(write: Promise<T>): Promise<T> => {
    const answer = await write;
    void queries.invalidateQueries({ queryKey: PROGRAMMES });
    void queries.invalidateQueries({ queryKey: PAYMENTS });
    // L7-4: the side list's counts.
    void queries.invalidateQueries({ queryKey: HOME });
    return answer;
  };
  const { programmes } = client.api;
  return {
    decide: (input: {
      readonly requestId: string;
      readonly decision: ProgrammesDecision;
      readonly reason: string | undefined;
      readonly note: string | undefined;
      readonly idempotencyKey: string;
    }) =>
      reread(
        programmes.decide.mutate({
          requestId: input.requestId,
          decision: input.decision,
          ...(input.reason === undefined ? {} : { reason: input.reason }),
          ...(input.note === undefined ? {} : { note: input.note }),
          idempotencyKey: input.idempotencyKey,
        }),
      ),
    reopen: (enrollmentId: string, reason: string, idempotencyKey: string) =>
      reread<ProgrammesReopenOutput>(
        programmes.reopen.mutate({ enrollmentId, reason, idempotencyKey }),
      ),
    /** 006:T049: the pair's notes hidden from the student or shown again, on the text read. */
    moveNotes: (
      move: 'hide' | 'show',
      input: {
        readonly enrollmentId: string;
        readonly textRead: string;
        readonly reason: string;
        readonly idempotencyKey: string;
      },
    ) =>
      reread<ProgrammesNotesHiddenOutput>(
        move === 'hide' ? programmes.hideNotes.mutate(input) : programmes.showNotes.mutate(input),
      ),
  };
}

/**
 * The hours each extension gives, from the settings' current values; a setting not read (yet, or
 * at all) is absent, and the page names the setting instead of a number.
 */
export function useExtendHours(enabled: boolean): Partial<Record<ExtendSetting, number>> {
  const { client } = useAdmin();
  const read = useQuery({
    queryKey: [...SETTINGS, 'list'],
    queryFn: () => client.api.settings.list.query(),
    staleTime: FRESH_MS,
    enabled,
  });
  const hours: Partial<Record<ExtendSetting, number>> = {};
  for (const setting of read.data?.items ?? []) {
    if (
      (setting.key === 'programme_offer_hours' || setting.key === 'programme_pay_rest_hours') &&
      typeof setting.value === 'number'
    ) {
      hours[setting.key] = setting.value;
    }
  }
  return hours;
}

// 006:T031 (B-FA; FR-735 to FR-737, FR-759; admin `freeOffers.*`): the free offers' list, newest
// first, by the server's cursor (audited `free_offers.listed`), and the turn-on and turn-off, each
// keyed by its dialog; after either, the list is read again.
export type FreeOffersPage = Awaited<ReturnType<Api['freeOffers']['list']['query']>>;
export type FreeOffer = FreeOffersPage['items'][number];
export type FreeOfferTrack = FreeOffer['track'];
export type FreeOfferStart = Parameters<Api['freeOffers']['start']['mutate']>[0];
export type FreeOfferEnd = Parameters<Api['freeOffers']['end']['mutate']>[0];

const FREE_OFFERS = ['freeOffers'] as const;

export function useFreeOffersPage(cursor: string | undefined) {
  const { client } = useAdmin();
  return useQuery({
    queryKey: [...FREE_OFFERS, 'list', cursor ?? null],
    queryFn: () => client.api.freeOffers.list.query(cursor === undefined ? {} : { cursor }),
    staleTime: FRESH_MS,
  });
}

export function useFreeOfferActions() {
  const { client } = useAdmin();
  const queries = useQueryClient();
  const reread = async <T>(write: Promise<T>): Promise<T> => {
    const answer = await write;
    void queries.invalidateQueries({ queryKey: FREE_OFFERS });
    return answer;
  };
  return {
    start: (input: FreeOfferStart) => reread(client.api.freeOffers.start.mutate(input)),
    end: (input: FreeOfferEnd) => reread(client.api.freeOffers.end.mutate(input)),
  };
}

/** The numbers a track's offer runs by now: its settings, read from the settings page's own read. */
export interface FreeOfferNumbersNow {
  readonly count?: number;
  readonly everyDays?: number;
  readonly dailyCap?: number;
  /** In US dollars, as the administrator types them (DEC-148): Egypt's and the others' (DEC-204). */
  readonly egypt_usd_cents?: UsdCents;
  readonly abroad_usd_cents?: UsdCents;
}

/** Each number's setting, per track (`free_assessment_*_<track>`; the ijazah fee's key kept, §2.5). */
const NUMBER_KEYS: Readonly<Record<FreeOfferTrack, Record<keyof FreeOfferNumbersNow, string>>> = {
  recitation: {
    count: 'free_assessment_count_recitation',
    everyDays: 'free_assessment_every_days_recitation',
    dailyCap: 'free_assessment_daily_cap_recitation',
    egypt_usd_cents: 'recitation_assessment_price_egypt_usd_cents',
    abroad_usd_cents: 'recitation_assessment_price_usd_cents',
  },
  ijazah_track: {
    count: 'free_assessment_count_ijazah',
    everyDays: 'free_assessment_every_days_ijazah',
    dailyCap: 'free_assessment_daily_cap_ijazah',
    egypt_usd_cents: 'assessment_price_egypt_usd_cents',
    abroad_usd_cents: 'assessment_price_usd_cents',
  },
};

/**
 * The track's numbers in force, read while a dialog is open (`settings.list`, audited
 * `settings.listed`); a number not read is absent. `failed` when the read failed.
 */
export function useFreeOfferNumbers(
  track: FreeOfferTrack,
  enabled: boolean,
): { readonly numbers: FreeOfferNumbersNow; readonly failed: boolean } {
  const { client } = useAdmin();
  const read = useQuery({
    queryKey: [...SETTINGS, 'list'],
    queryFn: () => client.api.settings.list.query(),
    staleTime: FRESH_MS,
    enabled,
  });
  const valueOf = (key: string): number | undefined => {
    const setting = read.data?.items.find((each) => each.key === key);
    const value = setting === undefined ? undefined : (setting.value ?? setting.default);
    return typeof value === 'number' ? value : undefined;
  };
  const keys = NUMBER_KEYS[track];
  const count = valueOf(keys.count);
  const everyDays = valueOf(keys.everyDays);
  const dailyCap = valueOf(keys.dailyCap);
  const egypt = valueOf(keys.egypt_usd_cents);
  const abroad = valueOf(keys.abroad_usd_cents);
  const numbers: FreeOfferNumbersNow = {
    ...(count === undefined ? {} : { count }),
    ...(everyDays === undefined ? {} : { everyDays }),
    ...(dailyCap === undefined ? {} : { dailyCap }),
    ...(egypt !== undefined && isUsdCents(egypt) ? { egypt_usd_cents: usdCents(egypt) } : {}),
    ...(abroad !== undefined && isUsdCents(abroad) ? { abroad_usd_cents: usdCents(abroad) } : {}),
  };
  return { numbers, failed: read.isError };
}

// 006:T031 (Q-a1, Q-14 (a)): a free assessment's correction from the programme panel, keyed by its
// dialog (`freeOffers.returnAllowance`, `.countAgain`, each audited on the enrollment); after either,
// every `programmes` query is read again.
export function useFreeAllowanceActions() {
  const { client } = useAdmin();
  const queries = useQueryClient();
  const reread = async <T>(write: Promise<T>): Promise<T> => {
    const answer = await write;
    void queries.invalidateQueries({ queryKey: PROGRAMMES });
    return answer;
  };
  const { freeOffers } = client.api;
  return {
    returnAllowance: (enrollmentId: string, reason: string, idempotencyKey: string) =>
      reread(freeOffers.returnAllowance.mutate({ enrollmentId, reason, idempotencyKey })),
    countAgain: (enrollmentId: string, reason: string, idempotencyKey: string) =>
      reread(freeOffers.countAgain.mutate({ enrollmentId, reason, idempotencyKey })),
  };
}
