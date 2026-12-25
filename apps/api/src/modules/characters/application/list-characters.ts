import {
  type CharacterListResponse,
  CharacterListResponseSchema,
  type CharacterSummaryDto,
} from '@immersion/contracts/characters';

import type { CharacterAvatarStore } from './character-avatar-store.js';
import type { CharacterCardStore } from './character-card-store.js';
import type { CharacterChatStatsPort, CharacterChatUsageRecord } from './character-chat-stats.js';
import { toCharacterSummaryDto } from './character-dto.js';

export function resolveCharacterChatUsage(
  stats: ReadonlyMap<string, CharacterChatUsageRecord>,
  characterId: string,
): CharacterChatUsageRecord {
  const legacyId = `${characterId.replace(/\.json$/iu, '')}.png`;
  const records = [stats.get(characterId), stats.get(legacyId)].filter(
    (record): record is CharacterChatUsageRecord => record !== undefined,
  );

  return {
    chatCount: records.reduce((total, record) => total + record.chatCount, 0),
    lastChatAt: records.reduce<string | null>(
      (latest, record) => (record.lastChatAt && (!latest || record.lastChatAt > latest) ? record.lastChatAt : latest),
      null,
    ),
  };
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
  const [summaries, stats] = await Promise.all([characterCards.list(), chatStats.getCharacterChatStats()]);

  const avatarVersions = await characterAvatars.versionsOf(summaries.map(({ id }) => id));

  const items: CharacterSummaryDto[] = summaries.map((summary) =>
    toCharacterSummaryDto(
      summary,
      avatarVersions.get(summary.id) ?? null,
      resolveCharacterChatUsage(stats, summary.id),
    ),
  );
  return CharacterListResponseSchema.parse({ items });
}
