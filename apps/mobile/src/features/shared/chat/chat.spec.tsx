// T045 of specs/004-sessions (FR-427, FR-488 to FR-492; contracts/app-surface.md, `chat` and `live`;
// research R-324): the chat both roles open, in both languages. Its pages, newest first, the older
// ones on the person's ask; a text sent (`chat.send`, a fresh key per send, the same key on its
// retry); a file of any type attached (T087: «الكاميرا» or «الملفات», its size compared with
// `uploadMaxBytes` before it is read; `POST /uploads/chat`, the server deciding its type by content;
// no clip while `chatAttachments` is off); a document opened through its signed link; read-only once the enrollment has ended
// (FR-488). `CHAT_CLOSED`, `ATTACHMENT_REFUSED` and `RATE_LIMITED` in plain words, every other
// failure the generic words (`genericErrorKey`). 002:T242 (frames st100 to st108; the owner's round 1,
// 11 and 12): the header's avatar, name and «{track} · n حلقات»; a day's label once, the time alone
// under a message; a file's tile and size; the clip's small menu; a message or a file that did not go
// kept in the thread and sent again once by a press, under its own key. A purged message keeps its side and its time, never its body (FR-492). Each
// `chat` event of the live channel is merged into the open chat's first page by `messageId`, a
// message already there not added twice, one out of order placed by its time; a (re)start of the
// channel reads the first page again, and a signal of the enrollment does not.
// R3 T094 (SRS DEC-137, FR-SESS-22; FR-518): «حظر» while the chat is open and a new block can be made
// (`blockEnabled`), its confirmation sheet, `chat.block`; the blocker's line with
// «إلغاء الحظر» in place of the composer, `chat.unblock`; the blocked party's neutral line, never told
// of the block; a send refused `chat_blocked` in those neutral words, the first page read again.
// R3 T094, the owner's point 3 (2026-12-14): «حظر» and «إبلاغ» are no longer header buttons; the
// header's vertical three dots «خيارات المحادثة» (`chat.a11y.options`) open a menu of «حظر» and
// «إبلاغ», «إبلاغ» alone while the switch is off; each item opens its flow as before.
import type {
  ChatListOutput,
  ChatMessage,
  EnrollmentStatus,
  PublicConfig,
} from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { TestInstance } from 'test-renderer';

import { renderIn, styleOf } from '../../../design/primitives/__tests__/harness';
import type { IconName } from '../../../design/icons';
import { Icon } from '../../../design/primitives';
import { tokens } from '../../../design/tokens';
import { type Locale, type MessageKey, type MessageValues, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import type { Direction } from '../../../lib/direction';
import { formatNumber, formatTime, formatWeekdayDate } from '../../../lib/formatters';
import { CameraRefused } from '../../../lib/files';
import { handChatEvent, Rereads } from '../../../lib/live-channel';
import { apiError, CHECKOUT_POLLING, fakeApi, type Procedure } from '../__tests__/api-double';
import type { ReportTarget } from '../reports';
import { type ChatAbout, ChatScreen } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockBack = jest.fn();
jest.mock('expo-router', () => ({ router: { back: () => mockBack() } }));

const mockOpenBrowser = jest.fn(async (_url: string) => ({ type: 'opened' }));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (url: string) => mockOpenBrowser(url),
}));

const mockPick = jest.fn<(source: string) => Promise<unknown>>();
jest.mock('./pick', () => ({ pickChatFile: (source: string) => mockPick(source) }));

let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `chat-key-${String(++mockKey)}` }));

const ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e1';
const OTHER_ENROLLMENT_ID = '0193a6f0-0000-7000-8000-0000000000e2';
const ZONE = 'Asia/Riyadh';
const TEACHER = 'الشيخ أحمد المصري';
const ABOUT: ChatAbout = { avatarName: 'أحمد المصري', track: 'recitation', sessionCount: 8 };
const me = { userId: '0193a6f0-0000-7000-8000-000000000002', timezone: ZONE };

const id = (n: number) => `0193a6f0-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const at = (hour: number) => `2026-11-12T${String(hour).padStart(2, '0')}:00:00.000Z`;

function message(n: number, of: Partial<ChatMessage> = {}): ChatMessage {
  return { messageId: id(n), mine: false, body: `رسالة ${n}`, sentAt: at(n), purged: false, ...of };
}

const page = (messages: ChatMessage[], nextCursor?: string): ChatListOutput =>
  nextCursor === undefined ? { messages } : { messages, nextCursor };

const localeOf = (direction: Direction): Locale => (direction === 'rtl' ? 'ar' : 'en');
const said = (direction: Direction, key: MessageKey, values?: MessageValues) =>
  translate(localeOf(direction), key, values);
const timeText = (direction: Direction, instant: string) =>
  formatTime(instant, ZONE, localeOf(direction));
const dayText = (direction: Direction, instant: string) =>
  formatWeekdayDate(instant, ZONE, localeOf(direction));

/** The chat's procedures, added beside the double's (T037, T038). */
function chatProcedures() {
  const chat = {
    list: { query: jest.fn(async () => page([])) as Procedure },
    send: { mutate: jest.fn(async () => undefined) as Procedure },
    attachmentLink: { query: jest.fn(async () => undefined) as Procedure },
    // R3 T094.
    block: { mutate: jest.fn(async () => ({ blockedByMe: true })) as Procedure },
    unblock: { mutate: jest.fn(async () => ({ blockedByMe: false })) as Procedure },
  };
  const uploadChatDocument = jest.fn(
    async (_enrollmentId: string, _filename: string, _file: { uri: string }, _key?: string) =>
      ({
        messageId: id(50),
        attachment: { filename: 'x', mime: 'text/plain' },
        sentAt: at(20),
      }) as unknown,
  );
  Object.assign(mockApi.api, { chat });
  Object.assign(mockApi.value.client, { uploadChatDocument });
  return { ...chat, uploadChatDocument };
}

let chat = chatProcedures();
let queries: QueryClient;

beforeEach(() => {
  mockApi = fakeApi();
  chat = chatProcedures();
  mockBack.mockReset();
  mockOpenBrowser.mockClear();
  mockPick.mockReset();
  mockKey = 0;
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, me);
});

function ui(
  status: EnrollmentStatus = 'confirmed',
  enrollmentId = ENROLLMENT_ID,
  report?: ReportTarget,
) {
  return (
    <QueryClientProvider client={queries}>
      <ChatScreen
        enrollmentId={enrollmentId}
        counterpart={TEACHER}
        about={ABOUT}
        status={status}
        failed={false}
        error={undefined}
        onRetry={() => undefined}
        {...(report === undefined ? {} : { report })}
      />
    </QueryClientProvider>
  );
}

/** Runs `check` on a fresh render in each language, the cache and the mocks fresh each time. */
async function inEach(
  check: (direction: Direction) => Promise<void>,
  arrange: () => void = () => undefined,
) {
  for (const direction of ['rtl', 'ltr'] as const) {
    mockApi = fakeApi();
    chat = chatProcedures();
    mockKey = 0;
    mockPick.mockReset();
    mockOpenBrowser.mockClear();
    queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queries.setQueryData(ME_QUERY_KEY, me);
    arrange();
    await check(direction);
    await cleanup();
    queries.clear();
  }
}

/** The side a message is drawn on: the bubble's alignment along the reading direction. */
function sideOf(node: TestInstance): 'mine' | 'theirs' {
  let current: TestInstance | null = node;
  while (current !== null) {
    const align = styleOf(current)['alignSelf'];
    if (align === 'flex-end') return 'mine';
    if (align === 'flex-start') return 'theirs';
    current = current.parent;
  }
  throw new Error('no bubble around the message');
}

const bodies = () => screen.queryAllByText(/^رسالة \d+$/).map((node) => node.props.children);

describe('the chat’s pages (T045, FR-491)', () => {
  it('draws the first page, each message on its side with its time in the viewer’s zone', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        const theirs = await screen.findByText('رسالة 11');
        expect(sideOf(theirs)).toBe('theirs');
        expect(sideOf(screen.getByText('رسالة 12'))).toBe('mine');
        expect(screen.getByText(timeText(direction, at(11)))).toBeTruthy();
        // 002:T242: the header is the person, not the word «المحادثة».
        expect(screen.queryByText(said(direction, 'chat.thread.title'))).toBeNull();
        expect(screen.getByText(TEACHER)).toBeTruthy();
        const subject = said(direction, 'common.track.recitation');
        expect(
          screen.getByText(said(direction, 'chat.subtitle', { subject, sessions: 8 })),
        ).toBeTruthy();
        expect(screen.getByText('أ')).toBeTruthy();
        expect(chat.list.query.mock.calls).toEqual([[{ enrollmentId: ENROLLMENT_ID }]]);
        expect(screen.queryByText(said(direction, 'chat.thread.older'))).toBeNull();
      },
      () => chat.list.query.mockResolvedValue(page([message(12, { mine: true }), message(11)])),
    );
  });

  // 002:T242 (G12): the zone is Riyadh's, so 21:30 UTC is the next day's.
  it('labels each day once, by the viewer’s zone', async () => {
    const [monday, late] = ['2026-11-09T09:00:00.000Z', '2026-11-09T21:30:00.000Z'];
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 13');
        expect(screen.getAllByText(dayText(direction, monday))).toHaveLength(1);
        expect(screen.getAllByText(dayText(direction, late))).toHaveLength(1);
        expect(screen.getByText(timeText(direction, late))).toBeTruthy();
      },
      () =>
        chat.list.query.mockResolvedValue(
          page([
            message(13, { sentAt: '2026-11-10T08:00:00.000Z' }),
            message(12, { sentAt: late }),
            message(11, { sentAt: monday }),
          ]),
        ),
    );
  });

  // 002:T242 (the owner's round 1, 11): the end is the left in Arabic and the right in English.
  it('draws the person’s own at the end in both languages, in the primary colour', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        const mine = await screen.findByText('رسالة 12');
        const theirs = screen.getByText('رسالة 11');
        expect([sideOf(mine), sideOf(theirs)]).toEqual(['mine', 'theirs']);
        expect(styleOf(mine)['color']).toBe(tokens.color.light['on-primary']);
        expect(styleOf(theirs)['color']).toBe(tokens.color.light.text);
      },
      () => chat.list.query.mockResolvedValue(page([message(12, { mine: true }), message(11)])),
    );
  });

  it('reads the older pages on the person’s ask, by the cursor the last page answered', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 12');
        expect(chat.list.query).toHaveBeenCalledTimes(1);
        await fireEvent.press(screen.getByText(said(direction, 'chat.thread.older')));
        expect(await screen.findByText('رسالة 10')).toBeTruthy();
        expect(chat.list.query.mock.calls[1]).toEqual([
          { enrollmentId: ENROLLMENT_ID, cursor: id(11) },
        ]);
        await fireEvent.press(screen.getByText(said(direction, 'chat.thread.older')));
        expect(await screen.findByText('رسالة 9')).toBeTruthy();
        expect(chat.list.query.mock.calls[2]).toEqual([
          { enrollmentId: ENROLLMENT_ID, cursor: id(10) },
        ]);
        expect(bodies()).toEqual(['رسالة 12', 'رسالة 11', 'رسالة 10', 'رسالة 9']);
        expect(screen.queryByText(said(direction, 'chat.thread.older'))).toBeNull();
      },
      () =>
        chat.list.query
          .mockResolvedValueOnce(page([message(12), message(11)], id(11)))
          .mockResolvedValueOnce(page([message(10)], id(10)))
          .mockResolvedValueOnce(page([message(9)])),
    );
  });

  it('says a failed read in plain words, RATE_LIMITED as «طلبات كثيرة…», and reads again on retry', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        expect(
          await screen.findByText(said(direction, 'common.state.rateLimitedIn', { count: 2 })),
        ).toBeTruthy();
        await fireEvent.press(screen.getByText(said(direction, 'common.action.retry')));
        expect(await screen.findByText('رسالة 11')).toBeTruthy();
      },
      () =>
        chat.list.query
          .mockRejectedValueOnce(
            apiError('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '90' }]),
          )
          .mockResolvedValue(page([message(11)])),
    );
  });

  it('says an empty chat has no messages yet, and whom to write to while it is open', async () => {
    await inEach(async (direction) => {
      await renderIn(direction, ui());
      expect(await screen.findByText(said(direction, 'chat.empty.title'))).toBeTruthy();
      expect(screen.getByText(said(direction, 'chat.empty.text', { name: TEACHER }))).toBeTruthy();
    });
  });

  it('draws a purged message on its side with its time, and never a body or a document', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        const purged = await screen.findByText(said(direction, 'chat.thread.purged'));
        expect(sideOf(purged)).toBe('mine');
        expect(screen.getByText(timeText(direction, at(11)))).toBeTruthy();
        expect(bodies()).toEqual([]);
        expect(screen.queryByLabelText(said(direction, 'chat.thread.openFile'))).toBeNull();
      },
      () =>
        chat.list.query.mockResolvedValue(
          page([{ messageId: id(11), mine: true, sentAt: at(11), purged: true }]),
        ),
    );
  });
});

describe('a text sent (T045, FR-488, FR-491)', () => {
  const field = (direction: Direction) => screen.getByLabelText(said(direction, 'chat.message'));
  const sendButton = (direction: Direction) =>
    screen.getByRole('button', { name: said(direction, 'chat.a11y.send') });
  const send = (direction: Direction) => fireEvent.press(sendButton(direction));

  // R2 T211 (the owner's «موافق» on the second review, 2026-12-13; frame «المحادثة»): the send is the
  // frame's round button, the arrow-up drawing named «إرسال» with no word shown, idle while the field
  // is empty and while a text is on its way.
  it('sends from the arrow-up button named «إرسال», idle while empty and while sending', async () => {
    const arrow = await drawingOf('arrow-up');
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        expect(timesDrawn(arrow)).toBe(1);
        expect(screen.queryByText(said(direction, 'common.action.send'))).toBeNull();
        expect(sendButton(direction).props.accessibilityState).toMatchObject({ disabled: true });
        await fireEvent.changeText(field(direction), 'السلام عليكم');
        expect(sendButton(direction).props.accessibilityState).toMatchObject({ disabled: false });
        await send(direction);
        await waitFor(() =>
          expect(sendButton(direction).props.accessibilityState).toMatchObject({ disabled: true }),
        );
        expect(chat.send.mutate).toHaveBeenCalledTimes(1);
      },
      () => {
        chat.list.query.mockResolvedValue(page([message(11)]));
        chat.send.mutate.mockReturnValue(new Promise(() => undefined));
      },
    );
  });

  // 002:T242 (st100): one rounded pill, the send at its start and the clip at its end.
  it('holds the send, the field and the clip in one pill, in the frame’s order', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        const pill = screen.getByTestId('chat-composer');
        expect(styleOf(pill)).toMatchObject({
          flexDirection: 'row',
          backgroundColor: tokens.color.light['surface-raised'],
        });
        expect(styleOf(field(direction))['borderWidth']).toBe(0);
        // T267: the smaller circles reach the touch size.
        for (const name of ['chat.a11y.send', 'chat.thread.attach'] as const) {
          const button = screen.getByLabelText(said(direction, name));
          expect(Number(styleOf(button)['width']) + 2 * Number(button.props['hitSlop'])).toBe(
            tokens.size.touch,
          );
        }
        const names = (node: TestInstance): string[] =>
          node.children.flatMap((child) =>
            typeof child === 'string'
              ? []
              : [
                  ...(typeof child.props['accessibilityLabel'] === 'string'
                    ? [child.props['accessibilityLabel']]
                    : []),
                  ...names(child),
                ],
          );
        expect(names(pill)).toEqual([
          said(direction, 'chat.a11y.send'),
          said(direction, 'chat.message'),
          said(direction, 'chat.thread.attach'),
        ]);
      },
      () => chat.list.query.mockResolvedValue(page([message(11)])),
    );
  });

  it('sends the text with a fresh key, empties the field and draws the message once', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await fireEvent.changeText(field(direction), '  السلام عليكم  ');
        await send(direction);
        expect(await screen.findByText('السلام عليكم')).toBeTruthy();
        expect(chat.send.mutate.mock.calls).toEqual([
          [{ enrollmentId: ENROLLMENT_ID, body: 'السلام عليكم', idempotencyKey: 'chat-key-1' }],
        ]);
        expect(field(direction).props.value).toBe('');
        expect(sideOf(screen.getByText('السلام عليكم'))).toBe('mine');
        // The sender's own copy of the live event changes nothing.
        await act(async () => {
          handChatEvent({
            type: 'chat',
            enrollmentId: ENROLLMENT_ID,
            message: {
              messageId: id(20),
              mine: true,
              body: 'السلام عليكم',
              sentAt: at(20),
              purged: false,
            },
          });
        });
        await fireEvent.changeText(field(direction), 'وعليكم السلام');
        await send(direction);
        // Drawn once the next message is: the copy had its chance to be drawn before it.
        expect(await screen.findByText('وعليكم السلام')).toBeTruthy();
        expect(screen.getAllByText('السلام عليكم')).toHaveLength(1);
        expect(chat.send.mutate.mock.calls[1]?.[0]).toMatchObject({ idempotencyKey: 'chat-key-2' });
      },
      () => {
        chat.list.query.mockResolvedValue(page([message(11)]));
        chat.send.mutate
          .mockResolvedValueOnce({
            messageId: id(20),
            mine: true,
            body: 'السلام عليكم',
            sentAt: at(20),
            purged: false,
          })
          .mockResolvedValueOnce({
            messageId: id(21),
            mine: true,
            body: 'وعليكم السلام',
            sentAt: at(21),
            purged: false,
          });
      },
    );
  });

  // 002:T242 (st102; the owner's round 1, 12): in place of «no retry» (2026-11-12, Q4).
  const retryLine = (direction: Direction) =>
    screen.queryByText(said(direction, 'chat.thread.retryUnsent'));

  it('keeps a message that did not go in the thread, and sends it again once by a press, on its own key', async () => {
    const body = 'متى الحلقة القادمة؟';
    await inEach(
      async (direction) => {
        const view = await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await fireEvent.changeText(field(direction), body);
        await send(direction);
        await waitFor(() => expect(retryLine(direction)).not.toBeNull());
        expect(sideOf(screen.getByText(body))).toBe('mine');
        expect(field(direction).props.value).toBe('');
        // The line says it: no banner beside it.
        expect(screen.queryByText(said(direction, 'common.state.actionError'))).toBeNull();
        // It outlasts the screen while the app is open.
        await view.unmount();
        await renderIn(direction, ui());
        await waitFor(() => expect(retryLine(direction)).not.toBeNull());
        let answer: (sent: ChatMessage) => void = () => undefined;
        chat.send.mutate.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
        // Two presses before the line is drawn again: one resend.
        let pressed = retryLine(direction);
        while (pressed !== null && pressed.props['onClick'] === undefined) pressed = pressed.parent;
        const press = pressed?.props['onClick'] as (event: object) => void;
        await act(async () => {
          press({});
          press({});
        });
        expect(chat.send.mutate).toHaveBeenCalledTimes(2);
        await waitFor(() => expect(retryLine(direction)).toBeNull());
        // The lost first answer's own event, then the resend's: the same message.
        const sent = message(20, { mine: true, body });
        await act(async () => {
          handChatEvent({ type: 'chat', enrollmentId: ENROLLMENT_ID, message: sent });
          answer(sent);
        });
        expect(await screen.findByText(timeText(direction, at(20)))).toBeTruthy();
        await waitFor(() => expect(screen.getAllByText(body)).toHaveLength(1));
        expect(retryLine(direction)).toBeNull();
        expect(
          chat.send.mutate.mock.calls.map(
            ([input]) => (input as { idempotencyKey: string }).idempotencyKey,
          ),
        ).toEqual(['chat-key-1', 'chat-key-1']);
      },
      () => {
        chat.list.query.mockResolvedValue(page([message(11)]));
        chat.send.mutate.mockRejectedValueOnce(new TypeError('Network request failed'));
      },
    );
  });

  it('keeps it when the resend fails too, saying a wait, and nothing of it after a sign-out', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await fireEvent.changeText(field(direction), 'هل نبدأ؟');
        await send(direction);
        await waitFor(() => expect(retryLine(direction)).not.toBeNull());
        await fireEvent.press(retryLine(direction) as TestInstance);
        expect(
          await screen.findByText(said(direction, 'common.state.rateLimitedIn', { count: 1 })),
        ).toBeTruthy();
        expect(retryLine(direction)).not.toBeNull();
        expect(chat.send.mutate).toHaveBeenCalledTimes(2);
        await cleanup();
        queries.clear();
        queries.setQueryData(ME_QUERY_KEY, me);
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        expect(screen.queryByText('هل نبدأ؟')).toBeNull();
      },
      () => {
        chat.list.query.mockResolvedValue(page([message(11)]));
        chat.send.mutate
          .mockRejectedValueOnce(new TypeError('Network request failed'))
          .mockRejectedValueOnce(
            apiError('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '30' }]),
          );
      },
    );
  });

  it('leaves nothing of a message whose failure comes after a sign-out', async () => {
    chat.list.query.mockResolvedValue(page([message(11)]));
    let fail: (error: unknown) => void = () => undefined;
    chat.send.mutate.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    await renderIn('rtl', ui());
    await screen.findByText('رسالة 11');
    await fireEvent.changeText(field('rtl'), 'هل نبدأ؟');
    await send('rtl');
    await cleanup();
    queries.clear();
    await act(async () => fail(new TypeError('Network request failed')));
    expect(queries.getQueryCache().findAll({ queryKey: ['chat', 'unsent'] })).toEqual([]);
  });

  it('offers no resend once the chat takes no message, and still says it did not go', async () => {
    await inEach(
      async (direction) => {
        const view = await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await fireEvent.changeText(field(direction), 'هل نبدأ؟');
        await send(direction);
        await waitFor(() => expect(retryLine(direction)).not.toBeNull());
        await view.unmount();
        await renderIn(direction, ui('completed'));
        expect(await screen.findByText(said(direction, 'chat.notSent'))).toBeTruthy();
        expect(retryLine(direction)).toBeNull();
      },
      () => {
        chat.list.query.mockResolvedValue(page([message(11)]));
        chat.send.mutate.mockRejectedValueOnce(new TypeError('Network request failed'));
      },
    );
  });

  // RATE_LIMITED reads nothing again (PR #136, Saif r1's Minor 2): only CHAT_CLOSED closes the chat.
  it.each([
    ['CHAT_CLOSED', 'chat.thread.closed', 2],
    ['RATE_LIMITED', 'common.state.rateLimited', 1],
  ] as const)(
    'says %s in plain words; only CHAT_CLOSED reads the enrollment’s screens again',
    async (code, key, readsAfter) => {
      await inEach(
        async (direction) => {
          const enrollmentKey = ['student', 'enrollments', 'get', ENROLLMENT_ID];
          const reads = jest.fn(async () => 'read');
          const observer = new QueryObserver(queries, { queryKey: enrollmentKey, queryFn: reads });
          const stop = observer.subscribe(() => undefined);
          await renderIn(direction, ui());
          await screen.findByText('رسالة 11');
          await waitFor(() => expect(reads).toHaveBeenCalledTimes(1));
          await fireEvent.changeText(field(direction), 'هل نبدأ؟');
          await send(direction);
          expect(await screen.findByText(said(direction, key))).toBeTruthy();
          await act(async () => undefined);
          await waitFor(() => expect(reads).toHaveBeenCalledTimes(readsAfter));
          // 002:T242: what the closed chat refused stays typed; what may still go is the thread's.
          const closed = code === 'CHAT_CLOSED';
          expect(field(direction).props.value).toBe(closed ? 'هل نبدأ؟' : '');
          expect(retryLine(direction) === null).toBe(closed);
          stop();
        },
        () => {
          chat.list.query.mockResolvedValue(page([message(11)]));
          chat.send.mutate.mockRejectedValue(apiError(code));
        },
      );
    },
  );
});

describe('a file attached and opened (T045, T087; FR-489, FR-490)', () => {
  const LIMIT = 1_000;
  const NOTES = { uri: 'file:///cache/notes.docx', name: 'ملاحظات الحفظ.docx', sizeBytes: LIMIT };

  /** `platform.publicConfig` with the upload limit, and what else a case names. */
  const configured = (also: Partial<PublicConfig> = { uploadMaxBytes: LIMIT }) =>
    mockApi.value.client.publicConfig.mockResolvedValue({
      supportEmail: 'support@ijazah.test',
      termsVersion: '2026-10',
      checkout: CHECKOUT_POLLING,
      teacherSharePercent: 70,
      paymentMode: 'test',
      programmeEnabled: false,
      ...also,
    });
  const clip = (direction: Direction) =>
    screen.queryByLabelText(said(direction, 'chat.thread.attach'));
  const option = (direction: Direction, source: 'camera' | 'files') =>
    screen.queryByText(said(direction, `chat.thread.${source}`));
  const attach = async (direction: Direction, source: 'camera' | 'files' = 'files') => {
    await fireEvent.press(screen.getByLabelText(said(direction, 'chat.thread.attach')));
    await fireEvent.press(screen.getByText(said(direction, `chat.thread.${source}`)));
  };

  it('opens the small menu, «الكاميرا» and «الملفات», and picks nothing until one is chosen', async () => {
    const camera = await drawingOf('camera');
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        expect(option(direction, 'camera')).toBeNull();
        await fireEvent.press(screen.getByLabelText(said(direction, 'chat.thread.attach')));
        expect(option(direction, 'camera')).toBeTruthy();
        expect(option(direction, 'files')).toBeTruthy();
        expect(
          screen.getAllByRole('menuitem').map((item) => item.props.accessibilityLabel as string),
        ).toEqual([said(direction, 'chat.thread.camera'), said(direction, 'chat.thread.files')]);
        expect(timesDrawn(camera)).toBe(1);
        expect(mockPick).not.toHaveBeenCalled();
      },
      () => {
        chat.list.query.mockResolvedValue(page([message(11)]));
      },
    );
  });

  it.each([
    ['files', NOTES, 'application/octet-stream', 'chat.thread.file'],
    [
      'camera',
      { uri: 'file:///cache/1.jpeg', name: 'photo.jpg', sizeBytes: 10 },
      'image/jpeg',
      'chat.thread.image',
    ],
  ] as const)(
    'sends what was picked from «%s» under its name and draws it as the person’s message',
    async (source, picked, mime, kind) => {
      await inEach(
        async (direction) => {
          await renderIn(direction, ui());
          await screen.findByText('رسالة 11');
          await attach(direction, source);
          expect(await screen.findByText(picked.name)).toBeTruthy();
          expect(mockPick.mock.calls).toEqual([[source]]);
          expect(option(direction, 'camera')).toBeNull();
          expect(chat.uploadChatDocument.mock.calls).toEqual([
            [ENROLLMENT_ID, picked.name, picked, 'chat-key-1'],
          ]);
          expect(screen.getByText(said(direction, kind))).toBeTruthy();
          expect(sideOf(screen.getByText(picked.name))).toBe('mine');
        },
        () => {
          configured();
          chat.list.query.mockResolvedValue(page([message(11)]));
          mockPick.mockResolvedValue(picked);
          chat.uploadChatDocument.mockResolvedValue({
            messageId: id(30),
            attachment: { filename: picked.name, mime },
            sentAt: at(22),
          });
        },
      );
    },
  );

  it.each([
    ['application/pdf', 'chat.pdf'],
    ['image/jpeg', 'chat.thread.image'],
    ['image/png', 'chat.thread.image'],
    ['text/plain', 'chat.thread.file'],
    ['application/octet-stream', 'chat.thread.file'],
  ] as const)('names a file of %s in its row', async (mime, key) => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        expect(await screen.findByText('x.bin')).toBeTruthy();
        expect(screen.getByText(said(direction, key))).toBeTruthy();
      },
      () => {
        chat.list.query.mockResolvedValue(
          page([message(11, { body: undefined, attachment: { filename: 'x.bin', mime } })]),
        );
      },
    );
  });

  it('sends nothing when the person closes the picker', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await attach(direction);
        await waitFor(() => expect(mockPick).toHaveBeenCalledTimes(1));
        expect(chat.uploadChatDocument).not.toHaveBeenCalled();
      },
      () => {
        chat.list.query.mockResolvedValue(page([message(11)]));
        mockPick.mockResolvedValue(null);
      },
    );
  });

  it('refuses a file over the limit in plain words, before it is read or sent', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await attach(direction);
        expect(await screen.findByText(said(direction, 'chat.thread.tooLarge'))).toBeTruthy();
        expect(chat.uploadChatDocument).not.toHaveBeenCalled();
      },
      () => {
        configured();
        chat.list.query.mockResolvedValue(page([message(11)]));
        mockPick.mockResolvedValue({ ...NOTES, sizeBytes: LIMIT + 1 });
      },
    );
  });

  it('sends nothing while the limit cannot be read, and says so', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await attach(direction);
        expect(await screen.findByText(said(direction, 'common.state.actionError'))).toBeTruthy();
        expect(chat.uploadChatDocument).not.toHaveBeenCalled();
      },
      () => {
        mockApi.value.client.publicConfig.mockRejectedValue(apiError('INTERNAL'));
        chat.list.query.mockResolvedValue(page([message(11)]));
        mockPick.mockResolvedValue(NOTES);
      },
    );
  });

  it.each([
    ['of exactly the limit', NOTES, { uploadMaxBytes: LIMIT }],
    ['whose size is unknown', { ...NOTES, sizeBytes: null }, { uploadMaxBytes: LIMIT }],
    ['when the server names no limit', { ...NOTES, sizeBytes: LIMIT + 1 }, {}],
  ])('sends a file %s', async (_name, picked, config) => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await attach(direction);
        await waitFor(() => expect(chat.uploadChatDocument).toHaveBeenCalledTimes(1));
      },
      () => {
        configured(config);
        chat.list.query.mockResolvedValue(page([message(11)]));
        mockPick.mockResolvedValue(picked);
      },
    );
  });

  const featureOff = [{ path: 'cause', code: 'feature_off' }];
  it.each([
    // 002:T242: none of these would go as it is, so the thread keeps none.
    ['ATTACHMENT_REFUSED', apiError('ATTACHMENT_REFUSED'), 'chat.thread.refused'],
    ['PAYLOAD_TOO_LARGE', apiError('PAYLOAD_TOO_LARGE'), 'chat.thread.tooLarge'],
    ['CONFLICT, feature_off', apiError('CONFLICT', featureOff), 'chat.thread.attachmentsOff'],
    ['CHAT_CLOSED', apiError('CHAT_CLOSED'), 'chat.thread.closed'],
  ] as const)('says a refused file (%s) in plain words', async (_name, error, key) => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await attach(direction);
        expect(await screen.findByText(said(direction, key))).toBeTruthy();
        expect(screen.queryByText(NOTES.name)).toBeNull();
      },
      () => {
        chat.list.query.mockResolvedValue(page([message(11)]));
        mockPick.mockResolvedValue(NOTES);
        chat.uploadChatDocument.mockRejectedValue(error);
      },
    );
  });

  // 002:T242 (st102; Q8 (a)): the same key, so the server keeps one message and one file.
  it.each([
    ['no answer', new TypeError('Network request failed'), undefined],
    ['CONFLICT, no cause', apiError('CONFLICT'), undefined],
    ['RATE_LIMITED', apiError('RATE_LIMITED'), 'common.state.rateLimited'],
  ] as const)(
    'keeps a file that did not go (%s) and sends it again on its own key',
    async (_name, error, beside) => {
      await inEach(
        async (direction) => {
          await renderIn(direction, ui());
          await screen.findByText('رسالة 11');
          await attach(direction);
          const retry = await screen.findByText(said(direction, 'chat.thread.retryUnsent'));
          expect(sideOf(screen.getByText(NOTES.name))).toBe('mine');
          expect(screen.queryByLabelText(said(direction, 'chat.thread.openFile'))).toBeNull();
          if (beside !== undefined) expect(screen.getByText(said(direction, beside))).toBeTruthy();
          await fireEvent.press(retry);
          expect(
            await screen.findByLabelText(said(direction, 'chat.thread.openFile')),
          ).toBeTruthy();
          expect(screen.getAllByText(NOTES.name)).toHaveLength(1);
          expect(screen.queryByText(said(direction, 'chat.thread.retryUnsent'))).toBeNull();
          expect(chat.uploadChatDocument.mock.calls.map((call) => call[3])).toEqual([
            'chat-key-1',
            'chat-key-1',
          ]);
          expect(mockPick).toHaveBeenCalledTimes(1);
        },
        () => {
          configured();
          chat.list.query.mockResolvedValue(page([message(11)]));
          mockPick.mockResolvedValue(NOTES);
          chat.uploadChatDocument.mockRejectedValueOnce(error).mockResolvedValue({
            messageId: id(30),
            attachment: { filename: NOTES.name, mime: 'application/octet-stream', size: LIMIT },
            sentAt: at(22),
          });
        },
      );
    },
  );

  // 002:T242 (st100): 84 KB as the frame has it; an older message has none.
  it('says a file’s size, and none on an older one', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        expect(await screen.findByText('جديد.pdf')).toBeTruthy();
        const size = formatNumber(84, localeOf(direction));
        expect(
          screen.getAllByText(said(direction, 'common.unit.kilobytes', { size })),
        ).toHaveLength(1);
        expect(screen.getAllByText(said(direction, 'chat.pdf'))).toHaveLength(2);
        // The whole row opens it, its name and size read after «فتح الملف».
        const rows = screen.getAllByRole('button', {
          name: said(direction, 'chat.thread.openFile'),
        });
        expect(
          rows.map((row) => (row.props['accessibilityValue'] as { text: string }).text),
        ).toEqual([`جديد.pdf, ${said(direction, 'common.unit.kilobytes', { size })}`, 'قديم.pdf']);
      },
      () => {
        const mime = 'application/pdf' as const;
        chat.list.query.mockResolvedValue(
          page([
            message(12, {
              body: undefined,
              attachment: { filename: 'جديد.pdf', mime, size: 84 * 1024 },
            }),
            message(11, { body: undefined, attachment: { filename: 'قديم.pdf', mime } }),
          ]),
        );
      },
    );
  });

  it.each([
    ['a refused camera', new CameraRefused(), 'common.state.cameraRefused'],
    ['a camera that does not open', new Error('no camera app'), 'common.state.actionError'],
  ] as const)('says %s in plain words', async (_name, error, key) => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await attach(direction, 'camera');
        expect(await screen.findByText(said(direction, key))).toBeTruthy();
        expect(chat.uploadChatDocument).not.toHaveBeenCalled();
      },
      () => {
        chat.list.query.mockResolvedValue(page([message(11)]));
        mockPick.mockRejectedValue(error);
      },
    );
  });

  it('draws no clip while attachments are off, the text and the sent files as ever', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        expect(await screen.findByText('الإجازة.pdf')).toBeTruthy();
        await waitFor(() => expect(clip(direction)).toBeNull());
        expect(
          screen.getByRole('button', { name: said(direction, 'chat.a11y.send') }),
        ).toBeTruthy();
        expect(screen.getByLabelText(said(direction, 'chat.thread.openFile'))).toBeTruthy();
        // R2 T211 (frame «المحادثة: إرسال الملفات متوقف»): the line over the composer says why.
        expect(screen.getByText(said(direction, 'chat.thread.attachmentsOffNote'))).toBeTruthy();
      },
      () => {
        configured({ chatAttachments: false });
        chat.list.query.mockResolvedValue(
          page([message(11, { attachment: { filename: 'الإجازة.pdf', mime: 'application/pdf' } })]),
        );
      },
    );
  });

  it.each([
    ['on', () => configured({ chatAttachments: true })],
    ['not named', () => configured({})],
    ['not read', () => mockApi.value.client.publicConfig.mockRejectedValue(apiError('INTERNAL'))],
  ])('draws the clip while the switch is %s', async (_name, config) => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await waitFor(() => expect(mockApi.value.client.publicConfig).toHaveBeenCalled());
        await act(async () => undefined);
        expect(clip(direction)).toBeTruthy();
        expect(screen.queryByText(said(direction, 'chat.thread.attachmentsOffNote'))).toBeNull();
      },
      () => {
        config();
        chat.list.query.mockResolvedValue(page([message(11)]));
      },
    );
  });

  it('opens a document through its signed link, and says a failure in plain words', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        expect(await screen.findByText('الإجازة.pdf')).toBeTruthy();
        expect(screen.getByText(said(direction, 'chat.pdf'))).toBeTruthy();
        await fireEvent.press(screen.getByLabelText(said(direction, 'chat.thread.openFile')));
        await waitFor(() =>
          expect(mockOpenBrowser).toHaveBeenCalledWith('https://files.ijazah.test/chat/1?s=1'),
        );
        expect(chat.attachmentLink.query.mock.calls).toEqual([[{ messageId: id(11) }]]);
        await fireEvent.press(screen.getByLabelText(said(direction, 'chat.thread.openFile')));
        expect(await screen.findByText(said(direction, 'common.state.actionError'))).toBeTruthy();
        expect(mockOpenBrowser).toHaveBeenCalledTimes(1);
      },
      () => {
        chat.list.query.mockResolvedValue(
          page([
            message(11, {
              body: undefined,
              attachment: { filename: 'الإجازة.pdf', mime: 'application/pdf' },
            }),
          ]),
        );
        chat.attachmentLink.query
          .mockResolvedValueOnce({
            url: 'https://files.ijazah.test/chat/1?s=1',
            expiresAt: at(23),
          })
          .mockRejectedValueOnce(apiError('NOT_FOUND'));
      },
    );
  });
});

/** How many drawings of a rendered tree carry the icon set's `name` (R3 T094's three dots). */
function drawingsNamed(tree: unknown, name: string): number {
  let found = 0;
  const walk = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    const host = node as { props?: Record<string, unknown>; children?: unknown };
    const named = host.props?.['className'];
    if (typeof named === 'string' && named.split(' ').includes(name)) found += 1;
    walk(host.children);
  };
  walk(tree);
  return found;
}

/** The path data of every drawing in a rendered tree, through its host nodes' children. */
function pathsIn(tree: unknown): string[] {
  const found: string[] = [];
  const walk = (node: unknown): void => {
    if (node === null || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }
    const host = node as { type?: string; props?: Record<string, unknown>; children?: unknown };
    if (host.type === 'RNSVGPath') found.push(String(host.props?.['d']));
    walk(host.children);
  };
  walk(tree);
  return found;
}

/** The path data an icon draws, to find it on a screen by its drawing (R2 T211). */
async function drawingOf(name: IconName): Promise<string[]> {
  const drawn = await renderIn('rtl', <Icon name={name} />);
  const paths = pathsIn(drawn.toJSON());
  await drawn.unmount();
  return paths;
}

/** How many times the screen draws the icon whose first path is `paths[0]`. */
const timesDrawn = (paths: readonly string[]) =>
  pathsIn(screen.toJSON()).filter((d) => d === paths[0]).length;

describe('read-only once the enrollment has ended (FR-488)', () => {
  it.each(['completed', 'terminated_no_show', 'cancelled'] as const)(
    'draws the messages and no composer once %s, and says why',
    async (status) => {
      const [info, lock] = [await drawingOf('info'), await drawingOf('lock')];
      await inEach(
        async (direction) => {
          await renderIn(direction, ui(status));
          expect(await screen.findByText('رسالة 11')).toBeTruthy();
          expect(screen.getByText(said(direction, 'chat.thread.readOnly'))).toBeTruthy();
          // R2 T211 (frame «المحادثة للقراءة فقط بعد انتهاء الاشتراك»): an info line, no lock.
          expect(timesDrawn(info)).toBe(1);
          expect(timesDrawn(lock)).toBe(0);
          expect(screen.queryByLabelText(said(direction, 'chat.message'))).toBeNull();
          expect(
            screen.queryByRole('button', { name: said(direction, 'chat.a11y.send') }),
          ).toBeNull();
          expect(screen.queryByLabelText(said(direction, 'chat.thread.attach'))).toBeNull();
          expect(screen.queryByLabelText(said(direction, 'chat.thread.openFile'))).toBeTruthy();
        },
        () =>
          chat.list.query.mockResolvedValue(
            page([message(11, { attachment: { filename: 'notes.txt', mime: 'text/plain' } })]),
          ),
      );
    },
  );

  it('says an ended chat with no messages has none, and invites no message', async () => {
    await inEach(async (direction) => {
      await renderIn(direction, ui('completed'));
      expect(await screen.findByText(said(direction, 'chat.empty.title'))).toBeTruthy();
      expect(screen.queryByText(said(direction, 'chat.empty.text', { name: TEACHER }))).toBeNull();
    });
  });
});

describe('the live channel’s `chat` events (T045, FR-427)', () => {
  const event = (enrollmentId: string, merged: ChatMessage) =>
    act(async () => {
      handChatEvent({ type: 'chat', enrollmentId, message: merged });
    });

  it('merges an event into the first page once, a duplicate not added twice', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await event(ENROLLMENT_ID, message(13));
        await waitFor(() => expect(bodies()).toEqual(['رسالة 13', 'رسالة 11']));
        await event(ENROLLMENT_ID, message(13));
        // The next event is drawn once the duplicate has had its chance to be.
        await event(ENROLLMENT_ID, message(14));
        await waitFor(() => expect(bodies()).toContain('رسالة 14'));
        expect(bodies()).toEqual(['رسالة 14', 'رسالة 13', 'رسالة 11']);
        expect(chat.list.query).toHaveBeenCalledTimes(1);
      },
      () => chat.list.query.mockResolvedValue(page([message(11)])),
    );
  });

  it('places an event that arrives out of order by its time', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 14');
        await event(ENROLLMENT_ID, message(12));
        await waitFor(() => expect(bodies()).toEqual(['رسالة 14', 'رسالة 12', 'رسالة 11']));
      },
      () => chat.list.query.mockResolvedValue(page([message(14), message(11)])),
    );
  });

  it('passes by an event of another enrollment’s chat', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await event(OTHER_ENROLLMENT_ID, message(13));
        await event(ENROLLMENT_ID, message(12));
        await waitFor(() => expect(bodies()).toContain('رسالة 12'));
        expect(bodies()).toEqual(['رسالة 12', 'رسالة 11']);
      },
      () => chat.list.query.mockResolvedValue(page([message(11)])),
    );
  });

  it('reads the first page again for an event that comes while the page is being read (PR #136, Saif r1)', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        void queries.refetchQueries({ queryKey: ['chat', 'first'] });
        await waitFor(() => expect(chat.list.query).toHaveBeenCalledTimes(2));
        await event(ENROLLMENT_ID, message(13));
        await waitFor(() => expect(chat.list.query).toHaveBeenCalledTimes(3));
        expect(await screen.findByText('رسالة 13')).toBeTruthy();
      },
      () =>
        chat.list.query
          .mockResolvedValueOnce(page([message(11)]))
          .mockReturnValueOnce(new Promise(() => undefined))
          .mockResolvedValue(page([message(13), message(11)])),
    );
  });

  it('reads the first page again on a (re)start of the channel, and not on a signal of the enrollment', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        const rereads = new Rereads(queries);
        rereads.signal({ type: 'enrollment', enrollmentId: ENROLLMENT_ID });
        await act(async () => undefined);
        expect(chat.list.query).toHaveBeenCalledTimes(1);
        rereads.readOpenLiveScreens();
        expect(await screen.findByText('رسالة 12')).toBeTruthy();
        expect(chat.list.query).toHaveBeenCalledTimes(2);
        rereads.dispose();
      },
      () =>
        chat.list.query
          .mockResolvedValueOnce(page([message(11)]))
          .mockResolvedValue(page([message(12), message(11)])),
    );
  });
});

/** The header's three dots, «خيارات المحادثة» (the owner's point 3, 2026-12-14). */
const optionsButton = (direction: Direction) =>
  screen.queryByRole('button', { name: said(direction, 'chat.a11y.options') });
/** Opens the three dots' menu. */
async function openOptions(direction: Direction): Promise<void> {
  const dots = optionsButton(direction);
  expect(dots).not.toBeNull();
  await fireEvent.press(dots as TestInstance);
}
/** One of the menu's items by its words. */
const menuItem = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('menuitem', { name: said(direction, key) });
/** «حظر» or «إبلاغ» drawn as a header button of its own, outside the menu. */
const headerButton = (direction: Direction, key: MessageKey) =>
  screen.queryByRole('button', { name: said(direction, key) });

describe('the chat’s block (R3 T094, FR-518)', () => {
  const field = (direction: Direction) => screen.queryByLabelText(said(direction, 'chat.message'));
  const open = { messages: [message(11)], blockEnabled: true };

  it('offers «حظر» in the three dots’ menu while the chat is open and a block can be made, and not while the switch is off or it has ended', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        expect(headerButton(direction, 'chat.block.action')).toBeNull();
        await openOptions(direction);
        expect(menuItem(direction, 'chat.block.action')).not.toBeNull();
      },
      () => chat.list.query.mockResolvedValue(open),
    );
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        // Nothing to offer: no three dots at all.
        expect(optionsButton(direction)).toBeNull();
        expect(headerButton(direction, 'chat.block.action')).toBeNull();
        expect(field(direction)).not.toBeNull();
      },
      () => chat.list.query.mockResolvedValue({ messages: [message(11)], blockEnabled: false }),
    );
    await inEach(
      async (direction) => {
        await renderIn(direction, ui('completed'));
        await screen.findByText('رسالة 11');
        expect(optionsButton(direction)).toBeNull();
        expect(headerButton(direction, 'chat.block.action')).toBeNull();
      },
      () => chat.list.query.mockResolvedValue(open),
    );
  });

  it('asks first, then blocks: the confirmation names the counterparty, «إلغاء» sends nothing', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await openOptions(direction);
        await fireEvent.press(menuItem(direction, 'chat.block.action') as TestInstance);
        expect(
          await screen.findByText(said(direction, 'chat.block.confirmTitle', { name: TEACHER })),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'chat.block.confirmText', { gender: 'male' })),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'chat.block.confirmNote'))).toBeTruthy();
        await fireEvent.press(screen.getByText(said(direction, 'common.action.cancel')));
        expect(chat.block.mutate).not.toHaveBeenCalled();
        await openOptions(direction);
        await fireEvent.press(menuItem(direction, 'chat.block.action') as TestInstance);
        const sheetBlock = await screen.findAllByRole('button', {
          name: said(direction, 'chat.block.action'),
        });
        await fireEvent.press(sheetBlock.at(-1) as TestInstance);
        await waitFor(() =>
          expect(chat.block.mutate.mock.calls).toEqual([[{ enrollmentId: ENROLLMENT_ID }]]),
        );
        expect(await screen.findByText(said(direction, 'chat.block.byMe'))).toBeTruthy();
        expect(field(direction)).toBeNull();
        expect(chat.list.query).toHaveBeenCalledTimes(2);
      },
      () =>
        chat.list.query.mockResolvedValueOnce(open).mockResolvedValue({
          messages: [message(11)],
          block: { byMe: true },
          blockEnabled: false,
        }),
    );
  });

  // PR #174 r1 C nit 1: the pair is of one gender, so the line is said by the viewer’s gender.
  it('says the confirmation by the viewer’s gender: «لن تستطيع مراسلتكِ» to her', async () => {
    queries.setQueryData(ME_QUERY_KEY, { ...me, gender: 'female' });
    chat.list.query.mockResolvedValue(open);
    await renderIn('rtl', ui());
    await screen.findByText('رسالة 11');
    await openOptions('rtl');
    await fireEvent.press(menuItem('rtl', 'chat.block.action') as TestInstance);
    const forHer = said('rtl', 'chat.block.confirmText', { gender: 'female' });
    expect(forHer).toContain('لن تستطيع مراسلتكِ');
    expect(await screen.findByText(forHer)).toBeTruthy();
  });

  it('the blocker sees their line and «إلغاء الحظر» in place of the composer; the lift brings it back', async () => {
    const [ban, info] = [await drawingOf('ban'), await drawingOf('info')];
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        expect(await screen.findByText(said(direction, 'chat.block.byMe'))).toBeTruthy();
        // 002:T242 (G15, st107): the block's mark, and the lift a link on the line.
        expect([timesDrawn(ban), timesDrawn(info)]).toEqual([1, 0]);
        expect(screen.getByRole('link', { name: said(direction, 'chat.block.lift') })).toBeTruthy();
        expect(field(direction)).toBeNull();
        // The blocker's own block stands: «حظر» is offered nowhere, so no three dots.
        expect(optionsButton(direction)).toBeNull();
        expect(headerButton(direction, 'chat.block.action')).toBeNull();
        await fireEvent.press(screen.getByText(said(direction, 'chat.block.lift')));
        await waitFor(() =>
          expect(chat.unblock.mutate.mock.calls).toEqual([[{ enrollmentId: ENROLLMENT_ID }]]),
        );
        await waitFor(() => expect(field(direction)).not.toBeNull());
        expect(screen.queryByText(said(direction, 'chat.block.byMe'))).toBeNull();
      },
      () =>
        chat.list.query
          .mockResolvedValueOnce({
            messages: [message(11)],
            block: { byMe: true },
            blockEnabled: false,
          })
          .mockResolvedValue(open),
    );
  });

  it('the blocked party sees only the neutral line, no composer, never the word of a block', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        expect(await screen.findByText(said(direction, 'chat.block.unavailable'))).toBeTruthy();
        expect(field(direction)).toBeNull();
        expect(screen.queryByText(said(direction, 'chat.block.byMe'))).toBeNull();
        expect(screen.queryByText(said(direction, 'chat.block.lift'))).toBeNull();
      },
      () =>
        chat.list.query.mockResolvedValue({
          messages: [message(11)],
          block: { byMe: false },
          blockEnabled: true,
        }),
    );
  });

  it('says a send refused chat_blocked in the neutral words and reads the first page again', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui());
        await screen.findByText('رسالة 11');
        await fireEvent.changeText(field(direction) as TestInstance, 'السلام عليكم');
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'chat.a11y.send') }),
        );
        expect(await screen.findByText(said(direction, 'chat.block.unavailable'))).toBeTruthy();
        await waitFor(() => expect(chat.list.query).toHaveBeenCalledTimes(2));
      },
      () => {
        chat.list.query.mockResolvedValue(open);
        chat.send.mutate.mockRejectedValue(
          apiError('FORBIDDEN', [{ path: 'cause', code: 'chat_blocked' }]),
        );
      },
    );
  });
});

// R3 T094, the owner's point 3 (2026-12-14): «حظر» and «إبلاغ» move out of the header into the
// vertical three dots «خيارات المحادثة», which open a menu offering both; with the switch off it
// offers «إبلاغ» only; each item opens its own flow as before (the block's confirmation, the report
// sheet naming the counterparty).
describe('the chat’s options menu (R3 T094, the owner’s point 3)', () => {
  const REPORTED = '0193a6f0-0000-7000-8000-0000000000a7';
  const target: ReportTarget = {
    userId: REPORTED,
    role: 'teacher',
    name: TEACHER,
    place: { context: 'chat', enrollmentId: ENROLLMENT_ID },
  };
  const open = { messages: [message(11)], blockEnabled: true };

  it('draws the three dots «خيارات المحادثة» in the header, and neither «حظر» nor «إبلاغ» beside it', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui('confirmed', ENROLLMENT_ID, target));
        await screen.findByText('رسالة 11');
        expect(optionsButton(direction)).not.toBeNull();
        // The vertical dots draw circles, no path: found once by the icon set's own name on the drawing.
        expect(drawingsNamed(screen.toJSON(), 'lucide-ellipsis-vertical')).toBe(1);
        expect(headerButton(direction, 'chat.block.action')).toBeNull();
        expect(headerButton(direction, 'common.a11y.report')).toBeNull();
        expect(menuItem(direction, 'chat.block.action')).toBeNull();
      },
      () => chat.list.query.mockResolvedValue(open),
    );
  });

  it('opens a menu offering «حظر» and «إبلاغ» while a block can be made', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui('confirmed', ENROLLMENT_ID, target));
        await screen.findByText('رسالة 11');
        await openOptions(direction);
        expect(
          screen.getAllByRole('menuitem').map((item) => item.props.accessibilityLabel as string),
        ).toEqual([said(direction, 'chat.block.action'), said(direction, 'common.a11y.report')]);
      },
      () => chat.list.query.mockResolvedValue(open),
    );
  });

  it('offers «إبلاغ» only while the switch is off', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui('confirmed', ENROLLMENT_ID, target));
        await screen.findByText('رسالة 11');
        await openOptions(direction);
        expect(
          screen.getAllByRole('menuitem').map((item) => item.props.accessibilityLabel as string),
        ).toEqual([said(direction, 'common.a11y.report')]);
      },
      () => chat.list.query.mockResolvedValue({ messages: [message(11)], blockEnabled: false }),
    );
  });

  it('leads «حظر» to its confirmation and «إبلاغ» to the report sheet naming the counterparty', async () => {
    await inEach(
      async (direction) => {
        await renderIn(direction, ui('confirmed', ENROLLMENT_ID, target));
        await screen.findByText('رسالة 11');
        await openOptions(direction);
        expect(menuItem(direction, 'chat.block.action')).not.toBeNull();
        await fireEvent.press(menuItem(direction, 'chat.block.action') as TestInstance);
        expect(
          await screen.findByText(said(direction, 'chat.block.confirmTitle', { name: TEACHER })),
        ).toBeTruthy();
        // The menu closed behind its item.
        expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
        await fireEvent.press(screen.getByText(said(direction, 'common.action.cancel')));
        expect(chat.block.mutate).not.toHaveBeenCalled();
        await openOptions(direction);
        await fireEvent.press(menuItem(direction, 'common.a11y.report') as TestInstance);
        expect(
          await screen.findByText(said(direction, 'student.report.title', { teacher: TEACHER })),
        ).toBeTruthy();
        expect(screen.queryAllByRole('menuitem')).toHaveLength(0);
      },
      () => chat.list.query.mockResolvedValue(open),
    );
  });
});
