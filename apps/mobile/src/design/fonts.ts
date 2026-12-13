// T196 (ADR 0030 D3; ADR 0002 as amended; FR-200 as amended): the three faces `font.family` names
// ship with the app. Only the weights the ramp uses are bundled (`font.weight`: 400, 500, 700;
// Amiri Quran has its one, 400), each imported from its own file so the others stay out of the
// bundle. The root layout loads them through expo-font before the first screen (`useFontsReady`);
// `Text` draws in them by name (primitives/Text.tsx). React Native names a face by its file, so a
// weight is a family name of its own: `IBMPlexSansArabic_700Bold`.
import { AmiriQuran_400Regular } from '@expo-google-fonts/amiri-quran/400Regular';
import { IBMPlexSansArabic_400Regular } from '@expo-google-fonts/ibm-plex-sans-arabic/400Regular';
import { IBMPlexSansArabic_500Medium } from '@expo-google-fonts/ibm-plex-sans-arabic/500Medium';
import { IBMPlexSansArabic_700Bold } from '@expo-google-fonts/ibm-plex-sans-arabic/700Bold';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { useFonts } from 'expo-font';

import type { FontWeight } from './tokens';

/** The faces of `font.family` the app draws in (`system` is the phone's own and is not bundled). */
export type FontFace = 'arabic' | 'latin' | 'quran';

/** Every bundled file, by the name a style's `fontFamily` gives it. */
export const fontFiles = {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_700Bold,
  Inter_400Regular,
  Inter_500Medium,
  Inter_700Bold,
  AmiriQuran_400Regular,
} as const;

type FontName = keyof typeof fontFiles;

/** Each face of `font.family` at each `font.weight`, as a loaded name. */
export const fontNames: Readonly<Record<FontFace, Readonly<Record<FontWeight, FontName>>>> = {
  arabic: {
    regular: 'IBMPlexSansArabic_400Regular',
    medium: 'IBMPlexSansArabic_500Medium',
    bold: 'IBMPlexSansArabic_700Bold',
  },
  latin: { regular: 'Inter_400Regular', medium: 'Inter_500Medium', bold: 'Inter_700Bold' },
  // Amiri Quran ships one weight; ayah text is never bold (design.md).
  quran: {
    regular: 'AmiriQuran_400Regular',
    medium: 'AmiriQuran_400Regular',
    bold: 'AmiriQuran_400Regular',
  },
};

/** The loaded name of `face` at `weight`. */
export function fontFamily(face: FontFace, weight: FontWeight): FontName {
  return fontNames[face][weight];
}

/**
 * True once the files are loaded, or once loading failed: a failed load opens the app in the
 * phone's own font rather than holding it on a blank screen.
 */
export function useFontsReady(): boolean {
  const [loaded, error] = useFonts(fontFiles);
  return loaded || error !== null;
}
