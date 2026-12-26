import { getLocale } from '../i18n';
import { t } from '../i18n';
import { Bell, CalendarDays, CalendarRange, ChevronRight, Command, Dumbbell, HeartPulse, Hexagon, Landmark, ListOrdered, LogOut, MessageSquare, Search, Settings, Target, Users, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLifeOS } from '../context/LifeOSContext';
import { useLocalDay } from '../hooks/useLocalDay';
import { useMobileViewport } from '../hooks/useMobileViewport';
import { LifeOSLogo } from './LifeOSLogo';
import { MobileNavigation } from './MobileNavigation';
import { PullToRefresh } from './PullToRefresh';
import { AppUpdateNotice } from './AppUpdates';
import { Toast } from './Toast';
import { RecordSheets } from './RecordSheets';
import { useSheetDrag } from '../hooks/useSheetDrag';
import { appUpdate } from '../utils/pwaUpdate';
import { openSheet } from '../utils/recordSheet';
import { clearCommunitySession, invalidateCommunity } from '../utils/communityCache';
import '../styles/navigation.css';
import '../styles/mobileViewport.css';

const destinations = {
  community: { label: 'Community', icon: Users },
  rankings: { label: 'Rankings', icon: ListOrdered },
  settings: { label: 'Settings', icon: Settings },
  home: { label: 'Command', icon: Command },
  workout: { label: 'Training', icon: Dumbbell },
  projects: { label: 'Projects', icon: Target },
  assistant: { label: 'Companion', icon: MessageSquare },
  health: { label: 'Health', icon: HeartPulse },
  calendar: { label: 'Calendar', icon: CalendarDays },
  memos: { label: 'Memos', icon: Bell },
  finances: { label: 'Finances', icon: Landmark },
  recap: { label: 'Your week', icon: CalendarRange },
};
const primary = ['home', 'workout', 'community', 'rankings', 'projects', 'assistant'];
const utilities = ['health', 'calendar', 'memos', 'finances', 'settings'];
const moreDestinations = ['rankings', 'projects', ...utilities];

// Training always opens on its own first view, and Community and Rankings keep their own places.
const keepsPlace = tab => !['workout', 'community', 'rankings', 'assistant'].includes(tab);

// Coming back to a screen finds it where it was left. The content may still be arriving, so
// the place is tried for a moment, and any touch or key gives up at once.
function useScrollPlaces(activeTab) {
  const places = useRef({}), recording = useRef(null), first = useRef(true);
  useEffect(() => {
    const scroll = () => { if (recording.current) places.current[recording.current] = window.scrollY; };
    window.addEventListener('scroll', scroll, { passive: true });
    return () => window.removeEventListener('scroll', scroll);
  }, []);
  useLayoutEffect(() => {
    if (first.current) { first.current = false; recording.current = keepsPlace(activeTab) ? activeTab : null; return undefined; }
    recording.current = null;
    if (['community', 'rankings'].includes(activeTab)) return undefined;
    const target = keepsPlace(activeTab) && places.current[activeTab] || 0, until = performance.now() + 1200;
    let frame = null;
    const finish = () => { cancelAnimationFrame(frame); for (const type of ['touchstart', 'wheel', 'keydown']) window.removeEventListener(type, finish); if (keepsPlace(activeTab)) recording.current = activeTab; };
    const step = () => {
      window.scrollTo({ top: target, behavior: 'instant' });
      if (Math.abs(window.scrollY - target) < 2 || performance.now() > until) frame = requestAnimationFrame(finish);
      else frame = requestAnimationFrame(step);
    };
    for (const type of ['touchstart', 'wheel', 'keydown']) window.addEventListener(type, finish, { passive: true, once: true });
    step();
    return () => { cancelAnimationFrame(frame); for (const type of ['touchstart', 'wheel', 'keydown']) window.removeEventListener(type, finish); };
  }, [activeTab]);
}

export function Shell({ children }) {
  const { activeTab, authUser, userSettings, setActiveTab, signOut, workoutSessions, workoutSessionsStatus, meaningfulUnsavedWork } = useLifeOS();
  const updateGuard = useRef(null);
  updateGuard.current = workoutSessionsStatus !== 'ready' ? 'loading-workouts' : workoutSessions.some(session => !session.ended_at) ? 'active-workout' : meaningfulUnsavedWork?.length ? 'unsaved-work' : null;
  useEffect(() => { appUpdate.setGuard(() => updateGuard.current); return () => appUpdate.setGuard(() => null); }, []);
  const [signingOut, setSigningOut] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const keyboardOpen = useMobileViewport();
  const sheetRef = useRef(null);
  const moreTrigger = useRef(null);
  const today = useLocalDay();
  const destination = destinations[activeTab] || destinations.home;
  useEffect(() => { setMoreOpen(false); }, [activeTab]);
  useScrollPlaces(activeTab);
  useEffect(() => {
    const shortcut = event => {
      if (event.key?.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      if (!document.querySelector('dialog[open]')) openSheet('search');
    };
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  // App icon shortcuts arrive as ?new=expense and are used once.
  const [wanted] = useState(() => new URLSearchParams(window.location.search).get('new'));
  useEffect(() => {
    if (!['expense', 'memo', 'event'].includes(wanted)) return;
    window.history.replaceState(window.history.state, '', window.location.pathname);
    openSheet(wanted);
  }, [wanted]);

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  useEffect(() => {
    window.addEventListener('lifeos:profile-updated', invalidateCommunity);
    window.addEventListener('lifeos:community-updated', invalidateCommunity);
    return () => {
      window.removeEventListener('lifeos:profile-updated', invalidateCommunity);
      window.removeEventListener('lifeos:community-updated', invalidateCommunity);
      clearCommunitySession();
    };
  }, [authUser?.id]);
  useEffect(() => {
    const dialog = sheetRef.current;
    if (!dialog) return;
    if (moreOpen) {
      if (!dialog.open) {
        dialog.showModal();
        dialog.querySelector('button')?.focus({ preventScroll: true });
      }
      const overflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = overflow; };
    }
    if (!dialog.open) return;
    // Keep the native modal and its focus trap alive until the exit finishes.
    const close = () => dialog.close();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) close();
    else {
      const fallback = setTimeout(close, 250);
      return () => clearTimeout(fallback);
    }
  }, [moreOpen]);

  // Dragged away: it is already off the screen, so close at once.
  useSheetDrag(sheetRef, { onDismiss: () => { sheetRef.current?.close(); } });

  const navigate = (tab) => {
    const same = tab === activeTab;
    if (setActiveTab(tab) === false) return;
    setMoreOpen(false);
    // Tapping the screen already open goes to its top.
    if (same || !keepsPlace(tab)) window.scrollTo({ top: 0, behavior: same && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  };
  const handleSignOut = async () => {
    setSigningOut(true);
    setAccountError('');
    try { await signOut(); } catch { setAccountError(t("Could not sign out. Try again.")); }
    finally { setSigningOut(false); }
  };
  const content = <div className="workspace-content">
    {userSettings?.status === 'ready' && !userSettings.profile && activeTab !== 'settings' ? <button className="mb-5 min-h-11 border-b border-white/10 text-sm text-zinc-300" onClick={() => navigate('settings')}>{t("Set up your profile and language")}</button> : null}
    {children}
  </div>;

  return (
    <div className="lifeos-shell" data-workspace={activeTab}>
      <aside className="desktop-rail">
        <div className="rail-brand"><LifeOSLogo size={26} /><span>{t("LifeOS")}<span className="brand-detail">{t("PERSONAL SYSTEM")}</span></span></div>
        <nav aria-label={t("Primary navigation")} className="rail-navigation">
          {primary.map((id) => <NavigationButton key={id} id={id} active={activeTab === id} onClick={() => navigate(id)} />)}
          <span className="rail-section-label">{t("Records")}</span>
          {utilities.map((id) => <NavigationButton key={id} id={id} active={activeTab === id} onClick={() => navigate(id)} />)}
        </nav>
        <div className="rail-account">
          <span className="connection-label"><span className={online ? 'status-dot' : 'status-dot offline'} />{online ? t("Connected") : t("Offline")}</span>
          <button className="rail-link" onClick={handleSignOut} disabled={signingOut} aria-label={t("Sign out")}><LogOut size={18} /><span>{t("Sign out")}</span></button>
          {accountError ? <p role="alert" className="text-xs text-red-300">{t(accountError)}</p> : null}
        </div>
      </aside>
      <main className="workspace">
      <AppUpdateNotice />
        <header className="workspace-header">
          <div className="flex min-w-0 items-center gap-3">
            <span className="mobile-brand">{activeTab === 'workout' ? <span className="training-brand"><Hexagon size={26} strokeWidth={1.3} /><Dumbbell size={15} strokeWidth={1.8} /></span> : <LifeOSLogo size={23} />}</span>
            <h1>{t(destination.label)}</h1>
          </div>
          <div className="flex items-center gap-3">
            {!online ? <span className="connection-label text-amber-300">{t("Offline")}</span> : null}
            <time className="header-date" dateTime={today}>{new Date(today + 'T12:00:00').toLocaleDateString(getLocale(), { day: '2-digit', month: 'short' })}</time>
            <button type="button" className="icon-button header-search" title={t('Search or add')} aria-label={t('Search or add')} aria-keyshortcuts="Control+K" onClick={() => openSheet('search')}><Search size={20} /></button>
            {activeTab !== 'assistant' ? <button className="icon-button hidden md:inline-flex" title={t("Open Companion")} aria-label={t("Open Companion")} onClick={() => navigate('assistant')}><MessageSquare size={18} /></button> : null}
          </div>
        </header>
        {activeTab === 'assistant' ? <div className="companion-viewport-content">{content}</div> : <PullToRefresh>{content}</PullToRefresh>}
      </main>
      {/* Keep fixed docks outside app ancestors that can establish containing blocks. */}
      {createPortal(<div className="shell-docks" data-workspace={activeTab}>
      <MobileNavigation destinations={destinations} activeTab={activeTab === 'recap' ? 'home' : activeTab} moreDestinations={moreDestinations} keyboardOpen={keyboardOpen} moreOpen={moreOpen} onNavigate={navigate} onMore={trigger => { moreTrigger.current = trigger; setMoreOpen(true); }} />
      <Toast />
      </div>, document.body)}
      <RecordSheets navigate={navigate} destinations={destinations} />
      <dialog ref={sheetRef} className="utility-sheet" data-closing={!moreOpen} aria-labelledby="utility-title"
        onCancel={event => { event.preventDefault(); setMoreOpen(false); }}
        onAnimationEnd={event => { if (event.target === sheetRef.current && event.animationName === 'utility-exit' && !moreOpen) sheetRef.current?.close(); }}
        onClose={() => { setMoreOpen(false); if (moreTrigger.current?.isConnected) moreTrigger.current.focus({ preventScroll: true }); }}
        onClick={event => { if (event.target !== sheetRef.current) return; const rect = event.currentTarget.getBoundingClientRect(); if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) setMoreOpen(false); }}>
        <div className="utility-sheet-content">
          <i data-sheet-drag className="sheet-handle" />
          <div data-sheet-drag className="flex items-center justify-between pb-4"><h2 id="utility-title" className="text-lg font-semibold">{t("Your system")}</h2><button className="icon-button" onClick={() => setMoreOpen(false)} aria-label={t("Close utilities")}><X size={20} /></button></div>
          <nav aria-label={t("Utilities")}>{moreDestinations.map((id) => {
            const Icon = destinations[id].icon;
            return <button key={id} className="utility-link" aria-current={activeTab === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon size={20} /><span>{t(destinations[id].label)}</span><ChevronRight size={16} /></button>;
          })}</nav>
          <div className="mt-5 border-t border-white/10 pt-4">
            <button className="utility-link" disabled={signingOut} onClick={handleSignOut}><LogOut size={20} /><span>{t("Sign out")}</span></button>
            {accountError ? <p role="alert" className="text-sm text-red-300">{t(accountError)}</p> : null}
          </div>
        </div>
      </dialog>
    </div>
  );
}

function NavigationButton({ id, active, onClick }) {
  const { label, icon: Icon } = destinations[id];
  return <button className={'rail-link ' + (id === 'workout' ? 'rail-training' : '')} aria-current={active ? 'page' : undefined} title={label} onClick={onClick}><Icon size={19} /><span>{t(label)}</span></button>;
}
