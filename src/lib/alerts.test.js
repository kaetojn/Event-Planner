import assert from 'node:assert/strict';
import test from 'node:test';
import { dueAlerts } from './alerts.ts';

const plan = (items, extra = {}) => ({ id: 'plan-1', title: 'Lake weekend', days: [{ date: '2026-12-20', items }], ...extra });
const item = (overrides = {}) => ({ id: 'item-1', title: 'Canoe', start: '10:00', status: 'todo', alertMinutes: 15, startZone: 'America/Toronto', ...overrides });
const now = Date.parse('2026-12-20T12:00:00Z'); // 7:00 am in Toronto

test('an alert fires its minutes before the start, in the item\'s time zone', () => {
  const [alert] = dueAlerts([plan([item()])], now);
  assert.equal(new Date(alert.at).toISOString(), '2026-12-20T14:45:00.000Z');
  assert.equal(alert.title, 'Canoe');
  assert.equal(alert.body, 'Starts at 10:00 am');
});

test('items with no alert, no start time, already done or skipped get no alert', () => {
  const alerts = dueAlerts([plan([
    item({ id: 'a', alertMinutes: undefined }),
    item({ id: 'b', start: undefined }),
    item({ id: 'c', status: 'done' }),
    item({ id: 'd', status: 'skipped' }),
  ])], now);
  assert.deepEqual(alerts, []);
});

test('alerts already past, or more than two weeks away, are left out', () => {
  const alerts = dueAlerts([plan([item({ id: 'past', start: '07:05' })]), { id: 'later', title: 'Later', days: [{ date: '2027-01-20', items: [item()] }] }], now);
  assert.deepEqual(alerts, []);
});

test('an alert at the start time says so, and names the place', () => {
  const [alert] = dueAlerts([plan([item({ alertMinutes: 0, place: 'Boathouse' })])], now);
  assert.equal(alert.body, 'Starting now · Boathouse');
});

test('each alert has a stable whole-number id, and the soonest 60 are kept', () => {
  const many = Array.from({ length: 70 }, (_, n) => item({ id: `i${n}`, start: `${String(8 + Math.floor(n / 6)).padStart(2, '0')}:${String((n % 6) * 10).padStart(2, '0')}` }));
  const alerts = dueAlerts([plan(many)], now);
  assert.equal(alerts.length, 60);
  assert.ok(alerts.every((a, n) => Number.isInteger(a.id) && a.id > 0 && a.id < 2 ** 31 && (n === 0 || alerts[n - 1].at <= a.at)));
  assert.equal(dueAlerts([plan(many)], now)[0].id, alerts[0].id);
});
