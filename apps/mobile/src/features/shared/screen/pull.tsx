// 002:T280 (the owner, 2026-12-23): pulling a page down reads it again under the platform's own circle.
// On sixteen pages that show what others may change (both homes, «مطلوب منك», the lists, the
// enrollment's page, the certificates, the notifications, the times, the dues, the application); never
// on one that is written on, the payment, the room, the chat or the settings.
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { RefreshControl, type RefreshControlProps } from 'react-native';

import { useTheme } from '../../../design/theme';
import { useOnline } from '../../../lib/online';

/**
 * A scroll's `refreshControl`: what is on the screen, and under it, is read again. It turns until every
 * read has answered or failed, and never with no connection, where a read waits for one and the page
 * says so itself.
 */
export function PullDown(scroll: Partial<RefreshControlProps>) {
  const { color } = useTheme();
  const queries = useQueryClient();
  const online = useOnline();
  const [reading, setReading] = useState(false);
  const read = async () => {
    setReading(true);
    await queries.refetchQueries({ type: 'active' }, { cancelRefetch: false });
    setReading(false);
  };
  return (
    // The scroll hands its frame to the control it is given (Android draws the control around it).
    <RefreshControl
      {...scroll}
      refreshing={reading && online}
      onRefresh={() => void read()}
      colors={[color.primary]}
      tintColor={color.primary}
      progressBackgroundColor={color['surface-raised']}
    />
  );
}
