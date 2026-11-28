import { daysBetween, partOf, toMin, uid } from './time';
import type { Day, Item, Plan, RoutineGoal, RoutineModel, RoutineSchedule, RoutineTemplate } from './types';

const at = (date: string) => new Date(`${date}T12:00:00`);
const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function shiftDate(date: string, days: number) {
  const next = at(date);
  next.setDate(next.getDate() + days);
  return iso(next);
}

export function weekStartFor(date: string) {
  const value = at(date);
  const offset = (value.getDay() + 6) % 7;
  value.setDate(value.getDate() - offset);
  return iso(value);
}

export const weekDates = (start: string) => daysBetween(start, shiftDate(start, 6)).map(day => day.date);

const lines = (value: string) => value.split(/\n|,/).map(line => line.replace(/^[-•\s]+/, '').trim()).filter(Boolean);
const cleanGoal = (line: string) => line.replace(/^goal\s*:\s*/i, '').replace(/\s+(?:\d+\s*x|daily|weekly)$/i, '').trim();
const dayIndex = (value: string) => ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].findIndex(day => value.toLowerCase().startsWith(day));

export interface RoutineDraftInput {
  title: string;
  goals: string;
  commitments: string;
  commitmentDetails?: { title: string; day: number; time: string; duration: number }[];
  workingStart: string;
  workingEnd: string;
  energy: RoutineModel['brief']['energy'];
  protectedTime?: string;
  weekStart: string;
}

export interface RoutineDraft {
  goals: RoutineGoal[];
  templates: RoutineTemplate[];
  notes: string[];
}

/** A trustworthy offline draft. Claude can replace this draft, but creation never depends on a network call. */
export function localRoutineDraft(input: RoutineDraftInput): RoutineDraft {
  const goalLines = lines(input.goals).slice(0, 12);
  const goals = goalLines.map(line => ({ id: uid(), title: cleanGoal(line), weeklyTarget: /daily/i.test(line) ? 7 : +(line.match(/(\d+)\s*x/i)?.[1] ?? 1) }));
  const templates: RoutineTemplate[] = [];
  const focusStart = input.energy === 'evening' ? '18:00' : input.energy === 'morning' ? input.workingStart : toMin(input.workingStart) < 10 * 60 ? '10:00' : input.workingStart;

  goals.forEach((goal, index) => {
    const count = Math.min(7, Math.max(1, goal.weeklyTarget ?? 1));
    const days = Array.from({ length: count }, (_, n) => Math.round((n * 4) / Math.max(1, count - 1))).map(day => Math.min(4, day));
    templates.push({ id: uid(), title: goal.title, goalId: goal.id, schedule: 'flexible', days: [...new Set(days)], start: focusStart, duration: 45, order: index, active: true, effectiveFrom: input.weekStart });
  });

  if (input.commitmentDetails?.length) {
    input.commitmentDetails.slice(0, 20).forEach(item => templates.push({ id: uid(), title: item.title, schedule: 'fixed', days: [Math.min(6, Math.max(0, item.day))], start: item.time, duration: item.duration, order: templates.length, active: true, effectiveFrom: input.weekStart }));
  } else {
    const commitmentPattern = /^(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\s+(?:(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s+)?(.+)$/i;
    lines(input.commitments).slice(0, 20).forEach((line, index) => {
      const match = line.match(commitmentPattern);
      const day = match ? dayIndex(match[1]) : index % 5;
      let hour = match?.[2] ? +match[2] : 9;
      const minute = match?.[3] ?? '00';
      if (match?.[4]?.toLowerCase() === 'pm' && hour < 12) hour += 12;
      if (match?.[4]?.toLowerCase() === 'am' && hour === 12) hour = 0;
      templates.push({ id: uid(), title: match?.[5] ?? line, schedule: 'fixed', days: [day], start: `${String(hour).padStart(2, '0')}:${minute}`, duration: 60, order: templates.length, active: true, effectiveFrom: input.weekStart });
    });
  }

  if (!templates.length) templates.push({ id: uid(), title: 'Plan the week', schedule: 'flexible', days: [0], duration: 30, order: 0, active: true, effectiveFrom: input.weekStart });
  return { goals, templates, notes: ['Flexible work is spread across weekdays.', 'Fixed commitments keep the times you provided.', 'Anything that does not fit can stay in the weekly pool.'] };
}

export function routineOccurrence(template: RoutineTemplate, date: string): Item {
  const fixed = template.schedule === 'fixed';
  return {
    id: `${template.id}-${date}`,
    templateId: template.id,
    goalId: template.goalId,
    title: template.title,
    category: 'none',
    routineSchedule: template.schedule,
    duration: template.duration,
    order: template.order,
    startDate: date,
    ...(fixed && template.start ? { start: template.start } : template.schedule === 'flexible' ? { part: partOf(template.start ? toMin(template.start) : 9 * 60) } : {}),
    ...(template.note ? { note: template.note } : {}),
    ...(template.alertMinutes !== undefined ? { alertMinutes: template.alertMinutes } : {}),
    status: 'todo',
  };
}

/** Adds a week without touching occurrences that already exist or were individually moved. */
export function ensureRoutineWeek(plan: Plan, start: string): Plan {
  if (!plan.routine) return plan;
  const dates = weekDates(start);
  const byDate = new Map(plan.days.map(day => [day.date, { ...day, items: [...day.items] }]));
  dates.forEach(date => { if (!byDate.has(date)) byDate.set(date, { date, items: [] }); });
  for (const template of plan.routine.templates.filter(template => template.active && template.effectiveFrom <= dates[6])) {
    if (template.schedule === 'pool') {
      const id = `${template.id}-${start}`;
      if (!plan.days.some(day => day.items.some(item => item.id === id))) byDate.get(start)!.items.push({ ...routineOccurrence(template, start), id });
      continue;
    }
    for (const day of template.days) {
      const date = dates[day];
      if (!date || date < template.effectiveFrom) continue;
      const id = `${template.id}-${date}`;
      if (!plan.days.some(existing => existing.items.some(item => item.id === id))) byDate.get(date)!.items.push(routineOccurrence(template, date));
    }
  }
  return { ...plan, days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}

export function routinePlan(input: RoutineDraftInput, draft: RoutineDraft): Plan {
  const now = new Date().toISOString();
  const base: Plan = {
    id: uid(), title: input.title.trim() || 'My week', kind: 'routine', destination: '', detail: 'half', people: 1,
    days: [], tasks: [], costs: [], createdAt: now, updatedAt: now,
    routine: { state: 'active', goals: draft.goals, templates: draft.templates, brief: { goals: input.goals, commitments: input.commitments, workingStart: input.workingStart, workingEnd: input.workingEnd, energy: input.energy, protectedTime: input.protectedTime } },
  };
  return ensureRoutineWeek(base, input.weekStart);
}

export function itemsForWeek(plan: Plan, start: string) {
  const dates = new Set(weekDates(start));
  return plan.days.filter(day => dates.has(day.date)).flatMap(day => day.items.map(item => ({ day: day.date, item })));
}

export function routineProgress(plan: Plan, start: string) {
  const items = itemsForWeek(plan, start).filter(({ item }) => item.routineSchedule !== 'pool');
  const done = items.filter(({ item }) => item.status === 'done').length;
  return { done, total: items.length, left: items.filter(({ item }) => item.status === 'todo').length };
}

export const scheduleLabel = (schedule?: RoutineSchedule) => schedule === 'fixed' ? 'Fixed' : schedule === 'pool' ? 'This week' : 'Flexible';

export function emptyRoutineDay(date: string): Day { return { date, items: [] }; }
