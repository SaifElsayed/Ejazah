// T045 (FR-358; the note under T045 of 2026-11-02): the checkout's countdown line in the action bar,
// «أكمل الدفع خلال 8:12» after a clock (`.action-bar__note` on the Checkout board), composed of the
// Icon and Text primitives with no contract of its own. The seconds are `useSecondsLeft`'s.
import { View } from 'react-native';

import { Icon, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';

/** Holds the time's place in the sentence. */
const TIME = '\u0000';

export function PayWithin({ seconds }: { readonly seconds: number }) {
  const t = useT();
  const format = useFormatters();
  // The words around the time, which alone is bold and in the warning's colour (`.cd`).
  const [before = '', after = ''] = t('student.checkout.payWithin', { time: TIME }).split(TIME);
  return (
    <Text variant="caption" tone="muted" align="center">
      {before}
      <Text variant="caption" weight="bold" tone="warning">
        {format.countdown(seconds)}
      </Text>
      {after}
    </Text>
  );
}
