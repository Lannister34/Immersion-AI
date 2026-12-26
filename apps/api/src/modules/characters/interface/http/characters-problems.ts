import { problem } from '../../../../platform/http/problem.js';
import { createProblemTable, type ProblemTable, problemFor } from '../../../../platform/http/problem-table.js';
import {
  CharacterAvatarNotFoundError,
  CharacterNotFoundError,
  CharacterUnreadableError,
  InvalidAvatarImageError,
} from '../../application/character-errors.js';
import { InvalidCharacterCardError } from '../../domain/png-character-card.js';

export const charactersProblems: ProblemTable = createProblemTable(
  problemFor(CharacterNotFoundError, () => problem(404, 'character_not_found', 'Персонаж не найден.')),
  problemFor(CharacterUnreadableError, () =>
    problem(500, 'character_unreadable', 'Файл персонажа повреждён, поэтому он не читается и не перезаписывается.'),
  ),
  problemFor(CharacterAvatarNotFoundError, () =>
    problem(404, 'avatar_not_found', 'У персонажа нет загруженного аватара.'),
  ),
  problemFor(InvalidAvatarImageError, (error) => problem(400, 'invalid_avatar_image', error.message)),
  problemFor(InvalidCharacterCardError, (error) => problem(400, 'invalid_character_card', error.message)),
);
