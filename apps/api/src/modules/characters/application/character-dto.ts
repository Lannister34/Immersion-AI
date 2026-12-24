import { type CharacterDetailDto, type CharacterSummaryDto, characterAvatarUrl } from '@immersion/contracts/characters';

import type { CharacterCardSummary, CharacterRecord } from './character-card-store.js';
import type { CharacterChatUsageRecord } from './character-chat-stats.js';

function avatarUrlOf(characterId: string, avatarVersion: number | null): string | null {
  return avatarVersion === null ? null : characterAvatarUrl(characterId, avatarVersion);
}

export function toCharacterDetailDto(record: CharacterRecord, avatarVersion: number | null): CharacterDetailDto {
  return {
    avatarUrl: avatarUrlOf(record.id, avatarVersion),
    createdAt: record.createdAt,
    description: record.description,
    exampleDialogue: record.exampleDialogue,
    firstMessage: record.firstMessage,
    id: record.id,
    name: record.name,
    personality: record.personality,
    scenario: record.scenario,
    systemPrompt: record.systemPrompt,
    tags: record.tags,
    updatedAt: record.updatedAt,
  };
}

export function toCharacterSummaryDto(
  summary: CharacterCardSummary,
  avatarVersion: number | null,
  usage: CharacterChatUsageRecord,
): CharacterSummaryDto {
  return {
    avatarUrl: avatarUrlOf(summary.id, avatarVersion),
    chatCount: usage.chatCount,
    id: summary.id,
    lastChatAt: usage.lastChatAt,
    name: summary.name,
    updatedAt: summary.updatedAt,
  };
}
