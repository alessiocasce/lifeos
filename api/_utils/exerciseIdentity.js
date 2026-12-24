import { exerciseCatalogData } from './exerciseCatalogData.js';
import { createExerciseResolver } from '../../src/utils/exerciseResolver.js';

export const { resolveExercise, exerciseIdentityKey } = createExerciseResolver(exerciseCatalogData);
