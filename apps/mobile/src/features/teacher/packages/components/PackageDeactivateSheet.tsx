// T021 (FR-311, FR-314): pausing a package asks first (screens.md §13, PackageDeactivateSheet). The
// title names the package by its short form «{subject} · {sessions}»; the text says it leaves the
// profile while its ongoing enrollments continue (with none, that line is left out: the owner's
// decision of 2026-11-02, B26), and that it can be activated again. «إيقاف الباقة»
// sends `isActive: false`; a failure says so in the sheet and keeps it open.
// 006:T020 (B-P4's conflict check): a programme package, with no count, is named «{subject} · برنامج
// الإجازة».
// 003:T143 (the notes item 50ض2; the owner's second review, 2026-12-13): the frame «إخفاء باقة عن
// الطلاب الجدد»: its words («… يستمران كما هما، ويمكنك إظهارها متى شئت.»), «إخفاء الباقة» its
// primary button and «إلغاء»; no picture above the words. The name is the card's (`usePackageName`).
import type { TeacherPackage } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { usePackageActions } from '../api';
import { usePackageName } from './PackageCard';

export function PackageDeactivateSheet({
  item,
  onClose,
}: {
  /** The package to pause; the sheet is open while there is one. */
  readonly item: TeacherPackage | undefined;
  readonly onClose: () => void;
}) {
  const t = useT();
  const packageName = usePackageName();
  const actions = usePackageActions();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);

  async function pause(packageId: string): Promise<void> {
    setBusy(true);
    setFailure(null);
    try {
      await actions.update({ packageId, isActive: false });
      onClose();
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setBusy(false);
    }
  }

  const close = () => {
    setFailure(null);
    onClose();
  };

  return (
    <Sheet
      open={item !== undefined}
      onClose={close}
      {...(item === undefined
        ? {}
        : {
            title: t('teacher.packages.deactivateSheet.title', { package: packageName(item) }),
          })}
    >
      {item === undefined ? null : (
        <>
          <Text tone="muted">
            {item.activeEnrollmentCount === 0
              ? t('teacher.packages.deactivateSheet.textNoEnrollments')
              : t('teacher.packages.deactivateSheet.text', { count: item.activeEnrollmentCount })}
          </Text>
          {failure !== null ? (
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t(failure.key, failure.values)}
            </Banner>
          ) : null}
          <View style={{ gap: tokens.space['2'] }}>
            <Button
              label={t('teacher.packages.deactivateSheet.confirm')}
              variant="primary"
              layout="block"
              loading={busy}
              disabled={busy}
              onPress={() => void pause(item.id)}
            />
            <Button
              label={t('common.action.cancel')}
              variant="ghost"
              layout="block"
              disabled={busy}
              onPress={close}
            />
          </View>
        </>
      )}
    </Sheet>
  );
}
