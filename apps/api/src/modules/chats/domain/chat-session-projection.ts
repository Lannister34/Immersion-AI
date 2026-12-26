import type { ChatMessageRecord, ChatSessionRecord, ChatSummaryRecord } from './chat-records.js';
import type { ChatTranscript } from './chat-transcript.js';
import { truncateToCodePoints } from './code-point-truncation.js';
import { deriveLastMessagePreview } from './last-message-preview.js';

const DEFAULT_CHAT_TITLE_PREFIX = 'Новый чат';
const FALLBACK_TITLE_MAX_CODE_POINTS = 80;

export interface ChatFileTimes {
  readonly createdAt: string;
  readonly modifiedAt: string;
}

function latestIsoDate(...values: Array<string | null | undefined>): string | null {
  const candidates = values.map((value) => value?.trim()).filter((value): value is string => Boolean(value));

  return candidates.sort((left, right) => right.localeCompare(left))[0] ?? null;
}

function fallbackTitle({ chatId, messages }: ChatTranscript): string {
  const firstMessage = messages.find((message) => message.content.trim().length > 0);

  return firstMessage
    ? truncateToCodePoints(firstMessage.content, FALLBACK_TITLE_MAX_CODE_POINTS)
    : `${DEFAULT_CHAT_TITLE_PREFIX} ${chatId.slice(0, 8)}`;
}

export function projectChatTitle(transcript: ChatTranscript): string {
  return transcript.header.title || fallbackTitle(transcript);
}

export function projectChatSession(transcript: ChatTranscript, fileTimes: ChatFileTimes): ChatSessionRecord {
  const { chatId, header } = transcript;
  const messages = transcript.messages.map(
    (message, index): ChatMessageRecord => ({
      attachments: [...message.attachments],
      content: message.content,
      createdAt: message.createdAt ?? fileTimes.createdAt,
      id: `${chatId}:${index + 1}`,
      reasoning: message.reasoning,
      role: message.role,
      stoppedAtTokenLimit: message.stoppedAtTokenLimit,
    }),
  );
  const chat: ChatSummaryRecord = {
    characterId: header.characterId,
    characterName: header.characterName,
    createdAt: header.createdAt?.trim() || fileTimes.createdAt,
    id: chatId,
    lastMessagePreview: deriveLastMessagePreview(messages.at(-1)?.content),
    lorebookIds: [...header.lorebookIds],
    messageCount: messages.length,
    scenarioId: header.scenarioId,
    scenarioName: header.scenarioName,
    title: projectChatTitle(transcript),
    updatedAt: latestIsoDate(messages.at(-1)?.createdAt, header.updatedAt) ?? fileTimes.modifiedAt,
  };

  return {
    characterId: chat.characterId,
    characterName: chat.characterName,
    chat,
    generationSettings: header.generationSettings,
    lorebookIds: chat.lorebookIds,
    messages,
    scenarioId: chat.scenarioId,
    scenarioName: chat.scenarioName,
    userName: header.userName,
    worldNotes: header.worldNotes,
  };
}
