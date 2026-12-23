// T193 (the owner's decisions of 2026-12-08): the photo of both roles' profile editors. The avatar with
// «تغيير الصورة», which opens a sheet, «معرض الصور» and «التقاط صورة», and no avatar to choose; the
// photo is uploaded at once and shown by the link the upload answers. The editor says the failure and
// holds «حفظ» while the photo goes up.
// 002:T263 (SRS DEC-172): with a photo set, the sheet ends with «حذف الصورة», asked once more before it is
// done, and the photo itself opens over the whole screen, the pencil there opening the same sheet.
import { useState } from 'react';
import { View } from 'react-native';

import {
  Avatar,
  Button,
  Dialog,
  IconButton,
  PhotoViewer,
  PressArea,
  Sheet,
  Spinner,
  TextLink,
} from '../../../../design/primitives';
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
  /** Reads the account again, for a fresh link to its photo. */
  readonly refresh: () => void;
  /** Takes the photo off the account. */
  readonly remove: () => Promise<void>;
  /** While the photo goes up or is taken off. */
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
  refresh,
  upload,
  remove,
  uploading,
  onUploading,
  onFailure,
  beside = false,
}: ProfilePhotoProps) {
  const t = useT();
  const [open, setOpen] = useState<'choices' | 'removal' | 'photo' | null>(null);
  /** What was done here: the link to a new photo, or null once the photo was taken off. */
  const [changed, setChanged] = useState<string | null | undefined>(undefined);

  const change = (pick: () => Promise<LocalPhoto | null>) =>
    act(async () => {
      const picked = await pick();
      if (picked === null) return;
      onUploading(true);
      setChanged(await upload(picked));
    });

  const takeOff = () =>
    act(async () => {
      onUploading(true);
      await remove();
      setChanged(null);
    });

  async function act(work: () => Promise<void>): Promise<void> {
    setOpen(null);
    onFailure(null);
    try {
      await work();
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

  const image = changed === undefined ? imageUri : (changed ?? undefined);
  const close = () => setOpen(null);
  /** The link to a photo uploaded here ends with time too: the retry goes back to the account's own. */
  const readAgain = () => {
    setChanged(undefined);
    refresh();
  };
  return (
    <View
      style={
        beside
          ? { flexDirection: 'row', alignItems: 'center', gap: tokens.space['4'] }
          : { alignItems: 'center', gap: tokens.space['1'] }
      }
    >
      {image === undefined ? (
        <Avatar initials={initials} size="xl" />
      ) : (
        <PressArea
          label={t('account.photo.view')}
          style={{ borderRadius: tokens.radius.full }}
          onPress={() => setOpen('photo')}
        >
          <Avatar initials={initials} size="xl" imageUri={image} />
        </PressArea>
      )}
      {uploading ? (
        <Spinner />
      ) : (
        <View>
          <TextLink
            label={label}
            {...(beside ? { icon: { name: 'upload', size: 'sm' } } : {})}
            onPress={() => setOpen('choices')}
          />
        </View>
      )}
      <Sheet open={open === 'choices'} onClose={close} title={label}>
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
          {image === undefined ? null : (
            <Button
              label={t('account.photo.remove')}
              variant="danger"
              icon={{ name: 'trash' }}
              layout="block"
              onPress={() => setOpen('removal')}
            />
          )}
        </View>
      </Sheet>
      <Dialog
        open={open === 'removal'}
        title={t('account.photo.removeTitle')}
        actions={[
          { label: t('common.action.cancel'), variant: 'secondary', onPress: close },
          { label: t('common.action.delete'), variant: 'danger', onPress: () => void takeOff() },
        ]}
      >
        {t('account.photo.removeBody')}
      </Dialog>
      {open === 'photo' && image !== undefined ? (
        <PhotoViewer
          imageUri={image}
          title={t('account.photo.yours')}
          onClose={close}
          onRetry={readAgain}
          trailing={
            uploading ? undefined : (
              <IconButton
                icon={{ name: 'pencil' }}
                variant="surface"
                accessibilityLabel={label}
                onPress={() => setOpen('choices')}
              />
            )
          }
        />
      ) : null}
    </View>
  );
}
