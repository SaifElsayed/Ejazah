// L6-1 (deep review 3; 003:T150): after the person's own act the phone reads again the act's own
// screens, both homes and the enrollments' lists. The server's live signal goes to the other party
// only, and a home or a list stays mounted under the page the act was made on: before this the home
// went on asking for an answer already given. One case per hook that sends such an act.
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryObserver, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import {
  useAnswerNotHeld,
  useAssessmentPostpone,
  useClaimNotHeld,
} from '../features/shared/assessment/assessment';
import { usePostpone } from '../features/shared/postponement/postponement';
import {
  useAnswerRequest,
  useRequestCancellation,
} from '../features/shared/sessions/cancellation-request';
import { useRaiseDispute } from '../features/shared/sessions/dispute';
import { useBookAgain, useBookFree } from '../features/student/booking/api';
import { useRaiseComplaint } from '../features/student/enrollments/complaint';
import { useSetCertificateName } from '../features/student/enrollments/ijazah-request';
import { useTimeRequestActions } from '../features/student/enrollments/time-requests';
import { useProgrammeActions } from '../features/student/programme/api';
import { useRemedyActions } from '../features/student/remedies/api';
import { useTeacherProgrammeActions } from '../features/teacher/programme/api';
import { useAnswerCounter } from '../features/teacher/sessions/counter-api';
import {
  useTeacherSwapSend,
  useTeacherTimeRequestActions,
} from '../features/teacher/students/time-requests';
import { apiError } from '../features/shared/__tests__/api-double';

/** Every procedure answers the same: refused while `mockRefusal` is set. */
let mockRefusal: unknown;
jest.mock('./api', () => {
  const at = (): unknown =>
    new Proxy(() => undefined, {
      get: () => at(),
      apply: async () => {
        if (mockRefusal !== undefined) throw mockRefusal;
        return { sessionIds: [] };
      },
    });
  const client = { api: at(), publicConfig: async () => ({}) };
  return { useApi: () => ({ client }) };
});
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `act-key-${String(++mockKey)}` }));

const SESSION_ID = '0193a6f0-0000-7000-8000-0000000000c1';
const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const ID = '0193a6f0-0000-7000-8000-0000000000a1';
const session = { sessionId: SESSION_ID, enrollmentId: ENROLLMENT_ID };
const time = { makeupTimeId: ID, localDate: '2026-12-26' };

/** Each hook that sends an act, and the act. */
const ACTS: readonly (readonly [string, () => () => Promise<unknown>])[] = [
  [
    'the answer to a move request',
    () => {
      const a = useAnswerRequest(session);
      return () => a.answer(ID, true);
    },
  ],
  [
    'a move request',
    () => {
      const a = useRequestCancellation(session);
      return () => a.request(undefined, 'k');
    },
  ],
  [
    'a dispute',
    () => {
      const a = useRaiseDispute(session);
      return () => a.raise('سبب');
    },
  ],
  [
    'the claim that the assessment was not held',
    () => {
      const a = useClaimNotHeld(session);
      return () => a.claim('سبب');
    },
  ],
  [
    'the answer to that claim',
    () => {
      const a = useAnswerNotHeld(session);
      return () => a.answer('agreed');
    },
  ],
  [
    'the assessment postponed',
    () => {
      const a = useAssessmentPostpone(ENROLLMENT_ID);
      return () => a.postpone('سبب', time as never);
    },
  ],
  [
    'a week postponed',
    () => {
      const a = usePostpone(ENROLLMENT_ID);
      return () => a.postpone('سبب');
    },
  ],
  [
    'a make-up time picked',
    () => {
      const a = useRemedyActions(session);
      return () => a.book(time as never, 'k');
    },
  ],
  [
    'a make-up accepted',
    () => {
      const a = useRemedyActions(session);
      return () => a.accept();
    },
  ],
  [
    'the answer to a counter-proposal',
    () => {
      const a = useAnswerCounter(session);
      return () => a(true);
    },
  ],
  [
    'a weekly time request answered',
    () => {
      const a = useTimeRequestActions(ENROLLMENT_ID);
      return () => a.accept(ID);
    },
  ],
  [
    'an offer refused',
    () => {
      const a = useProgrammeActions(ENROLLMENT_ID);
      return () => a.cancel();
    },
  ],
  [
    'the complaint',
    () => {
      const a = useRaiseComplaint(ENROLLMENT_ID);
      return () => a.raise('سبب');
    },
  ],
  [
    'the certificate name',
    () => {
      const a = useSetCertificateName();
      return () => a.set('أحمد');
    },
  ],
  [
    'a free assessment booked',
    () => {
      const a = useBookFree('recitation');
      return () => a.book({} as never);
    },
  ],
  [
    'a package booked again',
    () => {
      const a = useBookAgain();
      return () => a.book({} as never);
    },
  ],
  [
    'the teacher’s offer',
    () => {
      const a = useTeacherProgrammeActions(ENROLLMENT_ID);
      return () => a.offer({} as never);
    },
  ],
  [
    'the teacher’s swap',
    () => {
      const a = useTeacherSwapSend(ENROLLMENT_ID);
      return () => a(ID, SESSION_ID);
    },
  ],
  [
    'the teacher’s answer to a time request',
    () => {
      const a = useTeacherTimeRequestActions(ENROLLMENT_ID);
      return () => a('accept', ID);
    },
  ],
];
/** These read again only after they went through: a refusal changed nothing on the server's side. */
const ON_SUCCESS_ONLY = new Set(['a free assessment booked', 'a package booked again']);

const WATCHED = [
  ['student', 'home'],
  ['teacher', 'today'],
  ['student', 'enrollments', 'list', 'active'],
  ['teacher', 'students', 'list'],
] as const;
const ANOTHER = ['student', 'home', 'available'] as const;

let queries: QueryClient;
const stops: (() => void)[] = [];

/** The hook over a cache with the homes and the lists open, each read counted. */
async function open(hook: () => () => Promise<unknown>) {
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const reads = new Map<string, number>();
  for (const queryKey of [...WATCHED, ANOTHER]) {
    const name = queryKey.join('/');
    const observer = new QueryObserver(queries, {
      queryKey,
      queryFn: async () => {
        reads.set(name, (reads.get(name) ?? 0) + 1);
        return name;
      },
    });
    stops.push(observer.subscribe(() => undefined));
  }
  const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <QueryClientProvider client={queries}>{children}</QueryClientProvider>
  );
  const { result } = await renderHook(hook, { wrapper });
  await waitFor(() => expect(reads.size).toBe(WATCHED.length + 1));
  return {
    send: () => result.current(),
    read: (key: readonly string[]) => reads.get(key.join('/')),
  };
}

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  queries.clear();
  mockRefusal = undefined;
});

describe('after the person’s own act', () => {
  it.each(ACTS)('%s: the homes and the lists are read again', async (name, hook) => {
    const { send, read } = await open(hook);
    await act(async () => void (await send()));
    await waitFor(() => {
      for (const key of WATCHED) {
        // The certificate's name is the student's alone, and touches no list of the teacher's.
        if (name === 'the certificate name' && key[0] === 'teacher') continue;
        expect([key.join('/'), read(key)]).toEqual([key.join('/'), 2]);
      }
    });
    expect(read(ANOTHER)).toBe(1);
  });

  it.each(ACTS)('%s refused by the server: read again as well', async (name, hook) => {
    const { send, read } = await open(hook);
    mockRefusal = apiError('CONFLICT');
    await act(async () => {
      await expect(send()).rejects.toBe(mockRefusal);
    });
    expect(read(['student', 'home'])).toBe(ON_SUCCESS_ONLY.has(name) ? 1 : 2);
  });
});
