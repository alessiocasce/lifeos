import { addDays } from './date.js';

export function monthRange(month) {
  const [year, number] = month.split('-').map(Number);
  return { start: `${month}-01`, end: new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10) };
}
export function shiftMonth(month, by) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + by, 1)).toISOString().slice(0, 7);
}
export const sumExpenses = rows => Math.round(rows.reduce((sum, row) => sum + Math.abs(Number(row.amount) || 0), 0) * 100) / 100;

export function categoryTotals(rows) {
  const totals = new Map();
  for (const row of rows) totals.set(row.category || 'Other', (totals.get(row.category || 'Other') || 0) + Math.abs(Number(row.amount) || 0));
  return [...totals].map(([category, amount]) => ({ category, amount: Math.round(amount * 100) / 100 })).sort((a, b) => b.amount - a.amount);
}

// The part of last month to compare with: up to the same day while the month is running,
// all of it once the month is over. A 31st is compared with the last day last month had.
export function comparisonRange(month, today) {
  const previous = shiftMonth(month, -1), { start, end } = monthRange(previous);
  if (month !== today.slice(0, 7)) return { start, end, partial: false };
  const same = addDays(`${previous}-01`, Number(today.slice(8, 10)));
  return { start, end: same < end ? same : end, partial: true };
}

const plain = text => String(text || '').trim().toLocaleLowerCase('it').normalize('NFD').replace(/\p{M}/gu, '');

// Shops used before, most used first, each with the category it is usually filed under.
export function knownVendors(expenses) {
  const vendors = new Map();
  for (const row of expenses) {
    const key = plain(row.vendor);
    if (!key) continue;
    const entry = vendors.get(key) || { key, vendor: row.vendor.trim(), count: 0, latest: '', categories: new Map() };
    entry.count += 1;
    if (row.spent_on >= entry.latest) { entry.latest = row.spent_on; entry.vendor = row.vendor.trim(); }
    entry.categories.set(row.category, (entry.categories.get(row.category) || 0) + 1);
    vendors.set(key, entry);
  }
  return [...vendors.values()].map(({ categories, ...entry }) => ({ ...entry, category: [...categories].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => b.count - a.count || b.latest.localeCompare(a.latest));
}
export function suggestVendors(vendors, text, limit = 4) {
  const wanted = plain(text);
  if (!wanted) return [];
  const starts = vendors.filter(entry => entry.key.startsWith(wanted)), inside = vendors.filter(entry => !entry.key.startsWith(wanted) && entry.key.includes(wanted));
  return [...starts, ...inside].filter(entry => entry.key !== wanted).slice(0, limit);
}
export const findVendor = (vendors, text) => vendors.find(entry => entry.key === plain(text)) || null;

export function parseAmount(value) {
  const text = String(value ?? '').replace(/[\s€]/g, '');
  // "1.234,50" and "1,234.50": the last separator is the decimal one when both appear.
  const decimal = Math.max(text.lastIndexOf(','), text.lastIndexOf('.'));
  const normal = text.includes(',') && text.includes('.') ? text.slice(0, decimal).replace(/[.,]/g, '') + '.' + text.slice(decimal + 1) : text.replace(',', '.');
  return /^-?\d*\.?\d+$/.test(normal) ? Math.round(Number(normal) * 100) / 100 : NaN;
}
