import { characterCardIdOf } from '@immersion/contracts/characters';
import type { ChatSummaryDto } from '@immersion/contracts/chats';

import { type ChatListFilter, chatListFilterKey, chatListFilterOf } from './chat-list-filter';

const CHARACTER_CHIP_LIMIT = 6;
const FREE_CHATS_LABEL = 'Свободный';
const UNKNOWN_CHARACTER_LABEL = 'Персонаж';

export interface CharacterChip {
  readonly count: number;
  readonly filter: ChatListFilter;
  readonly key: string;
  readonly label: string;
}

function chipLabel(filter: ChatListFilter, characterNames: ReadonlyMap<string, string>): string {
  if (filter.kind !== 'character') return FREE_CHATS_LABEL;
  return characterNames.get(characterCardIdOf(filter.characterId)) ?? UNKNOWN_CHARACTER_LABEL;
}

export function buildCharacterChips(
  chats: readonly ChatSummaryDto[],
  activeFilter: ChatListFilter,
  characterNames: ReadonlyMap<string, string>,
): readonly CharacterChip[] {
  const chips = new Map<string, CharacterChip>();
  const addToChip = (filter: ChatListFilter, added: number) => {
    const key = chatListFilterKey(filter);
    const count = (chips.get(key)?.count ?? 0) + added;
    chips.set(key, { count, filter, key, label: chipLabel(filter, characterNames) });
  };

  for (const chat of chats) addToChip(chatListFilterOf(chat), 1);
  if (activeFilter.kind !== 'all') addToChip(activeFilter, 0);

  const activeKey = chatListFilterKey(activeFilter);
  return Array.from(chips.values()).filter(({ key }, index) => index < CHARACTER_CHIP_LIMIT || key === activeKey);
}
