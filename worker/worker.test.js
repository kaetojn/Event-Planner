import assert from 'node:assert/strict';
import test from 'node:test';
import { runTool } from './worker.js';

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

test('create_routine copies a template note to its occurrences', async () => {
  const { env, user } = context();
  const id = await createRoutine(env, user, [routineItem({ days: [0], note: 'Bring the weekly notes.' })]);
  const plan = await storedPlan(env, id);

  assert.equal(plan.routine.templates[0].note, 'Bring the weekly notes.');
  assert.equal(plan.days[0].items[0].note, 'Bring the weekly notes.');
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

  await runTool('update_template', {
    plan_id: id,
    template_id: templateId,
    note: 'New note',
    from: '2026-12-01',
  }, env, user);
  await runTool('extend_routine', { plan_id: id, through: '2026-12-15' }, env, user);
  const plan = await storedPlan(env, id);
  const noteOn = date => plan.days.find(day => day.date === date).items.find(item => item.templateId === templateId)?.note;

  assert.equal(noteOn('2026-11-23'), 'Old note');
  assert.equal(noteOn('2026-11-30'), 'Old note');
  assert.equal(noteOn('2026-12-07'), 'New note');
  assert.equal(noteOn('2026-12-14'), 'New note');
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
    items: [{ date: '2026-11-24', title: 'Dinner', part: 'evening' }],
  }, env, user);

  assert.equal('extended_days' in added, false);

  await assert.rejects(
    runTool('add_items', { plan_id: created.created.id, items: [{ date: '2026-12-11', title: 'Party', part: 'evening' }] }, env, user),
    /2026-12-11 is not a day in this plan/,
  );
});
