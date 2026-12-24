import { useCallback, useEffect, useRef, useState } from 'react';
import { communityApi } from '../services/lifeosApi';
import { COMMUNITY_FRESH_MS, communityKey, communityRevision, forgetCommunityList, readCommunityList, writeCommunityList } from '../utils/communityCache';
import { sharedHistoryRows, sharedHistoryVersion } from '../utils/trainingProgress';

const EMPTY = { rows: null, truncated: false, version: '', error: '' };

// Every shared set of one member. The full read is large, so while the page stays open
// only a light list of the shared workouts is checked, and sets are read again when it changed.
export function useSharedHistory(userId, author) {
  const key = communityKey(userId, 'progress', author);
  const [state, setState] = useState(() => readCommunityList(key) || EMPTY);
  const current = useRef(state), generation = useRef(0), busy = useRef(false);
  const show = useCallback(next => { current.current = next; setState(next); }, []);
  const load = useCallback(async () => {
    const request = ++generation.current, revision = communityRevision();
    const valid = () => generation.current === request && communityRevision() === revision;
    busy.current = true;
    try {
      // Without data, or when the light list says something changed, read everything.
      if (current.current.rows && await communityApi.historyVersion(userId, author) === current.current.version) {
        if (valid()) writeCommunityList(key, { ...current.current, checkedAt: Date.now() }, revision);
        return;
      }
      if (!valid()) return;
      const { shares, truncated } = await communityApi.history(userId, author);
      if (!valid()) return;
      const next = { rows: sharedHistoryRows(shares), truncated, version: sharedHistoryVersion(shares), error: '' };
      writeCommunityList(key, { ...next, checkedAt: Date.now() }, revision);
      show(next);
    } catch {
      if (!valid()) return;
      // A failed check is not proof that these workouts are still shared.
      forgetCommunityList(key);
      show({ ...EMPTY, error: 'Community is unavailable. Try again.' });
    } finally { if (generation.current === request) busy.current = false; }
  }, [userId, author, key, show]);
  useEffect(() => {
    const drop = () => { generation.current++; busy.current = false; show(EMPTY); };
    const refresh = () => { if (document.visibilityState === 'visible' && !busy.current && !current.current.error) void load(); };
    const visibility = () => { if (document.visibilityState === 'hidden') drop(); else refresh(); };
    const invalidate = event => { drop(); if (event.detail?.refresh !== false) refresh(); };
    if (!current.current.rows) void load();
    window.addEventListener('focus', refresh); document.addEventListener('visibilitychange', visibility); window.addEventListener('lifeos:community-invalidated', invalidate);
    const interval = setInterval(refresh, COMMUNITY_FRESH_MS);
    return () => { generation.current++; busy.current = false; clearInterval(interval); window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('lifeos:community-invalidated', invalidate); };
  }, [load, show]);
  const retry = useCallback(() => { show(EMPTY); void load(); }, [load, show]);
  return { ...state, retry };
}
