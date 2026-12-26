import assert from 'node:assert/strict';
import test from 'node:test';
import { createUndoQueue } from '../../src/utils/undoQueue.js';
import { dropRecord, failRecord, overlayRecords, queueRecord, readRecords, settleRecord } from '../../src/utils/recordOutbox.js';
import { eraseSnapshots, readLastAccount, readSnapshot, rememberAccount, writeSnapshot } from '../../src/utils/snapshot.js';
import { project, rubberband, stepSpring, velocityOf } from '../../src/utils/spring.js';
import { formatDay, formatDuration, formatMoney, formatMonth, formatTimeRange } from '../../src/utils/format.js';
import { setLanguage } from '../../src/i18n/index.js';

function memoryStorage() {
  const map = new Map();
  return { getItem: key => map.has(key) ? map.get(key) : null, setItem: (key, value) => { map.set(key, String(value)); }, removeItem: key => { map.delete(key); }, key: index => [...map.keys()][index] ?? null, get length() { return map.size; } };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

function queue({ fail = false } = {}) {
  const log = [], timers = [];
  let hidden = [];
  const undo = createUndoQueue({ onChange: entries => { hidden = entries.map(entry => entry.key); }, onError: entry => log.push(`error ${entry.key}`), onSettled: entry => log.push(`settled ${entry.key}`),
    schedule: fn => timers.push(fn) - 1, cancel: index => { timers[index] = null; } });
  const add = key => undo.add({ key, commit: async () => { if (fail) throw new Error('no'); log.push(`delete ${key}`); } });
  return { undo, add, log, timers, hidden: () => hidden };
}

test('a deleted row hides at once and is deleted only when its time is up', async () => {
  const { add, log, timers, hidden } = queue();
  add('a');
  assert.deepEqual(hidden(), ['a']); assert.deepEqual(log, []);
  timers[0](); await settle();
  assert.deepEqual(log, ['delete a', 'settled a']); assert.deepEqual(hidden(), []);
});
test('undo brings the row back and nothing is deleted', async () => {
  const { undo, add, log, timers, hidden } = queue();
  add('a'); assert.equal(undo.undo('a'), true);
  assert.deepEqual(hidden(), []); assert.equal(timers[0], null);
  await undo.flush(); assert.deepEqual(log, []);
  assert.equal(undo.undo('a'), false);
});
test('a second deletion settles the first at once', async () => {
  const { add, log, hidden } = queue();
  add('a'); add('b'); await settle();
  assert.deepEqual(log, ['delete a', 'settled a']); assert.deepEqual(hidden(), ['b']);
});
test('a failed deletion reports it and returns the row', async () => {
  const { undo, add, log, hidden } = queue({ fail: true });
  add('a'); await undo.flush();
  assert.deepEqual(log, ['error a']); assert.deepEqual(hidden(), []);
});
test('another account never finishes a waiting deletion', async () => {
  const { undo, add, log, timers } = queue();
  add('a'); undo.drop(); await undo.flush();
  assert.deepEqual(log, []); assert.equal(timers[0], null);
});

test('an offline row keeps one entry through edits and is never sent as two', () => {
  const storage = memoryStorage(), options = { storage };
  queueRecord('u', { kind: 'expense', op: 'create', id: '1', row: { vendor: 'Bar', amount: 2 } }, options);
  const first = readRecords('u', options)[0];
  queueRecord('u', { kind: 'expense', op: 'update', id: '1', row: { amount: 3 } }, options);
  const entries = readRecords('u', options);
  assert.equal(entries.length, 1); assert.equal(entries[0].op, 'create'); assert.deepEqual(entries[0].row, { vendor: 'Bar', amount: 3 });
  // The first version reached the server while it was being edited: only the change remains.
  settleRecord('u', '1', first.rev, options);
  assert.equal(readRecords('u', options)[0].op, 'update');
  settleRecord('u', '1', entries[0].rev, options);
  assert.deepEqual(readRecords('u', options), []);
});
test('waiting rows are drawn over the server rows, and deletions hide them', () => {
  const storage = memoryStorage(), options = { storage };
  queueRecord('u', { kind: 'memo', op: 'create', id: 'new', row: { title: 'New' } }, options);
  queueRecord('u', { kind: 'memo', op: 'update', id: 'old', row: { status: 'done' } }, options);
  queueRecord('u', { kind: 'memo', op: 'update', id: 'unknown', row: { status: 'done' } }, options);
  queueRecord('u', { kind: 'memo', op: 'delete', id: 'gone' }, options);
  const rows = overlayRecords([{ id: 'old', title: 'Old', status: 'open' }, { id: 'gone' }], readRecords('u', options), 'memo');
  assert.deepEqual(rows.map(row => row.id).sort(), ['new', 'old']);
  assert.equal(rows.find(row => row.id === 'old').title, 'Old'); assert.equal(rows.find(row => row.id === 'old').status, 'done');
  assert.ok(rows.every(row => row.pending));
  assert.deepEqual(overlayRecords([{ id: 'x' }], readRecords('u', options), 'expense'), [{ id: 'x' }]);
});
test('a refused row stays with its reason, accounts stay apart, and bad storage is empty', () => {
  const storage = memoryStorage(), options = { storage };
  queueRecord('u', { kind: 'memo', op: 'create', id: '1', row: {} }, options);
  failRecord('u', '1', 1, 'Too long', options);
  assert.equal(readRecords('u', options)[0].error, 'Too long'); assert.deepEqual(readRecords('other', options), []);
  dropRecord('u', '1', options); assert.equal(storage.length, 0);
  storage.setItem('lifeos:records-outbox:v1:u', '{broken'); assert.deepEqual(readRecords('u', options), []);
});

test('the snapshot keeps only what opens the app, and signing out erases every account', () => {
  const storage = memoryStorage(), options = { storage, today: '2026-12-26' };
  writeSnapshot('u', { memos: [{ id: 1 }, { id: 2, pending: true }], health: [{ id: 'h' }], calendarEvents: [{ event_date: '2020-01-01' }, { event_date: '2026-12-27' }] }, options);
  writeSnapshot('u', { projects: [{ id: 3 }] }, options);
  const snapshot = readSnapshot('u', { storage });
  assert.deepEqual(snapshot.memos, [{ id: 1 }]); assert.deepEqual(snapshot.projects, [{ id: 3 }]);
  assert.equal('health' in snapshot, false); assert.deepEqual(snapshot.calendarEvents, [{ event_date: '2026-12-27' }]);
  rememberAccount({ id: 'u', email: 'a@example.test', secret: 1 }, { storage });
  assert.deepEqual(readLastAccount({ storage }), { id: 'u', email: 'a@example.test' });
  storage.setItem('lifeos:records-outbox:v1:u', '[]');
  eraseSnapshots({ storage });
  assert.deepEqual(readSnapshot('u', { storage }), {}); assert.equal(readLastAccount({ storage }), null); assert.equal(storage.length, 1);
});

test('the spring settles without overshoot, keeps a flick going and projects it', () => {
  let state = { value: 300, velocity: 0 }, lowest = 300;
  for (let i = 0; i < 90; i++) { state = stepSpring(state, { target: 0 }, 1 / 60); lowest = Math.min(lowest, state.value); }
  assert.ok(Math.abs(state.value) < .5 && lowest > -1);
  assert.ok(stepSpring({ value: 0, velocity: 1000 }, { target: 0 }, 1 / 60).value > 8);
  assert.ok(project(1000) > 400 && project(1000) < 600);
  assert.ok(rubberband(200, 600) < 200 && rubberband(200, 600) > rubberband(100, 600));
  assert.equal(velocityOf([{ y: 0, time: 0 }, { y: 50, time: 50 }]), 1000);
  assert.equal(velocityOf([{ y: 5, time: 3 }]), 0);
});

test('money, days and times read the same everywhere, in both languages', () => {
  const plain = value => value.replace(/\s/g, ' ');
  setLanguage('it');
  assert.equal(plain(formatMoney(42.5)), '42,50 €'); assert.equal(plain(formatMoney(1234.5)), '1.234,50 €'); assert.equal(plain(formatMoney(300, { cents: false })), '300 €');
  assert.equal(formatDay('2026-12-26', { today: '2026-12-26' }), 'Oggi'); assert.equal(formatDay('2026-12-28', { today: '2026-12-26' }), 'Lun 28 dic');
  assert.equal(formatDay('2027-01-04', { today: '2026-12-26' }), 'Lun 4 gen 2027'); assert.equal(formatMonth('2026-12-26'), 'Dicembre 2026'); assert.equal(formatDay('nope'), '');
  setLanguage('en');
  assert.equal(formatMoney(42.5), '€42.50'); assert.equal(formatTimeRange('09:30:00', '10:15:00'), '09:30–10:15'); assert.equal(formatTimeRange('09:30', null), '09:30'); assert.equal(formatTimeRange(null, null), 'All day');
  assert.equal(formatDuration(95), '1 h 35 min'); assert.equal(formatDuration(60), '1 h');
});
