// 003:T109 (SRS DEC-87, ADR 0025 D7; Q-B3 (a)): «نسخة تجريبية» while the server's payment mode is
// `test`, read from `platform.publicConfig`; nothing in `live`, and nothing while the mode is unread.
// 002:T260: at the foot of «حسابي» alone, for both roles, no longer over every screen.
//
// The mode is held here, not in the query cache.
//
// 003:T115 (PR #144's review, round 1, finding 3 (b)): the mode is read again each time the app
// comes back to the foreground (AppState `active`) and each time the connection returns, so a
// server moved to `live` takes the mark away from a running app. Each read asks the server:
// `client.publicConfig()` keeps its first answer for the launch. A read that fails keeps the mode
// last read.
import { type PublicConfig, publicConfigOutput } from '@ijazah/contracts';
import { onlineManager } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';

import { Badge } from '../../../design/primitives';
import { useT } from '../../../i18n';
import { useApi } from '../../../lib/api';

export function TestModeMark() {
  const t = useT();
  const { client } = useApi();
  const [mode, setMode] = useState<PublicConfig['paymentMode'] | undefined>(undefined);
  useEffect(() => {
    let unmounted = false;
    const read = () => {
      client.api.platform.publicConfig
        .query()
        .then((answer) => publicConfigOutput.parse(answer).paymentMode)
        .then(
          (paymentMode) => {
            if (!unmounted) setMode(paymentMode);
          },
          () => undefined,
        );
    };
    read();
    const unsubscribe = onlineManager.subscribe((online) => {
      if (online) read();
    });
    const foreground = AppState.addEventListener('change', (status) => {
      if (status === 'active') read();
    });
    return () => {
      unmounted = true;
      unsubscribe();
      foreground.remove();
    };
  }, [client]);
  if (mode !== 'test') return null;
  return (
    <View style={{ alignItems: 'center' }}>
      <Badge label={t('money.testMode.label')} tone="warning" pill />
    </View>
  );
}
