import {
  type CharacterListResponse,
  CharacterListResponseSchema,
  type CharacterSummaryDto,
  characterCardIdOf,
} from '@immersion/contracts/characters';

import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import type { CharacterChatStatsPort, CharacterChatUsageRecord } from './character-chat-stats.js';
import { toCharacterSummaryDto } from './character-dto.js';

const NO_CHATS: CharacterChatUsageRecord = { chatCount: 0, lastChatAt: null };

export function chatUsageByCard(
  stats: ReadonlyMap<string, CharacterChatUsageRecord>,
): ReadonlyMap<string, CharacterChatUsageRecord> {
  const usageByCard = new Map<string, CharacterChatUsageRecord>();
  for (const [characterId, { chatCount, lastChatAt }] of stats) {
    const cardId = characterCardIdOf(characterId);
    const known = usageByCard.get(cardId) ?? NO_CHATS;
    usageByCard.set(cardId, {
      chatCount: known.chatCount + chatCount,
      lastChatAt: lastChatAt && (!known.lastChatAt || lastChatAt > known.lastChatAt) ? lastChatAt : known.lastChatAt,
    });
  }
  return usageByCard;
}

export interface ListCharactersDependencies {
  readonly characterAvatars: Pick<CharacterAvatarStore, 'versionsOf'>;
  readonly characterCards: Pick<CharacterCardStore, 'list'>;
  readonly chatStats: CharacterChatStatsPort;
}

export async function listCharacters({
  characterAvatars,
  characterCards,
  chatStats,
}: ListCharactersDependencies): Promise<CharacterListResponse> {
  const [records, stats] = await Promise.all([characterCards.list(), chatStats.getCharacterChatStats()]);

  const usageByCard = chatUsageByCard(stats);
  const avatarVersions = await characterAvatars.versionsOf(records.map(({ id }) => id));

  const items: CharacterSummaryDto[] = records.map((record) =>
    toCharacterSummaryDto(
      record,
      avatarVersions.get(record.id) ?? null,
      usageByCard.get(characterCardIdOf(record.id)) ?? NO_CHATS,
    ),
  );
  return CharacterListResponseSchema.parse({ items });
}
