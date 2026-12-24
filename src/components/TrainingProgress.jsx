import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { t, useLanguage } from '../i18n';
import { useTrainingHistory } from '../hooks/useTrainingHistory';
import { buildExercises, countedSets, muscleSets, PROGRESS_GROUPS, PROGRESS_RANGES, progressOverview, progressWindow, recentBests, trainingWeeks } from '../utils/trainingProgress';
import { ExerciseProgress } from './ExerciseProgress';
import { ProgressHub, ProgressPage } from './ProgressPages';
import '../styles/trainingProgress.css';

const WIDE = 860, ROOMY = 600;

function headline({ groups, judged }) {
  if (!judged) return t('Not enough sessions for a trend yet');
  const { up, steady, down } = groups;
  const [count, trend] = up.length ? [up.length, 'improving'] : steady.length >= down.length ? [steady.length, 'steady'] : [down.length, 'down'];
  return t(`${count === 1 ? '1' : '{count}'} of ${judged === 1 ? '1 exercise' : '{total} exercises'} ${trend}`, { count, total: judged });
}

function subline({ groups, judged }, periodText, shared) {
  if (!judged) return t('A trend needs 4 sessions of the same exercise, {period}.', { period: periodText });
  const rest = [[groups.steady.length, groups.steady.length === 1 ? '1 steady' : '{count} steady'], [groups.down.length, '{count} down']].filter(([count]) => count);
  const counts = groups.up.length && rest.length ? `${rest.map(([count, text]) => t(text, { count })).join(', ')}. ` : '';
  return `${counts}${t(shared ? 'First sessions against the latest, {period}.' : 'Your first sessions against your latest, {period}.', { period: periodText })}`;
}

function Placeholder() {
  return <div className="training-progress" role="status" aria-label={t('Loading progress...')}><div className="progress-skeleton" aria-hidden="true"><i /><i /><i />{Array.from({ length: 6 }, (_, index) => <b key={index} />)}</div></div>;
}

export function TrainingProgress({ userId, sessions, ...view }) {
  return <ProgressView {...useTrainingHistory(userId, sessions)} {...view} />;
}

// `owner` is the member whose shared workouts are shown in Community; without it the page
// is the reader's own. `steps` lets Community keep each opened page in its own history:
// { entry, focusKey, push(view, focusKey), back(), restore() }.
export function ProgressView({ rows, truncated, error, retry, today, view, onViewChange, onOpenWorkout, notice, owner, steps }) {
  const shared = Boolean(owner);
  const language = useLanguage();
  const root = useRef(null), back = useRef(null), returnTo = useRef(null), lastPage = useRef(null);
  const [width, setWidth] = useState(0);
  const wide = width >= WIDE, chart = wide ? (width < 1000 ? 72 : 160) : width >= ROOMY ? 160 : width && width < 320 ? 44 : 64;
  const range = PROGRESS_RANGES.find(item => item.key === view.range) || PROGRESS_RANGES[1], periodText = t(shared && range.key === 'all' ? 'in the whole log' : range.period);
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

  // Verdicts never look back more than 12 weeks; the period then only adds the longer change.
  const trendRange = range.weeks && range.weeks < 12 ? range : PROGRESS_RANGES[1];
  const chosen = PROGRESS_GROUPS.flatMap(key => overview.groups[key]).find(summary => summary.exercise.key === view.exercise);
  // On a wide screen the overview stays beside the open page; on a narrow one each step covers the last.
  const showsExercise = Boolean(view.open && chosen), onPage = Boolean(!wide && view.page), beside = useRef(wide);
  beside.current = wide;

  // A page and an exercise are one step each in browser history, so the back gesture closes them.
  useEffect(() => {
    if (shared) return undefined;
    const step = () => onViewChange(previous => previous.open ? { ...previous, open: false } : beside.current ? previous : { ...previous, page: null });
    window.addEventListener('popstate', step);
    return () => {
      window.removeEventListener('popstate', step);
      if (window.history.state?.progressStep) window.history.replaceState({}, '');
    };
  }, [onViewChange, shared]);
  const pushStep = () => window.history.pushState({ progressStep: true }, '');
  const openPage = page => {
    if (steps) { steps.push({ page, open: false, exercise: null }, `page:${page}`); return; }
    if (!wide) pushStep();
    // Kept with the view, so Back finds the place even after visiting a workout.
    onViewChange(previous => ({ ...previous, page, open: false, hubScroll: wide ? 0 : window.scrollY }));
  };
  const open = key => {
    if (steps) { steps.push({ page: view.page, open: true, exercise: key }, `exercise:${key}`); return; }
    returnTo.current = { key, scroll: window.scrollY };
    pushStep();
    onViewChange(previous => ({ ...previous, exercise: key, open: true }));
  };
  const close = () => steps ? steps.back() : window.history.state?.progressStep ? window.history.back() : onViewChange(previous => previous.open ? { ...previous, open: false } : { ...previous, page: null });
  const restore = (scroll, selector) => {
    const apply = () => { window.scrollTo(0, scroll); root.current?.querySelector(selector)?.focus({ preventScroll: true }); };
    apply();
    // The browser may apply its own scroll position after the history step.
    requestAnimationFrame(apply);
  };
  // Community scrolls to the place kept with this step; a newly opened page starts at Back.
  useEffect(() => {
    if (!steps || !ready) return;
    steps.restore();
    if (!steps.focusKey) back.current?.focus({ preventScroll: true });
  }, [steps?.entry, ready]);
  useLayoutEffect(() => {
    if (steps) return;
    if (showsExercise) { window.scrollTo(0, 0); back.current?.focus({ preventScroll: true }); return; }
    if (!returnTo.current) return;
    const { key, scroll } = returnTo.current;
    returnTo.current = null;
    restore(scroll, `[data-exercise="${CSS.escape(key)}"]`);
  }, [showsExercise]);
  useLayoutEffect(() => {
    if (steps) return;
    const left = lastPage.current;
    lastPage.current = onPage ? view.page : null;
    if (onPage && !left && !showsExercise) { window.scrollTo(0, 0); back.current?.focus({ preventScroll: true }); }
    if (!onPage && left && !wide) restore(view.hubScroll || 0, `[data-page="${left}"]`);
  }, [onPage]);

  if (!sets) return error ? <div className="training-progress"><p role="alert" className="progress-note">{t(error)} <button type="button" className="progress-action" onClick={retry}>{t('Try again')}</button></p></div> : <Placeholder />;
  if (!sets.length) return <div className="training-progress"><div className="progress-empty"><p>{t(shared ? 'No progress to show yet.' : 'Your progress appears here after your first workout.')}</p></div></div>;

  const setRange = key => onViewChange(previous => ({ ...previous, range: key }));
  const page = view.page || (wide ? PROGRESS_GROUPS.find(key => ['up', 'steady', 'down'].includes(key) && overview.groups[key].length) || 'other' : null);
  const place = PROGRESS_RANGES.indexOf(range);
  // The method is the same for every period.
  const ranges = page === 'method' && !showsExercise ? null : <div className="progress-ranges" role="group" aria-label={t('Period')} style={{ '--place': place }}>{PROGRESS_RANGES.map(item => <button key={item.key} type="button" aria-pressed={item === range} onClick={() => setRange(item.key)}>{t(wide ? item.label : item.short)}</button>)}</div>;
  const active = PROGRESS_GROUPS.some(key => key !== 'idle' && overview.groups[key].length), trained = sets.some(set => !period.from || set.performed_on >= period.from);
  const title = active ? <><h2>{headline(overview)}</h2><p>{subline(overview, t(trendRange.period), shared)}</p></>
    : <><h2>{t(range.weeks === 4 ? 'No workouts in the last 4 weeks' : 'No workouts in the last 12 weeks')}</h2>{range.key === 'all' ? null : <p><button type="button" className="progress-action" onClick={() => setRange('all')}>{t('Show all time')}</button></p>}</>;
  const data = { overview, weeks, muscles, bests, trained };
  const bar = <div className="progress-detail-bar"><button ref={back} type="button" className="progress-back" onClick={close}><ArrowLeft size={18} aria-hidden="true" />{t('Back')}</button>{wide ? null : ranges}</div>;
  const whose = shared ? <p className="progress-owner">@{owner}</p> : null;
  const content = showsExercise ? <div className="progress-detail">{bar}{whose}<ExerciseProgress key={chosen.exercise.key} summary={chosen} window={period} periodText={periodText} spanText={t(range.span)} trendText={t(trendRange.span)} wide={wide} shared={shared} onOpenWorkout={onOpenWorkout} onShowAll={() => setRange('all')} /></div>
    : page ? <div key={page} className="progress-detail">{wide ? null : bar}{whose}<ProgressPage page={page} data={data} trendText={t(trendRange.period)} periodText={periodText} periodWeeks={range.weeks} chart={chart} periodName={t(range.short)} truncated={truncated} shared={shared} onOpen={open} /></div> : null;
  const overviewPage = <><header className="progress-head">{ranges}<div>{title}</div></header>
    {wide ? <div className="progress-split"><ProgressHub data={data} current={page} onOpen={openPage} /><div className="progress-stage">{content}</div></div> : <ProgressHub data={data} onOpen={openPage} />}</>;
  return <section ref={root} className={`training-progress${wide ? ' is-wide' : ''}`} aria-label={t('Training progress')} style={{ '--progress-spark': `${chart}px` }}>
    {error ? <p role="alert" className="progress-note">{t('This may be out of date.')} {t(error)} <button type="button" className="progress-action" onClick={retry}>{t('Try again')}</button></p> : null}
    {notice ? <p role="alert" className="progress-note">{t(notice)}</p> : null}
    {wide || !content ? overviewPage : content}
  </section>;
}
