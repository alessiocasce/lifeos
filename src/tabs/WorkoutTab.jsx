import { getLocale, formatDate } from '../i18n';
import { t } from '../i18n';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronRight,
  ChevronDown,
  ClipboardList,
  Dumbbell,
  History,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
  MoreHorizontal, Settings2, Minus, Flag, CloudOff, RotateCcw,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useId, useMemo, useState, useRef } from 'react';
import { useLocalDay } from '../hooks/useLocalDay';
import { localDate } from '../utils/date';
import { addDays } from '../utils/date';
import { weekDates } from '../utils/workoutHistoryFilter';
import { useWorkoutDraft } from '../hooks/useWorkoutDraft';
import { TrainingSheet } from '../components/TrainingSheet';
import { ConfirmationDialog } from '../components/ConfirmationDialog';
import { useDestructiveConfirmation } from '../hooks/useDestructiveConfirmation';
import { prefillWorkoutTargets, nextSupersetExercise, nextWorkoutDraft } from '../utils/workoutPrefill';
import { workoutCompletionMetrics, completedTemplateExercises, formatSetResult, formatTrainingNumber as formatNumber, setMeasure, workoutRepsLabel, workoutWeightLabel, trainingExerciseLabel } from '../utils/workoutCompletion';
import { useOlderExerciseSessions } from '../hooks/usePreviousPerformance';
import { TrainingProgress } from '../components/TrainingProgress';
import { countLabel } from '../components/SharedWorkout';
import { workoutApi } from '../services/lifeosApi';
import { friendlyWorkoutError } from '../utils/workoutOutbox';
import { readProgressView, reopensProgress, writeProgressView } from '../utils/progressView';
import { exerciseIdentityKey, resolveExercise } from '../utils/exerciseCatalog';
import { isDurationMeasure } from '../utils/trainingMetrics';
import { ShareWorkoutButton, WorkoutHighlights } from '../components/WorkoutHighlights';
import { useTrainingHistory } from '../hooks/useTrainingHistory';
import { useWakeLock } from '../hooks/useWakeLock';
import { workoutHighlights } from '../utils/workoutHighlights';
import { formatDay } from '../utils/format';
import { WorkoutRestTimer } from '../components/WorkoutRestTimer';
import { useWorkoutHistoryFilter } from '../hooks/useWorkoutHistoryFilter';
import { ExerciseSelector } from '../components/ExerciseSelector';
import { formatTemplateTarget, TrainingQuickStart, TemplateAppearanceEditor, TemplateExerciseDrafts, TrainingTemplateIcon } from '../components/TrainingTemplates';
import { TEMPLATE_COLORS, normalizeTemplateAppearance } from '../utils/templateAppearance';
import { emptySetDraft, isForgottenWorkout, lastWorkoutActivity, readExerciseDraft, writeWorkoutDraft, withDraftBaseline, hasWorkoutDraftEdits, draftHasEdits, acknowledgeWorkoutCompletion, isWorkoutCompletionAcknowledged, readCompletionTemplate, writeCompletionTemplate } from '../utils/workoutContinuity';
import { useLifeOS } from '../context/LifeOSContext';
import '../styles/trainingStart.css';
import '../styles/trainingActive.css';

const WARMUP_SET_NUMBER_OFFSET = 1000;
const exerciseLabel = value => trainingExerciseLabel(value, getLocale().startsWith('it') ? 'it' : 'en') || t('Unknown exercise');

export function WorkoutTab() {
  const today = useLocalDay();
  const liveConfirmation = useDestructiveConfirmation();
  const {
    authUser,
    activeWorkoutSession,
    createWorkoutTemplate,
    createWorkoutTemplateExercise,
    saveWorkoutTemplateDraft,
    createWorkoutSession,
    createWorkoutSet,
    deleteWorkoutTemplate,
    deleteWorkoutSession,
    deleteWorkoutSet,
    endWorkoutSession,
    setActiveWorkoutId,
    setUnsavedWork,
    syncWorkoutSets,
    updateWorkoutSession,
    updateWorkoutSet,
    retainHistoryWorkout,
    workoutSessions,
    workoutSessionsError,
    workoutSessionsStatus,
    workoutHistory,
    loadMoreWorkoutSessions,
    reloadWorkoutSessions,
    reloadWorkoutTemplates,
    workoutTemplates,
    workoutTemplatesError,
    workoutTemplatesStatus,
  } = useLifeOS();

  const [sessionForm, setSessionForm] = useState({ name: '', notes: '' });
  const [showCustomSession, setShowCustomSession] = useState(false);
  const creatingSession = useRef(false);
  const closeNewWorkout = useRef(null);
  const [setForm, setSetForm, draftStorageUnavailable] = useWorkoutDraft(authUser?.id, activeWorkoutSession);
  const savingSetRef = useRef(false);
  const [editingSetId, setEditingSetId] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [savingSet, setSavingSet] = useState(false);
  const [savingEditId, setSavingEditId] = useState(null);
  const [deletingSetId, setDeletingSetId] = useState(null);
  const [savingSession, setSavingSession] = useState(false);
  const [endingSessionId, setEndingSessionId] = useState(null);
  const [deletingSessionId, setDeletingSessionId] = useState(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [formError, setFormError] = useState('');
  const [startingTemplateId, setStartingTemplateId] = useState(null);
  const [lastSavedSetId, setLastSavedSetId] = useState(null);
  // Read from the workout itself, so an edit or a deletion is reflected at once.
  const lastSavedSet = activeWorkoutSession?.workout_sets?.find(set => set.id === lastSavedSetId) || null;
  const [trainingView, setTrainingView] = useState(() => reopensProgress(authUser?.id) ? 'progress' : 'live');
  const [progressView, setProgressView] = useState(() => readProgressView(authUser?.id));
  const [progressError, setProgressError] = useState('');
  const [openedFromProgress, setOpenedFromProgress] = useState(false);
  useEffect(() => {
    writeProgressView(authUser?.id, progressView, trainingView === 'progress');
    return () => writeProgressView(authUser?.id, progressView, false);
  }, [authUser?.id, progressView, trainingView]);
  // Progress can open a workout older than the loaded history.
  const openProgressWorkout = async workoutId => {
    setProgressError('');
    if (workoutId === activeWorkoutSession?.id && !activeWorkoutSession.ended_at) { setTrainingView('live'); return; }
    try {
      const row = workoutSessions.find(session => session.id === workoutId) || await workoutApi.get(workoutId);
      if (!row) throw new Error('This workout no longer exists.');
      retainHistoryWorkout?.(workoutId, row);
      setOpenedFromProgress(true);
      setHistorySessionId(workoutId); setTrainingView('history');
    } catch (error) { setProgressError(friendlyWorkoutError(error).message || 'This workout could not be opened.'); }
  };
  const selectHistoryWorkout = id => {
    if (id === null && openedFromProgress) setTrainingView('progress');
    setOpenedFromProgress(false);
    setHistorySessionId(id);
  };
  const [historySessionId, setHistorySessionId] = useState(null);
  const [historyFilters, setHistoryFilters] = useState({ mode: 'all', week: today, day: null, templateId: '', open: false });
  const historyListScroll = useRef(0);
  const historyLeave = useRef(action => { action?.(); return true; });
  const templateLeave = useRef(action => { action?.(); return true; });
  const [templateSetup, setTemplateSetup] = useState(null);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [dismissedCompletion, setDismissedCompletion] = useState(null);
  const completionDismissed = activeWorkoutSession?.ended_at && (dismissedCompletion === `${authUser?.id}:${activeWorkoutSession.id}`
    || isWorkoutCompletionAcknowledged(authUser?.id, activeWorkoutSession.id));
  const openTemplateSetup = (template) => {
    setTemplateSetup({ ...template, ...normalizeTemplateAppearance(template.id ? template : { color_key: 'blue', icon_key: 'dumbbell', ...template }), notes: template.notes || '' });
    setTrainingView('manage');
  };
  const appearance = normalizeTemplateAppearance(activeWorkoutSession?.template_appearance || workoutTemplates.find(row => row.id === activeWorkoutSession?.template_id));
  const selectExerciseDraft = (exercise, session = activeWorkoutSession) => {
    const identity = { exercise: exercise.exercise, exercise_id: exercise.exercise_id || resolveExercise(exercise)?.id || null };
    const restored = session?.id === activeWorkoutSession?.id && exerciseIdentityKey(setForm) === exerciseIdentityKey(identity) ? setForm
      : readExerciseDraft(authUser?.id, session?.id, identity);
    const previous = restored || { ...emptySetDraft(), ...identity };
    let next = prefillWorkoutTargets({ ...previous, ...identity, set_number: previous.is_warmup ? getNextWarmupSetNumber(session, identity) : getNextSetNumber(session, identity) },
      getPreviousPerformance(workoutSessions, session, identity)?.sets,
      { savedSet: getLastWorkingSet(session, identity), targetReps: getPlannedExercise(session, identity)?.target_reps });
    if (!restored) next = withDraftBaseline(next);
    if (!session?.ended_at) writeWorkoutDraft(authUser?.id, session?.id, next);
    if (session?.id === activeWorkoutSession?.id) setSetForm(next);
  };
  const chooseExercise = exercise => { setLastSavedSetId(null); setFormError(''); selectExerciseDraft(exercise); };

  const todaysSessions = useMemo(() => workoutSessions.filter((session) => session.performed_on === today), [workoutSessions, today]);
  const olderSessions = useOlderExerciseSessions({ userId: authUser?.id, session: activeWorkoutSession?.ended_at ? null : activeWorkoutSession,
    exercise: setForm, enabled: trainingView === 'live' && Boolean(workoutHistory?.hasMore) });
  const previousPerformance = useMemo(
    () => getPreviousPerformance([...workoutSessions, ...olderSessions.sessions.filter(row => !workoutSessions.some(session => session.id === row.id))], activeWorkoutSession, setForm),
    [activeWorkoutSession, setForm.exercise, setForm.exercise_id, workoutSessions, olderSessions],
  );
  const nextSetNumber = useMemo(
    () => getNextSetNumber(activeWorkoutSession, setForm),
    [activeWorkoutSession, setForm.exercise, setForm.exercise_id],
  );
  const visibleTemplatePlan = useMemo(
    () => buildPersistedTemplatePlan(activeWorkoutSession),
    [activeWorkoutSession],
  );
  // History that arrives after the exercise was chosen fills a form that is still blank.
  useEffect(() => {
    if (!olderSessions.sessions.length || !previousPerformance) return;
    setSetForm(previous => {
      if (previous.weight !== '' || previous.reps !== '' || draftHasEdits(previous)) return previous;
      return withDraftBaseline(prefillWorkoutTargets(previous, previousPerformance.sets));
    });
  }, [olderSessions]);

  useEffect(() => {
    setSetForm((prev) => ({
      ...prev,
      set_number: prev.is_warmup ? getNextWarmupSetNumber(activeWorkoutSession, prev) : nextSetNumber,
    }));
  }, [activeWorkoutSession, nextSetNumber, setForm.is_warmup, setSetForm]);

  useEffect(() => {
    if (!activeWorkoutSession || activeWorkoutSession.ended_at) {
      setEditingSetId(null);
      setEditForm(null);
    }
  }, [activeWorkoutSession]);

  useEffect(() => {
    setUnsavedWork(
      'workout-set',
      Boolean(activeWorkoutSession && !activeWorkoutSession.ended_at && (savingSet || editForm || draftHasEdits(setForm) || hasWorkoutDraftEdits(authUser?.id, activeWorkoutSession.id))),
      'save current workout set first',
    );
    return () => setUnsavedWork('workout-set', false);
  }, [activeWorkoutSession, setForm, setUnsavedWork, savingSet, editForm, authUser?.id]);

  useWakeLock(Boolean(activeWorkoutSession && !activeWorkoutSession.ended_at) && trainingView === 'live');

  const startWorkout = async (event) => {
    event.preventDefault();
    if (creatingSession.current || savingSession || startingTemplateId) return;
    setFormError('');

    if (!sessionForm.name.trim()) {
      setFormError(t("Workout name is required."));
      return;
    }

    creatingSession.current = true;
    setSavingSession(true);
    let completed = false;
    try {
      const createdAt = new Date();
      await createWorkoutSession({
        name: sessionForm.name.trim(),
        performed_on: localDate(0, createdAt),
        started_at: createdAt.toISOString(),
        template_id: null,
        template_snapshot: [],
        notes: sessionForm.notes.trim(),
      });
      completed = true;
      closeNewWorkout.current?.();
    } catch (error) {
      setFormError(error.message || t("Failed to start workout session."));
    } finally {
      if (!completed) { creatingSession.current = false; setSavingSession(false); }
    }
  };

  const fillLoggerFromTemplateExercise = (exercise, session = activeWorkoutSession) => {
    if (!exercise) return;
    selectExerciseDraft(exercise, session);
  };
  useEffect(() => {
    if (!activeWorkoutSession || setForm.exercise) return;
    const first = buildPersistedTemplatePlan(activeWorkoutSession)?.exercises?.[0] || activeWorkoutSession.workout_sets?.[0];
    if (first) fillLoggerFromTemplateExercise(first);
  }, [activeWorkoutSession?.id, setForm.exercise]);

  const startFromTemplate = async (templateId) => {
    if (startingTemplateId || savingSession) return;
    const template = workoutTemplates.find((item) => item.id === templateId);
    if (!template) return;
    if (!template.workout_template_exercises?.length) { openTemplateSetup(template); return; }

    setFormError('');
    setStartingTemplateId(templateId);
    try {
      const exercises = sortTemplateExercises(template.workout_template_exercises ?? []);
      const templateSnapshot = exercises.map((exercise, index) => ({
        exercise: exercise.exercise,
        exercise_id: resolveExercise(exercise)?.id || null,
        exercise_order: Number(exercise.exercise_order) || index + 1,
        notes: exercise.notes ?? '',
        target_sets: exercise.target_sets ?? null,
        target_reps: exercise.target_reps ?? null,
        superset_with_next: Boolean(exercise.superset_with_next) && index < exercises.length - 1,
      }));
      const created = await createWorkoutSession({
        name: getUniqueSessionName(template.name, todaysSessions),
        performed_on: today,
        started_at: new Date().toISOString(),
        template_id: template.id,
        template_snapshot: templateSnapshot,
        notes: '',
      });
      if (exercises[0]) fillLoggerFromTemplateExercise(exercises[0], created);
    } catch (error) {
      setFormError(error.message || t("Failed to start from template."));
    } finally {
      setStartingTemplateId(null);
    }
  };

  const submitSet = async (event) => {
    event.preventDefault();
    if (savingSetRef.current) return;
    setFormError('');

    if (activeWorkoutSession?.ended_at) {
      setFormError(t('Edit completed workouts in History.'));
      return;
    }

    const resolvedSetNumber = setForm.is_warmup
      ? getNextWarmupSetNumber(activeWorkoutSession, setForm)
      : getNextSetNumber(activeWorkoutSession, setForm);
    const resolvedForm = { ...setForm, set_number: resolvedSetNumber };
    const validationError = validateSetForm(resolvedForm, activeWorkoutSession);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const weight = parseSetWeight(setForm);
    const reps = parseInteger(setForm.reps);
    const rpe = parseOptionalDecimal(setForm.rpe);
    savingSetRef.current = true;
    setSavingSet(true);
    try {
      const createdSet = await createWorkoutSet({
        workout_id: activeWorkoutSession.id,
        exercise: setForm.exercise.trim(),
        exercise_id: setForm.exercise_id,
        set_number: resolvedSetNumber >= WARMUP_SET_NUMBER_OFFSET && !setForm.is_warmup
          ? getNextSetNumber(activeWorkoutSession, setForm)
          : resolvedSetNumber,
        is_warmup: Boolean(setForm.is_warmup),
        weight,
        reps,
        rpe,
        performed_at: new Date().toISOString(),
        notes: setForm.notes.trim(),
      });
      const projectedSession = {
        ...activeWorkoutSession,
        workout_sets: [...(activeWorkoutSession.workout_sets ?? []), createdSet],
      };
      const nextDraft = withDraftBaseline(nextWorkoutDraft(setForm, previousPerformance?.sets,
        createdSet, getNextSetNumber(projectedSession, setForm), getPlannedExercise(activeWorkoutSession, setForm)?.target_reps));
      writeWorkoutDraft(authUser?.id, activeWorkoutSession.id, nextDraft);
      setSetForm(nextDraft);
      setLastSavedSetId(createdSet.id);
      const partner = createdSet.is_warmup ? null : nextSupersetExercise(visibleTemplatePlan?.exercises || [], normalizeExercise(setForm), normalizeExercise,
        exercise => getNextSetNumber(projectedSession, exercise) - 1);
      if (partner) selectExerciseDraft(partner, projectedSession);
    } catch (error) {
      setFormError(error.message || t("Failed to save set."));
    } finally {
      savingSetRef.current = false;
      setSavingSet(false);
    }
  };

  const beginEdit = (set) => {
    if (activeWorkoutSession?.ended_at) {
      setFormError(t('Edit completed workouts in History.'));
      return;
    }

    setEditingSetId(set.id);
    setEditForm({
      id: set.id,
      exercise: set.exercise,
      exercise_id: set.exercise_id || null,
      set_number: set.set_number,
      weight: String(set.weight),
      reps: String(set.reps),
      rpe: set.rpe === null || set.rpe === undefined ? '' : String(set.rpe),
      is_warmup: Boolean(set.is_warmup),
      notes: set.notes ?? '',
    });
  };

  const saveEdit = async (setId) => {
    setFormError('');

    if (activeWorkoutSession?.ended_at) {
      setFormError(t('Edit completed workouts in History.'));
      return;
    }

    const resolvedSetNumber = resolveEditSetNumber(editForm, activeWorkoutSession, setId);
    const resolvedEditForm = { ...editForm, set_number: resolvedSetNumber };
    const validationError = validateSetForm(resolvedEditForm, activeWorkoutSession);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSavingEditId(setId);
    try {
      await updateWorkoutSet(setId, {
        exercise: editForm.exercise.trim(),
        exercise_id: editForm.exercise_id || null,
        set_number: resolvedSetNumber,
        is_warmup: Boolean(editForm.is_warmup),
        weight: parseSetWeight(editForm),
        reps: parseInteger(editForm.reps),
        rpe: parseOptionalDecimal(editForm.rpe),
        notes: editForm.notes.trim() || null,
      });
      setEditingSetId(null);
      setEditForm(null);
    } catch (error) {
      setFormError(error.message || t("Failed to update set."));
    } finally {
      setSavingEditId(null);
    }
  };

  const removeSet = setId => liveConfirmation.ask({ title: 'Delete set?', message: 'Delete this set?', label: 'Delete set', action: async () => {
    setDeletingSetId(setId); setFormError('');
    try { await deleteWorkoutSet(setId); }
    finally { setDeletingSetId(null); }
  } });

  const finishSession = async (sessionId, endedAt) => {
    setEndingSessionId(sessionId);
    setFormError('');
    try { await endWorkoutSession(sessionId, endedAt); }
    finally { setEndingSessionId(null); }
  };
  const endSession = (session) => {
    if (endingSessionId || savingSetRef.current) return;
    const unsaved = editForm || draftHasEdits(setForm) || hasWorkoutDraftEdits(authUser?.id, session.id);
    liveConfirmation.ask({ title: 'End this workout?', label: 'Finish workout',
      message: unsaved ? 'You have a set that is not saved. It will be lost if you finish now.'
        : session.workout_sets?.length ? 'You can reopen it from the next screen.' : 'No sets have been logged in this workout.',
      reversible: !unsaved, action: () => finishSession(session.id) });
  };
  const endOpenSession = (session) => {
    if (endingSessionId) return;
    const forgotten = isForgottenWorkout(session);
    liveConfirmation.ask({ title: 'End this workout?', label: 'Finish workout',
      message: forgotten ? 'It will be closed at the time of its last recorded activity.' : 'You can still edit it in History.',
      reversible: true, action: () => finishSession(session.id, forgotten ? new Date(lastWorkoutActivity(session)).toISOString() : undefined) });
  };
  const reopenSession = async (session) => {
    await updateWorkoutSession(session.id, { ended_at: null });
    setActiveWorkoutId(session.id);
  };

  const removeSession = async (sessionId) => {
    if (deleteConfirmId !== sessionId) {
      setDeleteConfirmId(sessionId);
      return;
    }

    setDeletingSessionId(sessionId);
    setFormError('');
    try {
      await deleteWorkoutSession(sessionId);
      setDeleteConfirmId(null);
    } catch (error) {
      setFormError(error.message || t("Failed to delete workout session."));
    } finally {
      setDeletingSessionId(null);
    }
  };

  return (
    <div className={`grid min-w-0 grid-cols-12 gap-3 overflow-x-clip pb-4 ${activeWorkoutSession && !activeWorkoutSession.ended_at && trainingView === 'live' ? 'training-active' : ''}`} style={{ '--workout-accent': TEMPLATE_COLORS[appearance.color_key] }}>
      {liveConfirmation.dialog}
      <div role="group" aria-label={t("Training view")} className="training-views col-span-12 flex gap-1 border-b border-white/10">
        {[['live', 'Live'], ['history', 'History'], ['progress', 'Progress'], ['manage', 'Manage']].map(([view, label]) => (
          <button key={view} type="button" aria-pressed={trainingView === view} disabled={templateBusy} onClick={() => { if (view !== trainingView) historyLeave.current(() => templateLeave.current(() => { setOpenedFromProgress(false); setProgressView(previous => ({ ...previous, page: null, open: false })); setTrainingView(view); })); }} className={`min-h-11 text-sm font-medium ${trainingView === view ? 'border-b-2 border-zinc-200 text-zinc-100' : 'text-zinc-400'}`}>
            {t(label)}
          </button>
        ))}
      </div>
      {draftStorageUnavailable ? <p role="status" className="col-span-12 text-sm text-amber-300">{t("Device storage is unavailable. Keep this screen open until your set is saved.")}</p> : null}
      <div className={`col-span-12 min-w-0 ${trainingView === 'manage' ? '' : 'hidden'}`}>
        {workoutTemplatesError ? <p role="alert" className="mb-3 text-sm text-red-300">{t(workoutTemplatesError)}</p> : null}
        <TemplateManager key={authUser?.id || 'guest'} onBusyChange={setTemplateBusy} setup={templateSetup} leaveRef={templateLeave} reloadWorkoutTemplates={reloadWorkoutTemplates} saveWorkoutTemplateDraft={saveWorkoutTemplateDraft}
          createWorkoutTemplate={createWorkoutTemplate} createWorkoutTemplateExercise={createWorkoutTemplateExercise}
          deleteWorkoutTemplate={deleteWorkoutTemplate} workoutTemplates={workoutTemplates}
          workoutTemplatesStatus={workoutTemplatesStatus} />
      </div>
      {trainingView === 'manage' ? null : trainingView === 'progress' ? <TrainingProgress key={authUser?.id || 'guest'} userId={authUser?.id} today={today} sessions={workoutSessions} view={progressView} onViewChange={setProgressView} onOpenWorkout={openProgressWorkout} notice={progressError} /> : trainingView === 'history' ? (
        <WorkoutHistory
          sessions={workoutSessions}
          activeSession={activeWorkoutSession}
          selectedId={historySessionId}
          filters={historyFilters}
          onFilterChange={setHistoryFilters}
          onSelect={selectHistoryWorkout}
          backLabel={openedFromProgress ? 'Back to Progress' : 'Back to History'}
          listScroll={historyListScroll}
          leaveRef={historyLeave}
          onResume={() => historyLeave.current(() => setTrainingView('live'))}
          pagination={workoutHistory}
          onLoadMore={loadMoreWorkoutSessions}
          onRetry={reloadWorkoutSessions}
          status={workoutSessionsStatus}
          error={workoutSessionsError}
        />
      ) : activeWorkoutSession?.ended_at && !completionDismissed ? (
        <WorkoutCompleted key={`${authUser?.id}:${activeWorkoutSession.id}`} session={activeWorkoutSession} onReopen={() => reopenSession(activeWorkoutSession)} onBack={() => {
          acknowledgeWorkoutCompletion(authUser?.id, activeWorkoutSession.id);
          setDismissedCompletion(`${authUser?.id}:${activeWorkoutSession.id}`);
          setActiveWorkoutId(null); setFormError('');
        }} />
      ) : activeWorkoutSession && !activeWorkoutSession.ended_at ? (
        <>
          <ActiveWorkoutHeader
            key={activeWorkoutSession.id}
            activeSession={activeWorkoutSession}
            appearance={appearance}
            onUpdate={updateWorkoutSession}
            onDelete={() => removeSession(activeWorkoutSession.id)}
            confirmDelete={deleteConfirmId === activeWorkoutSession.id}
            onOptionsClosed={() => setDeleteConfirmId(null)}
            deleting={deletingSessionId === activeWorkoutSession.id}
            error={formError}
            ending={endingSessionId === activeWorkoutSession.id || savingSet}
          />

          <div className="col-span-12 grid min-w-0 gap-4">
            <div className="grid min-w-0 gap-4">
              <SetLogger
                key={activeWorkoutSession.id}
                activeSession={activeWorkoutSession}
                plan={visibleTemplatePlan}
                formError={formError}
                onSetSubmit={submitSet}
                previousPerformance={previousPerformance}
                previousStatus={olderSessions.status}
                savingSet={savingSet}
                lastSavedSet={lastSavedSet}
                setFormValue={setForm}
                updateSetForm={(field, value) => {
                  if (field === 'exercise_selection') { chooseExercise(value); return; }
                  setSetForm((prev) => {
                  if (field === 'is_warmup') {
                    return prefillWorkoutTargets({
                      ...prev,
                      is_warmup: value,
                      set_number: value
                        ? getNextWarmupSetNumber(activeWorkoutSession, prev)
                        : getNextSetNumber(activeWorkoutSession, prev),
                    }, previousPerformance?.sets, { savedSet: getLastWorkingSet(activeWorkoutSession, prev) });
                  }
                  return { ...prev, [field]: value };
                }); }}
              />


              <TodaySetsLog
                activeSession={activeWorkoutSession}
                onSync={syncWorkoutSets}
                selectedExercise={setForm}
                beginEdit={beginEdit}
                deletingSetId={deletingSetId}
                editForm={editForm}
                editingSetId={editingSetId}
                onDeleteSet={removeSet}
                onSaveEdit={saveEdit}
                savingEditId={savingEditId}
                setEditForm={setEditForm}
                setEditingSetId={setEditingSetId}
                workoutSessionsStatus={workoutSessionsStatus}
              />
              <button type="button" className="training-end" disabled={Boolean(endingSessionId) || savingSet} onClick={() => endSession(activeWorkoutSession)}><Flag size={22} />{t('End Workout')}</button>
            </div>

          </div>
        </>
      ) : (
        <>
          <div className="col-span-12 grid gap-3 xl:grid-cols-[minmax(0,760px)_1fr]">
            <WorkoutStart
              formError={showCustomSession ? '' : formError}
              error={workoutSessionsError}
              sessions={workoutSessions.filter(session => !session.ended_at)}
              templates={workoutTemplates}
              templatesStatus={workoutTemplatesStatus}
              templatesError={workoutTemplatesError}
              busy={savingSession || Boolean(startingTemplateId)}
              startingTemplateId={startingTemplateId}
              endingSessionId={endingSessionId}
              onContinue={setActiveWorkoutId}
              onEnd={endOpenSession}
              onStartFromTemplate={startFromTemplate}
              onSetupTemplate={openTemplateSetup}
              onStartEmpty={() => setShowCustomSession(value => !value)}
              emptyOpen={showCustomSession}
            />
          </div>
        </>
      )}
      {showCustomSession ? <TrainingSheet title="New workout" className="training-new-workout" requestCloseRef={closeNewWorkout} busy={savingSession} onClose={() => { setShowCustomSession(false); setSessionForm({name:'',notes:''}); setFormError(''); creatingSession.current = false; setSavingSession(false); }}>
        <form aria-label={t('New workout')} className="training-new-workout-form" onSubmit={startWorkout}>
          <fieldset disabled={savingSession} className="training-new-workout-fields">
            <label className="training-new-workout-name">
              <span>{t('Workout name')}</span>
              <input name="workout-name" type="text" autoComplete="off" value={sessionForm.name} aria-invalid={Boolean(formError && !sessionForm.name.trim())} aria-describedby={formError ? 'new-workout-error' : undefined} onChange={event => setSessionForm(v => ({ ...v, name: event.target.value }))} />
            </label>
            {formError ? <p id="new-workout-error" role="alert" className="training-new-workout-error">{formError}</p> : null}
            <div className="training-new-workout-actions">
              <button type="submit" className="training-new-workout-start" disabled={savingSession}>{savingSession ? <Loader2 size={18} className="animate-spin" /> : <Plus size={18} />}{t(savingSession ? 'Starting' : 'Start workout')}</button>
            </div>
          </fieldset>
        </form>
      </TrainingSheet> : null}
    </div>
  );
}

function ActiveWorkoutHeader({ activeSession, appearance, ending, onUpdate, onDelete, onOptionsClosed, confirmDelete, deleting, error }) {
  const [sheet, setSheet] = useState(null);
  const [details, setDetails] = useState({ name: activeSession.name, performed_on: activeSession.performed_on });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const closeOptions = useRef(null);
  const closeDetails = useRef(null);
  const ended = Boolean(activeSession.ended_at);
  const save = async (event) => {
    event.preventDefault();
    if (busy || !details.name.trim() || !isValidDate(details.performed_on)) return;
    setBusy(true); setFailure('');
    try { await onUpdate(activeSession.id, { name: details.name.trim(), performed_on: details.performed_on }); closeDetails.current?.(); }
    catch (e) { setFailure(e.message); }
    finally { setBusy(false); }
  };
  return <section className="training-workout-header col-span-12">
    <span className="training-workout-icon"><TrainingTemplateIcon iconKey={appearance.icon_key} size={36} /></span>
    <div className="min-w-0 flex-1"><h2>{activeSession.name}</h2><p><span className={ended ? 'status-dot offline' : 'status-dot'} />{t(ended ? 'Session complete' : 'Workout in progress')}</p></div>
    <WorkoutRestTimer session={activeSession} />
    <button type="button" className="training-options" aria-label={t('Workout options')} title={t('Workout options')} disabled={ending} onClick={() => setSheet('options')}><MoreHorizontal size={24} /></button>
    {sheet === 'options' ? <TrainingSheet title="Workout options" onClose={() => { setSheet(null); onOptionsClosed(); }} requestCloseRef={closeOptions} busy={deleting}>
      <button type="button" className="training-row" onClick={() => { setDetails({ name: activeSession.name, performed_on: activeSession.performed_on }); closeOptions.current?.(() => setSheet('edit')); }}><Pencil size={21} /><span>{t('Edit workout details')}</span><ChevronRight size={18} /></button>
      {confirmDelete ? <p className="text-sm text-red-200">{t('This permanently deletes this workout and all its sets.')}</p> : null}
      <button type="button" className="training-row text-red-400" disabled={deleting} onClick={onDelete}><Trash2 size={21} />{t(confirmDelete ? 'Confirm Delete Session' : 'Delete workout')}</button>
      {error ? <p role="alert">{error}</p> : null}
    </TrainingSheet> : null}
    {sheet === 'edit' ? <TrainingSheet title="Edit workout details" onClose={() => setSheet(null)} requestCloseRef={closeDetails} busy={busy}><form className="grid gap-4" onSubmit={save}>
      <CompactField label={t('Name')} value={details.name} onChange={name => setDetails(v => ({ ...v, name }))} />
      <CompactField label={t('Date')} type="date" value={details.performed_on} onChange={performed_on => setDetails(v => ({ ...v, performed_on }))} />
      {failure ? <p role="alert">{failure}</p> : null}
      <button className="primary-button min-h-12" disabled={busy || !details.name.trim() || !isValidDate(details.performed_on)}>{t('Save changes')}</button>
    </form></TrainingSheet> : null}
  </section>;
}

function WorkoutStart({ formError, error, sessions, templates, templatesStatus, templatesError, busy, startingTemplateId, endingSessionId, onContinue, onEnd, onStartFromTemplate, onSetupTemplate, onStartEmpty, emptyOpen }) {
  return <section className="training-start h-fit min-w-0">
    {formError ? <p role="alert" className="px-3 py-2 text-sm text-red-300">{t(formError)}</p> : null}
    <div className="training-start-content">
      <div className="training-start-main">
        <header className="training-intro">
          <div className="training-intro-top">
            <span className="training-intro-icon"><Dumbbell size={30} strokeWidth={2.6} /></span>
            <h2>{t('Start your workout')}</h2>
          </div>
          <p>{t('Choose a template below or start from scratch.')}</p>
        </header>
        {sessions.map(session => <div key={session.id} role="group" aria-label={session.name} className="training-open-workout">
          <span className="min-w-0 flex-1"><strong>{session.name}</strong><small>{t('Still open')} · {formatDate(session.performed_on)} · {countLabel(session.workout_sets?.length || 0, 'set', 'sets')}</small></span>
          <button type="button" disabled={busy || Boolean(endingSessionId)} onClick={() => onContinue(session.id)}>{t('Continue')}</button>
          <button type="button" className="is-end" disabled={busy || Boolean(endingSessionId)} onClick={() => onEnd(session)}>{endingSessionId === session.id ? <Loader2 size={15} className="animate-spin" /> : null}{t('Finish')}</button>
        </div>)}
        <TrainingQuickStart templates={templates} status={templatesStatus} error={templatesError}
          busy={busy} startingId={startingTemplateId} onStart={onStartFromTemplate} onSetup={onSetupTemplate} />
      </div>
      <button type="button" onClick={onStartEmpty} disabled={busy} aria-expanded={emptyOpen}
        aria-label={t('Start Empty Workout')} aria-description={t('Build your workout as you go')} className="training-empty-card"
      ><span className="training-empty-icon"><Plus size={27} strokeWidth={1.6} /></span><span className="training-template-copy"><span className="training-template-name">{t("Start empty workout")}</span><span className="training-template-detail">{t('Build your workout as you go')}</span></span><ChevronRight size={20} className="training-template-chevron" aria-hidden="true" /></button>
      {error ? <p className="data-text text-[11px] text-red-300">{t(error)}</p> : null}
    </div>
  </section>;
}

function formatTemplateManagerError(error, fallback) {
  const message = String(error?.message ?? '');
  const normalized = message.toLowerCase();
  if (error?.code === '23505' || normalized.includes('duplicate key') || normalized.includes('unique constraint')) {
    if (message.includes('workout_templates_user_id_name_key')) {
      return 'A template with this name already exists.';
    }
    if (message.includes('workout_template_exercises_template_id_exercise_order_key')) {
      return 'Exercise order changed. Try moving it again.';
    }
    return 'This template item already exists.';
  }
  if (normalized.includes('row-level security')) {
    return 'You can only change your own templates.';
  }
  return message || fallback;
}

const templateExerciseDetails = row => ({ notes: row.notes || '', target_sets: row.target_sets ?? null,
  target_reps: row.target_reps ?? null, superset_with_next: Boolean(row.superset_with_next) });

function TemplateManager({ onBusyChange, leaveRef, reloadWorkoutTemplates, saveWorkoutTemplateDraft, setup,
  createWorkoutTemplate, createWorkoutTemplateExercise, deleteWorkoutTemplate, workoutTemplates, workoutTemplatesStatus }) {
  const deletion = useDestructiveConfirmation();
  const { setUnsavedWork } = useLifeOS();
  const mutationLock = useRef(false), allowNavigation = useRef(false), baseline = useRef(null);
  const creationProgress = useRef(null), setupTarget = useRef(null);
  const [editorId, setEditorId] = useState(null);
  const [templateForm, setTemplateForm] = useState({ name: '', notes: '', color_key: 'blue', icon_key: 'dumbbell' });
  const [newExercises, setNewExercises] = useState([]);
  const [editForm, setEditForm] = useState({ name: '', notes: '' });
  const [editExercises, setEditExercises] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [creationRecovery, setCreationRecovery] = useState(false);
  const [editRecovery, setEditRecovery] = useState(false);
  const isNew = editorId === 'new';
  const selected = workoutTemplates.find(row => row.id === editorId);
  const detailsOf = row => ({ name: row.name, notes: row.notes || '', ...normalizeTemplateAppearance(row) });
  const exerciseKey = rows => JSON.stringify(rows.map(row => ({ id: row.id || row.draft_id,
    exercise: row.exercise, exercise_id: row.exercise_id ?? null, ...templateExerciseDetails(row) })));
  const editDirty = Boolean(baseline.current && (JSON.stringify(detailsOf(baseline.current)) !== JSON.stringify(detailsOf(editForm))
    || exerciseKey(sortTemplateExercises(baseline.current.workout_template_exercises || [])) !== exerciseKey(editExercises)));
  const dirty = isNew ? Boolean(templateForm.name.trim() || newExercises.length || creationRecovery) : Boolean(editorId && (editDirty || editRecovery));
  const partial = creationRecovery || editRecovery;
  const clearFeedback = () => { setError(''); setNotice(''); };
  const openExisting = row => {
    baseline.current = { ...row, workout_template_exercises: (row.workout_template_exercises || []).map(exercise => ({ ...exercise })) };
    setEditorId(row.id); setEditForm(detailsOf(row));
    setEditExercises(sortTemplateExercises(row.workout_template_exercises || []).map(exercise => ({ ...exercise, draft_id: exercise.id })));
    setEditRecovery(false); clearFeedback();
  };
  const openNew = (initial = {}) => {
    setTemplateForm({ name: '', notes: '', color_key: 'blue', icon_key: 'dumbbell', ...initial });
    setNewExercises([]); creationProgress.current = null; setCreationRecovery(false);
    setEditRecovery(false); baseline.current = null; setEditorId('new'); clearFeedback();
  };
  const resetDraft = () => {
    if (isNew) openNew();
    else if (selected || baseline.current) openExisting(selected || baseline.current);
  };
  const requestLeave = (action, navigation = false) => {
    if (mutationLock.current || busy) return false;
    if (dirty) {
      deletion.ask({ title: partial ? 'Leave without finishing?' : 'Discard changes?',
        message: creationRecovery ? 'Your template exists, but some exercises are still unsaved. Leave anyway?'
          : editRecovery ? 'Some template changes may already be saved. Leave without finishing?'
            : 'You have unsaved template changes. Leave without saving them?',
        label: partial ? 'Leave' : 'Discard changes', action: () => { resetDraft(); allowNavigation.current = navigation; action?.(); } });
      return false;
    }
    action?.(); return true;
  };
  useEffect(() => {
    leaveRef.current = requestLeave;
    setUnsavedWork('training-template-edit', dirty || busy, 'Save template changes first.');
    const leaving = event => {
      if (allowNavigation.current) { allowNavigation.current = false; return; }
      if (dirty || mutationLock.current) { event.preventDefault(); requestLeave(event.detail?.proceed, true); }
    };
    const unload = event => { if (dirty || mutationLock.current) { event.preventDefault(); event.returnValue = ''; } };
    document.addEventListener('lifeos:before-navigate', leaving); window.addEventListener('beforeunload', unload);
    return () => {
      document.removeEventListener('lifeos:before-navigate', leaving); window.removeEventListener('beforeunload', unload);
      setUnsavedWork('training-template-edit', false); leaveRef.current = action => { action?.(); return true; };
    };
  }, [dirty, busy, editorId, selected, templateForm, newExercises, editForm, editExercises, creationRecovery, editRecovery, leaveRef, setUnsavedWork]);
  useEffect(() => {
    if (!setup) return;
    if (setup.id) openExisting(setup); else openNew(setup);
    const frame = requestAnimationFrame(() => { setupTarget.current?.scrollIntoView({ block: 'start' }); setupTarget.current?.querySelector('input')?.focus({ preventScroll: true }); });
    return () => cancelAnimationFrame(frame);
  }, [setup]);
  useEffect(() => { onBusyChange(busy); return () => onBusyChange(false); }, [busy, onBusyChange]);

  const create = async () => {
    if (!creationProgress.current) {
      const created = await createWorkoutTemplate(templateForm);
      creationProgress.current = { template: created, exercises: [...newExercises], saved: 0 };
    }
    const progress = creationProgress.current;
    let confirmed = [];
    if (creationRecovery) {
      const rows = await reloadWorkoutTemplates();
      const saved = rows?.find(row => row.id === progress.template.id);
      if (!saved) throw new Error('Template is unavailable. Reopen Manage before retrying.');
      confirmed = saved.workout_template_exercises || []; progress.saved = 0;
    }
    while (progress.saved < progress.exercises.length) {
      const exercise = progress.exercises[progress.saved];
      const existing = confirmed.find(row => Number(row.exercise_order) === progress.saved + 1);
      if (existing) {
        if (exerciseIdentityKey(existing) !== exerciseIdentityKey(exercise) || JSON.stringify(templateExerciseDetails(existing)) !== JSON.stringify(templateExerciseDetails(exercise))) throw new Error('Template exercises changed. Reopen Manage before retrying.');
      } else {
        const saved = await createWorkoutTemplateExercise({ template_id: progress.template.id, exercise: exercise.exercise,
          exercise_id: exercise.exercise_id ?? null, ...templateExerciseDetails(exercise), exercise_order: progress.saved + 1 });
        confirmed.push(saved);
      }
      progress.saved++;
    }
    // Read back the full template before entering the shared edit form.
    const rows = await reloadWorkoutTemplates();
    const saved = rows?.find(row => row.id === progress.template.id);
    if (!saved) throw new Error('Template is unavailable. Reopen Manage before retrying.');
    openExisting(saved);
    setNewExercises([]); creationProgress.current = null; setCreationRecovery(false);
  };
  const submit = async event => {
    event.preventDefault();
    if (mutationLock.current) return;
    clearFeedback();
    const details = isNew ? templateForm : editForm;
    if (!details.name.trim()) { setError(t('Template name is required.')); return; }
    mutationLock.current = true; setBusy(true);
    try {
      if (isNew) await create();
      else {
        const saved = await saveWorkoutTemplateDraft(editorId, { details: editForm, exercises: editExercises, baseline: baseline.current });
        openExisting(saved); setNotice('Template saved.');
      }
    } catch (failure) {
      if (isNew && creationProgress.current) {
        setCreationRecovery(true);
        setError(t(failure.message?.includes('Reopen Manage') ? failure.message : 'Your template was created, but some exercises could not be saved. Retry to finish.'));
      } else if (!isNew && failure.code === '23505' && !editRecovery) {
        // A taken name is rejected before anything is written, so keep editing normally.
        setError(formatTemplateManagerError(failure, 'Template changes were not saved.'));
      } else if (!isNew) {
        setEditRecovery(true);
        setError(t(failure.message?.includes('Reopen Manage') ? failure.message : 'Some changes may already be saved. Retry to finish.'));
      } else setError(formatTemplateManagerError(failure, 'Failed to create template.'));
    } finally { mutationLock.current = false; setBusy(false); }
  };
  const remove = () => deletion.ask({ title: 'Delete template?', message: 'Delete this template and its exercises? Existing workout snapshots are kept.', label: 'Delete template', action: async () => {
    if (mutationLock.current) return;
    mutationLock.current = true; setBusy(true);
    try { await deleteWorkoutTemplate(editorId); baseline.current = null; setEditorId(null); setEditRecovery(false); clearFeedback(); }
    finally { mutationLock.current = false; setBusy(false); }
  } });
  if (!editorId) return <section className="training-template-manager grid gap-3" aria-label={t('Your templates')}>
    <h2 className="training-manager-title">{t('Manage templates')}</h2>
    {!workoutTemplates.length && workoutTemplatesStatus === 'loading' ? <LoadingCard label={t('Loading templates')} /> : null}
    {!workoutTemplates.length && workoutTemplatesStatus === 'ready' ? <div className="training-templates-empty">
      <div className="training-templates-empty-mark" aria-hidden="true"><ClipboardList size={36} strokeWidth={1.4} /><span><Plus size={17} /></span></div>
      <div className="training-templates-empty-copy"><h3>{t('Create your first template')}</h3><p>{t('Save a routine to reuse in your next workout.')}</p></div>
      <button type="button" className="training-template-create is-primary" onClick={() => openNew()}><Plus size={18} />{t('Create template')}</button>
    </div> : null}
    {workoutTemplates.map(template => { const look = normalizeTemplateAppearance(template); return <button type="button" key={template.id} className="training-template-card" style={{ '--template-accent': TEMPLATE_COLORS[look.color_key] }} onClick={() => openExisting(template)}><span className="training-template-icon"><TrainingTemplateIcon iconKey={look.icon_key} size={32} /></span><span className="training-template-copy"><span className="training-template-name">{template.name}</span><span className="training-template-detail">{countLabel(template.workout_template_exercises?.length || 0, 'exercise', 'exercises')}</span></span><ChevronRight size={20} /></button>; })}
    {workoutTemplates.length > 0 ? <button type="button" className="training-template-create training-template-create-row" onClick={() => openNew()}><Plus size={18} />{t('Create template')}</button> : null}
  </section>;
  return <fieldset key={editorId} disabled={busy} aria-label={t('Workout template management')} className="training-template-manager grid min-w-0 gap-5">
    {deletion.dialog}
    <header className="training-manager-heading">
      <button type="button" className="training-manager-back" onClick={() => requestLeave(() => { setEditorId(null); clearFeedback(); })}><ChevronRight size={20} className="rotate-180" />{t('Your templates')}</button>
      <h2 className="training-manager-title">{t(isNew ? 'Create a new template' : 'Edit template')}</h2>
    </header>
    {error ? <p role="alert" className="text-sm text-red-300">{t(error)}</p> : null}
    {notice ? <p role="status" className="training-template-feedback">{t(notice)}</p> : null}
    {!isNew && !selected && workoutTemplatesStatus === 'ready' ? <p role="status" className="training-template-notes">{t('This template is unavailable.')}</p> : null}
    {(isNew || selected) && <form ref={setupTarget} aria-label={t(isNew ? 'Create workout template' : 'Edit template')} onSubmit={submit} className="training-template-create-form">
      <fieldset disabled={partial || busy} className="training-template-create-fields">
        <TemplateAppearanceEditor value={isNew ? templateForm : editForm} onChange={value => { if (isNew) setTemplateForm(value); else setEditForm(value); clearFeedback(); }} />
        <TemplateExerciseDrafts exercises={isNew ? newExercises : editExercises} onChange={rows => { if (isNew) setNewExercises(rows); else setEditExercises(rows); clearFeedback(); }} />
      </fieldset>
      <button type="submit" disabled={busy || (!isNew && !dirty)} className="training-template-create is-primary is-create">
        {busy ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}{t(busy ? 'Saving' : partial ? 'Retry' : isNew ? 'Create template' : 'Save template')}
      </button>
    </form>}
    {!isNew && selected && <button type="button" className="training-template-create is-primary is-delete" onClick={remove}><Trash2 size={16} />{t('Delete template')}</button>}
  </fieldset>;
}


function TargetControl({ label, value, step, onChange, whole = false, optional = false }) {
  const inputId = useId();
  const caretFrame = useRef(null);
  useEffect(() => () => cancelAnimationFrame(caretFrame.current), []);
  const moveCaret = event => {
    const input = event.currentTarget;
    const end = () => { if (document.activeElement === input) input.setSelectionRange(input.value.length,input.value.length); };
    end();
    cancelAnimationFrame(caretFrame.current);
    caretFrame.current = requestAnimationFrame(end);
  };
  const adjust = direction => {
    const number = Number(String(value).replace(',', '.')) || 0;
    onChange(String(Math.max(0, Math.round((number + direction * step) * 1000) / 1000)));
  };
  return <div className="training-target"><label htmlFor={inputId}>{label}</label><div>
    <button type="button" aria-label={t('Decrease') + ' ' + label} onClick={() => adjust(-1)}><Minus size={19} /></button>
    <input id={inputId} aria-label={label} inputMode={whole ? 'numeric' : 'decimal'} value={value} placeholder={optional ? '—' : '0'} onPointerUp={moveCaret} onClick={moveCaret} onKeyDown={() => cancelAnimationFrame(caretFrame.current)} onChange={e => onChange(e.target.value)} />
    <button type="button" aria-label={t('Increase') + ' ' + label} onClick={() => adjust(1)}><Plus size={19} /></button>
  </div></div>;
}

function RpeSelector({ value, onChange }) {
  const choices = ['', '6', '7', '8', '9', '10'];
  return <fieldset className="col-span-full min-w-0"><legend className="mb-2 text-sm">RPE</legend><div className="training-rpe">
    {choices.map(v => <button type="button" key={v} aria-label={v ? 'RPE ' + v : t('None')} aria-pressed={String(value ?? '') === v} onClick={() => onChange(String(value) === v ? '' : v)}>{v || t('None')}</button>)}
  </div>{value && !choices.includes(String(value)) ? <p className="mt-2 text-xs text-zinc-400">{t('Previous RPE: {value}. Kept unless changed.',{value})}</p> : null}</fieldset>;
}

function SetLogger({ activeSession, plan, formError, onSetSubmit, previousPerformance, previousStatus, savingSet, lastSavedSet, setFormValue, updateSetForm }) {
  const [options, setOptions] = useState(false);
  const ended = Boolean(activeSession?.ended_at);
  if (ended) return <p className="text-sm text-zinc-400">{t('Edit completed workouts in History.')}</p>;
  const measure = setMeasure(setFormValue);
  const planned = plan?.exercises || [];
  const plannedIndex = planned.findIndex(exercise => normalizeExercise(exercise) === normalizeExercise(setFormValue));
  return <section className="training-logger" aria-label={t('Workout set logger')}>
    <form onSubmit={onSetSubmit} aria-label={t('Log workout set')}>
      <fieldset disabled={savingSet} className="grid min-w-0 gap-3">
        <ExerciseSelector compact templatePlan={plan?.exercises} exerciseId={setFormValue.exercise_id} value={setFormValue.exercise}
          onCommit={value => updateSetForm('exercise_selection', value)} />
        <PlannedTarget plan={planned} index={plannedIndex} />
        <PreviousPerformanceCard key={exerciseIdentityKey(setFormValue)} performance={previousPerformance} status={previousStatus} />
        <div className={`grid gap-3 ${measure === 'minutes' ? '' : 'grid-cols-2'}`}>
          {measure === 'minutes' ? null : <TargetControl label={t(workoutWeightLabel(setFormValue))} value={setFormValue.weight} step={2.5} onChange={v => updateSetForm('weight', v)} />}
          <TargetControl label={t(workoutRepsLabel(setFormValue))} value={setFormValue.reps} step={measure === 'seconds' ? 5 : 1} whole onChange={v => updateSetForm('reps', v)} />
        </div>
        <div className="training-set-extras">
          <label className="training-warmup"><input type="checkbox" checked={setFormValue.is_warmup} onChange={e => updateSetForm('is_warmup', e.target.checked)} />{t('Warmup set')}</label>
          <button type="button" className="training-row training-surface" onClick={() => setOptions(true)}><Settings2 size={20} />{t('More options')}</button>
        </div>
        <button type="submit" disabled={savingSet || !setFormValue.exercise} className="training-save"><Plus size={25} />{t(savingSet ? 'Saving Set' : 'Save Set')}</button>
        {formError ? <p role="alert" className="text-sm text-red-300">{t(formError)}</p> : null}
        {lastSavedSet ? <p role="status" className="text-xs text-zinc-400">{t('Saved: ')}{exerciseLabel(lastSavedSet)} · {formatSetResult(lastSavedSet)}{lastSavedSet.pending ? ` · ${t('on this device, waiting to sync')}` : ''}</p> : null}
      </fieldset>
    </form>
    {options ? <TrainingSheet title="More options" onClose={() => setOptions(false)} busy={savingSet}>
      <fieldset disabled={savingSet} className="grid gap-4">
        <RpeSelector value={setFormValue.rpe} onChange={v => updateSetForm('rpe',v)} />
        <CompactField label={t('Set notes')} value={setFormValue.notes} onChange={v => updateSetForm('notes', v)} />
      </fieldset>
    </TrainingSheet> : null}
  </section>;
}

function PlannedTarget({ plan, index }) {
  const exercise = plan[index];
  if (!exercise) return null;
  const target = formatTemplateTarget(exercise);
  let first = index, last = index;
  while (first > 0 && plan[first - 1].superset_with_next) first -= 1;
  while (last < plan.length - 1 && plan[last].superset_with_next) last += 1;
  const partners = plan.slice(first, last + 1).filter((_, position) => first + position !== index);
  if (!target && !partners.length && !exercise.notes?.trim()) return null;
  return <div className="training-planned" role="note" aria-label={t('Plan for this exercise')}>
    {target ? <p><span>{t('Target')}</span> <strong>{target}</strong></p> : null}
    {partners.length ? <p><span>{t('Superset with')}</span> <strong>{partners.map(exerciseLabel).join(', ')}</strong></p> : null}
    {exercise.notes?.trim() ? <p>{exercise.notes}</p> : null}
  </div>;
}

function PreviousPerformanceCard({ performance, status }) {
  const empty = status === 'loading' ? 'Checking older workouts...' : status === 'error' ? 'Older workouts could not be checked.' : 'No previous sets recorded';
  return <details className="training-last training-surface" role="region" aria-label={t('Last time')}>
    <summary><History size={22} /><span>{t('Last time')}</span><time>{performance ? formatDate(performance.date) : '—'}</time><ChevronDown size={19} /></summary>
    <div className="px-4 pb-4">{performance ? <><p className="mb-3 text-xs text-zinc-400">{performance.sessionName}</p><HistoricalSets sets={performance.sets} /></> : <p className="text-sm text-zinc-400">{t(empty)}</p>}</div>
  </details>;
}

function HistoricalSets({ sets }) {
  return <div className="grid gap-2">{sortSetsForDisplay(sets).map((set) => (
    <div key={set.id} className={`grid min-w-0 grid-cols-[4rem_minmax(0,1fr)_auto] gap-x-2 text-sm ${isWarmupSet(set) ? 'text-zinc-400' : 'text-zinc-100'}`}>
      <span className="data-text whitespace-nowrap">{formatSetLabel(set, sets)}</span>
      <span className="data-text">{formatSetResult(set)}</span>
      {parseOptionalDecimal(set.rpe) !== null ? <span className="data-text text-xs text-zinc-400">{t("RPE ")}{formatRpe(set.rpe)}</span> : <span />}
      {set.notes?.trim() ? <p className="col-start-2 col-span-2 whitespace-pre-wrap break-words text-xs text-zinc-400">{set.notes}</p> : null}
    </div>
  ))}</div>;
}

const LastTime = ({ date, set, today }) => <small className="completion-last">{t('Last time, {day}: {set}', { day: formatDay(date, { today, inline: true }), set: formatSetResult(set) })}</small>;

function WorkoutCompleted({ session, onBack, onReopen }) {
  const [reopening, setReopening] = useState(false);
  const [reopenError, setReopenError] = useState('');
  const reopen = async () => {
    if (reopening) return;
    setReopening(true); setReopenError('');
    try { await onReopen(); } catch (error) { setReopenError(error.message); setReopening(false); }
  };
  const { authUser, workoutSessions, workoutTemplates, createWorkoutTemplate, createWorkoutTemplateExercise, reloadWorkoutTemplates } = useLifeOS();
  const today = useLocalDay(), history = useTrainingHistory(authUser?.id, workoutSessions);
  const highlights = useMemo(() => history.rows ? workoutHighlights(session, history.rows, today) : null, [session, history.rows, today]);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateSaved, setTemplateSaved] = useState(() => readCompletionTemplate(authUser?.id, session.id)?.done === true);
  const [templateError, setTemplateError] = useState('');
  const templateLock = useRef(false);
  const templatesRef = useRef(workoutTemplates);
  templatesRef.current = workoutTemplates;
  const pendingTemplate = useRef(readCompletionTemplate(authUser?.id, session.id));
  const rememberTemplate = done => writeCompletionTemplate(authUser?.id, session.id, { ...pendingTemplate.current, done });
  const saveTemplate = async () => {
    if (templateLock.current || templateSaved) return;
    const exercises = completedTemplateExercises(session);
    if (!exercises.length) return;
    templateLock.current = true; setSavingTemplate(true); setTemplateError('');
    try {
      let template = pendingTemplate.current;
      if (!template) {
        const names = new Set(workoutTemplates.map(row => row.name.trim().toLocaleLowerCase()));
        let name = session.name.trim();
        let suffix = 2;
        while (names.has(name.toLocaleLowerCase())) name = `${session.name.trim()} (${suffix++})`;
        template = await createWorkoutTemplate({ name, color_key: 'blue', icon_key: 'dumbbell' });
        pendingTemplate.current = { id: template.id, saved: [] };
        rememberTemplate(false);
      }
      const confirmed = templatesRef.current.find(row => row.id === template.id);
      for (const exercise of confirmed?.workout_template_exercises || []) {
        const key = exerciseIdentityKey(exercise);
        if (!pendingTemplate.current.saved.includes(key)) pendingTemplate.current.saved.push(key);
      }
      for (const exercise of exercises) {
        const key = exerciseIdentityKey(exercise);
        if (pendingTemplate.current.saved.includes(key)) continue;
        await createWorkoutTemplateExercise({ ...exercise, template_id: template.id });
        pendingTemplate.current.saved.push(key);
        rememberTemplate(false);
      }
      rememberTemplate(true); setTemplateSaved(true);
    } catch (error) {
      setTemplateError(error.message || t('Template could not be saved. Retry to finish it.'));
      // Refresh successful partial writes before offering a retry. Retry reuses
      // the same template and skips exercises already confirmed by the server.
      if (pendingTemplate.current) {
        try {
          await reloadWorkoutTemplates?.();
        } catch { /* Keep the original actionable failure. */ }
      }
    } finally { templateLock.current = false; setSavingTemplate(false); }
  };
  useLayoutEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }); }, [session.id]);
  const groups = Object.entries(groupSetsByExercise(session.workout_sets || []));
  const count = session.workout_sets?.length || 0;
  const metrics = workoutCompletionMetrics(session);
  const completed = new Date(session.ended_at);
  return <section className="workout-completed col-span-12" aria-label={t('Completed workout')}>
    <header className="completion-hero"><span className="completion-success"><Check size={26} strokeWidth={2} /></span>
      <h2>{t('Workout completed!')}</h2><p>{t('Your workout has been saved.')}</p>
    </header>
    <button type="button" className="completion-back" onClick={onBack} disabled={savingTemplate || reopening}><ArrowLeft size={19} />{t('Back to training')}</button>
    <button type="button" className="completion-reopen" onClick={reopen} disabled={savingTemplate || reopening}>{reopening ? <Loader2 size={17} className="animate-spin" /> : <RotateCcw size={17} />}{t('Reopen workout')}</button>
    {reopenError ? <p role="alert" className="text-sm text-red-300">{t(reopenError)}</p> : null}
    <section className="completion-overview" aria-label={t('Workout overview')}>
      <h3>{session.name}</h3><time dateTime={session.ended_at}>{formatDate(Number.isFinite(completed.getTime()) ? localDate(0, completed) : session.performed_on)}</time>
      <dl><div><dt>{t('Exercises')}</dt><dd>{groups.length}</dd></div><div><dt>{t('Recorded sets')}</dt><dd>{count}</dd></div>
        {metrics.volume !== null ? <div><dt>{t('Load-volume')}</dt><dd>{formatNumber(metrics.volume)} <small>kg</small></dd></div> : null}
        {metrics.durationMinutes !== null ? <div><dt>{t('Duration')}</dt><dd>{metrics.durationMinutes} <small>min</small></dd></div> : null}
      </dl>
    </section>
    <WorkoutHighlights session={session} highlights={highlights} />
    {count ? <ShareWorkoutButton session={session} records={highlights?.records} disabled={savingTemplate || reopening} /> : null}
    <div className="completion-summary"><h3>{t('Workout summary')}</h3>
      {groups.map(([key, sets], index) => <section className="completion-exercise" key={key} aria-label={exerciseLabel(sets[0])}>
        <header><span>{String(index + 1).padStart(2, '0')}</span><h4>{exerciseLabel(sets[0])}</h4><small>{countLabel(sets.length, 'set', 'sets')}</small></header>
        <HistoricalSets sets={sets} />
        {highlights?.last.has(exerciseIdentityKey(sets[0])) ? <LastTime {...highlights.last.get(exerciseIdentityKey(sets[0]))} today={today} /> : null}
      </section>)}
      {!count ? <p>{t('No sets recorded.')}</p> : null}
    </div>
    <button type="button" className="completion-template" disabled={savingTemplate || templateSaved || !count} onClick={saveTemplate}>
      {templateSaved ? <Check size={18} /> : <ClipboardList size={18} />}{t(templateSaved ? 'Template saved' : savingTemplate ? 'Saving...' : 'Save as template')}
    </button>
    {templateError ? <p role="alert" className="text-sm text-red-300">{templateError}</p> : null}
  </section>;
}

function WorkoutHistory({ sessions, activeSession, selectedId, onSelect, backLabel, onResume, listScroll, leaveRef, status, error, pagination, onLoadMore, onRetry, filters, onFilterChange }) {
  const { retainHistoryWorkout, authUser, workoutTemplates } = useLifeOS();
  const templateFilterId = useId();
  const { mode, week, day, templateId, open: filterOpen } = filters;
  const change = (key,value) => onFilterChange(previous => ({ ...previous, [key]: typeof value === 'function' ? value(previous[key]) : value }));
  const setFilterOpen = value => change('open',value);
  const setMode = value => change('mode',value);
  const setWeek = value => change('week',value);
  const setDay = value => change('day',value);
  const setTemplateId = value => change('templateId',value);
  const dates = weekDates(week);
  const filter = mode === 'week' ? { from: dates[0], to: dates[6] }
    : mode === 'template' && templateId ? { templateId: templateId === 'none' ? null : templateId } : {};
  const filtered = useWorkoutHistoryFilter(authUser?.id, filter, mode !== 'all');
  const source = mode === 'all' ? sessions : filtered.rows;
  const paging = mode === 'all' ? pagination : filtered;
  const loading = mode === 'all' ? status === 'loading' : filtered.loading;
  const failure = mode === 'all' ? error : filtered.error;
  const loadMore = mode === 'all' ? onLoadMore : filtered.loadMore;
  const retry = mode === 'all' ? onRetry : filtered.reload;
  useEffect(() => {
    retainHistoryWorkout?.(selectedId);
    return () => retainHistoryWorkout?.(null);
  }, [selectedId, retainHistoryWorkout]);
  const selected = sessions.find((session) => session.id === selectedId) || source.find(session => session.id === selectedId);
  const history = source.filter(session => (session.id !== activeSession?.id || session.ended_at)
    && (mode !== 'week' || !day || session.performed_on === day)).slice().sort(compareSessionsDescending);
  const templateOptions = [...new Map([
    ...workoutTemplates.map(row => [row.id, row.name]),
    ...sessions.filter(row => row.template_id && !workoutTemplates.some(template => template.id === row.template_id))
      .map(row => [row.template_id, row.name + ' (' + t('Unavailable template') + ')']),
  ]).entries()];
  useLayoutEffect(() => {
    window.scrollTo(0, selectedId ? 0 : listScroll.current);
  },[selectedId,listScroll]);
  const open = id => { listScroll.current = window.scrollY; retainHistoryWorkout?.(id, source.find(row => row.id === id)); onSelect(id); };
  return <section aria-label={t("Workout history")} className="col-span-12 min-w-0 max-w-3xl">
    {!selected && activeSession && !activeSession.ended_at ? <div className="mb-5 flex items-center justify-between gap-3 border-b border-white/10 pb-3">
      <div className="min-w-0"><p className="text-xs text-zinc-400">{t("Training in progress")}</p><p className="break-words text-sm text-zinc-100">{activeSession.name}</p></div>
      <button type="button" className="min-h-11 px-3 text-sm text-zinc-200" onClick={onResume}>{t("Resume")}</button>
    </div> : null}
    {failure ? <div role="alert" className="mb-3 text-sm text-red-300">{t(failure)}<button type="button" className="min-h-11 px-3" onClick={retry}>{t('Retry')}</button></div> : null}
    {selected ? <HistoricalWorkoutDetail key={selected.id} session={selected} onBack={() => { onSelect(null); if (mode !== 'all') filtered.reload(); }} backLabel={backLabel} leaveRef={leaveRef} /> : <>
      <div className="training-history-heading"><h2>{t('Recent workouts')}</h2><button type="button" aria-expanded={filterOpen} onClick={() => setFilterOpen(value => !value)}><Settings2 size={17} />{t('Filter')}</button></div>
      {filterOpen ? <div className="training-history-filters">
        <div className="training-filter-modes" role="group" aria-label={t('History filter')}>{[['all','All workouts'],['week','By week'],['template','By template']].map(([value,label]) => <button type="button" key={value} aria-pressed={mode === value} onClick={() => { setMode(value); setDay(null); listScroll.current = 0; }}>{t(label)}</button>)}</div>
        {mode === 'week' ? <div className="training-week">
          <div className="training-week-heading"><button type="button" aria-label={t('Previous week')} onClick={() => { setWeek(addDays(week,-7)); setDay(null); }}><ArrowLeft size={18} /></button><span>{formatDate(dates[0])} - {formatDate(dates[6])}</span><button type="button" aria-label={t('Next week')} onClick={() => { setWeek(addDays(week,7)); setDay(null); }}><ArrowLeft size={18} style={{ transform: 'rotate(180deg)' }} /></button></div>
          <div className="training-week-days">{dates.map(date => <button type="button" key={date} aria-pressed={day === date} aria-label={formatDate(date)} onClick={() => setDay(day === date ? null : date)}><span>{new Intl.DateTimeFormat(getLocale(),{weekday:'short',timeZone:'UTC'}).format(new Date(`${date}T12:00:00Z`))}</span><strong>{Number(date.slice(-2))}</strong><i data-workout={source.some(row => row.performed_on === date)} /></button>)}</div>
          {paging?.hasMore ? <p className="text-xs text-zinc-400">{t('Load more to see all days with workouts.')}</p> : null}
        </div> : null}
        {mode === 'template' ? <div className="training-template-filter"><label htmlFor={templateFilterId}>{t('Template')}</label><select id={templateFilterId} aria-describedby={`${templateFilterId}-help`} value={templateId} onChange={event => { setTemplateId(event.target.value); listScroll.current = 0; }}><option value="">{t('All templates')}</option><option value="none">{t('No current template')}</option>{templateOptions.map(([id,name]) => <option key={id} value={id}>{name}</option>)}</select><small id={`${templateFilterId}-help`}>{t('Deleted template links may appear under No current template.')}</small></div> : null}
      </div> : null}
      {loading && !history.length ? <LoadingCard label={t("Loading workout history")} /> : null}
      {history.map((session) => <button type="button" key={session.id} onClick={() => open(session.id)} className="grid min-h-20 w-full gap-1 border-b border-white/10 py-4 text-left">
        <time className="text-xs text-zinc-400">{formatDate(session.performed_on)}</time>
        <span className="break-words text-sm font-medium text-zinc-100">{session.name}</span>
        <span className="text-xs text-zinc-400">{countLabel(Object.keys(groupSetsByExercise(session.workout_sets ?? [])).length, 'exercise', 'exercises')} · {countLabel(session.workout_sets?.length ?? 0, 'set', 'sets')}</span>
      </button>)}
      {paging?.error && !failure ? <p role="alert" className="text-sm text-red-300">{t(paging.error)}</p> : null}
      {paging?.hasMore ? <button type="button" className="training-row mt-3" disabled={paging.loading} onClick={loadMore}>{t(paging.loading ? 'Loading...' : 'Load older workouts')}</button> : null}
      {!loading && !history.length && !paging?.hasMore ? <p className="py-4 text-sm text-zinc-400">{t(mode === 'all' ? 'No past workouts yet.' : 'No workouts match this filter.')}</p> : null}
    </>}
  </section>;
}

function HistoricalWorkoutDetail({session,onBack,backLabel,leaveRef}) {
  const {updateWorkoutSession,deleteWorkoutSession,createWorkoutSet,updateWorkoutSet,deleteWorkoutSet,deleteWorkoutExercise,setUnsavedWork,workoutTemplates} = useLifeOS();
  const [editing,setEditing] = useState(false);
  const [details,setDetails] = useState(null);
  const [expanded,setExpanded] = useState(null);
  const [addition,setAddition] = useState(null);
  const [form,setForm] = useState(null);
  const [baseline,setBaseline] = useState(null);
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  const [failure,setFailure] = useState('');
  const [success,setSuccess] = useState('');
  const [exerciseMenu,setExerciseMenu] = useState(null);
  const [confirmation,setConfirmation] = useState(null);
  const allowNavigation = useRef(false);
  const groups = Object.entries(groupSetsByExercise(session.workout_sets || []));
  const detailsDirty = Boolean(details && (details.name !== details.original.name || details.performed_on !== details.original.performed_on));
  const formDirty = Boolean(form && JSON.stringify(form) !== JSON.stringify(baseline));
  const dirty = detailsDirty || formDirty;
  const appearance = session.template_appearance || workoutTemplates?.find(template => template.id === session.template_id);
  const accent = TEMPLATE_COLORS[appearance?.color_key] || 'var(--accent)';
  const detailDraft = (row = session) => ({ name: row.name, performed_on: row.performed_on, original: { ...row } });
  const requestLeave = action => {
    if (lock.current) return false;
    if (dirty) {
      setConfirmation(value => value || { title: t('Discard changes?'), message: t('You have unsaved changes to this workout. Leave without saving them?'),
        label: t('Discard changes'), cancel: t('Keep editing'), action: () => { allowNavigation.current = true; action?.(); } });
      return false;
    }
    action?.();
    return true;
  };
  leaveRef.current = requestLeave;
  useEffect(() => {
    leaveRef.current = requestLeave;
    setUnsavedWork('workout-history',dirty || busy,'Save historical workout changes first.');
    const leaving = event => {
      if (allowNavigation.current) { allowNavigation.current = false; return; }
      if (dirty || lock.current) { event.preventDefault(); requestLeave(event.detail?.proceed); }
    };
    const unload = event => { if (dirty || lock.current) { event.preventDefault(); event.returnValue = ''; } };
    document.addEventListener('lifeos:before-navigate',leaving);
    window.addEventListener('beforeunload',unload);
    return () => { setUnsavedWork('workout-history',false); document.removeEventListener('lifeos:before-navigate',leaving); window.removeEventListener('beforeunload',unload); leaveRef.current = action => { action?.(); return true; }; };
  },[dirty,busy,setUnsavedWork,leaveRef]);
  const resetForm = () => { setForm(null); setBaseline(null); };
  const run = async (operation,after) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setFailure(''); setSuccess('');
    try { const result = await operation(); after?.(result); setSuccess(t('Changes saved.')); return true; }
    catch (error) { setFailure(t(error.message || 'Changes were not saved.')); return false; }
    finally { lock.current = false; setBusy(false); }
  };
  const guard = row => ({expectedUpdatedAt:row.updated_at,...(row.ended_at ? {expectedEndedAt:row.ended_at} : {})});
  const exitEditing = () => { setEditing(false); setDetails(null); setExpanded(null); setAddition(null); setExerciseMenu(null); resetForm(); };
  const resolveSet = () => {
    if (lock.current) return false;
    if (!formDirty) return true;
    setFailure(t('Save or cancel the current set before continuing.'));
    return false;
  };
  const doneEditing = () => {
    if (!resolveSet() || !details) return;
    if (!details.name.trim() || !isValidDate(details.performed_on)) { setFailure(t('Enter a workout name and valid date.')); return; }
    if (detailsDirty) run(() => updateWorkoutSession(session.id, { name: details.name.trim(), performed_on: details.performed_on }, guard(details.original)), exitEditing);
    else exitEditing();
  };
  const exerciseContext = editing && Boolean(expanded || addition || form);
  const closeExercise = () => {
    if (!resolveSet()) return;
    resetForm(); setExpanded(null); setAddition(null); setExerciseMenu(null);
  };
  const closeForm = () => { if (lock.current) return; resetForm(); setAddition(null); setFailure(''); };
  const startSet = (exercise,set = null) => {
    if (!resolveSet()) return false;
    const next = {id:set?.id || null,exercise:exercise.exercise,exercise_id:exercise.exercise_id || null,
      set_number:set?.set_number || getNextSetNumber(session,exercise),is_warmup:set ? isWarmupSet(set) : false,
      weight:set ? String(set.weight) : '',reps:set ? String(set.reps) : '',rpe:set?.rpe == null ? '' : String(set.rpe),notes:set?.notes || '',...(set ? {source:{...set}} : {})};
    setForm(next); setBaseline(next); setExerciseMenu(null); setFailure('');
    return true;
  };
  const saveSet = event => {
    event.preventDefault();
    if (lock.current || !form) return;
    const source = session.workout_sets?.find(set => set.id === form.id);
    const number = form.id ? resolveEditSetNumber(form,session,form.id) : form.is_warmup ? getNextWarmupSetNumber(session,form) : getNextSetNumber(session,form);
    const invalid = validateSetForm({...form,set_number:number},session);
    if (invalid) { setFailure(t(invalid)); return; }
    const patch = {weight:parseSetWeight(form),reps:parseInteger(form.reps),rpe:parseOptionalDecimal(form.rpe),notes:form.notes.trim() || null,is_warmup:form.is_warmup,set_number:number};
    if (form.id && !source) { setFailure(t('This record changed. Refresh History before editing.')); return; }
    run(() => form.id ? updateWorkoutSet(form.id,patch,guard(baseline.source || source)) : createWorkoutSet({
      ...patch,workout_id:session.id,exercise:form.exercise,exercise_id:form.exercise_id,
      performed_at:nextBackfillTime(session,form),
    }),() => { resetForm(); if (addition) setExpanded(normalizeExercise(addition)); setAddition(null); });
  };
  const removeSet = set => {
    if (!resolveSet()) return;
    setFailure('');
    setConfirmation({ title:t('Delete set?'), message:t('This recorded set will be permanently deleted.'), label:t('Delete set'),
      action:() => run(() => deleteWorkoutSet(set.id,guard(set)),resetForm) });
  };
  const removeExercise = sets => {
    if (!resolveSet()) return;
    setFailure('');
    setConfirmation({ title:t('Delete exercise?'), message:t(sets.length === 1 ? 'Delete 1 set from this workout only?' : 'Delete {count} sets from this workout only?',{count:sets.length}), label:t('Delete exercise'),
      action:() => run(() => deleteWorkoutExercise(session.id, session.ended_at, sets),() => {resetForm();setExpanded(null);}) });
  };
  const setEditor = form ? <form aria-label={t('Historical set editor')} onSubmit={saveSet} className="history-set-editor">
    <fieldset disabled={busy}>
      {setMeasure(form) === 'minutes' ? null : <label>{t('Weight (kg)')}<input inputMode="decimal" aria-label={t('Weight (kg)')} value={form.weight} onChange={event => setForm(value => ({ ...value, weight: event.target.value }))} /></label>}
      <label>{t(workoutRepsLabel(form))}<input inputMode="numeric" value={form.reps} onChange={event => setForm(value => ({ ...value, reps: event.target.value }))} /></label>
      <label className="history-warmup"><input type="checkbox" checked={form.is_warmup} onChange={event => setForm(value => ({ ...value, is_warmup: event.target.checked }))} />{t('Warmup')}</label>
      <label>RPE<select value={form.rpe} onChange={event => setForm(value => ({ ...value, rpe: event.target.value }))}>
        <option value="">{t('None')}</option>
        {form.rpe && !['6','7','8','9','10'].includes(form.rpe) ? <option value={form.rpe}>{form.rpe}</option> : null}
        {['6','7','8','9','10'].map(value => <option key={value} value={value}>{value}</option>)}
      </select></label>
      <label className="history-notes">{t('Set notes')}<textarea rows={1} placeholder={t('Add a note (optional)...')} value={form.notes} onChange={event => setForm(value => ({ ...value, notes: event.target.value }))} /></label>
      <div className="history-editor-actions"><button type="submit" className="history-primary"><Check size={17} />{t('Save set')}</button><button type="button" className="history-secondary" onClick={closeForm}>{t('Cancel')}</button></div>
    </fieldset>
  </form> : null;
  const toggleExercise = key => {
    if (!resolveSet()) return;
    resetForm(); setAddition(null); setExerciseMenu(null);
    setExpanded(expanded === key ? null : key);
  };
  return <div className="history-detail" style={{ '--history-accent': accent }} aria-label={t('Historical workout detail')}>
    <button type="button" className="history-back" onClick={() => exerciseContext ? closeExercise() : requestLeave(onBack)}>
      <ArrowLeft size={19} />{t(exerciseContext ? 'Back to workout' : backLabel)}
    </button>
    {editing && details ? <form className="history-details-form" aria-label={t('Edit workout details')} onSubmit={event => { event.preventDefault(); doneEditing(); }}>
      <input className="history-title-input" aria-label={t('Name')} value={details.name} disabled={busy} onChange={event => setDetails(value => ({ ...value, name: event.target.value }))} />
      <label className="history-date-field"><CalendarDays size={19} /><input type="date" aria-label={t('Date')} value={details.performed_on} disabled={busy} onChange={event => setDetails(value => ({ ...value, performed_on: event.target.value }))} /></label>
    </form> : <header className="history-heading"><h2>{session.name}</h2><time dateTime={session.performed_on}>{formatDate(session.performed_on)}</time></header>}
    <div className="history-workout-actions">
      <button type="button" disabled={busy} className={editing ? 'history-done' : 'history-primary'} onClick={() => {
        if (editing) doneEditing();
        else { setEditing(true); setDetails(detailDraft()); setExpanded(null); setSuccess(''); }
      }}>{editing ? <Check size={19} /> : <Pencil size={18} />}{t(editing ? 'Done editing' : 'Edit workout')}</button>
      <button type="button" disabled={busy} className="history-delete" aria-label={t('Delete workout')} title={t('Delete workout')} onClick={() => {
        setFailure('');
        setConfirmation({ title:t('Delete workout?'), message:t('This workout and its recorded sets will be permanently deleted. This action cannot be undone.'), label:t('Delete workout'),
          action:() => run(() => deleteWorkoutSession(session.id,guard(session)),onBack) });
      }}><Trash2 size={20} /></button>
    </div>
    {failure && !confirmation ? <p role="alert" className="history-error">{failure}</p> : null}
    {busy ? <p role="status" className="history-feedback">{t('Saving...')}</p> : success ? <p role="status" className="history-feedback">{success}</p> : null}
    <div className="history-exercises-heading"><h3>{t('Exercises')}</h3><span>{countLabel(groups.length, 'exercise', 'exercises')}</span></div>
    <div className="history-exercises">{groups.map(([key,sets],index) => {
      const open = expanded === key;
      return <section key={key} aria-label={exerciseLabel(sets[0])} className="history-exercise" data-open={open}>
        <button type="button" className="history-exercise-summary" disabled={busy} aria-expanded={open} aria-label={(editing ? t('Edit') : t('Show')) + ' ' + exerciseLabel(sets[0])} onClick={() => toggleExercise(key)}>
          <span className="history-exercise-number">{String(index+1).padStart(2,'0')}</span>
          <span className="history-exercise-copy"><strong>{exerciseLabel(sets[0])}</strong><span>{countLabel(sets.length, 'set', 'sets')}</span></span>
          <ChevronDown size={19} className={open ? 'history-chevron-open' : ''} />
        </button>
        {open ? <div className="history-exercise-content">{sortSetsForDisplay(sets).map(set => <div key={set.id} className="history-set" data-editing={form?.id === set.id}>
          <div className="history-set-row">
            <span className="history-set-label">{formatSetLabel(set,sets)}</span><strong>{formatSetResult(set)}</strong>
            {set.pending ? <PendingMark set={set} /> : null}
            {set.rpe != null ? <span className="history-set-rpe">RPE {formatRpe(set.rpe)}</span> : null}
            {editing ? <span className="history-set-tools"><button type="button" disabled={busy} aria-label={t('Edit set')+' '+set.id} onClick={() => startSet(sets[0],set)}><Pencil size={15} /></button><button type="button" disabled={busy} className="history-set-delete" aria-label={t('Delete set')+' '+set.id} onClick={() => removeSet(set)}><Trash2 size={15} /></button></span> : null}
          </div>
          {set.notes?.trim() && form?.id !== set.id ? <p className="history-set-note">{set.notes}</p> : null}
          {editing && form?.id === set.id ? setEditor : null}
        </div>)}
          {editing && form && !form.id && !addition && normalizeExercise(form) === key ? <div className="history-new-set">{setEditor}</div> : null}
          {editing ? <div className="history-exercise-actions"><button type="button" disabled={busy} className="history-add-set" onClick={() => startSet(sets[0])}><Plus size={17} />{t('Add set')}</button>
            <div className="history-exercise-options" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setExerciseMenu(null); }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setExerciseMenu(null); event.currentTarget.querySelector('.history-options-button')?.focus({ preventScroll: true }); } }}><button type="button" disabled={busy} className="history-options-button" aria-label={t('Exercise options')+' '+exerciseLabel(sets[0])} aria-expanded={exerciseMenu === key} onClick={() => setExerciseMenu(exerciseMenu === key ? null : key)}><MoreHorizontal size={20} /></button>
              {exerciseMenu === key ? <div className="history-options-menu"><button type="button" disabled={busy} onClick={() => removeExercise(sets)}><Trash2 size={16} />{t('Delete exercise from workout')}</button></div> : null}
            </div>
          </div> : null}
        </div> : null}
      </section>;
    })}</div>
    {!groups.length ? <p className="history-feedback">{t('No sets recorded.')}</p> : null}
    {editing ? <div className="history-add-exercise"><ExerciseSelector inputLabel={t('Add exercise')} emptyLabel={t('Add exercise')} triggerIcon={Plus} value="" exerciseId={null} onCommit={exercise => {
      if (!startSet(exercise)) return;
      setAddition(exercise); setExpanded(null);
    }} /></div> : null}
    {editing && addition ? <section className="history-exercise history-added-exercise"><h3>{exerciseLabel(addition)}</h3>{setEditor}</section> : null}
    {confirmation ? <ConfirmationDialog title={confirmation.title} message={confirmation.message} confirmLabel={confirmation.label} cancelLabel={confirmation.cancel}
      busy={busy} error={failure} onCancel={() => { if (!lock.current) { setConfirmation(null); setFailure(''); } }}
      onConfirm={async () => { if (lock.current) return; const ok = await confirmation.action(); if (ok !== false) setConfirmation(null); }} /> : null}
  </div>;
}

function TodaySetsLog({
  activeSession,
  selectedExercise,
  beginEdit,
  deletingSetId,
  editForm,
  editingSetId,
  onDeleteSet,
  onSaveEdit,
  savingEditId,
  setEditForm,
  setEditingSetId,
  onSync,
  workoutSessionsStatus,
}) {
  const waiting = (activeSession?.workout_sets ?? []).filter(set => set.pending);
  const problem = waiting.find(set => set.sync_error);
  const activeSets = (activeSession?.workout_sets ?? []).filter(set => normalizeExercise(set) === normalizeExercise(selectedExercise));
  const groupedActiveSets = groupSetsByExercise(activeSets);
  const sessionsInitialLoading = workoutSessionsStatus === 'loading' && !activeSession;

  return (
    <section className="training-logged training-surface" aria-label={t('Sets logged')}>
      <header><h2>{t('Sets logged')}</h2><span>{countLabel(activeSets.length, 'set', 'sets')}</span></header>
      {waiting.length ? <div className="training-sync" role="status">
        <CloudOff size={17} /><span className="min-w-0 flex-1">{problem ? `${t('The server did not accept a set. Edit or delete it, then sync again.')} (${exerciseLabel(problem)})`
          : t(waiting.length === 1 ? '1 set is saved on this device and will sync when you are online.' : '{count} sets are saved on this device and will sync when you are online.', { count: waiting.length })}</span>
        <button type="button" onClick={() => onSync()}>{t('Sync now')}</button>
      </div> : null}
      {activeSession && !activeSets.length ? null : <div className="space-y-3 p-3">
        {sessionsInitialLoading ? (
          <LoadingCard label={t("Loading workout sessions")} />
        ) : activeSession ? (
          Object.entries(groupedActiveSets).map(([exercise, sets]) => (
            <ExerciseSetGroup
              key={exercise}
              beginEdit={beginEdit}
              deletingSetId={deletingSetId}
              editForm={editForm}
              editingSetId={editingSetId}
              exercise={exercise}
              onDeleteSet={onDeleteSet}
              onSaveEdit={onSaveEdit}
              savingEditId={savingEditId}
              session={activeSession}
              setEditForm={setEditForm}
              setEditingSetId={setEditingSetId}
              sets={sets}
            />
          ))
        ) : (
          <p className="rounded-md border border-white/5 bg-black/25 p-3 text-sm text-zinc-500">{t("No active session selected.")}</p>
        )}

      </div>}
    </section>
  );
}

function ExerciseSetGroup({
  beginEdit,
  deletingSetId,
  editForm,
  editingSetId,
  exercise,
  onDeleteSet,
  onSaveEdit,
  savingEditId,
  session,
  setEditForm,
  setEditingSetId,
  sets,
}) {
  const isEnded = Boolean(session?.ended_at);

  return (
    <div>
      <div className="grid divide-y divide-white/10">
        {sets.map((set) => {
          if (editingSetId === set.id) {
            return (
              <EditSetRow
                key={set.id}
                session={session}
                editForm={editForm}
                loading={savingEditId === set.id}
                onCancel={() => {
                  setEditingSetId(null);
                  setEditForm(null);
                }}
                onSave={() => onSaveEdit(set.id)}
                setEditForm={setEditForm}
              />
            );
          }

          return (
            <div
              key={set.id}
              className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-3 py-2"
            >
              <span className="training-set-index">
                {isWarmupSet(set) ? formatSetLabel(set, sets) : getSafeWorkingSetNumber(set.set_number)}
              </span>
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-1">
                  <p className="text-sm font-semibold text-zinc-100">{formatSetResult(set)}</p>
                  {set.pending ? <PendingMark set={set} /> : null}
                </div>
                {set.rpe != null ? <p className="data-text text-[10px] text-zinc-400">{t("RPE ")}{formatRpe(set.rpe)}</p> : null}
                {set.notes ? <p className="mt-0.5 break-words text-[11px] text-zinc-500">{set.notes}</p> : null}
              </div>
              <div className="flex gap-1">
                <IconButton disabled={isEnded} icon={Pencil} onClick={() => beginEdit(set)} title={isEnded ? t('Edit completed workouts in History.') : t("Edit set")} tone="zinc" size="sm" />
                <IconButton icon={Trash2} loading={deletingSetId === set.id} onClick={() => onDeleteSet(set.id)} title={t("Delete set")} tone="red" size="sm" />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function EditSetRow({ editForm, loading, onCancel, onSave, session, setEditForm }) {
  const update = (field, value) => setEditForm((prev) => ({ ...prev, [field]: value, ...(field==='exercise' ? {exercise_id:resolveExercise(value)?.id || null} : {}) }));
  const updateWarmup = (value) =>
    setEditForm((prev) => ({
      ...prev,
      is_warmup: value,
      set_number: value
        ? getNextWarmupSetNumber(session, prev, prev.id)
        : getNextSetNumber(session, prev, prev.id),
    }));
  return (
    <div role="group" aria-label={t("Edit workout set")} className="grid grid-cols-2 gap-3 rounded border border-white/20 bg-white/[0.02] p-3 sm:grid-cols-3">
      <CompactField label={t("Exercise")} value={editForm.exercise} onChange={(value) => update('exercise', value)} />
      <WarmupToggle checked={Boolean(editForm.is_warmup)} onChange={updateWarmup} compact />
      {setMeasure(editForm) === 'minutes' ? null : <CompactField label={t("Weight")} inputMode="decimal" value={editForm.weight} suffix="kg" onChange={(value) => update('weight', value)} />}
      <CompactField label={t(workoutRepsLabel(editForm))} inputMode="numeric" value={editForm.reps} onChange={(value) => update('reps', value)} />
      <RpeSelector value={editForm.rpe} onChange={value => update('rpe',value)} />
      <CompactField label={t("Notes")} value={editForm.notes} onChange={(value) => update('notes', value)} />
      <div className="flex items-end gap-1">
        <IconButton icon={Check} loading={loading} onClick={onSave} title={t("Save edit")} tone="emerald" size="sm" />
        <IconButton icon={X} onClick={onCancel} title={t("Cancel edit")} tone="zinc" size="sm" />
      </div>
    </div>
  );
}

function PendingMark({ set }) {
  const label = t(set.sync_error ? 'Not accepted by the server' : 'Waiting to sync');
  return <span className="training-pending" data-error={Boolean(set.sync_error)} title={label}><CloudOff size={13} aria-hidden="true" /><span className="sr-only">{label}</span></span>;
}

function WarmupToggle({ checked, compact = false, onChange }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      className={`flex min-h-11 items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-left transition ${
        checked
          ? 'border-amber-400/30 bg-amber-400/10 text-amber-200'
          : 'border-white/5 bg-[#121212] text-zinc-400'
      }`}
    >
      <span>
        <span className="block text-[10px] uppercase tracking-wider text-zinc-500">{t("Warmup")}</span>
        <span className={`data-text text-sm font-bold ${checked ? 'text-amber-300' : 'text-zinc-500'}`}>
          {checked ? t("WARMUP") : compact ? t("WORK") : t("WORKING")}
        </span>
      </span>
      <span className={`grid h-6 w-6 shrink-0 place-items-center rounded border data-text text-xs ${
        checked ? 'border-amber-400/30 bg-amber-400/20 text-amber-200' : 'border-white/10 bg-black/30 text-zinc-600'
      }`}>{t("W")}</span>
    </button>
  );
}

function CompactField({ inputMode, label, value, onChange, type = 'text', suffix, readOnly = false }) {
  return (
    <label className="grid min-w-0 gap-1 text-xs text-zinc-400">
      <span>{label}</span>
      <div className="flex min-h-11 min-w-0 items-center gap-1 rounded border border-white/10 bg-black/30 px-3">
        <input
          type={type}
          inputMode={inputMode}
          value={value}
          readOnly={readOnly}
          onChange={(event) => onChange(event.target.value)}
          className={`h-11 min-w-0 max-w-full flex-1 bg-transparent text-base text-zinc-100 outline-none ${readOnly ? 'data-text text-zinc-400' : ''}`}
        />
        {suffix ? <span className="data-text text-xs text-zinc-500">{suffix}</span> : null}
      </div>
    </label>
  );
}

function IconButton({ className = '', disabled = false, icon: Icon, loading = false, onClick, size = 'md', title, tone = 'zinc', type = 'button' }) {
  const tones = {
    cyan: 'border-cyan-400/30 bg-cyan-400/10 text-cyan-300',
    emerald: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
    red: 'border-red-400/20 bg-red-400/10 text-red-300',
    zinc: 'border-white/10 bg-white/[0.03] text-zinc-300',
  };
  const dimensions = 'h-11 w-11 shrink-0';
  const DisplayIcon = loading ? Loader2 : Icon;
  return (
    <button
      type={type}
      title={title}
      onClick={onClick}
      disabled={disabled || loading}
      aria-label={title}
      className={`grid place-items-center rounded-md border transition disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.03] disabled:text-zinc-600 ${tones[tone]} ${dimensions} ${className}`}
    >
      <DisplayIcon size={size === 'sm' ? 14 : 16} className={loading ? 'animate-spin' : ''} />
    </button>
  );
}

function LoadingCard({ label }) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-white/5 bg-black/25 p-3 data-text text-[11px] text-zinc-500">
      <Loader2 size={15} className="animate-spin text-cyan-300" />
      {label}
    </div>
  );
}

function sortSetsForExerciseOrder(sets = []) {
  return sets.slice().sort((a, b) => {
    const aTime = new Date(a.performed_at ?? a.created_at ?? 0).getTime();
    const bTime = new Date(b.performed_at ?? b.created_at ?? 0).getTime();
    if (aTime !== bTime) return aTime - bTime;
    return compareSetsForDisplay(a, b);
  });
}

function sortSetsForDisplay(sets = []) {
  return sets.slice().sort(compareSetsForDisplay);
}

function compareSetsForDisplay(a, b) {
  if (isWarmupSet(a) !== isWarmupSet(b)) return isWarmupSet(a) ? -1 : 1;
  const aNumber = parseInteger(a.set_number);
  const bNumber = parseInteger(b.set_number);
  if (aNumber !== bNumber) return aNumber - bNumber;
  const aTime = new Date(a.performed_at ?? a.created_at ?? 0).getTime();
  const bTime = new Date(b.performed_at ?? b.created_at ?? 0).getTime();
  if (aTime !== bTime) return aTime - bTime;
  return String(a.id).localeCompare(String(b.id));
}

function groupSetsByExercise(sets) {
  return sortSetsForExerciseOrder(sets).reduce((groups, set) => {
    const key = normalizeExercise(set) || 'unknown';
    groups[key] = groups[key] ?? [];
    groups[key].push(set);
    groups[key].sort(compareSetsForDisplay);
    return groups;
  }, {});
}

function sortTemplateExercises(exercises = []) {
  return exercises.slice().sort((a, b) => {
    if (Number(a.exercise_order) !== Number(b.exercise_order)) return Number(a.exercise_order) - Number(b.exercise_order);
    return String(a.id).localeCompare(String(b.id));
  });
}

function buildPersistedTemplatePlan(session) {
  const snapshot = Array.isArray(session?.template_snapshot) ? session.template_snapshot : [];
  if (!snapshot.length) return null;

  const exercises = sortTemplateExercises(snapshot).map((exercise, index) => ({
    ...exercise,
    id: `${session.id}-template-${Number(exercise.exercise_order) || index + 1}`,
    exercise_order: Number(exercise.exercise_order) || index + 1,
    notes: exercise.notes ?? '',
  }));

  return {
    templateId: session.template_id ?? null,
    templateName: session.name,
    sessionId: session.id,
    sessionName: session.name,
    exercises,
  };
}

function getUniqueSessionName(sourceName, todaysSessions) {
  const baseName = sourceName?.trim() || t('Workout');
  const existingNames = new Set(todaysSessions.map((session) => session.name));
  if (!existingNames.has(baseName)) return baseName;

  let suffix = 2;
  while (existingNames.has(`${baseName} #${suffix}`)) {
    suffix += 1;
  }
  return `${baseName} #${suffix}`;
}

function resolveEditSetNumber(form, session, setId) {
  if (Boolean(form.is_warmup)) {
    const parsed = parseInteger(form.set_number);
    return Number.isFinite(parsed)
      && parsed > WARMUP_SET_NUMBER_OFFSET
      && !hasSetNumberConflict(session, form, parsed, true, setId)
      ? parsed
      : getNextWarmupSetNumber(session, form, setId);
  }

  const parsed = parseInteger(form.set_number);
  return Number.isFinite(parsed)
    && parsed > 0
    && parsed < WARMUP_SET_NUMBER_OFFSET
    && !hasSetNumberConflict(session, form, parsed, false, setId)
    ? parsed
    : getNextSetNumber(session, form, setId);
}

function getLastWorkingSet(session, exercise) {
  const key = normalizeExercise(exercise);
  return key ? sortSetsForExerciseOrder(session?.workout_sets).filter(set => !isWarmupSet(set) && normalizeExercise(set) === key).at(-1) || null : null;
}

function getPlannedExercise(session, exercise) {
  const key = normalizeExercise(exercise);
  return key && Array.isArray(session?.template_snapshot) ? session.template_snapshot.find(row => normalizeExercise(row) === key) || null : null;
}

// A set added later belongs right after the last one of its exercise, or at the
// end of the workout, so it never changes the order the exercises were done in.
function nextBackfillTime(session, exercise) {
  const sets = session.workout_sets || [];
  const own = sets.filter(set => normalizeExercise(set) === normalizeExercise(exercise));
  const times = (own.length ? own : sets).map(set => Date.parse(set.performed_at)).filter(Number.isFinite);
  return times.length ? new Date(Math.max(...times) + 1000).toISOString() : `${session.performed_on}T12:00:00.000Z`;
}

function getNextSetNumber(session, exercise, excludeSetId = null) {
  if (!session || !normalizeExercise(exercise)) return 1;
  const normalizedExercise = normalizeExercise(exercise);
  const workingSets = (session.workout_sets ?? []).filter(
    (set) => set.id !== excludeSetId && !isWarmupSet(set) && normalizeExercise(set) === normalizedExercise,
  );
  const validSetNumbers = workingSets
    .map((set) => parseInteger(set.set_number))
    .filter((setNumber) => Number.isInteger(setNumber) && setNumber > 0 && setNumber < WARMUP_SET_NUMBER_OFFSET);
  return Math.max(workingSets.length, 0, ...validSetNumbers) + 1;
}

function getNextWarmupSetNumber(session, exercise, excludeSetId = null) {
  if (!session || !normalizeExercise(exercise)) return WARMUP_SET_NUMBER_OFFSET + 1;
  const normalizedExercise = normalizeExercise(exercise);
  const warmupSets = (session.workout_sets ?? []).filter(
    (set) => set.id !== excludeSetId && isWarmupSet(set) && normalizeExercise(set) === normalizedExercise,
  );
  const maxWarmupNumber = warmupSets.length
    ? Math.max(...warmupSets.map((set) => parseInteger(set.set_number)).filter(Number.isFinite))
    : WARMUP_SET_NUMBER_OFFSET;
  return Math.max(WARMUP_SET_NUMBER_OFFSET, maxWarmupNumber) + 1;
}

function hasSetNumberConflict(session, exercise, setNumber, isWarmup, excludeSetId = null) {
  const normalizedExercise = normalizeExercise(exercise);
  return (session?.workout_sets ?? []).some(
    (set) =>
      set.id !== excludeSetId
      && isWarmupSet(set) === Boolean(isWarmup)
      && normalizeExercise(set) === normalizedExercise
      && parseInteger(set.set_number) === parseInteger(setNumber),
  );
}

function getPreviousPerformance(sessions, activeSession, exercise) {
  const key = normalizeExercise(exercise);
  if (!key || !activeSession) return null;

  const previousSession = sessions
    .filter((session) => session.id !== activeSession.id)
    .filter((session) => compareSessionPosition(session, activeSession) < 0)
    .sort(compareSessionsDescending)
    .find((session) => (session.workout_sets ?? []).some((set) => normalizeExercise(set) === key));

  if (!previousSession) return null;

  const sets = previousSession.workout_sets
    .filter((set) => normalizeExercise(set) === key)
    .map(normalizeSet)
    .sort(compareSetsForDisplay);
  return {
    sessionName: previousSession.name,
    date: previousSession.performed_on,
    sets,
  };
}

function normalizeSet(set) {
  const weight = parseDecimal(set.weight);
  const reps = parseInteger(set.reps);
  const estimated1Rm = weight * (1 + reps / 30);
  return {
    ...set,
    is_warmup: isWarmupSet(set),
    weight,
    reps,
    rpe: parseOptionalDecimal(set.rpe),
    volume: weight * reps,
    estimated1Rm,
  };
}

function normalizeExercise(exercise) {
  return (typeof exercise==='string' ? !exercise.trim() : !exercise?.exercise && !exercise?.exercise_id) ? '' : exerciseIdentityKey(exercise);
}

function parseDecimal(value) {
  if (typeof value === 'number') return value;
  return Number(String(value ?? '').trim().replace(',', '.'));
}

function parseOptionalDecimal(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  return parseDecimal(value);
}

function parseInteger(value) {
  return Number(String(value ?? '').trim());
}

function isWarmupSet(set) {
  return Boolean(set?.is_warmup);
}

function formatSetLabel(set, siblingSets = []) {
  if (isWarmupSet(set)) return 'W';
  const parsed = parseInteger(set.set_number);
  if (Number.isInteger(parsed) && parsed > 0 && parsed < WARMUP_SET_NUMBER_OFFSET) {
    return t('Set {v0}', { v0: parsed });
  }

  const validNumbers = siblingSets
    .filter((item) => !isWarmupSet(item))
    .map((item) => parseInteger(item.set_number))
    .filter((setNumber) => Number.isInteger(setNumber) && setNumber > 0 && setNumber < WARMUP_SET_NUMBER_OFFSET);
  const malformedWorkingSets = siblingSets
    .filter((item) => !isWarmupSet(item))
    .filter((item) => {
      const setNumber = parseInteger(item.set_number);
      return !Number.isInteger(setNumber) || setNumber <= 0 || setNumber >= WARMUP_SET_NUMBER_OFFSET;
    })
    .slice()
    .sort((a, b) => {
      const aTime = new Date(a.performed_at ?? a.created_at ?? 0).getTime();
      const bTime = new Date(b.performed_at ?? b.created_at ?? 0).getTime();
      if (aTime !== bTime) return aTime - bTime;
      return String(a.id).localeCompare(String(b.id));
    });
  const repairedIndex = malformedWorkingSets.findIndex((item) => item.id === set.id);
  const repairedNumber = Math.max(0, ...validNumbers) + (repairedIndex >= 0 ? repairedIndex + 1 : 1);
  return t('Set {v0}', { v0: repairedNumber });
}

function getSafeWorkingSetNumber(value) {
  const parsed = parseInteger(value);
  return Number.isInteger(parsed) && parsed > 0 && parsed < WARMUP_SET_NUMBER_OFFSET ? parsed : 1;
}

function formatRpe(value) {
  const parsed = parseOptionalDecimal(value);
  return parsed === null || !Number.isFinite(parsed) ? '--' : formatNumber(parsed);
}

function compareSessionsDescending(a, b) {
  return compareSessionPosition(b, a);
}

function compareSessionPosition(a, b) {
  const dateOrder = String(a.performed_on).localeCompare(String(b.performed_on));
  if (dateOrder) return dateOrder;
  const aTime = new Date(a.started_at || `${a.performed_on}T00:00:00`).getTime();
  const bTime = new Date(b.started_at || `${b.performed_on}T00:00:00`).getTime();
  if (aTime !== bTime) return aTime - bTime;
  return String(a.id).localeCompare(String(b.id));
}

// Blank means "no added load" only where load is optional; elsewhere it is a missing answer.
function parseSetWeight(form) {
  if (String(form.weight ?? '').trim()) return parseDecimal(form.weight);
  return resolveExercise(form)?.uses_external_load === false ? 0 : null;
}

function validateSetForm(form, activeWorkoutSession) {
  const weight = parseSetWeight(form);
  const reps = parseInteger(form.reps);
  const rpe = parseOptionalDecimal(form.rpe);
  const setNumber = parseInteger(form.set_number);

  if (!activeWorkoutSession) return 'Select or start a workout session first.';
  if (!form.exercise.trim()) return 'Exercise is required.';
  if (typeof form.is_warmup !== 'boolean') return 'Warmup must be true or false.';
  if (!Number.isFinite(setNumber) || setNumber <= 0) return 'Set number must be greater than 0.';
  if (!form.is_warmup && setNumber >= WARMUP_SET_NUMBER_OFFSET) return 'Working set number is invalid.';
  if (weight === null) return 'Enter a weight. Use 0 if there was none.';
  if (!Number.isFinite(weight) || weight < 0) return 'Weight must be 0 or greater.';
  if (!Number.isInteger(reps) || reps <= 0) return isDurationMeasure(setMeasure(form)) ? 'Time must be a whole number greater than 0.' : 'Reps must be a positive whole number.';
  if (rpe !== null && (!Number.isFinite(rpe) || rpe < 0 || rpe > 10)) return 'RPE must be between 0 and 10.';
  return '';
}

function isValidDate(value) {
  if (!value) return false;
  const parsed = new Date(`${value}T00:00:00`);
  return !Number.isNaN(parsed.getTime());
}
