// T051 (FR-AUTH-2 as ADR 0016 D1 rewrote it, FR-AUTH-12): the first step. One role per account,
// chosen once with no switcher. R1 T202 (FR-129 as amended): «طالب» is chosen first, so «التالي»
// goes on with it unless the person takes the other card; the chosen card is filled green, its words
// in the colour on the green (frame «اختيار الدور»).
// 002:T232 (diff A G3, G5; frame «اختيار الدور»): no step indicator; an empty bar, then the question at
// title-2 and the lede; each card's icon bare (`graduation-cap`, `presentation`), and «متابعة».
import { Redirect, router } from 'expo-router';
import { View } from 'react-native';

import { ActionBar, Button, RoleCard, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { openPage } from '../../../../lib/navigate';
import { BackBar, StackScreen } from '../../screen';
import { updateDraft, useDraft } from '../draft';

const ROLES = [
  {
    role: 'student',
    icon: 'graduation-cap',
    title: 'onboarding.role.student',
    hint: 'onboarding.role.studentHint',
  },
  {
    role: 'teacher',
    icon: 'presentation',
    title: 'onboarding.role.teacher',
    hint: 'onboarding.role.teacherHint',
  },
] as const satisfies readonly {
  role: 'student' | 'teacher';
  icon: 'graduation-cap' | 'presentation';
  title: MessageKey;
  hint: MessageKey;
}[];

/** The role the page opens on (R1 T202). */
const FIRST_CHOICE = 'student';

export function Role() {
  const t = useT();
  const draft = useDraft();
  if (draft === null) return <Redirect href="/(auth)/welcome" />;
  const chosen = draft.role ?? FIRST_CHOICE;
  return (
    <StackScreen
      header={<BackBar onPress={() => router.back()} />}
      footer={
        <ActionBar>
          <Button
            label={t('common.action.continue')}
            layout="block"
            onPress={() => {
              updateDraft({ role: chosen });
              openPage('/(auth)/profile');
            }}
          />
        </ActionBar>
      }
    >
      <View style={{ gap: tokens.space['2'] }}>
        <View accessible accessibilityRole="header">
          <Text variant="title-2">{t('onboarding.role.title')}</Text>
        </View>
        <Text tone="muted">{t('onboarding.role.lede')}</Text>
      </View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('onboarding.role.a11y.role')}
        style={{ gap: tokens.space['3'] }}
      >
        {ROLES.map(({ role, icon, title, hint }) => {
          return (
            <RoleCard
              key={role}
              icon={icon}
              title={t(title)}
              hint={t(hint)}
              selected={chosen === role}
              onPress={() => updateDraft({ role })}
            />
          );
        })}
      </View>
    </StackScreen>
  );
}
