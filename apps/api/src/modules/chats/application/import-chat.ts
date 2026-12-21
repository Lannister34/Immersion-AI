import crypto from 'node:crypto';

import { type ImportChatCommand, type ImportChatResponse, ImportChatResponseSchema } from '@immersion/contracts/chats';
import { CHAT_IMPORT_MAX_BYTES } from '@immersion/contracts/fields';

import type { Clock } from '../../../platform/clock/clock.js';
import { ChatFileTooLargeError, InvalidChatFileError } from '../domain/chat-errors.js';
import { type AppendChatMessageInput, createDefaultChatGenerationSettings } from '../domain/chat-records.js';
import { parseChatTranscriptLeniently } from '../infrastructure/chat-jsonl-codec.js';
import type { ChatRepository } from './chat-repository.js';
import { toChatSummaryDto } from './chat-session-response.js';
import type { ProfileUserNameSource } from './chats-ports.js';
import { reconcileWorldNotesWithTranscript } from './world-notes-rollback.js';

const DEFAULT_IMPORTED_CHAT_TITLE = 'Импортированный чат';

export interface ImportChatDependencies {
  readonly chatRepository: Pick<ChatRepository, 'createGenericChat'>;
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
}

export async function importChat(
  command: ImportChatCommand,
  { chatRepository, clock, profile }: ImportChatDependencies,
): Promise<ImportChatResponse> {
  const decoded = Buffer.from(command.contentBase64, 'base64');
  if (decoded.length > CHAT_IMPORT_MAX_BYTES) {
    throw new ChatFileTooLargeError();
  }

  const importedAt = clock.now().toISOString();
  const chatId = crypto.randomUUID();
  const {
    skippedLines,
    transcript: { header, messages },
  } = parseChatTranscriptLeniently(chatId, decoded.toString('utf8'));

  if (messages.length === 0) {
    throw new InvalidChatFileError();
  }

  // TODO: report the dropped attachments in the import response (CH-10)
  const seedMessages = messages.map(
    ({ content, createdAt, reasoning, role, stoppedAtTokenLimit }): AppendChatMessageInput => ({
      content,
      createdAt: createdAt ?? importedAt,
      reasoning,
      role,
      stoppedAtTokenLimit,
    }),
  );
  const summary = await chatRepository.createGenericChat({
    characterName: header?.characterName ?? null,
    createdAt: header?.createdAt?.trim() || importedAt,
    generationSettings: header?.generationSettings ?? createDefaultChatGenerationSettings(),
    id: chatId,
    lorebookIds: [...(header?.lorebookIds ?? [])],
    scenarioName: header?.scenarioName ?? null,
    seedMessages,
    title: command.title?.trim() || header?.title || DEFAULT_IMPORTED_CHAT_TITLE,
    userName: header?.userName ?? profile.getProfileUserName(),
    ...(header ? { worldNotes: reconcileWorldNotesWithTranscript(header.worldNotes, seedMessages) } : {}),
  });

  return ImportChatResponseSchema.parse({
    chat: toChatSummaryDto(summary),
    importedMessages: seedMessages.length,
    skippedLines,
  });
}
