// 002:T240 (frame st154): the issued certificate's pages as pictures, each opening larger, read by
// moving over it, as the request's preview does on the teacher's side (005:T036).
import { useState } from 'react';
import { Image, ScrollView, useWindowDimensions, View } from 'react-native';

import { Card, Sheet, SheetScrollView, Spinner } from '../../../../design/primitives';
import { useT } from '../../../../i18n';

/** An A4 page, as wide as it is high. */
const PAGE_RATIO = 210 / 297;
/** How many times the window's width a page opened larger takes. */
const LARGER = 2;

export function CertificatePages({
  pages,
  name,
  onBroken,
}: {
  readonly pages: readonly string[];
  /** What the certificate is, said to a screen reader. */
  readonly name: string;
  /** A picture that does not load: the page keeps its rows and the download. */
  readonly onBroken: () => void;
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  const [large, setLarge] = useState(false);
  const pictures = (size: number | '100%') =>
    pages.map((uri) => (
      <Image
        key={uri}
        accessible
        accessibilityLabel={name}
        source={{ uri }}
        resizeMode="contain"
        onError={onBroken}
        style={{ width: size, aspectRatio: PAGE_RATIO }}
      />
    ));
  return (
    <>
      <Card onPress={() => setLarge(true)}>{pictures('100%')}</Card>
      {large ? (
        <Sheet
          open
          onClose={() => setLarge(false)}
          title={t('student.certificate.view.title')}
          snapPoints={[0.9]}
        >
          <SheetScrollView>
            <ScrollView horizontal>
              <View>{pictures(width * LARGER)}</View>
            </ScrollView>
          </SheetScrollView>
        </Sheet>
      ) : null}
    </>
  );
}

/** The pages' place while their links are asked for. */
export function CertificatePagesLoading() {
  return (
    <Card>
      <View style={{ aspectRatio: PAGE_RATIO, alignItems: 'center', justifyContent: 'center' }}>
        <Spinner />
      </View>
    </Card>
  );
}
