// 002:T242 (diff C G12 to G14; frames st100, st102, st105): the thread's rows. A day's label over its
// first message, with the date, since a chat outlasts a week; each message on its side, the person's
// own at the end (left in Arabic, right in English: the owner's round 1, 11), its time alone under it;
// a file as a tile, its name and its size, opened by a press on it; a purged message muted, with the
// file icon; a message that did not go with its line, pressed to send it again under its own key.
import type { ChatMessage } from '@ijazah/contracts';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Icon, IconTile, PressArea, Spinner, Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { useFileSize } from '../../documents';
import { CHAT_TEXT_STEP, useChatTextSize } from '../text-size';
import type { UnsentMessage } from '../unsent';

type AttachmentMime = NonNullable<ChatMessage['attachment']>['mime'];

/** A message and its time, under its day's label when it opens the day. */
export function MessageRow({
  message,
  zone,
  opensDay,
  onOpen,
}: {
  readonly message: ChatMessage;
  readonly zone: string;
  readonly opensDay: boolean;
  readonly onOpen: (messageId: string) => void;
}) {
  const t = useT();
  const format = useFormatters();
  const { attachment, body, mine, purged } = message;
  return (
    <View style={{ gap: tokens.space['3'] }}>
      {opensDay ? (
        <View style={{ alignSelf: 'center' }}>
          <Text variant="micro" tone="muted">
            {format.weekdayDate(message.sentAt, zone)}
          </Text>
        </View>
      ) : null}
      <Side mine={mine}>
        {purged ? (
          <Bubble mine={false}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['2'] }}>
              <Icon name="file" size="sm" tone="muted" />
              <View style={{ flexShrink: 1 }}>
                <Text variant="callout" tone="muted">
                  {t('chat.thread.purged')}
                </Text>
              </View>
            </View>
          </Bubble>
        ) : null}
        {purged || body === undefined ? null : <TextBubble mine={mine} body={body} />}
        {purged || attachment === undefined ? null : (
          <FileBubble
            name={attachment.filename}
            mime={attachment.mime}
            sizeBytes={attachment.size}
            onOpen={() => onOpen(message.messageId)}
          />
        )}
        <Text variant="micro" tone="muted" align={mine ? 'end' : 'start'}>
          {format.time(message.sentAt, zone)}
        </Text>
      </Side>
    </View>
  );
}

/** A message that did not go; `onRetry` undefined while the chat takes no message. */
export function UnsentRow({
  message,
  onRetry,
}: {
  readonly message: UnsentMessage;
  readonly onRetry: (() => void) | undefined;
}) {
  const t = useT();
  const line = (words: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['1'] }}>
      <Icon name="alert-circle" size="sm" tone="danger" />
      <Text variant="callout" tone="danger">
        {words}
      </Text>
    </View>
  );
  return (
    <Side mine>
      {'body' in message ? (
        <View style={{ alignSelf: 'flex-end' }}>
          <TextBubble mine body={message.body} />
        </View>
      ) : (
        <FileBubble
          name={message.file.name}
          mime={mimeByName(message.file.name)}
          sizeBytes={message.file.sizeBytes ?? undefined}
        />
      )}
      <View
        style={{ minHeight: tokens.size.touch, alignSelf: 'flex-end', justifyContent: 'center' }}
      >
        {message.sending ? (
          <Spinner size="sm" />
        ) : onRetry === undefined ? (
          line(t('chat.notSent'))
        ) : (
          <PressArea
            label={t('chat.thread.retryUnsent')}
            style={{ justifyContent: 'center' }}
            onPress={onRetry}
          >
            {line(t('chat.thread.retryUnsent'))}
          </PressArea>
        )}
      </View>
    </Side>
  );
}

/** The person's own at the end, the counterparty's at the start. */
function Side({ mine, children }: { readonly mine: boolean; readonly children: ReactNode }) {
  return (
    <View
      style={{
        alignSelf: mine ? 'flex-end' : 'flex-start',
        maxWidth: tokens.size['bubble-max'],
        gap: tokens.space['1'],
      }}
    >
      {children}
    </View>
  );
}

function Bubble({ mine, children }: { readonly mine: boolean; readonly children: ReactNode }) {
  const { color } = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: tokens.space['card-inline'],
        paddingVertical: tokens.space['2'],
        borderRadius: tokens.radius.xl,
        borderWidth: tokens.borderWidth.hairline,
        borderColor: mine ? color.primary : color.border,
        backgroundColor: mine ? color.primary : color.surface,
      }}
    >
      {children}
    </View>
  );
}

function TextBubble({ mine, body }: { readonly mine: boolean; readonly body: string }) {
  const step = CHAT_TEXT_STEP[useChatTextSize()];
  return (
    <Bubble mine={mine}>
      <Text variant={step} tone={mine ? 'on-primary' : 'default'}>
        {body}
      </Text>
    </Bubble>
  );
}

/** What a file with no known size says instead (T087): a PDF's tile says it already. */
const KIND: Partial<Record<AttachmentMime, MessageKey>> = {
  'image/jpeg': 'chat.thread.image',
  'image/png': 'chat.thread.image',
};

/** The tile of a file not sent yet, whose type the server has not decided: by its name alone. */
function mimeByName(name: string): AttachmentMime {
  const ending = name.toLowerCase().split('.').at(-1);
  if (ending === 'pdf') return 'application/pdf';
  if (ending === 'png') return 'image/png';
  return ending === 'jpg' || ending === 'jpeg' ? 'image/jpeg' : 'application/octet-stream';
}

function FileBubble({
  name,
  mime,
  sizeBytes,
  onOpen,
}: {
  readonly name: string;
  readonly mime: AttachmentMime;
  readonly sizeBytes: number | undefined;
  /** Undefined for a file that is not on the server yet. */
  readonly onOpen?: () => void;
}) {
  const t = useT();
  const { color } = useTheme();
  const size = useFileSize();
  const pdf = mime === 'application/pdf';
  const meta =
    sizeBytes === undefined
      ? pdf
        ? undefined
        : t(KIND[mime] ?? 'chat.thread.file')
      : size(sizeBytes);
  const row = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.space['3'],
    paddingHorizontal: tokens.space['3'],
    paddingVertical: tokens.space['2'],
    borderRadius: tokens.radius.xl,
    borderWidth: tokens.borderWidth.hairline,
    borderColor: color.border,
    backgroundColor: color.surface,
  } as const;
  const content = (
    <>
      {pdf ? (
        <View
          style={{
            width: tokens.media.md,
            height: tokens.media.md,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: tokens.radius.md,
            backgroundColor: color['surface-strong'],
          }}
        >
          <Text variant="micro" weight="bold" tone="muted">
            {t('chat.pdf')}
          </Text>
        </View>
      ) : (
        <IconTile icon={{ name: KIND[mime] === undefined ? 'file' : 'image' }} size="md" />
      )}
      <View style={{ flexShrink: 1, minWidth: 0 }}>
        <Text variant="callout" weight="medium" numberOfLines={1}>
          {name}
        </Text>
        {meta === undefined ? null : (
          <Text variant="micro" tone="muted">
            {meta}
          </Text>
        )}
      </View>
    </>
  );
  return onOpen === undefined ? (
    <View style={row}>{content}</View>
  ) : (
    <PressArea
      label={t('chat.thread.openFile')}
      value={meta === undefined ? name : `${name}, ${meta}`}
      style={row}
      onPress={onOpen}
    >
      {content}
    </PressArea>
  );
}
