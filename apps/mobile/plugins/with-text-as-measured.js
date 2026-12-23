// 002:T267 (PR #185 r1 M2): short Arabic texts stay on their line. Since Android 15 a text view of
// an app that targets it breaks its lines by the letters' drawn bounds (`android:useBoundsForWidth`)
// while React Native measures them by their advances, so a text measured to its own width, «كامل
// المبلغ» or a price, wrapped when it was drawn. The theme turns the bounds off, so the text is drawn
// as it was measured. Android before 15 has no such attribute and is left alone.
const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

const SINCE = '35';

module.exports = (config) =>
  withAndroidStyles(config, (styles) => ({
    ...styles,
    modResults: AndroidConfig.Styles.assignStylesValue(styles.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'android:useBoundsForWidth',
      value: 'false',
      targetApi: SINCE,
    }),
  }));
