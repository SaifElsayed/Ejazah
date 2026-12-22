// T058 (FR-152, FR-VERIFY-7, FR-PAYG-13): the approved state of the status screen, shown once
// after the approval. Owner's decisions at the conflict check of B11b (note under T058): the three
// next steps are drawn; the packages step opens the packages tab (its locked state exists since
// T034); the public profile (Phase 2) is told, not linked, until its screen exists. Since B15
// (T078, FR-190) the payout step and the primary «إعداد حساب الاستلام» open the payout, which
// immediately follows the approval; the ghost «إكمال الملف العام أولًا» waits for its screen. Each
// marks the screen shown (`markApprovedShown`) before it leaves.
// 002:T243 (diff D #11; frame te13): the solid mark over the title and its line, the steps numbered in
// circles. The payout stays first (FR-190), its circle filled; the frame drew the profile first.
import { type Href, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Banner,
  Button,
  IconTile,
  List,
  ListRow,
  Text,
} from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { StackScreen } from '../../../shared/screen';
import { PAYOUT_ROUTE } from '../../payout';
import { useApplicationActions } from '../api';

const STEPS = [
  {
    title: 'teacher.application.approved.payout',
    hint: 'teacher.application.approved.payoutHint',
    route: PAYOUT_ROUTE,
  },
  {
    title: 'teacher.application.approved.profile',
    hint: 'teacher.application.approved.profileHint',
  },
  {
    title: 'teacher.application.approved.packages',
    hint: 'teacher.application.approved.packagesHint',
    route: '/(teacher)/(tabs)/packages',
  },
] as const satisfies readonly { title: MessageKey; hint: MessageKey; route?: Href }[];

/** A step's number in its circle (`.stp-n`), filled on the step to do first. */
function StepNumber({ number, first }: { readonly number: string; readonly first: boolean }) {
  const { color } = useTheme();
  return (
    <View
      testID="step-circle"
      style={{
        width: tokens.media.xs,
        height: tokens.media.xs,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: tokens.radius.full,
        borderWidth: tokens.borderWidth.hairline,
        borderColor: color[first ? 'primary' : 'border-strong'],
        backgroundColor: first ? color.primary : 'transparent',
      }}
    >
      <Text variant="caption" weight="bold" tone={first ? 'on-primary' : 'muted'}>
        {number}
      </Text>
    </View>
  );
}

export function ApplicationApproved() {
  const t = useT();
  const format = useFormatters();
  const actions = useApplicationActions();
  const [leaving, setLeaving] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  async function leaveFor(route: Href): Promise<void> {
    setLeaving(true);
    setFailure(null);
    try {
      await actions.markApprovedShown();
      router.replace(route);
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setLeaving(false);
    }
  }

  return (
    <StackScreen
      header={<View style={{ height: tokens.space['6'] }} />}
      footer={
        <ActionBar>
          <Button
            label={t('teacher.application.approved.setupPayout')}
            layout="block"
            loading={leaving}
            disabled={leaving}
            onPress={() => void leaveFor(PAYOUT_ROUTE)}
          />
        </ActionBar>
      }
    >
      <View style={{ gap: tokens.space['2'] }}>
        <IconTile icon={{ name: 'circle-check', size: 'lg' }} tone="primary" size="xl" />
        <View accessible accessibilityRole="header">
          <Text variant="title-2">{t('teacher.application.approved.title')}</Text>
        </View>
        <Text tone="muted">{t('teacher.application.approved.lede')}</Text>
      </View>
      <View accessibilityLabel={t('teacher.application.approved.a11y.steps')}>
        <List>
          {STEPS.map((step, index) => (
            <ListRow
              key={step.title}
              leading={<StepNumber number={format.number(index + 1)} first={index === 0} />}
              label={
                <View style={{ gap: tokens.space['1'] }}>
                  <Text weight="medium">{t(step.title)}</Text>
                  <Text variant="caption" tone="muted">
                    {t(step.hint)}
                  </Text>
                </View>
              }
              {...('route' in step ? { onPress: () => void leaveFor(step.route) } : {})}
            />
          ))}
        </List>
      </View>
      {failure !== null ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      ) : null}
    </StackScreen>
  );
}
