// T138: NetInfo is a native module the test run does not have; every spec gets the library's own
// Jest mock (connected, and an `addEventListener` that never reports), as its documentation says.
jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock.js'),
);

// T017 (research R-316): the video SDK's native half exists only in the development build; every
// spec gets a stand-in for the calls the app makes outside a room (`registerGlobals`, the audio
// session). The room's own specs (T019) mock what they draw.
jest.mock('@livekit/react-native', () => ({
  registerGlobals: jest.fn(),
  AudioSession: {
    startAudioSession: jest.fn(() => Promise.resolve()),
    stopAudioSession: jest.fn(() => Promise.resolve()),
  },
}));

// T196 (ADR 0030 D3): the bundled faces (design/fonts.ts) are font files behind an ES module the
// test run does not compile; every spec gets each face as a stand-in asset under its own name.
// Loading them (expo-font) is the native module jest-expo already stands in for.
jest.mock('@expo-google-fonts/ibm-plex-sans-arabic/400Regular', () => ({
  IBMPlexSansArabic_400Regular: 'IBMPlexSansArabic_400Regular.ttf',
}));
jest.mock('@expo-google-fonts/ibm-plex-sans-arabic/500Medium', () => ({
  IBMPlexSansArabic_500Medium: 'IBMPlexSansArabic_500Medium.ttf',
}));
jest.mock('@expo-google-fonts/ibm-plex-sans-arabic/700Bold', () => ({
  IBMPlexSansArabic_700Bold: 'IBMPlexSansArabic_700Bold.ttf',
}));
jest.mock('@expo-google-fonts/inter/400Regular', () => ({
  Inter_400Regular: 'Inter_400Regular.ttf',
}));
jest.mock('@expo-google-fonts/inter/500Medium', () => ({ Inter_500Medium: 'Inter_500Medium.ttf' }));
jest.mock('@expo-google-fonts/inter/700Bold', () => ({ Inter_700Bold: 'Inter_700Bold.ttf' }));
jest.mock('@expo-google-fonts/amiri-quran/400Regular', () => ({
  AmiriQuran_400Regular: 'AmiriQuran_400Regular.ttf',
}));

// T213: Gesture Handler's native module, which the drag's gestures need; its own Jest setup, as its
// documentation says (the gestures are driven in specs by `react-native-gesture-handler/jest-utils`).
require('react-native-gesture-handler/jestSetup');
// T213 (Q2 (أ), 2026-12-13): Gesture Handler asks Worklets for its UI runtime once as it loads; the
// web build Worklets runs in the test run refuses that one call, so it answers with a stand-in, as
// Worklets' own Jest mock does (`react-native-worklets/src/mock.ts`). The rest is the real build.
jest.mock('react-native-worklets', () => ({
  __esModule: true,
  ...jest.requireActual('react-native-worklets'),
  getUIRuntimeHolder: () => ({}),
}));

// 002:T267: a quick second press on a row opens its page once (src/lib/navigate.ts). A spec presses the
// same row in both directions within a moment, so here each press reaches the router;
// navigate.spec.ts reads the real module.
jest.mock('./src/lib/navigate', () => ({
  openPage: (href) => require('expo-router').router.push(href),
}));
