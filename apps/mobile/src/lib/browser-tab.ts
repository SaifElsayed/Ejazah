// 002:T264 (the owner's picture of 2026-12-22, «بيتفتح كأنه تطبيق تاني»): a page or a file opened in the
// browser tab over the app. expo-web-browser's default starts the tab as an Android task of its own,
// which the phone's recent apps show as a second app; `createTask: false` keeps it in the app's.
// The payment's page is not opened here: it is an authentication session (`checkout/hosted.ts`).
import { openBrowserAsync } from 'expo-web-browser';

/** Opens `url` in the tab; `bar` paints the tab's own bar, else the browser's colour. */
export async function openTab(url: string, bar?: string): Promise<void> {
  await openBrowserAsync(url, {
    createTask: false,
    ...(bar === undefined ? {} : { toolbarColor: bar }),
  });
}
