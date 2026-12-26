import assert from 'node:assert/strict';
import test from 'node:test';
import { parseQuickAdd, quickAddDrafts } from '../../src/utils/quickAdd.js';
import { categoryTotals, comparisonRange, findVendor, knownVendors, monthRange, parseAmount, shiftMonth, suggestVendors, sumExpenses } from '../../src/utils/expenses.js';

const today = '2026-12-26'; // A Saturday.
const first = (text, options) => quickAddDrafts(text, { today, ...options })[0];

test('a price and words open a filled expense', () => {
  assert.deepEqual(first('12,50 caffè'), { kind: 'expense', draft: { vendor: 'Caffè', amount: '12.5', spent_on: today } });
  assert.deepEqual(first('spesa 30 euro ieri').draft, { vendor: 'Spesa', amount: '30', spent_on: '2026-12-25' });
  assert.deepEqual(first('benzina 20').draft, { vendor: 'Benzina', amount: '20', spent_on: today });
  assert.equal(first('€ 7 pranzo').draft.amount, '7'); assert.equal(first('pizza 1.234,50€').draft.amount, '1234.5');
  assert.equal(first('5 caffe', { vendors: [{ key: 'caffe', vendor: 'Caffè', category: 'Food' }] }).draft.category, 'Food');
});
test('a time opens a filled event, on the right day', () => {
  assert.deepEqual(first('domani 18:30 dentista'), { kind: 'event', draft: { title: 'Dentista', event_date: '2026-12-27', start_time: '18:30', end_time: '' } });
  assert.deepEqual(first('Riunione lunedì alle 9').draft, { title: 'Riunione', event_date: '2026-12-28', start_time: '09:00', end_time: '' });
  assert.deepEqual(first('palestra dalle 18 alle 19.30').draft, { title: 'Palestra', event_date: today, start_time: '18:00', end_time: '19:30' });
  assert.deepEqual(first('call 10:00-11:15 tomorrow').draft, { title: 'Call', event_date: '2026-12-27', start_time: '10:00', end_time: '11:15' });
  assert.equal(first('sabato 21:00 cena').draft.event_date, '2027-01-02');
  assert.equal(first('3/1 9:00 esame').draft.event_date, '2027-01-03'); assert.equal(first('14 febbraio alle 20 cena').draft.event_date, '2027-02-14');
  assert.equal(first('domani 18:30 dentista 50 euro').kind, 'event');
});
test('a day alone offers a memo first, plain words only a memo', () => {
  assert.deepEqual(quickAddDrafts('domani comprare il latte', { today }).map(item => item.kind), ['memo', 'event']);
  assert.deepEqual(first('domani comprare il latte').draft, { title: 'Comprare il latte', memo_date: '2026-12-27', memo_time: '' });
  assert.deepEqual(quickAddDrafts('chiamare Marco', { today }), [{ kind: 'memo', draft: { title: 'Chiamare Marco', memo_date: '', memo_time: '' } }]);
});
test('numbers inside a sentence are not prices, and nonsense offers nothing', () => {
  assert.equal(first('comprare 6 uova').kind, 'memo'); assert.equal(first('comprare 6 uova').draft.title, 'Comprare 6 uova');
  assert.equal(parseQuickAdd('32/13 festa', { today }).date, null); assert.equal(parseQuickAdd('alle 27 cena', { today }).start, null);
  for (const text of ['', '  ', '12,50', 'a', 'domani']) assert.deepEqual(quickAddDrafts(text, { today }), []);
});

test('amounts are read as people write them', () => {
  for (const [text, value] of [['12,50', 12.5], ['12.50', 12.5], ['1.234,50', 1234.5], ['1,234.50', 1234.5], ['3', 3], ['€ 4,5', 4.5], ['-3', -3]]) assert.equal(parseAmount(text), value, text);
  for (const text of ['', 'abc', '1,2,3', '12a']) assert.ok(Number.isNaN(parseAmount(text)), text);
});
test('shops used before come back with their usual category', () => {
  const rows = [['Esselunga', 'Food', '2026-12-01'], ['esselunga ', 'Food', '2026-12-08'], ['Esselunga', 'Health', '2026-12-09'], ['Essence', 'Other', '2026-01-01'], ['La Essenza', 'Books', '2026-01-02']].map(([vendor, category, spent_on]) => ({ vendor, category, spent_on }));
  const vendors = knownVendors(rows);
  assert.deepEqual([vendors[0].vendor, vendors[0].count, vendors[0].category], ['Esselunga', 3, 'Food']);
  assert.deepEqual(suggestVendors(vendors, 'ess').map(item => item.vendor), ['Esselunga', 'Essence', 'La Essenza']);
  assert.deepEqual(suggestVendors(vendors, 'essence'), []); assert.equal(findVendor(vendors, 'ESSENCE').category, 'Other'); assert.deepEqual(suggestVendors(vendors, ' '), []);
});
test('months, totals and the fair comparison with last month', () => {
  assert.deepEqual(monthRange('2026-12'), { start: '2026-12-01', end: '2027-01-01' }); assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.deepEqual(comparisonRange('2026-12', '2026-12-26'), { start: '2026-11-01', end: '2026-11-27', partial: true });
  assert.deepEqual(comparisonRange('2027-03', '2027-03-31'), { start: '2027-02-01', end: '2027-03-01', partial: true });
  assert.deepEqual(comparisonRange('2026-10', '2026-12-26'), { start: '2026-09-01', end: '2026-10-01', partial: false });
  assert.equal(sumExpenses([{ amount: .1 }, { amount: '0.2' }]), .3);
  assert.deepEqual(categoryTotals([{ category: 'A', amount: 1 }, { category: 'B', amount: 5 }, { category: 'A', amount: 2 }]), [{ category: 'B', amount: 5 }, { category: 'A', amount: 3 }]);
});
