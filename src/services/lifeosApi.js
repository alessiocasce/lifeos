import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import { addDays } from '../utils/date';
import { calculateSleepHoursFromTimes } from '../utils/health';
import { resolveExercise, canonicalExerciseId, exerciseIdentityKey } from '../utils/exerciseCatalog';
import { isAuthoredCustomExercise, RETIRED_CURL_ID } from '../utils/exerciseResolver';
import { captureSettingsIdentity } from '../utils/userSettingsIdentity';
import { createClient } from '@supabase/supabase-js';
import { getSignupEmailRedirectTo } from '../lib/authRedirect';
import { sharedHistoryVersion } from '../utils/trainingProgress';
import { avatarCache } from '../utils/avatarCache';

const requireSupabase = () => {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.');
  }
  return supabase;
};

const throwIfError = ({ data, error }) => {
  if (error) throw error;
  return data;
};

const workoutSelect = `
  id,
  user_id,
  name,
  performed_on,
  started_at,
  ended_at,
  template_id,
  template_snapshot,
  template_appearance,
  notes,
  created_at,
  updated_at,
  workout_sets (
    id,
    user_id,
    workout_id,
    exercise,
    exercise_id,
    set_number,
    is_warmup,
    weight,
    reps,
    rpe,
    performed_at,
    notes,
    created_at,
    updated_at
  )
`;

const workoutTemplateSelect = `
  id,
  user_id,
  name,
  notes,
  color_key,
  icon_key,
  created_at,
  updated_at,
  workout_template_exercises (
    id,
    user_id,
    template_id,
    exercise,
    exercise_id,
    exercise_order,
    target_sets,
    target_reps,
    superset_with_next,
    notes,
    created_at,
    updated_at
  )
`;

const workoutTemplateExerciseSelect = `
  id,
  user_id,
  template_id,
  exercise,
  exercise_id,
  exercise_order,
  target_sets,
  target_reps,
  superset_with_next,
  notes,
  created_at,
  updated_at
`;

const healthLogSelect = `
  id,
  user_id,
  logged_on,
  sleep_hours,
  sleep_start,
  wake_time,
  sleep_quality,
  energy,
  coffee,
  water,
  adc,
  mood,
  social_time_minutes,
  main_time_waster,
  notes,
  hygiene,
  created_at,
  updated_at
`;

const expenseSelect = `
  id,
  user_id,
  vendor,
  category,
  amount,
  spent_on,
  notes,
  created_at,
  updated_at
`;

const calendarEventSelect = `
  id,
  user_id,
  title,
  event_date,
  start_time,
  end_time,
  category,
  location,
  notes,
  status,
  series_id,
  created_at,
  updated_at
`;

const memoSelect = `
  id,
  user_id,
  title,
  memo_date,
  memo_time,
  notes,
  status,
  created_at,
  updated_at
`;

const projectSessionSelect = `
  id,
  user_id,
  project_id,
  started_at,
  ended_at,
  duration_minutes,
  target_output,
  proof_of_work,
  progress_delta,
  created_at,
  updated_at
`;

const projectMoneyEntrySelect = `
  id,
  user_id,
  project_id,
  type,
  amount,
  description,
  entry_date,
  created_at,
  updated_at
`;

const projectSelect = `
  id,
  user_id,
  name,
  status,
  goal_type,
  goal_label,
  target_value,
  current_value,
  unit_label,
  overall_cost,
  started_on,
  notes,
  created_at,
  updated_at,
  project_sessions (
    ${projectSessionSelect}
  )
`;

const dailyReviewSelect = `
  id,
  user_id,
  review_on,
  wins,
  risks,
  next_actions,
  score,
  created_at,
  updated_at
`;

const aiChatThreadSelect = `
  id,
  user_id,
  title,
  status,
  metadata,
  created_at,
  updated_at,
  last_message_at
`;

const aiChatMessageSelect = `
  id,
  user_id,
  thread_id,
  role,
  content,
  request_id,
  action_type,
  metadata,
  created_at
`;

const aiMemorySelect = `
  id,
  user_id,
  category,
  title,
  content,
  source,
  confidence,
  importance,
  status,
  last_seen_at,
  metadata,
  created_at,
  updated_at
`;

const aiInsightSelect = `
  id,
  user_id,
  insight_type,
  title,
  content,
  evidence,
  confidence,
  status,
  created_at,
  updated_at
`;

export const authApi = {
  async getSession() {
    return throwIfError(await requireSupabase().auth.getSession());
  },

  async signInWithPassword({ email, password }) {
    return throwIfError(await requireSupabase().auth.signInWithPassword({ email, password }));
  },

  async signUp({ email, password, username, language = 'it' }) {
    username = username?.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{2,23}$/i.test(username || '')) throw new Error('Use a 3–24 character username starting with a letter.');
    if (!await identityApi.available(username)) throw new Error('Username is already taken.');
    return throwIfError(await requireSupabase().auth.signUp({ email, password, options: { emailRedirectTo: getSignupEmailRedirectTo(), data: { requested_username: username.trim(), requested_language: language === 'it' ? 'it' : 'en' } } }));
  },

  async signOut() {
    return throwIfError(await requireSupabase().auth.signOut());
  },

  async requestPasswordReset(email) {
    return throwIfError(await requireSupabase().auth.resetPasswordForEmail(email.trim(), { redirectTo: getSignupEmailRedirectTo() }));
  },

  async updatePassword(password) {
    if (password.length < 8) throw new Error('Use at least 8 characters.');
    return throwIfError(await requireSupabase().auth.updateUser({ password }));
  },

  onAuthStateChange(callback) {
    if (!isSupabaseConfigured || !supabase) return { unsubscribe: () => {} };
    const { data } = supabase.auth.onAuthStateChange(callback);
    return data.subscription;
  },
};

const profileFields = 'user_id,username,avatar_url,avatar_path';
const shareFields = `id,author_id,title,performed_on,notes,notes_consent,sets,exercise_count,set_count,published_at,author:user_profiles(${profileFields})`;
// Capture authorization per request so an account switch cannot retarget a write.
async function communityRequest(userId, build) {
  const client = requireSupabase();
  const { authorize } = await captureSettingsIdentity(client, userId);
  return throwIfError(await authorize(build(client)));
}
// Pages by date and id, so a workout shared meanwhile cannot shift or repeat a row.
async function readMemberShares(userId, author, columns) {
  const shares = [];
  let sets = 0;
  while (sets < 20000) {
    const last = shares.at(-1);
    const page = await communityRequest(userId, client => {
      const rows = client.from('community_workout_shares').select(columns);
      const query = (author ? rows.eq('author_id', author) : rows)
        .order('performed_on', { ascending: false }).order('id', { ascending: false }).limit(200);
      return last ? query.or(`performed_on.lt.${last.performed_on},and(performed_on.eq.${last.performed_on},id.lt.${last.id})`) : query;
    }) || [];
    // Stop on an empty page, not a short one: the project may cap pages.
    if (!page.length) return { shares, truncated: false };
    shares.push(...page);
    sets += page.reduce((sum, share) => sum + share.set_count, 0);
  }
  return { shares, truncated: true };
}
export const communityApi = {
  async feed(userId, { cursor = null, author = null } = {}) {
    // Read the same RLS-protected projection in one page, including every
    // exercise. Retain only names/counts in the summary cache, not set details.
    const rows = await communityRequest(userId, client => {
      let query = client.from('community_workout_shares')
        .select(`id,author_id,title,performed_on,sets,exercise_count,set_count,published_at,author:user_profiles(${profileFields})`)
        .order('performed_on', { ascending: false }).order('id', { ascending: false }).limit(10);
      if (author) query = query.eq('author_id', author);
      if (cursor) query = query.or(`performed_on.lt.${cursor.performed_on},and(performed_on.eq.${cursor.performed_on},id.lt.${cursor.id})`);
      return query;
    });
    return rows.map(({ sets, ...share }) => {
      const exercises = new Map();
      for (const set of sets || []) {
        const key = exerciseIdentityKey(set);
        const entry = exercises.get(key) || { exercise: set.exercise, exercise_id: set.exercise_id, set_count: 0 };
        entry.set_count++;
        exercises.set(key, entry);
      }
      return { ...share, exercise_summary: [...exercises.values()] };
    });
  },
  // Every shared set of one member, for their Progress. Notes and RPE stay out of the page's memory.
  history: (userId, author) => readMemberShares(userId, author, 'id,performed_on,set_count,sets'),
  // The same workouts without their sets: enough to notice a new, removed or withdrawn one.
  async historyVersion(userId, author) {
    return sharedHistoryVersion((await readMemberShares(userId, author, 'id,performed_on,set_count')).shares);
  },
  detail: (userId, id) => communityRequest(userId, client => client.from('community_workout_shares').select(shareFields).eq('id', id).maybeSingle()),
  members: (userId, { search = '', offset = 0 } = {}) => communityRequest(userId, client => {
    const term = search.replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 60);
    let query = client.from('user_profiles').select(profileFields).order('username').order('user_id').range(offset, offset + 19);
    if (term) query = query.ilike('username', `%${term}%`);
    return query;
  }),
  member: (userId, id) => communityRequest(userId, client => client.from('user_profiles').select(profileFields).eq('user_id', id).maybeSingle()),
  // Rankings: one read for every page. With the last version, unchanged data is not sent again.
  async rankings(userId, { since, version = null }) {
    try { return await communityRequest(userId, client => client.rpc('community_rankings', { p_since: since, p_version: version })); }
    catch (error) {
      if (!import.meta.env?.DEV || error?.code !== 'PGRST202') throw error;
      const { previewRankings } = await import('./rankingsPreview.js');
      return previewRankings(userId, since, () => readMemberShares(userId, null, `id,author_id,performed_on,sets,set_count`),
        () => communityRequest(userId, client => client.from('user_profiles').select(profileFields).order('user_id').limit(250)));
    }
  },
  // Optional, only for the Per bodyweight ranking. Without a number the row is deleted.
  async saveRankingBodyweight(userId, bodyweight) {
    const table = client => client.from('ranking_bodyweights');
    if (bodyweight === null) { await communityRequest(userId, client => table(client).delete().eq('user_id', userId)); return; }
    const changed = await communityRequest(userId, client => table(client).update({ bodyweight_kg: bodyweight }).eq('user_id', userId).select('user_id'));
    if (!changed?.length) await communityRequest(userId, client => table(client).insert({ user_id: userId, bodyweight_kg: bodyweight }).select('user_id').single());
  },
  status: (userId, workoutId) => communityRequest(userId, client => client.rpc('workout_share_status', { p_workout: workoutId })),
};

export const userSettingsApi = {
  async read(expectedUserId) {
    const client = requireSupabase();
    const { userId, authorize } = await captureSettingsIdentity(client, expectedUserId);
    const [profile, preferences] = await Promise.all([
      authorize(client.from('user_profiles').select(profileFields).eq('user_id', userId).maybeSingle()),
      authorize(client.from('user_preferences').select('language,workout_sharing,share_workout_notes').eq('user_id', userId).maybeSingle()),
    ]);
    return { profile: throwIfError(profile), preferences: throwIfError(preferences) || { language: 'it', workout_sharing: true, share_workout_notes: false } };
  },
  async save(profile, preferences, expectedUserId) {
    const client = requireSupabase();
    const { userId, authorize } = await captureSettingsIdentity(client, expectedUserId);
    if (!/^[a-z][a-z0-9_]{2,23}$/i.test(profile.username || '')) throw new Error('Use a 3–24 character username starting with a letter.');
    throwIfError(await authorize(client.rpc('save_user_settings', { p_username: profile.username.trim().toLowerCase(),
      p_language: preferences.language, p_workout_sharing: preferences.workout_sharing === true, p_share_notes: preferences.share_workout_notes === true })));
    return this.read(userId);
  },
  async savePreferences(preferences, expectedUserId) {
    const client = requireSupabase();
    const { userId, authorize } = await captureSettingsIdentity(client, expectedUserId);
    const patch = {};
    if (Object.hasOwn(preferences, 'language')) {
      if (!['it', 'en'].includes(preferences.language)) throw new Error('Invalid preferences.');
      patch.language = preferences.language;
    }
    for (const field of ['workout_sharing', 'share_workout_notes']) {
      if (Object.hasOwn(preferences, field)) {
        if (typeof preferences[field] !== 'boolean') throw new Error('Invalid preferences.');
        patch[field] = preferences[field];
      }
    }
    if (!Object.keys(patch).length) throw new Error('Invalid preferences.');
    // PostgREST updates only supplied columns on conflict: another device's
    // language or privacy choice is not overwritten by a stale local snapshot.
    return throwIfError(await authorize(client.from('user_preferences').upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' }).select('language,workout_sharing,share_workout_notes').single()));
  },
  async saveProfile(profile, expectedUserId) {
    const client = requireSupabase();
    const { userId, authorize } = await captureSettingsIdentity(client, expectedUserId);
    const username = profile.username?.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{2,23}$/.test(username || '')) throw new Error('Use a 3–24 character username starting with a letter.');
    return throwIfError(await authorize(client.from('user_profiles').upsert({ user_id: userId, username }, { onConflict: 'user_id' }).select(profileFields).single()));
  },
};

export const identityApi = {
  async available(username) { return throwIfError(await requireSupabase().rpc('username_available', { p_username: username?.trim().toLowerCase() })); },
  async complete(username, expectedUserId) {
    const client = requireSupabase();
    const { authorize } = await captureSettingsIdentity(client, expectedUserId);
    return throwIfError(await authorize(client.rpc('complete_user_profile', { p_username: username?.trim().toLowerCase() || null })));
  },
};

// Storage and profile mutations share a captured identity, not the mutable auth
// client. A request started by A can never upload into B's folder after logout.
async function profilePhotoClient(expectedUserId) {
  const identity = await captureSettingsIdentity(requireSupabase(), expectedUserId);
  const client = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${identity.accessToken}` } },
  });
  return { client, userId: identity.userId, bucket: client.storage.from('profile-avatars') };
}
export const profilePhotoApi = {
  async signedUrl(profile, expectedUserId) {
    if (!profile?.avatar_path) return /^https:\/\//.test(profile?.avatar_url || '') ? profile.avatar_url : null;
    const { bucket } = await profilePhotoClient(expectedUserId);
    return throwIfError(await bucket.createSignedUrl(profile.avatar_path, 300))?.signedUrl || null;
  },
  async upload(blob, expectedUserId) {
    if (!(blob instanceof Blob) || !['image/webp','image/jpeg'].includes(blob.type) || !blob.size || blob.size > 1048576) throw new Error('Choose a compressed profile photo under 1 MB.');
    const { client, userId, bucket } = await profilePhotoClient(expectedUserId);
    const previous = throwIfError(await client.from('user_profiles').select(profileFields).eq('user_id', userId).single());
    const path = `${userId}/${crypto.randomUUID()}.${blob.type === 'image/webp' ? 'webp' : 'jpg'}`;
    throwIfError(await bucket.upload(path, blob, { contentType: blob.type, cacheControl: '300', upsert: false }));
    try { throwIfError(await client.rpc('set_profile_avatar', { p_path: path })); }
    catch (error) { await bucket.remove([path]); throw error; }
    avatarCache.invalidate(userId, previous);
    // New paths avoid stale CDN caches. Cleanup is best-effort after committing
    // the new reference; a cleanup failure never erases the saved replacement.
    if (previous.avatar_path) await bucket.remove([previous.avatar_path]);
    const next = throwIfError(await client.from('user_profiles').select(profileFields).eq('user_id', userId).single());
    void avatarCache.load(userId, next, profilePhotoApi.signedUrl).catch(() => null);
    return next;
  },
  async remove(expectedUserId) {
    const { client, userId, bucket } = await profilePhotoClient(expectedUserId);
    const previous = throwIfError(await client.from('user_profiles').select(profileFields).eq('user_id', userId).single());
    throwIfError(await client.rpc('set_profile_avatar', { p_path: null }));
    avatarCache.invalidate(userId, previous);
    if (previous.avatar_path) await bucket.remove([previous.avatar_path]);
    return throwIfError(await client.from('user_profiles').select(profileFields).eq('user_id', userId).single());
  },
};

// Undefined expectations preserve the legacy path; null uses SQL IS NULL.
function guardWorkoutMutation(query, options = {}, session = false) {
  if (options.expectedUpdatedAt !== undefined) {
    query = options.expectedUpdatedAt === null
      ? query.is('updated_at', null) : query.eq('updated_at', options.expectedUpdatedAt);
  }
  if (session && options.expectedEndedAt !== undefined) {
    query = options.expectedEndedAt === null
      ? query.is('ended_at', null) : query.eq('ended_at', options.expectedEndedAt);
  }
  return query;
}

function throwWorkoutMutationError(result, options = {}) {
  if (result.error?.code === 'PGRST116'
    && (options.expectedUpdatedAt !== undefined || options.expectedEndedAt !== undefined)) {
    throw new Error('This record changed since it was loaded. Refresh History and try again.');
  }
  return throwIfError(result);
}

export const workoutApi = {
  async page(cursor = null, size = 25, filter = {}) {
    const limit = Math.max(1, Math.min(25, Math.floor(Number(size) || 25)));
    let query = requireSupabase().from('workouts').select(workoutSelect)
      .order('performed_on', { ascending: false })
      .order('started_at', { ascending: false, nullsFirst: false })
      .order('id', { ascending: false }).limit(limit + 1);
    if (filter.from) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(filter.from)) throw new Error('Invalid history date.');
      query = query.gte('performed_on', filter.from);
    }
    if (filter.to) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(filter.to)) throw new Error('Invalid history date.');
      query = query.lte('performed_on', filter.to);
    }
    if (filter.templateId !== undefined) {
      if (filter.templateId === null) query = query.is('template_id', null);
      else {
        if (!/^[a-f0-9-]{36}$/i.test(filter.templateId)) throw new Error('Invalid workout template.');
        query = query.eq('template_id', filter.templateId);
      }
    }
    if (cursor) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(cursor.date) || !/^[a-f0-9-]{36}$/i.test(cursor.id)
        || (cursor.started !== null && !/^[\dT:.+Z-]+$/.test(cursor.started))) throw new Error('Invalid workout history cursor.');
      const same = `performed_on.eq.${cursor.date}`;
      const older = cursor.started === null
        ? `and(${same},started_at.is.null,id.lt.${cursor.id})`
        : `and(${same},started_at.lt.${cursor.started}),and(${same},started_at.eq.${cursor.started},id.lt.${cursor.id}),and(${same},started_at.is.null)`;
      query = query.or(`performed_on.lt.${cursor.date},${older}`);
    }
    const all = throwIfError(await query) || [];
    const rows = normalizeWorkouts(all.slice(0, limit));
    const last = all[Math.min(limit, all.length) - 1];
    return { rows, hasMore: all.length > limit, cursor: last ? { date: last.performed_on, started: last.started_at, id: last.id } : null };
  },

  async get(id) {
    const row = throwIfError(await requireSupabase().from('workouts').select(workoutSelect).eq('id', id).maybeSingle());
    return row ? normalizeWorkout(row) : null;
  },

  // Recent workouts containing one exercise, however old. Each row carries only its matching sets.
  async withExercise(exercise, { onOrBefore, excludeId } = {}) {
    let query = requireSupabase().from('workouts').select(workoutSelect.replace('workout_sets (', 'workout_sets!inner ('));
    const known = isAuthoredCustomExercise(exercise) ? null : resolveExercise(exercise);
    if (known) {
      const ids = canonicalExerciseId(RETIRED_CURL_ID) === known.id ? [known.id, RETIRED_CURL_ID] : [known.id];
      query = query.in('workout_sets.exercise_id', ids);
    } else {
      const name = String(exercise?.exercise || '').trim();
      if (!name) return [];
      query = query.is('workout_sets.exercise_id', null).ilike('workout_sets.exercise', name.replace(/[\\%_]/g, '\\$&'));
    }
    if (onOrBefore) query = query.lte('performed_on', onOrBefore);
    if (excludeId) query = query.neq('id', excludeId);
    return normalizeWorkouts(throwIfError(await query.order('performed_on', { ascending: false })
      .order('started_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }).limit(5)) || []);
  },

  async list(limit = 25) {
    const rows = throwIfError(
      await requireSupabase()
        .from('workouts')
        .select(workoutSelect)
        .order('performed_on', { ascending: false })
        .order('started_at', { ascending: false })
        .limit(limit),
    );

    return normalizeWorkouts(rows);
  },

  async create(payload) {
    const row = throwIfError(
      await requireSupabase()
        .from('workouts')
        .insert({
          name: payload.name,
          performed_on: payload.performed_on,
          started_at: payload.started_at || new Date().toISOString(),
          ended_at: payload.ended_at || null,
          template_id: payload.template_id || null,
          template_snapshot: Array.isArray(payload.template_snapshot) ? payload.template_snapshot : [],
          notes: payload.notes || null,
        })
        .select(workoutSelect)
        .single(),
    );

    return normalizeWorkout(row);
  },

  async update(id, patch, options = {}) {
    const row = throwWorkoutMutationError(
      await guardWorkoutMutation(requireSupabase().from('workouts').update(prepareWorkoutPayload(patch)).eq('id', id), options, true).select(workoutSelect).single(), options,
    );
    return normalizeWorkout(row);
  },

  async delete(id, options = {}) {
    let query = guardWorkoutMutation(requireSupabase().from('workouts').delete().eq('id', id), options, true);
    if (options.expectedUpdatedAt !== undefined || options.expectedEndedAt !== undefined) query = query.select('id').single();
    return throwWorkoutMutationError(await query, options);
  },
};

const workoutSetSelect = 'id, user_id, workout_id, exercise, exercise_id, set_number, is_warmup, weight, reps, rpe, performed_at, notes, created_at, updated_at';
const SET_SAVE_TIMEOUT_MS = 12000;

// The ID comes from the device, so a save whose response was lost can be
// repeated: the row is recognized instead of being written twice.
async function insertWorkoutSet(client, row) {
  let query = client.from('workout_sets').insert(row).select(workoutSetSelect);
  if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) query = query.abortSignal(AbortSignal.timeout(SET_SAVE_TIMEOUT_MS));
  return query.single();
}

async function resolveDuplicateSet(client, row, error) {
  const siblings = throwIfError(await client.from('workout_sets').select(workoutSetSelect).eq('workout_id', row.workout_id)) || [];
  const saved = siblings.find(set => set.id === row.id);
  if (saved) {
    const same = ['weight', 'reps', 'rpe', 'notes', 'is_warmup', 'exercise', 'exercise_id'].every(field =>
      ['weight', 'reps', 'rpe'].includes(field) ? normalizeNullableNumber(saved[field]) === normalizeNullableNumber(row[field]) : (saved[field] ?? null) === (row[field] ?? null));
    if (same) return saved;
    const { id, workout_id: _workout, set_number: _number, ...changes } = row;
    return throwIfError(await client.from('workout_sets').update(changes).eq('id', id).select(workoutSetSelect).single());
  }
  // Another device or an unseen set took this number. Take the next free one.
  const taken = siblings.filter(set => Boolean(set.is_warmup) === row.is_warmup
    && (set.exercise === row.exercise || exerciseIdentityKey(set) === exerciseIdentityKey(row))).map(set => Number(set.set_number));
  if (!taken.includes(row.set_number)) throw error;
  return throwIfError(await insertWorkoutSet(client, { ...row, set_number: Math.max(...taken) + 1 }));
}

export const workoutSetApi = {
  // Every set with its workout date, newest first, for progress and records.
  async history({ maxRows = 20000 } = {}) {
    const rows = [];
    while (rows.length < maxRows) {
      const page = throwIfError(await requireSupabase().from('workout_sets')
        .select('id, workout_id, exercise, exercise_id, set_number, is_warmup, weight, reps, performed_at, workouts!inner(performed_on, started_at)')
        .order('performed_at', { ascending: false }).order('id').range(rows.length, rows.length + 999)) || [];
      // Stop on an empty page, not a short one: the project may cap pages below 1,000.
      if (!page.length) return { rows, truncated: false };
      rows.push(...page.map(({ workouts, ...set }) => ({ ...set, performed_on: workouts.performed_on, started_at: workouts.started_at })));
    }
    return { rows, truncated: true };
  },
  async customExercises() {
    const rows = throwIfError(await requireSupabase().from('workout_sets').select('exercise').is('exercise_id', null)
      .order('performed_at', { ascending: false }).limit(1000)) || [];
    return [...new Map(rows.map(row => [exerciseIdentityKey({ exercise: row.exercise, exercise_id: null }), row.exercise])).values()];
  },
  async deleteExercise(workoutId, endedAt, sets) {
    return throwIfError(await requireSupabase().rpc('delete_historical_workout_exercise', {
      p_workout_id: workoutId, p_ended_at: endedAt,
      p_sets: sets.map(set => ({ id: set.id, updated_at: set.updated_at })),
    }));
  },
  async create(payload) {
    const client = requireSupabase();
    const row = {
      id: payload.id || crypto.randomUUID(),
      workout_id: payload.workout_id,
      exercise: payload.exercise,
      exercise_id: payload.exercise_id === undefined ? resolveExercise(payload.exercise)?.id || null : canonicalExerciseId(payload.exercise_id),
      set_number: Number(payload.set_number),
      is_warmup: Boolean(payload.is_warmup),
      weight: Number(payload.weight),
      reps: Number(payload.reps),
      rpe: normalizeNullableNumber(payload.rpe),
      performed_at: payload.performed_at,
      notes: payload.notes || null,
    };
    const result = await insertWorkoutSet(client, row);
    return result.error?.code === '23505' ? resolveDuplicateSet(client, row, result.error) : throwIfError(result);
  },

  async update(id, patch, options = {}) {
    return throwWorkoutMutationError(
      await guardWorkoutMutation(requireSupabase()
        .from('workout_sets')
        .update(prepareWorkoutSetPayload(patch))
        .eq('id', id), options)
        .select(workoutSetSelect)
        .single(), options,
    );
  },

  async delete(id, options = {}) {
    let query = guardWorkoutMutation(requireSupabase().from('workout_sets').delete().eq('id', id), options);
    if (options.expectedUpdatedAt !== undefined) query = query.select('id').single();
    return throwWorkoutMutationError(await query, options);
  },
};

// A draft baseline survives retries in the editor. Remember only the exact
// order states this draft attempted, so recovery cannot excuse another tab's
// unrelated reorder. Weak keys release the history when the editor closes.
const templateDraftOrders = new WeakMap();
const templateExerciseDetails = row => JSON.stringify([row.notes || '', row.target_sets ?? null, row.target_reps ?? null, Boolean(row.superset_with_next)]);
const templateOrderKey = rows => JSON.stringify(rows.map(row => [row.id, Number(row.exercise_order)]).sort((a, b) => a[0].localeCompare(b[0])));

export const workoutTemplateApi = {
  async saveDraft(id, { details, exercises, baseline }, expectedUserId) {
    const client = requireSupabase();
    const run = async query => {
      const { authorize } = await captureSettingsIdentity(client, expectedUserId);
      return throwIfError(await authorize(query));
    };
    const read = () => run(client.from('workout_templates').select(workoutTemplateSelect).eq('id', id).maybeSingle());
    const current = await read();
    if (!current) throw new Error('This template is unavailable.');
    const before = baseline.workout_template_exercises || [];
    const desiredIds = new Set(exercises.map(row => row.id || row.draft_id));
    const knownIds = new Set([...before.map(row => row.id), ...desiredIds]);
    const currentRows = current.workout_template_exercises || [];
    const attemptedOrders = templateDraftOrders.get(baseline) || new Set([templateOrderKey(before)]);
    if (!attemptedOrders.has(templateOrderKey(currentRows))) {
      throw new Error('Template exercises changed. Reopen Manage before retrying.');
    }
    templateDraftOrders.set(baseline, attemptedOrders);
    if (currentRows.some(row => !knownIds.has(row.id))
      || before.some(row => desiredIds.has(row.id) && !currentRows.some(saved => saved.id === row.id))) {
      throw new Error('Template exercises changed. Reopen Manage before retrying.');
    }
    for (const row of currentRows) {
      const original = before.find(saved => saved.id === row.id) || exercises.find(draft => (draft.id || draft.draft_id) === row.id);
      if (original && (exerciseIdentityKey(original) !== exerciseIdentityKey(row) || ![original, ...exercises.filter(draft => (draft.id || draft.draft_id) === row.id)].some(known => templateExerciseDetails(known) === templateExerciseDetails(row)))) {
        throw new Error('Template exercises changed. Reopen Manage before retrying.');
      }
    }
    const metadata = row => JSON.stringify({ name: row.name, notes: row.notes || '', color_key: row.color_key || 'slate', icon_key: row.icon_key || 'dumbbell' });
    if (metadata(current) !== metadata(baseline) && metadata(current) !== metadata(details)) {
      throw new Error('Template details changed. Reopen Manage before retrying.');
    }
    // Details first: a rejected name must leave every exercise untouched.
    if (metadata(current) !== metadata(details)) await run(client.from('workout_templates').update(prepareWorkoutTemplatePayload(details)).eq('id', id).select('id').single());
    // Stage above every current order before assigning final positions. Stable
    // draft IDs make a repeated save safe after a response is lost.
    const start = Math.max(0, ...currentRows.map(row => Number(row.exercise_order) || 0)) + exercises.length + 100;
    const rows = exercises.map((row, index) => ({ id: row.id || row.draft_id, template_id: id,
      exercise: row.exercise, exercise_id: row.exercise_id ?? null, notes: row.notes || null, exercise_order: start + index,
      target_sets: row.target_sets ?? null, target_reps: row.target_reps ?? null, superset_with_next: Boolean(row.superset_with_next) }));
    const listChanged = rows.length !== currentRows.length || rows.some((row, index) => !currentRows.some(saved => saved.id === row.id && Number(saved.exercise_order) === index + 1
      && exerciseIdentityKey(saved) === exerciseIdentityKey(row) && templateExerciseDetails(saved) === templateExerciseDetails(row)));
    if (listChanged) {
      const staged = new Map(currentRows.map(row => [row.id, row]));
      for (const row of rows) staged.set(row.id, row);
      attemptedOrders.add(templateOrderKey([...staged.values()]));
      if (rows.length) await run(client.from('workout_template_exercises').upsert(rows, { onConflict: 'id' }).select(workoutTemplateExerciseSelect));
      const removed = before.filter(row => !desiredIds.has(row.id)).map(row => row.id);
      for (const rowId of removed) staged.delete(rowId);
      attemptedOrders.add(templateOrderKey([...staged.values()]));
      if (removed.length) await run(client.from('workout_template_exercises').delete().eq('template_id', id).in('id', removed));
      attemptedOrders.add(templateOrderKey(rows.map((row, index) => ({ ...row, exercise_order: index + 1 }))));
      if (rows.length) await run(client.from('workout_template_exercises').upsert(rows.map((row, index) => ({ ...row, exercise_order: index + 1 })), { onConflict: 'id' }).select(workoutTemplateExerciseSelect));
    }
    const saved = await read();
    if (!saved) throw new Error('This template is unavailable.');
    return normalizeWorkoutTemplate(saved);
  },
  async list(limit = 50) {
    const rows = throwIfError(
      await requireSupabase()
        .from('workout_templates')
        .select(workoutTemplateSelect)
        .order('name', { ascending: true })
        .limit(limit),
    );

    return normalizeWorkoutTemplates(rows);
  },

  async create(payload, expectedUserId) {
    const client = requireSupabase();
    const { authorize } = await captureSettingsIdentity(client, expectedUserId);
    const row = throwIfError(
      await authorize(client
        .from('workout_templates')
        .insert({
          name: payload.name,
          notes: payload.notes || null,
          color_key: payload.color_key || 'slate',
          icon_key: payload.icon_key || 'dumbbell',
        })
        .select(workoutTemplateSelect)
        .single()),
    );

    return normalizeWorkoutTemplate(row);
  },

  async update(id, patch) {
    const row = throwIfError(
      await requireSupabase()
        .from('workout_templates')
        .update(prepareWorkoutTemplatePayload(patch))
        .eq('id', id)
        .select(workoutTemplateSelect)
        .single(),
    );
    return normalizeWorkoutTemplate(row);
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('workout_templates').delete().eq('id', id));
  },
};

export const workoutTemplateExerciseApi = {
  async create(payload, expectedUserId) {
    const client = requireSupabase();
    const { authorize } = await captureSettingsIdentity(client, expectedUserId);
    return throwIfError(
      await authorize(client
        .from('workout_template_exercises')
        .insert({
          template_id: payload.template_id,
          exercise: payload.exercise,
          exercise_id: payload.exercise_id === undefined ? resolveExercise(payload.exercise)?.id || null : canonicalExerciseId(payload.exercise_id),
          exercise_order: Number(payload.exercise_order),
          target_sets: payload.target_sets ?? null,
          target_reps: payload.target_reps ?? null,
          superset_with_next: Boolean(payload.superset_with_next),
          notes: payload.notes || null,
        })
        .select(workoutTemplateExerciseSelect)
        .single()),
    );
  },

  async update(id, patch) {
    return throwIfError(
      await requireSupabase()
        .from('workout_template_exercises')
        .update(prepareWorkoutTemplateExercisePayload(patch))
        .eq('id', id)
        .select(workoutTemplateExerciseSelect)
        .single(),
    );
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('workout_template_exercises').delete().eq('id', id));
  },

  async reorder(updates) {
    const client = requireSupabase();
    await Promise.all(
      updates.map(async (update) =>
        throwIfError(
          await client
            .from('workout_template_exercises')
            .update({ exercise_order: Number(update.exercise_order) + 10000 })
            .eq('id', update.id)
            .select(workoutTemplateExerciseSelect)
            .single(),
        ),
      ),
    );
    const rows = await Promise.all(
      updates.map(async (update) =>
        throwIfError(
          await client
            .from('workout_template_exercises')
            .update({ exercise_order: Number(update.exercise_order) })
            .eq('id', update.id)
            .select(workoutTemplateExerciseSelect)
            .single(),
        ),
      ),
    );
    return rows;
  },
};

export const healthLogApi = {
  async list(limit = 30) {
    return throwIfError(
      await requireSupabase()
        .from('health_logs')
        .select(healthLogSelect)
        .order('logged_on', { ascending: false })
        .limit(limit),
    );
  },

  async getByDate(loggedOn) {
    return throwIfError(
      await requireSupabase()
        .from('health_logs')
        .select(healthLogSelect)
        .eq('logged_on', loggedOn)
        .maybeSingle(),
    );
  },

  async create(payload) {
    const client = requireSupabase();
    const row = throwIfError(
      await client
        .from('health_logs')
        .insert(prepareHealthLogPayload(payload))
        .select(healthLogSelect)
        .single(),
    );
    await recalculateHealthSleepAfterChange(client, row.logged_on, Object.keys(payload));
    return throwIfError(await client.from('health_logs').select(healthLogSelect).eq('id', row.id).single());
  },

  async update(id, patch) {
    const client = requireSupabase();
    const row = throwIfError(
      await client
        .from('health_logs')
        .update(prepareHealthLogPayload(patch))
        .eq('id', id)
        .select(healthLogSelect)
        .single(),
    );
    await recalculateHealthSleepAfterChange(client, row.logged_on, Object.keys(patch));
    return throwIfError(await client.from('health_logs').select(healthLogSelect).eq('id', row.id).single());
  },
};

export const expenseApi = {
  async list(limit = 100) {
    return throwIfError(
      await requireSupabase()
        .from('expenses')
        .select(expenseSelect)
        .order('spent_on', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit),
    );
  },

  async listByDateRange(startDate, endDate, limit = 500) {
    return throwIfError(
      await requireSupabase()
        .from('expenses')
        .select(expenseSelect)
        .gte('spent_on', startDate)
        .lt('spent_on', endDate)
        .order('spent_on', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit),
    );
  },

  async create(payload) {
    return createOnce('expenses', prepareExpensePayload(payload), expenseSelect);
  },

  async update(id, patch) {
    return throwIfError(
      await requireSupabase()
        .from('expenses')
        .update(prepareExpensePayload(patch))
        .eq('id', id)
        .select(expenseSelect)
        .single(),
    );
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('expenses').delete().eq('id', id));
  },
};

export const calendarEventApi = {
  async list(limit = 500) {
    return throwIfError(
      await requireSupabase()
        .from('calendar_events')
        .select(calendarEventSelect)
        .order('event_date', { ascending: true })
        .order('start_time', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(limit),
    );
  },

  async listByRange(startDate, endDate, limit = 1000) {
    return throwIfError(
      await requireSupabase()
        .from('calendar_events')
        .select(calendarEventSelect)
        .gte('event_date', startDate)
        .lt('event_date', endDate)
        .order('event_date', { ascending: true })
        .order('start_time', { ascending: true })
        .order('created_at', { ascending: true })
        .limit(limit),
    );
  },

  async create(payload) {
    return createOnce('calendar_events', prepareCalendarEventPayload(payload), calendarEventSelect);
  },

  async update(id, patch) {
    return throwIfError(
      await requireSupabase()
        .from('calendar_events')
        .update(prepareCalendarEventPayload(patch))
        .eq('id', id)
        .select(calendarEventSelect)
        .single(),
    );
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('calendar_events').delete().eq('id', id));
  },
};

export const calendarSeriesApi = {
  async repeat(eventId, frequency, until) {
    return throwIfError(await requireSupabase().rpc('repeat_calendar_event', { p_event: eventId, p_frequency: frequency, p_until: until || null }));
  },
  async update(eventId, event) {
    return throwIfError(await requireSupabase().rpc('update_calendar_series', { p_event: eventId, p_title: event.title, p_start: event.start_time,
      p_end: event.end_time, p_category: event.category, p_location: event.location, p_notes: event.notes }));
  },
  async end(eventId) {
    return throwIfError(await requireSupabase().rpc('end_calendar_series', { p_event: eventId }));
  },
  async extend() {
    return throwIfError(await requireSupabase().rpc('extend_calendar_series'));
  },
};

export const personalSettingsApi = {
  async read() {
    return throwIfError(await requireSupabase().from('personal_settings').select('monthly_budget,habits').maybeSingle()) || { monthly_budget: null, habits: null };
  },
  async save(userId, patch) {
    const row = Object.fromEntries(['monthly_budget', 'habits'].filter(key => key in patch).map(key => [key, patch[key]]));
    return throwIfError(await requireSupabase().from('personal_settings').upsert({ user_id: userId, ...row }, { onConflict: 'user_id' }).select('monthly_budget,habits').single());
  },
};

// Looks past what the app has loaded. Rows stay scoped to their owner by the database.
export const searchApi = {
  async find(text, limit = 8) {
    const pattern = `%${text.replace(/[\\%_]/g, match => `\\${match}`)}%`;
    const client = requireSupabase();
    const [events, memos, expenses] = await Promise.all([
      client.from('calendar_events').select(calendarEventSelect).ilike('title', pattern).order('event_date', { ascending: false }).limit(limit),
      client.from('memos').select(memoSelect).ilike('title', pattern).order('created_at', { ascending: false }).limit(limit),
      client.from('expenses').select(expenseSelect).ilike('vendor', pattern).order('spent_on', { ascending: false }).limit(limit),
    ]);
    return { events: throwIfError(events), memos: throwIfError(memos), expenses: throwIfError(expenses) };
  },
};

export const memoApi = {
  async list(limit = 250) {
    return throwIfError(
      await requireSupabase()
        .from('memos')
        .select(memoSelect)
        .order('status', { ascending: true })
        .order('memo_date', { ascending: true, nullsFirst: false })
        .order('memo_time', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: false })
        .limit(limit),
    );
  },

  async create(payload) {
    return createOnce('memos', prepareMemoPayload(payload), memoSelect);
  },

  async update(id, patch) {
    return throwIfError(
      await requireSupabase()
        .from('memos')
        .update(prepareMemoPayload(patch))
        .eq('id', id)
        .select(memoSelect)
        .single(),
    );
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('memos').delete().eq('id', id));
  },
};

export const projectApi = {
  async list(limit = 100) {
    const rows = throwIfError(
      await requireSupabase()
        .from('projects')
        .select(projectSelect)
        .order('status', { ascending: true })
        .order('created_at', { ascending: false })
        .limit(limit),
    );

    return normalizeProjects(rows);
  },

  async create(payload) {
    const row = throwIfError(
      await requireSupabase()
        .from('projects')
        .insert(prepareProjectPayload(payload))
        .select(projectSelect)
        .single(),
    );

    return normalizeProject(row);
  },

  async update(id, patch) {
    const row = throwIfError(
      await requireSupabase()
        .from('projects')
        .update(prepareProjectPayload(patch))
        .eq('id', id)
        .select(projectSelect)
        .single(),
    );
    return normalizeProject(row);
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('projects').delete().eq('id', id));
  },
};

export const projectSessionApi = {
  async list(limit = 500) {
    const rows = throwIfError(
      await requireSupabase()
        .from('project_sessions')
        .select(projectSessionSelect)
        .order('started_at', { ascending: false })
        .limit(limit),
    );

    return normalizeProjectSessions(rows);
  },

  async create(payload) {
    const row = throwIfError(
      await requireSupabase()
        .from('project_sessions')
        .insert(prepareProjectSessionPayload(payload))
        .select(projectSessionSelect)
        .single(),
    );

    return normalizeProjectSession(row);
  },

  async update(id, patch) {
    const row = throwIfError(
      await requireSupabase()
        .from('project_sessions')
        .update(prepareProjectSessionPayload(patch))
        .eq('id', id)
        .select(projectSessionSelect)
        .single(),
    );

    return normalizeProjectSession(row);
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('project_sessions').delete().eq('id', id));
  },
};

export const projectMoneyEntryApi = {
  async list(limit = 500) {
    const rows = throwIfError(
      await requireSupabase()
        .from('project_money_entries')
        .select(projectMoneyEntrySelect)
        .order('entry_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(limit),
    );

    return normalizeProjectMoneyEntries(rows);
  },

  async create(payload) {
    const row = throwIfError(
      await requireSupabase()
        .from('project_money_entries')
        .insert(prepareProjectMoneyEntryPayload(payload))
        .select(projectMoneyEntrySelect)
        .single(),
    );

    return normalizeProjectMoneyEntry(row);
  },

  async update(id, patch) {
    const row = throwIfError(
      await requireSupabase()
        .from('project_money_entries')
        .update(prepareProjectMoneyEntryPayload(patch))
        .eq('id', id)
        .select(projectMoneyEntrySelect)
        .single(),
    );

    return normalizeProjectMoneyEntry(row);
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('project_money_entries').delete().eq('id', id));
  },
};

export const dailyReviewApi = {
  async list(limit = 30) {
    return throwIfError(
      await requireSupabase()
        .from('daily_reviews')
        .select(dailyReviewSelect)
        .order('review_on', { ascending: false })
        .limit(limit),
    );
  },

  async getByDate(reviewOn) {
    return throwIfError(
      await requireSupabase()
        .from('daily_reviews')
        .select(dailyReviewSelect)
        .eq('review_on', reviewOn)
        .maybeSingle(),
    );
  },

  async create(payload) {
    return throwIfError(
      await requireSupabase()
        .from('daily_reviews')
        .insert(prepareDailyReviewPayload(payload))
        .select(dailyReviewSelect)
        .single(),
    );
  },

  async update(id, patch) {
    return throwIfError(
      await requireSupabase()
        .from('daily_reviews')
        .update(prepareDailyReviewPayload(patch))
        .eq('id', id)
        .select(dailyReviewSelect)
        .single(),
    );
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('daily_reviews').delete().eq('id', id));
  },
};

export const aiActionLogApi = {
  async list(limit = 10) {
    const { data, error } = await requireSupabase().auth.getSession();
    if (error) throw error;
    const token = data.session?.access_token;
    if (!token) throw new Error('Sign in before loading AI action history.');

    const response = await fetch(`/api/ai/actions?limit=${encodeURIComponent(limit)}`, {
      headers: {
        authorization: `Bearer ${token}`,
      },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      throw new Error(payload?.error || 'Failed to load AI action history.');
    }
    return payload.data?.logs ?? [];
  },
};

export const companionAppApi = {
  context: (signal) => fetchCompanionApp('/api/ai/actions?view=companion_context', { signal }),
  watch: (projectId, signal) => fetchCompanionApp(`/api/ai/actions?view=project_watch&project_id=${encodeURIComponent(projectId)}`, { signal }),
  permissions: (signal) => fetchCompanionApp('/api/ai/actions?view=companion_permissions', { signal }),
  setWatch: (projectId, operation, watchId) => fetchCompanionApp('/api/ai/actions', {
    method: 'POST', body: JSON.stringify({ action: 'project_watch', project_id: projectId, operation, ...(watchId ? { watch_id: watchId } : {}) }),
  }),
  setPermission: (permission, enabled, requestId) => fetchCompanionApp('/api/ai/actions', {
    method: 'POST', body: JSON.stringify({ action: 'companion_permission', permission, enabled, request_id: requestId }),
  }),
};

async function fetchCompanionApp(url, options = {}) {
  const { data, error } = await requireSupabase().auth.getSession();
  if (error) throw error;
  if (!data.session?.access_token) throw new Error('Sign in before using Companion controls.');
  const response = await fetch(url, { ...options, headers: {
    authorization: `Bearer ${data.session.access_token}`,
    ...(options.body ? { 'content-type': 'application/json' } : {}),
  } });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) throw new Error(payload?.error || 'Companion is unavailable. Try again.');
  return payload.data;
}

export const aiChatThreadApi = {
  async list(limit = 50) {
    return throwIfError(
      await requireSupabase()
        .from('ai_chat_threads')
        .select(aiChatThreadSelect)
        .order('updated_at', { ascending: false })
        .limit(limit),
    );
  },

  async create(payload = {}) {
    return throwIfError(
      await requireSupabase()
        .from('ai_chat_threads')
        .insert({
          title: payload.title?.trim() || 'New Chat',
          status: payload.status || 'active',
          metadata: payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {},
        })
        .select(aiChatThreadSelect)
        .single(),
    );
  },

  async update(id, patch) {
    return throwIfError(
      await requireSupabase()
        .from('ai_chat_threads')
        .update(prepareAiChatThreadPayload(patch))
        .eq('id', id)
        .select(aiChatThreadSelect)
        .single(),
    );
  },

  async archive(id) {
    return this.update(id, { status: 'archived' });
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('ai_chat_threads').delete().eq('id', id));
  },
};

export const aiChatMessageApi = {
  async list(threadId, { limit = 200 } = {}) {
    return throwIfError(
      await requireSupabase()
        .from('ai_chat_messages')
        .select(aiChatMessageSelect)
        .eq('thread_id', threadId)
        .order('created_at', { ascending: true })
        .limit(limit),
    );
  },

  async create(payload) {
    return throwIfError(
      await requireSupabase()
        .from('ai_chat_messages')
        .insert(prepareAiChatMessagePayload(payload))
        .select(aiChatMessageSelect)
        .single(),
    );
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('ai_chat_messages').delete().eq('id', id));
  },
};

export const aiMemoryApi = {
  async list({ status = 'active', limit = 100 } = {}) {
    let query = requireSupabase()
      .from('ai_memories')
      .select(aiMemorySelect)
      .order('importance', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(limit);
    if (status) query = query.eq('status', status);
    return throwIfError(await query);
  },

  async create(payload) {
    return throwIfError(
      await requireSupabase()
        .from('ai_memories')
        .insert(prepareAiMemoryPayload(payload))
        .select(aiMemorySelect)
        .single(),
    );
  },

  async update(id, patch) {
    return throwIfError(
      await requireSupabase()
        .from('ai_memories')
        .update(prepareAiMemoryPayload(patch))
        .eq('id', id)
        .select(aiMemorySelect)
        .single(),
    );
  },

  async archive(id) {
    return this.update(id, { status: 'archived' });
  },

  async delete(id) {
    return throwIfError(await requireSupabase().from('ai_memories').delete().eq('id', id));
  },
};

export const aiInsightApi = {
  async list({ status = 'active', limit = 30 } = {}) {
    let query = requireSupabase()
      .from('ai_insights')
      .select(aiInsightSelect)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (status) query = query.eq('status', status);
    return throwIfError(await query);
  },

  async archive(id) {
    return throwIfError(
      await requireSupabase()
        .from('ai_insights')
        .update({ status: 'archived' })
        .eq('id', id)
        .select(aiInsightSelect)
        .single(),
    );
  },
};

export const aiReportApi = {
  async list({ limit = 20, type = '', status = 'active' } = {}) {
    const params = new URLSearchParams();
    params.set('limit', String(limit));
    if (type) params.set('type', type);
    if (status) params.set('status', status);
    const payload = await fetchAiReports(`/api/ai/reports?${params.toString()}`);
    return payload.documents ?? [];
  },

  async create(payload) {
    const result = await fetchAiReports('/api/ai/reports', {
      method: 'POST',
      body: JSON.stringify({
        action: 'create',
        ...prepareAiReportPayload(payload),
      }),
    });
    return result.document;
  },

  async archive(id) {
    const result = await fetchAiReports('/api/ai/reports', {
      method: 'POST',
      body: JSON.stringify({ action: 'archive', id }),
    });
    return result.document;
  },

  async saveMessage(payload) {
    const result = await fetchAiReports('/api/ai/reports', {
      method: 'POST',
      body: JSON.stringify({
        action: 'save_message',
        ...prepareAiReportPayload(payload),
      }),
    });
    return result.document;
  },

  async reembed(payload = {}) {
    const result = await fetchAiReports('/api/ai/reports', {
      method: 'POST',
      body: JSON.stringify({
        action: 'reembed',
        limit: payload.limit ?? 25,
        statuses: payload.statuses,
        includeWrongModel: payload.includeWrongModel ?? true,
      }),
    });
    return result.result;
  },
};

export const lifeosApi = {
  workouts: workoutApi,
  workoutSets: workoutSetApi,
  workoutTemplates: workoutTemplateApi,
  workoutTemplateExercises: workoutTemplateExerciseApi,
  healthLogs: healthLogApi,
  expenses: expenseApi,
  calendarEvents: calendarEventApi,
  memos: memoApi,
  projects: projectApi,
  projectSessions: projectSessionApi,
  projectMoneyEntries: projectMoneyEntryApi,
  dailyReviews: dailyReviewApi,
  aiActionLogs: aiActionLogApi,
  aiChatThreads: aiChatThreadApi,
  aiChatMessages: aiChatMessageApi,
  aiMemories: aiMemoryApi,
  aiInsights: aiInsightApi,
  aiReports: aiReportApi,
  chatMessages: {
    list: async () => throwIfError(await requireSupabase().from('chat_messages').select('*').order('created_at', { ascending: true })),
    create: async (payload) => throwIfError(await requireSupabase().from('chat_messages').insert(payload).select('*').single()),
    update: async (id, patch) => throwIfError(await requireSupabase().from('chat_messages').update(patch).eq('id', id).select('*').single()),
    delete: async (id) => throwIfError(await requireSupabase().from('chat_messages').delete().eq('id', id)),
  },
};

function prepareHealthLogPayload(payload) {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  );
}

async function fetchAiReports(url, options = {}) {
  const { data, error } = await requireSupabase().auth.getSession();
  if (error) throw error;
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in before using Brain Vault.');

  const response = await fetch(url, {
    ...options,
    headers: {
      authorization: `Bearer ${token}`,
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.ok) {
    throw new Error(payload?.error || 'Brain Vault request failed.');
  }
  return payload.data ?? {};
}

function prepareAiReportPayload(payload = {}) {
  return {
    ...(payload.source_message_id || payload.sourceMessageId ? { source_message_id: payload.source_message_id ?? payload.sourceMessageId } : {}),
    ...(payload.content_md || payload.contentMd ? { content_md: payload.content_md ?? payload.contentMd } : {}),
    ...(payload.title !== undefined ? { title: payload.title } : {}),
    ...(payload.document_type || payload.documentType ? { document_type: payload.document_type ?? payload.documentType } : {}),
    ...(payload.source_type || payload.sourceType ? { source_type: payload.source_type ?? payload.sourceType } : {}),
    ...(payload.source_ref || payload.sourceRef ? { source_ref: payload.source_ref ?? payload.sourceRef } : {}),
    ...(payload.summary !== undefined ? { summary: payload.summary } : {}),
    ...(payload.tags !== undefined ? { tags: payload.tags } : {}),
    ...(payload.entities !== undefined ? { entities: payload.entities } : {}),
    ...(payload.metadata !== undefined ? { metadata: payload.metadata } : {}),
  };
}

async function recalculateHealthSleepAfterChange(client, loggedOn, changedFields) {
  const changed = new Set(changedFields);
  if (changed.has('wake_time')) await recalculateHealthSleepForDate(client, loggedOn);
  if (changed.has('sleep_start')) await recalculateHealthSleepForDate(client, addDays(loggedOn, 1));
}

async function recalculateHealthSleepForDate(client, loggedOn) {
  const previousDate = addDays(loggedOn, -1);
  const [previousResult, currentResult] = await Promise.all([
    client.from('health_logs').select('sleep_start').eq('logged_on', previousDate).maybeSingle(),
    client.from('health_logs').select('id, wake_time').eq('logged_on', loggedOn).maybeSingle(),
  ]);
  if (previousResult.error) throw previousResult.error;
  if (currentResult.error) throw currentResult.error;
  if (!currentResult.data) return null;

  const sleepHours = calculateSleepHoursFromTimes(previousResult.data?.sleep_start, currentResult.data.wake_time);
  return throwIfError(
    await client
      .from('health_logs')
      .update({ sleep_hours: sleepHours })
      .eq('id', currentResult.data.id)
      .select(healthLogSelect)
      .single(),
  );
}

// The row's ID is chosen on the device, so an unanswered save can be sent again safely.
async function createOnce(table, row, select) {
  const { data, error } = await requireSupabase().from(table).insert(row).select(select).single();
  if (!error) return data;
  if (error.code === '23505' && row.id) {
    const saved = throwIfError(await requireSupabase().from(table).select(select).eq('id', row.id).maybeSingle());
    if (saved) return saved;
  }
  throw error;
}

function prepareExpensePayload(payload) {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  );
}

function prepareWorkoutSetPayload(payload) {
  return Object.fromEntries(
    Object.entries({
      ...payload,
      ...(payload.exercise !== undefined && payload.exercise_id === undefined ? { exercise_id: resolveExercise(payload.exercise)?.id || null } : {}),
      ...(payload.exercise_id ? { exercise_id: canonicalExerciseId(payload.exercise_id) } : {}),
      is_warmup: payload.is_warmup === undefined ? undefined : Boolean(payload.is_warmup),
      rpe: payload.rpe === undefined ? undefined : normalizeNullableNumber(payload.rpe),
    }).filter(([, value]) => value !== undefined),
  );
}

function prepareWorkoutPayload(payload) {
  return Object.fromEntries(
    Object.entries({
      ...payload,
      template_id: payload.template_id === undefined ? undefined : payload.template_id || null,
      template_snapshot: payload.template_snapshot === undefined
        ? undefined
        : Array.isArray(payload.template_snapshot) ? payload.template_snapshot : [],
    }).filter(([, value]) => value !== undefined),
  );
}

function prepareWorkoutTemplatePayload(payload) {
  return Object.fromEntries(
    Object.entries({
      ...payload,
      name: payload.name === undefined ? undefined : payload.name?.trim(),
      notes: payload.notes === undefined ? undefined : payload.notes?.trim() || null,
    }).filter(([, value]) => value !== undefined),
  );
}

function prepareWorkoutTemplateExercisePayload(payload) {
  return Object.fromEntries(
    Object.entries({
      ...payload,
      ...(payload.exercise !== undefined && payload.exercise_id === undefined ? { exercise_id: resolveExercise(payload.exercise)?.id || null } : {}),
      ...(payload.exercise_id ? { exercise_id: canonicalExerciseId(payload.exercise_id) } : {}),
      exercise: payload.exercise === undefined ? undefined : payload.exercise?.trim(),
      exercise_order: payload.exercise_order === undefined ? undefined : Number(payload.exercise_order),
      notes: payload.notes === undefined ? undefined : payload.notes?.trim() || null,
    }).filter(([, value]) => value !== undefined),
  );
}

function prepareCalendarEventPayload(payload) {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  );
}

function prepareMemoPayload(payload) {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  );
}

function prepareProjectPayload(payload) {
  return Object.fromEntries(
    Object.entries({
      ...payload,
      name: payload.name === undefined ? undefined : payload.name?.trim(),
      goal_label: payload.goal_label === undefined ? undefined : payload.goal_label?.trim() || null,
      unit_label: payload.unit_label === undefined ? undefined : payload.unit_label?.trim() || null,
      target_value: payload.target_value === undefined ? undefined : Number(payload.target_value),
      current_value: payload.current_value === undefined ? undefined : Number(payload.current_value),
      overall_cost: payload.overall_cost === undefined ? undefined : Number(payload.overall_cost),
      notes: payload.notes === undefined ? undefined : payload.notes?.trim() || null,
    }).filter(([, value]) => value !== undefined),
  );
}

function prepareProjectSessionPayload(payload) {
  return Object.fromEntries(
    Object.entries({
      ...payload,
      duration_minutes: payload.duration_minutes === undefined || payload.duration_minutes === null ? payload.duration_minutes : Number(payload.duration_minutes),
      progress_delta: payload.progress_delta === undefined ? undefined : Number(payload.progress_delta),
      target_output: payload.target_output === undefined ? undefined : payload.target_output?.trim() || null,
      proof_of_work: payload.proof_of_work === undefined ? undefined : payload.proof_of_work?.trim() || null,
    }).filter(([, value]) => value !== undefined),
  );
}

function prepareProjectMoneyEntryPayload(payload) {
  return Object.fromEntries(
    Object.entries({
      ...payload,
      type: payload.type === undefined ? undefined : payload.type,
      amount: payload.amount === undefined ? undefined : Number(payload.amount),
      description: payload.description === undefined ? undefined : payload.description?.trim() || null,
    }).filter(([, value]) => value !== undefined),
  );
}

function prepareDailyReviewPayload(payload) {
  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  );
}

function prepareAiChatThreadPayload(payload) {
  return Object.fromEntries(
    Object.entries({
      ...payload,
      title: payload.title === undefined ? undefined : payload.title?.trim() || 'New Chat',
      status: payload.status === undefined ? undefined : payload.status,
      metadata: payload.metadata === undefined ? undefined : payload.metadata,
    }).filter(([, value]) => value !== undefined),
  );
}

function prepareAiChatMessagePayload(payload) {
  return Object.fromEntries(
    Object.entries({
      ...payload,
      content: payload.content?.trim(),
      metadata: payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {},
    }).filter(([, value]) => value !== undefined),
  );
}

function prepareAiMemoryPayload(payload) {
  return Object.fromEntries(
    Object.entries({
      ...payload,
      category: payload.category === undefined ? undefined : payload.category?.trim(),
      title: payload.title === undefined ? undefined : payload.title?.trim(),
      content: payload.content === undefined ? undefined : payload.content?.trim(),
      confidence: payload.confidence === undefined ? undefined : Number(payload.confidence),
      importance: payload.importance === undefined ? undefined : Number(payload.importance),
      metadata: payload.metadata === undefined ? undefined : payload.metadata,
    }).filter(([, value]) => value !== undefined),
  );
}

function normalizeWorkouts(rows = []) {
  return rows.map(normalizeWorkout);
}

function normalizeWorkout(row) {
  return {
    ...row,
    template_snapshot: Array.isArray(row.template_snapshot) ? row.template_snapshot : [],
    workout_sets: [...(row.workout_sets ?? [])]
      .map((set) => ({
        ...set,
        is_warmup: Boolean(set.is_warmup),
        rpe: set.rpe === null || set.rpe === undefined ? null : Number(set.rpe),
      }))
      .sort(compareWorkoutSetOrder),
  };
}

function normalizeNullableNumber(value) {
  if (value === null || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function compareWorkoutSetOrder(a, b) {
  const aTime = new Date(a.performed_at ?? a.created_at ?? 0).getTime();
  const bTime = new Date(b.performed_at ?? b.created_at ?? 0).getTime();
  if (aTime !== bTime) return aTime - bTime;
  if (Boolean(a.is_warmup) !== Boolean(b.is_warmup)) return Boolean(a.is_warmup) ? -1 : 1;
  if (Number(a.set_number) !== Number(b.set_number)) return Number(a.set_number) - Number(b.set_number);
  return String(a.id).localeCompare(String(b.id));
}

function normalizeWorkoutTemplates(rows = []) {
  return rows.map(normalizeWorkoutTemplate).sort(compareWorkoutTemplates);
}

function normalizeWorkoutTemplate(row) {
  return {
    ...row,
    workout_template_exercises: [...(row.workout_template_exercises ?? [])].sort(compareWorkoutTemplateExerciseOrder),
  };
}

function compareWorkoutTemplates(a, b) {
  return String(a.name ?? '').localeCompare(String(b.name ?? ''));
}

function compareWorkoutTemplateExerciseOrder(a, b) {
  if (Number(a.exercise_order) !== Number(b.exercise_order)) return Number(a.exercise_order) - Number(b.exercise_order);
  return String(a.id).localeCompare(String(b.id));
}

function normalizeProjects(rows = []) {
  return rows.map(normalizeProject);
}

function normalizeProject(row) {
  return {
    ...row,
    target_value: Number(row.target_value ?? 0),
    current_value: Number(row.current_value ?? 0),
    overall_cost: Number(row.overall_cost ?? 0),
    project_sessions: normalizeProjectSessions(row.project_sessions ?? []),
  };
}

function normalizeProjectSessions(rows = []) {
  return rows.map(normalizeProjectSession).sort(compareProjectSessions);
}

function normalizeProjectSession(row) {
  return {
    ...row,
    duration_minutes: row.duration_minutes === null || row.duration_minutes === undefined ? null : Number(row.duration_minutes),
    progress_delta: Number(row.progress_delta ?? 0),
  };
}

function compareProjectSessions(a, b) {
  return new Date(b.started_at ?? b.created_at ?? 0) - new Date(a.started_at ?? a.created_at ?? 0);
}

function normalizeProjectMoneyEntries(rows = []) {
  return rows.map(normalizeProjectMoneyEntry).sort(compareProjectMoneyEntries);
}

function normalizeProjectMoneyEntry(row) {
  return {
    ...row,
    amount: Number(row.amount ?? 0),
  };
}

function compareProjectMoneyEntries(a, b) {
  if ((a.entry_date || '') !== (b.entry_date || '')) return String(b.entry_date || '').localeCompare(String(a.entry_date || ''));
  return new Date(b.created_at ?? 0) - new Date(a.created_at ?? 0);
}
