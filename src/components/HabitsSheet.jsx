import { ArrowUp, Plus, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useLifeOS } from '../context/LifeOSContext';
import { t } from '../i18n';
import { chosenHabits, HEALTH_HABITS } from '../utils/habits';
import { Field } from './Records';
import { Sheet } from './Sheet';

// Every change is saved at once. Removing a habit only hides it: past days keep what was logged.
export function HabitsSheet({ onClose }) {
  const { personal, savePersonal } = useLifeOS();
  const habits = chosenHabits(personal.habits), [name, setName] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const running = useRef(false);
  const save = async next => {
    if (running.current) return false;
    running.current = true; setBusy(true); setError('');
    try { await savePersonal({ habits: next.map(habit => habit.own ? { id: habit.id, name: habit.label } : { id: habit.id }) }); return true; }
    catch (failure) { setError(failure.message || 'Changes could not be saved. Try again.'); return false; }
    finally { running.current = false; setBusy(false); }
  };
  const label = habit => habit.own ? habit.label : t(habit.label);
  const add = async event => {
    event.preventDefault();
    const text = name.trim();
    if (!text) return;
    if (habits.some(habit => label(habit).toLocaleLowerCase() === text.toLocaleLowerCase())) { setError('This habit is already in your list.'); return; }
    if (habits.length >= 20) { setError('You can follow up to 20 habits.'); return; }
    // Typing one of the original three brings back that one, with its history and Companion support.
    const original = HEALTH_HABITS.find(habit => [habit.label, t(habit.label)].some(value => value.toLocaleLowerCase() === text.toLocaleLowerCase()));
    if (await save([...habits, original || { id: `h_${crypto.randomUUID().slice(0, 8)}`, label: text, own: true }])) setName('');
  };
  return <Sheet title={t('Your habits')} onClose={onClose} busy={busy} dirty={Boolean(name.trim())}>
    <div className="sheet-form">
      {habits.length ? <ul className="record-list habit-editor">{habits.map((habit, index) => <li key={habit.id} className="record-row"><span>{label(habit)}</span>
        <button type="button" className="round-button" disabled={busy || !index} aria-label={t('Move {name} up', { name: label(habit) })} onClick={() => save(habits.map((item, at) => at === index - 1 ? habit : at === index ? habits[index - 1] : item))}><ArrowUp size={18} /></button>
        <button type="button" className="round-button" disabled={busy} aria-label={t('Remove {name}', { name: label(habit) })} onClick={() => save(habits.filter(item => item !== habit))}><X size={18} /></button></li>)}</ul> : <p className="record-quiet">{t('No habits yet. Add the first one below.')}</p>}
      <form className="habit-add" onSubmit={add}>
        <Field label={t('New habit')}><input autoComplete="off" maxLength={40} disabled={busy} value={name} onChange={event => { setName(event.target.value); setError(''); }} /></Field>
        <button type="submit" className="primary-button" disabled={busy || !name.trim()}><Plus size={18} />{t('Add')}</button>
      </form>
      {error ? <p role="alert" className="sheet-error">{t(error)}</p> : null}
      <p className="record-quiet">{t('Removing a habit hides it. What you logged on past days stays.')}</p>
    </div>
  </Sheet>;
}
