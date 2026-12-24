// T050 (FR-AUTH-1 as ADR 0012 D1 rewrote it, FR-AUTH-5, FR-AUTH-12, FR-LOC-3): the welcome screen.
// The brand, the tagline and the two feature lines; then the ways in: Google, Apple on iOS only,
// email, and in a development build the stand-in. A returning person lands through the guard; a
// new one goes to Role; R1 T207 (DEC-138): a refusal names no method, it reads as any failure. T097: a new
// account refused as a banned person's lands on the signed-out banned state. T106: the root paints
// the theme's background, as StackScreen does for every other (auth) screen; the stack beneath
// draws React Navigation's light default. T201 (FR-AUTH-5, FR-LOC-3; FR-124 as amended): no
// language switch here; the app opens in the phone's language, changed from the settings.
// R1 T202 (frame «الدخول: النقلة عند الضغط على البريد»): the email sign-in page has no logo; the
// welcome's logo leaves with the welcome, as `useDeparture` says.
// R1 T207 (the owner's Q3 (a)): an onboarding whose last step answered ONBOARDING_TOKEN_INVALID starts
// over here, sent with `ONBOARDING_RESTART_PROBLEM`, and the welcome says «تعذّر إتمام التسجيل. ابدأ
// من جديد.» where a failed sign-in is said.
// 002:T232 (diff A G1, G2; frames «شاشة الدخول», «الدخول: حركة الشعار»): the full logo (T231's `Logo`,
// the mark with the word) centred at 150 and drawn in each time the welcome opens (nothing moves
// with reduce-motion on), the tagline centred at title-3, and three lines: the isnad (its icon
// gold), the gender and the two tracks (theirs grey).
// 002:T284 (SRS DEC-188): a phone left because its account was signed in on another device says so here,
// until a sign-in is tried.
// 002:T285 (SRS DEC-190): a sign-in the account's other device holds waits, or is refused, in a sheet over
// the welcome (`OtherDevice`).
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, View } from 'react-native';

import { ActionBar, Banner, Button, Icon, Logo, Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { openPage } from '../../../../lib/navigate';
import { useSession } from '../../../../lib/session';
import {
  BANNED_ROUTE,
  type HeldSignIn,
  ONBOARDING_RESTART_PROBLEM,
  type SignInProvider,
  useAuthApi,
} from '../api';
import { OtherDevice } from '../components/OtherDevice';
import { devSignInEnabled } from '../dev-sign-in';

export function Welcome() {
  const t = useT();
  const { color } = useTheme();
  const auth = useAuthApi();
  const [busy, setBusy] = useState<SignInProvider | null>(null);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const [held, setHeld] = useState<HeldSignIn | null>(null);
  const departure = useDeparture();
  const { problem } = useLocalSearchParams<{ problem?: string }>();
  const session = useSession();
  const [tried, setTried] = useState(false);
  const elsewhere =
    !tried && session.kind === 'signed-out' && session.because === 'signed_in_elsewhere';

  useEffect(() => {
    if (problem === ONBOARDING_RESTART_PROBLEM) setFailure({ key: 'onboarding.restart' });
  }, [problem]);

  const signIn = async (provider: SignInProvider) => {
    setFailure(null);
    setTried(true);
    setBusy(provider);
    try {
      const outcome = await auth.withProvider(provider);
      switch (outcome.kind) {
        case 'onboarding':
          openPage('/(auth)/role');
          break;
        case 'banned':
          router.replace(BANNED_ROUTE);
          break;
        case 'waiting':
        case 'declined':
        case 'in_lesson':
          setHeld(outcome);
          break;
        case 'session':
        case 'cancelled':
      }
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'auth.welcome.failed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <View
        style={{
          flex: 1,
          paddingHorizontal: tokens.layout.gutter,
          paddingTop: tokens.space['2'],
          gap: tokens.space['6'],
        }}
      >
        <View style={{ flex: 1, justifyContent: 'center', gap: tokens.space['4'] }}>
          {/* Its own box, so it shrinks about itself. */}
          <Animated.View testID="welcome-logo" style={[{ alignSelf: 'center' }, departure.logo]}>
            <Logo variant="word" size={LOGO_SIZE} animated />
          </Animated.View>
          <Animated.View style={[{ gap: tokens.space['5'] }, departure.words]}>
            <Text variant="title-3" align="center">
              {t('auth.welcome.tagline')}
            </Text>
            {/* The three as one group in the page's middle, their icons under each other. */}
            <View style={{ gap: tokens.space['3'], alignSelf: 'center', maxWidth: '100%' }}>
              <Feature icon="award" tone="accent" text={t('auth.welcome.feature.isnad')} />
              <Feature icon="users" tone="muted" text={t('auth.welcome.feature.gender')} />
              <Feature icon="split" tone="muted" text={t('auth.welcome.feature.tracks')} />
            </View>
          </Animated.View>
        </View>
        {failure !== null ? (
          // Clear of the foot, which fades the end of the page.
          <View style={{ paddingBottom: tokens.layout.fade }}>
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t(failure.key, failure.values)}
            </Banner>
          </View>
        ) : elsewhere ? (
          <View style={{ paddingBottom: tokens.layout.fade }}>
            <Banner icon={{ name: 'smartphone' }} tone="warning">
              {t('auth.welcome.elsewhere')}
            </Banner>
          </View>
        ) : null}
      </View>
      <Animated.View style={departure.ways}>
        <ActionBar>
          <Button
            label={t('auth.welcome.google')}
            variant="google"
            icon={{ name: 'google', fill: 'solid' }}
            layout="block"
            loading={busy === 'google'}
            disabled={busy !== null}
            onPress={() => void signIn('google')}
          />
          {Platform.OS === 'ios' ? (
            <Button
              label={t('auth.welcome.apple')}
              variant="apple"
              icon={{ name: 'apple', fill: 'solid' }}
              layout="block"
              loading={busy === 'apple'}
              disabled={busy !== null}
              onPress={() => void signIn('apple')}
            />
          ) : null}
          <Button
            label={t('auth.welcome.email')}
            variant="secondary"
            icon={{ name: 'mail' }}
            layout="block"
            disabled={busy !== null}
            onPress={() => departure.leave(() => openPage('/(auth)/email-sign-in'))}
          />
          {devSignInEnabled() ? (
            <Button
              label={t('auth.welcome.devSignIn')}
              variant="ghost"
              layout="block"
              loading={busy === 'dev'}
              disabled={busy !== null}
              onPress={() => void signIn('dev')}
            />
          ) : null}
        </ActionBar>
      </Animated.View>
      <OtherDevice
        held={held}
        by="provider"
        onHeld={setHeld}
        onEnded={() => setFailure({ key: 'auth.otherDevice.ended' })}
      />
    </View>
  );
}

// The frame's keyframes: the logo (`wtL`) rises 117 and shrinks to 0.56, where the next page's
// header would hold it, and fades, from 30 % to 37 % of a 7 s loop (490 ms) on (0.3, 0, 0.2, 1); the
// words (`wtF`) are gone by 350 ms and the ways in (`wtY`) by 210 ms of it. R1 T202 (ADR 0030 D4;
// lane G1's Q2): the numbers are the tokens' `motion.leave-*` and `easing.leave`.
const { motion, easing } = tokens;
const DEPARTURE = {
  ms: motion['leave-duration'],
  rise: -motion['leave-rise'],
  scale: motion['leave-scale'],
  easing: easing.leave,
  wordsGone: motion['leave-words-gone'] / motion['leave-duration'],
  waysGone: motion['leave-ways-gone'] / motion['leave-duration'],
} as const;

/**
 * The welcome leaving for the email sign-in: `leave(then)` moves the logo out as drawn, then calls
 * `then`; with reduce-motion on nothing moves and `then` runs at once. Shown again, the welcome comes
 * back the way it left.
 */
function useDeparture() {
  const progress = useRef(new Animated.Value(0)).current;
  const leaving = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!leaving.current) {
        progress.setValue(0);
        return;
      }
      // T260: back from the email sign-in it comes in as it left, not at once.
      leaving.current = false;
      Animated.timing(progress, {
        toValue: 0,
        duration: DEPARTURE.ms,
        easing: Easing.bezier(...DEPARTURE.easing),
        useNativeDriver: true,
      }).start();
    }, [progress]),
  );
  const leave = (then: () => void) => {
    if (leaving.current) return;
    leaving.current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (reduced) {
        then();
        return;
      }
      Animated.timing(progress, {
        toValue: 1,
        duration: DEPARTURE.ms,
        easing: Easing.bezier(...DEPARTURE.easing),
        useNativeDriver: true,
      }).start(() => then());
    });
  };
  const styles = useMemo(() => {
    const fade = (gone: number) =>
      progress.interpolate({ inputRange: [0, gone], outputRange: [1, 0], extrapolate: 'clamp' });
    return {
      logo: {
        opacity: fade(1),
        transform: [
          {
            translateY: progress.interpolate({
              inputRange: [0, 1],
              outputRange: [0, DEPARTURE.rise],
            }),
          },
          {
            scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1, DEPARTURE.scale] }),
          },
        ],
      },
      words: { opacity: fade(DEPARTURE.wordsGone) },
      ways: { opacity: fade(DEPARTURE.waysGone) },
    };
  }, [progress]);
  return { leave, ...styles };
}

/** The welcome's logo across, in the frame (`.n .wla-l`, 150). */
const LOGO_SIZE = 150;

function Feature({
  icon,
  tone,
  text,
}: {
  readonly icon: 'award' | 'users' | 'split';
  readonly tone: 'accent' | 'muted';
  readonly text: string;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['3'] }}>
      <Icon name={icon} tone={tone} />
      <View style={{ flexShrink: 1, minWidth: 0 }}>
        <Text tone="muted">{text}</Text>
      </View>
    </View>
  );
}
