import { createElement } from 'react';

/** React renders this as text, so note markup is visible and can never execute. */
export function RoutineNote({ note }: { note: string }) {
  return createElement('span', { className: 'mt-1 whitespace-pre-wrap break-words text-[13px] font-normal leading-relaxed text-muted' }, note);
}
