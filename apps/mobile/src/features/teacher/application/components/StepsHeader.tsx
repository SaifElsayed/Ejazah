// T058: the head of the application steps (`ApplySubjects`, `ApplyDocuments`, `ApplyIjazah`): the
// back arrow where there is a screen to go back to (a first application starts here after the
// onboarding, with none), and the step indicator.
// 002:T209: the steps are المسارات, الوثائق and الإجازة; with مسار الحفظ alone the ijazah step is
// skipped, so the indicator has two.
// 002:T243 (diff D #1–#3; frames te4–te6, `apst`): «طلب الانضمام كمعلم» in the bar, then «الخطوة n من
// 3» over the named segments (T231's step header).
import { router } from 'expo-router';
import { View } from 'react-native';

import { AppHeader, BarHeader, StepHeader } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { asksIjazahs, useApplicationDraft } from '../draft';

export function StepsHeader({ current }: { readonly current: 0 | 1 | 2 }) {
  const t = useT();
  const draft = useApplicationDraft();
  const title = t('teacher.application.tracks.title');
  const steps = [
    t('teacher.application.steps.tracks'),
    t('teacher.application.steps.documents'),
    ...(asksIjazahs(draft) || current === 2 ? [t('teacher.application.steps.ijazahs')] : []),
  ];
  return (
    <View>
      {router.canGoBack() ? (
        <BarHeader title={title} back={{ kind: 'back', onPress: () => router.back() }} />
      ) : (
        <AppHeader title={title} />
      )}
      <View accessibilityLabel={t('teacher.application.steps.a11y')}>
        <StepHeader steps={steps} current={current + 1} />
      </View>
    </View>
  );
}
