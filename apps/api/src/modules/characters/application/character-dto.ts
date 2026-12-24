import type { CharacterDetailDto, CharacterSummaryDto } from '@immersion/contracts/characters';

import type { CharacterCardSummary, CharacterRecord } from './character-card-store.js';
import type { CharacterChatUsageRecord } from './character-chat-stats.js';

export function characterAvatarUrl(id: string, version: number | null): string | null {
  return version === null ? null : `/api/characters/${encodeURIComponent(id)}/avatar?v=${version}`;
}

export function toCharacterDetailDto(record: CharacterRecord, avatarVersion: number | null): CharacterDetailDto {
  return {
    avatarUrl: characterAvatarUrl(record.id, avatarVersion),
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
    avatarUrl: characterAvatarUrl(summary.id, avatarVersion),
    chatCount: usage.chatCount,
    id: summary.id,
    lastChatAt: usage.lastChatAt,
    name: summary.name,
    updatedAt: summary.updatedAt,
  };
}
