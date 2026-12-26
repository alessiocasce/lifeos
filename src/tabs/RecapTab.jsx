import { ChevronLeft, MessageSquare } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Failed, SkeletonRows, Stepper } from '../components/Records';
import { useLifeOS } from '../context/LifeOSContext';
import { useLocalDay } from '../hooks/useLocalDay';
import { useTrainingHistory } from '../hooks/useTrainingHistory';
import { t } from '../i18n';
import { keepCompanionDraft, readCompanionDraft } from '../utils/companionDraft';
import { addDays } from '../utils/date';
import { formatDay, formatDuration, formatMoney } from '../utils/format';
import { chosenHabits } from '../utils/habits';
import { plural } from '../utils/plural';
import { buildRecap, mondayOf, recapIsEmpty } from '../utils/recap';
import { categoryLabel } from '../utils/recordLabels';
import { formatSetResult } from '../utils/workoutCompletion';

const WEEKS_BACK = 12;

export function RecapTab() {
  const { authUser, calendarEvents, healthLogs, healthLogsStatus, loadCalendarRange, loadExpenseRange, memos, personal, projects, projectSessions, setActiveTab, workoutSessions } = useLifeOS();
  const today = useLocalDay(), thisWeek = mondayOf(today), [choice, setChoice] = useState(null), start = choice || thisWeek, end = addDays(start, 7), current = start === thisWeek;
  const history = useTrainingHistory(authUser?.id, workoutSessions);
  const [money, setMoney] = useState({ start: '', rows: null, before: null, failed: false }), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void loadCalendarRange(start, end);
    // A week still running is compared with the same days of the week before.
    const until = current ? addDays(addDays(today, 1), -7) : start;
    Promise.all([loadExpenseRange(start, end), loadExpenseRange(addDays(start, -7), until)]).then(([rows, before]) => { if (active) setMoney({ start, rows, before, failed: false }); }, () => { if (active) setMoney({ start, rows: null, before: null, failed: true }); });
    return () => { active = false; };
  }, [start, end, current, today, loadCalendarRange, loadExpenseRange, attempt]);
  const ready = money.start === start && Boolean(history.rows || history.error) && healthLogsStatus !== 'loading', failed = money.start === start && money.failed || Boolean(history.error);
  const recap = useMemo(() => buildRecap({ start, today, workouts: workoutSessions, sets: history.rows, projects, projectSessions, expenses: money.start === start ? money.rows : null, expensesBefore: money.before, events: calendarEvents, memos, healthLogs, habits: chosenHabits(personal.habits) }),
    [start, today, workoutSessions, history.rows, projects, projectSessions, money, calendarEvents, memos, healthLogs, personal.habits]);
  const { training, sleep } = recap, spent = recap.money, difference = spent?.before ? spent.total - spent.before : 0;
  const nameOf = habit => habit.own ? habit.label : t(habit.label);
  const sections = [
    training ? { key: 'training', title: t('Training'), lines: [
      [plural(training.workouts, '{count} workout', '{count} workouts'), [training.sets ? plural(training.sets, '{count} set', '{count} sets') : '', training.minutes ? formatDuration(training.minutes) : ''].filter(Boolean).join(', ')],
      ...training.records.map(record => [t('New best: {exercise}', { exercise: record.label }), formatSetResult(record.set), t('before {previous}', { previous: formatSetResult(record.before) })]),
    ] } : null,
    recap.projects.length ? { key: 'projects', title: t('Projects'), lines: recap.projects.map(item => [item.name || t('Project session'), formatDuration(item.minutes)]) } : null,
    sleep || recap.habits.length ? { key: 'health', title: t('Health'), lines: [
      ...(sleep ? [[t('Sleep'), formatDuration(sleep.hours * 60), t('on average over {count} nights', { count: sleep.nights })]] : []),
      ...recap.habits.map(habit => [nameOf(habit), plural(habit.days, '{count} day', '{count} days')]),
    ] } : null,
    spent ? { key: 'money', title: t('Finances'), lines: [
      [t('Spent'), formatMoney(spent.total), Math.abs(difference) >= .01 ? t(difference > 0 ? '{amount} more than the week before' : '{amount} less than the week before', { amount: formatMoney(Math.abs(difference)) }) : ''],
      ...spent.categories.map(({ category, amount }) => [categoryLabel(category), formatMoney(amount)]),
    ] } : null,
    recap.events || recap.memos ? { key: 'done', title: t('Got done'), lines: [
      ...(recap.events ? [[t('Events'), String(recap.events)]] : []), ...(recap.memos ? [[t('Memos'), String(recap.memos)]] : []),
    ] } : null,
  ].filter(Boolean);
  const range = `${formatDay(start, { today, relative: false, weekday: false })} – ${formatDay(addDays(end, -1), { today, relative: false, weekday: false })}`;
  const ask = () => {
    const figures = sections.map(section => `${section.title}: ${section.lines.map(([label, ...values]) => values.some(Boolean) ? `${label} (${values.filter(Boolean).join(', ')})` : label).join('; ')}.`).join('\n');
    const typed = readCompanionDraft(authUser.id).trim();
    keepCompanionDraft(authUser.id, [typed, `${t('Write a short recap of my week, {range}. Only answer in words: do not record, create or change anything. Use only these figures:', { range })}\n${figures}`].filter(Boolean).join('\n\n'));
    setActiveTab('assistant');
  };
  const move = value => setChoice(value === thisWeek ? null : value);
  return <div className="record-page">
    <div className="record-heading"><button type="button" className="text-button" onClick={() => setActiveTab('home')}><ChevronLeft size={18} />{t('Command')}</button></div>
    <Stepper label={t('Week')} previous={t('Previous week')} next={t('Next week')} nextDisabled={current} onPrevious={() => { if (start > addDays(thisWeek, -7 * WEEKS_BACK)) move(addDays(start, -7)); }} onNext={() => move(addDays(start, 7))}><strong>{current ? t('This week') : range}</strong></Stepper>
    {failed ? <Failed message={t('Part of this week could not be read.')} onRetry={() => { setAttempt(value => value + 1); if (history.error) history.retry(); }} /> : null}
    {!ready ? <SkeletonRows rows={4} /> : recapIsEmpty(recap) ? failed ? null : <p className="record-quiet">{t('Nothing recorded in this week.')}</p> : <>
      {sections.map(section => <section key={section.key} aria-label={section.title} className="record-section grid gap-2"><div className="record-heading"><h3>{section.title}</h3></div>
        <dl className="record-list recap-lines">{section.lines.map(([label, value, note], index) => <div key={index}><dt>{label}</dt>{value ? <dd>{value}{note ? <small>{note}</small> : null}</dd> : null}</div>)}</dl></section>)}
      <button type="button" className="primary-button" onClick={ask}><MessageSquare size={18} />{t('Write it up with Companion')}</button>
      <p className="record-quiet">{t('Opens Companion with these figures ready. Nothing is sent until you press send.')}</p>
    </>}
  </div>;
}
