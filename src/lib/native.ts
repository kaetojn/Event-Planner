import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { isNative } from './platform';

/** Plan A's own native plugin, in mobile/ios/App/App/CapacitorView.swift. iOS only for now. */
interface PlanAPlugin {
  printPage(options: { name?: string }): Promise<{ completed: boolean }>;
  addEvents(options: { events: CalendarEvent[] }): Promise<{ added: number }>;
}

/** One event for the phone's calendar. Times are ISO 8601 instants. */
export interface CalendarEvent { title: string; start: string; end: string; allDay: boolean; location?: string; notes?: string; alertMinutes?: number }
const PlanA = registerPlugin<PlanAPlugin>('PlanA');
const ios = Capacitor.getPlatform() === 'ios';

/** Prints the page with its print styles, which is how "Save as PDF" works. In the iOS app this opens the print sheet, whose share button saves a PDF. */
export async function printPage(name: string) {
  if (ios) await PlanA.printPage({ name }).catch(() => undefined);
  else print();
}

const safeName = (name: string, ext: string) => `${name.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-') || 'plan'}.${ext}`;

const base64 = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

async function saveFile(name: string, data: string, text: boolean) {
  const { uri } = await Filesystem.writeFile({ path: name, data, directory: Directory.Cache, ...(text ? { encoding: Encoding.UTF8 } : {}) });
  return uri;
}

/** In the app, opens the phone's share menu with a picture. Returns false on the website, which handles it itself. */
export async function shareImage(name: string, blob: Blob) {
  if (!isNative) return false;
  const uri = await saveFile(safeName(name, 'png'), await base64(blob), false);
  await Share.share({ title: name, files: [uri] }).catch(() => undefined); // closing the menu is not an error
  return true;
}

/**
 * In the iOS app, puts events straight into Calendar, asking once for permission to add events, and says how many went in.
 * Returns false elsewhere, where a calendar file is used instead.
 */
export async function addToCalendar(events: CalendarEvent[]) {
  if (!ios) return false;
  try {
    const { added } = await PlanA.addEvents({ events });
    alert(added === 1 ? 'Added to your calendar.' : `Added ${added} events to your calendar.`);
  } catch (e) {
    alert((e as Error).message || 'The events could not be added to your calendar.');
  }
  return true;
}

/** In the Android app, opens the share menu with a calendar file, where Calendar can open it. Returns false on the website. */
export async function shareCalendar(name: string, text: string) {
  if (!isNative) return false;
  const uri = await saveFile(safeName(name, 'ics'), text, true);
  await Share.share({ title: name, files: [uri] }).catch(() => undefined);
  return true;
}
