import { isApiProblem } from '../../../shared/api/api-error';

export function isWorldNotesConflict(error: unknown): boolean {
  return isApiProblem(error, 'world_notes_conflict');
}
