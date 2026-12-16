import { Capacitor } from '@capacitor/core';

/** True inside the iOS or Android app, false on the website. */
export const isNative = Capacitor.isNativePlatform();

/** Where the website lives. Links meant for other people point here, since the app's own address only works on this phone. */
export const WEB_URL = 'https://kaetojn.github.io/Event-Planner/';

/** The address of the web app: the website itself, or the public website when running in the app. */
export const webBase = () => (isNative ? WEB_URL : `${location.origin}${location.pathname}`);
