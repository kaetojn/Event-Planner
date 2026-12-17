import { addToCalendar, shareCalendar, type CalendarEvent } from './native';
import { addMinutes, localStamp, zonedIso } from './time';
import type { Item, Plan } from './types';

const esc = (s: string) => s.replaceAll('\\', '\\\\').replaceAll('\n', '\\n').replaceAll(',', '\\,').replaceAll(';', '\\;');
const partTime = { morning: '09:00', afternoon: '13:00', evening: '18:00' } as const;
const alertLines = (item: Item) => item.alertMinutes === undefined ? [] : ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(item.title)}`, `TRIGGER:-PT${item.alertMinutes}M`, 'END:VALARM'];

function fold(line: string) {
  const encoder = new TextEncoder();
  const rows: string[] = [];
  let current = '', first = true, limit = 75;
  for (const character of line) {
    if (encoder.encode(current + character).length > limit && current) {
      rows.push(`${first ? '' : ' '}${current}`); current = character; first = false; limit = 74;
    } else current += character;
  }
  rows.push(`${first ? '' : ' '}${current}`);
  return rows.join('\r\n');
}

function range(item: Item, fallbackDate: string) {
  const startDate = item.startDate ?? fallbackDate;
  const start = item.start ?? partTime[item.part ?? 'morning'];
  const fallback = addMinutes(startDate, start, item.duration ?? 60);
  return { startDate, start, endDate: item.endDate ?? fallback.date, end: item.end ?? fallback.time };
}

function vevent(plan: Plan, item: Item, fallbackDate: string) {
  const r = range(item, fallbackDate), now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const location = item.flight?.from && item.flight?.to ? `${item.flight.from} to ${item.flight.to}` : [item.place, item.address].filter(Boolean).join(', ');
  const details = [item.note, item.flight?.number && [item.flight.airline, item.flight.number].filter(Boolean).join(' ')].filter(Boolean).join('\n');
  const lines = ['BEGIN:VEVENT', `UID:${item.id}@plan-a`, `DTSTAMP:${now}`];
  if (plan.kind === 'routine' && !item.start) {
    const tomorrow = addMinutes(r.startDate, '00:00', 1440).date;
    lines.push(`DTSTART;VALUE=DATE:${r.startDate.replaceAll('-', '')}`, `DTEND;VALUE=DATE:${tomorrow.replaceAll('-', '')}`);
  } else lines.push(`DTSTART${item.startZone ? `;TZID=${item.startZone}` : ''}:${localStamp(r.startDate, r.start)}`, `DTEND${item.endZone || item.startZone ? `;TZID=${item.endZone ?? item.startZone}` : ''}:${localStamp(r.endDate, r.end)}`);
  lines.push(`SUMMARY:${esc(item.title)}`);
  if (location) lines.push(`LOCATION:${esc(location)}`);
  if (details) lines.push(`DESCRIPTION:${esc(details)}`);
  lines.push(...alertLines(item), 'END:VEVENT');
  return lines.map(fold).join('\r\n');
}

/** The same item as an event for the phone's own calendar, used in the iOS app. */
function calendarEvent(plan: Plan, item: Item, fallbackDate: string): CalendarEvent {
  const r = range(item, fallbackDate), here = Intl.DateTimeFormat().resolvedOptions().timeZone, zone = item.startZone ?? here;
  const allDay = plan.kind === 'routine' && !item.start;
  const location = item.flight?.from && item.flight?.to ? `${item.flight.from} to ${item.flight.to}` : [item.place, item.address].filter(Boolean).join(', ');
  const notes = [item.note, item.flight?.number && [item.flight.airline, item.flight.number].filter(Boolean).join(' ')].filter(Boolean).join('\n');
  return {
    title: item.title,
    start: allDay ? zonedIso(r.startDate, '00:00', here) : zonedIso(r.startDate, r.start, zone),
    end: allDay ? zonedIso(addMinutes(r.startDate, '00:00', 1440).date, '00:00', here) : zonedIso(r.endDate, r.end, item.endZone ?? zone),
    allDay,
    ...(location ? { location } : {}),
    ...(notes ? { notes } : {}),
    ...(item.alertMinutes !== undefined ? { alertMinutes: item.alertMinutes } : {}),
  };
}

type Entry = { item: Item; date: string };

/** Puts items in a calendar: straight into Calendar in the iOS app, a shared file in the Android app, a download on the website. */
async function file(plan: Plan, name: string, entries: Entry[]) {
  if (await addToCalendar(entries.map(e => calendarEvent(plan, e.item, e.date)))) return;
  const events = entries.map(e => vevent(plan, e.item, e.date));
  const text = `${['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Plan A//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...events, 'END:VCALENDAR'].join('\r\n')}\r\n`;
  if (await shareCalendar(name, text)) return;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'plan'}.ics`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const downloadItemCalendar = (plan: Plan, item: Item, date: string) => file(plan, item.title, [{ item, date }]);
export const downloadPlanCalendar = (plan: Plan) => file(plan, plan.title, plan.days.flatMap(day => day.items.filter(i => i.status !== 'skipped').map(item => ({ item, date: day.date }))));

export function googleCalendarUrl(plan: Plan, item: Item, date: string) {
  const r = range(item, date), zone = item.startZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const stamp = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const location = item.flight?.from && item.flight?.to ? `${item.flight.from} to ${item.flight.to}` : [item.place, item.address].filter(Boolean).join(', ');
  const q = new URLSearchParams({ action: 'TEMPLATE', text: item.title, dates: `${stamp(zonedIso(r.startDate, r.start, zone))}/${stamp(zonedIso(r.endDate, r.end, item.endZone ?? zone))}`, ctz: zone, details: item.note ?? `From ${plan.title}`, location });
  return `https://calendar.google.com/calendar/render?${q}`;
}
