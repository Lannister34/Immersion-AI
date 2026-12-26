import type { ChatSummaryDto } from '@immersion/contracts/chats';

export function buildChatSummary(overrides: Partial<ChatSummaryDto> = {}): ChatSummaryDto {
  return {
    characterAvatarUrl: null,
    characterId: null,
    characterName: null,
    createdAt: '2026-12-02T10:00:00.000Z',
    id: 'chat-1',
    lastMessagePreview: null,
    lorebookIds: [],
    messageCount: 0,
    scenarioId: null,
    scenarioName: null,
    title: 'Ночь в гавани',
    updatedAt: '2026-12-02T10:00:00.000Z',
    ...overrides,
  };
}
