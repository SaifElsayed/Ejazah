// T050 (FR-AUTH-1, FR-AUTH-7): the email sign-in and its error state (EmailSignIn,
// EmailSignInError). One sentence for a wrong address or password, never which of the two
// (`SIGN_IN_FAILED`), announced under the password; any other failure is the generic banner.
// R1 T202 (lane G1's Q3; frame «الدخول: النقلة عند الضغط على البريد», keyframes `wtBf`, `wtBf2`,
// `wtBf3`): the page fades in (the (auth) stack's `animation: 'fade'`) as the welcome's logo
// leaves, and its email field, password field and forgotten-password link each rise into place,
// as `useRise` says.
// 002:T232 (diff A G3, G4; frames «الدخول بالبريد», «الدخول: البريد أو كلمة المرور غير صحيحة»): the bar
// holds the back arrow only, the title is centred at title-3 above the fields, and a wrong address
// or password is a danger banner above the fields, no field reddened.
// 002:T285 (SRS DEC-190): a sign-in the account's other device holds waits, or is refused, in a sheet over
// the page (`OtherDevice`).
import { emailAddress } from '@ijazah/contracts';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';

import {
  ActionBar,
  Banner,
  Button,
  Field,
  InlineLink,
  Input,
  InputGroup,
  Text,
  TextLink,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { errorCodeOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { openPage } from '../../../../lib/navigate';
import { BackBar, StackScreen } from '../../screen';
import { type HeldSignIn, useAuthApi } from '../api';
import { OtherDevice } from '../components/OtherDevice';

export function EmailSignIn() {
  const t = useT();
  const auth = useAuthApi();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'credentials' | ErrorMessage | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [held, setHeld] = useState<HeldSignIn | null>(null);
  const rise = useRise();

  const submit = async () => {
    setError(null);
    // L6-6: a mistyped address is said under its field, as the sign-up and the reset say it.
    const wrong = !emailAddress.safeParse(email.trim()).success;
    setInvalid(wrong);
    if (wrong) return;
    setBusy(true);
    try {
      const outcome = await auth.emailSignIn(email.trim(), password);
      if (outcome.kind !== 'session') setHeld(outcome);
    } catch (caught: unknown) {
      setError(
        errorCodeOf(caught) === 'SIGN_IN_FAILED'
          ? 'credentials'
          : genericErrorKey(caught, 'common.state.actionError'),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <StackScreen
      header={<BackBar onPress={() => router.back()} />}
      footer={
        <ActionBar>
          <Button
            label={t('auth.emailSignIn.signIn')}
            layout="block"
            loading={busy}
            disabled={busy || email.trim() === '' || password === ''}
            onPress={() => void submit()}
          />
          <Text variant="callout" tone="muted" align="center">
            {t('auth.emailSignIn.noAccount')}{' '}
            <InlineLink
              label={t('auth.emailSignIn.createAccount')}
              onPress={() => openPage('/(auth)/email-sign-up')}
            />
          </Text>
        </ActionBar>
      }
    >
      <View accessible accessibilityRole="header">
        <Text variant="title-3" align="center">
          {t('auth.emailSignIn.title')}
        </Text>
      </View>
      {error !== null ? (
        // Read out as soon as it appears, as the line under the password was.
        <View accessible accessibilityRole="alert" accessibilityLiveRegion="assertive">
          <Banner icon={{ name: 'alert-circle' }} tone="danger">
            {error === 'credentials'
              ? t('auth.emailSignIn.error.invalidCredentials')
              : t(error.key, error.values)}
          </Banner>
        </View>
      ) : null}
      <Animated.View testID="sign-in-rise-0" style={rise[0]}>
        <Field
          label={t('auth.field.email')}
          {...(invalid ? { error: t('auth.field.emailInvalid') } : {})}
        >
          <Input value={email} onChangeText={setEmail} keyboard="email" ltr />
        </Field>
      </Animated.View>
      <View style={{ gap: tokens.space['2'] }}>
        <Animated.View testID="sign-in-rise-1" style={rise[1]}>
          <Field label={t('auth.field.password')}>
            <InputGroup
              value={password}
              onChangeText={setPassword}
              secure={!shown}
              ltr
              trailing={{
                icon: { name: shown ? 'eye-off' : 'eye' },
                accessibilityLabel: t('auth.emailSignIn.a11y.showPassword'),
                onPress: () => setShown((value) => !value),
              }}
            />
          </Field>
        </Animated.View>
        <Animated.View testID="sign-in-rise-2" style={[{ alignSelf: 'flex-start' }, rise[2]]}>
          <TextLink
            label={t('auth.emailSignIn.forgotPassword')}
            onPress={() => openPage('/(auth)/forgot-password')}
          />
        </Animated.View>
      </View>
      <OtherDevice
        held={held}
        by="password"
        onHeld={setHeld}
        onEnded={() => setError({ key: 'auth.otherDevice.ended' })}
      />
    </StackScreen>
  );
}

const { motion, easing } = tokens;
/** The pieces that rise: the email field, the password field, the forgotten-password link. */
const RISE_PIECES = 3;

/**
 * The pieces rising as the page appears: each from `motion.rise-distance` below into place over
 * `motion.rise-duration`, `motion.rise-stagger` after the one before, on `easing.rise`; with
 * reduce-motion on, in place at once.
 */
function useRise() {
  const values = useRef(Array.from({ length: RISE_PIECES }, () => new Animated.Value(0))).current;
  useEffect(() => {
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (cancelled) return;
      values.forEach((value, at) => {
        if (reduced) {
          value.setValue(1);
          return;
        }
        Animated.timing(value, {
          toValue: 1,
          duration: motion['rise-duration'],
          delay: at * motion['rise-stagger'],
          easing: Easing.bezier(...easing.rise),
          useNativeDriver: true,
        }).start();
      });
    });
    return () => {
      cancelled = true;
      for (const value of values) value.stopAnimation();
    };
  }, [values]);
  return useMemo(
    () =>
      values.map((value) => ({
        transform: [
          {
            translateY: value.interpolate({
              inputRange: [0, 1],
              outputRange: [motion['rise-distance'], 0],
            }),
          },
        ],
      })),
    [values],
  );
}
