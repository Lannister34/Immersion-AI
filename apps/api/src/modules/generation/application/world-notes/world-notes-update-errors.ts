import { ProviderGenerationError } from '../generation-errors.js';
import { WORLD_NOTES_SIZE_CAP } from './world-notes-sections.js';

export function worldNotesEmptyAnswerError(): ProviderGenerationError {
  return new ProviderGenerationError('Модель вернула пустые заметки.');
}

export function worldNotesNotEditsError(): ProviderGenerationError {
  return new ProviderGenerationError('Модель ответила не правками заметок — старые оставлены без изменений.');
}

export function worldNotesWipedError(): ProviderGenerationError {
  return new ProviderGenerationError('Модель удалила все заметки — старые оставлены без изменений.');
}

export function worldNotesTooLongError(): ProviderGenerationError {
  return new ProviderGenerationError(
    `Заметки получились длиннее ${WORLD_NOTES_SIZE_CAP} символов — старые оставлены без изменений.`,
  );
}
