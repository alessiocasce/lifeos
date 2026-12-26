import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CalendarDays, MapPin, Repeat, StickyNote, Tag } from 'lucide-react';
import { useLifeOS } from '../context/LifeOSContext';
import { useLocalDay } from '../hooks/useLocalDay';
import { t } from '../i18n';
import { addDays, localTime } from '../utils/date';
import { findVendor, knownVendors, parseAmount, suggestVendors } from '../utils/expenses';
import { amountHint, formatFullDay, formatTimeRange, shortTime } from '../utils/format';
import { categoryLabel, EVENT_CATEGORIES, EVENT_STATUSES, EXPENSE_CATEGORIES, REPEATS, statusLabel } from '../utils/recordLabels';
import { closeSheet, currentSheet, subscribeSheet } from '../utils/recordSheet';
import { showToast } from '../utils/toast';
import { Field, SaveButton, Segments, syncNote } from './Records';
import { SearchSheet } from './SearchSheet';
import { Sheet } from './Sheet';
import { HabitsSheet } from './HabitsSheet';

const NEW_CATEGORY = '\u0000new';

// Mounted once, above every screen: Home, search and shortcuts open the same forms.
export function RecordSheets({ navigate, destinations }) {
  const open = useSyncExternalStore(subscribeSheet, currentSheet, () => null);
  useEffect(() => closeSheet, []);
  if (!open) return null;
  // A sheet that opened another one is already gone; only the current one may clear the store.
  const onClose = () => { if (currentSheet()?.key === open.key) closeSheet(); };
  const { key, ...record } = open;
  const View = { expense: ExpenseSheet, memo: MemoSheet, event: EventSheet, budget: BudgetSheet, habits: HabitsSheet, search: SearchSheet }[open.kind];
  return View ? <View key={key} {...record} onClose={onClose} navigate={navigate} destinations={destinations} /> : null;
}

// What is typed, whether it differs from the start, one save at a time, and its error.
function useSheetForm(initial, save) {
  const start = useRef(initial);
  const [form, setForm] = useState(initial), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const { setUnsavedWork } = useLifeOS();
  const running = useRef(false), alive = useRef(true);
  const dirty = Object.keys(form).some(key => (form[key] ?? '') !== (start.current[key] ?? ''));
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setUnsavedWork('record-sheet', dirty, t('save what you are writing first')); return () => setUnsavedWork('record-sheet', false); }, [dirty, setUnsavedWork]);
  const set = (field, value) => { setForm(previous => ({ ...previous, ...(typeof field === 'object' ? field : { [field]: value }) })); setError(''); };
  const run = async (action, done) => {
    if (running.current) return;
    running.current = true; setBusy(true); setError('');
    try { await action(); if (alive.current) done?.(); }
    catch (failure) { if (alive.current) setError(failure.message || 'Changes could not be saved. Try again.'); }
    finally { running.current = false; if (alive.current) setBusy(false); }
  };
  const submit = done => event => {
    event.preventDefault();
    run(() => save(form), done);
  };
  return { form, set, error, setError, busy, dirty, submit, run };
}
const announce = (saved, message) => { if (!saved?.pending) showToast({ message: t(message) }); };
const problem = message => { throw new Error(message); };
const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(new Date(`${value}T12:00:00Z`).getTime()) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
const newId = () => crypto.randomUUID();

function CategoryField({ value, options, onChange, disabled }) {
  const [typing, setTyping] = useState(false);
  if (typing) return <Field label={t('Category')}><input autoFocus value={value} maxLength={60} disabled={disabled} onChange={event => onChange(event.target.value)} /></Field>;
  return <Field label={t('Category')}><select value={value} disabled={disabled} onChange={event => { if (event.target.value === NEW_CATEGORY) { setTyping(true); onChange(''); } else onChange(event.target.value); }}>
    {[...new Set([...options, value].filter(Boolean))].map(category => <option key={category} value={category}>{categoryLabel(category)}</option>)}
    <option value={NEW_CATEGORY}>{t('New category…')}</option>
  </select></Field>;
}

function ExpenseSheet({ row, draft, onClose }) {
  const { createExpense, updateExpense, deleteExpense, expenses, monthlyExpenses } = useLifeOS();
  const today = useLocalDay(), amount = useRef(null), id = useRef(row?.id || newId());
  const history = useMemo(() => [...new Map([...expenses, ...monthlyExpenses].map(item => [item.id, item])).values()], [expenses, monthlyExpenses]);
  const vendors = useMemo(() => knownVendors(history), [history]);
  const categories = useMemo(() => [...EXPENSE_CATEGORIES, ...new Set(history.map(item => item.category).filter(category => category && !EXPENSE_CATEGORIES.includes(category)))], [history]);
  const chosen = useRef(Boolean(row || draft?.category)), [picked, setPicked] = useState('');
  const { form, set, error, busy, dirty, submit } = useSheetForm({
    vendor: row?.vendor ?? draft?.vendor ?? '', amount: row ? String(row.amount).replace('.', ',') : String(draft?.amount ?? '').replace('.', ','), category: row?.category ?? draft?.category ?? 'Food',
    spent_on: row?.spent_on ?? (draft?.spent_on === today ? '' : draft?.spent_on) ?? '', notes: row?.notes ?? '',
  }, async values => {
    const payload = { vendor: values.vendor.trim(), amount: parseAmount(values.amount), category: values.category.trim(), spent_on: values.spent_on || today, notes: values.notes.trim() };
    if (!(payload.amount > 0)) problem('Amount must be greater than zero.');
    if (!payload.vendor) problem('Say what it was for.');
    if (!payload.category) problem('Category is required.');
    if (!validDay(payload.spent_on)) problem('Expense date is invalid.');
    announce(row ? await updateExpense(row.id, payload) : await createExpense({ ...payload, id: id.current }), row ? 'Expense updated' : 'Expense saved');
  });
  const suggestions = picked === form.vendor ? [] : suggestVendors(vendors, form.vendor);
  const setVendor = value => {
    const known = findVendor(vendors, value);
    set({ vendor: value, ...(known && !chosen.current ? { category: known.category } : {}) });
  };
  return <Sheet title={row ? t('Edit expense') : t('New expense')} onClose={onClose} busy={busy} dirty={dirty} initialFocus={row || draft?.amount ? undefined : amount}>{({ close, done }) =>
    <form className="sheet-form" noValidate aria-label={row ? t('Edit expense') : t('New expense')} onSubmit={submit(done)}>
      <fieldset disabled={busy}>
        <Field label={t('Amount')} className="is-amount"><input ref={amount} inputMode="decimal" autoComplete="off" placeholder={amountHint()} value={form.amount} onChange={event => set('amount', event.target.value)} /></Field>
        <Field label={t('Where or what')}><input autoComplete="off" maxLength={200} value={form.vendor} onChange={event => setVendor(event.target.value)} /></Field>
        {suggestions.length ? <div className="form-suggestions" role="group" aria-label={t('Used before')}>{suggestions.map(entry => <button key={entry.key} type="button"
          onClick={() => { setPicked(entry.vendor); set({ vendor: entry.vendor, category: entry.category }); }}><span>{entry.vendor}</span><small>{categoryLabel(entry.category)}</small></button>)}</div> : null}
        <div className="form-pair">
          <CategoryField value={form.category} options={categories} onChange={value => { chosen.current = true; set('category', value); }} />
          <Field label={t('Date')}><input type="date" value={form.spent_on || today} onChange={event => set('spent_on', event.target.value)} /></Field>
        </div>
        <Field label={t('Notes')}><textarea rows={2} maxLength={2000} value={form.notes} onChange={event => set('notes', event.target.value)} /></Field>
      </fieldset>
      {error || row?.sync_error ? <p role="alert" className="sheet-error">{t(error || row.sync_error)}</p> : null}
      <div className="sheet-actions">
        <SaveButton busy={busy} busyLabel={t('Saving...')}>{row ? t('Save changes') : t('Save expense')}</SaveButton>
        {row ? <button type="button" className="quiet-button is-danger" disabled={busy} onClick={() => { deleteExpense(row.id); close(); }}>{t('Delete expense')}</button> : null}
      </div>
    </form>}</Sheet>;
}

function MemoSheet({ id: openId, row: given, draft, onClose }) {
  const { createMemo, updateMemo, deleteMemo, memos } = useLifeOS();
  const today = useLocalDay(), id = useRef(newId()), title = useRef(null), [row] = useState(() => memos.find(memo => memo.id === (openId || given?.id)) || given || null);
  const { form, set, error, busy, dirty, submit, run } = useSheetForm({
    title: row?.title ?? draft?.title ?? '', memo_date: row?.memo_date ?? draft?.memo_date ?? '', memo_time: shortTime(row?.memo_time ?? draft?.memo_time), notes: row?.notes ?? '',
  }, async values => {
    const payload = { title: values.title.trim(), memo_date: values.memo_date || (values.memo_time ? today : null), memo_time: values.memo_time || null, notes: values.notes.trim() || null };
    if (!payload.title) problem('Write what to remember.');
    announce(row ? await updateMemo(row.id, payload) : await createMemo({ ...payload, status: 'open', id: id.current }), row ? 'Memo updated' : 'Memo saved');
  });
  const inAnHour = () => { const due = new Date(Date.now() + 3600000), time = localTime(due); set({ memo_date: time < localTime() ? addDays(today, 1) : today, memo_time: time }); };
  const closed = row && row.status !== 'open';
  return <Sheet title={row ? t('Edit memo') : t('New memo')} onClose={onClose} busy={busy} dirty={dirty} initialFocus={row || draft?.title ? undefined : title}>{({ close, done }) =>
    <form className="sheet-form" noValidate aria-label={row ? t('Edit memo') : t('New memo')} onSubmit={submit(done)}>
      <fieldset disabled={busy}>
        <Field label={t('Remember')}><input ref={title} autoComplete="off" maxLength={300} value={form.title} onChange={event => set('title', event.target.value)} /></Field>
        <div className="record-segments" role="group" aria-label={t('When')}>
          <button type="button" onClick={inAnHour}>{t('In an hour')}</button>
          <button type="button" onClick={() => set({ memo_date: today, memo_time: '20:30' })}>{t('This evening')}</button>
          <button type="button" onClick={() => set({ memo_date: addDays(today, 1) })}>{t('Tomorrow')}</button>
        </div>
        <div className="form-pair">
          <Field label={t('Date')}><input type="date" value={form.memo_date} onChange={event => set('memo_date', event.target.value)} /></Field>
          <Field label={t('time.clock')}><input type="time" value={form.memo_time} onChange={event => set('memo_time', event.target.value)} /></Field>
        </div>
        {form.memo_date || form.memo_time ? <button type="button" className="text-button" onClick={() => set({ memo_date: '', memo_time: '' })}>{t('Remove date and time')}</button> : null}
        <Field label={t('Notes')}><textarea rows={2} maxLength={4000} value={form.notes} onChange={event => set('notes', event.target.value)} /></Field>
      </fieldset>
      {error || row?.sync_error ? <p role="alert" className="sheet-error">{t(error || row.sync_error)}</p> : null}
      <div className="sheet-actions">
        <SaveButton busy={busy} busyLabel={t('Saving...')}>{row ? t('Save changes') : t('Save memo')}</SaveButton>
        {row ? <div className="sheet-actions-pair">
          <button type="button" className="quiet-button" disabled={busy} onClick={() => run(() => updateMemo(row.id, { status: closed ? 'open' : 'dismissed' }), done)}>{closed ? t('Reopen') : t('Dismiss')}</button>
          <button type="button" className="quiet-button is-danger" disabled={busy} onClick={() => { deleteMemo(row.id); close(); }}>{t('Delete memo')}</button>
        </div> : null}
      </div>
    </form>}</Sheet>;
}

function EventSheet({ id: openId, row: given, draft, onClose }) {
  const { createCalendarEvent, updateCalendarEvent, deleteCalendarEvent, calendarEvents } = useLifeOS();
  const today = useLocalDay(), id = useRef(newId()), title = useRef(null), last = useRef(given);
  // The open event follows the calendar, so a changed status shows at once.
  const row = calendarEvents.find(event => event.id === (openId || given?.id)) || last.current || null;
  last.current = row;
  const [editing, setEditing] = useState(!row), [removing, setRemoving] = useState(false);
  const { form, set, error, busy, dirty, submit, run } = useSheetForm({
    title: row?.title ?? draft?.title ?? '', event_date: row?.event_date ?? draft?.event_date ?? today, start_time: shortTime(row?.start_time ?? draft?.start_time), end_time: shortTime(row?.end_time ?? draft?.end_time),
    category: row?.category ?? 'Personal', location: row?.location ?? '', notes: row?.notes ?? '', repeat: '', repeat_until: '', scope: 'one',
  }, async values => {
    const payload = { title: values.title.trim(), event_date: values.event_date, start_time: values.start_time, end_time: values.end_time, category: values.category, location: values.location, notes: values.notes };
    if (!payload.title) problem('Event title is required.');
    if (!validDay(payload.event_date)) problem('Choose a date.');
    if (payload.end_time && !payload.start_time) problem('Add a start time first.');
    if (payload.end_time && payload.end_time <= payload.start_time) problem('End time must be after start time.');
    if (values.repeat && values.repeat_until && values.repeat_until <= payload.event_date) problem('The last date must come after the first.');
    const repeat = values.repeat ? { repeat: values.repeat, repeat_until: values.repeat_until || null } : {};
    announce(row ? await updateCalendarEvent(row.id, { ...payload, ...repeat }, { following: values.scope === 'following' }) : await createCalendarEvent({ ...payload, ...repeat, status: 'planned', id: id.current }), row ? 'Event updated' : 'Event saved');
  });
  const following = form.scope === 'following';
  const heading = !editing ? row.title : row ? t('Edit event') : t('New event');
  return <Sheet title={heading} onClose={onClose} busy={busy} dirty={editing && dirty} initialFocus={row || draft?.title ? undefined : title}>{({ close, done }) => !editing ? <div className="sheet-form">
    <div className="record-facts">
      <p><CalendarDays size={18} /><span>{formatFullDay(row.event_date)}{'\n'}{formatTimeRange(row.start_time, row.end_time)}</span></p>
      {row.series_id ? <p><Repeat size={18} /><span>{t('This event repeats')}</span></p> : null}
      {row.location ? <p><MapPin size={18} /><span>{row.location}</span></p> : null}
      {row.category ? <p><Tag size={18} /><span>{categoryLabel(row.category)}</span></p> : null}
      {row.notes ? <p><StickyNote size={18} /><span>{row.notes}</span></p> : null}
      {syncNote(row) ? <p className="record-note"><span>{syncNote(row)}</span></p> : null}
    </div>
    <Segments label={t('Status')} value={row.status || 'planned'} disabled={busy} options={EVENT_STATUSES.map(status => [status, statusLabel(status)])}
      onChange={status => run(() => updateCalendarEvent(row.id, { status }))} />
    {error ? <p role="alert" className="sheet-error">{t(error)}</p> : null}
    {removing ? <div className="sheet-actions" role="group" aria-label={t('Delete a repeating event')}>
      <button type="button" className="quiet-button is-danger" onClick={() => { deleteCalendarEvent(row.id); close(); }}>{t('Delete only this one')}</button>
      <button type="button" className="quiet-button is-danger" onClick={() => { deleteCalendarEvent(row.id, { following: true }); close(); }}>{t('Delete this and all later ones')}</button>
    </div> : <div className="sheet-actions sheet-actions-pair">
      <button type="button" className="quiet-button" disabled={busy} onClick={() => setEditing(true)}>{t('Edit event')}</button>
      <button type="button" className="quiet-button is-danger" disabled={busy} onClick={() => { if (row.series_id) setRemoving(true); else { deleteCalendarEvent(row.id); close(); } }}>{t('Delete event')}</button>
    </div>}
  </div> : <form className="sheet-form" noValidate aria-label={heading} onSubmit={submit(done)}>
    <fieldset disabled={busy}>
      <Field label={t('Title')}><input ref={title} autoComplete="off" maxLength={300} value={form.title} onChange={event => set('title', event.target.value)} /></Field>
      {row?.series_id ? <Field label={t('Change')}><select value={form.scope} onChange={event => set('scope', event.target.value)}>
        <option value="one">{t('Only this event')}</option><option value="following">{t('This and all later ones')}</option></select></Field> : null}
      <Field label={t('Date')} hint={following ? t('Each event keeps its own date.') : undefined}><input type="date" disabled={following} value={form.event_date} onChange={event => set('event_date', event.target.value)} /></Field>
      <div className="form-pair">
        <Field label={t('Start')}><input type="time" value={form.start_time} onChange={event => set('start_time', event.target.value)} /></Field>
        <Field label={t('End')}><input type="time" value={form.end_time} onChange={event => set('end_time', event.target.value)} /></Field>
      </div>
      {!row?.series_id ? <div className={form.repeat ? 'form-pair' : undefined}>
        <Field label={t('Repeat')}><select value={form.repeat} onChange={event => set('repeat', event.target.value)}><option value="">{t('Never')}</option>{Object.entries(REPEATS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></Field>
        {form.repeat ? <Field label={t('Until (optional)')}><input type="date" min={form.event_date} value={form.repeat_until} onChange={event => set('repeat_until', event.target.value)} /></Field> : null}
      </div> : null}
      <CategoryField value={form.category} options={EVENT_CATEGORIES} onChange={value => set('category', value)} />
      <Field label={t('Location')}><input autoComplete="off" maxLength={300} value={form.location} onChange={event => set('location', event.target.value)} /></Field>
      <Field label={t('Notes')}><textarea rows={2} maxLength={4000} value={form.notes} onChange={event => set('notes', event.target.value)} /></Field>
    </fieldset>
    {error ? <p role="alert" className="sheet-error">{t(error)}</p> : null}
    <div className="sheet-actions"><SaveButton busy={busy} busyLabel={t('Saving...')}>{row ? t('Save changes') : t('Save event')}</SaveButton></div>
  </form>}</Sheet>;
}

function BudgetSheet({ onClose }) {
  const { personal, savePersonal } = useLifeOS(), input = useRef(null), current = personal.monthly_budget;
  const { form, set, error, busy, dirty, submit, run } = useSheetForm({ amount: current ? String(current).replace('.', ',') : '' }, async values => {
    const amount = parseAmount(values.amount);
    if (!(amount > 0) || amount > 9999999) problem('Amount must be greater than zero.');
    await savePersonal({ monthly_budget: amount });
  });
  return <Sheet title={t('Monthly budget')} onClose={onClose} busy={busy} dirty={dirty} initialFocus={input}>{({ done }) => <form className="sheet-form" noValidate aria-label={t('Monthly budget')} onSubmit={submit(done)}>
    <Field label={t('Amount')} className="is-amount" hint={t('Finances shows how much is left this month. It never blocks an expense.')}><input ref={input} inputMode="decimal" autoComplete="off" placeholder={amountHint()} disabled={busy} value={form.amount} onChange={event => set('amount', event.target.value)} /></Field>
    {error ? <p role="alert" className="sheet-error">{t(error)}</p> : null}
    <div className="sheet-actions"><SaveButton busy={busy} busyLabel={t('Saving...')}>{t('Save budget')}</SaveButton>
      {current ? <button type="button" className="quiet-button is-danger" disabled={busy} onClick={() => run(() => savePersonal({ monthly_budget: null }), done)}>{t('Remove budget')}</button> : null}</div>
  </form>}</Sheet>;
}
