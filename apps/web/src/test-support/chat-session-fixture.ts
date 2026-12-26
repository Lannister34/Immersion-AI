import type { ChatMessageDto, ChatSessionDto } from '@immersion/contracts/chats';

import { buildChatSummary } from './chat-summary-fixture';
import { disabledWorldNotes } from './world-notes-fixture';

export function buildChatMessage(overrides: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return {
    attachments: [],
    content: 'Привет',
    createdAt: '2026-12-02T10:00:00.000Z',
    id: 'chat-1:1',
    reasoning: null,
    role: 'user',
    stoppedAtTokenLimit: false,
    ...overrides,
  };
}

function messageOf(chatId: string, content: string, index: number): ChatMessageDto {
  return buildChatMessage({ content, id: `${chatId}:${index + 1}`, role: index % 2 === 0 ? 'user' : 'assistant' });
}

export function buildChatSession(chatId: string, contents: readonly string[]): ChatSessionDto {
  return {
    characterAvatarUrl: null,
    characterId: null,
    characterName: null,
    chat: buildChatSummary({
      id: chatId,
      lastMessagePreview: contents.at(-1) ?? null,
      messageCount: contents.length,
      title: 'Тестовый чат',
    }),
    generationSettings: {
      additionalInstructions: null,
      samplerPresetId: null,
      sampling: {
        contextTrimStrategy: null,
        maxContextLength: null,
        maxTokens: null,
        minP: null,
        presencePenalty: null,
        repeatPenalty: null,
        repeatPenaltyRange: null,
        temperature: null,
        topK: null,
        topP: null,
      },
      systemPrompt: null,
      systemPromptOrigin: null,
    },
    lorebookIds: [],
    messages: contents.map((content, index) => messageOf(chatId, content, index)),
    scenarioId: null,
    scenarioName: null,
    userName: 'Миша',
    worldNotes: disabledWorldNotes(),
  };
}
