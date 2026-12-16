import clsx from 'clsx';
import { useAtomValue } from 'jotai';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Arrow, Bed, Calendar as CalendarIcon, Car, CategoryIcon, Dollar, Grip, Home, Lock, Note, Pin, Plane, Tick, Train, Walk } from '@/components/icons';
import { PlaceField } from '@/components/PlaceField';
import { Button, Check, Field, SelectField, Sheet, useSwipe } from '@/components/ui';
import { TRAVEL_WORD, useLegs } from '@/lib/legs';
import { api } from '@/lib/api';
import { downloadItemCalendar, googleCalendarUrl } from '@/lib/calendar';
import { featuresAtom, go, patchItem, profileAtom, removeItem, saveItem, sessionAtom, updatePlan, withAiConsent } from '@/lib/store';
import { absolute, dayOrigin, DEFAULT_LENGTH, defaultStart, findOverlap, fromAbsolute, isPinned, nextFreeStart, originIsLocated, retime, spanOf, step, type Origin } from '@/lib/schedule';
import { addMinutes, clock, longDay, money, ordered, shortDay, span, toMin, uid, zonedIso } from '@/lib/time';
import { CATEGORY_ACCENT, ITEM_ACCENTS, ITEM_CATEGORIES, PARTS, normalizeItemCategory, type Day, type Item, type ItemAccent, type ItemCategory, type Plan, type Travel } from '@/lib/types';
import { SuggestSheet } from './SuggestSheet';

const FALLBACK_TIME_ZONES = [
  'America/Toronto', 'America/Halifax', 'America/Winnipeg', 'America/Edmonton', 'America/Vancouver',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
  'Africa/Lagos', 'Europe/London', 'Europe/Paris', 'Asia/Tokyo', 'Australia/Sydney',
];
const IANA_TIME_ZONES = ['UTC', ...(typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : FALLBACK_TIME_ZONES)];

type TimeZoneGroup = { region: string; zones: { value: string; label: string }[] };
const TIME_ZONE_OFFSET_CACHE = new Map<string, string>();

const timeZoneOffset = (zone: string, date: string) => {
  const key = `${date}|${zone}`;
  const cached = TIME_ZONE_OFFSET_CACHE.get(key);
  if (cached) return cached;
  let offset = 'UTC+00:00';
  try {
    const instant = new Date(`${date || '2026-01-01'}T12:00:00Z`);
    const raw = new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(instant).find(part => part.type === 'timeZoneName')?.value;
    if (raw && raw !== 'GMT') offset = raw.replace('GMT', 'UTC');
  } catch { /* Keep the zone usable even if an older browser cannot format its offset. */ }
  TIME_ZONE_OFFSET_CACHE.set(key, offset);
  return offset;
};

const timeZoneGroups = (zones: string[], date: string): TimeZoneGroup[] => {
  const groups = new Map<string, TimeZoneGroup['zones']>();
  for (const zone of zones) {
    const [region, ...parts] = zone.split('/');
    const label = `${parts.length ? parts.join(' / ').replaceAll('_', ' ') : region} — ${timeZoneOffset(zone, date)}`;
    const list = groups.get(parts.length ? region : 'Universal') ?? [];
    list.push({ value: zone, label });
    groups.set(parts.length ? region : 'Universal', list);
  }
  return Array.from(groups, ([region, groupedZones]) => ({ region, zones: groupedZones }));
};

function TimeZoneOptions({ groups }: { groups: TimeZoneGroup[] }) {
  return groups.map(group => <optgroup key={group.region} label={group.region}>{group.zones.map(zone => <option key={zone.value} value={zone.value}>{zone.label}</option>)}</optgroup>);
}

const hhmm = (mins: number) => { const m = Math.max(0, Math.min(23 * 60 + 59, mins)); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
const AIRPORT_BUFFER_MINUTES = 180;

type SequencedFlight = { item: Item; departs: number; arrives: number };

const airportKey = (value?: string) => {
  const codes = value?.toUpperCase().match(/\b[A-Z]{3}\b/g);
  return codes?.at(-1) ?? value?.trim().toLocaleLowerCase('en-CA') ?? '';
};

/** Flights are sequenced across the whole trip, not independently within each displayed day. */
const flightSequence = (plan: Plan): SequencedFlight[] => plan.days
  .flatMap(day => day.items
    .filter(item => item.category === 'flight')
    .map(item => {
      const startDate = item.startDate ?? day.date;
      return {
        item,
        departs: Date.parse(`${startDate}T${item.start ?? '23:59'}:00Z`),
        arrives: Date.parse(`${item.endDate ?? startDate}T${item.end ?? item.start ?? '23:59'}:00Z`),
      };
    }))
  .sort((a, b) => a.departs - b.departs);

/** The stay transfer belongs after the connected outbound journey, not after a later return flight. */
const outboundArrivalFlightId = (flights: SequencedFlight[]) => {
  let arrival = flights[0];
  for (let index = 1; index < flights.length; index += 1) {
    const previous = flights[index - 1], current = flights[index];
    const previousArrival = airportKey(previous.item.flight?.to), currentDeparture = airportKey(current.item.flight?.from);
    const sameAirport = !!previousArrival && previousArrival === currentDeparture;
    const connectionWait = current.departs - previous.arrives;
    if (!sameAirport || connectionWait < -12 * 60 * 60 * 1000 || connectionWait > 36 * 60 * 60 * 1000) break;
    arrival = current;
  }
  return arrival?.item.id;
};

/** One day of the plan, in order, with the time between items and the travel between places worked out. */
type Toast = { text: string; undo?: Item[] };
const TRAVEL_ICON = { drive: Car, walk: Walk, transit: Train } as const;

export function Timeline({ plan, day, onAdd }: { plan: Plan; day: Day; onAdd: () => void }) {
  const session = useAtomValue(sessionAtom);
  const features = useAtomValue(featuresAtom);
  const profile = useAtomValue(profileAtom);
  const [editing, setEditing] = useState<Item | null>(null);
  const [timing, setTiming] = useState<Item | null>(null);
  const [window, setWindow] = useState<{ from: string; to: string } | null>(null);
  const [drag, setDrag] = useState<{ id: string; dy: number; target: number } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const press = useRef<{ id: string; y0: number; live: boolean } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const items = ordered(day.items);
  const featuredId = items.find(item => item.status === 'todo' && normalizeItemCategory(item.category) !== 'none')?.id;
  const mode = plan.travel ?? 'drive';
  const origin = dayOrigin(plan, day.date, profile);
  const originItem: Item | null = origin && originIsLocated(origin) ? { id: `origin:${day.date}`, title: origin.kind === 'home' ? 'home' : origin.name, status: 'todo', lat: origin.lat, lng: origin.lng } : null;
  const legOf = useLegs(originItem ? [originItem, ...items] : items, mode);
  const flights = flightSequence(plan);
  const firstFlightId = flights[0]?.item.id;
  const arrivalFlightId = outboundArrivalFlightId(flights);
  const canSuggest = !!session && features.ai;
  const suggestFor = (w: { from: string; to: string }) => withAiConsent(() => setWindow(w));
  const suggest = window && <SuggestSheet plan={plan} day={day} from={window.from} to={window.to} onClose={() => setWindow(null)} />;
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(null), 6000); return () => clearTimeout(timer); }, [toast]);

  const replaceDay = (next: Item[]) => updatePlan(plan.id, p => ({ ...p, days: p.days.map(d => (d.date === day.date ? { ...d, items: next } : d)) }));
  const applyOrder = (result: ReturnType<typeof retime>, moved: Item) => {
    if (!result.ok) {
      const blocker = result.blocker;
      setToast({ text: blocker ? `${moved.title} doesn’t fit before ${blocker.title} at ${clock(blocker.start!)}.` : `${moved.title} doesn’t fit in the day.` });
      return;
    }
    const before = day.items;
    const byId = new Map(result.items.map(i => [i.id, i] as const));
    if (result.items.every(i => { const was = before.find(b => b.id === i.id); return was?.start === i.start && was?.end === i.end; })) return;
    replaceDay(before.map(i => byId.get(i.id) ?? i));
    setToast({ text: `Moved ${moved.title}. Times updated.`, undo: before });
    navigator.vibrate?.(10);
  };
  const dropAt = (id: string, target: number) => {
    const moved = items.find(i => i.id === id)!;
    const rest = items.filter(i => i.id !== id);
    const after = [...rest.slice(0, target), moved, ...rest.slice(target)];
    if (after.every((i, n) => i.id === items[n].id)) return;
    applyOrder(retime(day.date, items, after, legOf), moved);
  };
  const targetFor = (id: string, y: number) => {
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-timeline-id]') ?? []).filter(el => el.dataset.timelineId !== id);
    return rows.filter(el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2 < y; }).length;
  };
  const gripFor = (item: Item) => isPinned(item)
    ? <span className="inline-flex h-9 w-8 items-center justify-start text-muted" title="Fixed time"><Lock width={15} height={15} aria-hidden="true" /><span className="sr-only">Fixed time</span></span>
    : <button
      type="button"
      aria-label={`Reorder ${item.title}. Drag, or use the up and down arrow keys.`}
      className={clsx('-ml-1.5 inline-flex h-11 w-9 cursor-grab touch-none items-center justify-center rounded-[3px] text-muted transition-colors hover:bg-wash hover:text-ink active:cursor-grabbing', drag?.id === item.id && 'text-accent')}
      onPointerDown={e => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); press.current = { id: item.id, y0: e.clientY, live: false }; }}
      onPointerMove={e => {
        const p = press.current;
        if (!p || p.id !== item.id) return;
        const dy = e.clientY - p.y0;
        if (!p.live && Math.abs(dy) < 4) return;
        if (!p.live) { p.live = true; navigator.vibrate?.(12); }
        setDrag({ id: item.id, dy, target: targetFor(item.id, e.clientY) });
      }}
      onPointerUp={e => { const p = press.current; press.current = null; if (p?.live) dropAt(item.id, targetFor(item.id, e.clientY)); setDrag(null); }}
      onPointerCancel={() => { press.current = null; setDrag(null); }}
      onKeyDown={e => {
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        e.preventDefault();
        applyOrder(step(day.date, items, item.id, e.key === 'ArrowUp' ? -1 : 1, legOf), item);
      }}
    ><Grip width={17} height={17} /></button>;

  if (!items.length) {
    return (
      <section className="flex animate-rise flex-col gap-4 pt-7">
        <OriginRow origin={origin} />
        <p className="font-serif text-[28px] leading-tight font-medium">Nothing planned for this day yet.</p>
        <div className="flex flex-wrap gap-2">
          {canSuggest && <Button variant="primary" onClick={() => suggestFor({ from: '09:00', to: '21:00' })}>Suggest a day</Button>}
          <Button variant="soft" onClick={onAdd}>Add the first thing</Button>
        </div>
        {suggest}
      </section>
    );
  }

  const last = items[items.length - 1];
  const lastEnds = last.start ? toMin(last.end ?? last.start) + (last.end ? 0 : 60) : null;
  const first = items[0];
  const firstIsFlightFromHome = first.id === firstFlightId && origin?.kind === 'home';
  const originLeg = originItem && !firstIsFlightFromHome ? legOf(originItem, first) : null;
  const rest = drag ? items.filter(i => i.id !== drag.id) : items;
  const insertBefore = drag ? rest[drag.target]?.id ?? 'end' : null;

  return (
    <section key={day.date} className="flex flex-col pt-5">
      {!firstIsFlightFromHome && <>
        <OriginRow origin={origin} />
        {origin && <Trail mode={mode} leg={originLeg} leaveBy={originLeg && first.start ? clock(hhmm(toMin(first.start) - originLeg)) : null} />}
      </>}
      <div ref={list} className="flex flex-col">
        {items.map((item, n) => {
          const next = items[n + 1];
          const here = spanOf(item, day.date), there = next ? spanOf(next, day.date) : null;
          const gap = here && there ? there.from - here.to : null;
          const leg = next ? legOf(item, next) : null;
          const tight = gap !== null && leg !== null && leg > Math.max(0, gap);
          const fix = tight && next && !isPinned(next) && here ? (() => {
            const start = fromAbsolute(Math.ceil((here.to + leg!) / 5) * 5);
            const length = there!.to - there!.from;
            const end = fromAbsolute(absolute(start.date, start.time) + length);
            const moved = { ...next, startDate: start.date, start: start.time, endDate: end.date === start.date ? undefined : end.date, end: end.time };
            return findOverlap(moved, day.date, plan) || start.date !== day.date ? null : { label: `Start ${next.title} at ${clock(start.time)}`, apply: () => saveItem(plan.id, day.date, moved) };
          })() : null;
          const dragged = drag?.id === item.id;
          return (
            <div key={item.id} data-timeline-id={item.id} className={clsx('relative', !drag && 'animate-rise')} style={{ animationDelay: `${Math.min(n, 6) * 40}ms`, ...(dragged ? { transform: `translateY(${drag.dy}px)`, zIndex: 30 } : {}) }}>
              {insertBefore === item.id && !dragged && <DropLine />}
              <div className={clsx(dragged && 'bg-ground shadow-[var(--shadow)] ring-1 ring-accent')}>
                <Row item={item} featured={item.id === featuredId} clash={next && here && there && there.from < here.to && item.category !== 'stay' && next.category !== 'stay' ? next.title : undefined}
                  rail={<TimeRail item={item} onTime={() => setTiming(item)} grip={gripFor(item)} />}
                  onOpen={() => setEditing(item)} onStatus={status => patchItem(plan.id, day.date, item.id, { status })} />
              </div>
              {item.category === 'flight' && <FlightRouteHint plan={plan} item={item} departFromHome={item.id === firstFlightId} transferToStay={item.id === arrivalFlightId} />}
              {next && !dragged && <Trail mode={mode} leg={leg} gap={gap} tight={tight} next={next} fix={fix}
                leaveBy={leg && next.start ? clock(hhmm(toMin(next.start) - leg)) : null}
                actions={gap !== null && gap >= 120 && here && next.start ? <>
                  {canSuggest && <button type="button" className="h-11 font-bold text-accent underline-offset-4 hover:underline" onClick={() => suggestFor({ from: fromAbsolute(here.to).time, to: next.start! })}>Suggest something nearby</button>}
                  <button type="button" className="h-11 font-bold text-ink underline-offset-4 hover:underline" onClick={onAdd}>Add something</button>
                </> : null} />}
            </div>
          );
        })}
        {insertBefore === 'end' && <DropLine />}
      </div>
      {canSuggest && lastEnds !== null && lastEnds <= 20 * 60 && (
        <Button variant="soft" className="mt-6 self-start" onClick={() => suggestFor({ from: hhmm(lastEnds), to: '22:00' })}>Suggest something for later</Button>
      )}
      {editing && <ItemSheet plan={plan} day={day} item={editing} onClose={() => setEditing(null)} />}
      {timing && <TimeSheet plan={plan} day={day} item={timing} onClose={() => setTiming(null)} />}
      {toast && <div className="fixed inset-x-4 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md animate-rise items-center justify-between gap-3 border border-ink bg-ink px-4 py-2 text-ground shadow-[var(--shadow)]" role="status">
        <span className="py-2 text-sm leading-snug">{toast.text}</span>
        {toast.undo && <button type="button" className="h-11 shrink-0 px-2 text-sm font-bold underline underline-offset-4" onClick={() => { replaceDay(toast.undo!); setToast(null); }}>Undo</button>}
      </div>}
      {suggest}
    </section>
  );
}

const DropLine = () => <div className="pointer-events-none absolute inset-x-0 -top-px z-20 h-[3px] bg-accent" aria-hidden="true" />;

/** Where the day begins: home, or the stay once the group has arrived. It heads the same centred path as the trails. */
function OriginRow({ origin }: { origin: Origin | null }) {
  if (!origin) return (
    <div className="grid grid-cols-[64px_1fr] items-center border-y border-line py-3 sm:grid-cols-[76px_1fr]">
      <Home width={20} height={20} className="text-muted" aria-hidden="true" />
      <div className="flex flex-col items-start">
        <p className="text-[13px] leading-snug text-muted">Add your home address so each day starts there.</p>
        <button type="button" className="-my-1 inline-flex min-h-11 items-center text-[13px] font-bold text-ink underline underline-offset-4" onClick={() => go('/profile')}>Add home</button>
      </div>
    </div>
  );
  const Icon = origin.kind === 'home' ? Home : Bed;
  return (
    <div className="grid grid-cols-[64px_1fr] sm:grid-cols-[76px_1fr]">
      <span aria-hidden="true" />
      <div className="flex min-w-0 flex-col items-center px-4 text-center">
        <span className="inline-flex items-center gap-2 font-serif text-[18px] leading-tight font-bold tracking-[-0.01em]"><Icon width={18} height={18} className="shrink-0 text-muted" aria-hidden="true" />{origin.kind === 'home' ? 'Leave home' : `Leave ${origin.name}`}</span>
        {origin.kind === 'home' && origin.address && <span className="mt-0.5 max-w-full truncate text-[12px] text-muted">{origin.address}</span>}
      </div>
    </div>
  );
}

/**
 * The path from one thing to the next, centred under the cards: a short line, what happens in between, a short line.
 * Lines are a fixed length so every gap reads alike; the minutes are in the words. With nothing to say it is just a line.
 */
function Trail({ mode, leg, gap = null, tight = false, next, leaveBy, fix, actions }: { mode: Travel; leg: number | null; gap?: number | null; tight?: boolean; next?: Item; leaveBy: string | null; fix?: { label: string; apply: () => void } | null; actions?: ReactNode }) {
  const Icon = TRAVEL_ICON[mode];
  const free = gap !== null ? gap - (leg ?? 0) : null;
  const words = leg !== null || (free !== null && free > 0);
  const line = clsx('w-0 border-l-[1.5px]', tight ? 'border-bad' : 'border-edge');
  return (
    <div className="grid grid-cols-[64px_1fr] sm:grid-cols-[76px_1fr]" aria-label={next ? `Between this and ${next.title}` : undefined}>
      <span aria-hidden="true" />
      <div className="flex flex-col items-center px-4 text-center text-[13px]">
        <span className={clsx(line, words ? 'h-4' : 'h-6')} aria-hidden="true" />
        {words && <div className="flex flex-col items-center gap-0.5 py-1.5">
          {leg !== null && <span className={clsx('num inline-flex items-center gap-1.5', tight ? 'font-semibold text-bad' : 'font-medium text-ink')}>
            <Icon width={15} height={15} className="shrink-0" aria-hidden="true" />
            {tight && gap !== null ? `${span(leg)} ${TRAVEL_WORD[mode]}, only ${gap > 0 ? span(gap) : 'no time'} between` : `${span(leg)} ${TRAVEL_WORD[mode]}${leaveBy ? ` · leave by ${leaveBy}` : ''}`}
          </span>}
          {free !== null && free > 0 && <span className="num text-muted">{span(free)} free</span>}
          {fix && <button type="button" onClick={fix.apply} className="-my-1 min-h-11 font-bold text-ink underline underline-offset-4">{fix.label}</button>}
          {actions && <div className="-my-1 flex flex-wrap justify-center gap-x-5">{actions}</div>}
        </div>}
        {words && <span className={clsx(line, 'h-4')} aria-hidden="true" />}
      </div>
    </div>
  );
}

function FlightRouteHint({ plan, item, departFromHome, transferToStay }: { plan: Plan; item: Item; departFromHome: boolean; transferToStay: boolean }) {
  const session = useAtomValue(sessionAtom);
  const profile = useAtomValue(profileAtom);
  const { places } = useAtomValue(featuresAtom);
  const [route, setRoute] = useState<{ home?: number; stay?: number } | null>(null);
  const f = item.flight;
  const showArrival = transferToStay && plan.kind === 'trip';
  const readyHome = departFromHome && !!session && places && Number.isFinite(profile.homeLat) && Number.isFinite(profile.homeLng) && Number.isFinite(f?.fromLat) && Number.isFinite(f?.fromLng) && !!item.start && !!item.startDate;
  const readyStay = showArrival && !!session && places && Number.isFinite(f?.toLat) && Number.isFinite(f?.toLng) && Number.isFinite(plan.stay?.lat) && Number.isFinite(plan.stay?.lng);
  useEffect(() => {
    if (!session || (!readyHome && !readyStay)) return;
    let live = true;
    void (async () => {
      const result: { home?: number; stay?: number } = {};
      if (readyHome) {
        const guess = addMinutes(item.startDate!, item.start!, -(AIRPORT_BUFFER_MINUTES + 60));
        const r = await api.route(session.token, [{ lat: profile.homeLat!, lng: profile.homeLng! }, { lat: f!.fromLat!, lng: f!.fromLng! }], 'drive', zonedIso(guess.date, guess.time, item.startZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone));
        result.home = r.legs[0]?.mins;
      }
      if (readyStay) {
        const r = await api.route(session.token, [{ lat: f!.toLat!, lng: f!.toLng! }, { lat: plan.stay!.lat!, lng: plan.stay!.lng! }], plan.travel ?? 'drive');
        result.stay = r.legs[0]?.mins;
      }
      if (live) setRoute(result);
    })().catch(() => { if (live) setRoute({}); });
    return () => { live = false; };
  }, [session?.token, readyHome, readyStay, item.startDate, item.start, item.startZone, profile.homeLat, profile.homeLng, f?.fromLat, f?.fromLng, f?.toLat, f?.toLng, plan.stay?.lat, plan.stay?.lng, plan.travel]);
  const missingHome = departFromHome && (!Number.isFinite(profile.homeLat) || !Number.isFinite(profile.homeLng));
  const missingDepartureAirport = departFromHome && (!Number.isFinite(f?.fromLat) || !Number.isFinite(f?.fromLng));
  const missingStay = showArrival && !plan.stay?.tbd && (!Number.isFinite(plan.stay?.lat) || !Number.isFinite(plan.stay?.lng));
  const homeMins = route?.home, stayMins = route?.stay;
  if (!departFromHome && !showArrival) return null;
  const leave = homeMins && item.startDate && item.start ? addMinutes(item.startDate, item.start, -(homeMins + AIRPORT_BUFFER_MINUTES)) : null;
  const departurePending = departFromHome && readyHome && route === null;
  const departureUnavailable = departFromHome && !missingHome && !missingDepartureAirport && (!readyHome || (route !== null && !homeMins));
  const arrivalPending = showArrival && readyStay && route === null;
  const arrivalUnavailable = showArrival && !missingStay && !plan.stay?.tbd && (!readyStay || (route !== null && !stayMins));
  return <div className="ml-[72px] mt-2 mb-4 flex flex-col gap-1 border-y border-accent bg-tint px-4 py-3 text-[13px] text-ink">
    {leave && homeMins && <span><strong>Leave home by {clock(leave.time)}</strong>{leave.date !== item.startDate ? ` on ${longDay(leave.date)}` : ''} · {span(homeMins)} drive with traffic estimate · 3 hours for check-in, checked bags and security</span>}
    {departurePending && <span><strong>Leave home by —</strong> Calculating the drive to the airport, plus 3 hours for check-in, checked bags and security.</span>}
    {departureUnavailable && <span><strong>Leave home by —</strong> Allow your travel time plus 3 hours for check-in, checked bags and security.</span>}
    {stayMins && <span><strong>{span(stayMins)} to your stay</strong> from the arrival airport</span>}
    {arrivalPending && <span><strong>Arrival transfer —</strong> Calculating travel time from the airport to your stay.</span>}
    {arrivalUnavailable && <span><strong>Arrival transfer —</strong> Route estimate unavailable. Allow time to collect your bags and travel to your stay.</span>}
    {missingHome && <span><strong>Leave home by —</strong> Add your home address in Profile to calculate it. Plan A will include 3 hours for check-in, checked bags and security.</span>}
    {!missingHome && missingDepartureAirport && <span><strong>Leave home by —</strong> Choose the departure airport from search to calculate it. Plan A will include 3 hours for check-in, checked bags and security.</span>}
    {showArrival && plan.stay?.tbd && <span>Your stay is marked TBD. Add it later to calculate the arrival transfer.</span>}
    {missingStay && <span>Add your hotel, rental or area in Edit to calculate the arrival transfer.</span>}
  </div>;
}

/** The time is its own target: tapping it changes only the time. The handle below it reorders the day. */
function TimeRail({ item, onTime, grip }: { item: Item; onTime: () => void; grip: ReactNode }) {
  const quiet = item.status === 'done' || item.status === 'skipped';
  return <div className="flex flex-col items-start">
    <button type="button" onClick={onTime} aria-label={`Change the time of ${item.title}`} className={clsx('num -ml-1.5 flex min-h-11 flex-col items-start rounded-[3px] px-1.5 pt-1 pb-1 text-left text-[13px] leading-tight transition-colors hover:bg-wash', quiet ? 'text-muted' : 'font-bold')}>
      <span>{item.start ? clock(item.start) : PARTS.find(p => p.id === item.part)?.label}</span>
      {item.end && <span className="pt-1 font-normal text-muted">{clock(item.end)}</span>}
    </button>
    {grip}
  </div>;
}

function ArtifactCheck({ item, onStatus }: { item: Item; onStatus: (s: Item['status']) => void }) {
  const complete = item.status === 'done' || item.status === 'skipped';
  return <div className="absolute top-1 right-1 z-[3]"><Check state={item.status} label={item.status === 'done' ? `Mark ${item.title} as not done` : `Mark ${item.title} as done`} onClick={() => { navigator.vibrate?.(10); onStatus(complete ? 'todo' : 'done'); }} /></div>;
}

function MetaCell({ label, value }: { label: string; value?: string | number | null }) {
  if (value === undefined || value === null || value === '') return <span aria-hidden="true" />;
  return <span>{label}<strong className="num mt-1 block truncate text-[12px] tracking-normal text-ink">{value}</strong></span>;
}

function Row({ item, featured, clash, rail, onOpen, onStatus }: { item: Item; featured: boolean; clash?: string; rail: ReactNode; onOpen: () => void; onStatus: (s: Item['status']) => void }) {
  const done = item.status === 'done', skipped = item.status === 'skipped';
  const swipe = useSwipe(() => onStatus(done ? 'todo' : 'done'), () => onStatus(skipped ? 'todo' : 'skipped'));
  const category = normalizeItemCategory(item.category);
  const accent: ItemAccent = item.accent ?? (category === 'none' ? 'brass' : CATEGORY_ACCENT[category]);
  const flight = item.flight;
  const details = [flight?.number && [flight.airline, flight.number].filter(Boolean).join(' '), flight?.from && flight?.to ? `${flight.from} to ${flight.to}` : item.place, item.startDate && item.endDate && item.endDate !== item.startDate ? `Arrives ${longDay(item.endDate)}` : item.start && item.end && (!item.endDate || item.endDate === item.startDate) ? span(toMin(item.end) - toMin(item.start)) : null, item.cost ? money(item.cost) : null, skipped ? 'Skipped' : null].filter(Boolean);
  if (category === 'none') return (
    <div {...swipe} className="grid grid-cols-[64px_1fr_auto] items-start border-t border-line py-4 sm:grid-cols-[76px_1fr_auto]">
      {rail}
      <button type="button" onClick={onOpen} className="flex flex-col gap-0.5 px-2 py-1 text-left transition-colors hover:bg-wash focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/20">
        <span className={clsx('font-serif text-[24px] leading-[1.05] tracking-[-0.015em] transition-colors', done ? 'font-medium text-muted line-through' : skipped ? 'font-medium text-muted' : 'font-bold')}>{item.title}</span>
        {details.length > 0 && <span className="text-[13px] text-muted">{details.join(' · ')}</span>}
        {item.note && <span className="text-[13px] text-muted">{item.note}</span>}
        {clash && <span className="text-[13px] font-medium text-bad">Runs into {clash}</span>}
      </button>
      <div className="-mt-1"><Check state={item.status} label={done ? `Mark ${item.title} as not done` : `Mark ${item.title} as done`} onClick={() => { navigator.vibrate?.(10); onStatus(done || skipped ? 'todo' : 'done'); }} /></div>
    </div>
  );

  const frame = clsx('artifact-card relative min-h-[172px] overflow-hidden border bg-surface', (done || skipped) && 'opacity-65');
  const frameProps = { className: frame, 'data-accent': accent, 'data-featured': featured ? 'true' : undefined };
  const sharedMeta = clash ? <span className="block border-t border-bad px-4 py-2 text-[12px] font-medium text-bad">Runs into {clash}</span> : null;

  if (category === 'flight') {
    const from = airportKey(flight?.from).toUpperCase() || '—';
    const to = airportKey(flight?.to).toUpperCase() || '—';
    const departsAt = item.startDate && item.start ? Date.parse(`${item.startDate}T${item.start}:00Z`) : NaN;
    const arrivesAt = item.endDate && item.end ? Date.parse(`${item.endDate}T${item.end}:00Z`) : NaN;
    const duration = Number.isFinite(departsAt) && Number.isFinite(arrivesAt) && arrivesAt > departsAt ? span(Math.round((arrivesAt - departsAt) / 60000)) : null;
    const arrivalLabel = item.end ? `${item.endDate && item.endDate !== item.startDate ? `${shortDay(item.endDate)} · ` : ''}${clock(item.end)}` : '—';
    return (
      <div {...swipe} className="grid grid-cols-[64px_1fr] border-t border-line py-4 sm:grid-cols-[76px_1fr]">
        {rail}
        <div {...frameProps} className={clsx(frame, 'flight-ticket')}>
          <span className="absolute inset-y-0 left-0 w-9 bg-[var(--artifact-accent)]" aria-hidden="true" />
          <button type="button" onClick={onOpen} className="relative z-[1] flex w-full flex-col text-left">
            <span className="flex items-start justify-between gap-3 px-4 pt-3 pb-2 pl-12 pr-12">
              <span className="text-[10px] font-bold uppercase tracking-[.2em] text-muted">Flight{flight?.number ? ` · ${flight.number}` : ''}</span>
              {flight?.airline && <span className="truncate text-[9px] font-bold uppercase tracking-[.12em] text-muted">{flight.airline}</span>}
            </span>
            <span className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 border-y border-line px-4 py-3 pl-12">
              <span><strong className="block font-serif text-[38px] leading-none font-bold tracking-[-0.03em]">{from}</strong><span className="mt-1 block truncate text-[10px] uppercase tracking-[.16em] text-muted">{flight?.from}</span></span>
              <Arrow className="text-muted" width={24} height={24} aria-hidden="true" />
              <span><strong className="block font-serif text-[38px] leading-none font-bold tracking-[-0.03em]">{to}</strong><span className="mt-1 block truncate text-[10px] uppercase tracking-[.16em] text-muted">{flight?.to}</span></span>
            </span>
            <span className="flight-ticket-cut grid grid-cols-3 gap-3 px-4 py-3 pl-12 text-[10px] uppercase tracking-[.14em] text-muted">
              <span>Departs<strong className="num mt-1 block text-[13px] tracking-normal text-ink">{item.start ? clock(item.start) : '—'}</strong></span>
              <span>Arrives<strong className="num mt-1 block text-[13px] tracking-normal text-ink">{arrivalLabel}</strong></span>
              <span>Duration<strong className="num mt-1 block text-[13px] tracking-normal text-ink">{duration ?? '—'}</strong></span>
            </span>
            {sharedMeta}
          </button>
          <ArtifactCheck item={item} onStatus={onStatus} />
        </div>
      </div>
    );
  }

  if (category === 'stay') return <div {...swipe} className="grid grid-cols-[64px_1fr] border-t border-line py-4 sm:grid-cols-[76px_1fr]">
    {rail}
    <div {...frameProps}>
      <span className="absolute inset-y-0 left-0 flex w-10 items-end justify-center bg-[var(--artifact-accent)] pb-4 text-[9px] font-bold tracking-[.2em] text-[var(--artifact-on)] [writing-mode:vertical-rl]" aria-hidden="true">STAY</span>
      <button type="button" onClick={onOpen} className="flex min-h-[172px] w-full flex-col pl-10 text-left">
        <span className="flex min-h-9 items-center justify-between gap-3 border-b border-line px-4 pr-12 text-[9px] font-bold uppercase tracking-[.18em] text-muted"><span>Hotel key</span>{item.stay?.confirmation && <span className="truncate">Ref {item.stay.confirmation}</span>}</span>
        <span className="grid flex-1 grid-cols-[1fr_auto] items-center gap-3 px-4 py-3">
          <span><strong className="block font-serif text-[22px] leading-[1.02] tracking-[-.02em]">{item.title}</strong>{item.place && <span className="mt-1 block truncate text-[11px] text-muted">{item.place}</span>}</span>
          {item.stay?.room && <span className="min-w-12 border border-[var(--artifact-accent)] bg-[var(--artifact-tint)] px-2 py-2 text-center"><span className="block text-[8px] font-bold uppercase tracking-[.14em] text-muted">Room</span><strong className="num mt-1 block font-serif text-xl">{item.stay.room}</strong></span>}
        </span>
        <span className="grid min-h-12 grid-cols-3 gap-3 border-t border-line px-4 py-2 text-[9px] uppercase tracking-[.14em] text-muted">
          <MetaCell label="Check in" value={item.start ? clock(item.start) : PARTS.find(p => p.id === item.part)?.label} />
          <MetaCell label="Check out" value={item.end ? clock(item.end) : undefined} />
          <MetaCell label="Cost" value={item.cost ? money(item.cost) : undefined} />
        </span>
        {sharedMeta}
      </button>
      <ArtifactCheck item={item} onStatus={onStatus} />
    </div>
  </div>;

  if (category === 'food') return <div {...swipe} className="grid grid-cols-[64px_1fr] border-t border-line py-4 sm:grid-cols-[76px_1fr]">
    {rail}
    <div {...frameProps}>
      <button type="button" onClick={onOpen} className="flex min-h-[172px] w-full flex-col text-left">
        <span className="flex min-h-10 items-center justify-between bg-[var(--artifact-accent)] px-4 pr-12 text-[9px] font-bold uppercase tracking-[.2em] text-[var(--artifact-on)]"><span>Reservation</span><span>{item.food?.partySize ? `Table for ${item.food.partySize}` : 'Food'}</span></span>
        <span className="flex flex-1 flex-col justify-center px-4 py-3 text-center">
          <strong className="font-serif text-[26px] leading-none tracking-[-.02em]">{item.title}</strong>
          {item.place && <span className="mx-auto mt-2 max-w-full truncate border-y border-line px-4 py-1 text-[11px] text-muted">{item.place}</span>}
        </span>
        <span className="grid min-h-12 grid-cols-3 gap-3 border-t border-line px-4 py-2 text-[9px] uppercase tracking-[.14em] text-muted">
          <MetaCell label="Time" value={item.start ? clock(item.start) : PARTS.find(p => p.id === item.part)?.label} />
          <MetaCell label="Reference" value={item.food?.reservation} />
          <MetaCell label="Cost" value={item.cost ? money(item.cost) : undefined} />
        </span>
        {sharedMeta}
      </button>
      <ArtifactCheck item={item} onStatus={onStatus} />
    </div>
  </div>;

  if (category === 'transport') {
    const routeReady = item.transport?.from || item.transport?.to;
    return <div {...swipe} className="grid grid-cols-[64px_1fr] border-t border-line py-4 sm:grid-cols-[76px_1fr]">
      {rail}
      <div {...frameProps} className={clsx(frame, 'transit-ticket')}>
        <button type="button" onClick={onOpen} className="flex min-h-[172px] w-full flex-col text-left">
          <span className="flex min-h-9 items-center justify-between border-b border-line px-4 pr-12 text-[9px] font-bold uppercase tracking-[.18em] text-muted"><span>Transit</span><span className="truncate">{[item.transport?.operator, item.transport?.service].filter(Boolean).join(' · ')}</span></span>
          <span className="relative flex flex-1 flex-col justify-center overflow-hidden bg-[var(--artifact-tint)] px-4 py-3">
            <span className="absolute inset-y-0 left-0 w-2 bg-[var(--artifact-accent)]" aria-hidden="true" />
            <strong className="pl-2 font-serif text-[22px] leading-none tracking-[-.02em]">{item.title}</strong>
            {routeReady && <span className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2 pl-2"><span className="truncate text-[13px] font-bold">{item.transport?.from}</span><Arrow width={18} height={18} className="text-muted" /><span className="truncate text-right text-[13px] font-bold">{item.transport?.to}</span></span>}
          </span>
          <span className="grid min-h-12 grid-cols-3 gap-3 border-t border-dashed border-edge px-4 py-2 text-[9px] uppercase tracking-[.14em] text-muted">
            <MetaCell label="Departs" value={item.start ? clock(item.start) : PARTS.find(p => p.id === item.part)?.label} />
            <MetaCell label="Arrives" value={item.end ? clock(item.end) : undefined} />
            <MetaCell label="Seat" value={item.transport?.seat} />
          </span>
          {sharedMeta}
        </button>
        <ArtifactCheck item={item} onStatus={onStatus} />
      </div>
    </div>;
  }

  return <div {...swipe} className="grid grid-cols-[64px_1fr] border-t border-line py-4 sm:grid-cols-[76px_1fr]">
    {rail}
    <div {...frameProps}>
      <span className="absolute inset-y-0 left-0 flex w-11 items-center justify-center bg-[var(--artifact-accent)] text-[var(--artifact-on)]" aria-hidden="true"><CategoryIcon category="activity" width={20} height={20} /></span>
      <button type="button" onClick={onOpen} className="flex min-h-[172px] w-full flex-col pl-11 text-left">
        <span className="flex min-h-9 items-center justify-between border-b border-line px-4 pr-12 text-[9px] font-bold uppercase tracking-[.18em] text-muted"><span>Admission</span>{item.activity?.reference && <span className="truncate">Ref {item.activity.reference}</span>}</span>
        <span className="flex flex-1 flex-col justify-center px-4 py-3"><strong className="font-serif text-[25px] leading-[1.02] tracking-[-.02em]">{item.title}</strong>{item.place && <span className="mt-1 truncate text-[11px] text-muted">{item.place}</span>}</span>
        <span className="grid min-h-12 grid-cols-3 gap-3 border-t border-line px-4 py-2 text-[9px] uppercase tracking-[.14em] text-muted">
          <MetaCell label="Starts" value={item.start ? clock(item.start) : PARTS.find(p => p.id === item.part)?.label} />
          <MetaCell label="Duration" value={item.start && item.end ? span(toMin(item.end) - toMin(item.start)) : undefined} />
          <MetaCell label="Cost" value={item.cost ? money(item.cost) : undefined} />
        </span>
        {sharedMeta}
      </button>
      <ArtifactCheck item={item} onStatus={onStatus} />
    </div>
  </div>;
}

/** Add or change one item. A new item starts an hour after the last one in the day. */
const fieldClass = 'h-12 w-full min-w-0 rounded-[4px] border border-edge bg-surface px-3 text-base text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20';
const roundUp5 = (mins: number) => Math.ceil(mins / 5) * 5;

export interface When { startDate: string; start: string; endDate: string; end: string }

/** Changing the start carries the end with it, so the item keeps its length; changing the end changes only the end. */
function nextWhen(prev: When, change: Partial<When>): When {
  const merged = { ...prev, ...change };
  if (!('start' in change) && !('startDate' in change)) return merged;
  if (!merged.start || !merged.startDate || !prev.start || !prev.end) return merged;
  const length = absolute(prev.endDate || prev.startDate, prev.end) - absolute(prev.startDate, prev.start);
  const end = fromAbsolute(absolute(merged.startDate, merged.start) + (length > 0 ? length : DEFAULT_LENGTH));
  return { ...merged, endDate: end.date, end: end.time };
}

/** What stops this time being saved, and the one-tap way out when there is one. */
function whenProblem(plan: Plan, date: string, candidate: Item, when: When): { text: string; fix?: { label: string; when: When } } | null {
  const first = plan.days[0].date, last = plan.days[plan.days.length - 1].date;
  if (!when.startDate || !when.start) return { text: 'Choose when it starts.' };
  if (when.startDate < first || when.startDate > last) return { text: `Pick a start between ${shortDay(first)} and ${shortDay(last)}.` };
  if (!when.end || !when.endDate) return { text: 'Choose when it ends.' };
  if (absolute(when.endDate, when.end) <= absolute(when.startDate, when.start)) return { text: 'It has to end after it starts.' };
  const longRunning = candidate.category === 'flight' || candidate.category === 'stay';
  if (!longRunning && when.endDate > last) return { text: `Only flights and stays can end after ${shortDay(last)}.` };
  const probe = { ...candidate, ...when };
  const clash = findOverlap(probe, date, plan);
  if (!clash) return null;
  const free = nextFreeStart(probe, date, plan);
  const clashWhen = clash.start ? `${clock(clash.start)}${clash.end ? `–${clock(clash.end)}` : ''}` : '';
  const fits = free && free.startDate <= last;
  return { text: `Overlaps ${clash.title}${clashWhen ? `, ${clashWhen}` : ''}.`, fix: fits ? { label: `Move to ${clock(free.start)}${free.startDate !== when.startDate ? ` on ${shortDay(free.startDate)}` : ''}`, when: free } : undefined };
}

/** Start and end, each a single date-and-time row, so the two never drift apart. */
function WhenRows({ plan, when, onChange, labels = ['Starts', 'Ends'], problem, onFix }: { plan: Plan; when: When; onChange: (change: Partial<When>) => void; labels?: [string, string]; problem: ReturnType<typeof whenProblem>; onFix: (when: When) => void }) {
  const first = plan.days[0].date, last = plan.days[plan.days.length - 1].date;
  const row = 'grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-end gap-2 py-2.5';
  const label = 'col-span-2 -mb-1 text-[13px] font-semibold';
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col border-y border-line">
        <div className={row}>
          <span className={label}>{labels[0]}</span>
          <input aria-label={`${labels[0]}: date`} type="date" min={first} max={last} value={when.startDate} onChange={e => onChange({ startDate: e.target.value })} className={clsx(fieldClass, 'num px-2.5')} />
          <input aria-label={`${labels[0]}: time`} type="time" step={300} value={when.start} onChange={e => onChange({ start: e.target.value })} className={clsx(fieldClass, 'num px-2.5')} />
        </div>
        <div className={clsx(row, 'border-t border-line')}>
          <span className={label}>{labels[1]}</span>
          <input aria-label={`${labels[1]}: date`} type="date" min={when.startDate || first} value={when.endDate} onChange={e => onChange({ endDate: e.target.value })} className={clsx(fieldClass, 'num px-2.5')} />
          <input aria-label={`${labels[1]}: time`} type="time" step={300} value={when.end} onChange={e => onChange({ end: e.target.value })} className={clsx(fieldClass, 'num px-2.5')} />
        </div>
      </div>
      {problem && <div role="alert" className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] font-medium text-bad">
        <span>{problem.text}</span>
        {problem.fix && <button type="button" onClick={() => onFix(problem.fix!.when)} className="h-11 font-bold text-ink underline underline-offset-4">{problem.fix.label}</button>}
      </div>}
    </div>
  );
}

const IconRow = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <div className="grid grid-cols-[28px_minmax(0,1fr)] items-start gap-2.5">
    <span className="flex h-12 items-center justify-center text-muted" aria-hidden="true">{icon}</span>
    <div className="min-w-0">{children}</div>
  </div>
);

/** Only the times, for the quick change: tapping the time on the timeline opens this. */
export function TimeSheet({ plan, day, item, onClose }: { plan: Plan; day: Day; item: Item; onClose: () => void }) {
  const startDate = item.startDate ?? day.date;
  const fallbackEnd = fromAbsolute(absolute(startDate, item.start ?? '09:00') + DEFAULT_LENGTH);
  const [when, setWhen] = useState<When>({ startDate, start: item.start ?? '09:00', endDate: item.end ? item.endDate ?? startDate : fallbackEnd.date, end: item.end ?? fallbackEnd.time });
  const problem = whenProblem(plan, day.date, item, when);
  const save = () => { saveItem(plan.id, day.date, { ...item, ...when, endDate: when.endDate === when.startDate ? undefined : when.endDate, part: undefined }); onClose(); };
  return (
    <Sheet title="Change the time" onClose={onClose} footer={<Button variant="primary" className="flex-1" disabled={!!problem} onClick={save}>Save</Button>}>
      <p className="font-serif text-[22px] leading-tight font-bold">{item.title}</p>
      <WhenRows plan={plan} when={when} labels={item.category === 'flight' ? ['Departs', 'Arrives'] : ['Starts', 'Ends']} onChange={change => setWhen(prev => nextWhen(prev, change))} problem={problem} onFix={setWhen} />
    </Sheet>
  );
}

export function ItemSheet({ plan, day, item, onClose }: { plan: Plan; day: Day; item?: Item; onClose: () => void }) {
  const [title, setTitle] = useState(item?.title ?? '');
  const initialCategory = normalizeItemCategory(item?.category);
  const [category, setCategory] = useState<ItemCategory>(initialCategory);
  const [accent, setAccent] = useState<ItemAccent>(item?.accent ?? (initialCategory === 'none' ? 'brass' : CATEGORY_ACCENT[initialCategory]));
  // A new item starts when the last thing on the day ends, and runs an hour.
  const [when, setWhen] = useState<When>(() => {
    if (item?.start) {
      const startDate = item.startDate ?? day.date;
      const end = item.end ? { date: item.endDate ?? startDate, time: item.end } : fromAbsolute(absolute(startDate, item.start) + DEFAULT_LENGTH);
      return { startDate, start: item.start, endDate: end.date, end: end.time };
    }
    const from = defaultStart(day.items, day.date);
    const end = fromAbsolute(absolute(from.date, from.time) + DEFAULT_LENGTH);
    return { startDate: from.date, start: from.time, endDate: end.date, end: end.time };
  });
  const timeTouched = useRef(!!item);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [startZone, setStartZone] = useState(item?.startZone ?? deviceZone);
  const [endZone, setEndZone] = useState(item?.endZone ?? item?.startZone ?? deviceZone);
  const [place, setPlace] = useState(item?.place ?? '');
  // The address and map position stay only while the place is the one that was picked from the search.
  const [spot, setSpot] = useState<{ address?: string; lat?: number; lng?: number }>(item ? { address: item.address, lat: item.lat, lng: item.lng } : {});
  const [cost, setCost] = useState(item?.cost ? String(item.cost) : '');
  const [note, setNote] = useState(item?.note ?? '');
  const [fixed, setFixed] = useState(!!item?.fixed);
  const [alertMinutes, setAlertMinutes] = useState(item?.alertMinutes === undefined ? '' : String(item.alertMinutes));
  const [airline, setAirline] = useState(item?.flight?.airline ?? '');
  const [flightNumber, setFlightNumber] = useState(item?.flight?.number ?? '');
  const [from, setFrom] = useState(item?.flight?.from ?? '');
  const [fromSpot, setFromSpot] = useState<{ address?: string; lat?: number; lng?: number }>({ address: item?.flight?.fromAddress, lat: item?.flight?.fromLat, lng: item?.flight?.fromLng });
  const [to, setTo] = useState(item?.flight?.to ?? '');
  const [toSpot, setToSpot] = useState<{ address?: string; lat?: number; lng?: number }>({ address: item?.flight?.toAddress, lat: item?.flight?.toLat, lng: item?.flight?.toLng });
  const [activityReference, setActivityReference] = useState(item?.activity?.reference ?? '');
  const [stayConfirmation, setStayConfirmation] = useState(item?.stay?.confirmation ?? '');
  const [stayRoom, setStayRoom] = useState(item?.stay?.room ?? '');
  const [partySize, setPartySize] = useState(item?.food?.partySize ? String(item.food.partySize) : '');
  const [foodReservation, setFoodReservation] = useState(item?.food?.reservation ?? '');
  const [transportFrom, setTransportFrom] = useState(item?.transport?.from ?? '');
  const [transportTo, setTransportTo] = useState(item?.transport?.to ?? '');
  const [transportOperator, setTransportOperator] = useState(item?.transport?.operator ?? '');
  const [transportService, setTransportService] = useState(item?.transport?.service ?? '');
  const [transportSeat, setTransportSeat] = useState(item?.transport?.seat ?? '');
  const [moreOpen, setMoreOpen] = useState(!!item && initialCategory !== 'none');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const timeZones = useMemo(() => Array.from(new Set([deviceZone, startZone, endZone, ...IANA_TIME_ZONES])), [deviceZone, startZone, endZone]);
  const departureTimeZones = useMemo(() => timeZoneGroups(timeZones, when.startDate), [timeZones, when.startDate]);
  const arrivalTimeZones = useMemo(() => timeZoneGroups(timeZones, when.endDate), [timeZones, when.endDate]);
  const isFlight = category === 'flight';
  const alwaysFixed = isFlight || category === 'stay';
  const effectiveTitle = title.trim() || (isFlight && from.trim() && to.trim() ? `Flight ${from.trim()} to ${to.trim()}` : '');

  // Once a place is picked for a new item, leave time to get there from whatever comes before it.
  const before = useMemo(() => {
    const spans = day.items.map(i => ({ i, s: spanOf(i, day.date) })).filter(x => x.s && x.i.id !== item?.id);
    return spans.sort((a, b) => b.s!.to - a.s!.to)[0]?.i;
  }, [day.items, day.date, item?.id]);
  const draft: Item = { id: item?.id ?? 'draft', title: effectiveTitle, status: 'todo', lat: spot.lat, lng: spot.lng };
  const legOf = useLegs(before && !timeTouched.current && typeof spot.lat === 'number' ? [before, draft] : [], plan.travel ?? 'drive');
  const leg = before ? legOf(before, draft) : null;
  useEffect(() => {
    if (timeTouched.current || !before || leg === null) return;
    const ends = spanOf(before, day.date)!.to;
    const start = fromAbsolute(roundUp5(ends + leg));
    setWhen(prev => nextWhen(prev, { startDate: start.date, start: start.time }));
  }, [leg, before, day.date]);

  const candidate: Item = { ...(item ?? { id: 'new', status: 'todo' as const }), title: effectiveTitle, category };
  const problem = whenProblem(plan, day.date, candidate, when);
  const changeWhen = (change: Partial<When>) => { timeTouched.current = true; setDirty(true); setWhen(prev => nextWhen(prev, change)); };
  const attemptClose = () => { if (!dirty || confirm('Discard the changes to this item?')) onClose(); };
  const chooseCategory = (next: ItemCategory) => {
    setCategory(next);
    setAccent(next === 'none' ? 'brass' : CATEGORY_ACCENT[next]);
    setDirty(true);
  };
  const built = (): Item => ({
    id: item?.id ?? uid(), title: effectiveTitle, category, status: item?.status ?? 'todo',
    accent: category === 'none' ? undefined : accent,
    startDate: when.startDate, start: when.start, endDate: when.endDate === when.startDate ? undefined : when.endDate, end: when.end,
    startZone: startZone.trim() || undefined, endZone: endZone.trim() || undefined,
    fixed: !alwaysFixed && fixed ? true : undefined,
    place: isFlight ? from.trim() || undefined : place.trim() || undefined,
    ...(!isFlight && place.trim() ? spot : {}), cost: +cost > 0 ? +cost : undefined, note: note.trim() || undefined, alertMinutes: alertMinutes === '' ? undefined : +alertMinutes as Item['alertMinutes'],
    ...(isFlight ? { flight: { airline: airline.trim() || undefined, number: flightNumber.trim() || undefined, from: from.trim() || undefined, fromAddress: fromSpot.address, fromLat: fromSpot.lat, fromLng: fromSpot.lng, to: to.trim() || undefined, toAddress: toSpot.address, toLat: toSpot.lat, toLng: toSpot.lng } } : {}),
    ...(category === 'activity' ? { activity: { reference: activityReference.trim() || undefined } } : {}),
    ...(category === 'stay' ? { stay: { confirmation: stayConfirmation.trim() || undefined, room: stayRoom.trim() || undefined } } : {}),
    ...(category === 'food' ? { food: { partySize: +partySize > 0 ? Math.round(+partySize) : undefined, reservation: foodReservation.trim() || undefined } } : {}),
    ...(category === 'transport' ? { transport: { from: transportFrom.trim() || undefined, to: transportTo.trim() || undefined, operator: transportOperator.trim() || undefined, service: transportService.trim() || undefined, seat: transportSeat.trim() || undefined } } : {}),
  });
  const save = () => { saveItem(plan.id, day.date, built()); onClose(); };
  const missingAirports = isFlight && (!from.trim() || !to.trim());
  const canSave = !!effectiveTitle && !problem && !missingAirports;
  const placeHint = spot.address && spot.address !== place ? spot.address : undefined;

  return (
    <Sheet
      title={item ? 'Edit' : 'Add to the day'}
      onClose={attemptClose}
      footer={<>
        {item && <Button variant="danger" onClick={() => { if (confirm(`Remove "${item.title}"?`)) { removeItem(plan.id, day.date, item.id); onClose(); } }}>Remove</Button>}
        <Button variant="primary" className="flex-1" disabled={!canSave} onClick={save}>{item ? 'Save' : 'Add'}</Button>
      </>}
    >
      <div className="flex flex-col gap-4" onChangeCapture={() => setDirty(true)}>
        <label className="flex flex-col">
          <span className="sr-only">What</span>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder={isFlight ? 'Named from the airports' : 'Dinner, check-in, museum'} required={!isFlight} autoFocus={!item && !isFlight} enterKeyHint="next"
            className="h-14 w-full rounded-[4px] border border-edge bg-surface px-3 font-serif text-[22px] font-bold tracking-[-0.01em] text-ink placeholder:font-medium placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20" />
        </label>

        <WhenRows plan={plan} when={when} labels={isFlight ? ['Departs', 'Arrives'] : ['Starts', 'Ends']} onChange={changeWhen} problem={problem} onFix={next => { timeTouched.current = true; setDirty(true); setWhen(next); }} />

        <div className="flex flex-col gap-3">
          {isFlight ? <>
            <IconRow icon={<Plane width={20} height={20} />}><PlaceField hideLabel label="Departure airport" value={from} placeholder="From: airport name or code" hint={fromSpot.address} onText={text => { setFrom(text); setFromSpot({}); }} onPick={p => { setFrom(p.name); setFromSpot({ address: p.address ?? p.detail, lat: p.lat, lng: p.lng }); }} /></IconRow>
            <IconRow icon={<Pin width={20} height={20} />}><PlaceField hideLabel label="Arrival airport" value={to} placeholder="To: airport name or code" hint={toSpot.address} onText={text => { setTo(text); setToSpot({}); }} onPick={p => { setTo(p.name); setToSpot({ address: p.address ?? p.detail, lat: p.lat, lng: p.lng }); }} /></IconRow>
          </> : <IconRow icon={<Pin width={20} height={20} />}>
            <PlaceField hideLabel label="Where" value={place} placeholder="Where" hint={placeHint} near={plan.at}
              onText={text => { setPlace(text); setSpot({}); }}
              onPick={p => { setPlace(p.name); setSpot({ address: p.address ?? p.detail, lat: p.lat, lng: p.lng }); }} />
          </IconRow>}
          <IconRow icon={<Dollar width={20} height={20} />}>
            <label><span className="sr-only">Cost in dollars</span><input type="number" inputMode="decimal" min={0} value={cost} onChange={e => setCost(e.target.value)} placeholder="Cost" className={clsx(fieldClass, 'num max-w-44')} /></label>
          </IconRow>
          <IconRow icon={<Note width={20} height={20} />}>
            <label><span className="sr-only">Note</span><textarea value={note} maxLength={500} onChange={e => setNote(e.target.value)} rows={2} placeholder="Note" className={clsx(fieldClass, 'h-auto min-h-12 resize-y py-3 leading-snug')} /></label>
          </IconRow>
        </div>

        <button type="button" aria-expanded={moreOpen} onClick={() => setMoreOpen(open => !open)} className="flex h-12 items-center justify-between border-y border-line text-left text-sm font-semibold">
          <span>More</span>
          <span className="flex items-center gap-1.5 font-medium text-muted"><CategoryIcon category={category} width={16} height={16} />{ITEM_CATEGORIES.find(c => c.id === category)?.label}{alwaysFixed || fixed ? ' · Fixed time' : ''}</span>
        </button>

        {moreOpen && <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Category</span>
            <div className="grid grid-cols-3 border-t border-l border-line" aria-label="Category">
              {ITEM_CATEGORIES.map(c => <button key={c.id} type="button" aria-pressed={category === c.id} onClick={() => chooseCategory(c.id)} className={clsx('inline-flex min-h-12 items-center justify-center gap-1.5 border-r border-b border-line px-2 text-[12px] transition-colors', category === c.id ? 'bg-ink font-bold text-ground' : 'bg-surface font-medium text-muted hover:bg-wash hover:text-ink')}><CategoryIcon category={c.id} width={15} height={15} />{c.label}</button>)}
            </div>
          </div>

          {category !== 'none' && <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Card colour</span>
            <div className="grid grid-cols-3 gap-2" aria-label="Card colour">
              {ITEM_ACCENTS.map(option => <button key={option.id} type="button" aria-pressed={accent === option.id} onClick={() => { setAccent(option.id); setDirty(true); }} className={clsx('accent-choice flex min-h-11 items-center gap-2 border px-2 text-left text-[12px] font-semibold transition-colors', accent === option.id ? 'border-ink bg-wash' : 'border-line bg-surface')} data-accent={option.id}><span className="h-5 w-5 shrink-0 bg-[var(--artifact-accent)]" aria-hidden="true" />{option.label}</button>)}
            </div>
          </div>}

          {alwaysFixed
            ? <p className="flex items-center gap-2.5 text-[13px] text-muted"><Lock width={18} height={18} />{isFlight ? 'Flights' : 'Stays'} keep their time when you reorder the day.</p>
            : <button type="button" aria-pressed={fixed} onClick={() => { setFixed(f => !f); setDirty(true); }} className="flex min-h-14 items-center gap-3 border-y border-line text-left">
              <Lock width={20} height={20} className="shrink-0 text-muted" />
              <span className="flex flex-1 flex-col"><span className="text-sm font-semibold">Fixed time</span><span className="text-[13px] text-muted">Stays put when you reorder the day.</span></span>
              {fixed ? <span className="inline-flex h-6 w-6 animate-pop items-center justify-center rounded-[2px] bg-accent text-on-accent"><Tick width={13} height={13} /></span> : <span className="h-6 w-6 rounded-[2px] border border-ring" />}
            </button>}

          {isFlight && <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3"><Field label="Airline" value={airline} onChange={e => setAirline(e.target.value)} placeholder="Air Canada" /><Field label="Flight number" value={flightNumber} onChange={e => setFlightNumber(e.target.value)} placeholder="AC 123" /></div>
            <SelectField label="Departure time zone" hint="Offset shown for the departure date." value={startZone} onChange={e => setStartZone(e.target.value)}><TimeZoneOptions groups={departureTimeZones} /></SelectField>
            <SelectField label="Arrival time zone" hint="Offset shown for the arrival date." value={endZone} onChange={e => setEndZone(e.target.value)}><TimeZoneOptions groups={arrivalTimeZones} /></SelectField>
          </div>}
          {category === 'activity' && <Field label="Ticket or booking reference" value={activityReference} onChange={e => setActivityReference(e.target.value)} placeholder="TKT-2048" />}
          {category === 'stay' && <div className="grid grid-cols-2 gap-3"><Field label="Confirmation" value={stayConfirmation} onChange={e => setStayConfirmation(e.target.value)} placeholder="H7K29" /><Field label="Room" value={stayRoom} onChange={e => setStayRoom(e.target.value)} placeholder="412" /></div>}
          {category === 'food' && <div className="grid grid-cols-2 gap-3"><Field label="Party size" type="number" inputMode="numeric" min={1} value={partySize} onChange={e => setPartySize(e.target.value)} placeholder="2" /><Field label="Reservation" value={foodReservation} onChange={e => setFoodReservation(e.target.value)} placeholder="RSV-82" /></div>}
          {category === 'transport' && <div className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3"><Field label="From" value={transportFrom} onChange={e => setTransportFrom(e.target.value)} placeholder="Union Station" /><Field label="To" value={transportTo} onChange={e => setTransportTo(e.target.value)} placeholder="Montréal" /></div>
            <div className="grid grid-cols-2 gap-3"><Field label="Operator" value={transportOperator} onChange={e => setTransportOperator(e.target.value)} placeholder="VIA Rail" /><Field label="Service" value={transportService} onChange={e => setTransportService(e.target.value)} placeholder="Train 64" /></div>
            <Field className="max-w-40" label="Seat" value={transportSeat} onChange={e => setTransportSeat(e.target.value)} placeholder="7A" />
          </div>}

          <SelectField label="Alert" value={alertMinutes} onChange={event => setAlertMinutes(event.target.value)}><option value="">No alert</option><option value="0">At start</option><option value="5">5 minutes before</option><option value="10">10 minutes before</option><option value="15">15 minutes before</option><option value="30">30 minutes before</option><option value="60">1 hour before</option></SelectField>

          {item && <div className="flex flex-col gap-2 border-t border-line pt-4">
            <Button aria-expanded={calendarOpen} className="self-start" onClick={() => setCalendarOpen(open => !open)}><CalendarIcon width={18} height={18} />Add to calendar</Button>
            {calendarOpen && <div className="grid animate-rise grid-cols-2 gap-2">
              <Button onClick={() => downloadItemCalendar(plan, built(), day.date)}>Apple or Outlook</Button>
              <a href={googleCalendarUrl(plan, built(), day.date)} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center justify-center rounded-[4px] border border-edge bg-surface px-4 text-sm font-bold tracking-[.02em] transition-colors hover:border-ink">Google Calendar</a>
            </div>}
            {calendarOpen && <p className="text-[12px] text-muted">Apple or Outlook downloads a file your calendar opens. Google Calendar opens in a new tab with the event filled in.</p>}
          </div>}
        </div>}
      </div>
    </Sheet>
  );
}
