// T213 (owner's decision 2026-12-13, Q1 (a)): the drag runs on Reanimated, whose package in the
// test run must load its web build, and Worklets' with it, since the native builds need the
// phone's runtime. Reanimated ships a resolver for this (`react-native-reanimated/jest/resolver`),
// but it matches the package by any path that contains its name; under pnpm's store, whose folder
// names carry every peer's name, that sends unrelated packages (NativeWind's css-interop) to their
// web builds too. This is the same resolver with its checks tied to the real package folders, in
// front of the preset's own resolver (React Native's, which opens `react-native`'s subpaths to mocks).
const base = require(require('jest-expo/jest-preset').resolver);
const IN = (name) => new RegExp(`node_modules[\\\\/]${name}[\\\\/]`);
const WORKLETS = IN('react-native-worklets');
const REANIMATED = IN('react-native-reanimated');

/** Reanimated's own list of modules whose web build is the one the test run needs. */
const WEB_ONLY_IN_JEST = new Set([
  'initializers',
  'mutables',
  'mappers',
  'ConfigHelper',
  'UpdateLayoutAnimations',
  'useAnimatedRef',
  'useAnimatedStyle',
  'WorkletEventHandler',
  'JSPropsUpdater',
  'updateProps',
  'util',
  'css/component/AnimatedComponent',
]);

/** The resolver's options without the `.native` extensions, so the web build is picked. */
const nonNative = (options) => ({
  ...options,
  extensions: options.extensions?.filter((ext) => !ext.includes('native')),
});

const isWorklets = (request) =>
  request === 'react-native-worklets' || request.startsWith('react-native-worklets/');

/** @type {import('jest-resolve').SyncResolver} */
module.exports = (request, options) => {
  const basename = request.split('/').pop();
  const webOnly = [...WEB_ONLY_IN_JEST].some((entry) =>
    entry.includes('/') ? request.endsWith(entry) : basename === entry,
  );
  if (request.startsWith('.') && webOnly && REANIMATED.test(`${options.basedir}/`)) {
    return base(request, nonNative(options));
  }
  if (WORKLETS.test(`${options.basedir}/`) || isWorklets(request)) {
    return base(request, nonNative(options));
  }
  return base(request, options);
};
