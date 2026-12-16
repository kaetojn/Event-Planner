import clsx from 'clsx';
import { useAtomValue } from 'jotai';
import { useState } from 'react';
import { Cross } from '@/components/icons';
import { Button, Check, IconButton, Sheet } from '@/components/ui';
import { api } from '@/lib/api';
import { tasksFromPlan } from '@/lib/checklist';
import { featuresAtom, sessionAtom, updatePlan, withAiConsent } from '@/lib/store';
import { starterTasks } from '@/lib/templates';
import { uid } from '@/lib/time';
import type { Plan } from '@/lib/types';

/** What to sort out before the plan happens. Open tasks lead; finished ones settle to the bottom. */
export function Checklist({ plan }: { plan: Plan }) {
  const session = useAtomValue(sessionAtom);
  const features = useAtomValue(featuresAtom);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [ideas, setIdeas] = useState<string[] | null>(null);
  const [asking, setAsking] = useState(false);
  const done = plan.tasks.filter(t => t.done).length;
  const tasks = [...plan.tasks.filter(t => !t.done), ...plan.tasks.filter(t => t.done)];
  const heading = plan.kind === 'trip' || plan.kind === 'weekend' ? 'Before you go' : 'To do';
  const set = (tasks: Plan['tasks']) => updatePlan(plan.id, p => ({ ...p, tasks }));
  const addTexts = (texts: string[]) => updatePlan(plan.id, p => ({ ...p, tasks: [...p.tasks, ...texts.map(t => ({ id: uid(), text: t, done: false }))] }));
  const add = () => {
    if (!text.trim()) return;
    addTexts([text.trim()]);
    setText('');
  };
  const build = () => {
    const found = tasksFromPlan(plan);
    if (found.length) addTexts(found);
    setNote(found.length ? `Added ${found.length} from the plan.` : 'Everything on the plan is already covered.');
  };
  const askMore = async () => {
    if (!session) return;
    setAsking(true); setNote('');
    try { setIdeas((await api.suggestTasks(session.token, plan.id)).tasks); }
    catch (error) { setNote(error instanceof Error ? error.message : 'Suggestions are not available right now.'); }
    finally { setAsking(false); }
  };

  return (
    <section className="flex animate-rise flex-col gap-5 pt-6">
      <div className="flex flex-col gap-2">
        <h2 className="font-serif text-[30px] leading-none font-bold tracking-[-0.025em]">{heading}</h2>
        {plan.tasks.length ? (
          <>
            <div className="num text-[15px] text-muted"><strong className="text-ink">{done}</strong> of {plan.tasks.length} done</div>
            <div className="h-1 overflow-hidden rounded-full bg-line" role="img" aria-label={`${done} of ${plan.tasks.length} tasks done`}><div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${(done / plan.tasks.length) * 100}%` }} /></div>
          </>
        ) : <p className="text-[15px] leading-relaxed text-muted">Bookings to make, things to pack, people to confirm. Build it from the plan or start with the usual list.</p>}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="soft" onClick={build}>Build from the plan</Button>
        {session && features.ai && <Button disabled={asking} onClick={() => withAiConsent(() => void askMore())}>{asking ? 'Thinking…' : 'Suggest more'}</Button>}
        {!plan.tasks.length && <Button variant="ghost" onClick={() => set(starterTasks(plan.kind))}>Start with the usual list</Button>}
      </div>
      {note && <p className="-mt-2 text-[13px] text-muted" role="status">{note}</p>}

      {tasks.length > 0 && <ul className="flex flex-col border-b border-line">
        {tasks.map(t => (
          <li key={t.id} className="group flex min-h-[52px] items-center gap-1 border-t border-line transition-colors hover:bg-wash">
            <div className="-ml-2"><Check state={t.done ? 'done' : 'todo'} label={t.done ? `Mark "${t.text}" as not done` : `Mark "${t.text}" as done`} onClick={() => { navigator.vibrate?.(10); set(plan.tasks.map(x => (x.id === t.id ? { ...x, done: !x.done } : x))); }} /></div>
            <span className={clsx('flex-1 py-3 pl-2 text-[15px] leading-snug transition-colors', t.done && 'text-muted line-through')}>{t.text}</span>
            <IconButton label={`Remove "${t.text}"`} onClick={() => set(plan.tasks.filter(x => x.id !== t.id))} className="-mr-3 text-muted"><Cross width={16} height={16} /></IconButton>
          </li>
        ))}
      </ul>}

      <form className="flex gap-2 border-t border-line pt-4" onSubmit={e => { e.preventDefault(); add(); }}>
        <input aria-label="New task" value={text} onChange={e => setText(e.target.value)} placeholder="Add a task" enterKeyHint="done" className="h-12 flex-1 rounded-[4px] border border-edge bg-surface px-3 text-base placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20" />
        <Button type="submit" variant="primary" className="h-12" disabled={!text.trim()}>Add</Button>
      </form>

      {ideas && <IdeasSheet ideas={ideas} onAdd={picked => { addTexts(picked); setNote(picked.length ? `Added ${picked.length}.` : ''); setIdeas(null); }} onClose={() => setIdeas(null)} />}
    </section>
  );
}

/** Suggested tasks are reviewed first; nothing is added until the planner chooses. */
function IdeasSheet({ ideas, onAdd, onClose }: { ideas: string[]; onAdd: (picked: string[]) => void; onClose: () => void }) {
  const [picked, setPicked] = useState(() => new Set(ideas));
  const toggle = (idea: string) => setPicked(prev => { const next = new Set(prev); if (next.has(idea)) next.delete(idea); else next.add(idea); return next; });
  return (
    <Sheet title="Suggested tasks" onClose={onClose} footer={<Button variant="primary" className="flex-1" disabled={!picked.size} onClick={() => onAdd(ideas.filter(i => picked.has(i)))}>{picked.size ? `Add ${picked.size}` : 'Choose some to add'}</Button>}>
      {ideas.length ? <ul className="flex flex-col border-b border-line">
        {ideas.map(idea => <li key={idea} className="flex min-h-[52px] items-center gap-1 border-t border-line">
          <div className="-ml-2"><Check state={picked.has(idea) ? 'done' : 'todo'} label={picked.has(idea) ? `Leave out "${idea}"` : `Add "${idea}"`} onClick={() => toggle(idea)} /></div>
          <span className="flex-1 py-3 pl-2 text-[15px] leading-snug">{idea}</span>
        </li>)}
      </ul> : <p className="text-[15px] text-muted">Nothing new to suggest. The list already covers this plan.</p>}
    </Sheet>
  );
}
