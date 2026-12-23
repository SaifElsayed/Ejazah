// T021, T069 (FR-315): what the teacher sees while not published, on the packages tab and on the
// availability tab alike. The warning leads to the payout, which draws the screen of its state
// (pending or rejected alike); a tappable warning is a warning card, as the application's request
// for a document is (R-MOBILE-6). The marker «غير منشورة» sits beside what students do not see.
// 003:T143 (the owner's second review, 2026-12-13): the frame «باقاتي: قبل التحقق من حساب الاستلام»'s
// banner: a warning with the payout's icon, the words, and the link «حساب الاستلام» to the payout.
import { View } from 'react-native';

import { Badge, Banner, Text, TextLink } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { openPage } from '../../../../lib/navigate';
import { PAYOUT_ROUTE } from '../../payout';

/** The warning to the payout; `text` names what students do not see. */
export function UnpublishedBanner({ text }: { readonly text: string }) {
  const t = useT();
  return (
    <Banner icon={{ name: 'landmark' }} tone="warning">
      <View style={{ gap: tokens.space['1'], alignItems: 'flex-start' }}>
        <Text variant="caption">{text}</Text>
        <TextLink
          label={t('teacher.packages.lockedLink')}
          variant="strong"
          tight
          onPress={() => openPage(PAYOUT_ROUTE)}
        />
      </View>
    </Banner>
  );
}

/** «غير منشورة», as its catalog's key says it. */
export function UnpublishedBadge({ label }: { readonly label: string }) {
  return <Badge label={label} tone="neutral" icon={{ name: 'eye-off', size: 'xs' }} />;
}
