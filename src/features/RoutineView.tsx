import clsx from 'clsx';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Back, Grip, Plus, Repeat } from '@/components/icons';
import { Button, Check, Field, IconButton, Segmented, SelectField, Sheet, useSwipe } from '@/components/ui';
import { RoutineNote } from '@/components/RoutineNote';
import { downloadItemCalendar, googleCalendarUrl } from '@/lib/calendar';
import { addRoutineTemplate, go, moveRoutineItem, patchItem, prepareRoutineWeek, removeRoutineOccurrence, saveItem, saveRoutineOccurrence } from '@/lib/store';
import { clock, longDay, shortDay, span, today, uid } from '@/lib/time';
import { itemsForWeek, routineProgress, scheduleLabel, shiftDate, weekDates, weekStartFor } from '@/lib/routines';
import type { Item, Plan, RoutineSchedule, RoutineScope, RoutineTemplate, Status } from '@/lib/types';
import { PlanSettingsSheet } from './PlanSettingsSheet';

const DAY_NAMES = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const DAY_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function RoutineView({ plan }: { plan: Plan }) {
  const initialWeek = weekStartFor(today());
  const [weekStart, setWeekStart] = useState(initialWeek);
  const [date, setDate] = useState(() => weekDates(initialWeek).includes(today()) ? today() : initialWeek);
  const [view, setView] = useState<'day' | 'week'>('day');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<{ item: Item; date: string } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ itemId: string; title: string; date: string; schedule: RoutineSchedule; beforeId?: string } | null>(null);
  const [settings, setSettings] = useState(false);
  const dates = weekDates(weekStart);

  useEffect(() => { prepareRoutineWeek(plan.id, weekStart); }, [plan.id, weekStart]);
  useEffect(() => { if (!dates.includes(date)) setDate(dates[0]); }, [weekStart]);
  useEffect(() => { if (!undo) return; const timer = setTimeout(() => setUndo(null), 6000); return () => clearTimeout(timer); }, [undo]);

  const days = dates.map(day => plan.days.find(candidate => candidate.date === day) ?? { date: day, items: [] });
  const pool = itemsForWeek(plan, weekStart).filter(({ item }) => item.routineSchedule === 'pool');
  const progress = routineProgress(plan, weekStart);
  const selected = days.find(day => day.date === date) ?? days[0];
  const dayItems = selected.items.filter(item => item.routineSchedule !== 'pool').sort(routineSort);
  const percentage = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  const changeWeek = (next: string) => { setWeekStart(next); setDate(next); };
  const move = (itemId: string, targetDate: string, beforeId?: string, schedule: 'day' | 'pool' = 'day') => {
    const source = plan.days.find(day => day.items.some(item => item.id === itemId));
    const sourceItems = source?.items.filter(item => item.routineSchedule !== 'pool').sort(routineSort) ?? [];
    const index = sourceItems.findIndex(item => item.id === itemId);
    const item = sourceItems[index] ?? pool.find(entry => entry.item.id === itemId)?.item;
    if (!item || !source) return;
    setUndo({ itemId, title: item.title, date: source.date, schedule: item.routineSchedule ?? 'flexible', beforeId: sourceItems[index + 1]?.id });
    moveRoutineItem(plan.id, itemId, targetDate, beforeId, schedule);
    setDate(targetDate); setView('day');
  };

  return <>
    <main className="mx-auto flex min-h-dvh w-full max-w-[620px] flex-col px-5 pt-5 pb-[calc(8rem+env(safe-area-inset-bottom))] sm:px-8">
      <header className="flex flex-col">
        <div className="flex min-h-14 items-center justify-between border-b border-ink pb-3">
          <IconButton label="Back to your plans" onClick={() => go('/')} className="-ml-3"><Back /></IconButton>
          <div className="flex items-center gap-1"><Button variant="ghost" onClick={() => setView(view === 'day' ? 'week' : 'day')}>{view === 'day' ? 'Week' : 'Day'}</Button><Button variant="ghost" onClick={() => setSettings(true)}>Edit</Button><IconButton label={`Add to ${longDay(date)}`} onClick={() => setAdding(true)} className="bg-accent text-on-accent"><Plus width={20} height={20} /></IconButton></div>
        </div>
        <div className="grid grid-cols-[1fr_auto] items-end gap-4 border-b border-line py-5">
          <div><h1 className="font-serif text-[42px] leading-none font-bold tracking-[-0.03em]">{plan.title}</h1><p className="mt-2 text-[13px] text-muted">{progress.left} left this week · {percentage}% complete</p></div>
          <div className="num text-right"><strong className="block font-serif text-[30px] leading-none">{progress.done}<span className="font-medium text-muted">/{progress.total}</span></strong><span className="text-[9px] font-bold uppercase tracking-[.14em] text-muted">done</span></div>
        </div>
        <div className="grid grid-cols-[44px_1fr_44px] items-center border-b border-ink">
          <IconButton label="Previous week" onClick={() => changeWeek(shiftDate(weekStart, -7))} className="-ml-2"><Back width={18} height={18} /></IconButton>
          <button type="button" onClick={() => changeWeek(initialWeek)} className="h-12 text-[13px] font-bold">{weekStart === initialWeek ? 'This week' : `${shortDay(weekStart)} – ${shortDay(dates[6])}`}</button>
          <IconButton label="Next week" onClick={() => changeWeek(shiftDate(weekStart, 7))} className="-mr-2 rotate-180"><Back width={18} height={18} /></IconButton>
        </div>
        <nav aria-label="Days in this week" className="grid grid-cols-7 border-b border-ink">
          {days.map((day, index) => {
            const items = day.items.filter(item => item.routineSchedule !== 'pool');
            const done = items.filter(item => item.status === 'done').length;
            return <button key={day.date} data-routine-drop-date={day.date} data-routine-drop-schedule="day" type="button" aria-current={day.date === date ? 'date' : undefined} onClick={() => { setDate(day.date); setView('day'); }} className={clsx('flex min-h-[58px] flex-col items-center justify-center border-r border-line text-[11px] last:border-r-0', day.date === date ? 'bg-accent font-bold text-on-accent' : 'text-muted hover:bg-wash')}><span className="font-bold">{DAY_NAMES[index]}</span><span className="num mt-1 text-[12px]">{new Date(`${day.date}T12:00:00`).getDate()}</span>{items.length > 0 && <span className={clsx('mt-1 h-0.5 w-4', day.date === date ? 'bg-on-accent' : done === items.length ? 'bg-accent' : 'bg-line')} aria-label={`${done} of ${items.length} done`} />}</button>;
          })}
        </nav>
      </header>

      {view === 'day' ? <section data-routine-drop-date={selected.date} data-routine-drop-schedule="day" className={clsx('animate-rise pt-6', dragging && 'bg-wash/40')}>
        <div className="mb-4 flex items-end justify-between gap-4"><div><h2 className="font-serif text-[30px] leading-none font-bold">{longDay(selected.date)}</h2><p className="mt-2 text-[13px] text-muted">{dayItems.length ? `${dayItems.filter(item => item.status === 'todo').length} remaining` : 'Open day'}</p></div><Button variant="ghost" onClick={() => setAdding(true)}>Add</Button></div>
        {dayItems.length ? <div className="border-b border-line">{dayItems.map(item => <RoutineRow key={item.id} plan={plan} item={item} date={selected.date} dragging={dragging === item.id} onDrag={setDragging} onMove={move} onEdit={() => setEditing({ item, date: selected.date })} onStatus={status => patchItem(plan.id, selected.date, item.id, { status })} />)}</div> : <EmptyDay onAdd={() => setAdding(true)} />}
      </section> : <section className="animate-rise pt-6">
        <h2 className="font-serif text-[30px] leading-none font-bold">The whole week</h2>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">Balance fixed commitments, flexible work and protected space before the week starts.</p>
        <div className="mt-5 border-y border-ink">{days.map((day, index) => {
          const items = day.items.filter(item => item.routineSchedule !== 'pool').sort(routineSort);
          return <section key={day.date} data-routine-drop-date={day.date} data-routine-drop-schedule="day" className="grid grid-cols-[72px_1fr] border-b border-line py-4 last:border-b-0">
            <button type="button" onClick={() => { setDate(day.date); setView('day'); }} className="self-start text-left"><strong className="block text-[13px]">{DAY_LONG[index]}</strong><span className="num text-[11px] text-muted">{items.filter(item => item.status === 'done').length}/{items.length}</span></button>
            <div className="flex flex-col gap-2">{items.length ? items.map(item => <button key={item.id} type="button" onClick={() => setEditing({ item, date: day.date })} className={clsx('flex min-h-11 items-center justify-between gap-3 border-l border-line px-3 text-left hover:bg-wash', item.status !== 'todo' && 'text-muted')}><span className={clsx('text-[14px] font-semibold', item.status === 'done' && 'line-through')}>{item.title}</span><span className="num shrink-0 text-[11px] text-muted">{item.start ? clock(item.start) : scheduleLabel(item.routineSchedule)}</span></button>) : <button type="button" className="min-h-11 text-left text-[13px] text-muted" onClick={() => { setDate(day.date); setAdding(true); }}>Add something</button>}</div>
          </section>;
        })}</div>
      </section>}

      <section data-routine-drop-date={weekStart} data-routine-drop-schedule="pool" className="mt-8 border-t border-ink pt-5">
        <div className="flex items-end justify-between gap-4"><div><h2 className="font-serif text-[26px] font-bold">Any day this week</h2><p className="mt-1 text-[13px] text-muted">Keep it here until you know where it fits.</p></div><span className="num text-[13px] text-muted">{pool.length}</span></div>
        <div className="mt-3 border-b border-line">{pool.length ? pool.map(({ day, item }) => <RoutineRow key={item.id} plan={plan} item={item} date={day} compact dragging={dragging === item.id} onDrag={setDragging} onMove={move} onEdit={() => setEditing({ item, date: day })} onStatus={status => patchItem(plan.id, day, item.id, { status })} />) : <p className="border-t border-line py-4 text-[13px] text-muted">No unscheduled work. Move a flexible task here when the week needs room.</p>}</div>
      </section>

      {plan.routine && plan.routine.goals.length > 0 && <section className="mt-8 border-t border-ink pt-5"><h2 className="font-serif text-[26px] font-bold">Weekly goals</h2><div className="mt-3 divide-y divide-line border-y border-line">{plan.routine.goals.map(goal => {
        const related = itemsForWeek(plan, weekStart).filter(({ item }) => item.goalId === goal.id);
        const done = related.filter(({ item }) => item.status === 'done').length;
        return <div key={goal.id} className="flex min-h-14 items-center justify-between gap-4 py-3"><span className="text-[15px] font-semibold">{goal.title}</span><span className="num shrink-0 text-[13px] text-muted">{done} of {goal.weeklyTarget ?? related.length}</span></div>;
      })}</div></section>}
    </main>

    {undo && <div className="fixed inset-x-4 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center justify-between gap-3 border border-ink bg-ink px-4 py-3 text-ground shadow-[var(--shadow)]" role="status"><span className="truncate text-sm">Moved {undo.title}</span><button type="button" className="h-11 px-2 text-sm font-bold underline underline-offset-4" onClick={() => { moveRoutineItem(plan.id, undo.itemId, undo.date, undo.beforeId, undo.schedule); setUndo(null); }}>Undo</button></div>}
    {(adding || editing) && <RoutineItemSheet plan={plan} weekStart={weekStart} date={editing?.date ?? date} item={editing?.item} onClose={() => { setAdding(false); setEditing(null); }} />}
    {settings && <PlanSettingsSheet plan={plan} onClose={() => setSettings(false)} />}
  </>;
}

function routineSort(a: Item, b: Item) {
  if (a.start && b.start) return a.start.localeCompare(b.start);
  if (a.start) return -1;
  if (b.start) return 1;
  return (a.order ?? 0) - (b.order ?? 0);
}

function RoutineRow({ plan, item, date, compact, dragging, onDrag, onMove, onEdit, onStatus }: { plan: Plan; item: Item; date: string; compact?: boolean; dragging: boolean; onDrag: (id: string | null) => void; onMove: (id: string, date: string, beforeId?: string, schedule?: 'day' | 'pool') => void; onEdit: () => void; onStatus: (status: Status) => void }) {
  const swipe = useSwipe(() => onStatus(item.status === 'done' ? 'todo' : 'done'), () => onStatus(item.status === 'skipped' ? 'todo' : 'skipped'));
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const active = useRef(false);
  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    timer.current = setTimeout(() => { active.current = true; onDrag(item.id); navigator.vibrate?.(18); }, 320);
  };
  const endDrag = (event: PointerEvent<HTMLButtonElement>) => {
    clearTimeout(timer.current);
    if (active.current) {
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-routine-drop-date]');
      const row = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-routine-item-id]');
      if (target?.dataset.routineDropDate) onMove(item.id, target.dataset.routineDropDate, row?.dataset.routineItemId === item.id ? undefined : row?.dataset.routineItemId, target.dataset.routineDropSchedule === 'pool' ? 'pool' : 'day');
    }
    active.current = false; onDrag(null);
  };
  const goal = plan.routine?.goals.find(candidate => candidate.id === item.goalId)?.title;
  return <div {...swipe} data-routine-item-id={item.id} className={clsx('grid grid-cols-[64px_1fr_auto] items-center border-t border-line transition-[opacity,background-color] sm:grid-cols-[76px_1fr_auto]', compact ? 'min-h-14' : 'min-h-[68px]', dragging && 'bg-tint opacity-60')}>
    <div className="num self-stretch border-r border-line py-3 pr-3 text-[11px] text-muted"><strong className="block text-[13px] text-ink">{item.start ? clock(item.start) : item.routineSchedule === 'pool' ? 'Open' : 'Flex'}</strong>{item.duration && <span>{span(item.duration)}</span>}</div>
    <button type="button" onClick={onEdit} className="flex min-h-11 flex-col justify-center px-3 py-2 text-left hover:bg-wash"><span className={clsx('text-[15px] font-semibold leading-snug', item.status === 'done' && 'text-muted line-through', item.status === 'skipped' && 'text-muted')}>{item.title}</span>{item.note && <RoutineNote note={item.note} />}<span className="mt-1 text-[10px] font-bold uppercase tracking-[.12em] text-muted">{goal && goal !== item.title ? goal : scheduleLabel(item.routineSchedule)}</span></button>
    <div className="flex items-center"><button type="button" aria-label={`Hold and drag ${item.title} to move it`} onPointerDown={startDrag} onPointerUp={endDrag} onPointerCancel={endDrag} className="inline-flex h-11 w-9 touch-none items-center justify-center text-muted"><Grip width={18} height={18} /></button><Check state={item.status} label={item.status === 'done' ? `Mark ${item.title} as not done` : `Mark ${item.title} as done`} onClick={() => onStatus(item.status === 'todo' ? 'done' : 'todo')} /></div>
  </div>;
}

function EmptyDay({ onAdd }: { onAdd: () => void }) {
  return <div className="border-y border-line py-8"><p className="font-serif text-[24px] font-semibold">Nothing is assigned here.</p><p className="mt-2 max-w-md text-[13px] leading-relaxed text-muted">Leave the space open, add something, or drag work here from another day.</p><Button variant="soft" className="mt-4" onClick={onAdd}>Add to this day</Button></div>;
}

function RoutineItemSheet({ plan, weekStart, date, item, onClose }: { plan: Plan; weekStart: string; date: string; item?: Item; onClose: () => void }) {
  const template = item?.templateId ? plan.routine?.templates.find(candidate => candidate.id === item.templateId) : undefined;
  const dates = weekDates(weekStart);
  const initialDay = Math.max(0, dates.indexOf(date));
  const [title, setTitle] = useState(item?.title ?? '');
  const [schedule, setSchedule] = useState<RoutineSchedule>(item?.routineSchedule ?? 'flexible');
  const [targetDate, setTargetDate] = useState(date);
  const [start, setStart] = useState(item?.start ?? template?.start ?? '09:00');
  const [duration, setDuration] = useState(String(item?.duration ?? template?.duration ?? 45));
  const [note, setNote] = useState(item ? item.note ?? '' : template?.note ?? '');
  const [alertMinutes, setAlertMinutes] = useState(item ? item.alertMinutes === undefined ? '' : String(item.alertMinutes) : template?.alertMinutes === undefined ? '' : String(template.alertMinutes));
  const [goalId, setGoalId] = useState(item?.goalId ?? '');
  const [repeat, setRepeat] = useState(!!template || !item);
  const [repeatDays, setRepeatDays] = useState<number[]>(template?.days.length ? template.days : [initialDay]);
  const [scope, setScope] = useState<RoutineScope>('one');
  const canSave = !!title.trim() && +duration > 0 && (schedule === 'pool' || !!targetDate) && (!repeat || schedule === 'pool' || repeatDays.length > 0);
  const toggleDay = (day: number) => setRepeatDays(value => value.includes(day) ? value.filter(candidate => candidate !== day) : [...value, day].sort());

  const save = () => {
    const base: Item = { ...(item ?? { id: uid(), status: 'todo' as const }), title: title.trim(), category: 'none', goalId: goalId || undefined, routineSchedule: schedule, duration: +duration, note: note.trim() || undefined, alertMinutes: alertMinutes === '' ? undefined : +alertMinutes as Item['alertMinutes'], startDate: schedule === 'pool' ? weekStart : targetDate, ...(schedule === 'fixed' ? { start } : { start: undefined, end: undefined, part: schedule === 'flexible' ? 'morning' : undefined }) };
    if (!repeat) {
      saveItem(plan.id, date, { ...base, templateId: undefined });
    } else if (template) {
      const nextTemplate: RoutineTemplate = { ...template, title: base.title, note: base.note, alertMinutes: base.alertMinutes, goalId: base.goalId, schedule, days: schedule === 'pool' ? [] : repeatDays, start: schedule === 'fixed' ? start : undefined, duration: +duration };
      saveRoutineOccurrence(plan.id, targetDate, base, nextTemplate, scope);
    } else {
      const nextTemplate: RoutineTemplate = { id: uid(), title: base.title, note: base.note, alertMinutes: base.alertMinutes, goalId: base.goalId, schedule, days: schedule === 'pool' ? [] : repeatDays, start: schedule === 'fixed' ? start : undefined, duration: +duration, order: plan.routine?.templates.length ?? 0, active: true, effectiveFrom: weekStart };
      addRoutineTemplate(plan.id, nextTemplate, weekStart);
    }
    onClose();
  };

  return <Sheet title={item ? 'Edit routine item' : 'Add to the routine'} onClose={onClose} footer={<><Button variant="primary" className="flex-1" disabled={!canSave} onClick={save}>{item ? 'Save' : 'Add'}</Button></>}>
    <div className="flex flex-col gap-4">
      <Field label="What" value={title} onChange={event => setTitle(event.target.value)} placeholder="Focused work, workout, weekly review" autoFocus />
      <Segmented label="Scheduling" value={schedule} onChange={setSchedule} options={[{ id: 'fixed', label: 'Fixed' }, { id: 'flexible', label: 'Flexible' }, { id: 'pool', label: 'This week' }]} />
      {schedule !== 'pool' && <SelectField label="Day" value={targetDate} onChange={event => { const next = event.target.value; const nextDay = dates.indexOf(next); if (repeatDays.length === 1 && repeatDays[0] === dates.indexOf(targetDate)) setRepeatDays([nextDay]); setTargetDate(next); }}>{dates.map(value => <option key={value} value={value}>{longDay(value)}</option>)}</SelectField>}
      <div className="grid grid-cols-2 gap-3">{schedule === 'fixed' ? <Field label="Starts" type="time" value={start} onChange={event => setStart(event.target.value)} /> : <div />}<SelectField label="Duration" value={duration} onChange={event => setDuration(event.target.value)}>{[15, 30, 45, 60, 90, 120].map(value => <option key={value} value={value}>{span(value)}</option>)}</SelectField></div>
      <label className="flex flex-col gap-1.5"><span className="text-sm font-semibold">Note (optional)</span><textarea value={note} maxLength={500} onChange={event => setNote(event.target.value)} rows={3} placeholder="Details you will need when the task comes up" className="w-full resize-y rounded-[4px] border border-edge bg-surface px-3 py-3 text-base text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20" /><span className="text-right text-[11px] text-muted">{note.length}/500</span></label>
      <SelectField label="Set alert" value={alertMinutes} onChange={event => setAlertMinutes(event.target.value)}><option value="">No alert</option><option value="0">At start</option><option value="5">5 minutes before</option><option value="10">10 minutes before</option><option value="15">15 minutes before</option><option value="30">30 minutes before</option><option value="60">1 hour before</option></SelectField>
      {plan.routine?.goals.length ? <SelectField label="Goal (optional)" value={goalId} onChange={event => setGoalId(event.target.value)}><option value="">No goal</option>{plan.routine.goals.map(goal => <option key={goal.id} value={goal.id}>{goal.title}</option>)}</SelectField> : null}
      <label className="flex min-h-12 items-center justify-between gap-4 border-y border-line py-2 text-sm font-semibold"><span><span className="block">Repeat each week</span><span className="mt-0.5 block text-[12px] font-normal text-muted">Turn this occurrence into a reusable template.</span></span><input type="checkbox" checked={repeat} onChange={event => setRepeat(event.target.checked)} className="h-5 w-5 accent-[var(--accent)]" /></label>
      {repeat && schedule !== 'pool' && <div><span className="text-sm font-semibold">Repeats on</span><div className="mt-2 grid grid-cols-7 border-t border-l border-line">{DAY_NAMES.map((name, day) => <button key={day} type="button" aria-pressed={repeatDays.includes(day)} onClick={() => toggleDay(day)} className={clsx('h-11 border-r border-b border-line text-[12px] font-bold', repeatDays.includes(day) ? 'bg-ink text-ground' : 'bg-surface text-muted')}>{name}</button>)}</div></div>}
      {item && template && <SelectField label="Apply this change to" value={scope} onChange={event => setScope(event.target.value as RoutineScope)}><option value="one">This day only</option><option value="future">This and future days</option></SelectField>}
      {item && <section className="border-t border-line pt-4"><span className="text-sm font-semibold">Calendar</span><p className="mt-1 text-[12px] leading-relaxed text-muted">{schedule === 'fixed' ? 'The event keeps this time and alert.' : 'Flexible work is added as an all-day event.'}</p><div className="mt-2 grid grid-cols-2 gap-2"><Button onClick={() => downloadItemCalendar(plan, { ...item, title: title.trim(), note: note.trim() || undefined, alertMinutes: alertMinutes === '' ? undefined : +alertMinutes as Item['alertMinutes'], start: schedule === 'fixed' ? start : undefined, duration: +duration }, targetDate)}>Add to calendar</Button>{schedule === 'fixed' ? <a href={googleCalendarUrl(plan, { ...item, title: title.trim(), note: note.trim() || undefined, start, duration: +duration }, targetDate)} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center justify-center rounded-[4px] border border-edge bg-surface px-3 text-center text-sm font-bold">Open in Google</a> : <Button disabled>Google needs a time</Button>}</div></section>}
      {item && <div className="flex items-center justify-between gap-3 border-t border-line pt-4"><Button variant="ghost" onClick={() => { patchItem(plan.id, date, item.id, { status: item.status === 'skipped' ? 'todo' : 'skipped' }); onClose(); }}>{item.status === 'skipped' ? 'Restore' : 'Skip this time'}</Button><Button variant="danger" onClick={() => { const chosen = template ? scope : 'one'; if (confirm(`Remove “${item.title}”?`)) { removeRoutineOccurrence(plan.id, date, item, chosen); onClose(); } }}>Remove</Button></div>}
    </div>
  </Sheet>;
}
