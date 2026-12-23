// R3 T182 (Q-4 (a); the note under T182, (4)): the app's dynamic configuration is `app.json`'s
// with one addition. The Firebase file of the push set-up is never committed; EAS hands its path
// to the build as the file variable `GOOGLE_SERVICES_JSON`, and only then does the configuration
// name it (`android.googleServicesFile`). Without the variable the configuration is `app.json`'s
// as it stands, so a development run and a build without the file never point at a missing file.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { ExpoConfig } from 'expo/config';

import app from '../../app.json';
import { tokens } from '../design/tokens';
import { DEFAULT_CHANNEL } from '../features/shared/push/binding';

type AppConfig = (context: { readonly config: ExpoConfig }) => ExpoConfig;

const VARIABLE = 'GOOGLE_SERVICES_JSON';
const FILE = '/home/expo/workingdir/build/google-services.json';

/** `app.json`'s configuration, as Expo hands it to the dynamic configuration. */
const staticConfig = (): ExpoConfig => JSON.parse(JSON.stringify(app.expo)) as ExpoConfig;

function load(): AppConfig {
  let loaded: AppConfig | undefined;
  jest.isolateModules(() => {
    loaded = require('../../app.config.js') as AppConfig;
  });
  if (loaded === undefined) throw new Error('not loaded');
  return loaded;
}

let before: string | undefined;

beforeEach(() => {
  before = process.env[VARIABLE];
  delete process.env[VARIABLE];
});

afterEach(() => {
  if (before === undefined) delete process.env[VARIABLE];
  else process.env[VARIABLE] = before;
});

// 002:T267 (PR #185 r1 M2): Android 15 breaks a text's lines by its letters' bounds, React Native
// measures them by their advances; the app's theme keeps the two the same.
describe('the text drawn as it was measured', () => {
  it('is a plugin of the app’s, and sets the theme’s item for Android 15 on', async () => {
    const PLUGIN = './plugins/with-text-as-measured.js';
    expect(app.expo.plugins).toContain(PLUGIN);
    const plugin = require('../../plugins/with-text-as-measured.js') as (config: object) => {
      mods: { android: { styles: (config: object) => Promise<{ modResults: unknown }> } };
    };
    const config = plugin({ name: 'Ijazah', slug: 'ijazah' });
    const { modResults } = await config.mods.android.styles({
      ...config,
      modRequest: { nextMod: async (next: object) => next },
      modResults: { resources: { style: [{ $: { name: 'AppTheme' }, item: [] }] } },
    });
    expect(modResults).toEqual({
      resources: expect.objectContaining({
        style: [
          {
            $: { name: 'AppTheme' },
            item: [
              { $: { name: 'android:useBoundsForWidth', 'tools:targetApi': '35' }, _: 'false' },
            ],
          },
        ],
      }),
    });
  });
});

describe('the app configuration', () => {
  it('is app.json’s as it stands, naming no Firebase file, without the variable', () => {
    const config = load()({ config: staticConfig() });
    expect(config).toEqual(staticConfig());
    expect(config.android?.googleServicesFile).toBeUndefined();
  });

  it('names no Firebase file when the variable is empty', () => {
    process.env[VARIABLE] = '';
    const config = load()({ config: staticConfig() });
    expect(config.android?.googleServicesFile).toBeUndefined();
  });

  it('names the file EAS hands over, and keeps the rest of app.json, with the variable', () => {
    process.env[VARIABLE] = FILE;
    const config = load()({ config: staticConfig() });
    expect(config.android?.googleServicesFile).toBe(FILE);
    const { googleServicesFile: _file, ...android } = config.android ?? {};
    expect({ ...config, android }).toEqual(staticConfig());
  });
});

// 002:T249 (the owner's «أ» of 2026-12-21): an update reaches only a build whose native part it
// matches (the fingerprint), from the EAS project's own address, on the profile's channel.
// 002:T182's note of 2026-12-21: one white icon in both modes; the opening screen by the mode.
describe('the store build’s updates, icon and opening screen', () => {
  const config = staticConfig();
  const projectId = (config.extra as { eas: { projectId: string } }).eas.projectId;

  it('takes updates by fingerprint from the EAS project’s address', () => {
    expect(config.runtimeVersion).toEqual({ policy: 'fingerprint' });
    expect(config.updates?.url).toBe(`https://u.expo.dev/${projectId}`);
  });

  // The PR #182 review, M1: EAS holds google-services.json where this machine does not, and its
  // contents would enter the fingerprint, so the build's and an update's would never match.
  it('keeps the file EAS alone holds out of the fingerprint', () => {
    const ignored = readFileSync(join(__dirname, '../../.fingerprintignore'), 'utf8').split('\n');
    expect(ignored).toContain('**/eas-environment-secrets/**');
  });

  // The first release build stopped here (EAS 8dff8597, 2026-12-22): SDK 58 shrinks a release with R8,
  // which refuses a class the video library names and does not carry. The rule names that class alone.
  it('lets the release build pass the one class the video library leaves out, and no other', () => {
    const module = join(__dirname, '../../modules/room-keep-alive/android');
    const rules = readFileSync(join(module, 'consumer-rules.pro'), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '' && !line.startsWith('#'));
    expect(rules).toEqual(['-dontwarn livekit.org.jni_zero.JniZeroJni']);
    expect(readFileSync(join(module, 'build.gradle'), 'utf8')).toContain(
      "consumerProguardFiles 'consumer-rules.pro'",
    );
  });

  it('gives each EAS profile its own update channel', () => {
    const eas = require('../../eas.json') as { build: Record<string, { channel?: string }> };
    expect(eas.build['production']?.channel).toBe('production');
    expect(eas.build['development']?.channel).toBe('development');
  });

  // The owner's word of 2026-12-22: the two-phone trial runs the store build's own settings, as a
  // file his phones install without Play. Anything else it set would make the trial prove less.
  it('has a trial profile that is the production one, as an installable file', () => {
    const eas = require('../../eas.json') as { build: Record<string, unknown> };
    expect(eas.build['trial']).toEqual({
      extends: 'production',
      distribution: 'internal',
      android: { buildType: 'apk' },
    });
  });

  it('has one white icon, and an opening screen for light and for dark', () => {
    expect(config.icon).toBe('./assets/icon/icon.png');
    expect(config.android?.adaptiveIcon).toEqual({
      foregroundImage: './assets/icon/adaptive-icon.png',
      backgroundColor: tokens.palette.neutral['0'],
    });
    expect(config.android?.adaptiveIcon?.monochromeImage).toBeUndefined();
    const splash = config.plugins?.find(
      (plugin): plugin is [string, Record<string, unknown>] =>
        Array.isArray(plugin) && plugin[0] === 'expo-splash-screen',
    );
    const notifications = config.plugins?.find(
      (plugin): plugin is [string, Record<string, unknown>] =>
        Array.isArray(plugin) && plugin[0] === 'expo-notifications',
    );
    expect(notifications?.[1]).toEqual({
      icon: './assets/icon/notification-icon.png',
      color: tokens.palette.green['600'],
      // The channel the app makes («التنبيهات»): without it Android files a push that arrives while
      // the app is closed under its own «Miscellaneous» (the phones day, r3 11).
      defaultChannel: DEFAULT_CHANNEL,
    });
    // 002:T262: a vector on Android, and no `image` beside it: the plugin would draw that one as a
    // bitmap of the same name, which a vector is not. iOS keeps the pictures.
    expect(splash?.[1]).toEqual({
      // Android 12 clips the opening icon to a 192 dp circle: the logo fits it up to 164 (M2).
      imageWidth: 160,
      resizeMode: 'contain',
      backgroundColor: tokens.palette.neutral['0'],
      dark: { backgroundColor: tokens.color.dark.bg },
      android: {
        drawable: {
          icon: './assets/splash/splash-light.xml',
          darkIcon: './assets/splash/splash-dark.xml',
        },
      },
      ios: {
        image: './assets/splash/splash-light.png',
        dark: { image: './assets/splash/splash-dark.png' },
      },
    });
  });

  it.each([
    ['light', tokens.color.light.primary],
    ['dark', tokens.palette.green['400']],
  ])('draws the %s opening screen from the logo’s own outline (T262)', (scheme, green) => {
    const read = (path: string) => readFileSync(join(__dirname, path), 'utf8');
    const vector = read(`../../assets/splash/splash-${scheme}.xml`);
    const logo = read('../../../../docs/design/redesign/logo/MushafWordOutline.svg');
    const all = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[1]);
    const shapes = all(vector, /android:pathData="([^"]*)"/g);
    expect(shapes).toEqual(all(logo, / d="([^"]*)"/g));
    // The mosque's frame and the five letters.
    expect(shapes).toHaveLength(6);
    expect(new Set(all(vector, /android:fillColor="([^"]*)"/g))).toEqual(new Set([green]));
  });
});
