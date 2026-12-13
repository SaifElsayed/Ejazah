// T196 (ADR 0030 D3; ADR 0002 as amended; FR-200 as amended): the three faces `font.family` names
// ship with the app, at the weights the ramp uses, and the root waits for them before the first
// screen. Which face a run of text draws in is Text.spec.tsx's.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';
import { useFonts } from 'expo-font';

import { type FontFace, fontFamily, fontFiles, fontNames, useFontsReady } from './fonts';
import { type FontWeight, tokens } from './tokens';

jest.mock('expo-font', () => ({ useFonts: jest.fn() }));

const loading = jest.mocked(useFonts);

const FACES: readonly FontFace[] = ['arabic', 'latin', 'quran'];
const WEIGHTS: readonly FontWeight[] = ['regular', 'medium', 'bold'];

/** The first family a `font.family` token names, without its spaces: `IBMPlexSansArabic`. */
const tokenFamily = (face: FontFace): string =>
  (/^'([^']+)'/.exec(tokens.font.family[face])?.[1] ?? '').replace(/ /g, '');

beforeEach(() => {
  loading.mockReset();
});

describe('the bundled faces', () => {
  it('are the seven files the ramp uses: Plex Arabic and Inter at 400, 500 and 700, Amiri Quran at 400', () => {
    expect(Object.keys(fontFiles).sort()).toEqual([
      'AmiriQuran_400Regular',
      'IBMPlexSansArabic_400Regular',
      'IBMPlexSansArabic_500Medium',
      'IBMPlexSansArabic_700Bold',
      'Inter_400Regular',
      'Inter_500Medium',
      'Inter_700Bold',
    ]);
    for (const file of Object.values(fontFiles)) expect(file).toBeDefined();
  });

  it('name each face of `font.family` at each weight by a loaded file of that family', () => {
    for (const face of FACES) {
      for (const weight of WEIGHTS) {
        const name = fontNames[face][weight];
        expect(Object.keys(fontFiles)).toContain(name);
        expect(name.startsWith(`${tokenFamily(face)}_`)).toBe(true);
      }
    }
  });

  it('give a face at a weight, Amiri Quran at its one weight', () => {
    expect(fontFamily('arabic', 'bold')).toBe('IBMPlexSansArabic_700Bold');
    expect(fontFamily('arabic', 'regular')).toBe('IBMPlexSansArabic_400Regular');
    expect(fontFamily('latin', 'medium')).toBe('Inter_500Medium');
    expect(fontFamily('quran', 'bold')).toBe('AmiriQuran_400Regular');
  });
});

describe('useFontsReady', () => {
  it('hands expo-font the seven files', async () => {
    loading.mockReturnValue([true, null]);
    await renderHook(() => useFontsReady());
    expect(loading).toHaveBeenCalledWith(fontFiles);
  });

  it('is not ready while the files load', async () => {
    loading.mockReturnValue([false, null]);
    const { result } = await renderHook(() => useFontsReady());
    expect(result.current).toBe(false);
  });

  it('is ready once the files are loaded', async () => {
    loading.mockReturnValue([true, null]);
    const { result } = await renderHook(() => useFontsReady());
    expect(result.current).toBe(true);
  });

  it('is ready when the load fails, so the app opens in the phone’s font and never on a blank screen', async () => {
    loading.mockReturnValue([false, new Error('font')]);
    const { result } = await renderHook(() => useFontsReady());
    expect(result.current).toBe(true);
  });
});
