import { Back, Calendar, Repeat } from '@/components/icons';
import { Choice, IconButton, Page, ScreenHeading } from '@/components/ui';
import { go } from '@/lib/store';

export function NewStart() {
  return <Page className="gap-8">
    <header className="border-b border-ink pb-3"><IconButton label="Back to your plans" onClick={() => go('/')} className="-ml-3"><Back /></IconButton></header>
    <ScreenHeading title={<>What are you <em>planning</em>?</>} detail="Choose the shape of the work. You can plan a finite event or build a week that repeats." />
    <div className="grid gap-3">
      <Choice selected={false} title="Plan something" hint="A trip, event, birthday or day with a beginning and an end" onClick={() => go('/new/plan')} />
      <Choice selected={false} title="Build a routine" hint="A structured day or week built from goals, commitments and repeating tasks" onClick={() => go('/new/routine')} />
    </div>
    <div className="grid grid-cols-2 gap-3 border-t border-line pt-5 text-[13px] text-muted">
      <div className="flex gap-2"><Calendar className="mt-0.5 shrink-0" width={17} height={17} /><span>Plans keep bookings, places, costs and travel together.</span></div>
      <div className="flex gap-2"><Repeat className="mt-0.5 shrink-0" width={17} height={17} /><span>Routines turn a reviewed week into reusable structure.</span></div>
    </div>
  </Page>;
}
