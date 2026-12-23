// T261 (FR-219): «حجم خط المحادثة», beside «المظهر»: small, medium or large; a choice applies at once.
import { DropRow } from '../../../../design/primitives';
import { type MessageKey, useT } from '../../../../i18n';
import {
  CHAT_TEXT_SIZES,
  type ChatTextSize,
  chooseChatTextSize,
  isChatTextSize,
  useChatTextSize,
} from '../../chat/text-size';

const SIZE_NAME: Readonly<Record<ChatTextSize, MessageKey>> = {
  small: 'account.chatTextSize.small',
  medium: 'account.chatTextSize.medium',
  large: 'account.chatTextSize.large',
};

export function ChatTextSizeRow() {
  const t = useT();
  return (
    <DropRow
      label={t('account.chatTextSize.title')}
      value={useChatTextSize()}
      options={CHAT_TEXT_SIZES.map((size) => ({ value: size, label: t(SIZE_NAME[size]) }))}
      onChange={(size) => {
        if (isChatTextSize(size)) chooseChatTextSize(size);
      }}
    />
  );
}
