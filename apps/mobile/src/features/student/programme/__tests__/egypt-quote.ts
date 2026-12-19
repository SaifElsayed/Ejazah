// 006:T075 (T067's app side): the specs' Egyptian offer as the server quotes it, in pounds, the
// student's own currency: what the panel drew from the `_piasters` fields before T075, now served in
// `offer.price` (a session, the total, the fee as paid, the rest and, split by months, its months), so
// the specs written on those fields read the same amounts. Without the fee as paid, no quote.
import type { ProgrammeGetOutput, ProgrammeOffer } from '@ijazah/contracts';
import {
  money,
  piasters,
  programmeMonthAmount,
  programmeMonthCount,
  programmeSplitsByMonth,
  shareLeft,
} from '@ijazah/money';

const egp = (minor: number) => money('EGP', minor);

/** The offer quoted in pounds, its months over `weeklyTimes` where they split; as it was without a fee. */
export function quotedInPounds(
  offer: ProgrammeOffer,
  assessmentPaid: number | null | undefined,
  monthCount: number | null,
  weeklyTimes?: number,
): ProgrammeOffer {
  if (offer.price !== undefined || assessmentPaid === null || assessmentPaid === undefined) {
    return offer;
  }
  const rest_piasters = shareLeft(piasters(offer.total_piasters), [], piasters(assessmentPaid));
  const splits =
    monthCount !== null &&
    weeklyTimes !== undefined &&
    programmeSplitsByMonth(rest_piasters, offer.sessionCount, weeklyTimes);
  const count =
    weeklyTimes === undefined ? 0 : programmeMonthCount(offer.sessionCount, weeklyTimes);
  const month = (which: number) =>
    egp(programmeMonthAmount(rest_piasters, offer.sessionCount, which, weeklyTimes ?? 1));
  return {
    ...offer,
    price: {
      unit: egp(offer.sessionPrice_piasters),
      total: egp(offer.total_piasters),
      assessmentPaid: egp(assessmentPaid),
      rest: egp(rest_piasters),
      ...(splits
        ? { months: { count, month: month(1), last: month(count), total: egp(rest_piasters) } }
        : {}),
    },
  };
}

const unquoted = new WeakSet<object>();

/** A programme served as one from before the quotes: `withEgyptQuote` leaves it as it is. */
export function beforeTheQuotes<T extends object>(programme: T): T {
  unquoted.add(programme);
  return programme;
}

/** The programme with its offer quoted in pounds (`quotedInPounds`). */
export function withEgyptQuote(
  programme: ProgrammeGetOutput,
  weeklyTimes?: number,
): ProgrammeGetOutput {
  return programme.offer === null || unquoted.has(programme)
    ? programme
    : {
        ...programme,
        offer: quotedInPounds(
          programme.offer,
          programme.assessmentPaid_piasters,
          programme.monthCount,
          weeklyTimes,
        ),
      };
}

/** A mocked query, as far as `quoteServed` reads and replaces it. */
interface ServedQuery {
  getMockImplementation(): ((...args: never[]) => unknown) | undefined;
  mockImplementation(implementation: (...args: never[]) => unknown): unknown;
}

const quoting = new WeakSet<object>();

/**
 * `programme.get` mocked as the spec serves it, each answer then quoted in pounds over `weeklyTimes`
 * (`withEgyptQuote`). Called again, it leaves an implementation it already quotes.
 */
export function quoteServed(query: ServedQuery, weeklyTimes?: number): void {
  const served = query.getMockImplementation();
  if (served === undefined || quoting.has(served)) return;
  const quoted = async (...args: never[]): Promise<unknown> => {
    const answer = (await served(...args)) as ProgrammeGetOutput | undefined;
    return answer !== undefined && typeof answer === 'object' && 'offer' in answer
      ? withEgyptQuote(answer, weeklyTimes)
      : answer;
  };
  quoting.add(quoted);
  query.mockImplementation(quoted);
}
