import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { t, useLanguage } from '../i18n';
import { useTrainingHistory } from '../hooks/useTrainingHistory';
import { buildExercises, countedSets, muscleSets, PROGRESS_GROUPS, PROGRESS_RANGES, progressOverview, progressWindow, recentBests, trainingWeeks } from '../utils/trainingProgress';
import { countLabel, workoutDate } from './SharedWorkout';
import { changeText, ExerciseProgress, muscleName, rangeText, setText } from './ExerciseProgress';
import { formatMeasured, formatValue, Sparkline, WeeksChart } from './ProgressCharts';
import '../styles/trainingProgress.css';

const GROUP_LABELS = { up: 'Improving', steady: 'Steady', down: 'Declining', cardio: 'Cardio', early: 'Too early to tell', idle: 'Not trained recently' };
const ROWS = 5, WIDE = 860, ROOMY = 600;

function ExerciseRow({ summary, selected, chart, onOpen }) {
  const { exercise, metric, points, comparison, status, lastDate, lastSet } = summary;
  const judged = ['up', 'steady', 'down'].includes(status), latest = points.at(-1);
  return <li><button type="button" className={`progress-row${status === 'idle' ? ' is-idle' : ''}`} data-exercise={exercise.key} aria-current={selected || undefined} onClick={() => onOpen(exercise.key)}>
    <span className="progress-row-name"><strong>{exercise.label}</strong><small>{workoutDate(lastDate)}, {setText(lastSet, exercise.measure)}</small></span>
    {status === 'idle' ? null : <><Sparkline points={points} metric={metric} status={status} width={chart} />
    <span className={`progress-row-change is-${status}`}>{judged ? <><strong>{changeText(comparison, metric)}</strong><small>{rangeText(comparison, metric)}</small></>
      : latest ? <><strong>{formatMeasured(latest.value, metric)}</strong><small>{countLabel(points.length, 'session', 'sessions')}</small></> : null}</span></>}
  </button></li>;
}

function Ledger({ groups, selected, chart, expanded, onExpand, onOpen }) {
  const allIdle = PROGRESS_GROUPS.every(key => key === 'idle' || !groups[key].length);
  return <div className="progress-ledger">{PROGRESS_GROUPS.filter(key => groups[key].length).map(key => {
    const rows = groups[key], limit = key === 'idle' && !allIdle ? 0 : ROWS, open = expanded[key] || rows.length <= limit;
    const visible = open ? rows : rows.slice(0, limit);
    return <section key={key} aria-label={t(GROUP_LABELS[key])}>
      <h3 className={`progress-group is-${key}`}><span>{t(GROUP_LABELS[key])}</span> {rows.length}</h3>
      {visible.length ? <ul>{visible.map(summary => <ExerciseRow key={summary.exercise.key} summary={summary} selected={summary.exercise.key === selected} chart={chart} onOpen={onOpen} />)}</ul> : null}
      {open ? null : <button type="button" className="progress-action" onClick={() => onExpand(key)}>{limit ? t('Show {count} more', { count: rows.length - limit }) : t('Show')}</button>}
    </section>;
  })}</div>;
}

function headline({ groups, judged }) {
  if (!judged) return t('Not enough sessions for a trend yet');
  const { up, steady, down } = groups;
  const [count, trend] = up.length ? [up.length, 'improving'] : steady.length >= down.length ? [steady.length, 'steady'] : [down.length, 'down'];
  return t(`${count === 1 ? '1' : '{count}'} of ${judged === 1 ? '1 exercise' : '{total} exercises'} ${trend}`, { count, total: judged });
}

function subline({ groups, judged }, periodText) {
  if (!judged) return t('A trend needs 4 sessions of the same exercise in the period.');
  const rest = [[groups.steady.length, groups.steady.length === 1 ? '1 steady' : '{count} steady'], [groups.down.length, '{count} down']].filter(([count]) => count);
  const counts = groups.up.length && rest.length ? `${rest.map(([count, text]) => t(text, { count })).join(', ')}. ` : '';
  return `${counts}${t('Your first sessions against your latest, {period}.', { period: periodText })}`;
}

function Weeks({ weeks }) {
  const { columns, average, before } = weeks;
  const stat = (value, label, previous) => <div><strong>{formatValue(value)} {t(label)}</strong><span>{previous === null ? t('a week') : t('a week, {value} before', { value: formatValue(previous) })}</span></div>;
  return <section className="progress-weeks" aria-label={t('Training weeks')}><h3>{t('Training weeks')}</h3>
    {average ? <div className="progress-stats">{stat(average.days, average.days === 1 ? 'day' : 'days', before?.days ?? null)}{stat(average.sets, average.sets === 1 ? 'set' : 'sets', before?.sets ?? null)}</div>
      : <p className="progress-sub">{t('Averages start after your first full week.')}</p>}
    <WeeksChart columns={columns} />
  </section>;
}

function Muscles({ muscles, periodWeeks }) {
  const { rows, weeks, compared } = muscles;
  const longest = Math.max(1, ...rows.map(row => Math.max(row.perWeek ?? row.current, row.before ?? 0)));
  return <section aria-label={t('Sets by muscle')}><h3>{t('Sets by muscle')}</h3>
    <table className="progress-muscles"><thead><tr><th scope="col"><span className="sr-only">{t('Muscle')}</span></th><td />{weeks ? <th scope="col">{t('Per week')}</th> : null}<th scope="col">{t('This week')}</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.muscle}><th scope="row">{muscleName(row.muscle)}</th>
        <td><span className="progress-track"><i style={{ width: `${(row.perWeek ?? row.current) / longest * 100}%` }} />{compared ? <b style={{ left: `${row.before / longest * 100}%` }} /> : null}</span></td>
        {weeks ? <td>{formatValue(row.perWeek)}</td> : null}<td>{row.current}</td></tr>)}</tbody></table>
    <p className="progress-sub">{t('Each set counts once, for its main muscle.')}{compared ? ` ${t('White mark: the {count} weeks before.', { count: periodWeeks })}` : ''}</p>
  </section>;
}

function Bests({ bests, all, onExpand, onOpen }) {
  if (!bests.length) return null;
  return <section className="progress-bests" aria-label={t('New bests')}><h3>{t('New bests')}</h3>
    <ul>{(all ? bests : bests.slice(0, ROWS)).map(({ key, exercise, metric, point, previous }) => <li key={key}><button type="button" onClick={() => onOpen(key)}>
      <time dateTime={point.date}>{workoutDate(point.date)}</time>
      <span><strong>{exercise.label}</strong><small>{t(metric.label)} {formatMeasured(point.value, metric)}{previous === null ? '' : `, ${t('was {value}', { value: formatValue(previous, metric) })}`}</small></span>
      <b>{setText(point.set, exercise.measure)}</b></button></li>)}</ul>
    {bests.length > ROWS && !all ? <button type="button" className="progress-action" onClick={onExpand}>{t('Show {count} more', { count: bests.length - ROWS })}</button> : null}
  </section>;
}

function Method({ truncated }) {
  return <details className="progress-method"><summary>{t('How this is calculated')}</summary>
    <p>{t('Only working sets count, never warmups. Two workouts on one day are one session.')}</p>
    <p>{t('Estimated 1RM is weight × (1 + reps / 30), from the best set of the session.')}</p>
    <p>{t('The change compares the middle value of your first 3 sessions and of your last 3. With 4 or 5 sessions it uses 2 and 2.')}</p>
    <p>{t('Improving or down means at least 2.5% for weight, 1 rep, 1 kg of assistance or added weight, or 5% for holds. Less is steady.')}</p>
    <p>{t('Weekly averages leave out the current week, because it is not finished.')}</p>
    {truncated ? <p>{t('Based on your most recent 20,000 sets.')}</p> : null}
  </details>;
}

function Placeholder() {
  return <div className="training-progress" role="status" aria-label={t('Loading progress...')}><div className="progress-skeleton" aria-hidden="true"><i /><i /><i />{Array.from({ length: 6 }, (_, index) => <b key={index} />)}</div></div>;
}

export function TrainingProgress({ userId, today, sessions, view, onViewChange, onOpenWorkout, notice }) {
  const language = useLanguage();
  const { rows, truncated, error, retry } = useTrainingHistory(userId, sessions);
  const root = useRef(null), back = useRef(null), pane = useRef(null), returnTo = useRef(null);
  const [width, setWidth] = useState(0);
  const wide = width >= WIDE, chart = wide ? (width < 1000 ? 56 : 72) : width >= ROOMY ? 160 : width && width < 320 ? 44 : 64;
  const range = PROGRESS_RANGES.find(item => item.key === view.range) || PROGRESS_RANGES[1], periodText = t(range.period);
  const period = useMemo(() => progressWindow(range.key, today), [range.key, today]);
  const sets = useMemo(() => rows ? countedSets(rows, today) : null, [rows, today]);
  // Exercise names depend on the language.
  const exercises = useMemo(() => sets ? buildExercises(sets) : [], [sets, language]);
  const overview = useMemo(() => progressOverview(exercises, period), [exercises, period]);
  const bests = useMemo(() => recentBests(exercises, period), [exercises, period]);
  const weeks = useMemo(() => trainingWeeks(sets || [], period), [sets, period]);
  const muscles = useMemo(() => muscleSets(sets || [], period), [sets, period]);
  const ready = Boolean(sets);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return undefined;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ready]);

  const all = PROGRESS_GROUPS.flatMap(key => overview.groups[key]);
  const chosen = all.find(summary => summary.exercise.key === view.exercise);
  const selected = chosen || (wide ? all[0] : null), detailOnly = Boolean(!wide && view.open && chosen);

  // The open exercise is one step in browser history, so the back gesture closes it.
  useEffect(() => {
    const close = () => onViewChange(previous => ({ ...previous, open: false }));
    window.addEventListener('popstate', close);
    return () => {
      window.removeEventListener('popstate', close);
      if (window.history.state?.progressExercise) window.history.replaceState({}, '');
    };
  }, [onViewChange]);
  const open = key => {
    if (!wide) { returnTo.current = { key, scroll: window.scrollY }; window.history.pushState({ progressExercise: true }, ''); }
    onViewChange(previous => ({ ...previous, exercise: key, open: !wide }));
    // Far down the page the panel's chart is out of view, and the click would seem to do nothing.
    if (wide && pane.current?.getBoundingClientRect().top < 0) pane.current.scrollIntoView({ block: 'start' });
  };
  const close = () => window.history.state?.progressExercise ? window.history.back() : onViewChange(previous => ({ ...previous, open: false }));
  useLayoutEffect(() => {
    if (detailOnly) { window.scrollTo(0, 0); back.current?.focus({ preventScroll: true }); return; }
    if (!returnTo.current) return;
    const { key, scroll } = returnTo.current;
    returnTo.current = null;
    const restore = () => { window.scrollTo(0, scroll); [...(root.current?.querySelectorAll('[data-exercise]') || [])].find(row => row.dataset.exercise === key)?.focus({ preventScroll: true }); };
    restore();
    // The browser may apply its own scroll position after the history step.
    requestAnimationFrame(restore);
  }, [detailOnly]);

  if (!sets) return error ? <div className="training-progress"><p role="alert" className="progress-note">{t(error)} <button type="button" className="progress-action" onClick={retry}>{t('Try again')}</button></p></div> : <Placeholder />;
  if (!sets.length) return <div className="training-progress"><div className="progress-empty"><p>{t('Your progress appears here after your first workout.')}</p></div></div>;

  const setRange = key => onViewChange(previous => ({ ...previous, range: key }));
  // Kept with the view, so returning from an exercise or a workout finds the same list.
  const expanded = view.expanded || {}, expand = key => onViewChange(previous => ({ ...previous, expanded: { ...previous.expanded, [key]: true } }));
  const bestsList = <Bests bests={bests} all={expanded.bests} onExpand={() => expand('bests')} onOpen={open} />;
  const ranges = <div className="progress-ranges" role="group" aria-label={t('Period')}>{PROGRESS_RANGES.map(item => <button key={item.key} type="button" aria-pressed={item.key === range.key} onClick={() => setRange(item.key)}>{t(wide ? item.label : item.short)}</button>)}</div>;
  const detail = selected ? <ExerciseProgress key={selected.exercise.key} summary={selected} window={period} periodText={periodText} spanText={t(range.span)} wide={wide} onOpenWorkout={onOpenWorkout} onShowAll={() => setRange('all')} /> : null;
  const active = all.length > overview.groups.idle.length, trained = sets.some(set => !period.from || set.performed_on >= period.from);
  return <section ref={root} className={`training-progress${wide ? ' is-wide' : ''}`} aria-label={t('Training progress')} style={{ '--progress-spark': `${chart}px` }}>
    {error ? <p role="alert" className="progress-note">{t('This may be out of date.')} {t(error)} <button type="button" className="progress-action" onClick={retry}>{t('Try again')}</button></p> : null}
    {notice ? <p role="alert" className="progress-note">{t(notice)}</p> : null}
    {detailOnly ? <div className="progress-detail"><div className="progress-detail-bar"><button ref={back} type="button" className="progress-back" onClick={close}><ArrowLeft size={18} aria-hidden="true" />{t('Back')}</button>{ranges}</div>{detail}</div> : <>
      <header className="progress-head">{ranges}<div>{active ? <><h2>{headline(overview)}</h2><p>{subline(overview, periodText)}</p></>
        : <><h2>{t(range.weeks === 4 ? 'No workouts in the last 4 weeks' : 'No workouts in the last 12 weeks')}</h2>{range.key === 'all' ? null : <p><button type="button" className="progress-action" onClick={() => setRange('all')}>{t('Show all time')}</button></p>}</>}</div></header>
      <div className="progress-main">
        <div className="progress-side"><Ledger groups={overview.groups} selected={wide ? selected?.exercise.key : null} chart={chart} expanded={expanded} onExpand={expand} onOpen={open} />{wide ? bestsList : null}</div>
        {wide ? <div ref={pane} className="progress-pane">{detail}</div> : null}
      </div>
      {trained ? <div className="progress-totals"><Weeks weeks={weeks} />{muscles.rows.length ? <Muscles muscles={muscles} periodWeeks={range.weeks} /> : null}</div> : null}
      {wide ? null : bestsList}
      <Method truncated={truncated} />
    </>}
  </section>;
}
