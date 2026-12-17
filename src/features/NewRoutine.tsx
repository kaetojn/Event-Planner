import { useMemo, useState } from 'react';
import { useAtomValue } from 'jotai';
import { Back, Plus } from '@/components/icons';
import { Button, Field, IconButton, Page, ScreenHeading, Segmented, SelectField } from '@/components/ui';
import { api } from '@/lib/api';
import { localRoutineDraft, routinePlan, weekStartFor, type RoutineDraft, type RoutineDraftInput } from '@/lib/routines';
import { addPlan, featuresAtom, go, sessionAtom, withAiConsent } from '@/lib/store';
import { clock, shortDay, today, uid } from '@/lib/time';
import type { RoutineGoal, RoutineTemplate } from '@/lib/types';

const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const DURATIONS = [15, 30, 45, 60, 90, 120];

type GoalDraft = { id: string; title: string; target: number };
type CommitmentDraft = { id: string; title: string; day: number; time: string; duration: number };
type Path = 'manual' | 'ai';

const newGoal = (): GoalDraft => ({ id: uid(), title: '', target: 1 });
const newCommitment = (): CommitmentDraft => ({ id: uid(), title: '', day: 0, time: '09:00', duration: 60 });

export function NewRoutine() {
  const session = useAtomValue(sessionAtom);
  const features = useAtomValue(featuresAtom);
  const [path, setPath] = useState<Path>('manual');
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState('My week');
  const [goals, setGoals] = useState<GoalDraft[]>([newGoal()]);
  const [commitments, setCommitments] = useState<CommitmentDraft[]>([]);
  const [workingStart, setWorkingStart] = useState('08:00');
  const [workingEnd, setWorkingEnd] = useState('18:00');
  const [energy, setEnergy] = useState<RoutineDraftInput['energy']>('morning');
  const [protectedTime, setProtectedTime] = useState('Evenings after 8 and Sunday afternoon');
  const [draft, setDraft] = useState<RoutineDraft | null>(null);
  const [building, setBuilding] = useState(false);
  const [message, setMessage] = useState('');
  const weekStart = weekStartFor(today());
  const goalText = goals.filter(goal => goal.title.trim()).map(goal => `${goal.title.trim()} ${goal.target}x`).join('\n');
  const commitmentText = commitments.filter(item => item.title.trim()).map(item => `${DAY_NAMES[item.day]} ${item.time} ${item.title.trim()}`).join('\n');
  const validGoals = goals.filter(goal => goal.title.trim());
  const validCommitments = commitments.filter(item => item.title.trim());
  const input = useMemo<RoutineDraftInput>(() => ({ title, goals: goalText, commitments: commitmentText, commitmentDetails: validCommitments.map(({ title: commitmentTitle, day, time, duration }) => ({ title: commitmentTitle.trim(), day, time, duration })), workingStart, workingEnd, energy, protectedTime, weekStart }), [title, goalText, commitmentText, commitments, workingStart, workingEnd, energy, protectedTime, weekStart]);

  const back = () => {
    if (path === 'ai' && step > 1) return setStep(step - 1);
    if (path === 'ai') { setPath('manual'); setStep(1); setDraft(null); return; }
    go('/new');
  };

  const createManual = () => {
    if (!title.trim()) return;
    const routineGoals: RoutineGoal[] = validGoals.map(goal => ({ id: goal.id, title: goal.title.trim(), weeklyTarget: goal.target }));
    const templates: RoutineTemplate[] = validCommitments.map((item, order) => ({ id: uid(), title: item.title.trim(), schedule: 'fixed', days: [item.day], start: item.time, duration: item.duration, order, active: true, effectiveFrom: weekStart }));
    const plan = routinePlan(input, { goals: routineGoals, templates, notes: [] });
    addPlan(plan);
    location.replace(`#/plan/${plan.id}`);
  };

  // Claude drafts the routine only with the person's agreement. Without it, or without an account, the draft is made on the device.
  const buildWithAi = () => session && features.ai ? withAiConsent(() => void draftRoutine(true), () => void draftRoutine(false)) : void draftRoutine(false);
  const draftRoutine = async (useClaude: boolean) => {
    setBuilding(true); setMessage('');
    try {
      if (useClaude && session) {
        const response = await api.routineDraft(session.token, input);
        setDraft(response.draft);
        setMessage('Claude shaped this draft from your goals and constraints. Review every item before using it.');
      } else {
        setDraft(localRoutineDraft(input));
        setMessage('This offline draft uses your goals and fixed commitments. You can refine it after creating the routine.');
      }
      setStep(3);
    } catch {
      setDraft(localRoutineDraft(input));
      setMessage('The planning service was unavailable, so Plan A built a private offline draft instead.');
      setStep(3);
    } finally { setBuilding(false); }
  };

  const finishAi = () => {
    if (!draft) return;
    const plan = routinePlan(input, draft);
    addPlan(plan);
    location.replace(`#/plan/${plan.id}`);
  };

  return <Page className="gap-8">
    <header className="flex min-h-14 items-center gap-4 border-b border-ink pb-3">
      <IconButton label={path === 'ai' && step > 1 ? 'Previous question' : path === 'ai' ? 'Back to manual setup' : 'Back to planning choices'} onClick={back} className="-ml-3"><Back /></IconButton>
      {path === 'ai' && <><div role="img" aria-label={`Question ${step} of 3`} className="grid flex-1 grid-cols-3 gap-1.5">{Array.from({ length: 3 }, (_, index) => <span key={index} className={`h-1 transition-colors ${index < step ? 'bg-accent' : 'bg-edge'}`} />)}</div><div className="num text-[13px] font-medium text-muted">{step} of 3</div></>}
    </header>

    {path === 'manual' && <div className="stagger flex flex-col gap-8">
      <ScreenHeading title={<>Build the week you already <em>know</em>.</>} detail="Add the fixed structure now. Once the routine opens, use Add to place flexible work or anything else on a day." />
      <div className="border-y border-line py-3"><Button variant="ghost" onClick={() => setPath('ai')}>Draft with AI instead</Button><p className="px-4 pb-1 text-[12px] leading-relaxed text-muted">Optional. Plan A will use the same structured details to suggest a rough week for review.</p></div>
      <Field label="Routine name" value={title} onChange={event => setTitle(event.target.value)} placeholder="My week" autoFocus />
      <GoalEditor goals={goals} onChange={setGoals} />
      <CommitmentEditor commitments={commitments} onChange={setCommitments} />
    </div>}

    {path === 'ai' && step === 1 && <div className="stagger flex flex-col gap-8">
      <ScreenHeading title={<>What should this week make <em>possible</em>?</>} detail="Add each goal separately and choose how often it should happen. Nothing is scheduled until you review the draft." />
      <Field label="Routine name" value={title} onChange={event => setTitle(event.target.value)} placeholder="My week" autoFocus />
      <GoalEditor goals={goals} onChange={setGoals} required />
    </div>}

    {path === 'ai' && step === 2 && <div className="stagger flex flex-col gap-8">
      <ScreenHeading title={<>Give the week its <em>boundaries</em>.</>} detail="Enter commitments with exact controls. Plan A will not guess a day or interpret a time from prose." />
      <CommitmentEditor commitments={commitments} onChange={setCommitments} />
      <section className="border-t border-ink pt-5"><h2 className="font-serif text-[26px] font-bold">Planning window</h2><div className="mt-4 grid grid-cols-2 gap-3"><Field label="Day starts" type="time" value={workingStart} onChange={event => setWorkingStart(event.target.value)} /><Field label="Day ends" type="time" value={workingEnd} onChange={event => setWorkingEnd(event.target.value)} /></div><div className="mt-4"><Segmented label="Best focus time" value={energy} onChange={setEnergy} options={[{ id: 'morning', label: 'Morning' }, { id: 'balanced', label: 'Balanced' }, { id: 'evening', label: 'Evening' }]} /></div><div className="mt-4"><Field label="Protect this time (optional)" value={protectedTime} onChange={event => setProtectedTime(event.target.value)} placeholder="Evenings after 8, Sunday afternoon" /></div></section>
    </div>}

    {path === 'ai' && step === 3 && draft && <div className="stagger flex flex-col gap-6">
      <ScreenHeading title={<>Review your <em>sample week</em>.</>} detail={message} />
      <div className="border-y border-ink">
        {Array.from({ length: 7 }, (_, day) => {
          const entries = draft.templates.filter(template => template.schedule !== 'pool' && template.days.includes(day));
          if (!entries.length) return null;
          const date = new Date(`${weekStart}T12:00:00`); date.setDate(date.getDate() + day);
          return <section key={day} className="grid grid-cols-[72px_1fr] border-b border-line py-4 last:border-b-0"><strong className="text-[13px]">{shortDay(date.toISOString().slice(0, 10))}</strong><div className="flex flex-col gap-3">{entries.map(entry => <div key={entry.id} className="flex items-start justify-between gap-4"><span><strong className="block text-[15px]">{entry.title}</strong><span className="text-[12px] text-muted">{entry.schedule === 'fixed' && entry.start ? clock(entry.start) : 'Flexible'} · {entry.duration} min</span></span><span className="text-[10px] font-bold uppercase tracking-[.14em] text-muted">{entry.schedule}</span></div>)}</div></section>;
        })}
      </div>
      <div className="border border-line bg-surface p-4"><strong className="text-sm">How this draft was shaped</strong><ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-muted">{draft.notes.map(note => <li key={note}>{note}</li>)}</ul></div>
      <Button onClick={() => { setDraft(null); setStep(1); }}>Change the details</Button>
    </div>}

    <div className="mt-auto border-t border-line pt-4">
      {path === 'manual' && <Button variant="primary" size="lg" className="w-full" disabled={!title.trim()} onClick={createManual}>Create routine</Button>}
      {path === 'ai' && step === 1 && <Button variant="primary" size="lg" className="w-full" disabled={!title.trim() || validGoals.length === 0} onClick={() => setStep(2)}>Continue</Button>}
      {path === 'ai' && step === 2 && <Button variant="primary" size="lg" className="w-full" disabled={workingEnd <= workingStart || building} onClick={() => void buildWithAi()}>{building ? 'Building your week…' : 'Build a sample week'}</Button>}
      {path === 'ai' && step === 3 && <Button variant="primary" size="lg" className="w-full" disabled={!draft} onClick={finishAi}>Use this as my routine</Button>}
    </div>
  </Page>;
}

function GoalEditor({ goals, onChange, required }: { goals: GoalDraft[]; onChange: (goals: GoalDraft[]) => void; required?: boolean }) {
  const update = (id: string, patch: Partial<GoalDraft>) => onChange(goals.map(goal => goal.id === id ? { ...goal, ...patch } : goal));
  return <section className="border-t border-ink pt-5"><div className="flex items-end justify-between gap-4"><div><h2 className="font-serif text-[26px] font-bold">Weekly goals</h2><p className="mt-1 text-[13px] text-muted">{required ? 'Add at least one goal for the draft.' : 'Optional. A goal can guide several tasks later.'}</p></div><Button variant="ghost" onClick={() => onChange([...goals, newGoal()])}><Plus width={16} height={16} />Add</Button></div><div className="mt-4 border-b border-line">{goals.map((goal, index) => <div key={goal.id} className="grid grid-cols-[1fr_104px] gap-3 border-t border-line py-4"><Field label={`Goal ${index + 1}`} value={goal.title} onChange={event => update(goal.id, { title: event.target.value })} placeholder="Exercise" /><SelectField label="Times/week" value={String(goal.target)} onChange={event => update(goal.id, { target: +event.target.value })}>{[1, 2, 3, 4, 5, 6, 7].map(value => <option key={value} value={value}>{value}</option>)}</SelectField>{goals.length > 1 && <Button variant="ghost" className="col-span-2 justify-self-start text-bad" onClick={() => onChange(goals.filter(item => item.id !== goal.id))}>Remove goal</Button>}</div>)}</div></section>;
}

function CommitmentEditor({ commitments, onChange }: { commitments: CommitmentDraft[]; onChange: (items: CommitmentDraft[]) => void }) {
  const update = (id: string, patch: Partial<CommitmentDraft>) => onChange(commitments.map(item => item.id === id ? { ...item, ...patch } : item));
  return <section className="border-t border-ink pt-5"><div className="flex items-end justify-between gap-4"><div><h2 className="font-serif text-[26px] font-bold">Fixed commitments</h2><p className="mt-1 text-[13px] text-muted">Meetings, classes and appointments with a known time.</p></div><Button variant="ghost" onClick={() => onChange([...commitments, newCommitment()])}><Plus width={16} height={16} />Add</Button></div>{commitments.length ? <div className="mt-4 border-b border-line">{commitments.map((item, index) => <div key={item.id} className="border-t border-line py-4"><Field label={`Commitment ${index + 1}`} value={item.title} onChange={event => update(item.id, { title: event.target.value })} placeholder="Team meeting" /><div className="mt-3 grid grid-cols-[1fr_1fr] gap-3"><SelectField label="Day" value={String(item.day)} onChange={event => update(item.id, { day: +event.target.value })}>{DAY_NAMES.map((name, day) => <option key={name} value={day}>{name}</option>)}</SelectField><Field label="Time" type="time" value={item.time} onChange={event => update(item.id, { time: event.target.value })} /></div><div className="mt-3 flex items-end justify-between gap-3"><SelectField label="Duration" value={String(item.duration)} onChange={event => update(item.id, { duration: +event.target.value })}>{DURATIONS.map(value => <option key={value} value={value}>{value < 60 ? `${value} min` : value === 60 ? '1 hour' : `${value / 60} hours`}</option>)}</SelectField><Button variant="ghost" className="text-bad" onClick={() => onChange(commitments.filter(candidate => candidate.id !== item.id))}>Remove</Button></div></div>)}</div> : <div className="mt-4 border-y border-line py-5"><p className="text-[13px] leading-relaxed text-muted">No fixed commitments yet. You can also add them later from any day in the routine.</p></div>}</section>;
}
