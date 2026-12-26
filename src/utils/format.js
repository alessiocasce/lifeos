import { getLocale, t } from '../i18n/index.js';
import { addDays, localDate } from './date.js';

// One way to write money, dates and times on every screen.
export function formatMoney(value, { cents = true, sign = false } = {}) {
  const amount = Number(value) || 0;
  const digits = cents || !Number.isInteger(amount) ? 2 : 0;
  // Italian leaves four-digit numbers ungrouped by default; money reads better grouped.
  return new Intl.NumberFormat(getLocale(), { style: 'currency', currency: 'EUR', minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: 'always', signDisplay: sign ? 'exceptZero' : 'auto' }).format(amount);
}

// What an empty amount field shows.
export const amountHint = () => (0).toLocaleString(getLocale(), { minimumFractionDigits: 2 });

export function formatNumber(value, digits = 2) {
  return (Number(value) || 0).toLocaleString(getLocale(), { maximumFractionDigits: digits });
}

const noon = value => new Date(`${value}T12:00:00Z`);
const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && Number.isFinite(noon(value).getTime());
const write = (value, options) => new Intl.DateTimeFormat(getLocale(), { timeZone: 'UTC', ...options }).format(noon(value));
const capital = text => text.charAt(0).toLocaleUpperCase(getLocale()) + text.slice(1);

// "Today", "Tomorrow", "Yesterday", otherwise "Mon 28 Dec", with the year only when it differs.
export function formatDay(value, { today = localDate(), relative = true, weekday = 'short', month = 'short', inline = false } = {}) {
  // Inside a sentence: Italian writes days and months in lower case, English keeps their capitals.
  const place = text => inline && getLocale().startsWith('it') ? text.toLocaleLowerCase('it') : capital(text), word = key => inline ? t(key).toLocaleLowerCase(getLocale()) : t(key);
  if (!isDay(value)) return '';
  if (relative) {
    if (value === today) return word('Today');
    if (value === addDays(today, 1)) return word('Tomorrow');
    if (value === addDays(today, -1)) return word('Yesterday');
  }
  return place(write(value, { ...(weekday ? { weekday } : {}), day: 'numeric', month, ...(value.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) }));
}

export const formatFullDay = value => isDay(value) ? capital(write(value, { weekday: 'long', day: 'numeric', month: 'long' })) : '';
export const formatMonth = value => capital(write(`${String(value).slice(0, 7)}-01`, { month: 'long', year: 'numeric' }));
export const formatWeekday = (value, weekday = 'short') => write(value, { weekday });

export const shortTime = value => String(value || '').slice(0, 5);
export function formatTimeRange(start, end) {
  if (!start) return end ? t('Until {time}', { time: shortTime(end) }) : t('All day');
  return end ? `${shortTime(start)}–${shortTime(end)}` : shortTime(start);
}

export function formatDuration(minutes) {
  const total = Math.round(Number(minutes) || 0), hours = Math.floor(total / 60), rest = total % 60;
  return hours ? rest ? `${hours} h ${rest} min` : `${hours} h` : `${rest} min`;
}

// "Tomorrow, 18:30" or nothing for a memo without a date.
export const memoWhen = (memo, today) => [memo.memo_date ? formatDay(memo.memo_date, { today }) : '', shortTime(memo.memo_time)].filter(Boolean).join(', ');
