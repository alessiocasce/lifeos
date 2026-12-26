import { Bell, CalendarDays, Dumbbell, Landmark, Search, Target } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLifeOS } from '../context/LifeOSContext';
import { useLocalDay } from '../hooks/useLocalDay';
import { t } from '../i18n';
import { searchApi } from '../services/lifeosApi';
import { knownVendors } from '../utils/expenses';
import { formatDay, formatMoney, formatTimeRange, shortTime } from '../utils/format';
import { quickAddDrafts } from '../utils/quickAdd';
import { openSheet } from '../utils/recordSheet';
import { RecordRow } from './Records';
import { Sheet } from './Sheet';

const plain = text => String(text || '').toLocaleLowerCase('it').normalize('NFD').replace(/\p{M}/gu, '');
const icons = { event: CalendarDays, memo: Bell, expense: Landmark, project: Target, workout: Dumbbell };
const addLabels = { event: 'Add event', memo: 'Add memo', expense: 'Add expense' };

export function SearchSheet({ onClose, navigate, destinations }) {
  const { calendarEvents, memos, expenses, monthlyExpenses, projects, workoutSessions } = useLifeOS();
  const today = useLocalDay(), input = useRef(null), [text, setText] = useState(''), [remote, setRemote] = useState({ text: '', rows: null, failed: false });
  const wanted = plain(text.trim());
  useEffect(() => {
    if (wanted.length < 2) return undefined;
    let active = true;
    const timer = setTimeout(() => searchApi.find(text.trim()).then(rows => { if (active) setRemote({ text: wanted, rows, failed: false }); }, () => { if (active) setRemote({ text: wanted, rows: null, failed: true }); }), 250);
    return () => { active = false; clearTimeout(timer); };
  }, [text]);
  const money = useMemo(() => [...new Map([...expenses, ...monthlyExpenses].map(row => [row.id, row])).values()], [expenses, monthlyExpenses]);
  const results = useMemo(() => {
    if (wanted.length < 2) return [];
    const far = remote.text === wanted && remote.rows || { events: [], memos: [], expenses: [] };
    const join = (local, found, field) => [...new Map([...found, ...local].map(row => [row.id, row])).values()].filter(row => plain(row[field]).includes(wanted));
    // The nearest dates first: what is coming, then what has passed.
    const near = field => (a, b) => Number((a[field] || '') < today) - Number((b[field] || '') < today) || ((a[field] || '') < today ? (b[field] || '').localeCompare(a[field] || '') : (a[field] || '').localeCompare(b[field] || ''));
    const series = new Set();
    const events = join(calendarEvents, far.events, 'title').sort(near('event_date')).filter(row => !row.series_id || !series.has(row.series_id) && series.add(row.series_id));
    return [
      ...events.slice(0, 5).map(row => ({ kind: 'event', id: row.id, title: row.title, detail: `${formatDay(row.event_date, { today })}, ${formatTimeRange(row.start_time, row.end_time)}`, open: () => openSheet('event', { id: row.id, row }) })),
      ...join(memos, far.memos, 'title').sort((a, b) => Number(a.status !== 'open') - Number(b.status !== 'open')).slice(0, 5).map(row => ({ kind: 'memo', id: row.id, title: row.title, detail: [row.memo_date ? formatDay(row.memo_date, { today }) : t('No date'), shortTime(row.memo_time)].filter(Boolean).join(', '), done: row.status !== 'open', open: () => openSheet('memo', { id: row.id, row }) })),
      ...join(money, far.expenses, 'vendor').sort((a, b) => b.spent_on.localeCompare(a.spent_on)).slice(0, 5).map(row => ({ kind: 'expense', id: row.id, title: row.vendor, detail: formatDay(row.spent_on, { today }), side: formatMoney(row.amount), open: () => openSheet('expense', { row }) })),
      ...projects.filter(row => plain(row.name).includes(wanted)).slice(0, 3).map(row => ({ kind: 'project', id: row.id, title: row.name, detail: t('Projects'), go: 'projects' })),
      ...workoutSessions.filter(row => plain(row.name).includes(wanted)).slice(0, 3).map(row => ({ kind: 'workout', id: row.id, title: row.name, detail: formatDay(row.performed_on, { today }), go: 'workout' })),
    ];
  }, [wanted, remote, calendarEvents, memos, money, projects, workoutSessions, today]);
  const screens = wanted ? Object.entries(destinations).filter(([, item]) => plain(t(item.label)).startsWith(wanted)).slice(0, 2) : [];
  const drafts = useMemo(() => quickAddDrafts(text, { today, vendors: knownVendors(money) }), [text, today, money]);
  // A price, a date or a time says "write this down"; plain words more often mean "find it".
  const adding = drafts.length > 1 || drafts[0]?.draft.memo_date;
  const adds = drafts.map(({ kind, draft }) => ({ key: `add-${kind}`, kind, title: draft.title || draft.vendor, label: t(addLabels[kind]),
    detail: kind === 'expense' ? `${t(addLabels[kind])}, ${formatDay(draft.spent_on, { today, inline: true })}` : kind === 'event' ? `${t(addLabels[kind])}, ${[formatDay(draft.event_date, { today, inline: true }), draft.start_time].filter(Boolean).join(' ')}` : [t(addLabels[kind]), draft.memo_date ? formatDay(draft.memo_date, { today, inline: true }) : ''].filter(Boolean).join(', '),
    side: kind === 'expense' ? formatMoney(Number(draft.amount)) : '', open: () => openSheet(kind, { draft }) }));
  const found = results.map(row => ({ ...row, key: `${row.kind}-${row.id}` }));
  const places = screens.map(([id, item]) => ({ key: `screen-${id}`, title: t(item.label), detail: t('Open'), icon: item.icon, go: id }));
  const list = adding ? [...adds, ...places, ...found] : [...places, ...found, ...adds];
  const choose = (row, close) => close(() => { if (row.go) navigate(row.go); else row.open(); });
  return <Sheet title={t('Search or add')} onClose={onClose} initialFocus={input} className="search-sheet">{({ close }) => <>
    <form role="search" className="search-field" onSubmit={event => { event.preventDefault(); if (list[0]) choose(list[0], close); }}>
      <Search size={18} aria-hidden="true" /><input ref={input} type="search" enterKeyHint="go" autoComplete="off" autoCapitalize="none" aria-label={t('Search or add')} placeholder={t('Search, or write “12,50 coffee”')} value={text} onChange={event => setText(event.target.value)} />
    </form>
    {list.length ? <div className="record-list">{list.map(row => { const Icon = row.icon || icons[row.kind]; return <RecordRow key={row.key} title={row.title} detail={row.detail} side={row.side} done={row.done} lead={<span className="search-icon"><Icon size={19} /></span>} onOpen={() => choose(row, close)} />; })}</div>
      : wanted.length > 1 && remote.text === wanted ? <p className="record-quiet">{t('Nothing found.')}</p>
      : <p className="record-quiet">{t('Find events, memos, expenses, projects and workouts. Or write a line such as “tomorrow 18:30 dentist” to add it.')}</p>}
    {remote.failed && remote.text === wanted ? <p role="status" className="record-quiet">{t('Older records could not be searched. Showing what is on this device.')}</p> : null}
  </>}</Sheet>;
}
