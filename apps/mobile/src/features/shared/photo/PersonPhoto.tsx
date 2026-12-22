// 002:T263 (SRS DEC-172): an avatar whose photo opens over the whole screen at a press. With no photo
// it is the plain avatar of the initials, and nothing to press.
import { useState } from 'react';

import { Avatar, type AvatarProps, PhotoViewer, PressArea } from '../../../design/primitives';
import { tokens } from '../../../design/tokens';
import { useT } from '../../../i18n';

export interface PersonPhotoProps extends Pick<AvatarProps, 'initials' | 'imageUri' | 'size'> {
  /** Whose photo it is, the viewer's header. */
  readonly title: string;
}

export function PersonPhoto({ title, ...avatar }: PersonPhotoProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { imageUri } = avatar;
  if (imageUri === undefined) return <Avatar {...avatar} />;
  return (
    <>
      <PressArea
        label={t('account.photo.view')}
        style={{ borderRadius: tokens.radius.full }}
        onPress={() => setOpen(true)}
      >
        <Avatar {...avatar} />
      </PressArea>
      {open ? (
        <PhotoViewer imageUri={imageUri} title={title} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}
