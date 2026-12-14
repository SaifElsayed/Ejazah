// T045 of specs/004-sessions (FR-488 to FR-492; contracts/app-surface.md, `chat`): the chat as both
// roles see it (R-MOBILE-3); each role's screen reads its enrollment and hands in the counterparty's
// name and the status. The messages newest at the foot (an inverted list), each on its side, the
// person's own at the end, with its day and time in the viewer's zone; a document as its name and
// its type, opened through its signed link; a purged message as its side, its time and the words
// that it was deleted, never a body (FR-492); the older pages on the person's ask. While the
// enrollment is confirmed the composer: a text, and a file of any type (T087): the clip opens a sheet,
// «الكاميرا» and «الملفات», and is not drawn while the attachments switch is off. Once it has
// ended the words that the chat is read-only, and no composer (FR-488); the server refuses a send
// all the same (`CHAT_CLOSED`, R-MOBILE-13). What is shown and sent is the hooks' (`api.ts`);
// this file renders.
//
// 005:T021 (FR-611, FR-614): once the role's screen has read the counterparty, «إبلاغ» opens the
// report and flag sheet on them, from this chat (its enrollment).
//
// R2 T211 (the chat frames, the look only): once ended, the read-only words as an info line in the
// composer's place (no lock); with sending files off, the line «إرسال الملفات متوقف حاليًا، ويمكنك
// إرسال الرسائل.» over the composer, which still draws no clip. The other states keep their look:
// the empty state as the frame draws it, a file too large as the danger line over the composer, and
// a failed send as its line there with the text kept for a retry (the frame's tap-to-retry bubble
// would be a new behaviour, which T045 left out).
// The send is the frame's round button (the owner's «موافق» on R2's second review): `arrow-up` in
// the primary form, named «إرسال», idle while the field is empty and while a text is on its way.
//
// R3 T094 (SRS DEC-137, FR-SESS-22; FR-518): while the chat is open and a new block can be made
// (`blockEnabled`), «حظر», which asks first in a sheet naming the counterparty. While
// the person's own block stands, their line «حظرت هذه المحادثة، فلا تصلك رسائل منها.» and «إلغاء
// الحظر» in place of the composer; while the other's stands, only the neutral line «لا يمكن إرسال رسائل
// في هذه المحادثة الآن.», never a word of the block. The server refuses a message all the same.
//
// 004:T093 (Q-C3 (b), the owner's answer of 2026-12-14): the thread is also drawn outside its screen,
// in the room's sheet over the video (`ChatPanel`): the same thread, held by the sheet in place of
// the screen's header and frame. The chat's own screen is unchanged.
//
// R3 T094, the owner's point 3 (2026-12-14): «حظر» and «إبلاغ» are not header buttons. The header's
// vertical three dots, «خيارات المحادثة», open the design system's `Menu` under them (as the room's
// «⋯» does, `RoomTopBar`) offering «حظر» then «إبلاغ», each opening its flow as before; with
// `chat_block_enabled` off only «إبلاغ», and with nothing to offer no dots. The room's sheet draws
// the same dots at the thread's head, with «حظر» alone: the room's own «⋯» carries its report.
import type { ChatMessage, EnrollmentStatus } from '@ijazah/contracts';
import { router } from 'expo-router';
import { type ReactNode, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  useWindowDimensions,
  View,
  type ViewInstance,
} from 'react-native';

import {
  Banner,
  Button,
  Card,
  EmptyState,
  FileRow,
  Icon,
  IconButton,
  Input,
  Menu,
  type MenuProps,
  NavHeader,
  Sheet,
  Spinner,
  Text,
} from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useDirection } from '../../../../lib/direction';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { ReportSheet, type ReportTarget } from '../../reports';
import { StackScreen } from '../../screen';
import { LoadError, NotLoaded } from '../../states';
import {
  type ChatPages,
  useChatAttach,
  useChatAttachmentsOn,
  useChatBlock,
  useChatPages,
  useChatSend,
  useOpenAttachment,
} from '../api';
import { chatWritable } from '../messages';
import type { ChatFileSource } from '../pick';

export interface ChatScreenProps {
  readonly enrollmentId: string;
  /** The counterparty's name as the role's screen shows it; undefined until it is read. */
  readonly counterpart: string | undefined;
  /** The enrollment's status, which the role's screen reads; undefined until it is read. */
  readonly status: EnrollmentStatus | undefined;
  /** The enrollment's read failed, with its error. */
  readonly failed: boolean;
  readonly error: unknown;
  readonly onRetry: () => void;
  /** 005:T021: the counterparty to report from this chat; undefined until it is read. */
  readonly report?: ReportTarget | undefined;
}

export function ChatScreen({
  enrollmentId,
  counterpart,
  status,
  failed,
  error,
  onRetry,
  report,
}: ChatScreenProps) {
  const t = useT();
  const { color } = useTheme();
  const me = useMe();
  const zone = me.data?.timezone;
  const [reporting, setReporting] = useState(false);
  // R3 T094 (the owner's point 3): the thread hands in «حظر»; the menu offers it, then «إبلاغ».
  const headerWith = (blockOption?: ChatOption) => {
    const options: ChatOption[] = [
      ...(blockOption === undefined ? [] : [blockOption]),
      ...(report === undefined
        ? []
        : [{ label: t('common.a11y.report'), onPress: () => setReporting(true) }]),
    ];
    return (
      <NavHeader
        title={t('chat.thread.title')}
        {...(counterpart === undefined ? {} : { subtitle: counterpart })}
        back={{ kind: 'back', onPress: () => router.back() }}
        {...(options.length === 0
          ? {}
          : {
              trailing: (
                <>
                  <ChatOptions options={options} />
                  {report === undefined || !reporting ? null : (
                    <ReportSheet target={report} onClose={() => setReporting(false)} />
                  )}
                </>
              ),
            })}
      />
    );
  };
  const header = headerWith();
  if (status === undefined || zone === undefined) {
    return (
      <StackScreen header={header}>
        <NotLoaded
          failed={failed || me.isError}
          error={error ?? me.error}
          onRetry={() => {
            onRetry();
            if (me.isError) void me.refetch();
          }}
        />
      </StackScreen>
    );
  }
  return (
    <ChatThread
      enrollmentId={enrollmentId}
      writable={chatWritable(status)}
      counterpart={counterpart ?? ''}
      zone={zone}
      panel={false}
      frame={(blockOption, content, loaded) =>
        loaded ? (
          // T114's frame (features/shared/screen): padding on Android too, under edge-to-edge.
          <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: color.bg }}>
            {headerWith(blockOption)}
            {content}
          </KeyboardAvoidingView>
        ) : (
          <StackScreen header={headerWith(blockOption)}>{content}</StackScreen>
        )
      }
    />
  );
}

export interface ChatPanelProps {
  readonly enrollmentId: string;
  /** The counterparty's name, as the block's confirmation names them. */
  readonly counterpart: string;
  /** Whether the composer is drawn: the enrollment is confirmed (`chatWritable`). */
  readonly writable: boolean;
}

/**
 * 004:T093 (Q-C3 (b), the owner's answer of 2026-12-14): the thread alone, for a sheet over the room's
 * video. The same thread as the screen's: its messages, its composer, and a block's lines as R3 T094
 * draws them (the blocker's line and «إلغاء الحظر», the other side's neutral line); while a block can
 * be made, the three dots at its head offering «حظر» (the owner's point 3). No header and no back:
 * the sheet holding it has its title and its close.
 */
export function ChatPanel({ enrollmentId, counterpart, writable }: ChatPanelProps) {
  const me = useMe();
  const zone = me.data?.timezone;
  if (zone === undefined) {
    return <NotLoaded failed={me.isError} error={me.error} onRetry={() => void me.refetch()} />;
  }
  return (
    <ChatThread
      enrollmentId={enrollmentId}
      writable={writable}
      counterpart={counterpart}
      zone={zone}
      panel
      frame={(blockOption, content) => (
        <View style={{ flexShrink: 1, gap: tokens.space['2'] }}>
          {blockOption === undefined ? null : (
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
              <ChatOptions options={[blockOption]} />
            </View>
          )}
          {content}
        </View>
      )}
    />
  );
}

type ChatOption = MenuProps['items'][number];

/**
 * R3 T094, the owner's point 3 (2026-12-14): the vertical three dots «خيارات المحادثة» and the menu
 * they open under them, as the room's «⋯» opens its own (`RoomTopBar`): an item closes the menu
 * after its action, a touch outside or the back closes it.
 */
function ChatOptions({ options }: { readonly options: readonly ChatOption[] }) {
  const t = useT();
  const { isRTL } = useDirection();
  const window = useWindowDimensions();
  const dots = useRef<ViewInstance>(null);
  const [menuAt, setMenuAt] = useState<{ top: number; end: number } | null>(null);
  const open = () => {
    setMenuAt({ top: 0, end: 0 });
    dots.current?.measureInWindow((x, y, width, height) =>
      setMenuAt({ top: y + height, end: isRTL ? x : window.width - x - width }),
    );
  };
  return (
    <>
      <View ref={dots} collapsable={false}>
        <IconButton
          icon={{ name: 'ellipsis-vertical' }}
          accessibilityLabel={t('chat.a11y.options')}
          onPress={open}
        />
      </View>
      <Menu
        open={menuAt !== null}
        onClose={() => setMenuAt(null)}
        anchor={menuAt ?? { top: 0, end: 0 }}
        items={options}
      />
    </>
  );
}

function ChatThread({
  frame,
  panel,
  enrollmentId,
  writable,
  counterpart,
  zone,
}: {
  /** What holds the thread: the screen's header and frame, or the room's sheet (`ChatPanel`). */
  readonly frame: (
    blockOption: ChatOption | undefined,
    content: ReactNode,
    loaded: boolean,
  ) => ReactNode;
  /** Drawn in a sheet, which pads its own sides and sizes itself to what it holds. */
  readonly panel: boolean;
  readonly enrollmentId: string;
  readonly writable: boolean;
  readonly counterpart: string;
  readonly zone: string;
}) {
  const t = useT();
  const pages = useChatPages(enrollmentId);
  const opener = useOpenAttachment();
  const blocker = useChatBlock(enrollmentId);
  // PR #174 r1 C nit 1: the pair is of one gender, so the confirmation is said by the viewer's.
  const gender = useMe().data?.gender ?? 'male';
  const [confirming, setConfirming] = useState(false);
  const block = async () => {
    if (await blocker.block()) setConfirming(false);
  };
  const blockOption: ChatOption | undefined =
    writable && pages.loaded && pages.blockEnabled
      ? { label: t('chat.block.action'), onPress: () => setConfirming(true) }
      : undefined;
  if (!pages.loaded) {
    return frame(
      blockOption,
      <NotLoaded failed={pages.failed} error={pages.error} onRetry={pages.retry} />,
      false,
    );
  }
  const fill = panel ? { flexShrink: 1 } : { flex: 1 };
  const gutter = panel ? 0 : tokens.layout.gutter;
  return frame(
    blockOption,
    <>
      {pages.messages.length === 0 ? (
        <View style={{ ...fill, justifyContent: 'center' }}>
          <EmptyState
            icon={{ name: 'message-square' }}
            title={t('chat.empty.title')}
            {...(writable ? { text: t('chat.empty.text', { name: counterpart }) } : {})}
          />
        </View>
      ) : (
        <FlatList
          inverted
          data={pages.messages}
          keyExtractor={(shown) => shown.messageId}
          renderItem={({ item }) => (
            <Bubble
              message={item}
              zone={zone}
              onOpen={(messageId) => void opener.open(messageId)}
            />
          )}
          ListFooterComponent={<Older pages={pages} />}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            gap: tokens.space['3'],
            paddingHorizontal: gutter,
            paddingVertical: tokens.space['4'],
          }}
        />
      )}
      <View
        style={{
          gap: tokens.space['2'],
          paddingHorizontal: gutter,
          paddingVertical: tokens.space['3'],
        }}
      >
        <Failure error={opener.error} />
        <Failure error={blocker.error} />
        {!writable ? (
          <InfoLine words={t('chat.thread.readOnly')} />
        ) : pages.block?.byMe === true ? (
          <View style={{ gap: tokens.space['2'] }}>
            <InfoLine words={t('chat.block.byMe')} />
            <Button
              label={t('chat.block.lift')}
              variant="secondary"
              layout="block"
              loading={blocker.busy}
              disabled={blocker.busy}
              onPress={() => void blocker.unblock()}
            />
          </View>
        ) : pages.block === undefined ? (
          <Composer enrollmentId={enrollmentId} />
        ) : (
          <InfoLine words={t('chat.block.unavailable')} />
        )}
      </View>
      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('chat.block.confirmTitle', { name: counterpart })}
      >
        <Text tone="muted">{t('chat.block.confirmText', { gender })}</Text>
        <Text variant="callout" tone="muted">
          {t('chat.block.confirmNote')}
        </Text>
        <View style={{ gap: tokens.space['2'] }}>
          <Button
            label={t('chat.block.action')}
            variant="danger"
            icon={{ name: 'user-x' }}
            layout="block"
            loading={blocker.busy}
            disabled={blocker.busy}
            onPress={() => void block()}
          />
          <Button
            label={t('common.action.cancel')}
            variant="ghost"
            layout="block"
            disabled={blocker.busy}
            onPress={() => setConfirming(false)}
          />
        </View>
      </Sheet>
    </>,
    true,
  );
}

/** A line in the composer's place: the info mark and its words. */
function InfoLine({ words }: { readonly words: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: tokens.space['2'] }}>
      <Icon name="info" size="sm" tone="muted" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="callout" tone="muted">
          {words}
        </Text>
      </View>
    </View>
  );
}

/** At the head of the list: the older messages on the person's ask, or why they did not load. */
function Older({ pages }: { readonly pages: ChatPages }) {
  const t = useT();
  if (pages.olderError !== null)
    return <LoadError error={pages.olderError} onRetry={pages.loadOlder} />;
  if (!pages.hasOlder) return null;
  return (
    <Button
      label={t('chat.thread.older')}
      variant="ghost"
      size="md"
      loading={pages.loadingOlder}
      onPress={pages.loadOlder}
    />
  );
}

/** What a file's row says it is (T087): every other type, plain text included, is «ملف». */
const KIND: Partial<Record<NonNullable<ChatMessage['attachment']>['mime'], MessageKey>> = {
  'application/pdf': 'chat.pdf',
  'image/jpeg': 'chat.thread.image',
  'image/png': 'chat.thread.image',
};

/** One message on its side: the person's own at the end, the counterparty's at the start. */
function Bubble({
  message,
  zone,
  onOpen,
}: {
  readonly message: ChatMessage;
  readonly zone: string;
  readonly onOpen: (messageId: string) => void;
}) {
  const t = useT();
  const format = useFormatters();
  const { attachment, body, purged } = message;
  return (
    <View
      style={{
        alignSelf: message.mine ? 'flex-end' : 'flex-start',
        maxWidth: tokens.size['bubble-max'],
        gap: tokens.space['1'],
      }}
    >
      <Card variant={message.mine ? 'selected' : 'surface'}>
        {purged ? (
          <Text variant="callout" tone="muted">
            {t('chat.thread.purged')}
          </Text>
        ) : null}
        {purged || body === undefined ? null : <Text>{body}</Text>}
        {purged || attachment === undefined ? null : (
          <FileRow
            name={attachment.filename}
            meta={t(KIND[attachment.mime] ?? 'chat.thread.file')}
            action={{
              icon: { name: 'external-link' },
              accessibilityLabel: t('chat.thread.openFile'),
              onPress: () => onOpen(message.messageId),
            }}
          />
        )}
      </Card>
      <Text variant="caption" tone="muted" align={message.mine ? 'end' : 'start'}>
        {t('common.time.dateTime', {
          date: format.date(message.sentAt, zone),
          time: format.time(message.sentAt, zone),
        })}
      </Text>
    </View>
  );
}

/** A text and a file: the field keeps its text until it has gone. */
function Composer({ enrollmentId }: { readonly enrollmentId: string }) {
  const t = useT();
  const [draft, setDraft] = useState('');
  const [choosing, setChoosing] = useState(false);
  const sender = useChatSend(enrollmentId);
  const attacher = useChatAttach(enrollmentId);
  const attachmentsOn = useChatAttachmentsOn();
  const send = async () => {
    const sent = draft;
    if (await sender.send(sent)) setDraft((now) => (now === sent ? '' : now));
  };
  const attach = (source: ChatFileSource) => {
    setChoosing(false);
    void attacher.attach(source);
  };
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Failure error={sender.error} />
      <Failure error={attacher.error} />
      {attachmentsOn ? null : (
        <Text variant="caption" tone="muted">
          {t('chat.thread.attachmentsOffNote')}
        </Text>
      )}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: tokens.space['2'] }}>
        {attacher.busy ? (
          <View style={{ minHeight: tokens.size['control-md'], justifyContent: 'center' }}>
            <Spinner size="sm" />
          </View>
        ) : attachmentsOn ? (
          <IconButton
            icon={{ name: 'paperclip' }}
            variant="surface"
            accessibilityLabel={t('chat.thread.attach')}
            onPress={() => setChoosing(true)}
          />
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Input
            value={draft}
            onChangeText={setDraft}
            placeholder={t('chat.placeholder')}
            accessibilityLabel={t('chat.message')}
            size="md"
            multiline
          />
        </View>
        <IconButton
          icon={{ name: 'arrow-up' }}
          variant="primary"
          accessibilityLabel={t('chat.a11y.send')}
          disabled={sender.busy || !sender.canSend(draft)}
          onPress={() => void send()}
        />
      </View>
      <Sheet open={choosing} onClose={() => setChoosing(false)} title={t('chat.thread.attach')}>
        <View style={{ gap: tokens.space['2'] }}>
          <Button
            label={t('chat.thread.camera')}
            variant="secondary"
            icon={{ name: 'camera' }}
            layout="block"
            onPress={() => attach('camera')}
          />
          <Button
            label={t('chat.thread.files')}
            variant="secondary"
            icon={{ name: 'file' }}
            layout="block"
            onPress={() => attach('files')}
          />
        </View>
      </Sheet>
    </View>
  );
}

/** The words of an action's last failure, or nothing. */
function Failure({ error }: { readonly error: ErrorMessage | null }) {
  const t = useT();
  if (error === null) return null;
  return (
    <Banner icon={{ name: 'alert-circle' }} tone="danger">
      {t(error.key, error.values)}
    </Banner>
  );
}
