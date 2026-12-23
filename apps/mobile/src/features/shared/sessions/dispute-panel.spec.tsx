// T042 of specs/004-sessions (FR-473, FR-474, FR-494, FR-495): the session's dispute panel, the same
// for both roles, in Arabic and English. The control only while `canRaiseDispute`, with the window's
// close in the session's zone and the viewer's; a free-text reason, nothing sent while it is blank;
// the state after raising (open by the viewer or by the other party, resolved, dismissed);
// `DISPUTE_WINDOW_CLOSED`, `DISPUTE_OPEN`, `SESSION_UNDER_REVIEW` and `NOT_DISPUTABLE` in plain
// words, a `RATE_LIMITED` one as «طلبات كثيرة…» (T065's `genericErrorKey`).
import type { MeOutput, SessionsGetOutput } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { inBothDirections, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { apiError } from '../__tests__/api-double';
import { CAIRO, DUBAI, SESSION_ID, session } from '../room/__tests__/room-api';
import { sessionQueryKey } from '../room/api';
import { DisputePanel } from './index';

/** A day after the session's end (16:45 UTC on 2026-11-11), inside its 72-hour window. */
const NOW = '2026-11-12T16:45:00.000Z';
const CLOSES = '2026-11-14T16:45:00.000Z';

const mockGet = jest.fn<(input: unknown) => Promise<SessionsGetOutput>>();
const mockRaise = jest.fn<(input: unknown) => Promise<unknown>>();
jest.mock('../../../lib/api', () => ({
  useApi: () => ({
    client: {
      api: { sessions: { get: { query: mockGet }, dispute: { raise: { mutate: mockRaise } } } },
    },
  }),
}));

let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `dispute-key-${String(++mockKey)}` }));

const localeOf = (direction: Direction) => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: Record<string, string | number>) =>
  translate(localeOf(direction), key, values);
const lineIn = (direction: Direction, instant: string, zone: string) =>
  said(direction, 'session.pre.timeIn', {
    date: formatWeekdayDate(instant, zone, localeOf(direction)),
    time: formatTime(instant, zone, localeOf(direction)),
    city: cityOf(zone, localeOf(direction)) ?? zone,
  });
const button = (direction: Direction, key: MessageKey) =>
  screen.getByRole('button', { name: said(direction, key) });

const me = { userId: '0193a6f0-0000-7000-8000-000000000002', timezone: DUBAI } as MeOutput;

/** A session done yesterday, disputable until its window closes. */
const disputable = (of: Partial<SessionsGetOutput> = {}) =>
  session({ status: 'done', canRaiseDispute: true, disputeClosesAt: CLOSES, ...of });

let queries: QueryClient;
const ui = (): ReactElement => (
  <QueryClientProvider client={queries}>
    <DisputePanel sessionId={SESSION_ID} viewer="student" />
  </QueryClientProvider>
);

function answering(read: SessionsGetOutput): void {
  mockGet.mockResolvedValue(read);
  queries.setQueryData(sessionQueryKey(SESSION_ID), read);
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date(NOW) });
  mockGet.mockReset();
  mockRaise.mockReset();
  mockKey = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

afterEach(async () => {
  await cleanup();
  queries.clear();
  jest.useRealTimers();
});

async function writeReason(direction: Direction, text: string): Promise<void> {
  await fireEvent.press(button(direction, 'session.dispute.raise'));
  await fireEvent.changeText(
    screen.getByLabelText(said(direction, 'session.dispute.form.reason')),
    text,
  );
}

describe('DisputePanel: the control (T042, FR-473)', () => {
  it('offers a dispute while canRaiseDispute, with the window’s close in both zones, and sends the reason', async () => {
    answering(disputable());
    mockRaise.mockResolvedValue({
      disputeId: '0193a6f0-0000-7000-8000-0000000000f1',
      status: 'open',
    });
    await inBothDirections(ui, async (_rendered, direction) => {
      expect(screen.getByText(said(direction, 'session.dispute.wrongResult'))).toBeTruthy();
      expect(screen.getByText(lineIn(direction, CLOSES, CAIRO))).toBeTruthy();
      expect(screen.getByText(lineIn(direction, CLOSES, DUBAI))).toBeTruthy();
      await writeReason(direction, '  انقطع الصوت  ');
      expect(screen.getByText(said(direction, 'session.dispute.form.hint'))).toBeTruthy();
      await act(async () => {
        await fireEvent.press(button(direction, 'session.dispute.form.send'));
      });
    });
    expect(mockRaise).toHaveBeenCalledWith({
      sessionId: SESSION_ID,
      reason: 'انقطع الصوت',
      idempotencyKey: 'dispute-key-1',
    });
  });

  it('offers no dispute while canRaiseDispute is false or not answered', async () => {
    for (const read of [
      disputable({ canRaiseDispute: false }),
      session({ status: 'cancelled_by_agreement' }),
    ]) {
      answering(read);
      await inBothDirections(ui, (_rendered, direction) => {
        expect(
          screen.queryByRole('button', { name: said(direction, 'session.dispute.raise') }),
        ).toBeNull();
        expect(screen.queryByText(said(direction, 'session.dispute.wrongResult'))).toBeNull();
      });
    }
  });

  it('sends nothing while the reason is blank', async () => {
    answering(disputable());
    await inBothDirections(ui, async (_rendered, direction) => {
      await writeReason(direction, '   ');
      const send = button(direction, 'session.dispute.form.send');
      expect(send.props.accessibilityState?.disabled).toBe(true);
      await fireEvent.press(send);
    });
    expect(mockRaise).not.toHaveBeenCalled();
  });

  it('says each refusal in plain words', async () => {
    answering(disputable());
    const refusals = [
      ['DISPUTE_WINDOW_CLOSED', 'session.dispute.refused.windowClosed'],
      ['DISPUTE_OPEN', 'session.dispute.refused.open'],
      ['SESSION_UNDER_REVIEW', 'session.dispute.refused.underReview'],
      ['NOT_DISPUTABLE', 'session.dispute.refused.notDisputable'],
      ['RATE_LIMITED', 'common.state.rateLimited'],
    ] as const;
    await inBothDirections(ui, async (_rendered, direction) => {
      await writeReason(direction, 'انقطع الصوت');
      for (const [code, key] of refusals) {
        mockRaise.mockRejectedValueOnce(apiError(code));
        await act(async () => {
          await fireEvent.press(button(direction, 'session.dispute.form.send'));
        });
        expect(await screen.findByText(said(direction, key))).toBeTruthy();
      }
    });
  });
});

describe('DisputePanel: the state after raising (T042, FR-474, FR-495)', () => {
  it('says the dispute’s state: open by the viewer or the other party, resolved, dismissed', async () => {
    const states = [
      [{ status: 'open', raisedByMe: true }, 'session.dispute.state.openMine'],
      [{ status: 'open', raisedByMe: false }, 'session.dispute.state.openTheirs'],
      [{ status: 'resolved', raisedByMe: true }, 'session.dispute.state.resolved'],
      [{ status: 'dismissed', raisedByMe: false }, 'session.dispute.state.dismissed'],
    ] as const;
    for (const [dispute, key] of states) {
      answering(
        disputable({
          status: dispute.status === 'open' ? 'disputed' : 'done',
          canRaiseDispute: false,
          dispute: { ...dispute, closesAt: CLOSES },
        }),
      );
      await inBothDirections(ui, (_rendered, direction) => {
        expect(
          screen.getByText(said(direction, key, { viewer: 'student', gender: 'male' })),
        ).toBeTruthy();
      });
    }
  });

  // PR #185 r1, m22: who disputed is named by the role and the gender; two people of one gender.
  it('names who disputed as the other party is to the reader', async () => {
    answering(
      disputable({
        status: 'disputed',
        canRaiseDispute: false,
        dispute: { status: 'open', raisedByMe: false, closesAt: CLOSES },
      }),
    );
    for (const [viewer, gender, who] of [
      ['teacher', 'male', 'اعترض الطالب'],
      ['teacher', 'female', 'اعترضت الطالبة'],
      ['student', 'male', 'اعترض الشيخ'],
      ['student', 'female', 'اعترضت المعلمة'],
    ] as const) {
      queries.setQueryData(ME_QUERY_KEY, { ...me, gender });
      await renderIn(
        'rtl',
        <QueryClientProvider client={queries}>
          <DisputePanel sessionId={SESSION_ID} viewer={viewer} />
        </QueryClientProvider>,
      );
      expect(screen.getByText(new RegExp(`^${who} على نتيجة هذه الحلقة`, 'u'))).toBeTruthy();
      await cleanup();
    }
  });
});

// R3 004:T095 (SRS DEC-146; FR-476, FR-495 as amended; the owner's Q-E2 (a)): once closed, the
// raiser reads whether the dispute was accepted, and both parties read «ملاحظة الإدارة: …».
describe('DisputePanel: the ruling and the administration’s note (R3 T095)', () => {
  const NOTE = 'راجعت الإدارة سجل الحلقة';
  const ruled = (dispute: NonNullable<SessionsGetOutput['dispute']>) =>
    disputable({ canRaiseDispute: false, dispute });

  it('tells the raiser an accepted or a not accepted dispute, with the note', async () => {
    for (const [outcome, key] of [
      ['accepted', 'session.dispute.ruled.accepted'],
      ['not_accepted', 'session.dispute.ruled.notAccepted'],
    ] as const) {
      answering(
        ruled({ status: 'resolved', raisedByMe: true, closesAt: CLOSES, outcome, note: NOTE }),
      );
      await inBothDirections(ui, (_rendered, direction) => {
        expect(screen.getByText(said(direction, key))).toBeTruthy();
        expect(screen.getByText(said(direction, 'session.dispute.noteTitle'))).toBeTruthy();
        expect(screen.getByText(NOTE)).toBeTruthy();
        expect(screen.queryByText(said(direction, 'session.dispute.state.resolved'))).toBeNull();
      });
    }
    expect(said('rtl', 'session.dispute.state.accepted')).toBe('قُبل اعتراضك');
    expect(said('rtl', 'session.dispute.state.notAccepted')).toBe('لم يُقبل اعتراضك');
  });

  it('gives the other party the closed state and the same note, never «your dispute»', async () => {
    answering(
      ruled({
        status: 'resolved',
        raisedByMe: false,
        closesAt: CLOSES,
        outcome: 'accepted',
        note: NOTE,
      }),
    );
    await inBothDirections(ui, (_rendered, direction) => {
      expect(screen.getByText(said(direction, 'session.dispute.state.resolved'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'session.dispute.noteTitle'))).toBeTruthy();
      expect(screen.getByText(NOTE)).toBeTruthy();
      expect(screen.queryByText(said(direction, 'session.dispute.ruled.accepted'))).toBeNull();
    });
  });

  it('shows no note while the server serves none', async () => {
    answering(
      disputable({
        status: 'disputed',
        canRaiseDispute: false,
        dispute: { status: 'open', raisedByMe: true, closesAt: CLOSES },
      }),
    );
    await inBothDirections(ui, (_rendered, direction) => {
      expect(screen.getByText(said(direction, 'session.dispute.state.openMine'))).toBeTruthy();
      expect(screen.queryByText(/ملاحظة الإدارة|administration's note/)).toBeNull();
    });
  });
});

// 002:T239: a ruling is a sentence of its own, the badge's words staying on the past page's card.
// The owner's E9 (ج) of 2026-12-14: a ruling on a party's standing (`party_*`) is served with its note
// and no outcome, so the raiser reads the closed state and the note, never «قُبل» or «لم يُقبل».
describe('DisputePanel: a ruling on a party’s standing (R3 T095, E9 (ج))', () => {
  it('tells the raiser the closed state and the note, and neither accepted nor not accepted', async () => {
    const NOTE = 'أوقفت الإدارة حساب الطرف الآخر';
    answering(
      disputable({
        canRaiseDispute: false,
        dispute: { status: 'resolved', raisedByMe: true, closesAt: CLOSES, note: NOTE },
      }),
    );
    await inBothDirections(ui, (_rendered, direction) => {
      expect(screen.getByText(said(direction, 'session.dispute.state.resolved'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'session.dispute.noteTitle'))).toBeTruthy();
      expect(screen.getByText(NOTE)).toBeTruthy();
      expect(screen.queryByText(said(direction, 'session.dispute.ruled.accepted'))).toBeNull();
      expect(screen.queryByText(said(direction, 'session.dispute.ruled.notAccepted'))).toBeNull();
    });
  });
});
