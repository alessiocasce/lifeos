import { t } from './i18n';
import { Suspense, lazy, useEffect } from 'react';
import { LifeOSProvider, useLifeOS } from './context/LifeOSContext';
import { AuthConfigScreen, AuthLoadingScreen, AuthScreen, PasswordRecoveryScreen } from './components/AuthScreen';
import { Shell } from './components/Shell';
import { HomeTab } from './tabs/HomeTab';
import { useLanguage } from './i18n';
import { ProfileCompletion } from './components/ProfileCompletion';
import { WorkspaceErrorBoundary } from './components/WorkspaceErrorBoundary';
import { SkeletonRows } from './components/Records';

// Named loads, so the ones not opened yet can be fetched while the app is idle.
const loads = {
  CalendarTab: () => import('./tabs/CalendarTab'),
  MemosTab: () => import('./tabs/MemosTab'),
  ProjectsTab: () => import('./tabs/ProjectsTab'),
  HealthTab: () => import('./tabs/HealthTab'),
  WorkoutTab: () => import('./tabs/WorkoutTab'),
  FinancesTab: () => import('./tabs/FinancesTab'),
  AIAssistantTab: () => import('./tabs/AIAssistantTab'),
  SettingsTab: () => import('./tabs/SettingsTab'),
  CommunityTab: () => import('./tabs/CommunityTab'),
  RankingsTab: () => import('./tabs/RankingsTab'),
  RecapTab: () => import('./tabs/RecapTab'),
};
const screen = name => lazy(() => loads[name]().then(module => ({ default: module[name] })));
const CalendarTab = screen('CalendarTab');
const MemosTab = screen('MemosTab');
const ProjectsTab = screen('ProjectsTab');
const HealthTab = screen('HealthTab');
const WorkoutTab = screen('WorkoutTab');
const FinancesTab = screen('FinancesTab');
const AIAssistantTab = screen('AIAssistantTab');
const SettingsTab = screen('SettingsTab');
const CommunityTab = screen('CommunityTab');
const RankingsTab = screen('RankingsTab');
const RecapTab = screen('RecapTab');

const tabViews = {
  community: CommunityTab,
  rankings: RankingsTab,
  settings: SettingsTab,
  home: HomeTab,
  calendar: CalendarTab,
  memos: MemosTab,
  projects: ProjectsTab,
  health: HealthTab,
  workout: WorkoutTab,
  finances: FinancesTab,
  assistant: AIAssistantTab,
  recap: RecapTab,
};

function LifeOSApp() {
  const { activeTab, authStatus, authUser, isSupabaseConfigured, userSettings, setActiveTab, passwordRecovery, finishPasswordRecovery } = useLifeOS();

  if (!isSupabaseConfigured) {
    return <AuthConfigScreen />;
  }

  if (authStatus === 'loading') {
    return <AuthLoadingScreen />;
  }

  if (!authUser) {
    return <AuthScreen />;
  }
  if (passwordRecovery) return <PasswordRecoveryScreen key={authUser.id} onDone={finishPasswordRecovery} />;
  if (userSettings.status === 'loading') return <AuthLoadingScreen />;
  if (!userSettings.profile?.username && (userSettings.status === 'ready' || ['community', 'rankings'].includes(activeTab))) return <ProfileCompletion key={authUser.id} />;

  const ActiveView = tabViews[activeTab] ?? HomeTab;
  return (
    <Shell>
      <WorkspaceErrorBoundary key={`${authUser.id}:${activeTab}`} onBack={() => setActiveTab('home')}>
        <PreloadScreens />
        <Suspense fallback={<div className="record-page"><SkeletonRows label={t('Loading workspace...')} /></div>}>
          <ActiveView />
        </Suspense>
      </WorkspaceErrorBoundary>
    </Shell>
  );
}

// One screen at a time, only while nothing else is happening.
function PreloadScreens() {
  useEffect(() => {
    if (navigator.connection?.saveData) return undefined;
    const idle = window.requestIdleCallback || (run => setTimeout(run, 200)), cancel = window.cancelIdleCallback || clearTimeout;
    let stopped = false, handle = null;
    const waiting = Object.values(loads);
    const next = () => { if (!stopped && waiting.length) handle = idle(() => waiting.shift()().then(next, () => {}), { timeout: 4000 }); };
    const timer = setTimeout(next, 1500);
    return () => { stopped = true; clearTimeout(timer); if (handle) cancel(handle); };
  }, []);
  return null;
}

export default function App() {
  useLanguage();
  return (
    <LifeOSProvider>
      <LifeOSApp />
    </LifeOSProvider>
  );
}
