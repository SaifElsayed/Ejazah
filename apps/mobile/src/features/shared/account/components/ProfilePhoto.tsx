// T193 (the owner's decisions of 2026-12-08): the photo of both roles' profile editors. The avatar with
// «تغيير الصورة», which opens a sheet, «معرض الصور» and «التقاط صورة», and no avatar to choose; the
// photo is uploaded at once and shown by the link the upload answers. The editor says the failure and
// holds «حفظ» while the photo goes up.
import { useState } from 'react';
import { View } from 'react-native';

import { Avatar, Button, Sheet, Spinner, TextLink } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { LocalPhoto } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { CameraRefused, pickGalleryPhoto, takePhoto } from '../../../../lib/files';

export interface ProfilePhotoProps {
  /** «تغيير الصورة», in the editor's own key. */
  readonly label: string;
  readonly initials: string;
  /** The photo the account has, until another is uploaded here. */
  readonly imageUri: string | undefined;
  /** Uploads the photo; the link to it. */
  readonly upload: (photo: LocalPhoto) => Promise<string>;
  readonly uploading: boolean;
  readonly onUploading: (uploading: boolean) => void;
  /** The words of a failure; null as another photo is chosen. */
  readonly onFailure: (failure: ErrorMessage | null) => void;
  /** The student's: the photo at the start and the link beside it; the teacher's is a centred public one. */
  readonly beside?: boolean;
}

export function ProfilePhoto({
  label,
  initials,
  imageUri,
  upload,
  uploading,
  onUploading,
  onFailure,
  beside = false,
}: ProfilePhotoProps) {
  const t = useT();
  const [choosing, setChoosing] = useState(false);
  const [uploaded, setUploaded] = useState<string | undefined>(undefined);

  async function change(pick: () => Promise<LocalPhoto | null>): Promise<void> {
    setChoosing(false);
    onFailure(null);
    try {
      const picked = await pick();
      if (picked === null) return;
      onUploading(true);
      setUploaded(await upload(picked));
    } catch (caught: unknown) {
      onFailure(
        caught instanceof CameraRefused
          ? { key: 'common.state.cameraRefused' }
          : genericErrorKey(caught, 'common.state.actionError'),
      );
    } finally {
      onUploading(false);
    }
  }

  const image = uploaded ?? imageUri;
  return (
    <View
      style={
        beside
          ? { flexDirection: 'row', alignItems: 'center', gap: tokens.space['4'] }
          : { alignItems: 'center', gap: tokens.space['1'] }
      }
    >
      <Avatar initials={initials} size="xl" {...(image === undefined ? {} : { imageUri: image })} />
      {uploading ? (
        <Spinner />
      ) : (
        <View>
          <TextLink
            label={label}
            {...(beside ? { icon: { name: 'upload', size: 'sm' } } : {})}
            onPress={() => setChoosing(true)}
          />
        </View>
      )}
      <Sheet open={choosing} onClose={() => setChoosing(false)} title={label}>
        <View style={{ gap: tokens.space['2'] }}>
          <Button
            label={t('account.photo.gallery')}
            variant="secondary"
            icon={{ name: 'image' }}
            layout="block"
            onPress={() => void change(pickGalleryPhoto)}
          />
          <Button
            label={t('account.photo.camera')}
            variant="secondary"
            icon={{ name: 'camera' }}
            layout="block"
            onPress={() => void change(takePhoto)}
          />
        </View>
      </Sheet>
    </View>
  );
}
