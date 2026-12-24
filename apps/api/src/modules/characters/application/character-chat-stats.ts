export interface CharacterChatUsageRecord {
  chatCount: number;
  lastChatAt: string | null;
}

export interface CharacterChatStatsPort {
  getCharacterChatStats(): Promise<ReadonlyMap<string, CharacterChatUsageRecord>>;
}
