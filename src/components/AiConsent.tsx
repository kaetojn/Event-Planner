import { useAtom, useSetAtom } from 'jotai';
import { Button } from '@/components/ui';
import { Sheet } from '@/components/ui';
import { aiAskAtom, aiConsentAtom } from '@/lib/store';
import { WEB_URL } from '@/lib/platform';

/** Asks before the first suggestion whether plan details may go to Claude. Nothing is sent until the person agrees. */
export function AiConsent() {
  const [ask, setAsk] = useAtom(aiAskAtom);
  const setConsent = useSetAtom(aiConsentAtom);
  if (!ask) return null;

  const allow = () => { setConsent(true); setAsk(null); ask.run(); };
  const decline = () => { setAsk(null); ask.decline?.(); };

  return (
    <Sheet title="Suggestions from Claude" onClose={decline} footer={<>
      <Button className="flex-1" onClick={decline}>Not now</Button>
      <Button variant="primary" className="flex-1" onClick={allow}>Allow</Button>
    </>}>
      <p className="text-[15px] leading-relaxed">Suggestions are written by Claude, an AI made by Anthropic. To make them, Plan A sends Anthropic:</p>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[15px] leading-relaxed">
        <li>the plan's title, kind, place, dates, number of people and budget</li>
        <li>the items on the plan: their times, titles and places, and the to-do list</li>
        <li>from your profile: interests, pace, spending and things to avoid</li>
        <li>for a routine: its goals, fixed commitments, working hours, energy and protected time</li>
      </ul>
      <p className="text-[15px] leading-relaxed">Your name, email and home address are not sent. Anthropic uses this only to answer and does not train its models on it.</p>
      <p className="text-[13px] leading-relaxed text-muted">You can turn this off in your profile at any time. <a className="underline underline-offset-4" href={`${WEB_URL}privacy.html`} target="_blank" rel="noreferrer">Privacy policy</a></p>
    </Sheet>
  );
}
