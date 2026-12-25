import { mapWithConcurrency } from '../../../platform/concurrency/map-with-concurrency.js';
import type { SerialQueue } from '../../../platform/concurrency/serial-queue.js';
import type { LogPort } from '../../../platform/logging/log-port.js';
import type {
  ChatFileStatRecord,
  ChatIndexEntryRead,
  ChatSearchQuery,
  ChatSearchTextRecord,
  ChatSummaryRecord,
} from '../../chats/index.js';
import type { CharacterChatStatsRecord, ChatIndex } from '../application/chat-index.js';
import type { ChatIndexSource } from '../application/chat-index-source.js';

const CHAT_INDEX_READ_CONCURRENCY = 16;

export interface InMemoryChatIndexDependencies {
  readonly source: ChatIndexSource;
  readonly logger: LogPort;
  readonly refreshQueue: SerialQueue;
}

interface ChatIndexSlot {
  data: { searchText: ChatSearchTextRecord; summary: ChatSummaryRecord } | null;
  fileMtimeMs: number;
  fileSize: number;
}

function matchesNeedle(searchText: ChatSearchTextRecord, needle: string): boolean {
  if (!needle) {
    return true;
  }
  if (searchText.titleLower.includes(needle)) {
    return true;
  }
  if (searchText.characterNameLower?.includes(needle)) {
    return true;
  }

  return searchText.messageTextsLower.some((text) => text.includes(needle));
}

export class InMemoryChatIndex implements ChatIndex {
  private readonly slots = new Map<string, ChatIndexSlot>();
  private readonly source: ChatIndexSource;
  private readonly logger: LogPort;
  private readonly refreshQueue: SerialQueue;

  constructor({ source, logger, refreshQueue }: InMemoryChatIndexDependencies) {
    this.source = source;
    this.logger = logger;
    this.refreshQueue = refreshQueue;
  }

  async listChatSummaries(options: ChatSearchQuery = {}): Promise<ChatSummaryRecord[]> {
    await this.refresh();

    const needle = options.searchText?.trim().toLowerCase() ?? '';
    const summaries: ChatSummaryRecord[] = [];
    for (const slot of this.slots.values()) {
      if (slot.data && matchesNeedle(slot.data.searchText, needle)) {
        summaries.push(slot.data.summary);
      }
    }

    return summaries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async getCharacterChatStats(): Promise<ReadonlyMap<string, CharacterChatStatsRecord>> {
    await this.refresh();

    const stats = new Map<string, CharacterChatStatsRecord>();
    for (const slot of this.slots.values()) {
      const characterId = slot.data?.summary.characterId;
      if (!slot.data || !characterId) {
        continue;
      }

      const current = stats.get(characterId) ?? { chatCount: 0, lastChatAt: null };
      current.chatCount += 1;
      const updatedAt = slot.data.summary.updatedAt;
      if (current.lastChatAt === null || current.lastChatAt.localeCompare(updatedAt) < 0) {
        current.lastChatAt = updatedAt;
      }
      stats.set(characterId, current);
    }

    return stats;
  }

  private refresh(): Promise<void> {
    return this.refreshQueue.run(() => this.refreshFromFiles());
  }

  private async refreshFromFiles(): Promise<void> {
    const fileStats = await this.source.listChatFileStats();
    const liveChatIds = new Set(fileStats.map((stat) => stat.chatId));

    for (const chatId of [...this.slots.keys()]) {
      if (!liveChatIds.has(chatId)) {
        this.slots.delete(chatId);
      }
    }

    const changed = fileStats.filter((stat) => {
      const slot = this.slots.get(stat.chatId);

      return !slot || slot.fileMtimeMs !== stat.fileMtimeMs || slot.fileSize !== stat.fileSize;
    });

    await mapWithConcurrency(changed, CHAT_INDEX_READ_CONCURRENCY, (stat) => this.refreshSlot(stat));
  }

  private async refreshSlot({ chatId, fileMtimeMs, fileSize }: ChatFileStatRecord): Promise<void> {
    let read: ChatIndexEntryRead;
    try {
      read = await this.source.readChatIndexEntry(chatId);
    } catch (error) {
      this.logger.warn({ chatId, err: error }, 'Chat index: reading the chat file failed; it will be retried');

      return;
    }

    switch (read.kind) {
      case 'entry':
        this.slots.set(chatId, { data: read.entry, fileMtimeMs, fileSize });
        break;
      case 'missing':
        this.slots.delete(chatId);
        break;
      case 'malformed':
        this.logger.warn(
          { chatId, lineNumber: read.lineNumber, reason: read.reason },
          'Chat index: the chat file is malformed; excluding it from the listing until it changes',
        );
        this.slots.set(chatId, { data: null, fileMtimeMs, fileSize });
        break;
    }
  }
}
