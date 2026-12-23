// 002:T263 (SRS DEC-172; the owner, 2026-12-22, «لما يدوس عليها تفتح زي الواتس كده»): a person's photo over
// the whole screen, always on the dark scheme, whole and at its own shape. The arrow or Android's
// back closes it; the header's end holds what the caller gives (the owner of the photo's «تغيير الصورة»).
// T269: a photo that cannot be read says so, with a retry, in place of an empty page.
import { useState } from 'react';
import { Image, Modal, View } from 'react-native';

import { useT } from '../../i18n';
import { ThemeProvider, useTheme } from '../theme';
import { BarHeader } from './Chrome';
import { useInsets } from './foot';
import { EmptyState } from './Status';
import type { Content, Press } from './types';

/** PhotoViewer: a photo over the whole screen. Open only while there is a photo to show. */
export interface PhotoViewerProps {
  readonly imageUri: string;
  /** Whose photo it is; the header's words and the photo's name for the screen reader. */
  readonly title: string;
  readonly onClose: Press;
  /** Reads the photo's link again before another try: a signed link ends with time. */
  readonly onRetry?: Press;
  /** The header's end. */
  readonly trailing?: Content;
}

/** The photo, or that it could not be read; one of these for each link. */
function Photo({
  imageUri,
  title,
  onRetry,
}: Pick<PhotoViewerProps, 'imageUri' | 'title' | 'onRetry'>) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <EmptyState
          icon={{ name: 'image' }}
          title={t('account.photo.failed')}
          action={{
            label: t('common.action.retry'),
            variant: 'secondary',
            onPress: () => {
              onRetry?.();
              setFailed(false);
            },
          }}
        />
      </View>
    );
  }
  return (
    <Image
      source={{ uri: imageUri }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={title}
      resizeMode="contain"
      onError={() => setFailed(true)}
      style={{ flex: 1 }}
    />
  );
}

function Viewed({ imageUri, title, onClose, onRetry, trailing }: PhotoViewerProps) {
  const { color } = useTheme();
  // The Modal is a window of its own, to every edge of the phone.
  const { top, bottom } = useInsets();
  return (
    <View
      accessibilityViewIsModal
      style={{ flex: 1, paddingTop: top, paddingBottom: bottom, backgroundColor: color.bg }}
    >
      <BarHeader
        title={title}
        back={{ kind: 'back', onPress: onClose }}
        {...(trailing === undefined ? {} : { trailing })}
      />
      <Photo
        key={imageUri}
        imageUri={imageUri}
        title={title}
        {...(onRetry === undefined ? {} : { onRetry })}
      />
    </View>
  );
}

export function PhotoViewer(props: PhotoViewerProps) {
  return (
    <Modal visible animationType="fade" onRequestClose={props.onClose} statusBarTranslucent>
      <ThemeProvider scheme="dark">
        <Viewed {...props} />
      </ThemeProvider>
    </Modal>
  );
}
