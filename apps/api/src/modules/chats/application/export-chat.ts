import { fileBaseNameFrom } from '../../../platform/storage/file-base-name.js';
import { ChatNotFoundError } from '../domain/chat-errors.js';
import type { ChatTranscriptStore } from './chat-transcript-store.js';

export interface ChatExportPayload {
  body: string;
  fileName: string;
}

export interface ExportChatDependencies {
  readonly transcripts: Pick<ChatTranscriptStore, 'readExport'>;
}

export async function exportChat(
  { chatId }: { chatId: string },
  { transcripts }: ExportChatDependencies,
): Promise<ChatExportPayload> {
  const exported = await transcripts.readExport(chatId);

  if (!exported) {
    throw new ChatNotFoundError(chatId);
  }

  return {
    body: exported.body,
    fileName: `${fileBaseNameFrom(exported.title, 'chat')}.jsonl`,
  };
}
