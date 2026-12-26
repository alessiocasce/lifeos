import { ArrowUpRight, ChevronRight, Dumbbell, MessageSquare, Target } from 'lucide-react';
import { useEffect } from 'react';
import { CheckCircle, RecordRow } from '../components/Records';
import { useLifeOS } from '../context/LifeOSContext';
import { useLocalDay } from '../hooks/useLocalDay';
import { useMemoCheck } from '../hooks/useMemoCheck';
import { t } from '../i18n';
import { addDays, localTime } from '../utils/date';
import { formatDay, formatDuration, formatFullDay, memoWhen, shortTime } from '../utils/format';
import { chosenHabits, getHabitEntry } from '../utils/habits';
import { nextWorkout } from '../utils/nextWorkout';
import { plural } from '../utils/plural';
import { mondayOf, projectMinutes } from '../utils/recap';
import { statusLabel } from '../utils/recordLabels';
import { openSheet } from '../utils/recordSheet';

const SHOWN = 5;
const byTime = (a, b) => String(a.start_time || '').localeCompare(String(b.start_time || ''));

export function HomeTab() {
  const {
    activeWorkoutSession, calendarEvents, calendarEventsStatus, healthLogs, loadCalendarRange, memos, memosStatus, personal, projects, projectSessions,
    setActiveTab, setActiveWorkoutId, workoutSessions, workoutSessionsStatus, workoutTemplates,
  } = useLifeOS();
  const today = useLocalDay(), tomorrow = addDays(today, 1), check = useMemoCheck();
  useEffect(() => { loadCalendarRange(today, addDays(today, 2)); }, [loadCalendarRange, today]);
  const on = day => calendarEvents.filter(event => event.event_date === day && event.status !== 'cancelled').sort(byTime);
  const events = on(today), tomorrowEvents = on(tomorrow);
  const dueMemos = memos.map(check.settled).filter(memo => memo.status === 'open' && memo.memo_date && memo.memo_date <= today)
    .sort((a, b) => a.memo_date.localeCompare(b.memo_date) || String(a.memo_time || '99').localeCompare(String(b.memo_time || '99')));
  const liveWorkout = activeWorkoutSession && !activeWorkoutSession.ended_at ? activeWorkoutSession : workoutSessions.find(session => !session.ended_at);
  const activeProjectSession = projectSessions.find(session => !session.ended_at), project = projects.find(item => item.id === activeProjectSession?.project_id);
  const health = healthLogs.find(log => log.logged_on === today), sleep = Number(health?.sleep_hours) || 0;
  const habits = chosenHabits(personal.habits).map(habit => ({ name: habit.own ? habit.label : t(habit.label), count: getHabitEntry(health?.hygiene, habit.id).count })).filter(habit => habit.count);
  const doneWorkouts = workoutSessions.filter(session => session.performed_on === today && session.ended_at);
  const workedToday = projectMinutes(projectSessions, projects, today, tomorrow);
  const nextEvent = events.find(event => (!event.status || event.status === 'planned') && (!event.end_time || shortTime(event.end_time) >= localTime()));
  const suggestion = workoutSessionsStatus === 'ready' && !liveWorkout ? nextWorkout(workoutTemplates, workoutSessions, today) : null;
  const week = mondayOf(today), weekWorkouts = workoutSessions.filter(session => session.ended_at && session.performed_on >= week && session.performed_on <= today).length;
  const weekMinutes = projectMinutes(projectSessions, projects, week, tomorrow).reduce((sum, item) => sum + item.minutes, 0);
  const weekText = [weekWorkouts ? plural(weekWorkouts, '{count} workout', '{count} workouts') : '', weekMinutes ? t('{duration} on projects', { duration: formatDuration(weekMinutes) }) : ''].filter(Boolean).join(', ');
  const quiet = !liveWorkout && !activeProjectSession && !events.length && !dueMemos.length;
  const unavailable = calendarEventsStatus === 'error' || memosStatus === 'error';
  const loading = ['idle', 'loading'].includes(calendarEventsStatus) || ['idle', 'loading'].includes(memosStatus);
  const recorded = [
    sleep > 0 ? { key: 'sleep', title: t('{duration} of sleep', { duration: formatDuration(sleep * 60) }), tab: 'health' } : null,
    habits.length ? { key: 'habits', title: habits.map(habit => habit.count > 1 ? `${habit.name} ×${habit.count}` : habit.name).join(', '), tab: 'health' } : null,
    doneWorkouts.length ? { key: 'workouts', title: doneWorkouts.map(session => session.name).join(', '), tab: 'workout' } : null,
    ...workedToday.map(item => ({ key: item.id, title: `${item.name || t('Project session')}, ${formatDuration(item.minutes)}`, tab: 'projects' })),
  ].filter(Boolean);
  const eventRow = event => <RecordRow key={event.id} title={event.title} done={event.status === 'done' || event.status === 'skipped'} onOpen={() => openSheet('event', { id: event.id, row: event })}
    detail={[event.status && event.status !== 'planned' ? statusLabel(event.status) : '', event.location].filter(Boolean).join(', ')}
    lead={<span className="record-time">{event.start_time ? shortTime(event.start_time) : t('All day')}</span>} />;

  return <div className="command-surface record-page">
    <header className="command-intro">
      <p>{formatFullDay(today)}</p>
      <h2>{activeProjectSession ? t('One block at a time.') : nextEvent ? t('Your day, in view.') : dueMemos.length ? t('A few open loops.') : t('Room to focus.')}</h2>
      <button type="button" className="text-button" onClick={() => setActiveTab('assistant')}><MessageSquare size={17} />{t('Talk to Companion')}</button>
    </header>

    {liveWorkout || activeProjectSession ? <section aria-label={t('Active work')} className="record-list command-now">
      {liveWorkout ? <button type="button" onClick={() => { setActiveWorkoutId(liveWorkout.id); setActiveTab('workout'); }}><Dumbbell size={22} /><span className="record-main"><span className="record-detail">{t('Active Training')}</span><strong>{liveWorkout.name || t('Workout')}</strong></span><ChevronRight size={18} /></button> : null}
      {activeProjectSession ? <button type="button" onClick={() => setActiveTab('projects')}><Target size={22} /><span className="record-main"><span className="record-detail">{t('Project session in progress')}</span><strong>{project?.name || t('Project session')}</strong>{activeProjectSession.target_output ? <span className="record-detail">{activeProjectSession.target_output}</span> : null}</span><ChevronRight size={18} /></button> : null}
    </section> : null}

    {unavailable ? <p role="alert" className="record-failed">{t('Some commitments could not be refreshed. Open Calendar or Memos to retry.')}</p> : null}
    {quiet ? <p className="record-quiet command-quiet">{loading ? t('Checking today’s commitments…') : unavailable ? t('Today’s commitments are not fully available.') : t('No dated commitments need your attention here.')}</p> : null}

    <div className="command-columns">
      {events.length ? <section aria-label={t("Today's agenda")} className="record-section grid gap-2"><SectionLink title={t('Today')} onClick={() => setActiveTab('calendar')} />
        <div className="record-list">{events.slice(0, SHOWN).map(eventRow)}</div>
        {events.length > SHOWN ? <button type="button" className="text-button" onClick={() => setActiveTab('calendar')}>{t('Show all {count}', { count: events.length })}</button> : null}</section> : null}
      {dueMemos.length ? <section aria-label={t('Open loops')} className="record-section grid gap-2"><SectionLink title={t('To remember')} onClick={() => setActiveTab('memos')} />
        <div className="record-list">{dueMemos.slice(0, SHOWN).map(memo => <RecordRow key={memo.id} title={memo.title} detail={memoWhen(memo, today)} tone={memo.memo_date < today ? 'late' : undefined} onOpen={() => openSheet('memo', { id: memo.id, row: memo })}
          check={<CheckCircle checked={check.checked(memo)} label={t('Mark memo done')} onClick={() => check.toggle(memo)} />} />)}</div>
        {dueMemos.length > SHOWN ? <button type="button" className="text-button" onClick={() => setActiveTab('memos')}>{t('Show all {count}', { count: dueMemos.length })}</button> : null}</section> : null}
    </div>

    {suggestion ? <section aria-label={t('Next workout')} className="record-list command-now"><button type="button" onClick={() => setActiveTab('workout')}><Dumbbell size={22} />
      <span className="record-main"><span className="record-detail">{t('Next workout')}</span><strong>{suggestion.template.name}</strong><span className="record-detail">{t('Last done {day}', { day: formatDay(suggestion.lastOn, { today, inline: true }) })}</span></span><ChevronRight size={18} /></button></section> : null}

    {recorded.length ? <section aria-label={t('Recorded today')} className="record-section grid gap-2"><div className="record-heading"><h3>{t('Recorded today')}</h3></div>
      <div className="record-list">{recorded.map(({ key, title, tab }) => <RecordRow key={key} title={title} onOpen={() => setActiveTab(tab)} />)}</div></section> : null}

    {tomorrowEvents.length ? <section aria-label={t('Tomorrow')} className="record-section grid gap-2"><SectionLink title={t('Tomorrow')} onClick={() => setActiveTab('calendar')} />
      <div className="record-list">{tomorrowEvents.slice(0, 3).map(eventRow)}</div></section> : null}

    {weekText ? <section aria-label={t('This week')} className="record-list command-now"><button type="button" onClick={() => setActiveTab('recap')}><span className="record-main"><span className="record-detail">{t('This week')}</span><strong>{weekText}</strong></span><ChevronRight size={18} /></button></section> : null}
  </div>;
}

const SectionLink = ({ title, onClick }) => <button type="button" className="command-section-link" onClick={onClick}><h3>{title}</h3><ArrowUpRight size={17} /></button>;
