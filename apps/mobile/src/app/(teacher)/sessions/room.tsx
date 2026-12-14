// T019 of specs/004-sessions (FR-433, FR-435): the `(teacher)/sessions/room` route, the room of the
// session the pre-session screen names in `id`. The screen takes the device's insets here, as the
// pre-session route does. 004:T093 (the owner's answers to lane C): the insets are painted with the room's
// dark background, as the room is dark in both appearances.
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tokens } from '../../../design/tokens';
import { TeacherRoom } from '../../../features/teacher/sessions';

export default function Route() {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        flex: 1,
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        backgroundColor: tokens.color.dark.bg,
      }}
    >
      <TeacherRoom />
    </View>
  );
}
