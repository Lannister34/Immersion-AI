import { characterCardIdOf } from '@immersion/contracts/characters';
import type { ChatSummaryDto } from '@immersion/contracts/chats';

export type ChatListFilter =
  | { readonly kind: 'all' }
  | { readonly kind: 'character'; readonly characterId: string }
  | { readonly kind: 'free' };

export function chatListFilterKey(filter: ChatListFilter): string {
  return filter.kind === 'character' ? `character:${characterCardIdOf(filter.characterId)}` : filter.kind;
}

export function chatListFilterOf({ characterId }: ChatSummaryDto): ChatListFilter {
  return characterId === null ? { kind: 'free' } : { kind: 'character', characterId: characterCardIdOf(characterId) };
}

export function filterChats(chats: readonly ChatSummaryDto[], filter: ChatListFilter): readonly ChatSummaryDto[] {
  if (filter.kind === 'all') return chats;

  const key = chatListFilterKey(filter);
  return chats.filter((chat) => chatListFilterKey(chatListFilterOf(chat)) === key);
}
