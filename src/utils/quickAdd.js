import { addDays, localDate } from './date.js';
import { parseAmount } from './expenses.js';

// "12,50 caffè" and "domani 18:30 dentista" become a filled form. Nothing is saved from here:
// the member always sees the form and presses Save.
const plain = text => text.toLocaleLowerCase('it').normalize('NFD').replace(/\p{M}/gu, '');
const WEEKDAYS = [['domenica', 'sunday'], ['lunedi', 'monday'], ['martedi', 'tuesday'], ['mercoledi', 'wednesday'], ['giovedi', 'thursday'], ['venerdi', 'friday'], ['sabato', 'saturday']];
const MONTHS = [['gennaio', 'january', 'gen', 'jan'], ['febbraio', 'february', 'feb'], ['marzo', 'march', 'mar'], ['aprile', 'april', 'apr'], ['maggio', 'may', 'mag'], ['giugno', 'june', 'giu', 'jun'],
  ['luglio', 'july', 'lug', 'jul'], ['agosto', 'august', 'ago', 'aug'], ['settembre', 'september', 'set', 'sep'], ['ottobre', 'october', 'ott', 'oct'], ['novembre', 'november', 'nov'], ['dicembre', 'december', 'dic', 'dec']];
const RELATIVE = { oggi: 0, today: 0, stasera: 0, tonight: 0, domani: 1, tomorrow: 1, dopodomani: 2, ieri: -1, yesterday: -1 };
const JOINERS = new Set(['alle', 'ore', 'at', 'il', 'on', 'per', 'for', 'dalle', 'from', 'euro', 'eur', 'di', 'da', '-', '€', 'to']);

const pad = value => String(value).padStart(2, '0');
const clock = (hours, minutes = 0) => hours < 24 && minutes < 60 ? `${pad(hours)}:${pad(minutes)}` : null;
const realDay = (year, month, day) => {
  const value = `${year}-${pad(month)}-${pad(day)}`, date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null;
};
// A date without a year means the next time it comes round.
const nextDay = (month, day, today) => {
  const year = Number(today.slice(0, 4)), found = realDay(year, month, day);
  return found && found < today ? realDay(year + 1, month, day) || found : found;
};

export function parseQuickAdd(input, { today = localDate() } = {}) {
  const words = String(input || '').trim().split(/\s+/).filter(Boolean), keys = words.map(plain), used = new Set();
  let date = null, start = null, end = null, amount = null, explicit = false;
  const take = (...indexes) => indexes.forEach(index => used.add(index));

  keys.forEach((key, index) => {
    if (used.has(index)) return;
    let match;
    if (!date && Object.hasOwn(RELATIVE, key)) { date = addDays(today, RELATIVE[key]); take(index); return; }
    const weekday = key.length > 2 ? WEEKDAYS.findIndex(names => names.includes(key)) : -1;
    if (!date && weekday >= 0) {
      const ahead = (weekday - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7 || 7;
      date = addDays(today, ahead); take(index); return;
    }
    if (!date && (match = key.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/))) {
      const [, day, month, year] = match, found = year ? realDay(year.length === 2 ? `20${year}` : year, Number(month), Number(day)) : nextDay(Number(month), Number(day), today);
      if (found) { date = found; take(index); return; }
    }
    if (!date && /^\d{1,2}$/.test(key) && keys[index + 1]) {
      const month = MONTHS.findIndex(names => names.includes(keys[index + 1])) + 1, found = month && nextDay(month, Number(key), today);
      if (found) { date = found; take(index, index + 1); return; }
    }
    if (!start && (match = key.match(/^(\d{1,2}):(\d{2})(?:-(\d{1,2}):(\d{2}))?$/))) {
      const from = clock(Number(match[1]), Number(match[2]));
      if (from) { start = from; if (match[3]) end = clock(Number(match[3]), Number(match[4])); take(index); return; }
    }
    if (start && !end && ['alle', 'to', '-'].includes(keys[index - 1]) && (match = key.match(/^(\d{1,2})(?:[:.](\d{2}))?$/))) {
      const until = clock(Number(match[1]), Number(match[2] || 0));
      if (until && until > start) { end = until; take(index); return; }
    }
    if (!start && ['alle', 'ore', 'at', 'dalle', 'from'].includes(keys[index - 1]) && (match = key.match(/^(\d{1,2})(?:[:.](\d{2}))?$/))) {
      const from = clock(Number(match[1]), Number(match[2] || 0));
      if (from) { start = from; take(index); return; }
    }
    if (amount !== null) return;
    const euro = /€/.test(key) || ['euro', 'eur', '€'].includes(keys[index + 1]) || keys[index - 1] === '€';
    const number = /^€?[\d.,]+€?$/.test(key) && /\d/.test(key) ? parseAmount(key) : NaN;
    if (!(number > 0)) return;
    const decimals = /[.,]\d{1,2}€?$/.test(key), edge = index === 0 || index === keys.length - 1;
    if (euro || decimals || edge) { amount = number; explicit = euro || decimals; take(index); }
  });
  if (keys.includes('stasera') || keys.includes('tonight')) start ||= '20:30';

  const left = words.map((word, index) => ({ word, index, key: keys[index] })).filter(({ index }) => !used.has(index));
  // Drop the small words that only introduced something already understood.
  const kept = left.filter(({ key, index }) => !(JOINERS.has(key) && (used.has(index + 1) || used.has(index - 1))));
  const text = kept.map(({ word }) => word).join(' ').trim();
  const title = text ? text.charAt(0).toLocaleUpperCase('it') + text.slice(1) : '';
  return { title, date, start, end, amount, explicit };
}

// The forms worth offering for what was typed, most likely first.
export function quickAddDrafts(input, { today = localDate(), vendors = [] } = {}) {
  const { title, date, start, end, amount, explicit } = parseQuickAdd(input, { today });
  if (title.length < 2) return [];
  const drafts = [];
  const event = { kind: 'event', draft: { title, event_date: date || today, start_time: start || '', end_time: end || '' } };
  if (start) drafts.push(event);
  if (amount !== null && (explicit || !start)) {
    const known = vendors.find(entry => entry.key === plain(title));
    drafts.push({ kind: 'expense', draft: { vendor: known?.vendor || title, amount: String(amount), spent_on: date && date <= today ? date : today, ...(known ? { category: known.category } : {}) } });
  }
  if (date && !start && date >= today) drafts.push(event);
  // With a number that may not be a price, the memo keeps the words exactly as typed.
  const memo = { kind: 'memo', draft: { title: amount !== null ? String(input).trim() : title, memo_date: date && date >= today ? date : '', memo_time: start || '' } };
  if (date && !start && amount === null) drafts.unshift(memo); else drafts.push(memo);
  return drafts;
}
