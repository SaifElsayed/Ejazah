// T022 (FR-313, FR-317, FR-318): the `teacher.slots` procedures of T019 as the screens call them.
// The slots are one query; `create` sends its call keyed (FR-106) and every save reads the slots
// again, so the week follows the server, whose `state` (free, booked, disabled) is derived there.
//
// 003:T132 (SRS DEC-111, FR-PROFILE-4 as amended): `teacher.makeupTimes` of T129 the same way. The
// times are one query; `create` is keyed; a create or a delete reads the times again, and so does a
// refusal from the server (a time booked or deleted meanwhile), never a call that did not reach it.
// A weekly slot refused `makeup_times_required` reads the times again too, so the warning follows
// the server's count.
import type {
  MakeupTimesCreateInput,
  MakeupTimesDeleteInput,
  MakeupTimesListOutput,
  SlotsCreateInput,
  SlotsListOutput,
  SlotsUpdateInput,
} from '@ijazah/contracts';
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useApi } from '../../../lib/api';
import { errorCodeOf } from '../../../lib/client';
import { makeupTimesRequired } from './makeup-times';

export const SLOTS_QUERY_KEY = ['teacher', 'slots'] as const;
export const MAKEUP_TIMES_QUERY_KEY = ['teacher', 'makeupTimes'] as const;

export function useSlots() {
  const { client } = useApi();
  return useQuery<SlotsListOutput>({
    queryKey: SLOTS_QUERY_KEY,
    queryFn: () => client.api.teacher.slots.list.query(),
  });
}

const readMakeupTimesAgain = (queries: QueryClient) =>
  queries.invalidateQueries({ queryKey: MAKEUP_TIMES_QUERY_KEY });

/** `save`'s answer; the make-up times read again where it was refused for want of them. */
async function orReadMakeupTimes(queries: QueryClient, save: Promise<unknown>): Promise<void> {
  try {
    await save;
  } catch (caught: unknown) {
    if (makeupTimesRequired(caught)) await readMakeupTimesAgain(queries);
    throw caught;
  }
}

export function useSlotActions() {
  const { client } = useApi();
  const queries = useQueryClient();
  return useMemo(
    () => ({
      /** A new slot, keyed so a retry after a lost answer is one slot. */
      async create(input: SlotsCreateInput): Promise<void> {
        await orReadMakeupTimes(queries, client.api.teacher.slots.create.mutate(input));
        await queries.invalidateQueries({ queryKey: SLOTS_QUERY_KEY });
      },
      /** A new day, start or length, or the slot disabled or enabled again. */
      async update(input: SlotsUpdateInput): Promise<void> {
        await orReadMakeupTimes(queries, client.api.teacher.slots.update.mutate(input));
        await queries.invalidateQueries({ queryKey: SLOTS_QUERY_KEY });
      },
    }),
    [client, queries],
  );
}

export function useMakeupTimes() {
  const { client } = useApi();
  return useQuery<MakeupTimesListOutput>({
    queryKey: MAKEUP_TIMES_QUERY_KEY,
    queryFn: () => client.api.teacher.makeupTimes.list.query(),
  });
}

export function useMakeupTimeActions() {
  const { client } = useApi();
  const queries = useQueryClient();
  return useMemo(() => {
    /** `call`, then the times read again; after a refusal too, never after no answer. */
    async function thenReadAgain(call: () => Promise<unknown>): Promise<void> {
      try {
        await call();
      } catch (caught: unknown) {
        if (errorCodeOf(caught) !== undefined) await readMakeupTimesAgain(queries);
        throw caught;
      }
      await readMakeupTimesAgain(queries);
    }
    return {
      /** A new make-up time, keyed so a retry after a lost answer is one time. */
      create: (input: MakeupTimesCreateInput): Promise<void> =>
        thenReadAgain(() => client.api.teacher.makeupTimes.create.mutate(input)),
      /** A kept time deleted (soft, on the server). */
      remove: (input: MakeupTimesDeleteInput): Promise<void> =>
        thenReadAgain(() => client.api.teacher.makeupTimes.delete.mutate(input)),
    };
  }, [client, queries]);
}
