import { createRoot } from 'react-dom/client';
import App from './App';
// Fonts ship with the app so text looks right offline and inside the iOS and Android apps.
import '@fontsource/finlandica/500.css';
import '@fontsource/finlandica/500-italic.css';
import '@fontsource/finlandica/600.css';
import '@fontsource/finlandica/700.css';
import '@fontsource/lato/400.css';
import '@fontsource/lato/700.css';
import '@fontsource/lato/900.css';
import './index.css';
import { SplashScreen } from '@capacitor/splash-screen';
import { startAlerts } from './lib/notifications';
import { isNative } from './lib/platform';
import { startSync } from './lib/store';

if (isNative) document.documentElement.classList.add('native');
startSync();
startAlerts();
createRoot(document.getElementById('root')!).render(<App />);
// In the app, the splash screen waits for the first drawn frame.
if (isNative) requestAnimationFrame(() => requestAnimationFrame(() => void SplashScreen.hide()));
