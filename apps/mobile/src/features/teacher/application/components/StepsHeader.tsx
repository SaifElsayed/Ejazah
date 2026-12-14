// T058: the head of the application steps (`ApplySubjects`, `ApplyDocuments`, `ApplyIjazah`): the
// back arrow where there is a screen to go back to (a first application starts here after the
// onboarding, with none), and the step indicator.
// 002:T209: the steps are المسارات, الوثائق and الإجازة; with مسار الحفظ alone the ijazah step is
// skipped, so the indicator has two.
import { router } from 'expo-router';
import { View } from 'react-native';

import { Steps } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { BackBar } from '../../../shared/screen';
import { asksIjazahs, useApplicationDraft } from '../draft';

export function StepsHeader({ current }: { readonly current: 0 | 1 | 2 }) {
  const t = useT();
  const draft = useApplicationDraft();
  const steps = [
    t('teacher.application.steps.tracks'),
    t('teacher.application.steps.documents'),
    ...(asksIjazahs(draft) || current === 2 ? [t('teacher.application.steps.ijazahs')] : []),
  ];
  return (
    <View style={{ gap: tokens.space['3'], paddingBottom: tokens.space['2'] }}>
      {router.canGoBack() ? (
        <BackBar onPress={() => router.back()} />
      ) : (
        <View style={{ height: tokens.space['4'] }} />
      )}
      <View
        accessibilityLabel={t('teacher.application.steps.a11y')}
        style={{ paddingHorizontal: tokens.layout.gutter }}
      >
        <Steps steps={steps} current={current} />
      </View>
    </View>
  );
}
