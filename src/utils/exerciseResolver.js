// Pure exercise identity rules, shared by the app and the serverless API.
export const normalizeExerciseText = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/\s+/g,' ');

// Retired picker ID is retained in the catalog, but belongs to the confirmed EZ history.
export const RETIRED_CURL_ID = '860c2371-8592-5ad9-aa43-805984020e52';
const CONFIRMED_CURL_ID = 'a2bc1c95-14c7-558d-a56b-0973cc4793dd';
export const canonicalExerciseId = id => id === RETIRED_CURL_ID ? CONFIRMED_CURL_ID : id;
const confirmedCurlNames = new Set(['barbell curl', 'ez-bar curl', 'ez bar curl', 'curl con bilanciere', 'curl con bilanciere ez']);
export const isAuthoredCustomExercise = value => Boolean(value && typeof value === 'object' && value.exercise_id === null
  && !confirmedCurlNames.has(normalizeExerciseText(value.exercise)));

export function createExerciseResolver(catalog) {
  const byId = new Map(catalog.map(e => [e.id,e]));
  const aliases = new Map();
  const activeNames = new Map();
  for (const exercise of catalog) {
    if (canonicalExerciseId(exercise.id) !== exercise.id) continue;
    if (exercise.active) for (const label of [exercise.name_en,exercise.name_it]) {
      const key=normalizeExerciseText(label);
      const matches=activeNames.get(key) || new Set(); matches.add(exercise.id); activeNames.set(key,matches);
    }
    for (const label of [exercise.name_en,exercise.name_it,...exercise.aliases]) {
      const key=normalizeExerciseText(label);
      const matches=aliases.get(key) || new Set(); matches.add(exercise.id); aliases.set(key,matches);
    }
  }
  function resolveExercise(value) {
    if (value?.exercise_id) return byId.get(canonicalExerciseId(value.exercise_id)) || null;
    if (isAuthoredCustomExercise(value)) return null;
    const key=normalizeExerciseText(typeof value==='object' ? value?.exercise : value);
    const exact=activeNames.get(key);
    if (exact?.size===1) return byId.get([...exact][0]);
    const matches=aliases.get(key);
    return matches?.size===1 ? byId.get([...matches][0]) : null;
  }
  function exerciseIdentityKey(value) {
    if (value?.exercise_id) return `catalog:${canonicalExerciseId(value.exercise_id)}`;
    const text=typeof value==='object' ? value?.exercise : value;
    if (isAuthoredCustomExercise(value)) return `legacy:${normalizeExerciseText(text)}`;
    const exercise=resolveExercise(text);
    return exercise ? `catalog:${exercise.id}` : `legacy:${normalizeExerciseText(text)}`;
  }
  return { byId, resolveExercise, exerciseIdentityKey };
}
