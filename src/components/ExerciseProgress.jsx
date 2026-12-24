import { useMemo, useState } from 'react';
import { formatDate, t } from '../i18n';
import { compareTrend, daysBetween, exerciseMetrics, exercisePoints, heaviestByReps, inWindow, shownChange, shownPercent, unusualPoint } from '../utils/trainingProgress';
import { formatTrainingNumber } from '../utils/workoutCompletion';
import { countLabel, workoutDate } from './SharedWorkout';
import { formatMeasured, formatUnit, formatValue, TrendChart } from './ProgressCharts';

const ROWS = 8;
const signed = (value, text) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${text}`;

// A percentage of three reps or of an assistance stack would mislead, so those stay in their own unit.
export function changeText(comparison, metric) {
  if (metric.unit === 'kg' && !metric.absolute && comparison.ratio !== null) {
    const percent = shownPercent(comparison.ratio);
    return signed(percent, `${formatTrainingNumber(Math.abs(percent))}%`);
  }
  const change = shownChange(comparison.change);
  return signed(change, formatMeasured(Math.abs(change), metric));
}
export const rangeText = (comparison, metric) => `${formatValue(comparison.from, metric)} → ${formatMeasured(comparison.to, metric)}`;

export function setText(set, measure, unit = true) {
  const weight = Number(set.weight), kg = unit ? ' kg' : '';
  if (measure === 'minutes' || measure === 'seconds') return `${set.reps}${unit ? ` ${measure === 'minutes' ? 'min' : 's'}` : ''}${weight > 0 ? ` (${formatTrainingNumber(weight)} kg)` : ''}`;
  if (measure !== 'load' && !(weight > 0)) return unit ? formatMeasured(Number(set.reps), { unit: 'reps' }) : String(set.reps);
  return `${measure === 'added' ? '+' : ''}${formatTrainingNumber(weight)}${kg} × ${set.reps}`;
}

export const muscleName = category => t(category === 'other' ? 'Other' : `muscle.${category}`);

function about(exercise) {
  const note = exercise.measure !== 'load' ? '' : exercise.loadType === 'per_implement' ? t(exercise.equipment === 'dumbbell' ? 'kg per dumbbell' : 'kg per hand')
    : exercise.loadType === 'machine_display' ? t('kg shown on the machine') : '';
  return [exercise.category === 'other' ? t('Custom exercise') : muscleName(exercise.category), note].filter(Boolean).join(', ');
}

function Fact({ label, value, detail }) {
  return <div><dt>{label}</dt><dd><strong>{value}</strong>{detail ? <span>{detail}</span> : null}</dd></div>;
}

export function ExerciseProgress({ summary, window: period, periodText, spanText, trendText, wide, shared, onOpenWorkout, onShowAll }) {
  const { exercise } = summary;
  const [metricKey, setMetricKey] = useState(null);
  const [allRows, setAllRows] = useState(false);
  const metrics = exerciseMetrics(exercise), metric = metrics.find(item => item.key === metricKey) || summary.metric;
  const allPoints = useMemo(() => exercisePoints(exercise, metric), [exercise, metric]);
  const points = useMemo(() => inWindow(allPoints, period), [allPoints, period]);
  const { comparison, long } = useMemo(() => compareTrend(points, metric, period), [points, metric, period]), latest = points.at(-1);
  const sessions = useMemo(() => inWindow(exercise.sessions, period).slice().reverse(), [exercise, period]);
  const valueOn = useMemo(() => new Map(points.map(point => [point.date, point.value])), [points]);
  // Only the owner can correct a typing mistake.
  const odd = !shared && metric.key === summary.metric.key && metric.unit === 'kg' ? unusualPoint(points) : null;
  const best = metric.better && !metric.top && allPoints.length ? allPoints.findLast(point => point.best) || allPoints[0] : null;
  const since = best ? allPoints.filter(point => point.date > best.date).length : 0;
  const heaviest = exercise.measure === 'load' ? heaviestByReps(exercise) : null;
  const tone = comparison && ['up', 'steady', 'down'].includes(comparison.status) ? ` is-${comparison.status}` : '';
  return <article className="progress-exercise" aria-label={exercise.label}>
    <header><h2>{exercise.label}</h2><p>{about(exercise)}</p></header>
    {!sessions.length ? <div className="progress-empty"><p>{t('Not trained {period}. Last time: {date}.', { period: periodText, date: formatDate(summary.lastDate) })}</p>
      <button type="button" className="progress-action" onClick={onShowAll}>{t('Show all time')}</button></div> : <>
      {latest ? <div className="progress-hero">
        <strong className={tone}>{comparison ? changeText(comparison, metric) : formatMeasured(latest.value, metric)}</strong>
        <p>{comparison ? <b>{rangeText(comparison, metric)}</b> : null}<span>{t(metric.label)}, {comparison ? trendText : workoutDate(latest.date)}</span>
          {long ? <span>{changeText(long, metric)} ({rangeText(long, metric)}), {spanText}</span> : null}</p>
      </div> : null}
      {metrics.length > 1 ? <div className="progress-measures" role="group" aria-label={t('Measure')}>{metrics.map(item => <button key={item.key} type="button" aria-pressed={item.key === metric.key} onClick={() => setMetricKey(item.key)}>{t(item.label)}</button>)}</div> : null}
      {points.length ? <TrendChart key={`${exercise.key}:${metric.key}:${period.from}`} points={points} metric={metric} comparison={comparison} today={period.today} name={exercise.label} height={wide ? 340 : 280}
        describe={point => `${metric.total ? countLabel(point.sets.length, 'set', 'sets') : setText(point.set, exercise.measure)}, ${formatDate(point.date, { day: 'numeric', month: 'short', ...(point.date.slice(0, 4) === period.today.slice(0, 4) ? {} : { year: 'numeric' }) })}`} />
        : <p className="progress-note">{t('No weight was logged in this period.')}</p>}
      <div className="progress-chart-notes">
        {points.some(point => point.best) ? <p><i className="progress-best-key" />{t('New best')}</p> : null}
        {!comparison && points.length ? <p>{t(long ? 'A trend needs 4 sessions in the last 12 weeks.' : 'A trend needs 4 sessions in the period.')}</p> : null}
        {comparison?.overlap ? <p>{t(shared ? 'Steady, because the first and latest sessions overlap.' : 'Steady, because your first and latest sessions overlap.')}</p> : null}
        {metric.better < 0 ? <p>{t('Less assistance is better.')}</p> : null}
        {points.some(point => point.rough) ? <p>{t('Estimates from more than 12 reps are rough.')}</p> : null}
      </div>
      {odd ? <p className="progress-note">{t('{date} is far above your other sessions. It may be a typing mistake.', { date: formatDate(odd.date) })} <button type="button" className="progress-action" onClick={() => onOpenWorkout(odd.workoutId)}>{t('Check the workout')}</button></p> : null}
      <dl className="progress-facts">
        {best ? <><Fact label={t('All-time best')} value={formatMeasured(best.value, metric)} detail={workoutDate(best.date)} />
          <Fact label={t('Since then')} value={countLabel(since, 'session', 'sessions')} detail={countLabel(daysBetween(best.date, period.today), 'day', 'days')} /></>
          : latest ? <Fact label={t('Latest')} value={formatMeasured(latest.value, metric)} detail={workoutDate(latest.date)} /> : null}
        <Fact label={t('In this period')} value={countLabel(sessions.length, 'session', 'sessions')} detail={countLabel(sessions.reduce((sum, session) => sum + session.sets.length, 0), 'set', 'sets')} />
      </dl>
      {heaviest?.some(item => item.weight) ? <section><h3>{t('Heaviest by reps')}</h3><p className="progress-sub">{t('Most kg for at least this many reps, all time.')}</p>
        <dl className="progress-reps">{heaviest.map(item => <div key={item.target}><dt>{item.target}+</dt><dd>{item.weight ? formatTrainingNumber(item.weight) : '–'}</dd></div>)}</dl></section> : null}
      <section><h3>{t('Logged sessions')}</h3>
        <ul className="progress-sessions">{(allRows ? sessions : sessions.slice(0, ROWS)).map(session => <li key={session.date}><button type="button" data-focus-key={`session:${session.date}`} onClick={() => onOpenWorkout(session.sets.at(-1).workout_id, `session:${session.date}`)}>
          <time dateTime={session.date}>{workoutDate(session.date)}</time><span>{session.sets.map(set => setText(set, exercise.measure, false)).join(', ')}</span>
          <strong>{valueOn.has(session.date) ? <>{formatValue(valueOn.get(session.date), metric)} <small>{formatUnit(metric.unit)}</small></> : '–'}</strong></button></li>)}</ul>
        {sessions.length > ROWS && !allRows ? <button type="button" className="progress-action" onClick={() => setAllRows(true)}>{t('Show {count} more', { count: sessions.length - ROWS })}</button> : null}
      </section>
    </>}
  </article>;
}
