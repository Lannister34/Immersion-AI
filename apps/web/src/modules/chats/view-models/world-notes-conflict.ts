import { ApiError } from '../../../shared/api/client';

export function isWorldNotesConflict(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'world_notes_conflict';
}
