import type { RoutineDraft, RoutineDraftInput } from './routines';
import type { Access, Features, FoundPlace, PlaceMatch, Plan, Profile, Session, Suggestion, Travel } from './types';

/** The Cloudflare Worker that holds accounts, plans, and the Claude and Google Maps keys. */
export const WORKER = 'https://plan-a.kaetojn.workers.dev';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(WORKER + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body ?? {}) });
  } catch {
    throw new ApiError(0, 'Could not reach the server. Check your connection.');
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json?.error?.message ?? `Something went wrong (${res.status}).`);
  return json as T;
}

export type Shared = Access & { plan: Plan };

export const api = {
  login: (email: string, password: string) => post<Session>('/auth/login', { email, password }),
  signup: (email: string, password: string, name: string) => post<Session>('/auth/signup', { email, password, name }),
  config: () => post<Features>('/config', {}),
  resetStart: (email: string) => post('/auth/reset/start', { email }),
  resetFinish: (email: string, code: string, password: string) => post<Session>('/auth/reset/finish', { email, code, password }),
  deleteAccount: (token: string, password: string) => post('/account/delete', { password }, token),
  me: (token: string) => post<Features & { user: Session['user']; profile: Profile | null; plans: Shared[] }>('/me', {}, token),
  saveProfile: (token: string, profile: Profile) => post('/profile/save', { profile }, token),
  savePlan: (token: string, plan: Plan) => post<{ stale: false } | ({ stale: true } & Shared)>('/plan/save', { plan }, token),
  deletePlan: (token: string, id: string) => post('/plan/delete', { id }, token),
  share: (token: string, id: string, on: boolean) => post<{ view: string | null }>('/plan/share', { id, on }, token),
  calendar: (token: string, id: string, reset = false) => post<{ url: string; webcal: string }>('/plan/calendar', { id, reset }, token),
  invite: (token: string, id: string, email: string, on: boolean) => post<{ editors: string[]; hasAccount: boolean }>(on ? '/plan/invite' : '/plan/uninvite', { id, email }, token),
  view: (token: string) => post<{ plan: Plan; by: string }>('/view', { token }),
  autocomplete: (token: string, input: string, session: string, near?: { lat: number; lng: number }) => post<{ matches: PlaceMatch[] }>('/autocomplete', { input, session, near }, token),
  place: (token: string, id: string, session: string) => post<{ address: string; lat: number; lng: number }>('/place', { id, session }, token),
  places: (token: string, q: string, near: string) => post<{ places: FoundPlace[] }>('/places', { q, near }, token),
  route: (token: string, points: { lat: number; lng: number }[], mode: Travel, departureTime?: string) => post<{ legs: ({ mins: number; km: number } | null)[] }>('/route', { points, mode, departureTime }, token),
  suggest: (token: string, body: { planId: string; date: string; from: string; to: string; wish?: string }) => post<{ suggestions: Suggestion[]; grounded: boolean }>('/suggest', body, token),
  suggestTasks: (token: string, planId: string) => post<{ tasks: string[] }>('/checklist/suggest', { planId }, token),
  routineDraft: (token: string, body: RoutineDraftInput) => post<{ draft: RoutineDraft }>('/routine/draft', body, token),
};
