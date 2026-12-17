import { LocalNotifications } from '@capacitor/local-notifications';
import { getDefaultStore } from 'jotai';
import { dueAlerts } from './alerts';
import { isNative } from './platform';
import { go, plansAtom } from './store';

const store = getDefaultStore();
let lastSet = '';

/**
 * In the iOS and Android apps, item alerts become notifications on the phone, so they arrive even with the app closed.
 * They are set again whenever plans change. Permission is asked the first time there is an alert to set.
 */
export function startAlerts() {
  if (!isNative) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  store.sub(plansAtom, () => { clearTimeout(timer); timer = setTimeout(() => void setAlerts(), 1500); });
  void LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
    const planId = notification.extra?.planId;
    if (typeof planId === 'string') go(`/plan/${planId}`);
  });
  void setAlerts();
}

async function setAlerts() {
  const alerts = dueAlerts(store.get(plansAtom));
  const signature = JSON.stringify(alerts);
  if (signature === lastSet) return;
  try {
    if (alerts.length) {
      let permission = await LocalNotifications.checkPermissions();
      if (permission.display === 'prompt' || permission.display === 'prompt-with-rationale') permission = await LocalNotifications.requestPermissions();
      if (permission.display !== 'granted') return;
    }
    const waiting = await LocalNotifications.getPending();
    if (waiting.notifications.length) await LocalNotifications.cancel({ notifications: waiting.notifications.map(n => ({ id: n.id })) });
    if (alerts.length) await LocalNotifications.schedule({
      notifications: alerts.map(a => ({ id: a.id, title: a.title, body: a.body, schedule: { at: new Date(a.at), allowWhileIdle: true }, extra: { planId: a.planId } })),
    });
    lastSet = signature;
  } catch { /* notifications are a convenience: the plan still works without them */ }
}
