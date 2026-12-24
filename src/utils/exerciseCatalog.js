import catalog from '../data/exerciseCatalog.json' with { type: 'json' };
import { getLanguage } from '../i18n/index.js';
import { canonicalExerciseId, createExerciseResolver, isAuthoredCustomExercise, normalizeExerciseText } from './exerciseResolver.js';
export { canonicalExerciseId, normalizeExerciseText } from './exerciseResolver.js';
export const exerciseCatalog = catalog;
const resolver = createExerciseResolver(catalog);
export const { resolveExercise, exerciseIdentityKey } = resolver;
export const getCatalogExercise = id => resolver.byId.get(canonicalExerciseId(id)) || null;
export function exerciseLabel(value, language=getLanguage()) {
  if (isAuthoredCustomExercise(value)) return value.exercise || '';
  const exercise = resolveExercise(value);
  return exercise?.[language==='it' ? 'name_it' : 'name_en'] || (typeof value==='string' ? value : value?.exercise) || '';
}
const matchesWords = (text, words) => { const haystack = normalizeExerciseText(text); return words.every(word => haystack.includes(word)); };
const wordsOf = query => normalizeExerciseText(query).split(' ').filter(Boolean);
export function searchExercises(query='', category='', limit=30) {
  const words=wordsOf(query);
  const found=catalog.filter(e => e.active && (!category || e.category===category) && matchesWords([e.name_en,e.name_it,...e.aliases].join(' '),words));
  // A complete name comes first: "deadlift" must not start with Romanian Deadlift.
  const exact=words.length ? found.indexOf(resolveExercise(query)) : -1;
  if (exact>0) found.unshift(...found.splice(exact,1));
  return found.slice(0,limit);
}
export function searchCustomExercises(names=[], query='') {
  const words=wordsOf(query);
  return names.filter(name => matchesWords(name,words));
}
