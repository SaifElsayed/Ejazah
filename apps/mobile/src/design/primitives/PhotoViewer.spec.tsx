// PR #185 r3 (002:T263, T269): the viewer starts afresh for each link, so what one picture came to
// never stays on the next one.
import { describe, expect, it } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Pressable } from 'react-native';

import { translate } from '../../i18n';
import { renderIn } from './__tests__/harness';
import { PhotoViewer } from './index';

const FIRST = 'https://files.ijazah.test/photos/first.jpg?signature=1';
const SECOND = 'https://files.ijazah.test/photos/second.jpg?signature=2';
const TITLE = 'صورتك';

/** The viewer over the first photo, which another takes the place of, as after a new read. */
function Changing() {
  const [imageUri, setImageUri] = useState(FIRST);
  return (
    <>
      <Pressable testID="another" onPress={() => setImageUri(SECOND)} />
      <PhotoViewer imageUri={imageUri} title={TITLE} onClose={() => undefined} />
    </>
  );
}

describe('PhotoViewer', () => {
  const photo = () => screen.queryByRole('image', { name: TITLE });

  it('shows a new link by itself after one that could not be read', async () => {
    await renderIn('rtl', <Changing />);
    expect(photo()?.props['source']).toEqual({ uri: FIRST });
    await fireEvent(photo()!, 'error');
    expect(photo()).toBeNull();
    expect(screen.getByText(translate('ar', 'account.photo.failed'))).toBeTruthy();
    await fireEvent.press(screen.getByTestId('another', { includeHiddenElements: true }));
    expect(photo()?.props['source']).toEqual({ uri: SECOND });
    expect(screen.queryByText(translate('ar', 'account.photo.failed'))).toBeNull();
  });
});
