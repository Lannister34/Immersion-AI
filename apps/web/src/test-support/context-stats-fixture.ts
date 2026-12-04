import type { ContextStats } from '../modules/chats/view-models/context-stats';

export function buildContextStats(overrides: Partial<ContextStats> = {}): ContextStats {
  return {
    contextWindow: 8192,
    messageCount: 8,
    onlyLastMessageFits: false,
    pendingContextSize: null,
    promptExceedsBudget: false,
    replyLimit: 'unlimited',
    replyReservation: 2048,
    systemTokens: 88,
    tokenCountMethod: 'approximate',
    totalTokens: 492,
    transcriptTokens: 404,
    trimmedMessageCount: 0,
    windowFromRuntime: false,
    worldNotesTokens: 0,
    ...overrides,
  };
}
