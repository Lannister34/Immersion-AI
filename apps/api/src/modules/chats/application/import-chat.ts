import crypto from 'node:crypto';

import { type ImportChatCommand, type ImportChatResponse, ImportChatResponseSchema } from '@immersion/contracts/chats';
import { CHAT_IMPORT_MAX_BYTES } from '@immersion/contracts/fields';

import type { Clock } from '../../../platform/clock/clock.js';
import { ChatFileTooLargeError, InvalidChatFileError } from '../domain/chat-errors.js';
import type { AppendChatMessageInput } from '../domain/chat-records.js';
import { reconcileWorldNotesWithTranscript } from '../domain/world-notes-rollback.js';
import { parseChatTranscriptLeniently } from '../infrastructure/chat-jsonl-codec.js';
import { toChatSummaryDto } from './chat-session-response.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';
import type { ProfileUserNameSource } from './chats-ports.js';

const DEFAULT_IMPORTED_CHAT_TITLE = 'Импортированный чат';

export interface ImportChatDependencies {
  readonly clock: Clock;
  readonly profile: ProfileUserNameSource;
  readonly transcripts: Pick<ChatTranscriptStore, 'create'>;
}

export async function importChat(
  command: ImportChatCommand,
  { clock, profile, transcripts }: ImportChatDependencies,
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
  const summary = await transcripts.create({
    characterName: header.characterName,
    createdAt: header.createdAt?.trim() || importedAt,
    generationSettings: header.generationSettings,
    id: chatId,
    lorebookIds: [...header.lorebookIds],
    scenarioName: header.scenarioName,
    seedMessages,
    title: command.title?.trim() || header.title || DEFAULT_IMPORTED_CHAT_TITLE,
    userName: header.userName ?? profile.getProfileUserName(),
    worldNotes: reconcileWorldNotesWithTranscript(header.worldNotes, seedMessages),
  });

  return ImportChatResponseSchema.parse({
    chat: toChatSummaryDto(summary),
    importedMessages: seedMessages.length,
    skippedLines,
  });
}
