import assert from 'node:assert/strict';
import test from 'node:test';
import { dayOrigin, findOverlap, migratePartTimes, nextFreeStart, retime, step } from './schedule.ts';
import { tasksFromPlan } from './checklist.ts';

const D = '2026-12-12';
const item = (id, start, end, extra = {}) => ({ id, title: id, start, end, status: 'todo', ...extra });
const plan = (items, extra = {}) => ({ id: 'p', title: 'P', kind: 'weekend', destination: '', detail: 'half', people: 1, days: [{ date: D, items }, { date: '2026-12-13', items: [] }], tasks: [], costs: [], createdAt: '', updatedAt: '', ...extra });
const times = items => items.map(i => `${i.id} ${i.start}-${i.end}`);

test('overlaps are found, but stays and skipped items never block', () => {
  const p = plan([item('lunch', '12:00', '13:00'), item('hotel', '11:00', '23:00', { category: 'stay' }), item('nap', '14:00', '15:00', { status: 'skipped' })]);
  assert.equal(findOverlap(item('walk', '12:30', '13:30'), D, p)?.id, 'lunch');
  assert.equal(findOverlap(item('walk', '13:00', '14:30'), D, p), null);
  assert.equal(findOverlap(item('lunch', '12:15', '13:00'), D, p), null, 'an item never overlaps itself');
});

test('the next free start keeps the length and skips past every blocker', () => {
  const p = plan([item('a', '12:00', '13:00'), item('b', '13:30', '14:00')]);
  assert.deepEqual(nextFreeStart(item('x', '12:30', '13:30'), D, p), { startDate: D, start: '14:00', endDate: D, end: '15:00' });
});

test('parts of the day become clock times, once', () => {
  const p = plan([{ id: 'm', title: 'Relax', part: 'morning', status: 'todo' }, { id: 'e', title: 'Dinner', part: 'evening', status: 'todo' }]);
  const moved = migratePartTimes(p);
  assert.deepEqual(moved.days[0].items.map(i => [i.start, i.end, i.part]), [['09:00', '10:00', undefined], ['18:00', '19:00', undefined]]);
  assert.equal(migratePartTimes(moved), moved, 'running it again changes nothing');
  const routine = { ...p, kind: 'routine' };
  assert.equal(migratePartTimes(routine), routine, 'routines keep their flexible parts of the day');
});

test('dragging an item up closes the moved stretch from the first changed slot', () => {
  const a = item('a', '09:00', '10:00'), b = item('b', '10:30', '11:00'), c = item('c', '12:00', '13:30');
  const r = retime(D, [a, b, c], [a, c, b]);
  assert.ok(r.ok);
  assert.deepEqual(times(r.items), ['a 09:00-10:00', 'c 10:30-12:00', 'b 12:00-12:30']);
});

test('travel between items is added and rounded to five minutes', () => {
  const a = item('a', '09:00', '10:00'), b = item('b', '10:00', '11:00'), c = item('c', '11:00', '12:00');
  const r = retime(D, [a, b, c], [a, c, b], () => 12);
  assert.ok(r.ok);
  assert.deepEqual(times(r.items), ['a 09:00-10:00', 'c 10:00-11:00', 'b 11:15-12:15']);
});

test('items after the change move only if they would overlap', () => {
  const a = item('a', '09:00', '10:00'), b = item('b', '10:00', '11:30'), c = item('c', '18:00', '19:00');
  const r = retime(D, [a, b, c], [b, a, c]);
  assert.ok(r.ok);
  assert.deepEqual(times(r.items), ['b 09:00-10:30', 'a 10:30-11:30', 'c 18:00-19:00']);
});

test('pinned items keep their time, and a drop that cannot fit before one is refused', () => {
  const a = item('a', '09:00', '10:00'), f = item('flight', '11:00', '13:00', { category: 'flight' }), b = item('b', '14:00', '16:00');
  const fits = retime(D, [a, f, b], [a, f, b]);
  assert.ok(fits.ok);
  const refused = retime(D, [a, f, b], [a, b, f]);
  assert.equal(refused.ok, false);
  assert.equal(refused.blocker.id, 'flight');
  const pinned = item('dinner', '18:00', '19:00', { fixed: true });
  const moved = step(D, [a, b, pinned], 'a', 1);
  assert.ok(moved.ok);
  assert.deepEqual(times(moved.items), ['b 09:00-11:00', 'a 11:00-12:00', 'dinner 18:00-19:00']);
});

test('the day starts at home, then at the stay after arriving', () => {
  const profile = { name: '', home: 'Toronto', homeAddress: '1 Home St', interests: [], pace: 'balanced', spend: 'mid', avoid: '' };
  const p = plan([item('hotel', '15:00', '16:00', { category: 'stay', place: 'Lake Inn' })]);
  assert.equal(dayOrigin(p, D, profile).kind, 'home');
  assert.equal(dayOrigin(p, '2026-12-13', profile).name, 'Lake Inn');
  assert.equal(dayOrigin(plan([]), D, { ...profile, home: '', homeAddress: '' }), null);
});

test('the checklist is built from paid items without a reference, and flights, without duplicates', () => {
  const p = plan([
    item('Dinner at Rosa', '19:00', '21:00', { category: 'food', cost: 120 }),
    item('Brunch', '10:00', '11:00', { category: 'food', cost: 60 }),
    item('Museum', '12:00', '13:00', { category: 'activity', cost: 30, activity: { reference: 'TKT' } }),
    item('Gym', '07:30', '08:30', { category: 'activity' }),
    item('YYZ to YUL', '07:00', '08:30', { category: 'flight' }),
  ], { tasks: [{ id: 't', text: 'book dinner at Rosa', done: false }] });
  assert.deepEqual(tasksFromPlan(p), ['Check in for YYZ to YUL', 'Book brunch']);
});
