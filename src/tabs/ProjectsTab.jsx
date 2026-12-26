import { ChevronDown, ChevronLeft, Loader2, Play, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ProjectWatch } from '../components/ProjectWatch';
import { Failed, Field, RecordRow, SaveButton, Segments, SkeletonRows } from '../components/Records';
import { Sheet } from '../components/Sheet';
import { useLifeOS } from '../context/LifeOSContext';
import { useDestructiveConfirmation } from '../hooks/useDestructiveConfirmation';
import { getLocale, t } from '../i18n';
import { localDate } from '../utils/date';
import { amountHint, formatDay, formatDuration, formatMoney, formatNumber } from '../utils/format';
import { statusLabel } from '../utils/recordLabels';

const goalNames = { hours: 'Hours', units: 'Units', tasks: 'Tasks', content: 'Posts', custom: 'Something else' };
const plainUnits = new Set(['hours', 'units', 'tasks', 'posts']);
// The app's own units are translated; a unit somebody typed stays as typed.
const unitText = (project) => { const unit = project.unit_label || defaultUnitLabel(project.goal_type); return plainUnits.has(unit) ? t(unit).toLocaleLowerCase(getLocale()) : unit; };
const goalTypes = ['hours', 'units', 'tasks', 'content', 'custom'];
const statuses = ['active', 'paused', 'completed', 'archived'];

const emptyProjectForm = () => ({
  name: '',
  status: 'active',
  goal_type: 'hours',
  goal_label: 'Hours',
  target_value: '',
  current_value: '0',
  unit_label: 'hours',
  started_on: todayString(),
  notes: '',
});

const emptyMoneyForm = (type = 'expense') => ({
  type,
  amount: '',
  description: '',
  entry_date: todayString(),
});

export function ProjectsTab() {
  const confirmation = useDestructiveConfirmation();
  const {
    createProjectMoneyEntry,
    createProject,
    createProjectSession,
    deleteProject,
    deleteProjectMoneyEntry,
    deleteProjectSession,
    projectMoneyEntries,
    projectMoneyEntriesError,
    projectMoneyEntriesStatus,
    projectSessions,
    projectSessionsError,
    projects,
    projectsError,
    projectsStatus,
    setUnsavedWork,
    updateProject,
    updateProjectMoneyEntry,
    updateProjectSession,
    reloadProjects,
  } = useLifeOS();

  const [selectedProjectId, setSelectedProjectId] = useState(null);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [editingProjectId, setEditingProjectId] = useState(null);
  const [projectForm, setProjectForm] = useState(emptyProjectForm());
  const [projectFormError, setProjectFormError] = useState('');
  const [projectSaveStatus, setProjectSaveStatus] = useState('idle');
  const [moneyModalOpen, setMoneyModalOpen] = useState(false);
  const [editingMoneyEntryId, setEditingMoneyEntryId] = useState(null);
  const [moneyForm, setMoneyForm] = useState(emptyMoneyForm());
  const [moneyFormError, setMoneyFormError] = useState('');
  const [moneySaveStatus, setMoneySaveStatus] = useState('idle');
  const [sessionTarget, setSessionTarget] = useState('');
  const [sessionProof, setSessionProof] = useState('');
  const [sessionDelta, setSessionDelta] = useState('');
  const [sessionError, setSessionError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [progressInput, setProgressInput] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const selectedProject = useMemo(
    () => projects.find((project) => project.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );
  const selectedProjectMoneyEntries = useMemo(
    () => projectMoneyEntries.filter((entry) => entry.project_id === selectedProjectId),
    [projectMoneyEntries, selectedProjectId],
  );
  const activeSession = projectSessions.find((session) => !session.ended_at) ?? null;
  const sessionsThisWeek = projectSessions.filter((session) => isThisWeek(session.started_at));
  const hoursThisWeek = sessionsThisWeek.reduce((sum, session) => sum + getSessionMinutes(session) / 60, 0);
  // What is being worked on first; finished and paused projects follow.
  const visibleProjects = [...projects].sort((a, b) => Number(b.id === activeSession?.project_id) - Number(a.id === activeSession?.project_id) || Number(b.status === 'active') - Number(a.status === 'active'));
  const projectsLoading = isInitialLoading(projectsStatus, projects);

  const selectProject = (id) => {
    if (id === selectedProjectId) return;
    const select = () => {
      setSessionTarget(''); setSessionProof(''); setSessionDelta(''); setProgressInput(''); setSessionError(''); setSelectedProjectId(id); window.scrollTo({ top: 0 });
    };
    if (sessionTarget.trim() || sessionProof.trim() || sessionDelta || progressInput) {
      confirmation.ask({ title: 'Discard changes?', message: 'Discard the unsaved project session/progress draft?', label: 'Discard changes', action: select });
    } else select();
  };

  useEffect(() => {
    const hasMeaningfulDraft = activeSession
      ? sessionProof.trim().length >= 3
      : sessionTarget.trim().length >= 3;
    setUnsavedWork('project-session-draft', hasMeaningfulDraft, 'save current project session draft first');
    return () => setUnsavedWork('project-session-draft', false);
  }, [activeSession, sessionProof, sessionTarget, setUnsavedWork]);

  useEffect(() => {
    if (selectedProjectId && !projects.some((project) => project.id === selectedProjectId)) {
      setSelectedProjectId(null);
    }
  }, [projects, selectedProjectId]);

  const openCreateProject = () => {
    setEditingProjectId(null);
    setProjectForm(emptyProjectForm());
    setProjectFormError('');
    setProjectSaveStatus('idle');
    setProjectModalOpen(true);
  };

  const openEditProject = (project) => {
    setEditingProjectId(project.id);
    setProjectForm({
      name: project.name ?? '',
      status: project.status ?? 'active',
      goal_type: project.goal_type ?? 'hours',
      goal_label: project.goal_label ?? defaultGoalLabel(project.goal_type),
      target_value: String(project.target_value ?? ''),
      current_value: String(project.current_value ?? 0),
      unit_label: project.unit_label ?? defaultUnitLabel(project.goal_type),
      started_on: project.started_on ?? todayString(),
      notes: project.notes ?? '',
    });
    setProjectFormError('');
    setProjectSaveStatus('idle');
    setProjectModalOpen(true);
  };

  const closeProjectModal = () => {
    if (projectSaveStatus === 'saving') return;
    setProjectModalOpen(false);
    setEditingProjectId(null);
    setProjectForm(emptyProjectForm());
    setProjectFormError('');
    setProjectSaveStatus('idle');
  };

  const updateProjectForm = (field, value) => {
    setProjectForm((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'goal_type') {
        next.goal_label = defaultGoalLabel(value);
        next.unit_label = defaultUnitLabel(value);
        if (value === 'hours') next.current_value = '0';
      }
      return next;
    });
    setProjectFormError('');
  };

  const submitProject = async (event) => {
    event.preventDefault();
    const validation = validateProjectForm(projectForm);
    if (validation) {
      setProjectFormError(validation);
      return;
    }

    setProjectSaveStatus('saving');
    try {
      const payload = {
        ...projectForm,
        current_value: projectForm.goal_type === 'hours' ? 0 : projectForm.current_value,
      };
      const saved = editingProjectId
        ? await updateProject(editingProjectId, payload)
        : await createProject(payload);
      setSelectedProjectId(saved.id);
      closeProjectModal();
    } catch (error) {
      setProjectFormError(error.message || t("Failed to save project."));
      setProjectSaveStatus('idle');
    }
  };

  const removeProject = project => confirmation.ask({ title: 'Delete project?', message: t('Delete project "{v0}" and its sessions?', { v0: project.name }), label: 'Delete project', action: async () => {
    setBusyId(`project:${project.id}:delete`);
    setSessionError('');
    try {
      await deleteProject(project.id);
      if (selectedProjectId === project.id) setSelectedProjectId(null);
    } catch (error) {
      setSessionError(error.message || t("Failed to delete project."));
      throw error;
    } finally {
      setBusyId('');
    }
  } });

  const startSession = async (project) => {
    if (!sessionTarget.trim()) {
      setSessionError(t("Set a target output before starting."));
      return;
    }
    setBusyId(`project:${project.id}:start`);
    setSessionError('');
    try {
      const session = await createProjectSession({
        project_id: project.id,
        started_at: new Date().toISOString(),
        target_output: sessionTarget,
        progress_delta: 0,
      });
      setSessionTarget('');
      setSelectedProjectId(session.project_id);
    } catch (error) {
      setSessionError(error.message || t("Failed to start session."));
    } finally {
      setBusyId('');
    }
  };

  const endSession = async (session) => {
    const endedAt = new Date();
    const durationMinutes = Math.max(0, Math.round((endedAt.getTime() - new Date(session.started_at).getTime()) / 60000));
    setBusyId(`session:${session.id}:end`);
    setSessionError('');
    try {
      await updateProjectSession(session.id, {
        ended_at: endedAt.toISOString(),
        duration_minutes: durationMinutes,
        proof_of_work: sessionProof,
        progress_delta: sessionDelta || 0,
      });
      setSessionProof('');
      setSessionDelta('');
    } catch (error) {
      setSessionError(error.message || t("Failed to end session."));
    } finally {
      setBusyId('');
    }
  };

  const removeSession = session => confirmation.ask({ title: 'Delete session?', message: 'Delete this project session?', label: 'Delete session', action: async () => {
    setBusyId(`session:${session.id}:delete`);
    setSessionError('');
    try {
      await deleteProjectSession(session.id);
    } catch (error) {
      setSessionError(error.message || t("Failed to delete session."));
      throw error;
    } finally {
      setBusyId('');
    }
  } });

  const addProgress = async (project) => {
    const delta = Number(String(progressInput).replace(',', '.'));
    if (!Number.isFinite(delta) || delta <= 0) {
      setSessionError(t("Enter a positive progress amount."));
      return;
    }
    setBusyId(`project:${project.id}:progress`);
    setSessionError('');
    try {
      await updateProject(project.id, { current_value: Number(project.current_value ?? 0) + delta });
      setProgressInput('');
    } catch (error) {
      setSessionError(error.message || t("Failed to update project progress."));
    } finally {
      setBusyId('');
    }
  };

  const openMoneyModal = (type, entry = null) => {
    setEditingMoneyEntryId(entry?.id ?? null);
    setMoneyForm(entry ? {
      type: entry.type ?? type,
      amount: String(entry.amount ?? ''),
      description: entry.description ?? '',
      entry_date: entry.entry_date ?? todayString(),
    } : emptyMoneyForm(type));
    setMoneyFormError('');
    setMoneySaveStatus('idle');
    setMoneyModalOpen(true);
  };

  const closeMoneyModal = () => {
    if (moneySaveStatus === 'saving') return;
    setMoneyModalOpen(false);
    setEditingMoneyEntryId(null);
    setMoneyForm(emptyMoneyForm());
    setMoneyFormError('');
    setMoneySaveStatus('idle');
  };

  const updateMoneyForm = (field, value) => {
    setMoneyForm((prev) => ({ ...prev, [field]: value }));
    setMoneyFormError('');
  };

  const submitMoneyEntry = async (event) => {
    event.preventDefault();
    if (!selectedProject) return;
    const amount = Number(String(moneyForm.amount).replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) {
      setMoneyFormError(t("Amount must be greater than 0."));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(moneyForm.entry_date)) {
      setMoneyFormError(t("Choose a valid entry date."));
      return;
    }

    setMoneySaveStatus('saving');
    try {
      const payload = {
        ...moneyForm,
        project_id: selectedProject.id,
        amount,
      };
      if (editingMoneyEntryId) {
        await updateProjectMoneyEntry(editingMoneyEntryId, payload);
      } else {
        await createProjectMoneyEntry(payload);
      }
      closeMoneyModal();
    } catch (error) {
      setMoneyFormError(error.message || t("Failed to save project money entry."));
      setMoneySaveStatus('idle');
    }
  };

  const removeMoneyEntry = entry => confirmation.ask({ title: 'Delete entry?', message: 'Delete this project money entry?', label: 'Delete entry', action: async () => {
    setBusyId(`money:${entry.id}:delete`);
    setSessionError('');
    try {
      await deleteProjectMoneyEntry(entry.id);
    } catch (error) {
      setSessionError(error.message || t("Failed to delete money entry."));
      throw error;
    } finally {
      setBusyId('');
    }
  } });

  const editors = <>
    {projectModalOpen ? <ProjectSheet editing={Boolean(editingProjectId)} error={projectFormError} form={projectForm} onChange={updateProjectForm} onClose={closeProjectModal} onSubmit={submitProject} busy={projectSaveStatus === 'saving'} /> : null}
    {moneyModalOpen ? <MoneySheet editing={Boolean(editingMoneyEntryId)} error={moneyFormError} form={moneyForm} onChange={updateMoneyForm} onClose={closeMoneyModal} onSubmit={submitMoneyEntry} busy={moneySaveStatus === 'saving'}
      onDelete={() => { const entry = projectMoneyEntries.find((row) => row.id === editingMoneyEntryId); closeMoneyModal(); if (entry) removeMoneyEntry(entry); }} /> : null}
  </>;
  const problem = sessionError || projectsError || projectSessionsError;

  if (!selectedProject) return <div className="record-page project-workspace">
    {confirmation.dialog}
    <div className="record-heading"><h2>{t('Your projects')}</h2><button type="button" className="primary-button" aria-label={t('New Project')} onClick={openCreateProject}><Plus size={18} />{t('New')}</button></div>
    {problem ? <Failed message={t(problem)} onRetry={projectsError ? reloadProjects : undefined} /> : null}
    {projectsLoading ? <SkeletonRows label={t('Loading projects...')} /> : visibleProjects.length ? <div className="project-cards">{visibleProjects.map((project) => <ProjectCard key={project.id} project={project} running={activeSession?.project_id === project.id} sessions={sortSessions(project.project_sessions ?? [])} onOpen={() => selectProject(project.id)} />)}</div>
      : problem ? null : <p className="record-quiet">{t('No projects yet.')}</p>}
    {hoursThisWeek >= 1 / 60 ? <p className="record-quiet">{t('{duration} of project work this week', { duration: formatDuration(hoursThisWeek * 60) })}</p> : null}
    {editors}
  </div>;

  const sessions = sortSessions(projectSessions.filter((session) => session.project_id === selectedProject.id)), stats = getProjectStats(selectedProject, sessions);
  const running = activeSession?.project_id === selectedProject.id ? activeSession : null, balance = getProjectBalance(selectedProjectMoneyEntries), counted = selectedProject.goal_type !== 'hours';
  return <div className="record-page project-workspace" data-tick={tick}>
    {confirmation.dialog}
    <div className="record-heading"><button type="button" className="text-button" onClick={() => selectProject(null)}><ChevronLeft size={18} />{t('Projects')}</button>
      <button type="button" className="text-button" aria-label={t('Edit project')} onClick={() => openEditProject(selectedProject)}>{t('Edit')}</button></div>
    <header className="project-head">
      <h2>{selectedProject.name}</h2>
      {selectedProject.status !== 'active' ? <p>{statusLabel(selectedProject.status)}</p> : null}
      {selectedProject.notes ? <p>{selectedProject.notes}</p> : null}
      <p className="project-figure"><strong>{formatNumber(stats.completed, 1)}</strong> {t('of {target} {unit}', { target: formatNumber(stats.target, 1), unit: stats.unit })}</p>
      <span className="month-bar" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, stats.percent))}%` }} /></span>
    </header>
    {problem ? <Failed message={t(problem)} /> : null}
    <section className="record-section grid gap-3" aria-label={t('Work session')}>
      {running ? <><div className="record-heading"><h3>{t('Active Session')}</h3><strong className="project-clock">{formatDuration(getActiveSessionMinutes(running))}</strong></div>
        {running.target_output ? <p>{running.target_output}</p> : null}
        <Field label={t('What did you get done?')}><textarea rows={3} value={sessionProof} onChange={(event) => setSessionProof(event.target.value)} /></Field>
        {counted ? <Field label={t('Progress to add ({unit})', { unit: stats.unit })}><input inputMode="decimal" value={sessionDelta} onChange={(event) => setSessionDelta(event.target.value.replace(',', '.'))} /></Field> : null}
        <button type="button" className="primary-button" disabled={busyId === `session:${running.id}:end`} onClick={() => endSession(running)}>{busyId === `session:${running.id}:end` ? <Loader2 size={17} className="animate-spin" /> : null}{t('End Session')}</button></>
        : activeSession ? <p className="record-quiet">{t('Another project session is active.')} {t('End it before starting a new one.')}</p>
        : <><div className="record-heading"><h3>{t('Start Session')}</h3></div>
          <Field label={t('What will you work on?')}><input autoComplete="off" value={sessionTarget} onChange={(event) => setSessionTarget(event.target.value)} /></Field>
          <button type="button" className="primary-button" disabled={busyId === `project:${selectedProject.id}:start`} onClick={() => startSession(selectedProject)}>{busyId === `project:${selectedProject.id}:start` ? <Loader2 size={17} className="animate-spin" /> : <Play size={17} />}{t('Start Session')}</button></>}
    </section>
    {counted ? <details className="record-more"><summary>{t('Update progress')}<ChevronDown size={18} /></summary><div className="project-progress">
      <Field label={t('Add {v0}', { v0: stats.unit })}><input inputMode="decimal" value={progressInput} onChange={(event) => setProgressInput(event.target.value)} /></Field>
      <button type="button" className="primary-button" disabled={busyId === `project:${selectedProject.id}:progress`} onClick={() => addProgress(selectedProject)}>{t('Add Progress')}</button></div></details> : null}
    {sessions.length ? <section className="record-section grid gap-3" aria-label={t('Sessions')}><div className="record-heading"><h3>{t('Sessions')}</h3><span className="record-quiet">{formatDuration(stats.totalHours * 60)}</span></div>
      <div className="record-list">{sessions.map((session) => <article key={session.id} className="record-row"><div className="record-open"><span className="record-main"><strong>{session.proof_of_work || session.target_output || t('Project work session')}</strong>
        <span className="record-detail">{[formatDateTime(session.started_at), session.ended_at ? formatDuration(getSessionMinutes(session)) : t('In progress'), Number(session.progress_delta) > 0 && counted ? `+${formatNumber(session.progress_delta, 1)} ${stats.unit}` : ''].filter(Boolean).join(', ')}</span></span></div>
        <button type="button" className="round-button self-center" aria-label={t('Delete session')} title={t('Delete session')} disabled={busyId === `session:${session.id}:delete`} onClick={() => removeSession(session)}><Trash2 size={17} /></button></article>)}</div></section> : null}
    <details className="record-more"><summary><span>{t('Project money')}{selectedProjectMoneyEntries.length ? `: ${formatMoney(balance.netBalance, { sign: true })}` : ''}</span><ChevronDown size={18} /></summary><div className="grid gap-3">
      {projectMoneyEntriesError ? <Failed message={t(projectMoneyEntriesError)} /> : null}
      <div className="sheet-actions-pair"><button type="button" className="quiet-button" onClick={() => openMoneyModal('expense')}>{t('Add Expense')}</button><button type="button" className="quiet-button" onClick={() => openMoneyModal('revenue')}>{t('Add Revenue')}</button></div>
      {isInitialLoading(projectMoneyEntriesStatus, projectMoneyEntries) ? <SkeletonRows rows={2} /> : selectedProjectMoneyEntries.length ? <div className="record-list">{selectedProjectMoneyEntries.map((entry) => <RecordRow key={entry.id} title={entry.description || t(entry.type === 'revenue' ? 'Revenue' : 'Expense')} detail={formatDay(entry.entry_date)}
        side={formatMoney(entry.type === 'revenue' ? entry.amount : -entry.amount, { sign: true })} onOpen={() => openMoneyModal(entry.type, entry)} />)}</div> : null}
    </div></details>
    <ProjectWatch project={selectedProject} />
    <button type="button" className="text-button is-danger" disabled={busyId === `project:${selectedProject.id}:delete`} onClick={() => removeProject(selectedProject)}>{t('Delete project')}</button>
    {editors}
  </div>;
}

function ProjectCard({ onOpen, project, running, sessions }) {
  const stats = getProjectStats(project, sessions), last = sessions[0];
  return <button type="button" className="project-card" onClick={onOpen}>
    <strong>{project.name}</strong>
    <span className="record-detail">{running ? t('Session in progress') : [project.status !== 'active' ? statusLabel(project.status) : '', last ? t('Last worked on {day}', { day: formatDay(localDate(0, new Date(last.started_at)), { inline: true }) }) : ''].filter(Boolean).join(', ')}</span>
    <span className="month-bar" aria-hidden="true"><i style={{ width: `${Math.max(0, Math.min(100, stats.percent))}%` }} /></span>
    <span className="project-card-figure">{formatNumber(stats.completed, 1)} {t('of {target} {unit}', { target: formatNumber(stats.target, 1), unit: stats.unit })}</span>
  </button>;
}

function useDirty(form) {
  const start = useRef(form);
  return Object.keys(form).some((key) => String(form[key] ?? '') !== String(start.current[key] ?? ''));
}

function ProjectSheet({ editing, error, form, onChange, onClose, onSubmit, busy }) {
  const name = useRef(null), dirty = useDirty(form), title = editing ? t('Edit project') : t('New project');
  const bind = (field) => ({ value: form[field], onChange: (event) => onChange(field, event.target.value) });
  return <Sheet title={title} onClose={onClose} busy={busy} dirty={dirty} initialFocus={editing ? undefined : name}><form className="sheet-form" noValidate onSubmit={onSubmit}><fieldset disabled={busy}>
    <Field label={t('Project Name')}><input ref={name} autoComplete="off" maxLength={200} {...bind('name')} /></Field>
    <div className="form-pair"><Field label={t('Measured in')}><select {...bind('goal_type')}>{goalTypes.map((type) => <option key={type} value={type}>{t(goalNames[type])}</option>)}</select></Field>
      <Field label={t('Target Value')}><input inputMode="decimal" {...bind('target_value')} /></Field></div>
    {form.goal_type !== 'hours' ? <div className="form-pair"><Field label={t('Unit')}><input maxLength={40} value={unitText(form)} onChange={(event) => onChange('unit_label', event.target.value)} /></Field>
      <Field label={t('Done so far')}><input inputMode="decimal" {...bind('current_value')} /></Field></div> : null}
    <div className="form-pair"><Field label={t('Status')}><select {...bind('status')}>{statuses.map((status) => <option key={status} value={status}>{statusLabel(status)}</option>)}</select></Field>
      <Field label={t('Started')}><input type="date" {...bind('started_on')} /></Field></div>
    <Field label={t('Notes')}><textarea rows={2} {...bind('notes')} /></Field></fieldset>
    {error ? <p role="alert" className="sheet-error">{t(error)}</p> : null}
    <div className="sheet-actions"><SaveButton busy={busy} busyLabel={t('Saving...')}>{editing ? t('Save changes') : t('Create Project')}</SaveButton></div></form></Sheet>;
}

function MoneySheet({ editing, error, form, onChange, onClose, onSubmit, onDelete, busy }) {
  const amount = useRef(null), dirty = useDirty(form), revenue = form.type === 'revenue';
  return <Sheet title={revenue ? t('Project Revenue') : t('Project Expense')} onClose={onClose} busy={busy} dirty={dirty} initialFocus={editing ? undefined : amount}><form className="sheet-form" noValidate onSubmit={onSubmit}><fieldset disabled={busy}>
    <Segments label={t('Type')} value={form.type} options={[['expense', t('Expense')], ['revenue', t('Revenue')]]} onChange={(value) => onChange('type', value)} />
    <Field label={t('Amount')} className="is-amount"><input ref={amount} inputMode="decimal" autoComplete="off" placeholder={amountHint()} value={form.amount} onChange={(event) => onChange('amount', event.target.value)} /></Field>
    <Field label={t('Description')}><input autoComplete="off" maxLength={200} value={form.description} onChange={(event) => onChange('description', event.target.value)} /></Field>
    <Field label={t('Date')}><input type="date" value={form.entry_date} onChange={(event) => onChange('entry_date', event.target.value)} /></Field></fieldset>
    {error ? <p role="alert" className="sheet-error">{t(error)}</p> : null}
    <div className="sheet-actions"><SaveButton busy={busy} busyLabel={t('Saving...')}>{editing ? t('Save changes') : revenue ? t('Add Revenue') : t('Add Expense')}</SaveButton>
      {editing ? <button type="button" className="quiet-button is-danger" disabled={busy} onClick={onDelete}>{t('Delete entry')}</button> : null}</div></form></Sheet>;
}

function getProjectStats(project, sessions = []) {
  const totalMinutes = sessions.reduce((sum, session) => sum + getSessionMinutes(session), 0);
  const totalHours = totalMinutes / 60;
  const weekHours = sessions.filter((session) => isThisWeek(session.started_at)).reduce((sum, session) => sum + getSessionMinutes(session) / 60, 0);
  const target = Number(project.target_value ?? 0);
  const completed = project.goal_type === 'hours' ? totalHours : Number(project.current_value ?? 0);
  const percent = target > 0 ? Math.min(100, (completed / target) * 100) : 0;
  return {
    completed,
    percent,
    target,
    totalHours,
    unit: unitText(project),
    weekHours,
  };
}

function getProjectBalance(entries = []) {
  const totalExpenses = entries
    .filter((entry) => entry.type === 'expense')
    .reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0);
  const totalRevenue = entries
    .filter((entry) => entry.type === 'revenue')
    .reduce((sum, entry) => sum + Number(entry.amount ?? 0), 0);
  return {
    netBalance: totalRevenue - totalExpenses,
    totalExpenses,
    totalRevenue,
  };
}

function getSessionMinutes(session) {
  if (session.duration_minutes !== null && session.duration_minutes !== undefined && Number.isFinite(Number(session.duration_minutes))) {
    return Number(session.duration_minutes);
  }
  if (!session.ended_at) return getActiveSessionMinutes(session);
  return Math.max(0, Math.round((new Date(session.ended_at).getTime() - new Date(session.started_at).getTime()) / 60000));
}

function getActiveSessionMinutes(session) {
  return Math.max(0, Math.round((Date.now() - new Date(session.started_at).getTime()) / 60000));
}

function sortSessions(sessions) {
  return sessions.slice().sort((a, b) => new Date(b.started_at ?? b.created_at ?? 0) - new Date(a.started_at ?? a.created_at ?? 0));
}

function validateProjectForm(form) {
  if (!form.name.trim()) return 'Project name is required.';
  const target = Number(String(form.target_value).replace(',', '.'));
  if (!Number.isFinite(target) || target <= 0) return 'Target value must be greater than 0.';
  if (!statuses.includes(form.status)) return 'Choose a valid status.';
  if (!goalTypes.includes(form.goal_type)) return 'Choose a valid goal type.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.started_on)) return 'Choose a valid start date.';
  return '';
}

function defaultGoalLabel(goalType) {
  if (goalType === 'hours') return 'Hours';
  if (goalType === 'tasks') return 'Tasks';
  if (goalType === 'content') return 'Posts';
  if (goalType === 'units') return 'Units';
  return 'Goal';
}

function defaultUnitLabel(goalType) {
  if (goalType === 'hours') return 'hours';
  if (goalType === 'tasks') return 'tasks';
  if (goalType === 'content') return 'posts';
  if (goalType === 'units') return 'units';
  return 'units';
}

function isInitialLoading(status, rows) {
  return (status === 'idle' || status === 'loading') && rows.length === 0;
}

function isThisWeek(value) {
  if (!value) return false;
  const date = new Date(value);
  const now = new Date();
  const start = new Date(now);
  const day = start.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + diff);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);
  return date >= start && date < end;
}

function todayString() {
  return localDate();
}

function formatDateTime(value) {
  if (!value) return '';
  return new Date(value).toLocaleString(getLocale(), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
