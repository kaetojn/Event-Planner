import { useAtomValue } from 'jotai';
import { useEffect } from 'react';
import { AiConsent } from './components/AiConsent';
import { Home } from './features/Home';
import { NewPlan } from './features/NewPlan';
import { NewRoutine } from './features/NewRoutine';
import { NewStart } from './features/NewStart';
import { PlanView } from './features/PlanView';
import { Profile } from './features/Profile';
import { SharedView } from './features/SharedView';
import { migrateItemCategories, themeAtom, useRoute } from './lib/store';

export default function App() {
  const theme = useAtomValue(themeAtom);

  useEffect(() => { migrateItemCategories(); }, []);

  // "Match device" follows the phone's own light or dark setting and changes with it.
  useEffect(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const t = theme === 'system' ? (dark.matches ? 'dark' : 'light') : theme;
      document.documentElement.dataset.theme = t;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#101311' : '#F7F7F5');
    };
    apply();
    dark.addEventListener('change', apply);
    return () => dark.removeEventListener('change', apply);
  }, [theme]);

  return <>
    <Screen />
    <AiConsent />
  </>;
}

function Screen() {
  const route = useRoute();
  if (route.screen === 'view') return <SharedView key={route.token} token={route.token} />;
  if (route.screen === 'new') return route.kind === 'plan' ? <NewPlan /> : route.kind === 'routine' ? <NewRoutine /> : <NewStart />;
  if (route.screen === 'profile') return <Profile />;
  if (route.screen === 'plan') return <PlanView key={route.id} id={route.id} />;
  return <Home />;
}
