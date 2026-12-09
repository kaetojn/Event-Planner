// The arithmetic behind a day: overlaps, the next free time, where the day starts, and re-timing after a drag.
// Only type imports here, so the tests can load this file directly in Node.
import type { Item, Part, Plan, Profile } from './types';

/** Length given to a new item, and assumed for older items saved without an end. */
export const DEFAULT_LENGTH = 60;
const DAY = 24 * 60;

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const pad = (n: number) => String(n).padStart(2, '0');
const dayNo = (date: string) => { const [y, m, d] = date.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
const dateOf = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);

/** Absolute minutes (days since 1970 × 1440 + minutes) back to a date and a "HH:MM" time. */
export function fromAbsolute(t: number) {
  const day = Math.floor(t / DAY), m = t - day * DAY;
  return { date: dateOf(day), time: `${pad(Math.floor(m / 60))}:${pad(m % 60)}` };
}
export const absolute = (date: string, time: string) => dayNo(date) * DAY + toMin(time);

export interface Span { from: number; to: number }

/** Where an item sits in absolute minutes. Null when it has no clock time. */
export function spanOf(item: Item, date: string): Span | null {
  if (!item.start) return null;
  const from = absolute(item.startDate ?? date, item.start);
  let to = item.end ? absolute(item.endDate ?? item.startDate ?? date, item.end) : from + DEFAULT_LENGTH;
  if (to <= from) to = from + DEFAULT_LENGTH;
  return { from, to };
}

export const lengthOf = (item: Item, date: string) => { const s = spanOf(item, date); return s ? s.to - s.from : DEFAULT_LENGTH; };

/** Flights and stays are booked at their times; anything else is fixed only when the planner pins it. */
export const isPinned = (item: Item) => !!item.fixed || item.category === 'flight' || item.category === 'stay' || (!!item.endDate && !!item.startDate && item.endDate !== item.startDate);

/** Stays run underneath the day (check-in to check-out), so they never count as overlapping. */
const overlapExempt = (item: Item) => item.category === 'stay' || item.status === 'skipped';

// ---------------------------------------------------------------------------------------------
// Parts of the day become clock times

const PART_TIME: Record<Part, string> = { morning: '09:00', afternoon: '13:00', evening: '18:00' };

/** An item saved with only a part of the day gets that part's usual time and an hour's length. */
export function withClockTime(item: Item): Item {
  if (item.start || !item.part) return item;
  const start = PART_TIME[item.part];
  const { part: _part, ...rest } = item;
  return { ...rest, start, end: fromAbsolute(toMin(start) + DEFAULT_LENGTH).time };
}

/** Returns the same plan object when nothing needed moving, so callers can tell. */
export function migratePartTimes(plan: Plan): Plan {
  // Routines keep parts of the day on purpose: a flexible task belongs to a day, not a time.
  if (plan.kind === 'routine') return plan;
  let changed = false;
  const days = plan.days.map(day => {
    let dayChanged = false;
    const items = day.items.map(item => { const next = withClockTime(item); if (next !== item) dayChanged = true; return next; });
    if (!dayChanged) return day;
    changed = true;
    return { ...day, items };
  });
  return changed ? { ...plan, days } : plan;
}

// ---------------------------------------------------------------------------------------------
// Overlaps

export interface Placed { item: Item; date: string }

const placedItems = (plan: Plan): Placed[] => plan.days.flatMap(day => day.items.map(item => ({ item, date: day.date })));

/** The first item the candidate would overlap, ignoring itself, stays and skipped items. */
export function findOverlap(candidate: Item, date: string, plan: Plan): Item | null {
  if (overlapExempt(candidate)) return null;
  const mine = spanOf(candidate, date);
  if (!mine) return null;
  const hits = placedItems(plan)
    .filter(({ item }) => item.id !== candidate.id && !overlapExempt(item))
    .map(({ item, date: d }) => ({ item, span: spanOf(item, d) }))
    .filter((x): x is { item: Item; span: Span } => !!x.span && x.span.from < mine.to && mine.from < x.span.to)
    .sort((a, b) => a.span.from - b.span.from);
  return hits[0]?.item ?? null;
}

/** The earliest start at or after the candidate's own start where its whole length fits. */
export function nextFreeStart(candidate: Item, date: string, plan: Plan) {
  const mine = spanOf(candidate, date);
  if (!mine) return null;
  const length = mine.to - mine.from;
  const others = placedItems(plan)
    .filter(({ item }) => item.id !== candidate.id && !overlapExempt(item))
    .map(({ item, date: d }) => spanOf(item, d))
    .filter((s): s is Span => !!s);
  let t = mine.from;
  for (let guard = 0; guard < 200; guard++) {
    const blocking = others.filter(s => s.from < t + length && t < s.to);
    if (!blocking.length) break;
    t = Math.max(...blocking.map(s => s.to));
  }
  const start = fromAbsolute(t), end = fromAbsolute(t + length);
  return { startDate: start.date, start: start.time, endDate: end.date, end: end.time };
}

/** Where a new item on this day should start: when the last thing before it ends. */
export function defaultStart(items: Item[], date: string, fallback = '09:00') {
  const ends = items.map(i => spanOf(i, date)).filter((s): s is Span => !!s).map(s => s.to);
  if (!ends.length) return { date, time: fallback };
  const end = Math.max(...ends);
  // Nothing past late evening; the planner can still type a later time.
  const capped = Math.min(end, dayNo(date) * DAY + 23 * 60);
  return fromAbsolute(capped);
}

// ---------------------------------------------------------------------------------------------
// Where the day starts

export interface Origin { kind: 'home' | 'stay'; name: string; address?: string; lat?: number; lng?: number }

const located = (o: { lat?: number; lng?: number }) => typeof o.lat === 'number' && typeof o.lng === 'number';

/** The plan's stay, from its settings or else from the first stay on the timeline. */
function stayOf(plan: Plan): Origin | null {
  const s = plan.stay;
  if (s && !s.tbd && (s.name || s.address)) return { kind: 'stay', name: s.name || s.address!, address: s.address, lat: s.lat, lng: s.lng };
  for (const { item } of placedItems(plan)) {
    if (item.category === 'stay' && item.place) return { kind: 'stay', name: item.place, address: item.address, lat: item.lat, lng: item.lng };
  }
  return null;
}

/** The first date the group wakes up somewhere other than home: the day after they arrive. */
function arrivalDate(plan: Plan): string | null {
  const dates: string[] = [];
  for (const { item, date } of placedItems(plan)) {
    if (item.category === 'flight') dates.push(item.endDate ?? item.startDate ?? date);
    if (item.category === 'stay') dates.push(item.startDate ?? date);
  }
  if (!dates.length && plan.stay && !plan.stay.tbd && plan.days.length) dates.push(plan.days[0].date);
  return dates.length ? dates.sort()[0] : null;
}

/** Where this day starts: home, or the stay on every day after arriving. Null when home is not set. */
export function dayOrigin(plan: Plan, date: string, profile: Profile): Origin | null {
  const stay = stayOf(plan);
  const arrived = arrivalDate(plan);
  if (stay && arrived && date > arrived) return stay;
  const address = profile.homeAddress?.trim() || profile.home?.trim();
  if (!address) return null;
  return { kind: 'home', name: 'home', address, lat: profile.homeLat, lng: profile.homeLng };
}

/** Where the last day ends: home, when the plan has been somewhere else. */
export function dayDestination(plan: Plan, date: string, profile: Profile): Origin | null {
  const last = plan.days[plan.days.length - 1]?.date;
  const origin = dayOrigin(plan, date, profile);
  if (date !== last || origin?.kind !== 'stay') return null;
  const address = profile.homeAddress?.trim() || profile.home?.trim();
  return address ? { kind: 'home', name: 'home', address, lat: profile.homeLat, lng: profile.homeLng } : null;
}

export const originIsLocated = located;

// ---------------------------------------------------------------------------------------------
// Re-timing after a drag

/** Minutes of travel from a to b, when known. */
export type Leg = (a: Item, b: Item) => number | null;
export type Retimed = { ok: true; items: Item[] } | { ok: false; blocker: Item | null };

const roundUp5 = (t: number) => Math.ceil(t / 5) * 5;

/**
 * Lays a day out again after the planner reorders it. `before` is the day in time order; `after` is the same
 * items in the new order. Pinned items keep their times; flexible items keep their lengths and close up from
 * the first slot that changed, with travel between them where it is known. Gaps before the change are kept,
 * and anything after the change only moves if it would otherwise overlap.
 */
export function retime(date: string, before: Item[], after: Item[], leg: Leg = () => null): Retimed {
  const spans = new Map(before.map(i => [i.id, spanOf(i, date)!] as const));
  if (before.some(i => !spans.get(i.id))) return { ok: false, blocker: null };
  // Pinned items split the day into stretches; each stretch is laid out on its own.
  type Segment = { prev: Item | null; next: Item | null; items: Item[] };
  const segments = (list: Item[]) => {
    const out: Segment[] = [{ prev: null, next: null, items: [] }];
    for (const item of list) {
      if (isPinned(item)) { out[out.length - 1].next = item; out.push({ prev: item, next: null, items: [] }); }
      else out[out.length - 1].items.push(item);
    }
    return out;
  };
  const was = segments(before), now = segments(after);
  if (was.length !== now.length || was.some((s, n) => s.next?.id !== now[n].next?.id)) return { ok: false, blocker: null };

  const times = new Map<string, Span>();
  for (const [n, seg] of now.entries()) {
    const old = was[n].items;
    const k = seg.items.findIndex((item, j) => old[j]?.id !== item.id);
    const lost = k === -1 && old.length > seg.items.length;
    if (k === -1 && !lost) continue;
    const first = k === -1 ? seg.items.length : k;
    const prevEnd = (j: number) => (j > 0 ? times.get(seg.items[j - 1].id)?.to ?? spans.get(seg.items[j - 1].id)!.to : seg.prev ? spans.get(seg.prev.id)!.to : null);
    let anchor: number;
    if (first < old.length) anchor = spans.get(old[first].id)!.from;
    else if (first > 0) anchor = prevEnd(first)!;
    else if (seg.prev) anchor = spans.get(seg.prev.id)!.to;
    else if (seg.next) anchor = spans.get(seg.next.id)!.from - seg.items.reduce((t, i) => t + spans.get(i.id)!.to - spans.get(i.id)!.from, 0);
    else anchor = spans.get(seg.items[0].id)!.from;
    if (first > 0) anchor = Math.max(anchor, prevEnd(first)!);
    const lastChanged = Math.max(first, ...seg.items.map((item, j) => (old[j]?.id !== item.id ? j : -1)));
    let cursor = anchor;
    for (let j = first; j < seg.items.length; j++) {
      const item = seg.items[j];
      const own = spans.get(item.id)!;
      const length = own.to - own.from;
      // The first changed slot keeps its start; later ones follow on, plus travel from the item before.
      const travel = j > first ? leg(seg.items[j - 1], item) ?? 0 : 0;
      let start = j === first ? cursor : roundUp5(cursor + travel);
      // After the change, items keep their own time unless they would now overlap.
      if (j > lastChanged) {
        if (own.from >= start) { times.set(item.id, own); cursor = own.to; continue; }
      }
      start = Math.max(start, dayNo(date) * DAY);
      times.set(item.id, { from: start, to: start + length });
      cursor = start + length;
    }
    if (seg.next && cursor > spans.get(seg.next.id)!.from) return { ok: false, blocker: seg.next };
    if (cursor > (dayNo(date) + 1) * DAY) return { ok: false, blocker: null };
  }

  const items = after.map(item => {
    const t = times.get(item.id);
    if (!t) return item;
    const start = fromAbsolute(t.from), end = fromAbsolute(t.to);
    return { ...item, startDate: start.date, start: start.time, endDate: end.date === start.date ? undefined : end.date, end: end.time };
  });
  return { ok: true, items };
}

/** Moves one item a step earlier or later in the day and re-times the result. */
export function step(date: string, ordered: Item[], id: string, by: -1 | 1, leg?: Leg): Retimed {
  const n = ordered.findIndex(i => i.id === id);
  const to = n + by;
  if (n < 0 || to < 0 || to >= ordered.length) return { ok: true, items: ordered };
  const after = [...ordered];
  [after[n], after[to]] = [after[to], after[n]];
  return retime(date, ordered, after, leg);
}
