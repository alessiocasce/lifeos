// Development only: before the migration is applied, shows Rankings over the members and
// workouts the signed-in reader can already see. Read-only, never part of a production build.
import { rankingsPayload } from '../../tests/workout/rankingsPayload.js';
import { localDate } from '../utils/date';

export async function previewRankings(viewer, since, readShares, readProfiles) {
  const [{ shares, truncated }, profiles] = await Promise.all([readShares(), readProfiles()]);
  return { ...rankingsPayload({ shares, profiles, since, today: localDate() }), truncated, version: null };
}
