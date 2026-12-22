// 002:T263 (SRS DEC-172; the owner, 2026-12-22, «لما يدوس عليها تفتح زي الواتس كده»): a person's photo over
// the whole screen, always on the dark scheme, whole and at its own shape. The arrow or Android's
// back closes it; the header's end holds what the caller gives (the owner of the photo's «تغيير الصورة»).
import { Image, Modal, View } from 'react-native';

import { ThemeProvider, useTheme } from '../theme';
import { BarHeader } from './Chrome';
import { useInsets } from './foot';
import type { Content, Press } from './types';

/** PhotoViewer: a photo over the whole screen. Open only while there is a photo to show. */
export interface PhotoViewerProps {
  readonly imageUri: string;
  /** Whose photo it is; the header's words and the photo's name for the screen reader. */
  readonly title: string;
  readonly onClose: Press;
  /** The header's end. */
  readonly trailing?: Content;
}

function Viewed({ imageUri, title, onClose, trailing }: PhotoViewerProps) {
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
      <Image
        source={{ uri: imageUri }}
        accessible
        accessibilityRole="image"
        accessibilityLabel={title}
        resizeMode="contain"
        style={{ flex: 1 }}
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
