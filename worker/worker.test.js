import assert from 'node:assert/strict';
import test from 'node:test';
import worker, { calendarText, runTool, suggestTasks } from './worker.js';

class MemoryDB {
  #values = new Map();

  async get(key, type) {
    const value = this.#values.get(key);
    if (value === undefined) return null;
    return type === 'json' ? JSON.parse(value) : value;
  }

  async put(key, value) {
    this.#values.set(key, String(value));
  }

  async delete(key) {
    this.#values.delete(key);
  }
}

function context() {
  return {
    env: { DB: new MemoryDB() },
    user: { id: 'user-1', email: 'routine@example.com', name: 'Routine Tester', v: 1, plans: [] },
  };
}

async function createRoutine(env, user, items, weekStart = '2026-11-23') {
  const result = await runTool('create_routine', {
    title: 'My routine',
    week_start: weekStart,
    goals: [{ title: 'Keep life moving', weekly_target: 7 }],
    items,
  }, env, user);
  return result.created.id;
}

const routineItem = (overrides = {}) => ({
  title: 'Daily reset', goal: 'Keep life moving', schedule: 'flexible', days: [0, 1, 2, 3, 4, 5, 6], duration: 30, ...overrides,
});

async function storedPlan(env, id) {
  return (await env.DB.get(`plan:${id}`, 'json')).plan;
}

test('create_routine copies template notes and alerts to its occurrences', async () => {
  const { env, user } = context();
  const id = await createRoutine(env, user, [routineItem({ days: [0], note: 'Bring the weekly notes.', alert_minutes: 15 })]);
  const plan = await storedPlan(env, id);
  const described = await runTool('get_plan', { plan_id: id }, env, user);

  assert.equal(plan.routine.templates[0].note, 'Bring the weekly notes.');
  assert.equal(plan.routine.templates[0].alertMinutes, 15);
  assert.equal(plan.days[0].items[0].note, 'Bring the weekly notes.');
  assert.equal(plan.days[0].items[0].alertMinutes, 15);
  assert.equal(described.routine.templates[0].alert_minutes, 15);
  assert.equal(described.days[0].items[0].alert_minutes, 15);
});

test('add_items extends a routine through the target week Sunday', async () => {
  const { env, user } = context();
  const id = await createRoutine(env, user, [routineItem({ days: [0] })]);
  const result = await runTool('add_items', {
    plan_id: id,
    items: [{ date: '2026-12-11', title: 'Party', part: 'evening' }],
  }, env, user);
  const plan = await storedPlan(env, id);

  assert.equal(result.extended_days, 14);
  assert.equal(plan.days.at(-1).date, '2026-12-13');
  assert.equal(plan.days.find(day => day.date === '2026-12-11').items.some(item => item.title === 'Party'), true);
});

test('update_item extends before finding a future occurrence id', async () => {
  const { env, user } = context();
  const id = await createRoutine(env, user, [routineItem({ title: 'Friday review', days: [4] })]);
  const before = await storedPlan(env, id);
  const templateId = before.routine.templates[0].id;
  const result = await runTool('update_item', {
    plan_id: id,
    item_id: `${templateId}-2026-12-11`,
    status: 'done',
  }, env, user);
  const plan = await storedPlan(env, id);

  assert.equal(result.extended_days, 14);
  assert.equal(plan.days.find(day => day.date === '2026-12-11').items[0].status, 'done');
});

test('clear_days skips holiday occurrences while keeping matching titles', async () => {
  const { env, user } = context();
  const id = await createRoutine(env, user, [
    routineItem(),
    routineItem({ title: 'Sunday church', days: [6], duration: 90 }),
  ], '2026-12-21');
  const result = await runTool('clear_days', {
    plan_id: id,
    from: '2026-12-24',
    to: '2027-01-03',
    keep: ['SUNDAY CHURCH'],
  }, env, user);
  const plan = await storedPlan(env, id);
  const holidayItems = plan.days
    .filter(day => day.date >= '2026-12-24' && day.date <= '2027-01-03')
    .flatMap(day => day.items);

  assert.equal(result.mode, 'skip');
  assert.equal(result.extended_days, 7);
  assert.equal(holidayItems.filter(item => item.title === 'Sunday church').length, 2);
  assert.equal(holidayItems.filter(item => item.title === 'Sunday church').every(item => item.status === 'todo'), true);
  assert.equal(holidayItems.filter(item => item.title !== 'Sunday church').every(item => item.status === 'skipped'), true);
  assert.equal(result.cleared, 11);
});

test('update_template changes notes from the selected date and future weeks inherit it', async () => {
  const { env, user } = context();
  const id = await createRoutine(env, user, [routineItem({ days: [0], note: 'Old note' })]);
  await runTool('extend_routine', { plan_id: id, through: '2026-12-08' }, env, user);
  const before = await storedPlan(env, id);
  const templateId = before.routine.templates[0].id;
  await runTool('update_item', { plan_id: id, item_id: `${templateId}-2026-12-07`, status: 'done' }, env, user);

  await runTool('update_template', {
    plan_id: id,
    template_id: templateId,
    note: 'New note',
    alert_minutes: 30,
    from: '2026-12-01',
  }, env, user);
  await runTool('extend_routine', { plan_id: id, through: '2026-12-15' }, env, user);
  const plan = await runTool('get_plan', { plan_id: id }, env, user);
  const itemOn = date => plan.days.find(day => day.date === date).items.find(item => item.id === `${templateId}-${date}`);

  assert.equal(itemOn('2026-11-23').note, 'Old note');
  assert.equal(itemOn('2026-11-30').note, 'Old note');
  assert.equal(itemOn('2026-12-07').note, 'Old note');
  assert.equal(itemOn('2026-12-07').status, 'done');
  assert.equal(itemOn('2026-12-14').note, 'New note');
  assert.equal(itemOn('2026-11-30').alert_minutes, undefined);
  assert.equal(itemOn('2026-12-07').alert_minutes, undefined);
  assert.equal(itemOn('2026-12-14').alert_minutes, 30);
});

test('calendar output is folded, stable, alerted, and excludes skipped or untimed items', () => {
  const plan = {
    id: 'calendar-plan', title: 'Calendar test',
    days: [{ date: '2026-12-07', items: [
      { id: 'timed-alert', title: 'Focused work', start: '09:00', duration: 45, startZone: 'America/Toronto', note: 'Bring <b>notes</b> and a long café agenda '.repeat(4), alertMinutes: 15, status: 'todo' },
      { id: 'timed-plain', title: 'Lunch', start: '12:00', end: '13:00', status: 'todo' },
      { id: 'timed-skipped', title: 'Skip me', start: '14:00', alertMinutes: 5, status: 'skipped' },
      { id: 'flexible', title: 'Flexible task', part: 'morning', status: 'todo' },
    ] }],
  };
  const first = calendarText(plan);
  const second = calendarText(plan);
  const uid = first.match(/UID:([^\r\n]+)/)[1];

  assert.match(first, /^BEGIN:VCALENDAR\r\n/);
  assert.equal((first.match(/BEGIN:VALARM/g) || []).length, 1);
  assert.match(first, /TRIGGER:-PT15M/);
  assert.doesNotMatch(first, /Skip me|Flexible task/);
  assert.equal(second.includes(`UID:${uid}`), true);
  assert.equal(first.split('\r\n').every(line => new TextEncoder().encode(line).length <= 75), true);
});

test('calendar feed rejects a wrong token and keeps event UIDs stable', async () => {
  const { env } = context();
  const plan = { id: 'plan-cal', title: 'Private calendar', days: [{ date: '2026-12-07', items: [{ id: 'steady-item', title: 'Standup', start: '09:00', duration: 30, alertMinutes: 0, status: 'todo' }] }], tasks: [], costs: [] };
  await env.DB.put('plan:plan-cal', JSON.stringify({ plan, owner: 'routine@example.com', editors: [], view: null, calendarToken: 'secret-token' }));

  const wrong = await worker.fetch(new Request('https://plan-a.test/calendar/plan-cal/wrong.ics'), env);
  const first = await worker.fetch(new Request('https://plan-a.test/calendar/plan-cal/secret-token.ics'), env);
  const second = await worker.fetch(new Request('https://plan-a.test/calendar/plan-cal/secret-token.ics'), env);
  const firstText = await first.text();
  const secondText = await second.text();

  assert.equal(wrong.status, 404);
  assert.equal(first.status, 200);
  assert.match(first.headers.get('content-type'), /^text\/calendar/);
  assert.equal(firstText.match(/UID:([^\r\n]+)/)[1], secondText.match(/UID:([^\r\n]+)/)[1]);
});

test('calendar_link creates one owner-only subscription secret and reuses it', async () => {
  const { env, user } = context();
  const id = await createRoutine(env, user, [routineItem({ days: [0] })]);
  const first = await runTool('calendar_link', { plan_id: id }, env, user);
  const second = await runTool('calendar_link', { plan_id: id }, env, user);

  assert.match(first.url, /^webcal:\/\/plan-a\.kaetojn\.workers\.dev\/calendar\//);
  assert.equal(first.url, second.url);
  assert.equal(first.feed_url, second.feed_url);
  const doc = await env.DB.get(`plan:${id}`, 'json');
  doc.editors.push('other@example.com');
  await env.DB.put(`plan:${id}`, JSON.stringify(doc));
  await assert.rejects(
    runTool('calendar_link', { plan_id: id }, env, { ...user, id: 'user-2', email: 'other@example.com' }),
    /Only the plan owner can create.*calendar link/,
  );
});

test('routine extension rejects plans longer than 371 days', async () => {
  const { env, user } = context();
  const id = await createRoutine(env, user, [routineItem({ days: [0] })]);

  await assert.rejects(
    runTool('extend_routine', { plan_id: id, through: '2027-12-06' }, env, user),
    /at most 371 days/,
  );
});

test('non-routine plans still reject items outside their date range', async () => {
  const { env, user } = context();
  const created = await runTool('create_plan', {
    title: 'One week', kind: 'event', destination: '', start_date: '2026-11-23', end_date: '2026-11-29',
  }, env, user);
  const added = await runTool('add_items', {
    plan_id: created.created.id,
    items: [{ date: '2026-11-24', title: 'Dinner', part: 'evening', note: 'Window table' }],
  }, env, user);

  assert.equal('extended_days' in added, false);
  const unchanged = await runTool('get_plan', { plan_id: created.created.id }, env, user);
  assert.equal(unchanged.kind, 'event');
  assert.equal(unchanged.days[1].items[0].note, 'Window table');

  await assert.rejects(
    runTool('add_items', { plan_id: created.created.id, items: [{ date: '2026-12-11', title: 'Party', part: 'evening' }] }, env, user),
    /2026-12-11 is not a day in this plan/,
  );
});

test('checklist suggestions drop tasks already on the list and anything that is not text', async () => {
  const plan = { title: 'Lake weekend', kind: 'weekend', destination: 'Muskoka', days: [{ date: '2026-12-12', items: [{ title: 'Canoe', start: '10:00', status: 'todo' }] }], tasks: [{ text: 'Pack' }] };
  let sent = '';
  const tasks = await suggestTasks({}, plan, async (_env, _system, prompt) => { sent = prompt; return ['pack', 'Bring a dry bag', 42, 'Bring a dry bag', '']; });
  assert.deepEqual(tasks, ['Bring a dry bag']);
  assert.match(sent, /Canoe/);
});

/* Account deletion, through the app's API as the app calls it. */

const appEnv = () => ({ DB: new MemoryDB(), AUTH_SECRET: 'test-secret-that-is-long-enough' });

async function call(env, path, body = {}, token) {
  const res = await worker.fetch(new Request(`https://plan-a.test${path}`, {
    method: 'POST',
    headers: { origin: 'http://localhost:5173', 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }), env);
  return { status: res.status, body: await res.json() };
}

const signup = async (env, email) => (await call(env, '/auth/signup', { email, password: 'password-123', name: email.split('@')[0] })).body.token;
const blankPlan = (id, title) => ({ id, title, days: [], tasks: [], costs: [], updatedAt: '2026-12-16T00:00:00.000Z' });

test('deleting an account removes the account, its plans and their view links, and leaves other people\'s plans', async () => {
  const env = appEnv();
  const ana = await signup(env, 'ana@example.com');
  const ben = await signup(env, 'ben@example.com');
  await call(env, '/plan/save', { plan: blankPlan('ana-plan', 'Ana trip') }, ana);
  await call(env, '/plan/invite', { id: 'ana-plan', email: 'ben@example.com' }, ana);
  const view = (await call(env, '/plan/share', { id: 'ana-plan', on: true }, ana)).body.view;
  await call(env, '/plan/save', { plan: blankPlan('ben-plan', 'Ben party') }, ben);
  await call(env, '/plan/invite', { id: 'ben-plan', email: 'ana@example.com' }, ben);

  const deleted = await call(env, '/account/delete', { password: 'password-123' }, ana);

  assert.equal(deleted.status, 200);
  assert.equal(await env.DB.get('user:ana@example.com'), null);
  assert.equal(await env.DB.get('plan:ana-plan'), null);
  assert.equal(await env.DB.get(`view:${view}`), null);
  const benPlan = await env.DB.get('plan:ben-plan', 'json');
  assert.deepEqual(benPlan.editors, []);
  assert.equal((await call(env, '/me', {}, ana)).status, 401);
  assert.deepEqual((await call(env, '/me', {}, ben)).body.plans.map(p => p.plan.id), ['ben-plan']);
});

test('deleting an account needs the password', async () => {
  const env = appEnv();
  const ana = await signup(env, 'ana@example.com');

  const refused = await call(env, '/account/delete', { password: 'wrong-password' }, ana);

  assert.equal(refused.status, 401);
  assert.notEqual(await env.DB.get('user:ana@example.com'), null);
});

test('a sign-in from a deleted account does not open a new account made with the same email', async () => {
  const env = appEnv();
  const old = await signup(env, 'ana@example.com');
  await call(env, '/account/delete', { password: 'password-123' }, old);

  const fresh = await signup(env, 'ana@example.com');

  assert.equal((await call(env, '/me', {}, fresh)).status, 200);
  assert.equal((await call(env, '/me', {}, old)).status, 401);
});

const mailEnv = () => ({ ...appEnv(), RESEND_API_KEY: 're_test', MAIL_FROM: 'Plan A <hello@example.com>' });

/** Catches emails the Worker sends, and gives back the code in the latest one. */
function catchMail() {
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    sent.push({ url, ...JSON.parse(init.body) });
    return new Response('{}', { status: 200 });
  };
  return { sent, code: () => sent.at(-1).text.match(/\b\d{6}\b/)[0], restore: () => { globalThis.fetch = real; } };
}

test('a reset code from email sets a new password, signs out other devices and signs in', async () => {
  const env = mailEnv();
  const old = await signup(env, 'ana@example.com');
  const mail = catchMail();
  try {
    assert.equal((await call(env, '/auth/reset/start', { email: 'Ana@Example.com ' })).status, 200);
    assert.equal(mail.sent.length, 1);
    assert.deepEqual(mail.sent[0].to, ['ana@example.com']);
    assert.equal(mail.sent[0].url, 'https://api.resend.com/emails');

    const done = await call(env, '/auth/reset/finish', { email: 'ana@example.com', code: mail.code(), password: 'new-password-1' });

    assert.equal(done.status, 200);
    assert.equal((await call(env, '/me', {}, done.body.token)).status, 200);
    assert.equal((await call(env, '/me', {}, old)).status, 401);
    assert.equal((await call(env, '/auth/login', { email: 'ana@example.com', password: 'password-123' })).status, 401);
    assert.equal((await call(env, '/auth/login', { email: 'ana@example.com', password: 'new-password-1' })).status, 200);
    // A code works once.
    assert.equal((await call(env, '/auth/reset/finish', { email: 'ana@example.com', code: mail.code(), password: 'other-password' })).status, 400);
  } finally { mail.restore(); }
});

test('asking for a reset for an email with no account looks the same and sends nothing', async () => {
  const env = mailEnv();
  const mail = catchMail();
  try {
    const res = await call(env, '/auth/reset/start', { email: 'nobody@example.com' });
    assert.equal(res.status, 200);
    assert.equal(mail.sent.length, 0);
  } finally { mail.restore(); }
});

test('five wrong codes use up the reset', async () => {
  const env = mailEnv();
  await signup(env, 'ana@example.com');
  const mail = catchMail();
  try {
    await call(env, '/auth/reset/start', { email: 'ana@example.com' });
    const wrong = mail.code() === '000000' ? '000001' : '000000';
    for (let i = 0; i < 5; i++) assert.equal((await call(env, '/auth/reset/finish', { email: 'ana@example.com', code: wrong, password: 'new-password-1' })).status, 401);
    assert.equal((await call(env, '/auth/reset/finish', { email: 'ana@example.com', code: mail.code(), password: 'new-password-1' })).status, 400);
  } finally { mail.restore(); }
});

test('reset is off until the email keys are set', async () => {
  const env = appEnv();
  assert.equal((await call(env, '/config')).body.reset, false);
  assert.equal((await call(env, '/auth/reset/start', { email: 'ana@example.com' })).status, 501);
  assert.equal((await call(mailEnv(), '/config')).body.reset, true);
});
