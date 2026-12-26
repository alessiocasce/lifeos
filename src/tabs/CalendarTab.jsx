import { Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Failed, RecordRow, SkeletonRows, Stepper, syncNote } from '../components/Records';
import { useLifeOS } from '../context/LifeOSContext';
import { useLocalDay } from '../hooks/useLocalDay';
import { t } from '../i18n';
import { addDays } from '../utils/date';
import { formatDay, formatFullDay, formatMonth, formatWeekday, shortTime } from '../utils/format';
import { statusLabel } from '../utils/recordLabels';
import { openSheet } from '../utils/recordSheet';

const weekOf = day => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
const inOrder = (a, b) => String(a.start_time || '').localeCompare(String(b.start_time || '')) || a.title.localeCompare(b.title);

export function CalendarTab() {
  const { calendarEvents, calendarEventsError, calendarEventsStatus, loadCalendarRange } = useLifeOS();
  const today = useLocalDay();
  // Left alone, the page follows the real day past midnight.
  const [choice, setChoice] = useState(null), day = choice || today, week = weekOf(day);
  const [read, setRead] = useState(() => new Set()), status = useRef(calendarEventsStatus);
  status.current = calendarEventsStatus;
  const load = () => {
    let active = true;
    // The weeks on either side come along, so moving to them shows their events at once.
    loadCalendarRange(addDays(week, -7), addDays(week, 14)).then(() => { if (active && status.current !== 'error') setRead(previous => new Set(previous).add(week)); });
    return () => { active = false; };
  };
  useEffect(load, [loadCalendarRange, week]);
  const visible = useMemo(() => calendarEvents.filter(event => event.event_date >= week && event.event_date < addDays(week, 7)), [calendarEvents, week]);
  const busyDays = useMemo(() => new Set(visible.filter(event => event.status !== 'cancelled').map(event => event.event_date)), [visible]);
  const events = visible.filter(event => event.event_date === day).sort(inOrder);
  const failed = calendarEventsStatus === 'error', waiting = !failed && !read.has(week);
  const choose = value => setChoice(value === today ? null : value);
  return <div className="record-page">
    <div>
      <Stepper label={t('Calendar week')} previous={t('Previous week')} next={t('Next week')} onPrevious={() => choose(addDays(day, -7))} onNext={() => choose(addDays(day, 7))}>
        <strong>{formatMonth(day)}</strong>
        <input type="date" aria-label={t('Choose calendar date')} value={day} onChange={event => { if (event.target.value) choose(event.target.value); }} />
      </Stepper>
      <div className="week-days" role="group" aria-label={t('Days')}>{Array.from({ length: 7 }, (_, index) => addDays(week, index)).map(value => <button key={value} type="button" className="week-day" aria-pressed={value === day} aria-label={formatFullDay(value)}
        data-today={value === today} data-events={busyDays.has(value)} onClick={() => choose(value)}><span>{formatWeekday(value)}</span><strong>{Number(value.slice(8))}</strong><i /></button>)}</div>
    </div>
    <section className="record-section grid gap-3" aria-label={formatFullDay(day)}>
      <div className="record-heading"><div><h2>{formatDay(day, { today, weekday: 'long', month: 'long' })}</h2>{choice ? <button type="button" className="text-button" onClick={() => setChoice(null)}>{t('Today')}</button> : null}</div>
        <button type="button" className="primary-button" aria-label={t('New event')} onClick={() => openSheet('event', { draft: { event_date: day } })}><Plus size={18} />{t('New')}</button></div>
      {failed ? <Failed message={t(calendarEventsError || 'Failed to load calendar events.')} retry={t('Retry calendar')} onRetry={load} /> : null}
      {events.length ? <div className="record-list">{events.map(event => <RecordRow key={event.id} title={event.title} done={event.status && event.status !== 'planned'} note={syncNote(event)}
        detail={[event.status && event.status !== 'planned' ? statusLabel(event.status) : '', event.location].filter(Boolean).join(', ')} onOpen={() => openSheet('event', { id: event.id, row: event })}
        lead={<span className="record-time">{event.start_time ? shortTime(event.start_time) : t('All day')}{event.start_time && event.end_time ? <small>{shortTime(event.end_time)}</small> : null}</span>} />)}</div>
        : waiting ? <SkeletonRows rows={2} label={t('Loading events')} /> : failed ? null : <p className="record-quiet">{t('No events on this day')}</p>}
    </section>
  </div>;
}
