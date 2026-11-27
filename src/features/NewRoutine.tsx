import { useMemo, useState, type ReactNode } from 'react';
import { useAtomValue } from 'jotai';
import { Back } from '@/components/icons';
import { Button, Field, IconButton, Page, ScreenHeading, Segmented, SelectField } from '@/components/ui';
import { api } from '@/lib/api';
import { localRoutineDraft, routinePlan, weekStartFor, type RoutineDraft, type RoutineDraftInput } from '@/lib/routines';
import { addPlan, featuresAtom, go, sessionAtom } from '@/lib/store';
import { clock, shortDay, today } from '@/lib/time';

const STEPS = 3;

export function NewRoutine() {
  const session = useAtomValue(sessionAtom);
  const features = useAtomValue(featuresAtom);
  const [step, setStep] = useState(1);
  const [title, setTitle] = useState('My week');
  const [goals, setGoals] = useState('');
  const [commitments, setCommitments] = useState('');
  const [workingStart, setWorkingStart] = useState('08:00');
  const [workingEnd, setWorkingEnd] = useState('18:00');
  const [energy, setEnergy] = useState<RoutineDraftInput['energy']>('morning');
  const [protectedTime, setProtectedTime] = useState('Evenings after 8 and Sunday afternoon');
  const [draft, setDraft] = useState<RoutineDraft | null>(null);
  const [building, setBuilding] = useState(false);
  const [message, setMessage] = useState('');
  const weekStart = weekStartFor(today());
  const input = useMemo<RoutineDraftInput>(() => ({ title, goals, commitments, workingStart, workingEnd, energy, protectedTime, weekStart }), [title, goals, commitments, workingStart, workingEnd, energy, protectedTime, weekStart]);
  const canContinue = step === 1 ? !!title.trim() && !!goals.trim() : step === 2 ? workingEnd > workingStart : !!draft;

  const build = async () => {
    setBuilding(true); setMessage('');
    try {
      if (session && features.ai) {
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

  const finish = () => {
    if (!draft) return;
    const plan = routinePlan(input, draft);
    addPlan(plan);
    location.replace(`#/plan/${plan.id}`);
  };

  return <Page className="gap-8">
    <header className="flex items-center gap-4 border-b border-ink pb-3">
      <IconButton label={step === 1 ? 'Back to planning choices' : 'Previous question'} onClick={() => step === 1 ? go('/new') : setStep(step - 1)} className="-ml-3"><Back /></IconButton>
      <div role="img" aria-label={`Question ${step} of ${STEPS}`} className="grid flex-1 grid-cols-3 gap-1.5">
        {Array.from({ length: STEPS }, (_, index) => <span key={index} className={`h-1 transition-colors ${index < step ? 'bg-accent' : 'bg-edge'}`} />)}
      </div>
      <div className="num text-[13px] font-medium text-muted">{step} of {STEPS}</div>
    </header>

    {step === 1 && <div className="stagger flex flex-col gap-6">
      <ScreenHeading title={<>What should this week make <em>possible</em>?</>} detail="Write one goal or responsibility per line. Include a frequency when it matters, such as ‘Exercise 3x’." />
      <Field label="Routine name" value={title} onChange={event => setTitle(event.target.value)} placeholder="My week" autoFocus />
      <TextArea label="Goals and tasks" value={goals} onChange={setGoals} placeholder={'Finish portfolio 3x\nExercise 3x\nCall family weekly'} hint="Plan A will turn these into a reviewable week, not an automatic commitment." />
    </div>}

    {step === 2 && <div className="stagger flex flex-col gap-6">
      <ScreenHeading title={<>Give the week its <em>boundaries</em>.</>} detail="Fixed commitments and protected time are constraints. Plan A will leave work unscheduled rather than quietly overload the week." />
      <TextArea label="Fixed commitments" value={commitments} onChange={setCommitments} placeholder={'Monday 9:00 Team meeting\nWednesday 6 pm Class\nFriday 3:00 Appointment'} hint="Use one line per commitment. Day and time are enough." />
      <div className="grid grid-cols-2 gap-3"><Field label="Day starts" type="time" value={workingStart} onChange={event => setWorkingStart(event.target.value)} /><Field label="Day ends" type="time" value={workingEnd} onChange={event => setWorkingEnd(event.target.value)} /></div>
      <Segmented label="Best focus time" value={energy} onChange={setEnergy} options={[{ id: 'morning', label: 'Morning' }, { id: 'balanced', label: 'Balanced' }, { id: 'evening', label: 'Evening' }]} />
      <Field label="Protect this time (optional)" value={protectedTime} onChange={event => setProtectedTime(event.target.value)} placeholder="Evenings after 8, Sunday afternoon" />
    </div>}

    {step === 3 && draft && <div className="stagger flex flex-col gap-6">
      <ScreenHeading title={<>Review your <em>sample week</em>.</>} detail={message} />
      <div className="border-y border-ink">
        {Array.from({ length: 7 }, (_, day) => {
          const entries = draft.templates.filter(template => template.schedule !== 'pool' && template.days.includes(day));
          if (!entries.length) return null;
          const date = new Date(`${weekStart}T12:00:00`); date.setDate(date.getDate() + day);
          return <section key={day} className="grid grid-cols-[72px_1fr] border-b border-line py-4 last:border-b-0">
            <strong className="text-[13px]">{shortDay(date.toISOString().slice(0, 10))}</strong>
            <div className="flex flex-col gap-3">{entries.map(entry => <div key={entry.id} className="flex items-start justify-between gap-4"><span><strong className="block text-[15px]">{entry.title}</strong><span className="text-[12px] text-muted">{entry.schedule === 'fixed' && entry.start ? clock(entry.start) : 'Flexible'} · {entry.duration} min</span></span><span className="text-[10px] font-bold uppercase tracking-[.14em] text-muted">{entry.schedule}</span></div>)}</div>
          </section>;
        })}
      </div>
      <div className="border border-line bg-surface p-4"><strong className="text-sm">How this draft was shaped</strong><ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-muted">{draft.notes.map(note => <li key={note}>{note}</li>)}</ul></div>
      <Button onClick={() => { setDraft(null); setStep(1); }}>Change the brief</Button>
    </div>}

    <div className="mt-auto border-t border-line pt-4">
      {step < 2 && <Button variant="primary" size="lg" className="w-full" disabled={!canContinue} onClick={() => setStep(2)}>Continue</Button>}
      {step === 2 && <Button variant="primary" size="lg" className="w-full" disabled={!canContinue || building} onClick={() => void build()}>{building ? 'Building your week…' : 'Build a sample week'}</Button>}
      {step === 3 && <Button variant="primary" size="lg" className="w-full" disabled={!draft} onClick={finish}>Use this as my routine</Button>}
    </div>
  </Page>;
}

function TextArea({ label, value, onChange, placeholder, hint }: { label: string; value: string; onChange: (value: string) => void; placeholder: string; hint?: ReactNode }) {
  return <label className="flex flex-col gap-1.5"><span className="text-sm font-semibold">{label}</span><textarea rows={5} value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} className="w-full resize-y rounded-[4px] border border-edge bg-surface px-3 py-3 text-base leading-relaxed text-ink placeholder:text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20" />{hint && <span className="text-[13px] text-muted">{hint}</span>}</label>;
}
