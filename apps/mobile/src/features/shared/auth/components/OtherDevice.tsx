// 002:T285 (SRS DEC-190; FR-135 as amended; frames 5 and 6 of the owner's picture, 2026-12-24): the phone a
// person signs in on while their account is open on another. A sheet over the page says the other
// device is asked and looks for its answer, `LOOK_EVERY_MS` apart, until the sign-in goes in (the guard
// then lands the session), is refused, or is over. «إلغاء», ✕, a pull or Android's back takes the
// request back.
//
// A look that fails says nothing of the request, whose end is the server's: with no connection the
// sheet stays and looks again. Refused, a password account is led to the reset, which ends every
// session; one of Google or Apple has no password to reset, so it is led to the support, whose
// panel ends them (`users.signOutEverywhere`). An account in a lesson is told to try after it.
import { useEffect } from 'react';
import { View } from 'react-native';

import { Banner, Button, Icon, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { openPage } from '../../../../lib/navigate';
import { useWriteToSupport } from '../../account/support';
import { type HeldSignIn, useAuthApi } from '../api';

/**
 * Between two looks: an answer is seen within three seconds, and twenty looks a minute stay under the
 * limit they count (`rate_limit_token_refresh`, 30 a minute as seeded).
 */
export const LOOK_EVERY_MS = 3_000;

export interface OtherDeviceProps {
  /** What the sign-in came to; null when nothing holds it. */
  readonly held: HeldSignIn | null;
  /** How the person signed in: only a password account can reset one. */
  readonly by: 'password' | 'provider';
  readonly onHeld: (held: HeldSignIn | null) => void;
  /** The request is over with no answer to it: the page says to sign in again. */
  readonly onEnded: () => void;
}

export function OtherDevice({ held, by, onHeld, onEnded }: OtherDeviceProps) {
  const auth = useAuthApi();
  const attempt = held?.kind === 'waiting' ? held.attempt : null;

  useEffect(() => {
    if (attempt === null) return undefined;
    let left = false;
    let timer: ReturnType<typeof setTimeout>;
    const lookLater = () => {
      timer = setTimeout(() => void look(), LOOK_EVERY_MS);
    };
    const look = async () => {
      const answer = await auth.answerTo(attempt);
      if (left || answer === 'session') return;
      if (answer === 'waiting') lookLater();
      else if (answer === 'ended') {
        onHeld(null);
        onEnded();
      } else onHeld({ kind: answer });
    };
    lookLater();
    return () => {
      left = true;
      clearTimeout(timer);
    };
    // The page's two callbacks are made on every render and only set its state; the wait is the attempt's.
  }, [attempt, auth]);

  if (held === null) return null;
  if (held.kind === 'waiting') {
    return (
      <Waiting
        onCancel={() => {
          void auth.stopWaiting(held.attempt);
          onHeld(null);
        }}
      />
    );
  }
  return <Refused reason={held.kind} by={by} onClose={() => onHeld(null)} />;
}

function Waiting({ onCancel }: { readonly onCancel: () => void }) {
  const t = useT();
  return (
    <Sheet open onClose={onCancel} title={t('auth.otherDevice.waitingTitle')}>
      <View style={{ alignItems: 'center', paddingVertical: tokens.space['2'] }}>
        <Icon name="smartphone" size="xl" tone="primary" />
      </View>
      <Text tone="muted" align="center">
        {t('auth.otherDevice.waiting')}
      </Text>
      <Button label={t('common.action.cancel')} variant="ghost" layout="block" onPress={onCancel} />
    </Sheet>
  );
}

function Refused({
  reason,
  by,
  onClose,
}: {
  readonly reason: 'declined' | 'in_lesson';
  readonly by: 'password' | 'provider';
  readonly onClose: () => void;
}) {
  const t = useT();
  const support = useWriteToSupport();
  const words =
    reason === 'in_lesson'
      ? t('auth.otherDevice.inLesson')
      : by === 'password'
        ? t('auth.otherDevice.refused')
        : t('auth.otherDevice.refusedProvider');
  return (
    <Sheet open onClose={onClose} title={t('auth.otherDevice.refusedTitle')}>
      <Text tone="muted">{words}</Text>
      {support.failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(support.failure.key, support.failure.values)}
        </Banner>
      )}
      <View style={{ gap: tokens.space['2'] }}>
        {reason === 'in_lesson' ? null : by === 'password' ? (
          <Button
            label={t('auth.otherDevice.reset')}
            layout="block"
            onPress={() => {
              onClose();
              openPage('/(auth)/forgot-password');
            }}
          />
        ) : (
          <Button
            label={t('auth.otherDevice.contactSupport')}
            layout="block"
            onPress={support.write}
          />
        )}
        <Button label={t('common.action.close')} variant="ghost" layout="block" onPress={onClose} />
      </View>
    </Sheet>
  );
}
