import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { createJSONStorage } from 'jotai/utils';
import { isNative } from './platform';

// In the iOS and Android apps, the web view's localStorage is not safe: iOS may clear it when the phone runs low on
// space. So every saved value is also written to a file in the app's own Library folder, which the system keeps and
// backs up, and the files are copied back into localStorage at launch. The website uses localStorage alone.

const folder = 'saved';
const PREFIX = 'plan-a:';
const where = (key: string) => ({ path: `${folder}/${encodeURIComponent(key)}.json`, directory: Directory.Library });

/** The newest value waiting to be written for each key; null means remove. Only the latest one is written. */
const waiting = new Map<string, string | null>();
let writing = false;

function queue(key: string, value: string | null) {
  waiting.set(key, value);
  if (!writing) void flush();
}

async function flush() {
  writing = true;
  while (waiting.size) {
    const [key, value] = waiting.entries().next().value!;
    waiting.delete(key);
    try {
      if (value === null) await Filesystem.deleteFile(where(key));
      else {
        // Written beside the real file and then moved over it, so a crash mid-write never leaves half a file.
        const file = where(key);
        await Filesystem.writeFile({ ...file, path: `${file.path}.tmp`, data: value, encoding: Encoding.UTF8, recursive: true });
        await Filesystem.rename({ from: `${file.path}.tmp`, to: file.path, directory: file.directory, toDirectory: file.directory });
      }
    } catch { /* a missing file to delete, or a full disk: localStorage still has the value */ }
  }
  writing = false;
}

/** Copies saved files back into localStorage before anything reads it. Values only in localStorage get a file. */
export async function restoreSaved() {
  if (!isNative) return;
  let names: string[] = [];
  try { names = (await Filesystem.readdir({ path: folder, directory: Directory.Library })).files.map(f => f.name); } catch { /* first launch */ }
  const onDisk = new Set<string>();
  await Promise.all(names.filter(n => n.endsWith('.json')).map(async name => {
    const key = decodeURIComponent(name.slice(0, -5));
    try {
      const { data } = await Filesystem.readFile({ ...where(key), encoding: Encoding.UTF8 });
      localStorage.setItem(key, String(data));
      onDisk.add(key);
    } catch { /* unreadable: keep what localStorage has */ }
  }));
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    if (key.startsWith(PREFIX) && !onDisk.has(key)) queue(key, localStorage.getItem(key)!);
  }
}

/** Storage for saved atoms: localStorage, plus a file copy in the app. Undefined on the website, which keeps jotai's default. */
export const savedStorage = isNative
  ? createJSONStorage<any>(() => ({
      getItem: key => localStorage.getItem(key),
      setItem: (key, value) => { localStorage.setItem(key, value); queue(key, value); },
      removeItem: key => { localStorage.removeItem(key); queue(key, null); },
    }))
  : undefined;
