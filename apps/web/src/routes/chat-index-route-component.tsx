import { getRouteApi } from '@tanstack/react-router';

import { type ChatListFilter, ChatListScreen } from '../modules/chats';
import type { ChatListSearch } from './chat-list-search-schema';

const chatIndexRouteApi = getRouteApi('/chat');

function toChatListFilter({ characterId, free }: ChatListSearch): ChatListFilter {
  if (characterId !== undefined) return { kind: 'character', characterId };
  return { kind: free ? 'free' : 'all' };
}

function toChatListSearch(filter: ChatListFilter): ChatListSearch {
  if (filter.kind === 'character') return { characterId: filter.characterId };
  return filter.kind === 'free' ? { free: true } : {};
}

export function ChatIndexRouteComponent() {
  const search = chatIndexRouteApi.useSearch();
  const navigate = chatIndexRouteApi.useNavigate();

  return (
    <ChatListScreen
      filter={toChatListFilter(search)}
      onFilterChange={(filter) => void navigate({ to: '/chat', search: toChatListSearch(filter) })}
    />
  );
}
