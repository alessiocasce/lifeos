import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Search, Dumbbell, Repeat2, Plus, X } from 'lucide-react';
import { TrainingSheet } from './TrainingSheet';
import { ExerciseCategoryPicker } from './ExerciseCategoryPicker';
import { getLanguage, t } from '../i18n';
import { exerciseCatalog, exerciseIdentityKey, normalizeExerciseText, resolveExercise, searchCustomExercises, searchExercises } from '../utils/exerciseCatalog';
import { useExerciseHistory } from '../hooks/useExerciseHistory';
import { trainingExerciseLabel as exerciseLabel } from '../utils/workoutCompletion';

const equipmentLabels = { barbell:'Barbell',dumbbell:'Dumbbell',smith:'Smith machine',machine:'Machine',cable:'Cable',
  bodyweight:'Bodyweight',assisted_machine:'Assisted machine',ez_bar:'EZ bar',landmine:'Landmine',plate:'Plate',
  kettlebell:'Kettlebell',trap_bar:'Trap bar',sled:'Sled',rope:'Rope',boxing_bag:'Boxing bag',unspecified:'Unspecified' };

export function ExerciseSelector({ value, exerciseId=null, onCommit, language=getLanguage(), inputLabel=t('Exercise'), templatePlan=null, compact=false, emptyLabel=t('Choose exercise'), triggerIcon: TriggerIcon=Search, buttonLabel }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [custom, setCustom] = useState(false);
  const [view, setView] = useState('catalog');
  const [panelHeight, setPanelHeight] = useState(400);
  const showPlan = view === 'plan';
  const hasPlan = Boolean(templatePlan?.length);
  const planContent = useRef(null);
  const planScroll = useRef(null);
  const savedPlanScroll = useRef(0);
  const anotherExercise = useRef(null);
  const backButton = useRef(null);
  const hasOpenedCatalog = useRef(false);
  const trigger = useRef(null);
  const requestClose = useRef(null);
  const search = useRef(null);
  const list = useRef(null);
  const categories = [...new Set(exerciseCatalog.filter(e => e.active).map(e => e.category))];
  const history = useExerciseHistory(open);
  // Retired catalog names still resolve in old sets, but are no longer offered.
  const recent = history.recent.map(set => ({ set, exercise: resolveExercise(set) })).filter(({ exercise }) => !exercise || exercise.active).slice(0,5);
  const matches = searchExercises(query,category,500);
  const browsing = !query.trim() && !category;
  const showRecent = browsing && recent.length > 0;
  const recentKeys = new Set(showRecent ? recent.map(({ set }) => exerciseIdentityKey(set)) : []);
  const customs = category ? [] : searchCustomExercises(history.customs,query)
    .filter(name => !recentKeys.has(exerciseIdentityKey({ exercise: name, exercise_id: null }))).slice(0,20);
  // Typing a standard name under "Other exercise" offers the standard one first, so its sets count.
  const typedStandard = custom && query.trim() ? resolveExercise(query) : null;
  const knownCustom = customs.some(name => normalizeExerciseText(name) === normalizeExerciseText(query));

  const close = () => {
    requestClose.current?.();
  };
  const commit = exercise => { onCommit(exercise); close(); };
  const begin = () => {
    setQuery(''); setCategory(''); setCustom(false); setView(hasPlan ? 'plan' : 'catalog');
    setPanelHeight(hasPlan ? templatePlan.length * 52 + 62 : Math.min(640,window.innerHeight * .65));
    savedPlanScroll.current = 0; hasOpenedCatalog.current = false; setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const measure = () => setPanelHeight(showPlan ? planContent.current?.scrollHeight || 114 : Math.min(640,(window.visualViewport?.height || window.innerHeight) * .65));
    const observer = new ResizeObserver(measure);
    if (planContent.current) observer.observe(planContent.current);
    window.visualViewport?.addEventListener('resize',measure);
    window.addEventListener('resize',measure);
    measure();
    return () => { observer.disconnect(); window.visualViewport?.removeEventListener('resize',measure); window.removeEventListener('resize',measure); };
  },[open,showPlan]);
  const openCatalog = () => {
    savedPlanScroll.current = planScroll.current?.scrollTop || 0;
    if (!hasOpenedCatalog.current && list.current) list.current.scrollTop = 0;
    hasOpenedCatalog.current = true;
    setView('catalog');
  };
  const back = () => setView('plan');
  useEffect(() => {
    if (open && !showPlan && hasPlan) backButton.current?.focus({preventScroll:true});
  },[open,showPlan,hasPlan]);
  useEffect(() => {
    if (!open || !showPlan || !hasOpenedCatalog.current) return;
    const restore = () => { if (planScroll.current) planScroll.current.scrollTop = savedPlanScroll.current; anotherExercise.current?.focus({preventScroll:true}); };
    const timeout = setTimeout(restore,window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220);
    return () => clearTimeout(timeout);
  },[open,showPlan]);
  const navigate = event => {
    if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key)) return;
    const buttons = [...list.current.querySelectorAll('[data-exercise-option]')].filter(button => button.getClientRects().length);
    if (!buttons.length) return;
    event.preventDefault();
    const current = buttons.indexOf(document.activeElement);
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length-1
      : Math.max(0,Math.min(buttons.length-1,current+(event.key === 'ArrowDown' ? 1 : -1)));
    buttons[index]?.focus();
  };
  const row = exercise => <button key={exercise.id} type="button" data-exercise-option
    aria-label={exerciseLabel({exercise_id:exercise.id},language)} aria-pressed={exerciseId===exercise.id}
    className={`exercise-catalog-option flex min-h-16 w-full items-center gap-3 border-b border-white/5 px-4 py-3 text-left outline-none focus-visible:bg-white/10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-400 ${exerciseId===exercise.id ? 'bg-white/[0.06]' : 'hover:bg-white/[0.04]'}`}
    onClick={() => commit({exercise:exercise.name_en,exercise_id:exercise.id})}>
    <span className="min-w-0 flex-1"><span className="block break-words text-base font-medium text-zinc-100">{exerciseLabel({exercise_id:exercise.id},language)}</span>
      <span className="mt-1 block text-xs text-zinc-400">{t(equipmentLabels[exercise.equipment] || exercise.equipment)}</span></span>
    {exerciseId===exercise.id ? <Check size={18} className="shrink-0 text-zinc-200" /> : null}
  </button>;

  const customRow = name => { const chosen = !exerciseId && value === name; return <button key={`custom:${name}`} type="button" data-exercise-option
    aria-label={name} aria-pressed={chosen}
    className={`exercise-catalog-option flex min-h-16 w-full items-center gap-3 border-b border-white/5 px-4 py-3 text-left outline-none focus-visible:bg-white/10 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-400 ${chosen ? 'bg-white/[0.06]' : 'hover:bg-white/[0.04]'}`}
    onClick={() => commit({exercise:name,exercise_id:null})}>
    <span className="min-w-0 flex-1"><span className="block break-words text-base font-medium text-zinc-100">{name}</span>
      <span className="mt-1 block text-xs text-zinc-400">{t('Custom exercise')}</span></span>
    {chosen ? <Check size={18} className="shrink-0 text-zinc-200" /> : null}
  </button>; };

  return <div className="min-w-0">
    {buttonLabel ? <button ref={trigger} type="button" className="training-exercise-add-trigger" aria-label={inputLabel} aria-haspopup="dialog" aria-expanded={open} aria-hidden={open || undefined} onClick={begin}><Plus size={18} />{buttonLabel}</button> : <div aria-hidden={open || undefined} className={compact ? 'training-exercise-row' : 'flex min-h-12 min-w-0 items-center gap-2 border-b border-white/15'}>
      {compact ? <Dumbbell size={25} /> : <TriggerIcon size={17} className="shrink-0 text-zinc-400" />}
      <button ref={trigger} type="button" aria-label={inputLabel} aria-haspopup="dialog" aria-expanded={open}
        className="exercise-trigger min-h-12 min-w-0 flex-1 bg-transparent text-left text-base font-medium text-zinc-100"
        onClick={begin}><span>{exerciseLabel({exercise:value,exercise_id:exerciseId},language) || emptyLabel}</span><span aria-hidden="true">{compact ? <Repeat2 size={22} /> : <ChevronDown size={18} />}</span></button>
    </div>}
    {open && <TrainingSheet title={showPlan ? 'Choose exercise' : 'All exercises'} ariaLabel="Choose exercise" onBack={!showPlan && hasPlan ? back : undefined} backRef={backButton} onClose={() => setOpen(false)} requestCloseRef={requestClose} triggerRef={trigger} className={`training-picker-sheet${showPlan ? '' : ' training-picker-catalog-sheet'}`}>
      <div className="training-picker-viewport" data-view={view} style={{height:panelHeight}}>
      <div ref={planScroll} className="training-picker-view training-picker-plan" aria-hidden={!showPlan} inert={!showPlan ? '' : undefined}>
        <div ref={planContent} className="training-exercise-plan" role="group" aria-label={t('Workout exercises')}>{(templatePlan || []).map((exercise,index) => <button key={exercise.exercise_id || exercise.exercise} type="button" className="training-row" aria-pressed={exerciseId ? exercise.exercise_id === exerciseId : exercise.exercise === value} onClick={() => commit({ exercise: exercise.exercise, exercise_id: exercise.exercise_id || null })}><span className="training-exercise-number">{String(index+1).padStart(2,'0')}</span><span className="min-w-0 flex-1 break-words text-left">{exerciseLabel(exercise,language)}</span>{(exerciseId ? exercise.exercise_id === exerciseId : exercise.exercise === value) ? <Check size={19} /> : null}</button>)}<button ref={anotherExercise} type="button" className="training-row training-another-exercise" onClick={openCatalog}><Plus size={20} />{t('Choose another exercise')}</button></div>
      </div>
      <div className="training-picker-view training-picker-catalog" aria-hidden={showPlan} inert={showPlan ? '' : undefined}>
      <div className="exercise-catalog-controls">
        <label className="exercise-catalog-search"><Search size={18} className="shrink-0 text-zinc-400" />
          <input ref={search} aria-label={t(custom ? 'Enter exercise name' : 'Search exercises...')} value={query} onChange={e => { setQuery(e.target.value); if (list.current) list.current.scrollTop = 0; }}
            placeholder={t(custom ? 'Enter exercise name' : 'Search exercises...')} className="h-12 min-w-0 w-full bg-transparent text-base outline-none"
            onKeyDown={e => { if (e.key==='ArrowDown') navigate(e); if(e.key==='Enter') {e.preventDefault();const found=resolveExercise(query);
              if(custom && query.trim() && !found?.active)commit({exercise:query.trim(),exercise_id:null});
              else if(found?.active)commit({exercise:found.name_en,exercise_id:found.id});
            } }} />
        </label>
        {!custom ? <ExerciseCategoryPicker value={category} categories={categories} onChange={next => { setCategory(next); if (list.current) list.current.scrollTop = 0; }} /> : null}
        <button type="button" className="exercise-picker-keyboard-close icon-button" aria-label={t('Close')} onPointerDown={event => event.preventDefault()} onClick={close}><X size={20} /></button>
      </div>
      <div ref={list} role="group" aria-label={t('Exercise suggestions')} onKeyDown={navigate} onPointerDown={event => { if (event.target.closest('[data-exercise-option]')) event.preventDefault(); }} onMouseDown={event => { if (event.target.closest('[data-exercise-option]')) event.preventDefault(); }} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {custom ? <>{typedStandard?.active ? row(typedStandard) : null}<button type="button" data-exercise-option disabled={!query.trim()} onClick={() => commit({exercise:query.trim(),exercise_id:null})} className="min-h-16 w-full px-4 text-left font-medium disabled:text-zinc-500">{t('Use custom exercise')}</button></>
          : <>{showRecent ? <><div role="group" aria-label={t('Recent')}><h3 className="px-4 pb-1 pt-4 text-xs text-zinc-400">{t('Recent')}</h3>{recent.map(({ set, exercise }) => exercise ? row(exercise) : customRow(set.exercise))}</div></> : null}
            {customs.length ? <div role="group" aria-label={t('Your exercises')}><h3 className="px-4 pb-1 pt-4 text-xs text-zinc-400">{t('Your exercises')}</h3>{customs.map(customRow)}</div> : null}
            {(showRecent || customs.length) && matches.length ? <h3 className="px-4 pb-1 pt-5 text-xs text-zinc-400">{t('All exercises')}</h3> : null}
            {matches.filter(e => !recentKeys.has(`catalog:${e.id}`)).map(row)}
            {!matches.length && !customs.length ? <p className="px-4 py-8 text-sm text-zinc-400">{t('No matching exercises')}</p> : null}
            {query.trim() && !knownCustom ? <button type="button" data-exercise-option aria-label={t('Use custom exercise')} className="exercise-keyboard-custom min-h-16 w-full px-4 text-left" onClick={() => commit({ exercise: query.trim(), exercise_id: null })}><span className="block text-sm text-zinc-400">{t('Use custom exercise')}</span><span className="block text-base">{query.trim()}</span></button> : null}</>}
      </div>
      <footer className="shrink-0 border-t border-white/10 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">
        <button type="button" onClick={() => {setCustom(!custom);setQuery('');}} className="min-h-12 w-full rounded border border-white/15 text-sm font-medium">{t(custom ? 'Choose from catalog' : 'Other exercise')}</button>
      </footer>
      </div></div>
    </TrainingSheet>}
  </div>;
}
