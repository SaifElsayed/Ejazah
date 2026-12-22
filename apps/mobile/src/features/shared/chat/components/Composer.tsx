// 002:T242 (diff C G12, G13; frames st100, st103, st104): the message box as one rounded pill holding
// the send, the field and the clip, in the frame's order. The clip opens the small menu, «الكاميرا»
// and «الملفات», over itself. The words of a refused message or file stand over the pill; a message
// that did not go is the thread's (`unsent.ts`), and leaves the field.
import { type ReactNode, useRef, useState } from 'react';
import { useWindowDimensions, View, type ViewInstance } from 'react-native';

import { Banner, IconButton, Input, Menu, Spinner, Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useDirection } from '../../../../lib/direction';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useChatAttach, useChatAttachmentsOn, useChatSend } from '../api';
import type { ChatFileSource } from '../pick';

/** Half of one line's pill, so the ends stay round and a field of several lines keeps its corners. */
const PILL_RADIUS = tokens.size.touch / 2 + tokens.space['1'];

export function Composer({ enrollmentId }: { readonly enrollmentId: string }) {
  const t = useT();
  const { color } = useTheme();
  const [draft, setDraft] = useState('');
  const sender = useChatSend(enrollmentId);
  const attacher = useChatAttach(enrollmentId);
  const attachmentsOn = useChatAttachmentsOn();
  const send = async () => {
    const sent = draft;
    if (await sender.send(sent)) setDraft((now) => (now === sent ? '' : now));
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
      <View
        testID="chat-composer"
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          padding: tokens.space['1'],
          borderRadius: PILL_RADIUS,
          borderWidth: tokens.borderWidth.hairline,
          borderColor: color.border,
          backgroundColor: color['surface-raised'],
        }}
      >
        <Round>
          <IconButton
            icon={{ name: 'arrow-up' }}
            variant="primary"
            accessibilityLabel={t('chat.a11y.send')}
            disabled={sender.busy || !sender.canSend(draft)}
            onPress={() => void send()}
          />
        </Round>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Input
            value={draft}
            onChangeText={setDraft}
            placeholder={t('chat.placeholder')}
            accessibilityLabel={t('chat.message')}
            size="md"
            multiline
            bare
          />
        </View>
        {attacher.busy ? (
          <View
            style={{
              width: tokens.size.touch,
              height: tokens.size.touch,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Spinner size="sm" />
          </View>
        ) : attachmentsOn ? (
          <Clip onChoose={(source) => void attacher.attach(source)} />
        ) : null}
      </View>
    </View>
  );
}

/** The pill's two buttons are round. */
function Round({ children }: { readonly children: ReactNode }) {
  return <View style={{ borderRadius: tokens.radius.full, overflow: 'hidden' }}>{children}</View>;
}

const SOURCE_ICON = { camera: 'camera', files: 'file' } as const;

/** «إرفاق ملف»: the small menu over the clip, as the chat's «⋮» opens its own. */
function Clip({ onChoose }: { readonly onChoose: (source: ChatFileSource) => void }) {
  const t = useT();
  const { isRTL } = useDirection();
  const window = useWindowDimensions();
  const clip = useRef<ViewInstance>(null);
  const [menuAt, setMenuAt] = useState<{ top: number; end: number } | null>(null);
  const items = (['camera', 'files'] as const).map((source) => ({
    label: t(`chat.thread.${source}`),
    leadingIcon: SOURCE_ICON[source],
    onPress: () => onChoose(source),
  }));
  const open = () => {
    setMenuAt({ top: 0, end: 0 });
    const height = items.length * tokens.size.touch + 2 * tokens.space['2'];
    clip.current?.measureInWindow((x, y, width) =>
      setMenuAt({
        top: y - height - tokens.space['2'],
        end: isRTL ? x : window.width - x - width,
      }),
    );
  };
  return (
    <>
      <View ref={clip} collapsable={false}>
        <Round>
          <IconButton
            icon={{ name: 'paperclip' }}
            accessibilityLabel={t('chat.thread.attach')}
            onPress={open}
          />
        </Round>
      </View>
      <Menu
        open={menuAt !== null}
        onClose={() => setMenuAt(null)}
        anchor={menuAt ?? { top: 0, end: 0 }}
        items={items}
      />
    </>
  );
}

/** The words of an action's last failure, or nothing. */
export function Failure({ error }: { readonly error: ErrorMessage | null }) {
  const t = useT();
  if (error === null) return null;
  return (
    <Banner icon={{ name: 'alert-circle' }} tone="danger">
      {t(error.key, error.values)}
    </Banner>
  );
}
