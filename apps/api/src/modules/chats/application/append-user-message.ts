import type { ChatSessionDto } from '@immersion/contracts/chats';

import { type AppendChatMessagesDependencies, appendChatMessages } from './append-chat-messages.js';
import { attachmentRecordOf } from './chat-attachments.js';

export interface AppendUserMessageInput {
  attachmentIds: readonly string[];
  content: string;
  createdAt: string;
}

export interface AppendUserMessageCommand extends AppendUserMessageInput {
  chatId: string;
}

export async function appendUserMessage(
  { attachmentIds, chatId, content, createdAt }: AppendUserMessageCommand,
  dependencies: AppendChatMessagesDependencies,
): Promise<ChatSessionDto> {
  return appendChatMessages(
    {
      chatId,
      messages: [{ attachments: attachmentIds.map(attachmentRecordOf), content, createdAt, role: 'user' }],
    },
    dependencies,
  );
}
