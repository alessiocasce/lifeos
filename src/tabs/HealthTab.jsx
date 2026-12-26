import { Minus, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { HealthRoutineState } from '../components/HealthRoutineState';
import { Failed, Field, RecordRow, Stepper } from '../components/Records';
import { useLifeOS } from '../context/LifeOSContext';
import { useLocalDay } from '../hooks/useLocalDay';
import { t } from '../i18n';
import { addDays, localDate, localTime } from '../utils/date';
import { formatDay, formatDuration, formatWeekday } from '../utils/format';
import { buildHabitUpdate, chosenHabits, formatHabitTimes, getHabitEntry, HEALTH_HABITS, normalizeHygieneObject } from '../utils/habits';
import { openSheet } from '../utils/recordSheet';

// How many days the health list loads at once.
const LIST_SIZE = 30;

const defaultHygiene = Object.fromEntries(HEALTH_HABITS.map((habit) => [habit.id, { count: 0, times: [] }]));

const emptyForm = {
  logged_on: '',
  sleep_hours: '',
  sleep_start: '',
  wake_time: '',
  coffee: '0',
  adc: '0',
  notes: '',
  hygiene: defaultHygiene,
};

export function HealthTab() {
  const today = useLocalDay();
  const priorDay = useRef(today);
  const { healthLogs, healthLogsError, healthLogsStatus, personal, readHealthLog, reloadHealthLogs, saveHealthLog } = useLifeOS();
  const sortedLogs = useMemo(() => sortLogs(healthLogs), [healthLogs]);
  const todaysLog = sortedLogs.find((log) => log.logged_on === today) ?? null;
  const [form, setForm] = useState(() => formFromLog(todaysLog));
  const formRef = useRef(form);
  const selectedDateRef = useRef(form.logged_on);
  const changeSequenceRef = useRef(0);
  const dirtyVersionsRef = useRef({});
  const saveQueueRef = useRef(Promise.resolve());
  const pendingSavesRef = useRef(0);
  const [saveState, setSaveState] = useState('idle');
  const [formError, setFormError] = useState('');
  useEffect(() => {
    const previous = priorDay.current;
    priorDay.current = today;
    if (formRef.current.logged_on === previous && !Object.keys(dirtyVersionsRef.current).length && !pendingSavesRef.current) {
      selectedDateRef.current = today;
      replaceForm(formFromLog(healthLogs.find((row) => row.logged_on === today)));
    }
  }, [today]);
  const selectedLog = useMemo(
    () => sortedLogs.find((log) => log.logged_on === form.logged_on) ?? null,
    [form.logged_on, sortedLogs],
  );
  const day = form.logged_on, selectedIsToday = day === today;
  // Counting before the saved day is known could overwrite it, so the controls wait for it.
  const listed = healthLogsStatus === 'ready' || healthLogs.length > 0;
  const older = listed && sortedLogs.length >= LIST_SIZE && day < sortedLogs.at(-1).logged_on;
  const [olderDay, setOlderDay] = useState({ day: '', failed: false });
  const loaded = listed && (!older || olderDay.day === day && !olderDay.failed);
  const readOlder = () => {
    let active = true;
    if (older && olderDay.day !== day || olderDay.failed) readHealthLog(day).then((log) => {
      if (!active) return;
      if (log && !Object.keys(dirtyVersionsRef.current).length) replaceForm(formFromLog(log));
      setOlderDay({ day, failed: false });
    }, () => { if (active) setOlderDay({ day, failed: true }); });
    return () => { active = false; };
  };
  useEffect(readOlder, [older, day]);

  useEffect(() => {
    if (!selectedLog || selectedDateRef.current !== selectedLog.logged_on) return;
    if (Object.keys(dirtyVersionsRef.current).length > 0) return;
    replaceForm(formFromLog(selectedLog));
  }, [selectedLog?.id, selectedLog?.updated_at]);

  const updateField = (field, value) => {
    changeSequenceRef.current += 1;
    dirtyVersionsRef.current[field] = changeSequenceRef.current;
    replaceForm({ ...formRef.current, [field]: value });
    setSaveState('dirty');
    setFormError('');
  };

  const updateLoggedOn = (value) => {
    if (!isValidDate(value)) return;
    const existing = sortedLogs.find((log) => log.logged_on === value);
    selectedDateRef.current = value;
    dirtyVersionsRef.current = {};
    replaceForm(existing ? formFromLog(existing) : emptyFormForDate(value));
    setFormError('');
    setSaveState('idle');
  };

  const stepField = (field, delta, min = 0, max = 20) => {
    const next = Math.max(min, Math.min(max, parseInteger(formRef.current[field]) + delta));
    updateField(field, String(next));
    queueSave(formRef.current.logged_on, { [field]: next }, { [field]: dirtyVersionsRef.current[field] });
  };

  const stepHabit = (id, delta) => {
    const hygiene = buildHabitUpdate(formRef.current.hygiene, id, delta, localTime());
    updateField('hygiene', hygiene);
    queueSave(formRef.current.logged_on, { hygiene }, { hygiene: dirtyVersionsRef.current.hygiene });
  };

  const commitField = (field) => {
    const version = dirtyVersionsRef.current[field];
    if (!version) return;
    const value = formRef.current[field];
    const validationError = validateAutosaveField(field, value);
    if (validationError) {
      setFormError(validationError);
      setSaveState('dirty');
      return;
    }
    queueSave(
      formRef.current.logged_on,
      { [field]: normalizeAutosaveValue(field, value) },
      { [field]: version },
    );
  };

  function replaceForm(next) {
    formRef.current = next;
    setForm(next);
  }

  function queueSave(loggedOn, patch, versions) {
    pendingSavesRef.current += 1;
    if (selectedDateRef.current === loggedOn) setSaveState('saving');

    saveQueueRef.current = saveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        let failed = false;
        if (selectedDateRef.current === loggedOn) {
          setSaveState('saving');
          setFormError('');
        }
        try {
          const saved = await saveHealthLog({ logged_on: loggedOn, ...patch });
          if (selectedDateRef.current === loggedOn) {
            const serverForm = formFromLog(saved);
            const next = { ...formRef.current };
            const savedCurrentWakeEdit = Object.prototype.hasOwnProperty.call(patch, 'wake_time')
              && dirtyVersionsRef.current.wake_time === versions.wake_time;
            if (!dirtyVersionsRef.current.wake_time || savedCurrentWakeEdit) next.sleep_hours = serverForm.sleep_hours;
            for (const field of Object.keys(patch)) {
              if (dirtyVersionsRef.current[field] !== versions[field]) continue;
              next[field] = serverForm[field];
              delete dirtyVersionsRef.current[field];
            }
            replaceForm(next);
          }
        } catch (error) {
          failed = true;
          if (selectedDateRef.current === loggedOn) {
            setFormError(error.message || t("Failed to save changes."));
            setSaveState('error');
          }
        } finally {
          pendingSavesRef.current = Math.max(0, pendingSavesRef.current - 1);
          if (selectedDateRef.current === loggedOn && pendingSavesRef.current === 0) {
            setSaveState(failed ? 'error' : Object.keys(dirtyVersionsRef.current).length ? 'dirty' : 'saved');
          }
        }
      });
  };

  const habits = chosenHabits(personal.habits), nameOf = (habit) => habit.own ? habit.label : t(habit.label);
  const hours = form.sleep_hours === '' ? null : Number(form.sleep_hours);
  const history = sortedLogs.filter((log) => log.logged_on <= today && log.logged_on !== day && describe(log, habits, nameOf)).slice(0, 7);
  const problem = formError || healthLogsError;
  return <div className="record-page">
    <Stepper label={t('Day')} previous={t('Previous day')} next={t('Next day')} nextDisabled={day >= today} onPrevious={() => updateLoggedOn(addDays(day, -1))} onNext={() => updateLoggedOn(addDays(day, 1))}>
      <strong>{formatDay(day, { today, weekday: 'long', month: 'long' })}</strong>
      <input type="date" aria-label={t('Date')} max={today} value={day} onChange={(event) => { if (event.target.value <= today) updateLoggedOn(event.target.value); }} />
    </Stepper>
    {problem ? <Failed message={t(problem)} onRetry={healthLogsError ? reloadHealthLogs : undefined} /> : null}
    {older && olderDay.failed ? <Failed message={t('This day could not be read.')} onRetry={readOlder} /> : null}

    <section aria-label={t('Daily habits')} className="record-section grid gap-3">
      <div className="record-heading"><h2>{t('Habits')}</h2><p className="save-state" role="status">{saveState === 'saving' ? t('Saving...') : saveState === 'saved' ? t('Saved') : !loaded && !problem && !olderDay.failed ? t('Loading…') : ''}</p><button type="button" className="text-button" onClick={() => openSheet('habits')}>{t('Edit')}</button></div>
      <div className="record-list">
        {habits.map((habit) => <HabitRow key={habit.id} name={nameOf(habit)} entry={getHabitEntry(form.hygiene, habit.id)} blocked={!loaded} onStep={(delta) => stepHabit(habit.id, delta)} />)}
        <CountRow label={t('Coffee')} value={form.coffee} blocked={!loaded} onStep={(delta) => stepField('coffee', delta, 0, 20)} />
        <CountRow label={t('ADC')} value={form.adc} blocked={!loaded} onStep={(delta) => stepField('adc', delta, 0, 50)} />
      </div>
    </section>

    <section aria-label={t('Sleep')} className="record-section grid gap-3">
      <div className="record-heading"><h2>{t('Sleep')}</h2></div>
      <div className="record-list"><div className="sleep-card">
        <div className="form-pair">
          <Field label={t('Woke up')}><input type="time" disabled={!loaded} value={form.wake_time} onChange={(event) => updateField('wake_time', event.target.value)} onBlur={() => commitField('wake_time')} onKeyDown={leaveOnEnter} /></Field>
          <Field label={t('Went to sleep')}><input type="time" disabled={!loaded} value={form.sleep_start} onChange={(event) => updateField('sleep_start', event.target.value)} onBlur={() => commitField('sleep_start')} onKeyDown={leaveOnEnter} /></Field>
        </div>
        {hours > 0 ? <p className="sleep-total">{formatDuration(hours * 60)}</p> : null}
        <p className="record-quiet pb-0">{t('Sleep is counted from the evening before to this morning.')}</p>
        <SleepTrend logs={healthLogs} day={day} today={today} hours={hours} onChoose={updateLoggedOn} />
      </div></div>
    </section>

    <Field label={t('Notes')}><textarea rows={2} disabled={!loaded} value={form.notes} onChange={(event) => updateField('notes', event.target.value)} onBlur={() => commitField('notes')} /></Field>
    {selectedIsToday ? <HealthRoutineState /> : null}
    {history.length ? <section aria-label={t('Recent days')} className="record-section grid gap-3"><div className="record-heading"><h2>{t('Recent days')}</h2></div>
      <div className="record-list">{history.map((log) => <RecordRow key={log.id} title={formatDay(log.logged_on, { today, weekday: 'long' })} detail={describe(log, habits, nameOf)} onOpen={() => { updateLoggedOn(log.logged_on); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />)}</div></section> : null}
  </div>;
}

const leaveOnEnter = (event) => { if (event.key === 'Enter') event.currentTarget.blur(); };

function HabitRow({ name, entry, blocked, onStep }) {
  const done = entry.count > 0;
  return <article className="count-row record-row" data-blocked={blocked}>
    <button type="button" className="record-open" aria-label={t('Log {v0}', { v0: name })} disabled={blocked} onClick={() => onStep(1)}>
      <span className="count-mark" data-on={done}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 12.5l3.7 3.6 7.3-8" /></svg></span>
      <span className="record-main"><strong>{name}</strong>{entry.times.length ? <span className="record-detail">{formatHabitTimes(entry.times)}</span> : null}</span>
      {entry.count > 1 ? <span className="record-side">×{entry.count}</span> : null}
    </button>
    {done ? <button type="button" className="round-button" aria-label={t('Remove {v0} entry', { v0: name })} title={t('Remove {v0} entry', { v0: name })} disabled={blocked} onClick={() => onStep(-1)}><Minus size={18} /></button> : null}
  </article>;
}

function CountRow({ label, value, blocked, onStep }) {
  const count = parseInteger(value);
  return <div className="count-row record-row" data-blocked={blocked} role="group" aria-label={label}><span className="count-label">{label}</span>
    <button type="button" className="round-button" aria-label={t('Decrease {v0}', { v0: label })} disabled={blocked || !count} onClick={() => onStep(-1)}><Minus size={18} /></button>
    <output aria-live="polite">{count}</output>
    <button type="button" className="round-button" aria-label={t('Increase {v0}', { v0: label })} disabled={blocked} onClick={() => onStep(1)}><Plus size={18} /></button></div>;
}

// The seven days up to the chosen one, or up to today while it is among them. Tap a bar to open that day.
function SleepTrend({ logs, day, today, hours, onChoose }) {
  const last = day > addDays(today, -7) ? today : day;
  const days = Array.from({ length: 7 }, (_, index) => addDays(last, index - 6)).map((value) => {
    const saved = logs.find((log) => log.logged_on === value)?.sleep_hours;
    const slept = value === day ? hours : saved === null || saved === undefined || saved === '' ? null : Number(saved);
    return { value, slept: slept > 0 ? slept : null };
  });
  const known = days.filter((item) => item.slept);
  if (known.length < 2) return null;
  const top = Math.max(8, ...known.map((item) => item.slept)), average = known.reduce((sum, item) => sum + item.slept, 0) / known.length;
  return <div className="sleep-trend" role="group" aria-label={t('Sleep over seven days')}>
    <p>{t('{duration} on average over {count} nights', { duration: formatDuration(average * 60), count: known.length })}</p>
    <div className="sleep-bars">{days.map(({ value, slept }) => <button key={value} type="button" aria-pressed={value === day} data-empty={!slept} aria-label={`${formatDay(value, { today, weekday: 'long' })}: ${slept ? formatDuration(slept * 60) : t('not recorded')}`} onClick={() => onChoose(value)}>
      <small>{slept ? clock(slept) : ''}</small><i style={{ height: slept ? `${slept / top * 100}%` : 2 }} /><span>{formatWeekday(value, 'narrow')}</span></button>)}</div>
  </div>;
}
const clock = (hours) => { const minutes = Math.round(hours * 60); return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`; };

// What a past day holds, in one line. A day with nothing recorded is left out.
function describe(log, habits, nameOf) {
  const known = [...new Map([...HEALTH_HABITS, ...habits].map((habit) => [habit.id, habit])).values()];
  return [Number(log.sleep_hours) > 0 ? t('{duration} of sleep', { duration: formatDuration(Number(log.sleep_hours) * 60) }) : '',
    ...known.map((habit) => { const { count } = getHabitEntry(log.hygiene, habit.id); return count ? `${nameOf(habit)}${count > 1 ? ` ×${count}` : ''}` : ''; }),
    parseInteger(log.coffee) ? `${t('Coffee')} ×${log.coffee}` : '', parseInteger(log.adc) ? `${t('ADC')} ×${log.adc}` : '', log.notes?.trim()].filter(Boolean).join(', ');
}

function formFromLog(log) {
  if (!log) return emptyFormForDate(localDate());
  return {
    logged_on: log.logged_on ?? localDate(),
    sleep_hours: stringValue(log.sleep_hours),
    sleep_start: log.sleep_start ?? '',
    wake_time: log.wake_time ?? '',
    coffee: stringValue(log.coffee ?? 0),
    adc: stringValue(log.adc ?? 0),
    notes: log.notes ?? '',
    hygiene: normalizeHygieneObject(log.hygiene),
  };
}

function emptyFormForDate(loggedOn) {
  return {
    ...emptyForm,
    logged_on: loggedOn || localDate(),
    hygiene: normalizeHygieneObject(defaultHygiene),
  };
}

function validateAutosaveField(field, value) {
  if (['sleep_start', 'wake_time'].includes(field) && value && !isValidTime(value)) {
    return 'Enter a complete time before leaving the field.';
  }
  if (['coffee', 'adc'].includes(field)) {
    const parsed = parseOptionalInteger(value);
    if (parsed === null || !Number.isInteger(parsed) || parsed < 0) {
      return `${field === 'adc' ? 'ADC' : 'Coffee'} must be zero or higher.`;
    }
  }
  return '';
}

function normalizeAutosaveValue(field, value) {
  if (['sleep_start', 'wake_time'].includes(field)) return value || null;
  if (['coffee', 'adc'].includes(field)) return parseOptionalInteger(value) ?? 0;
  if (field === 'notes') return value.trim();
  return value;
}

function sortLogs(logs) {
  return logs.slice().sort((a, b) => new Date(b.logged_on) - new Date(a.logged_on));
}

function parseOptionalInteger(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) ? parsed : NaN;
}

function parseInteger(value) {
  const parsed = parseOptionalInteger(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  if (!Number.isFinite(date.getTime())) return false;
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-') === value;
}

function isValidTime(value) {
  const match = String(value).match(/^(\d{2}):([0-5]\d)$/);
  return Boolean(match && Number(match[1]) <= 23);
}

function stringValue(value) {
  return value === null || value === undefined ? '' : String(value);
}
