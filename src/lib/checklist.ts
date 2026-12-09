// Prep tasks worked out from what is already on the timeline. No AI, so it works signed out and offline.
import type { Item, Plan } from './types';

const referenceOf = (item: Item) => item.activity?.reference || item.food?.reservation || item.stay?.confirmation;
/** Something that costs money and has no booking reference yet is probably still to book. */
const needsBooking = (item: Item) => item.status !== 'skipped' && !referenceOf(item) && !!item.cost && item.category !== 'flight';
/** "Dinner at Rosa" reads as "dinner at Rosa" mid-sentence; names such as "VIA Rail" keep their capitals. */
const inSentence = (title: string) => (/^[A-Z][a-z]/.test(title) ? title[0].toLowerCase() + title.slice(1) : title);

/** Task text in plan order, without any that are already on the list (ignoring case). */
export function tasksFromPlan(plan: Plan): string[] {
  const out: string[] = [];
  const items = plan.days.flatMap(day => [...day.items].sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '')));
  for (const item of items) {
    if (item.category === 'flight') out.push(`Check in for ${item.title}`);
    else if (needsBooking(item)) out.push(`Book ${inSentence(item.title)}`);
  }
  if (plan.stay?.tbd) out.push('Decide where to stay');
  const have = new Set(plan.tasks.map(t => t.text.trim().toLowerCase()));
  return out.filter(text => { const key = text.toLowerCase(); if (have.has(key)) return false; have.add(key); return true; });
}
