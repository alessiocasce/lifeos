import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { recoveryReturn } from '../utils/authRecovery';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { useUserSettings } from '../hooks/useUserSettings';
import { workoutRestApi } from '../services/workoutRestApi';
import { setLanguage, t } from '../i18n';
import { avatarCache } from '../utils/avatarCache';
import { isValidTabId, pathToTab, tabFromCurrentPath, tabToPath } from '../utils/tabRoutes';
import { addDays, localDate } from '../utils/date';
import { createUndoQueue, UNDO_MS } from '../utils/undoQueue';
import { dismissToast, showToast } from '../utils/toast';
import { dropRecord, failRecord, overlayRecords, queueRecord, readRecords, settleRecord } from '../utils/recordOutbox';
import { eraseSnapshots, readLastAccount, readSnapshot, rememberAccount, writeSnapshot } from '../utils/snapshot';
import { normalizeHygieneObject } from '../utils/habits';
import { dropWorkoutOutbox, failOutbox, friendlyWorkoutError, hasPendingSets, isNetworkError, overlayOutbox, queueOutbox, readOutbox, settleOutbox, withTimeout } from '../utils/workoutOutbox';
import { chooseWorkoutSession, clearTrainingUser, clearWorkoutDraft, isForgottenWorkout, readTrainingWorkspace, shouldResumeTraining, writeTrainingWorkspace } from '../utils/workoutContinuity';
import {
  authApi,
  aiActionLogApi,
  aiChatMessageApi,
  aiChatThreadApi,
  aiInsightApi,
  aiMemoryApi,
  aiReportApi,
  calendarEventApi,
  calendarSeriesApi,
  dailyReviewApi,
  expenseApi,
  healthLogApi,
  memoApi,
  personalSettingsApi,
  projectApi,
  projectMoneyEntryApi,
  projectSessionApi,
  workoutApi,
  workoutSetApi,
  workoutTemplateApi,
  workoutTemplateExerciseApi,
} from '../services/lifeosApi';

const LifeOSContext = createContext(null);
const today = () => localDate();
const SET_SAVE_TIMEOUT_MS = 14000;
const OUTBOX_RETRY_MS = 30000;
const SCREEN_DATA = {
  home: ['calendar', 'memos', 'workouts', 'workout_templates', 'health', 'projects'],
  workout: ['workouts', 'workout_templates'],
  calendar: ['calendar'], memos: ['memos'], health: ['health'],
  finances: ['selected_month_expenses', 'expenses'],
  projects: ['projects', 'project_money'],
  recap: ['workouts', 'calendar', 'memos', 'expenses', 'health', 'projects'],
};
// The account this device was left open on, so the app opens filled in and checks behind.
function readBoot() {
  if (!isSupabaseConfigured || recoveryReturn || /access_token=|[?&]code=|error=/.test(window.location.href)) return { user: null, snapshot: {} };
  const user = readLastAccount(), snapshot = readSnapshot(user?.id);
  return snapshot.profile?.username ? { user, snapshot } : { user: null, snapshot: {} };
}
const WORKOUT_ACTIONS = ['createWorkoutSession', 'updateWorkoutSession', 'endWorkoutSession', 'deleteWorkoutSession',
  'createWorkoutSet', 'updateWorkoutSet', 'deleteWorkoutSet', 'deleteWorkoutExercise', 'saveWorkoutTemplateDraft',
  'createWorkoutTemplate', 'updateWorkoutTemplate', 'deleteWorkoutTemplate', 'createWorkoutTemplateExercise',
  'updateWorkoutTemplateExercise', 'deleteWorkoutTemplateExercise', 'reorderWorkoutTemplateExercise'];

export function LifeOSProvider({ children }) {
  const [activeTab, setActiveTabState] = useState(() => tabFromCurrentPath());
  const [boot] = useState(readBoot);
  const [authUser, setAuthUser] = useState(boot.user);
  const [passwordRecovery, setPasswordRecovery] = useState(recoveryReturn);
  const userSettings = useUserSettings(authUser?.id, boot.user && boot.user.id === authUser?.id ? boot.snapshot : null);
  useEffect(() => { avatarCache.clear(); return () => avatarCache.clear(); }, [authUser?.id]);
  useEffect(() => { setLanguage(userSettings.preferences.language); }, [authUser?.id, userSettings.preferences.language]);
  const [authStatus, setAuthStatus] = useState(boot.user ? 'ready' : isSupabaseConfigured ? 'loading' : 'not-configured');
  const [authError, setAuthError] = useState('');
  const [serverWorkoutSessions, setWorkoutSessions] = useState([]);
  const [outbox, setOutbox] = useState([]);
  // Sets still waiting for the server are drawn over the server's rows, never mixed into them.
  const workoutSessions = useMemo(() => {
    const waiting = new Set(outbox.map(entry => entry.workout_id));
    return overlayOutbox(serverWorkoutSessions, outbox).map(session => waiting.has(session.id)
      ? { ...session, workout_sets: sortWorkoutSets(session.workout_sets) } : session);
  }, [serverWorkoutSessions, outbox]);
  const workoutJournal = useRef([]);
  const continuedWorkoutId = useRef(null);
  // Opening a forgotten workout on purpose keeps it selected through refreshes.
  const selectWorkout = useCallback((id) => { continuedWorkoutId.current = id; setActiveWorkoutId(id); }, []);
  const flushingOutbox = useRef(null);
  const unresolvedSetSave = useRef(null);
  const [activeWorkoutId, setActiveWorkoutId] = useState(null);
  const [workoutSessionsStatus, setWorkoutSessionsStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [workoutSessionsError, setWorkoutSessionsError] = useState('');
  const [workoutHistory, setWorkoutHistory] = useState({ hasMore: false, loading: false, error: '' });
  const historyPaging = useRef({ cursor: null, pages: 1, generation: 0, loading: false, hasMore: false });
  const pinnedHistoryWorkout = useRef(null);
  const retainHistoryWorkout = useCallback((id, row) => {
    pinnedHistoryWorkout.current = id;
    if (row?.id === id && row.user_id === authUser?.id) {
      setWorkoutSessions(previous => previous.some(session => session.id === id) ? previous : [...previous, row]);
    }
  }, [authUser?.id]);
  // Changes made while a refresh is in flight are replayed over its older rows,
  // so a refresh can never erase something that was just saved. Keep every
  // change idempotent: the refreshed rows may already contain it.
  const changeWorkouts = useCallback((change) => {
    if (historyPaging.current.loading) workoutJournal.current.push(change);
    setWorkoutSessions(change);
  }, []);
  const replayWorkoutChanges = useCallback(rows => workoutJournal.current.reduce((current, change) => change(current), rows), []);
  const [workoutTemplates, setWorkoutTemplates] = useState(() => sortWorkoutTemplates(boot.snapshot.workoutTemplates));
  const [workoutTemplatesStatus, setWorkoutTemplatesStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [workoutTemplatesError, setWorkoutTemplatesError] = useState('');
  const [healthLogs, setHealthLogs] = useState([]);
  const [healthLogsStatus, setHealthLogsStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [healthLogsError, setHealthLogsError] = useState('');
  // Rows as the server returned them. Waiting changes and pending deletions are drawn over
  // them below, so every screen agrees and a refresh can never undo what was just done.
  const [records, setRecords] = useState(() => readRecords(boot.user?.id));
  const [undoing, setUndoing] = useState([]);
  const deletedIds = useRef(new Set());
  const recordRevision = useRef({ expense: 0, memo: 0, event: 0 });
  const failedLoads = useRef(new Set());
  const lastExpenseMonthRange = useRef(null);
  const view = (rows, kind) => {
    const hidden = new Set(undoing.flatMap(entry => entry.ids));
    return overlayRecords(rows, records, kind).filter(row => !hidden.has(row.id) && !deletedIds.current.has(row.id));
  };
  const [serverExpenses, setExpenses] = useState(() => boot.snapshot.expenses ?? []);
  const expenses = useMemo(() => sortExpenses(view(serverExpenses, 'expense')), [serverExpenses, records, undoing]);
  const [expensesStatus, setExpensesStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [expensesError, setExpensesError] = useState('');
  const [serverMonthlyExpenses, setMonthlyExpenses] = useState([]);
  const monthlyExpenses = useMemo(() => {
    const range = lastExpenseMonthRange.current;
    return sortExpenses(view(serverMonthlyExpenses, 'expense').filter(row => !range || row.spent_on >= range.startDate && row.spent_on < range.endDate));
  }, [serverMonthlyExpenses, records, undoing]);
  const [monthlyExpensesStatus, setMonthlyExpensesStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [monthlyExpensesError, setMonthlyExpensesError] = useState('');
  const [serverCalendarEvents, setCalendarEvents] = useState(() => boot.snapshot.calendarEvents ?? []);
  const calendarEvents = useMemo(() => sortCalendarEvents(view(serverCalendarEvents, 'event')), [serverCalendarEvents, records, undoing]);
  const [calendarEventsStatus, setCalendarEventsStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [calendarEventsError, setCalendarEventsError] = useState('');
  const [serverMemos, setMemos] = useState(() => boot.snapshot.memos ?? []);
  const memos = useMemo(() => sortMemos(view(serverMemos, 'memo')), [serverMemos, records, undoing]);
  const [memosStatus, setMemosStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [memosError, setMemosError] = useState('');
  const [projects, setProjects] = useState(() => sortProjects(boot.snapshot.projects));
  const [projectsStatus, setProjectsStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [projectsError, setProjectsError] = useState('');
  const [projectSessions, setProjectSessions] = useState([]);
  const [projectSessionsStatus, setProjectSessionsStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [projectSessionsError, setProjectSessionsError] = useState('');
  const [projectMoneyEntries, setProjectMoneyEntries] = useState([]);
  const [projectMoneyEntriesStatus, setProjectMoneyEntriesStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [projectMoneyEntriesError, setProjectMoneyEntriesError] = useState('');
  const [dailyReviews, setDailyReviews] = useState([]);
  const [dailyReviewsStatus, setDailyReviewsStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [dailyReviewsError, setDailyReviewsError] = useState('');
  const [aiActionLogs, setAiActionLogs] = useState([]);
  const [aiActionLogsStatus, setAiActionLogsStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [aiActionLogsError, setAiActionLogsError] = useState('');
  const [aiChatThreads, setAiChatThreads] = useState([]);
  const [aiChatThreadsStatus, setAiChatThreadsStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [aiChatThreadsError, setAiChatThreadsError] = useState('');
  const [activeAiThreadId, setActiveAiThreadId] = useState(null);
  const [activeAiChatMessages, setActiveAiChatMessages] = useState([]);
  const [aiChatMessagesStatus, setAiChatMessagesStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [aiChatMessagesError, setAiChatMessagesError] = useState('');
  const [aiMemories, setAiMemories] = useState([]);
  const [aiMemoriesStatus, setAiMemoriesStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [aiMemoriesError, setAiMemoriesError] = useState('');
  const [aiInsights, setAiInsights] = useState([]);
  const [aiInsightsStatus, setAiInsightsStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [aiInsightsError, setAiInsightsError] = useState('');
  const [aiVaultDocuments, setAiVaultDocuments] = useState([]);
  const [aiVaultStatus, setAiVaultStatus] = useState(isSupabaseConfigured ? 'idle' : 'not-configured');
  const [aiVaultError, setAiVaultError] = useState('');
  const [personal, setPersonal] = useState(() => ({ monthly_budget: null, habits: null, ...boot.snapshot.personal }));
  const [personalStatus, setPersonalStatus] = useState('idle');
  const [refreshState, setRefreshState] = useState('idle');
  const [refreshError, setRefreshError] = useState('');
  const [lastRefreshAt, setLastRefreshAt] = useState(null);
  const [unsavedWorkBySource, setUnsavedWorkBySource] = useState({});
  const lastAuthUserId = useRef(boot.user?.id ?? null);
  const lastCalendarRangeRequest = useRef(0);
  const calendarSpan = useRef(null);
  const refreshPromiseRef = useRef(null);
  const activeAiThreadIdRef = useRef(null);
  const activeWorkoutIdRef = useRef(activeWorkoutId);
  activeWorkoutIdRef.current = activeWorkoutId;
  const userNavigatedRef = useRef(false);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const workspaceRestoredFor = useRef(null);

  const setActiveTab = useCallback((tabId) => {
    const nextTab = isValidTabId(tabId) ? tabId : 'home';
    if (nextTab !== activeTabRef.current && !document.dispatchEvent(new CustomEvent('lifeos:before-navigate', { cancelable: true, detail: { proceed: () => setActiveTab(nextTab) } }))) return false;
    userNavigatedRef.current = true;
    setActiveTabState(nextTab);
    writeTrainingWorkspace(lastAuthUserId.current, { tab: nextTab, sessionId: activeWorkoutIdRef.current });

    if (typeof window === 'undefined') return;
    const nextPath = tabToPath(nextTab);
    const currentPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (currentPath !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    return true;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handlePopState = () => {
      const tab = pathToTab(window.location.pathname);
      if (tab !== activeTabRef.current && !document.dispatchEvent(new CustomEvent('lifeos:before-navigate', { cancelable: true, detail: { proceed: () => setActiveTab(tab) } }))) {
        window.history.replaceState({}, '', tabToPath(activeTabRef.current));
        return;
      }
      userNavigatedRef.current = true;
      setActiveTabState(tab);
      writeTrainingWorkspace(lastAuthUserId.current, { tab, sessionId: activeWorkoutIdRef.current });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const undoQueue = useRef(null);
  const clearUserScopedState = useCallback((status = 'idle') => {
    historyPaging.current = { cursor: null, pages: 1, generation: historyPaging.current.generation + 1, loading: false, hasMore: false };
    setWorkoutHistory({ hasMore: false, loading: false, error: '' });
    pinnedHistoryWorkout.current = null;
    setWorkoutSessions([]);
    setOutbox([]);
    setRecords([]);
    undoQueue.current?.drop();
    deletedIds.current.clear();
    calendarSpan.current = null;
    workoutJournal.current = [];
    unresolvedSetSave.current = null;
    continuedWorkoutId.current = null;
    setActiveWorkoutId(null);
    setWorkoutSessionsError('');
    setWorkoutSessionsStatus(status);
    setWorkoutTemplates([]);
    setWorkoutTemplatesError('');
    setWorkoutTemplatesStatus(status);
    setHealthLogs([]);
    setHealthLogsError('');
    setHealthLogsStatus(status);
    setExpenses([]);
    setExpensesError('');
    setExpensesStatus(status);
    setMonthlyExpenses([]);
    setMonthlyExpensesError('');
    setMonthlyExpensesStatus(status);
    setCalendarEvents([]);
    setCalendarEventsError('');
    setCalendarEventsStatus(status);
    lastCalendarRangeRequest.current += 1;
    setMemos([]);
    setMemosError('');
    setMemosStatus(status);
    setProjects([]);
    setProjectsError('');
    setProjectsStatus(status);
    setProjectSessions([]);
    setProjectSessionsError('');
    setProjectSessionsStatus(status);
    setProjectMoneyEntries([]);
    setProjectMoneyEntriesError('');
    setProjectMoneyEntriesStatus(status);
    setDailyReviews([]);
    setDailyReviewsError('');
    setDailyReviewsStatus(status);
    setAiActionLogs([]);
    setAiActionLogsError('');
    setAiActionLogsStatus(status);
    setAiChatThreads([]);
    setAiChatThreadsError('');
    setAiChatThreadsStatus(status);
    setActiveAiThreadId(null);
    activeAiThreadIdRef.current = null;
    setActiveAiChatMessages([]);
    setAiChatMessagesError('');
    setAiChatMessagesStatus(status);
    setAiMemories([]);
    setAiMemoriesError('');
    setAiMemoriesStatus(status);
    setAiInsights([]);
    setAiInsightsError('');
    setAiInsightsStatus(status);
    setAiVaultDocuments([]);
    setAiVaultError('');
    setAiVaultStatus(status);
    setPersonal({ monthly_budget: null, habits: null });
    setPersonalStatus(status);
    setRefreshState('idle');
    setRefreshError('');
    setLastRefreshAt(null);
    setUnsavedWorkBySource({});
    lastExpenseMonthRange.current = null;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setAuthStatus('not-configured');
      return;
    }

    let active = true;

    authApi
      .getSession()
      .then(({ session }) => {
        if (!active) return;
        const nextUser = session?.user ?? null;
        if (lastAuthUserId.current !== (nextUser?.id ?? null)) {
          if (lastAuthUserId.current) eraseSnapshots();
          clearUserScopedState(nextUser ? 'idle' : 'no-session');
          lastAuthUserId.current = nextUser?.id ?? null;
        }
        setAuthUser((current) => (current?.id === nextUser?.id ? current : nextUser));
        setAuthStatus('ready');
      })
      .catch((error) => {
        // Offline with an expired session: what this device already knows stays usable.
        if (!active || boot.user && lastAuthUserId.current === boot.user.id) return;
        setAuthError(error.message || 'Failed to load Supabase session.');
        setAuthStatus('error');
      });

    const subscription = authApi.onAuthStateChange((_event, session) => {
      if (_event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (_event === 'SIGNED_OUT') setPasswordRecovery(false);
      // A session that could not be refreshed yet is not a sign-out; getSession settles it.
      if (_event === 'INITIAL_SESSION' && !session && boot.user && lastAuthUserId.current === boot.user.id) return;
      const nextUser = session?.user ?? null;
      if (lastAuthUserId.current !== (nextUser?.id ?? null)) {
        if (lastAuthUserId.current) {
          clearTrainingUser(lastAuthUserId.current);
          eraseSnapshots();
          workoutRestApi.detachLocalDevice().catch(() => {});
        }
        workspaceRestoredFor.current = null;
        clearUserScopedState(nextUser ? 'idle' : 'no-session');
        lastAuthUserId.current = nextUser?.id ?? null;
      }
      setAuthUser((current) => (current?.id === nextUser?.id ? current : nextUser));
      setAuthStatus('ready');
      setAuthError('');
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [clearUserScopedState]);

  const loadWorkoutSessions = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setWorkoutSessionsStatus('not-configured');
      return;
    }

    if (!authUser) {
      setWorkoutSessions([]);
      setActiveWorkoutId(null);
      setWorkoutSessionsStatus('no-session');
      return;
    }

    setWorkoutSessionsStatus('loading');
    setWorkoutSessionsError('');
    const generation = ++historyPaging.current.generation;
    historyPaging.current.loading = true;
    workoutJournal.current = [];
    setWorkoutHistory(previous => ({ ...previous, loading: true, error: '' }));
    try {
      let page;
      let rows = [];
      for (let index = 0; index < historyPaging.current.pages; index++) {
        page = await workoutApi.page(page?.cursor);
        if (lastAuthUserId.current !== authUser.id || generation !== historyPaging.current.generation) return;
        rows.push(...page.rows);
        if (!page.hasMore) break;
      }
      rows = [...new Map(rows.map(row => [row.id, row])).values()];
      const workspace = readTrainingWorkspace(authUser.id);
      for (const wanted of new Set([activeWorkoutIdRef.current || workspace?.sessionId, pinnedHistoryWorkout.current])) {
        if (!wanted || rows.some(row => row.id === wanted)) continue;
        const saved = await workoutApi.get(wanted);
        if (lastAuthUserId.current !== authUser.id || generation !== historyPaging.current.generation) return;
        if (saved) rows.push(saved);
      }
      rows = replayWorkoutChanges(rows);
      historyPaging.current = { ...historyPaging.current, cursor: page.cursor, hasMore: page.hasMore, loading: false };
      setWorkoutHistory({ hasMore: page.hasMore, loading: false, error: '' });
      setWorkoutSessions(rows ?? []);
      setActiveWorkoutId((currentId) => chooseWorkoutSession(overlayOutbox(rows, readOutbox(authUser.id)), currentId, workspace, today(), { continuedId: continuedWorkoutId.current }));
      if (workspaceRestoredFor.current !== authUser.id) {
        if (shouldResumeTraining({ pathname: window.location.pathname, workspace, sessions: rows, userNavigated: userNavigatedRef.current })) {
          setActiveTabState('workout');
          window.history.replaceState({}, '', '/workout');
        }
        workspaceRestoredFor.current = authUser.id;
      }
      for (const session of rows ?? []) {
        if (session.ended_at) clearWorkoutDraft(authUser.id, session.id);
      }
      if (workspace?.sessionId && !rows.some((session) => session.id === workspace.sessionId)) clearWorkoutDraft(authUser.id, workspace.sessionId);
      setWorkoutSessionsStatus('ready');
    } catch (error) {
      if (lastAuthUserId.current !== authUser.id || generation !== historyPaging.current.generation) return;
      historyPaging.current.loading = false;
      const message = friendlyWorkoutError(error).message;
      setWorkoutHistory(previous => ({ ...previous, loading: false, error: message }));
      setWorkoutSessionsError(message || 'Failed to load workout sessions.');
      setWorkoutSessionsStatus('error');
      failedLoads.current.add('workouts');
    }
  }, [authUser, replayWorkoutChanges]);

  const loadMoreWorkoutSessions = useCallback(async () => {
    const paging = historyPaging.current;
    if (!authUser || paging.loading || !paging.hasMore) return;
    paging.loading = true;
    workoutJournal.current = [];
    const generation = paging.generation;
    setWorkoutHistory(previous => ({ ...previous, loading: true, error: '' }));
    try {
      const page = await workoutApi.page(paging.cursor);
      if (lastAuthUserId.current !== authUser.id || generation !== historyPaging.current.generation) return;
      const older = replayWorkoutChanges(page.rows);
      setWorkoutSessions(previous => [...new Map([...older, ...previous].map(row => [row.id, row])).values()]);
      historyPaging.current = { ...paging, cursor: page.cursor, hasMore: page.hasMore, pages: paging.pages + 1, loading: false };
      setWorkoutHistory({ hasMore: page.hasMore, loading: false, error: '' });
    } catch (error) {
      if (lastAuthUserId.current !== authUser.id || generation !== historyPaging.current.generation) return;
      paging.loading = false;
      setWorkoutHistory(previous => ({ ...previous, loading: false, error: friendlyWorkoutError(error).message }));
    }
  }, [authUser, replayWorkoutChanges]);

  // Send queued sets in the order they were logged. One pass at a time; the
  // device ID on each set makes repeating an unanswered save harmless.
  const syncWorkoutSets = useCallback(() => {
    const userId = authUser?.id;
    if (!userId) return Promise.resolve();
    if (flushingOutbox.current?.userId === userId) return flushingOutbox.current.promise;
    const run = async () => {
      for (const { id } of readOutbox(userId)) {
        const entry = readOutbox(userId).find(item => item.id === id);
        if (!entry) continue;
        try {
          if (lastAuthUserId.current !== userId) return;
          if (entry.op === 'delete') {
            await withTimeout(workoutSetApi.delete(id), SET_SAVE_TIMEOUT_MS);
            if (lastAuthUserId.current !== userId) return;
            changeWorkouts(rows => removeWorkoutSets(rows, new Set([id])));
          } else {
            const saved = await withTimeout(workoutSetApi.create({ ...entry.row, id }), SET_SAVE_TIMEOUT_MS);
            if (lastAuthUserId.current !== userId) return;
            changeWorkouts(rows => upsertWorkoutSet(rows, saved));
            window.dispatchEvent(new CustomEvent('lifeos:workout-set-saved', { detail: { userId, sessionId: saved.workout_id } }));
          }
          settleOutbox(userId, id, entry.rev);
        } catch (error) {
          if (lastAuthUserId.current !== userId) return;
          // No answer, or signed out on the server: keep everything and try later.
          if (isNetworkError(error) || ['42501', 'PGRST301', 'PGRST303'].includes(error?.code)) return;
          if (error?.code === '23503') {
            const parent = await workoutApi.get(entry.workout_id).catch(() => undefined);
            if (parent === null && lastAuthUserId.current === userId) { settleOutbox(userId, id, entry.rev); continue; }
          }
          failOutbox(userId, id, entry.rev, error?.message);
        } finally {
          if (lastAuthUserId.current === userId) setOutbox(readOutbox(userId));
        }
      }
    };
    const promise = run().finally(() => { if (flushingOutbox.current?.promise === promise) flushingOutbox.current = null; });
    flushingOutbox.current = { userId, promise };
    return promise;
  }, [authUser, changeWorkouts]);

  useEffect(() => {
    const userId = authUser?.id;
    if (!userId) return undefined;
    const attempt = () => {
      setOutbox(previous => { const next = readOutbox(userId); return previous.length || next.length ? next : previous; });
      if (document.visibilityState !== 'hidden' && readOutbox(userId).length) syncWorkoutSets();
    };
    attempt();
    const interval = setInterval(attempt, OUTBOX_RETRY_MS);
    window.addEventListener('online', attempt);
    window.addEventListener('pageshow', attempt);
    document.addEventListener('visibilitychange', attempt);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', attempt);
      window.removeEventListener('pageshow', attempt);
      document.removeEventListener('visibilitychange', attempt);
    };
  }, [authUser, syncWorkoutSets]);

  useEffect(() => {
    loadWorkoutSessions();
  }, [loadWorkoutSessions]);

  useEffect(() => {
    if (!authUser) return undefined;
    let lastReconciled = Date.now();
    const reconcile = (event) => {
      if (document.visibilityState === 'hidden') return;
      if (event.type !== 'online' && Date.now() - lastReconciled < 60000) return;
      lastReconciled = Date.now();
      loadWorkoutSessions();
    };
    window.addEventListener('online', reconcile);
    window.addEventListener('pageshow', reconcile);
    document.addEventListener('visibilitychange', reconcile);
    return () => {
      window.removeEventListener('online', reconcile);
      window.removeEventListener('pageshow', reconcile);
      document.removeEventListener('visibilitychange', reconcile);
    };
  }, [authUser, loadWorkoutSessions]);

  useEffect(() => {
    if (authUser && workoutSessionsStatus === 'ready' && workspaceRestoredFor.current === authUser.id) {
      writeTrainingWorkspace(authUser.id, { tab: activeTab, sessionId: activeWorkoutId });
    }
  }, [authUser, activeTab, activeWorkoutId, workoutSessionsStatus]);

  const loadWorkoutTemplates = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setWorkoutTemplatesStatus('not-configured');
      return;
    }

    if (!authUser) {
      setWorkoutTemplates([]);
      setWorkoutTemplatesStatus('no-session');
      return;
    }

    setWorkoutTemplatesStatus('loading');
    setWorkoutTemplatesError('');
    try {
      const rows = await workoutTemplateApi.list();
      if (lastAuthUserId.current !== authUser.id) return;
      setWorkoutTemplates(sortWorkoutTemplates(rows ?? []));
      setWorkoutTemplatesStatus('ready');
      return rows ?? [];
    } catch (error) {
      setWorkoutTemplatesError(friendlyWorkoutError(error).message || 'Failed to load workout templates.');
      setWorkoutTemplatesStatus('error');
      failedLoads.current.add('workout_templates');
    }
  }, [authUser]);

  useEffect(() => {
    loadWorkoutTemplates();
  }, [loadWorkoutTemplates]);

  const loadHealthLogs = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setHealthLogsStatus('not-configured');
      return;
    }

    if (!authUser) {
      setHealthLogs([]);
      setHealthLogsStatus('no-session');
      return;
    }

    setHealthLogsStatus('loading');
    setHealthLogsError('');
    try {
      const rows = await healthLogApi.list();
      if (lastAuthUserId.current !== authUser.id) return;
      const sortedRows = sortHealthLogs(rows ?? []);
      setHealthLogs(sortedRows);
      setHealthLogsStatus('ready');
    } catch (error) {
      setHealthLogsError(error.message || 'Failed to load health logs.');
      setHealthLogsStatus('error');
      failedLoads.current.add('health');
    }
  }, [authUser]);

  useEffect(() => {
    loadHealthLogs();
  }, [loadHealthLogs]);

  // A list read while something was being saved may miss it, so it is read again.
  const readSettled = useCallback(async (kind, read) => {
    for (let attempt = 0; ; attempt++) {
      const before = recordRevision.current[kind];
      const rows = await read();
      if (before === recordRevision.current[kind] || attempt === 2) return rows;
    }
  }, []);

  const loadExpenses = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setExpensesStatus('not-configured');
      return;
    }

    if (!authUser) {
      setExpenses([]);
      setExpensesStatus('no-session');
      return;
    }

    setExpensesStatus('loading');
    setExpensesError('');
    try {
      const rows = await readSettled('expense', () => expenseApi.list());
      if (lastAuthUserId.current !== authUser.id) return;
      setExpenses(sortExpenses(rows ?? []));
      setExpensesStatus('ready');
    } catch (error) {
      setExpensesError(error.message || 'Failed to load expenses.');
      setExpensesStatus('error');
      failedLoads.current.add('expenses');
    }
  }, [authUser]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const loadExpenseMonth = useCallback(async (startDate, endDate) => {
    lastExpenseMonthRange.current = { startDate, endDate };
    if (!isSupabaseConfigured) {
      setMonthlyExpensesStatus('not-configured');
      return [];
    }

    if (!authUser) {
      setMonthlyExpenses([]);
      setMonthlyExpensesStatus('no-session');
      return [];
    }

    setMonthlyExpensesStatus('loading');
    setMonthlyExpensesError('');
    try {
      const rows = await readSettled('expense', () => expenseApi.listByDateRange(startDate, endDate));
      if (lastAuthUserId.current !== authUser.id || lastExpenseMonthRange.current?.startDate !== startDate) return [];
      const sortedRows = sortExpenses(rows ?? []);
      setMonthlyExpenses(sortedRows);
      setMonthlyExpensesStatus('ready');
      return sortedRows;
    } catch (error) {
      setMonthlyExpensesError(error.message || 'Failed to load monthly expenses.');
      setMonthlyExpensesStatus('error');
      failedLoads.current.add('selected_month_expenses');
      return [];
    }
  }, [authUser]);

  const loadExpenseRange = useCallback(async (startDate, endDate) => {
    if (!isSupabaseConfigured || !authUser) return [];
    return sortExpenses(await expenseApi.listByDateRange(startDate, endDate));
  }, [authUser]);

  const loadCalendarRange = useCallback(async (startDate, endDate) => {
    if (!isSupabaseConfigured) {
      setCalendarEventsStatus('not-configured');
      return [];
    }

    if (!authUser) {
      lastCalendarRangeRequest.current += 1;
      setCalendarEvents([]);
      setCalendarEventsStatus('no-session');
      return [];
    }

    const requestId = ++lastCalendarRangeRequest.current;
    const span = calendarSpan.current;
    calendarSpan.current = span ? { start: span.start < startDate ? span.start : startDate, end: span.end > endDate ? span.end : endDate } : { start: startDate, end: endDate };
    setCalendarEventsStatus('loading');
    setCalendarEventsError('');
    try {
      const rows = await readSettled('event', () => calendarEventApi.listByRange(startDate, endDate));
      if (lastAuthUserId.current !== authUser.id) return [];
      // Only the days just read are replaced; the rest of the calendar stays on screen.
      const read = new Set((rows ?? []).map(row => row.id));
      setCalendarEvents(previous => [...previous.filter(row => !read.has(row.id) && (row.event_date < startDate || row.event_date >= endDate)), ...(rows ?? [])]);
      if (lastCalendarRangeRequest.current === requestId) setCalendarEventsStatus('ready');
      return sortCalendarEvents(rows ?? []);
    } catch (error) {
      if (lastAuthUserId.current !== authUser.id || lastCalendarRangeRequest.current !== requestId) return [];
      setCalendarEventsError(calendarErrorMessage(error, 'Failed to load calendar events.'));
      setCalendarEventsStatus('error');
      failedLoads.current.add('calendar');
      return [];
    }
  }, [authUser, readSettled]);

  const reloadCalendar = useCallback(() => {
    const day = today(), span = calendarSpan.current;
    return loadCalendarRange(span?.start ?? day, span?.end ?? addDays(day, 2));
  }, [loadCalendarRange]);

  // Repeating events are written ahead in the database; opening the app tops them up.
  const extendedDay = useRef('');
  useEffect(() => {
    const day = today();
    if (!authUser || extendedDay.current === `${authUser.id}:${day}`) return;
    extendedDay.current = `${authUser.id}:${day}`;
    calendarSeriesApi.extend().then(added => { if (added && lastAuthUserId.current === authUser.id) reloadCalendar(); }).catch(() => { extendedDay.current = ''; });
  }, [authUser, reloadCalendar]);

  const loadPersonal = useCallback(async () => {
    if (!authUser) return;
    setPersonalStatus('loading');
    try {
      const saved = await personalSettingsApi.read(authUser.id);
      if (lastAuthUserId.current !== authUser.id) return;
      setPersonal(saved);
      setPersonalStatus('ready');
    } catch {
      if (lastAuthUserId.current !== authUser.id) return;
      setPersonalStatus('error');
      failedLoads.current.add('personal');
    }
  }, [authUser]);
  useEffect(() => { void loadPersonal(); }, [loadPersonal]);

  const loadMemos = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setMemosStatus('not-configured');
      return [];
    }

    if (!authUser) {
      setMemos([]);
      setMemosStatus('no-session');
      return [];
    }

    setMemosStatus('loading');
    setMemosError('');
    try {
      const rows = await readSettled('memo', () => memoApi.list());
      if (lastAuthUserId.current !== authUser.id) return [];
      const sortedRows = sortMemos(rows ?? []);
      setMemos(sortedRows);
      setMemosStatus('ready');
      return sortedRows;
    } catch (error) {
      setMemosError(memoErrorMessage(error, 'Failed to load memos.'));
      setMemosStatus('error');
      failedLoads.current.add('memos');
      return [];
    }
  }, [authUser]);

  useEffect(() => {
    loadMemos();
  }, [loadMemos]);

  const loadProjects = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setProjectsStatus('not-configured');
      setProjectSessionsStatus('not-configured');
      return [];
    }

    if (!authUser) {
      setProjects([]);
      setProjectSessions([]);
      setProjectsStatus('no-session');
      setProjectSessionsStatus('no-session');
      return [];
    }

    setProjectsStatus('loading');
    setProjectSessionsStatus('loading');
    setProjectsError('');
    setProjectSessionsError('');
    try {
      const rows = await projectApi.list();
      if (lastAuthUserId.current !== authUser.id) return [];
      const sortedProjects = sortProjects(rows ?? []);
      const sortedSessions = sortProjectSessions(sortedProjects.flatMap((project) => project.project_sessions ?? []));
      setProjects(sortedProjects);
      setProjectSessions(sortedSessions);
      setProjectsStatus('ready');
      setProjectSessionsStatus('ready');
      return sortedProjects;
    } catch (error) {
      const message = projectErrorMessage(error, 'Failed to load projects.');
      setProjectsError(message);
      setProjectSessionsError(message);
      setProjectsStatus('error');
      failedLoads.current.add('projects');
      setProjectSessionsStatus('error');
      return [];
    }
  }, [authUser]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const loadProjectMoneyEntries = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setProjectMoneyEntriesStatus('not-configured');
      return [];
    }

    if (!authUser) {
      setProjectMoneyEntries([]);
      setProjectMoneyEntriesStatus('no-session');
      return [];
    }

    setProjectMoneyEntriesStatus('loading');
    setProjectMoneyEntriesError('');
    try {
      const rows = await projectMoneyEntryApi.list();
      if (lastAuthUserId.current !== authUser.id) return [];
      const sortedRows = sortProjectMoneyEntries(rows ?? []);
      setProjectMoneyEntries(sortedRows);
      setProjectMoneyEntriesStatus('ready');
      return sortedRows;
    } catch (error) {
      const message = projectErrorMessage(error, 'Failed to load project money entries.');
      setProjectMoneyEntriesError(message);
      setProjectMoneyEntriesStatus('error');
      failedLoads.current.add('project_money');
      return [];
    }
  }, [authUser]);

  useEffect(() => {
    loadProjectMoneyEntries();
  }, [loadProjectMoneyEntries]);

  const loadDailyReviews = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setDailyReviewsStatus('not-configured');
      return;
    }

    if (!authUser) {
      setDailyReviews([]);
      setDailyReviewsStatus('no-session');
      return;
    }

    setDailyReviewsStatus('loading');
    setDailyReviewsError('');
    try {
      const rows = await dailyReviewApi.list();
      if (lastAuthUserId.current !== authUser.id) return;
      setDailyReviews(sortDailyReviews(rows ?? []));
      setDailyReviewsStatus('ready');
    } catch (error) {
      setDailyReviewsError(error.message || 'Failed to load daily reviews.');
      setDailyReviewsStatus('error');
    }
  }, [authUser]);

  useEffect(() => {
    loadDailyReviews();
  }, [loadDailyReviews]);

  const loadAiActionLogs = useCallback(async (limit = 10) => {
    if (!isSupabaseConfigured) {
      setAiActionLogsStatus('not-configured');
      return [];
    }

    if (!authUser) {
      setAiActionLogs([]);
      setAiActionLogsStatus('no-session');
      return [];
    }

    setAiActionLogsStatus('loading');
    setAiActionLogsError('');
    try {
      const rows = await aiActionLogApi.list(limit);
      if (lastAuthUserId.current !== authUser.id) return [];
      setAiActionLogs(rows ?? []);
      setAiActionLogsStatus('ready');
      return rows ?? [];
    } catch (error) {
      setAiActionLogsError(error.message || 'Failed to load AI action history.');
      setAiActionLogsStatus('error');
      failedLoads.current.add('ai_actions');
      return [];
    }
  }, [authUser]);

  useEffect(() => {
    loadAiActionLogs(10);
  }, [loadAiActionLogs]);

  const loadAiChatThreads = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setAiChatThreadsStatus('not-configured');
      return [];
    }
    if (!authUser) {
      setAiChatThreads([]);
      setActiveAiThreadId(null);
      activeAiThreadIdRef.current = null;
      setAiChatThreadsStatus('no-session');
      return [];
    }

    setAiChatThreadsStatus('loading');
    setAiChatThreadsError('');
    try {
      const rows = await aiChatThreadApi.list();
      if (lastAuthUserId.current !== authUser.id) return [];
      const sortedRows = sortAiChatThreads(rows ?? []);
      setAiChatThreads(sortedRows);
      setActiveAiThreadId((currentId) => {
        const nextId = currentId && sortedRows.some((thread) => thread.id === currentId && thread.status === 'active')
          ? currentId
          : null;
        activeAiThreadIdRef.current = nextId;
        return nextId;
      });
      setAiChatThreadsStatus('ready');
      return sortedRows;
    } catch (error) {
      setAiChatThreadsError(brainErrorMessage(error, 'Failed to load Brain conversations.'));
      setAiChatThreadsStatus('error');
      failedLoads.current.add('ai_chat_threads');
      return [];
    }
  }, [authUser]);

  useEffect(() => {
    loadAiChatThreads();
  }, [loadAiChatThreads]);

  const loadAiChatMessages = useCallback(async (threadId = activeAiThreadId) => {
    if (!threadId) {
      setActiveAiChatMessages([]);
      setAiChatMessagesStatus(authUser ? 'ready' : 'no-session');
      return [];
    }
    if (!isSupabaseConfigured) {
      setAiChatMessagesStatus('not-configured');
      return [];
    }
    if (!authUser) {
      setActiveAiChatMessages([]);
      setAiChatMessagesStatus('no-session');
      return [];
    }

    setAiChatMessagesStatus('loading');
    setAiChatMessagesError('');
    try {
      const rows = await aiChatMessageApi.list(threadId);
      if (lastAuthUserId.current !== authUser.id || threadId !== activeAiThreadIdRef.current) return rows ?? [];
      setActiveAiChatMessages(rows ?? []);
      setAiChatMessagesStatus('ready');
      return rows ?? [];
    } catch (error) {
      setAiChatMessagesError(brainErrorMessage(error, 'Failed to load Brain messages.'));
      setAiChatMessagesStatus('error');
      failedLoads.current.add('ai_chat_messages');
      return [];
    }
  }, [activeAiThreadId, authUser]);

  useEffect(() => {
    loadAiChatMessages(activeAiThreadId);
  }, [activeAiThreadId, loadAiChatMessages]);

  const loadAiMemories = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setAiMemoriesStatus('not-configured');
      return [];
    }
    if (!authUser) {
      setAiMemories([]);
      setAiMemoriesStatus('no-session');
      return [];
    }

    setAiMemoriesStatus('loading');
    setAiMemoriesError('');
    try {
      const rows = await aiMemoryApi.list();
      if (lastAuthUserId.current !== authUser.id) return [];
      setAiMemories(rows ?? []);
      setAiMemoriesStatus('ready');
      return rows ?? [];
    } catch (error) {
      setAiMemoriesError(brainErrorMessage(error, 'Failed to load Brain memory.'));
      setAiMemoriesStatus('error');
      failedLoads.current.add('ai_memories');
      return [];
    }
  }, [authUser]);

  useEffect(() => {
    loadAiMemories();
  }, [loadAiMemories]);

  const loadAiInsights = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setAiInsightsStatus('not-configured');
      return [];
    }
    if (!authUser) {
      setAiInsights([]);
      setAiInsightsStatus('no-session');
      return [];
    }

    setAiInsightsStatus('loading');
    setAiInsightsError('');
    try {
      const rows = await aiInsightApi.list();
      if (lastAuthUserId.current !== authUser.id) return [];
      setAiInsights(rows ?? []);
      setAiInsightsStatus('ready');
      return rows ?? [];
    } catch (error) {
      setAiInsightsError(brainErrorMessage(error, 'Failed to load Brain insights.'));
      setAiInsightsStatus('error');
      failedLoads.current.add('ai_insights');
      return [];
    }
  }, [authUser]);

  useEffect(() => {
    loadAiInsights();
  }, [loadAiInsights]);

  const loadAiVaultDocuments = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setAiVaultStatus('not-configured');
      return [];
    }
    if (!authUser) {
      setAiVaultDocuments([]);
      setAiVaultStatus('no-session');
      return [];
    }

    setAiVaultStatus('loading');
    setAiVaultError('');
    try {
      const rows = await aiReportApi.list({ limit: 20 });
      if (lastAuthUserId.current !== authUser.id) return [];
      setAiVaultDocuments(rows ?? []);
      setAiVaultStatus('ready');
      return rows ?? [];
    } catch (error) {
      setAiVaultError(brainErrorMessage(error, 'Failed to load Brain Vault.'));
      setAiVaultStatus('error');
      failedLoads.current.add('ai_vault');
      return [];
    }
  }, [authUser]);

  useEffect(() => {
    loadAiVaultDocuments();
  }, [loadAiVaultDocuments]);

  const recordKinds = useMemo(() => ({
    expense: { api: expenseApi, change: fn => { setExpenses(fn); setMonthlyExpenses(fn); }, message: error => error?.message || 'Failed to save expense.' },
    memo: { api: memoApi, change: setMemos, message: error => memoErrorMessage(error, 'Failed to save memo.') },
    event: { api: calendarEventApi, change: setCalendarEvents, message: error => calendarErrorMessage(error, 'Failed to save calendar event.') },
  }), []);
  const applyRecord = useCallback((kind, change) => { recordRevision.current[kind] += 1; recordKinds[kind].change(change); }, [recordKinds]);

  // Send expenses, memos and events that are waiting on this device, oldest first.
  const flushingRecords = useRef(null);
  const syncRecords = useCallback(() => {
    const userId = authUser?.id;
    if (!userId) return Promise.resolve();
    if (flushingRecords.current?.userId === userId) return flushingRecords.current.promise;
    const run = async () => {
      for (const { id } of readRecords(userId)) {
        const entry = readRecords(userId).find(item => item.id === id);
        if (!entry) continue;
        const { api, message } = recordKinds[entry.kind];
        try {
          if (entry.op === 'delete') {
            await withTimeout(api.delete(id), SET_SAVE_TIMEOUT_MS);
            if (lastAuthUserId.current !== userId) return;
            deletedIds.current.add(id);
            applyRecord(entry.kind, rows => rows.filter(row => row.id !== id));
          } else {
            const saved = await withTimeout(entry.op === 'create' ? api.create({ ...entry.row, id }) : api.update(id, entry.row), SET_SAVE_TIMEOUT_MS);
            if (lastAuthUserId.current !== userId) return;
            applyRecord(entry.kind, rows => [saved, ...rows.filter(row => row.id !== id)]);
          }
          settleRecord(userId, id, entry.rev);
        } catch (error) {
          if (lastAuthUserId.current !== userId) return;
          if (isNetworkError(error) || ['42501', 'PGRST301', 'PGRST303'].includes(error?.code)) return;
          if (entry.op === 'delete') {
            dropRecord(userId, id);
            showToast({ message: t('Could not delete it. It is back in the list.'), tone: 'error', duration: 6000 });
          } else if (entry.op === 'update' && error?.code === 'PGRST116') dropRecord(userId, id);
          else failRecord(userId, id, entry.rev, message(error));
        } finally {
          if (lastAuthUserId.current === userId) setRecords(readRecords(userId));
        }
      }
    };
    const promise = run().finally(() => { if (flushingRecords.current?.promise === promise) flushingRecords.current = null; });
    flushingRecords.current = { userId, promise };
    return promise;
  }, [authUser, applyRecord, recordKinds]);
  const syncRecordsRef = useRef(syncRecords);
  syncRecordsRef.current = syncRecords;

  if (!undoQueue.current) undoQueue.current = createUndoQueue({
    onChange: setUndoing,
    onStart: entry => { entry.toast = showToast({ message: entry.message, duration: UNDO_MS, action: () => undoQueue.current.undo(entry.key) }); },
    onSettled: entry => dismissToast(entry.toast),
    onError: () => { showToast({ message: t('Could not delete it. It is back in the list.'), tone: 'error', duration: 6000 }); },
  });

  const saveRecord = async (kind, op, id, row) => {
    const { api, message } = recordKinds[kind], userId = authUser.id;
    const keep = () => {
      if (!queueRecord(userId, { kind, op, id, row })) return false;
      setRecords(readRecords(userId));
      return { ...row, id, pending: true };
    };
    // Something is already waiting for this row: add to it, so the order can never flip.
    if (readRecords(userId).some(entry => entry.id === id)) {
      const kept = keep();
      if (kept) { void syncRecords(); return kept; }
    }
    try {
      const saved = await withTimeout(op === 'create' ? api.create({ ...row, id }) : api.update(id, row), SET_SAVE_TIMEOUT_MS);
      if (lastAuthUserId.current === userId) applyRecord(kind, rows => [saved, ...rows.filter(item => item.id !== id)]);
      return saved;
    } catch (error) {
      const kept = lastAuthUserId.current === userId && isNetworkError(error) && keep();
      if (!kept) throw new Error(message(error));
      showToast({ message: t('Saved on this device. It will sync when you are back online.') });
      return kept;
    }
  };
  const changeSeries = async change => {
    const userId = authUser.id;
    try {
      const saved = await withTimeout(change(), SET_SAVE_TIMEOUT_MS);
      if (lastAuthUserId.current === userId) { recordRevision.current.event += 1; await reloadCalendar(); }
      return saved;
    } catch (error) { throw new Error(friendlyWorkoutError(error).message || 'Failed to save calendar event.'); }
  };
  // Hidden at once, deleted a few seconds later. Writing the deletion down first means it
  // still happens if the app is closed or the connection drops.
  const removeRecord = (kind, id, message) => {
    const userId = authUser.id;
    undoQueue.current.add({ key: id, ids: [id], message: t(message), commit: async () => {
      if (!queueRecord(userId, { kind, op: 'delete', id })) { await recordKinds[kind].api.delete(id); applyRecord(kind, rows => rows.filter(row => row.id !== id)); return; }
      setRecords(readRecords(userId));
      await syncRecordsRef.current();
      if (readRecords(userId).some(entry => entry.id === id && entry.op === 'delete')) void syncRecordsRef.current();
    } });
  };

  useEffect(() => {
    if (!authUser) return undefined;
    const attempt = () => { if (document.visibilityState !== 'hidden' && readRecords(authUser.id).length) void syncRecords(); };
    const leave = () => { if (document.visibilityState === 'hidden') void undoQueue.current.flush(); };
    const pageHide = () => { void undoQueue.current.flush(); };
    setRecords(readRecords(authUser.id));
    attempt();
    const interval = setInterval(attempt, OUTBOX_RETRY_MS);
    window.addEventListener('online', attempt);
    window.addEventListener('pageshow', attempt);
    window.addEventListener('pagehide', pageHide);
    document.addEventListener('visibilitychange', attempt);
    document.addEventListener('visibilitychange', leave);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', attempt);
      window.removeEventListener('pageshow', attempt);
      window.removeEventListener('pagehide', pageHide);
      document.removeEventListener('visibilitychange', attempt);
      document.removeEventListener('visibilitychange', leave);
    };
  }, [authUser, syncRecords]);

  // Keep what the next opening needs. Only complete, server-confirmed lists are written.
  useEffect(() => {
    if (!authUser) return undefined;
    const patch = {
      ...(userSettings.status === 'ready' && userSettings.userId === authUser.id ? { profile: userSettings.profile, preferences: userSettings.preferences } : {}),
      ...(calendarEventsStatus === 'ready' ? { calendarEvents: serverCalendarEvents } : {}),
      ...(memosStatus === 'ready' ? { memos: serverMemos } : {}),
      ...(projectsStatus === 'ready' ? { projects } : {}),
      ...(expensesStatus === 'ready' ? { expenses: serverExpenses } : {}),
      ...(workoutTemplatesStatus === 'ready' ? { workoutTemplates } : {}),
      ...(personalStatus === 'ready' ? { personal } : {}),
    };
    const timer = setTimeout(() => {
      if (lastAuthUserId.current !== authUser.id || !Object.keys(patch).length) return;
      if (writeSnapshot(authUser.id, patch, { today: today() })) rememberAccount(authUser);
    }, 400);
    return () => clearTimeout(timer);
  }, [authUser, userSettings, serverCalendarEvents, calendarEventsStatus, serverMemos, memosStatus, projects, projectsStatus, serverExpenses, expensesStatus, workoutTemplates, workoutTemplatesStatus, personal, personalStatus]);

  const setUnsavedWork = useCallback((sourceId, meaningful, label = '') => {
    if (!sourceId) return;
    setUnsavedWorkBySource((current) => {
      if (!meaningful) {
        if (!current[sourceId]) return current;
        const next = { ...current };
        delete next[sourceId];
        return next;
      }
      const nextEntry = { id: sourceId, label: label || 'save current work first' };
      if (current[sourceId]?.label === nextEntry.label) return current;
      return { ...current, [sourceId]: nextEntry };
    });
  }, []);

  const meaningfulUnsavedWork = useMemo(
    () => Object.values(unsavedWorkBySource),
    [unsavedWorkBySource],
  );

  const refreshLifeOS = useCallback(({ reason = 'manual' } = {}) => {
    if (refreshPromiseRef.current) return refreshPromiseRef.current;
    if (!authUser) {
      return Promise.resolve({ ok: false, reason, refreshed: [], failed: ['auth'] });
    }

    setRefreshState('refreshing');
    setRefreshError('');
    const todayValue = today();
    const month = lastExpenseMonthRange.current ?? { startDate: startOfMonth(todayValue), endDate: startOfNextMonth(todayValue) };
    const loaders = {
      health: loadHealthLogs,
      workouts: loadWorkoutSessions,
      workout_templates: loadWorkoutTemplates,
      expenses: loadExpenses,
      selected_month_expenses: () => loadExpenseMonth(month.startDate, month.endDate),
      calendar: reloadCalendar,
      memos: loadMemos,
      personal: loadPersonal,
      projects: loadProjects,
      project_money: loadProjectMoneyEntries,
      ai_chat_threads: loadAiChatThreads,
      ai_chat_messages: () => loadAiChatMessages(activeAiThreadId),
      ai_memories: loadAiMemories,
      ai_insights: loadAiInsights,
      ai_vault: loadAiVaultDocuments,
      ai_actions: () => loadAiActionLogs(10),
    };
    const run = async names => {
      names.forEach(name => failedLoads.current.delete(name));
      const results = await Promise.allSettled(names.map(name => loaders[name]()));
      return names.filter((name, index) => results[index].status === 'rejected' || failedLoads.current.has(name));
    };
    // What the open screen shows comes first; everything else follows without holding it up.
    const shown = SCREEN_DATA[activeTabRef.current] ?? [];
    window.dispatchEvent(new CustomEvent('lifeos:refresh', { detail: { tab: activeTabRef.current } }));
    void syncRecords();
    const refreshPromise = run(shown)
      .then((failed) => {
        const ok = failed.length === 0;
        setRefreshState(ok ? 'updated' : 'failed');
        setRefreshError(ok ? '' : 'Some LifeOS data could not be refreshed.');
        setLastRefreshAt(new Date().toISOString());
        void run(Object.keys(loaders).filter(name => !shown.includes(name)));
        return { ok, reason, refreshed: shown, failed };
      })
      .finally(() => {
        refreshPromiseRef.current = null;
      });

    refreshPromiseRef.current = refreshPromise;
    return refreshPromise;
  }, [
    authUser,
    activeAiThreadId,
    loadAiActionLogs,
    loadAiChatMessages,
    loadAiChatThreads,
    loadAiInsights,
    loadAiMemories,
    loadAiVaultDocuments,
    reloadCalendar,
    syncRecords,
    loadPersonal,
    loadExpenseMonth,
    loadExpenses,
    loadHealthLogs,
    loadMemos,
    loadProjectMoneyEntries,
    loadProjects,
    loadWorkoutSessions,
    loadWorkoutTemplates,
  ]);

  const activeWorkoutSession = useMemo(
    () => workoutSessions.find((session) => session.id === activeWorkoutId) ?? null,
    [activeWorkoutId, workoutSessions],
  );

  const workoutSets = useMemo(
    () => workoutSessions.flatMap((session) => session.workout_sets ?? []),
    [workoutSessions],
  );

  const calendarEventsRef = useRef(calendarEvents);
  calendarEventsRef.current = calendarEvents;

  const actions = useMemo(
    () => withFriendlyErrors({
      setActiveTab,
      finishPasswordRecovery: () => { setPasswordRecovery(false); setActiveTab('home'); },
      setActiveWorkoutId: selectWorkout,
      signIn: async (credentials) => {
        setAuthError('');
        const data = await authApi.signInWithPassword(credentials);
        setAuthUser(data.session?.user ?? data.user ?? null);
        return data;
      },
      signUp: async (credentials) => {
        setAuthError('');
        const data = await authApi.signUp(credentials);
        setAuthUser(data.session?.user ?? null);
        return data;
      },
      signOut: async () => {
        await undoQueue.current.flush();
        // Unbind this installation before auth is lost; offline logout still unsubscribes locally.
        try { await workoutRestApi.cancel(); } catch { /* Logout must remain available offline. */ }
        try { await workoutRestApi.detachDevice(); } catch { /* No push support or already unbound. */ }
        await authApi.signOut();
        eraseSnapshots();
        clearTrainingUser(authUser?.id);
        lastAuthUserId.current = null;
        setAuthUser(null);
        clearUserScopedState('no-session');
      },
      reloadWorkoutSessions: loadWorkoutSessions,
      createWorkoutSession: async (payload) => {
        if (!authUser) {
          throw new Error('Sign in before creating a workout session.');
        }
        const created = await workoutApi.create(payload);
        changeWorkouts((prev) => [created, ...prev.filter(session => session.id !== created.id)]);
        setActiveWorkoutId(created.id);
        setWorkoutSessionsStatus('ready');
        return created;
      },
      updateWorkoutSession: async (id, patch, options) => {
        const userId = authUser?.id;
        const updated = await workoutApi.update(id, patch, options);
        if (!userId || lastAuthUserId.current !== userId) throw new Error('Account changed. Sign in to the original account to verify this workout.');
        if (updated.ended_at) clearWorkoutDraft(authUser?.id, id);
        changeWorkouts((prev) => prev.map((session) => (session.id === id ? updated : session)));
        return updated;
      },
      syncWorkoutSets,
      endWorkoutSession: async (id, endedAt = new Date().toISOString()) => {
        const userId = authUser?.id;
        if (hasPendingSets(userId, id)) await syncWorkoutSets();
        if (hasPendingSets(userId, id)) throw new Error('Some sets have not synced yet. Reconnect before ending this workout.');
        const updated = await workoutApi.update(id, { ended_at: endedAt });
        if (!userId || lastAuthUserId.current !== userId) throw new Error('Account changed. Sign in to the original account to verify this workout.');
        clearWorkoutDraft(userId, id);
        changeWorkouts((prev) => prev.map((session) => (session.id === id ? updated : session)));
        return updated;
      },
      deleteWorkoutSession: async (id, options) => {
        const userId = authUser?.id;
        await workoutApi.delete(id, options);
        if (!userId || lastAuthUserId.current !== userId) throw new Error('Account changed. Sign in to the original account to verify this workout.');
        clearWorkoutDraft(authUser?.id, id);
        dropWorkoutOutbox(userId, id);
        setOutbox(readOutbox(userId));
        const remaining = workoutSessions.filter((session) => session.id !== id);
        changeWorkouts((prev) => prev.filter((session) => session.id !== id));
        if (activeWorkoutId === id) {
          setActiveWorkoutId(
            remaining.find((session) => !session.ended_at && !isForgottenWorkout(session))?.id
              ?? remaining.find((session) => session.performed_on === today())?.id
              ?? null,
          );
        }
      },
      createWorkoutSet: async (payload) => {
        if (!authUser) {
          throw new Error('Sign in before logging a set.');
        }
        setWorkoutSessionsError('');
        const userId = authUser.id;
        const slot = JSON.stringify([payload.workout_id, payload.exercise_id || payload.exercise, Boolean(payload.is_warmup), payload.set_number]);
        // A save with an unknown outcome keeps its ID when it is tried again.
        const id = payload.id || (unresolvedSetSave.current?.slot === slot ? unresolvedSetSave.current.id : crypto.randomUUID());
        const row = { ...payload, id };
        let created;
        try {
          // Keep the logged order: never overtake sets that are still waiting.
          if (hasPendingSets(userId, payload.workout_id)) await syncWorkoutSets();
          if (readOutbox(userId).some(entry => entry.workout_id === payload.workout_id && !entry.error)) throw new TypeError('Failed to fetch');
          created = await withTimeout(workoutSetApi.create(row), SET_SAVE_TIMEOUT_MS);
          unresolvedSetSave.current = null;
        } catch (error) {
          unresolvedSetSave.current = error?.code ? null : { slot, id };
          if (lastAuthUserId.current !== userId || !isNetworkError(error)) throw error;
          if (!queueOutbox(userId, { op: 'save', id, workout_id: payload.workout_id, row })) throw error;
          unresolvedSetSave.current = null;
          setOutbox(readOutbox(userId));
          return { ...row, user_id: userId, pending: true };
        }
        if (lastAuthUserId.current !== authUser.id) throw new Error('Account changed. Sign in to the original account to verify this set.');
        window.dispatchEvent(new CustomEvent('lifeos:workout-set-saved', { detail: { userId: authUser.id, sessionId: created.workout_id } }));
        changeWorkouts((prev) => upsertWorkoutSet(prev, created));
        setWorkoutSessionsStatus('ready');
        return created;
      },
      updateWorkoutSet: async (id, patch, options) => {
        const userId = authUser?.id;
        const waiting = readOutbox(userId).find(entry => entry.id === id && entry.op === 'save');
        if (waiting) {
          const row = { ...waiting.row, ...patch };
          if (!queueOutbox(userId, { op: 'save', id, workout_id: waiting.workout_id, row })) throw new Error('Device storage is unavailable. Reconnect and try again.');
          setOutbox(readOutbox(userId));
          syncWorkoutSets();
          return { ...row, id, pending: true };
        }
        const updated = await workoutSetApi.update(id, patch, options);
        if (!userId || lastAuthUserId.current !== userId) throw new Error('Account changed. Sign in to the original account to verify this set.');
        changeWorkouts((prev) => upsertWorkoutSet(prev, updated));
        return updated;
      },
      deleteWorkoutSet: async (id, options) => {
        const userId = authUser?.id;
        const waiting = readOutbox(userId).find(entry => entry.id === id);
        if (waiting) {
          // An unanswered save may still have reached the server, so delete it there too.
          if (!queueOutbox(userId, { op: 'delete', id, workout_id: waiting.workout_id })) throw new Error('Device storage is unavailable. Reconnect and try again.');
          setOutbox(readOutbox(userId));
          syncWorkoutSets();
          return;
        }
        await workoutSetApi.delete(id, options);
        if (!userId || lastAuthUserId.current !== userId) throw new Error('Account changed. Sign in to the original account to verify this set.');
        changeWorkouts((prev) => removeWorkoutSets(prev, new Set([id])));
      },
      deleteWorkoutExercise: async (workoutId, endedAt, sets) => {
        const userId = authUser?.id;
        if (hasPendingSets(userId, workoutId)) {
          syncWorkoutSets();
          throw new Error('Some sets have not synced yet. Wait for them before deleting this exercise.');
        }
        const ids = await workoutSetApi.deleteExercise(workoutId, endedAt, sets);
        if (!userId || lastAuthUserId.current !== userId) throw new Error('Account changed. Sign in to the original account to verify this set.');
        changeWorkouts(previous => removeWorkoutSets(previous, new Set(ids)));
      },
      reloadWorkoutTemplates: loadWorkoutTemplates,
      saveWorkoutTemplateDraft: async (id, draft) => {
        if (!authUser) throw new Error('Sign in before updating a workout template.');
        try {
          const saved = await workoutTemplateApi.saveDraft(id, { ...draft, details: normalizeWorkoutTemplatePayload(draft.details) }, authUser.id);
          if (lastAuthUserId.current !== authUser.id) throw new Error('Account changed. Reopen Training before saving a template.');
          setWorkoutTemplates(previous => sortWorkoutTemplates(previous.map(row => row.id === id ? saved : row)));
          setWorkoutTemplatesStatus('ready');
          return saved;
        } catch (error) {
          if (lastAuthUserId.current === authUser.id) await loadWorkoutTemplates();
          throw error;
        }
      },
      createWorkoutTemplate: async (payload) => {
        if (!authUser) {
          throw new Error('Sign in before creating a workout template.');
        }
        setWorkoutTemplatesError('');
        const created = await workoutTemplateApi.create(normalizeWorkoutTemplatePayload(payload), authUser.id);
        if (lastAuthUserId.current !== authUser.id) throw new Error('Account changed. Reopen Training before saving a template.');
        setWorkoutTemplates((prev) => sortWorkoutTemplates([created, ...prev]));
        setWorkoutTemplatesStatus('ready');
        return created;
      },
      updateWorkoutTemplate: async (id, patch) => {
        if (!authUser) {
          throw new Error('Sign in before updating a workout template.');
        }
        setWorkoutTemplatesError('');
        const updated = await workoutTemplateApi.update(id, normalizeWorkoutTemplatePayload(patch));
        setWorkoutTemplates((prev) => sortWorkoutTemplates(prev.map((template) => (template.id === id ? updated : template))));
        setWorkoutTemplatesStatus('ready');
        return updated;
      },
      deleteWorkoutTemplate: async (id) => {
        if (!authUser) {
          throw new Error('Sign in before deleting a workout template.');
        }
        setWorkoutTemplatesError('');
        await workoutTemplateApi.delete(id);
        setWorkoutTemplates((prev) => prev.filter((template) => template.id !== id));
        setWorkoutTemplatesStatus('ready');
      },
      createWorkoutTemplateExercise: async (payload) => {
        if (!authUser) {
          throw new Error('Sign in before adding a template exercise.');
        }
        setWorkoutTemplatesError('');
        const created = await workoutTemplateExerciseApi.create({
          ...normalizeWorkoutTemplateExercisePayload(payload),
          template_id: payload.template_id,
        }, authUser.id);
        if (lastAuthUserId.current !== authUser.id) throw new Error('Account changed. Reopen Training before saving a template.');
        setWorkoutTemplates((prev) => updateTemplateExercises(prev, created.template_id, (exercises) => sortWorkoutTemplateExercises([...exercises, created])));
        setWorkoutTemplatesStatus('ready');
        return created;
      },
      updateWorkoutTemplateExercise: async (id, patch) => {
        if (!authUser) {
          throw new Error('Sign in before updating a template exercise.');
        }
        setWorkoutTemplatesError('');
        const updated = await workoutTemplateExerciseApi.update(id, normalizeWorkoutTemplateExercisePayload(patch));
        setWorkoutTemplates((prev) =>
          updateTemplateExercises(prev, updated.template_id, (exercises) =>
            sortWorkoutTemplateExercises(exercises.map((exercise) => (exercise.id === id ? updated : exercise))),
          ),
        );
        setWorkoutTemplatesStatus('ready');
        return updated;
      },
      deleteWorkoutTemplateExercise: async (id) => {
        if (!authUser) {
          throw new Error('Sign in before deleting a template exercise.');
        }
        const template = workoutTemplates.find((item) => (item.workout_template_exercises ?? []).some((exercise) => exercise.id === id));
        setWorkoutTemplatesError('');
        await workoutTemplateExerciseApi.delete(id);
        if (template) {
          const remainingExercises = sortWorkoutTemplateExercises(
            (template.workout_template_exercises ?? []).filter((exercise) => exercise.id !== id),
          );
          const compactedRows = remainingExercises.length
            ? await workoutTemplateExerciseApi.reorder(
                remainingExercises.map((exercise, index) => ({ id: exercise.id, exercise_order: index + 1 })),
              )
            : [];
          const compactedById = new Map(compactedRows.map((exercise) => [exercise.id, exercise]));
          setWorkoutTemplates((prev) =>
            updateTemplateExercises(prev, template.id, (exercises) =>
              sortWorkoutTemplateExercises(
                exercises
                  .filter((exercise) => exercise.id !== id)
                  .map((exercise) => compactedById.get(exercise.id) ?? exercise),
              ),
            ),
          );
        }
        setWorkoutTemplatesStatus('ready');
      },
      reorderWorkoutTemplateExercise: async (templateId, exerciseId, direction) => {
        if (!authUser) {
          throw new Error('Sign in before reordering template exercises.');
        }
        const template = workoutTemplates.find((item) => item.id === templateId);
        const exercises = sortWorkoutTemplateExercises(template?.workout_template_exercises ?? []);
        const index = exercises.findIndex((exercise) => exercise.id === exerciseId);
        const targetIndex = direction === 'up' ? index - 1 : index + 1;
        if (!template || index < 0 || targetIndex < 0 || targetIndex >= exercises.length) return exercises[index] ?? null;

        const reordered = exercises.map((exercise) => ({ ...exercise }));
        const [moved] = reordered.splice(index, 1);
        reordered.splice(targetIndex, 0, moved);
        const updates = reordered.map((exercise, orderIndex) => ({ id: exercise.id, exercise_order: orderIndex + 1 }));

        setWorkoutTemplatesError('');
        const updatedRows = await workoutTemplateExerciseApi.reorder(updates);
        const updatedById = new Map(updatedRows.map((exercise) => [exercise.id, exercise]));
        setWorkoutTemplates((prev) =>
          updateTemplateExercises(prev, templateId, (current) =>
            sortWorkoutTemplateExercises(current.map((exercise) => updatedById.get(exercise.id) ?? exercise)),
          ),
        );
        setWorkoutTemplatesStatus('ready');
        return updatedRows;
      },
      reloadHealthLogs: loadHealthLogs,
      // A day older than the loaded list, read on its own.
      readHealthLog: (day) => healthLogApi.getByDate(day),
      saveHealthLog: async (payload) => {
        if (!authUser) {
          throw new Error('Sign in before saving a health log.');
        }

        const normalizedPayload = normalizeHealthLogPayload(payload);
        const existing = healthLogs.find((log) => log.logged_on === normalizedPayload.logged_on)
          ?? await healthLogApi.getByDate(normalizedPayload.logged_on);
        let saved;

        try {
          saved = existing
            ? await healthLogApi.update(existing.id, normalizedPayload)
            : await healthLogApi.create(normalizedPayload);
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
          const duplicate = await healthLogApi.getByDate(normalizedPayload.logged_on);
          if (!duplicate) throw error;
          saved = await healthLogApi.update(duplicate.id, normalizedPayload);
        }

        const refreshedRows = sortHealthLogs(await healthLogApi.list());
        setHealthLogs(refreshedRows);
        const refreshedSaved = refreshedRows.find((log) => log.logged_on === normalizedPayload.logged_on) ?? saved;
        setHealthLogsStatus('ready');
        return refreshedSaved;
      },
      reloadExpenses: loadExpenses,
      loadExpenseMonth,
      loadExpenseRange,
      createExpense: async (payload) => {
        if (!authUser) throw new Error('Sign in before creating an expense.');
        return saveRecord('expense', 'create', payload.id || crypto.randomUUID(), normalizeExpensePayload(payload));
      },
      updateExpense: (id, patch) => saveRecord('expense', 'update', id, normalizeExpensePayload(patch)),
      deleteExpense: async (id) => removeRecord('expense', id, 'Expense deleted'),
      loadCalendarRange,
      createCalendarEvent: async (payload) => {
        if (!authUser) throw new Error('Sign in before creating a calendar event.');
        const id = payload.id || crypto.randomUUID(), row = normalizeCalendarEventPayload(payload);
        if (!payload.repeat) return saveRecord('event', 'create', id, row);
        return changeSeries(async () => {
          // The same ID on a second try, so a repetition that failed never leaves two events.
          const saved = await calendarEventApi.create({ ...row, id });
          await calendarSeriesApi.repeat(id, payload.repeat, payload.repeat_until);
          return saved;
        });
      },
      updateCalendarEvent: async (id, patch, { following = false } = {}) => {
        if (!authUser) throw new Error('Sign in before updating a calendar event.');
        if (following) return changeSeries(() => calendarSeriesApi.update(id, normalizeCalendarEventPayload(patch)));
        if (patch.repeat) return changeSeries(async () => {
          const saved = await calendarEventApi.update(id, normalizeCalendarEventPayload(patch));
          await calendarSeriesApi.repeat(id, patch.repeat, patch.repeat_until);
          return saved;
        });
        return saveRecord('event', 'update', id, normalizeCalendarEventPayload(patch));
      },
      deleteCalendarEvent: async (id, { following = false } = {}) => {
        if (!authUser) throw new Error('Sign in before deleting a calendar event.');
        const event = calendarEventsRef.current.find(item => item.id === id);
        if (following && event?.series_id) {
          const ids = calendarEventsRef.current.filter(item => item.series_id === event.series_id && item.event_date >= event.event_date).map(item => item.id);
          undoQueue.current.add({ key: id, ids, message: t('Repeating event deleted'), commit: async () => {
            await withTimeout(calendarSeriesApi.end(id), SET_SAVE_TIMEOUT_MS).catch(error => { throw friendlyWorkoutError(error); });
            ids.forEach(item => deletedIds.current.add(item));
            applyRecord('event', rows => rows.filter(row => row.series_id !== event.series_id || row.event_date < event.event_date).map(row => row.series_id === event.series_id ? { ...row, series_id: null } : row));
          } });
          return;
        }
        removeRecord('event', id, 'Event deleted');
      },
      savePersonal: async (patch) => {
        if (!authUser) throw new Error('Sign in before saving.');
        const userId = authUser.id;
        const saved = await withTimeout(personalSettingsApi.save(userId, patch), SET_SAVE_TIMEOUT_MS).catch(error => { throw friendlyWorkoutError(error); });
        if (lastAuthUserId.current === userId) { setPersonal(saved); setPersonalStatus('ready'); }
        return saved;
      },
      reloadMemos: loadMemos,
      createMemo: async (payload) => {
        if (!authUser) throw new Error('Sign in before creating a memo.');
        return saveRecord('memo', 'create', payload.id || crypto.randomUUID(), normalizeMemoPayload(payload));
      },
      updateMemo: async (id, patch) => {
        if (!authUser) throw new Error('Sign in before updating a memo.');
        return saveRecord('memo', 'update', id, normalizeMemoPayload(patch));
      },
      deleteMemo: async (id) => {
        if (!authUser) throw new Error('Sign in before deleting a memo.');
        removeRecord('memo', id, 'Memo deleted');
      },
      reloadProjects: loadProjects,
      createProject: async (payload) => {
        if (!authUser) {
          throw new Error('Sign in before creating a project.');
        }
        setProjectsError('');
        try {
          const created = await projectApi.create(normalizeProjectPayload(payload));
          const normalized = sortProjects([created, ...projects]);
          setProjects(normalized);
          setProjectSessions(sortProjectSessions(normalized.flatMap((project) => project.project_sessions ?? [])));
          setProjectsStatus('ready');
          setProjectSessionsStatus('ready');
          return created;
        } catch (error) {
          const message = projectErrorMessage(error, 'Failed to create project.');
          setProjectsError(message);
          throw new Error(message);
        }
      },
      updateProject: async (id, patch) => {
        if (!authUser) {
          throw new Error('Sign in before updating a project.');
        }
        setProjectsError('');
        try {
          const updated = await projectApi.update(id, normalizeProjectPayload(patch));
          const normalized = sortProjects(projects.map((project) => (project.id === id ? updated : project)));
          setProjects(normalized);
          setProjectSessions(sortProjectSessions(normalized.flatMap((project) => project.project_sessions ?? [])));
          setProjectsStatus('ready');
          setProjectSessionsStatus('ready');
          return updated;
        } catch (error) {
          const message = projectErrorMessage(error, 'Failed to update project.');
          setProjectsError(message);
          throw new Error(message);
        }
      },
      deleteProject: async (id) => {
        if (!authUser) {
          throw new Error('Sign in before deleting a project.');
        }
        setProjectsError('');
        try {
          await projectApi.delete(id);
          setProjects((prev) => prev.filter((project) => project.id !== id));
          setProjectSessions((prev) => prev.filter((session) => session.project_id !== id));
          setProjectMoneyEntries((prev) => prev.filter((entry) => entry.project_id !== id));
          setProjectsStatus('ready');
          setProjectSessionsStatus('ready');
          setProjectMoneyEntriesStatus('ready');
        } catch (error) {
          const message = projectErrorMessage(error, 'Failed to delete project.');
          setProjectsError(message);
          throw new Error(message);
        }
      },
      createProjectSession: async (payload) => {
        if (!authUser) {
          throw new Error('Sign in before starting a project session.');
        }
        const active = projectSessions.find((session) => !session.ended_at);
        if (active) {
          throw new Error('End the active project session before starting another.');
        }
        setProjectSessionsError('');
        try {
          const created = await projectSessionApi.create(normalizeProjectSessionPayload(payload));
          setProjectSessions((prev) => sortProjectSessions([created, ...prev]));
          setProjects((prev) => sortProjects(upsertProjectSession(prev, created)));
          await loadProjects();
          setProjectSessionsStatus('ready');
          return created;
        } catch (error) {
          const message = projectErrorMessage(error, 'Failed to start project session.');
          setProjectSessionsError(message);
          throw new Error(message);
        }
      },
      updateProjectSession: async (id, patch) => {
        if (!authUser) {
          throw new Error('Sign in before updating a project session.');
        }
        setProjectSessionsError('');
        try {
          const normalizedPatch = normalizeProjectSessionPayload(patch);
          const updated = await projectSessionApi.update(id, normalizedPatch);
          const nextProjects = sortProjects(upsertProjectSession(projects, updated));
          setProjectSessions((prev) => sortProjectSessions(prev.map((session) => (session.id === id ? updated : session))));
          setProjects(nextProjects);
          await loadProjects();
          setProjectSessionsStatus('ready');
          setProjectsStatus('ready');
          return updated;
        } catch (error) {
          const message = projectErrorMessage(error, 'Failed to update project session.');
          setProjectSessionsError(message);
          throw new Error(message);
        }
      },
      deleteProjectSession: async (id) => {
        if (!authUser) {
          throw new Error('Sign in before deleting a project session.');
        }
        setProjectSessionsError('');
        try {
          await projectSessionApi.delete(id);
          setProjectSessions((prev) => prev.filter((session) => session.id !== id));
          setProjects((prev) => sortProjects(removeProjectSession(prev, id)));
          await loadProjects();
          setProjectSessionsStatus('ready');
        } catch (error) {
          const message = projectErrorMessage(error, 'Failed to delete project session.');
          setProjectSessionsError(message);
          throw new Error(message);
        }
      },
      reloadProjectMoneyEntries: loadProjectMoneyEntries,
      createProjectMoneyEntry: async (payload) => {
        if (!authUser) {
          throw new Error('Sign in before adding project money.');
        }
        setProjectMoneyEntriesError('');
        try {
          const created = await projectMoneyEntryApi.create(normalizeProjectMoneyEntryPayload(payload));
          setProjectMoneyEntries((prev) => sortProjectMoneyEntries([created, ...prev]));
          setProjectMoneyEntriesStatus('ready');
          return created;
        } catch (error) {
          const message = projectErrorMessage(error, 'Failed to add project money entry.');
          setProjectMoneyEntriesError(message);
          throw new Error(message);
        }
      },
      updateProjectMoneyEntry: async (id, patch) => {
        if (!authUser) {
          throw new Error('Sign in before updating project money.');
        }
        setProjectMoneyEntriesError('');
        try {
          const updated = await projectMoneyEntryApi.update(id, normalizeProjectMoneyEntryPayload(patch));
          setProjectMoneyEntries((prev) => sortProjectMoneyEntries(prev.map((entry) => (entry.id === id ? updated : entry))));
          setProjectMoneyEntriesStatus('ready');
          return updated;
        } catch (error) {
          const message = projectErrorMessage(error, 'Failed to update project money entry.');
          setProjectMoneyEntriesError(message);
          throw new Error(message);
        }
      },
      deleteProjectMoneyEntry: async (id) => {
        if (!authUser) {
          throw new Error('Sign in before deleting project money.');
        }
        setProjectMoneyEntriesError('');
        try {
          await projectMoneyEntryApi.delete(id);
          setProjectMoneyEntries((prev) => prev.filter((entry) => entry.id !== id));
          setProjectMoneyEntriesStatus('ready');
        } catch (error) {
          const message = projectErrorMessage(error, 'Failed to delete project money entry.');
          setProjectMoneyEntriesError(message);
          throw new Error(message);
        }
      },
      loadAiChatThreads,
      loadAiChatMessages,
      createAiChatThread: async (payload = {}) => {
        if (!authUser) throw new Error('Sign in before creating a Brain conversation.');
        const created = await aiChatThreadApi.create(payload);
        setAiChatThreads((prev) => sortAiChatThreads([created, ...prev]));
        activeAiThreadIdRef.current = created.id;
        setActiveAiThreadId(created.id);
        setActiveAiChatMessages([]);
        setAiChatThreadsStatus('ready');
        setAiChatMessagesStatus('ready');
        return created;
      },
      startNewAiChatDraft: () => {
        activeAiThreadIdRef.current = null;
        setActiveAiThreadId(null);
        setActiveAiChatMessages([]);
        setAiChatMessagesError('');
        setAiChatMessagesStatus(authUser ? 'ready' : 'no-session');
      },
      selectAiChatThread: (threadId) => {
        if (!threadId) {
          activeAiThreadIdRef.current = null;
          setActiveAiThreadId(null);
          setActiveAiChatMessages([]);
          setAiChatMessagesError('');
          setAiChatMessagesStatus(authUser ? 'ready' : 'no-session');
          return;
        }
        if (threadId === activeAiThreadId) return;
        activeAiThreadIdRef.current = threadId;
        setActiveAiThreadId(threadId);
        setActiveAiChatMessages([]);
        setAiChatMessagesStatus('loading');
      },
      archiveAiChatThread: async (threadId) => {
        const archived = await aiChatThreadApi.archive(threadId);
        const remaining = sortAiChatThreads(aiChatThreads.map((thread) => (thread.id === threadId ? archived : thread)));
        setAiChatThreads(remaining);
        if (activeAiThreadId === threadId) {
          activeAiThreadIdRef.current = null;
          setActiveAiThreadId(null);
          setActiveAiChatMessages([]);
          setAiChatMessagesStatus('ready');
        }
        return archived;
      },
      renameAiChatThread: async (threadId, title) => {
        const updated = await aiChatThreadApi.update(threadId, { title });
        setAiChatThreads((prev) => sortAiChatThreads(prev.map((thread) => (thread.id === threadId ? updated : thread))));
        return updated;
      },
      reloadAiMemories: loadAiMemories,
      archiveAiMemory: async (memoryId) => {
        const archived = await aiMemoryApi.archive(memoryId);
        setAiMemories((prev) => prev.filter((memory) => memory.id !== memoryId));
        return archived;
      },
      updateAiMemory: async (memoryId, patch) => {
        const updated = await aiMemoryApi.update(memoryId, patch);
        setAiMemories((prev) => prev.map((memory) => (memory.id === memoryId ? updated : memory)));
        return updated;
      },
      reloadAiInsights: loadAiInsights,
      archiveAiInsight: async (insightId) => {
        const archived = await aiInsightApi.archive(insightId);
        setAiInsights((prev) => prev.filter((insight) => insight.id !== insightId));
        return archived;
      },
      reloadAiVaultDocuments: loadAiVaultDocuments,
      createAiVaultDocument: async (payload) => {
        if (!authUser) throw new Error('Sign in before saving to Brain Vault.');
        const created = await aiReportApi.create(payload);
        setAiVaultDocuments((prev) => sortAiVaultDocuments([created, ...prev]));
        setAiVaultStatus('ready');
        return created;
      },
      archiveAiVaultDocument: async (documentId) => {
        const archived = await aiReportApi.archive(documentId);
        setAiVaultDocuments((prev) => prev.filter((document) => document.id !== documentId));
        return archived;
      },
      saveBrainMessageToVault: async (payload) => {
        if (!authUser) throw new Error('Sign in before saving to Brain Vault.');
        const created = await aiReportApi.saveMessage(payload);
        setAiVaultDocuments((prev) => sortAiVaultDocuments([created, ...prev]));
        setAiVaultStatus('ready');
        return created;
      },
      reembedAiVaultDocuments: async (payload = {}) => {
        if (!authUser) throw new Error('Sign in before repairing Brain Vault embeddings.');
        const result = await aiReportApi.reembed(payload);
        await loadAiVaultDocuments();
        return result;
      },
      reloadDailyReviews: loadDailyReviews,
      reloadAiActionLogs: loadAiActionLogs,
      loadAiActionLogs,
      refreshLifeOS,
      setUnsavedWork,
      saveDailyReview: async (payload) => {
        if (!authUser) {
          throw new Error('Sign in before saving a daily review.');
        }

        const normalizedPayload = normalizeDailyReviewPayload(payload);
        const existing = dailyReviews.find((review) => review.review_on === normalizedPayload.review_on)
          ?? await dailyReviewApi.getByDate(normalizedPayload.review_on);
        let saved;

        try {
          saved = existing
            ? await dailyReviewApi.update(existing.id, normalizedPayload)
            : await dailyReviewApi.create(normalizedPayload);
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
          const duplicate = await dailyReviewApi.getByDate(normalizedPayload.review_on);
          if (!duplicate) throw error;
          saved = await dailyReviewApi.update(duplicate.id, normalizedPayload);
        }

        setDailyReviews((prev) => sortDailyReviews([saved, ...prev.filter((review) => review.id !== saved.id)]));
        setDailyReviewsStatus('ready');
        return saved;
      },
    }),
    [activeAiThreadId, activeWorkoutId, aiChatThreads, authUser, changeWorkouts, clearUserScopedState, dailyReviews, healthLogs, loadAiActionLogs, loadAiChatMessages, loadAiChatThreads, loadAiInsights, loadAiMemories, loadAiVaultDocuments, loadCalendarRange, loadDailyReviews, loadExpenseMonth, loadExpenseRange, loadExpenses, loadHealthLogs, loadMemos, loadProjectMoneyEntries, loadProjects, loadWorkoutSessions, loadWorkoutTemplates, projectSessions, projects, refreshLifeOS, selectWorkout, setActiveTab, setUnsavedWork, syncWorkoutSets, workoutSessions, workoutTemplates],
  );

  const value = {
    activeTab,
    healthLogs,
    healthLogsError,
    healthLogsStatus,
    expenses,
    expensesError,
    expensesStatus,
    monthlyExpenses,
    monthlyExpensesError,
    monthlyExpensesStatus,
    calendarEvents,
    calendarEventsError,
    calendarEventsStatus,
    memos,
    memosError,
    memosStatus,
    personal,
    personalStatus,
    projects,
    projectsError,
    projectsStatus,
    projectSessions,
    projectSessionsError,
    projectSessionsStatus,
    projectMoneyEntries,
    projectMoneyEntriesError,
    projectMoneyEntriesStatus,
    dailyReviews,
    dailyReviewsError,
    dailyReviewsStatus,
    aiActionLogs,
    aiActionLogsError,
    aiActionLogsStatus,
    aiChatThreads,
    aiChatThreadsError,
    aiChatThreadsStatus,
    activeAiThreadId,
    activeAiChatMessages,
    aiChatMessagesError,
    aiChatMessagesStatus,
    aiMemories,
    aiMemoriesError,
    aiMemoriesStatus,
    aiInsights,
    aiInsightsError,
    aiInsightsStatus,
    aiVaultDocuments,
    aiVaultError,
    aiVaultStatus,
    refreshState,
    refreshError,
    lastRefreshAt,
    meaningfulUnsavedWork,
    authError,
    authStatus,
    authUser,
    passwordRecovery,
    isSupabaseConfigured,
    activeWorkoutId,
    activeWorkoutSession,
    workoutSets,
    workoutSessions,
    workoutSessionsError,
    workoutSessionsStatus,
    workoutHistory,
    loadMoreWorkoutSessions,
    retainHistoryWorkout,
    workoutTemplates,
    workoutTemplatesError,
    workoutTemplatesStatus,
    workoutSetsError: workoutSessionsError,
    workoutSetsStatus: workoutSessionsStatus,
    ...actions,
  };

  return <LifeOSContext.Provider value={{ ...value, userSettings }}>{children}</LifeOSContext.Provider>;
}

function sortHealthLogs(rows = []) {
  return rows.slice().sort((a, b) => {
    if (a.logged_on !== b.logged_on) return new Date(b.logged_on) - new Date(a.logged_on);
    return new Date(b.updated_at ?? 0) - new Date(a.updated_at ?? 0);
  });
}

function startOfMonth(dateValue) {
  return `${String(dateValue).slice(0, 7)}-01`;
}

function startOfNextMonth(dateValue) {
  const [year, month] = String(dateValue).slice(0, 7).split('-').map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

function sortExpenses(rows = []) {
  return rows.slice().sort((a, b) => {
    if (a.spent_on !== b.spent_on) return new Date(b.spent_on) - new Date(a.spent_on);
    return new Date(b.created_at ?? 0) - new Date(a.created_at ?? 0);
  });
}

function sortCalendarEvents(rows = []) {
  return rows.slice().sort((a, b) => {
    if (a.event_date !== b.event_date) return new Date(a.event_date) - new Date(b.event_date);
    if ((a.start_time || '') !== (b.start_time || '')) return String(a.start_time || '').localeCompare(String(b.start_time || ''));
    return new Date(a.created_at ?? 0) - new Date(b.created_at ?? 0);
  });
}

function sortMemos(rows = []) {
  const todayValue = today();
  return rows.slice().sort((a, b) => {
    const aStatusRank = memoStatusRank(a.status);
    const bStatusRank = memoStatusRank(b.status);
    if (aStatusRank !== bStatusRank) return aStatusRank - bStatusRank;
    if (aStatusRank > 0) {
      return new Date(b.updated_at ?? b.created_at ?? 0) - new Date(a.updated_at ?? a.created_at ?? 0);
    }

    const aDueRank = memoDueRank(a, todayValue);
    const bDueRank = memoDueRank(b, todayValue);
    if (aDueRank !== bDueRank) return aDueRank - bDueRank;

    if ((a.memo_date || '') !== (b.memo_date || '')) {
      if (!a.memo_date) return 1;
      if (!b.memo_date) return -1;
      return new Date(a.memo_date) - new Date(b.memo_date);
    }

    if ((a.memo_time || '') !== (b.memo_time || '')) {
      if (!a.memo_time) return 1;
      if (!b.memo_time) return -1;
      return String(a.memo_time).localeCompare(String(b.memo_time));
    }

    return new Date(b.created_at ?? 0) - new Date(a.created_at ?? 0);
  });
}

function sortAiVaultDocuments(rows = []) {
  return rows.slice().sort((a, b) => new Date(b.created_at ?? 0) - new Date(a.created_at ?? 0));
}

function sortProjects(rows = []) {
  return rows
    .map((project) => ({
      ...project,
      target_value: Number(project.target_value ?? 0),
      current_value: Number(project.current_value ?? 0),
      overall_cost: Number(project.overall_cost ?? 0),
      project_sessions: sortProjectSessions(project.project_sessions ?? []),
    }))
    .sort((a, b) => {
      const aRank = projectStatusRank(a.status);
      const bRank = projectStatusRank(b.status);
      if (aRank !== bRank) return aRank - bRank;
      return new Date(b.created_at ?? 0) - new Date(a.created_at ?? 0);
    });
}

function sortProjectSessions(rows = []) {
  return rows
    .map((session) => ({
      ...session,
      duration_minutes: session.duration_minutes === null || session.duration_minutes === undefined ? null : Number(session.duration_minutes),
      progress_delta: Number(session.progress_delta ?? 0),
    }))
    .sort((a, b) => new Date(b.started_at ?? b.created_at ?? 0) - new Date(a.started_at ?? a.created_at ?? 0));
}

function sortProjectMoneyEntries(rows = []) {
  return rows
    .map((entry) => ({
      ...entry,
      amount: Number(entry.amount ?? 0),
    }))
    .sort((a, b) => {
      if ((a.entry_date || '') !== (b.entry_date || '')) return String(b.entry_date || '').localeCompare(String(a.entry_date || ''));
      return new Date(b.created_at ?? 0) - new Date(a.created_at ?? 0);
    });
}

function projectStatusRank(status) {
  if (status === 'active') return 0;
  if (status === 'paused') return 1;
  if (status === 'completed') return 2;
  return 3;
}

function upsertProjectSession(projects, session) {
  return projects.map((project) => (
    project.id === session.project_id
      ? {
          ...project,
          project_sessions: sortProjectSessions([
            session,
            ...(project.project_sessions ?? []).filter((item) => item.id !== session.id),
          ]),
        }
      : project
  ));
}

function removeProjectSession(projects, sessionId) {
  return projects.map((project) => ({
    ...project,
    project_sessions: (project.project_sessions ?? []).filter((session) => session.id !== sessionId),
  }));
}

function memoStatusRank(status) {
  if (status === 'open') return 0;
  if (status === 'done') return 1;
  return 2;
}

function memoDueRank(memo, todayValue) {
  if (memo.status !== 'open') return 4;
  if (!memo.memo_date) return 3;
  if (memo.memo_date < todayValue) return 0;
  if (memo.memo_date === todayValue) return 1;
  return 2;
}

function sortDailyReviews(rows = []) {
  return rows.slice().sort((a, b) => {
    if (a.review_on !== b.review_on) return new Date(b.review_on) - new Date(a.review_on);
    return new Date(b.updated_at ?? 0) - new Date(a.updated_at ?? 0);
  });
}

function sortAiChatThreads(rows = []) {
  return rows.slice().sort((a, b) => {
    if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
    return new Date(b.last_message_at ?? b.updated_at ?? b.created_at ?? 0)
      - new Date(a.last_message_at ?? a.updated_at ?? a.created_at ?? 0);
  });
}

function withFriendlyErrors(actions) {
  return { ...actions, ...Object.fromEntries(WORKOUT_ACTIONS.map(name => [name, async (...args) => {
    try { return await actions[name](...args); } catch (error) { throw friendlyWorkoutError(error); }
  }])) };
}

function upsertWorkoutSet(sessions, saved) {
  return sessions.map(session => session.id === saved.workout_id
    ? { ...session, workout_sets: sortWorkoutSets([saved, ...(session.workout_sets ?? []).filter(set => set.id !== saved.id)]) }
    : session);
}

function removeWorkoutSets(sessions, ids) {
  return sessions.map(session => session.workout_sets?.some(set => ids.has(set.id))
    ? { ...session, workout_sets: session.workout_sets.filter(set => !ids.has(set.id)) } : session);
}

function sortWorkoutSets(rows = []) {
  return rows.slice().sort(compareWorkoutSets);
}

function sortWorkoutTemplates(rows = []) {
  return rows
    .map((template) => ({
      ...template,
      workout_template_exercises: sortWorkoutTemplateExercises(template.workout_template_exercises ?? []),
    }))
    .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? '')));
}

function sortWorkoutTemplateExercises(rows = []) {
  return rows.slice().sort((a, b) => {
    if (Number(a.exercise_order) !== Number(b.exercise_order)) return Number(a.exercise_order) - Number(b.exercise_order);
    return String(a.id).localeCompare(String(b.id));
  });
}

function updateTemplateExercises(templates, templateId, updater) {
  return sortWorkoutTemplates(
    templates.map((template) =>
      template.id === templateId
        ? {
            ...template,
            workout_template_exercises: updater(template.workout_template_exercises ?? []),
          }
        : template,
    ),
  );
}

function compareWorkoutSets(a, b) {
  const aTime = new Date(a.performed_at ?? a.created_at ?? 0).getTime();
  const bTime = new Date(b.performed_at ?? b.created_at ?? 0).getTime();
  if (aTime !== bTime) return aTime - bTime;
  if (Boolean(a.is_warmup) !== Boolean(b.is_warmup)) return Boolean(a.is_warmup) ? -1 : 1;
  if (Number(a.set_number) !== Number(b.set_number)) return Number(a.set_number) - Number(b.set_number);
  return String(a.id).localeCompare(String(b.id));
}

function normalizeHealthLogPayload(payload) {
  const normalized = {};
  if ('logged_on' in payload) normalized.logged_on = payload.logged_on;
  if ('sleep_start' in payload) normalized.sleep_start = payload.sleep_start || null;
  if ('wake_time' in payload) normalized.wake_time = payload.wake_time || null;
  if ('sleep_quality' in payload) normalized.sleep_quality = integerOrNull(payload.sleep_quality);
  if ('energy' in payload) normalized.energy = integerOrNull(payload.energy);
  if ('coffee' in payload) normalized.coffee = Math.max(0, integerOrZero(payload.coffee));
  if ('water' in payload) normalized.water = Math.max(0, integerOrZero(payload.water));
  if ('adc' in payload) normalized.adc = Math.max(0, integerOrZero(payload.adc));
  if ('mood' in payload) normalized.mood = integerOrNull(payload.mood);
  if ('social_time_minutes' in payload) normalized.social_time_minutes = Math.max(0, integerOrZero(payload.social_time_minutes));
  if ('main_time_waster' in payload) normalized.main_time_waster = payload.main_time_waster?.trim() || null;
  if ('notes' in payload) normalized.notes = payload.notes?.trim() || null;
  if ('hygiene' in payload) {
    normalized.hygiene = normalizeHygieneObject(payload.hygiene);
  }
  return normalized;
}

function normalizeExpensePayload(payload) {
  return {
    vendor: payload.vendor?.trim(),
    category: payload.category?.trim(),
    amount: numberOrNull(payload.amount),
    spent_on: payload.spent_on,
    notes: payload.notes?.trim() || null,
  };
}

function normalizeWorkoutTemplatePayload(payload) {
  const normalized = {};
  if ('name' in payload) normalized.name = payload.name?.trim();
  if ('notes' in payload) normalized.notes = payload.notes?.trim() || null;
  if ('color_key' in payload) normalized.color_key = payload.color_key;
  if ('icon_key' in payload) normalized.icon_key = payload.icon_key;
  return normalized;
}

function normalizeWorkoutTemplateExercisePayload(payload) {
  const normalized = {};
  if ('exercise_id' in payload) normalized.exercise_id = payload.exercise_id || null;
  if ('exercise' in payload) normalized.exercise = payload.exercise?.trim();
  if ('exercise_order' in payload) normalized.exercise_order = Math.max(1, integerOrZero(payload.exercise_order));
  if ('notes' in payload) normalized.notes = payload.notes?.trim() || null;
  if ('target_sets' in payload) normalized.target_sets = integerOrNull(payload.target_sets);
  if ('target_reps' in payload) normalized.target_reps = integerOrNull(payload.target_reps);
  if ('superset_with_next' in payload) normalized.superset_with_next = Boolean(payload.superset_with_next);
  return normalized;
}

function normalizeCalendarEventPayload(payload) {
  const normalized = {};
  if ('title' in payload) normalized.title = payload.title?.trim();
  if ('event_date' in payload) normalized.event_date = payload.event_date;
  if ('start_time' in payload) normalized.start_time = payload.start_time || null;
  if ('end_time' in payload) normalized.end_time = payload.end_time || null;
  if ('category' in payload) normalized.category = payload.category?.trim() || null;
  if ('location' in payload) normalized.location = payload.location?.trim() || null;
  if ('notes' in payload) normalized.notes = payload.notes?.trim() || null;
  if (payload.status !== undefined) {
    normalized.status = ['planned', 'done', 'skipped', 'cancelled'].includes(payload.status) ? payload.status : 'planned';
  }
  return normalized;
}

function normalizeMemoPayload(payload) {
  const normalized = {};
  if ('title' in payload) normalized.title = payload.title?.trim();
  if ('memo_date' in payload) normalized.memo_date = payload.memo_date || null;
  if ('memo_time' in payload) normalized.memo_time = payload.memo_time || null;
  if ('notes' in payload) normalized.notes = payload.notes?.trim() || null;
  if (payload.status !== undefined) {
    normalized.status = ['open', 'done', 'dismissed'].includes(payload.status) ? payload.status : 'open';
  }
  return normalized;
}

function normalizeProjectPayload(payload) {
  const normalized = {};
  if ('name' in payload) normalized.name = payload.name?.trim();
  if ('status' in payload) normalized.status = ['active', 'paused', 'completed', 'archived'].includes(payload.status) ? payload.status : 'active';
  if ('goal_type' in payload) normalized.goal_type = ['hours', 'units', 'tasks', 'content', 'custom'].includes(payload.goal_type) ? payload.goal_type : 'hours';
  if ('goal_label' in payload) normalized.goal_label = payload.goal_label?.trim() || null;
  if ('target_value' in payload) normalized.target_value = Math.max(0, numberOrZero(payload.target_value));
  if ('current_value' in payload) normalized.current_value = Math.max(0, numberOrZero(payload.current_value));
  if ('unit_label' in payload) normalized.unit_label = payload.unit_label?.trim() || null;
  if ('overall_cost' in payload) normalized.overall_cost = Math.max(0, numberOrZero(payload.overall_cost));
  if ('started_on' in payload) normalized.started_on = payload.started_on;
  if ('notes' in payload) normalized.notes = payload.notes?.trim() || null;
  return normalized;
}

function normalizeProjectSessionPayload(payload) {
  const normalized = {};
  if ('project_id' in payload) normalized.project_id = payload.project_id;
  if ('started_at' in payload) normalized.started_at = payload.started_at;
  if ('ended_at' in payload) normalized.ended_at = payload.ended_at || null;
  if ('duration_minutes' in payload) normalized.duration_minutes = payload.duration_minutes === null || payload.duration_minutes === '' ? null : Math.max(0, integerOrZero(payload.duration_minutes));
  if ('target_output' in payload) normalized.target_output = payload.target_output?.trim() || null;
  if ('proof_of_work' in payload) normalized.proof_of_work = payload.proof_of_work?.trim() || null;
  if ('progress_delta' in payload) normalized.progress_delta = Math.max(0, numberOrZero(payload.progress_delta));
  return normalized;
}

function normalizeProjectMoneyEntryPayload(payload) {
  const normalized = {};
  if ('project_id' in payload) normalized.project_id = payload.project_id;
  if ('type' in payload) normalized.type = ['expense', 'revenue'].includes(payload.type) ? payload.type : 'expense';
  if ('amount' in payload) normalized.amount = Math.max(0, numberOrZero(payload.amount));
  if ('description' in payload) normalized.description = payload.description?.trim() || null;
  if ('entry_date' in payload) normalized.entry_date = payload.entry_date || today();
  return normalized;
}

function normalizeDailyReviewPayload(payload) {
  const score = payload.score === null || payload.score === undefined ? '' : String(payload.score).trim();
  return {
    review_on: payload.review_on,
    wins: payload.wins?.trim() || null,
    risks: payload.risks?.trim() || null,
    next_actions: Array.isArray(payload.next_actions)
      ? payload.next_actions.map((action) => String(action ?? '').trim()).filter(Boolean)
      : [],
    score: integerOrNull(score),
  };
}

function numberOrNull(value) {
  if (value === '' || value === null || value === undefined) return null;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

function numberOrZero(value) {
  if (value === '' || value === null || value === undefined) return 0;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

function integerOrNull(value) {
  if (value === '' || value === null || value === undefined) return null;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

function integerOrZero(value) {
  if (value === '' || value === null || value === undefined) return 0;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : 0;
}

function isDuplicateKeyError(error) {
  return error?.code === '23505' || String(error?.message ?? '').toLowerCase().includes('duplicate key');
}

function calendarErrorMessage(error, fallback) {
  const message = String(error?.message ?? '');
  const isMissingTable = error?.code === '42P01' || /calendar_events/i.test(message) && /does not exist|not found|schema cache/i.test(message);
  if (isMissingTable) {
    return 'Calendar events table is missing. Apply supabase/schema.sql to create public.calendar_events, then reload.';
  }
  return message || fallback;
}

function memoErrorMessage(error, fallback) {
  const message = String(error?.message ?? '');
  const isMissingTable = error?.code === '42P01' || /memos/i.test(message) && /does not exist|not found|schema cache/i.test(message);
  if (isMissingTable) {
    return 'Memos table is missing. Apply supabase/schema.sql to create public.memos, then reload.';
  }
  return message || fallback;
}

function projectErrorMessage(error, fallback) {
  const message = String(error?.message ?? '');
  const isMissingTable = error?.code === '42P01' || /projects|project_sessions|project_money_entries/i.test(message) && /does not exist|not found|schema cache/i.test(message);
  if (isMissingTable) {
    return 'Projects tables are missing. Apply supabase/schema.sql to create public.projects, public.project_sessions, and public.project_money_entries, then reload.';
  }
  return message || fallback;
}

function brainErrorMessage(error, fallback) {
  const message = String(error?.message ?? '');
  const isMissingTable = error?.code === '42P01'
    || /ai_chat_threads|ai_chat_messages|ai_memories|ai_insights|ai_vault_documents|ai_vault_chunks/i.test(message)
      && /does not exist|not found|schema cache/i.test(message);
  if (isMissingTable) {
    return 'Brain persistence tables are missing. Apply supabase/schema.sql, then reload.';
  }
  return message || fallback;
}

// For shared controls that can also render without an account around them.
export const useOptionalLifeOS = () => useContext(LifeOSContext);

export function useLifeOS() {
  const context = useContext(LifeOSContext);
  if (!context) {
    throw new Error('useLifeOS must be used inside LifeOSProvider');
  }
  return context;
}
