import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The iOS and Android apps wrap the same web build as the website (dist/).
 * Native projects live under mobile/ so the web app and the apps sit side by side.
 */
const config: CapacitorConfig = {
  appId: 'io.github.kaetojn.plana',
  appName: 'Plan A',
  webDir: 'dist',
  ios: { path: 'mobile/ios' },
  android: { path: 'mobile/android' },
  plugins: {
    // The splash screen stays up until the page has drawn (src/main.tsx hides it), so the app never flashes white.
    SplashScreen: { launchAutoHide: false },
  },
};

export default config;
