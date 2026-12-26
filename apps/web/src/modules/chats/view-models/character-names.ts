import { type CharacterSummaryDto, characterCardIdOf } from '@immersion/contracts/characters';
import type { ChatSummaryDto } from '@immersion/contracts/chats';

export function characterNamesById(
  chats: readonly ChatSummaryDto[],
  characters: readonly CharacterSummaryDto[],
): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const { characterId, characterName } of chats) {
    if (characterId === null || characterName === null) continue;
    const cardId = characterCardIdOf(characterId);
    if (!names.has(cardId)) names.set(cardId, characterName);
  }
  for (const { id, name } of characters) {
    const cardId = characterCardIdOf(id);
    if (!names.has(cardId)) names.set(cardId, name);
  }
  return names;
}
