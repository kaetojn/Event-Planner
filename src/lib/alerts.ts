import { clock, zonedIso } from './time.ts';
import type { Plan } from './types';

export interface DueAlert { id: number; at: number; title: string; body: string; planId: string }

const HORIZON = 14 * 24 * 60 * 60 * 1000;
// iOS keeps at most 64 waiting notifications per app; leave a little room.
const MOST = 60;

/** A whole number that stays the same for the same item on the same day, as notification ids must be. */
function idFor(key: string) {
  let h = 0;
  for (const c of key) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return (h & 0x7fffffff) || 1;
}

/**
 * The alerts to set on the phone: items with an alert and a start time, not done or skipped,
 * whose alert falls in the next two weeks. Times follow each item's own time zone. Soonest first.
 */
export function dueAlerts(plans: Plan[], now = Date.now(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone): DueAlert[] {
  const alerts: DueAlert[] = [];
  for (const plan of plans) for (const day of plan.days) for (const item of day.items) {
    if (item.alertMinutes === undefined || !item.start || item.status !== 'todo') continue;
    const date = item.startDate ?? day.date;
    const at = Date.parse(zonedIso(date, item.start, item.startZone ?? zone)) - item.alertMinutes * 60_000;
    if (at <= now || at > now + HORIZON) continue;
    const when = item.alertMinutes === 0 ? 'Starting now' : `Starts at ${clock(item.start)}`;
    alerts.push({ id: idFor(`${plan.id}:${item.id}:${date}`), at, title: item.title, body: item.place ? `${when} · ${item.place}` : when, planId: plan.id });
  }
  return alerts.sort((a, b) => a.at - b.at).slice(0, MOST);
}
