import { useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'react';

import { type MessageEditTarget, recordSubmittedContent, startMessageEdit } from '../view-models/message-edit-target';
import { useBranchChat } from './use-branch-chat';
import { useDeleteChatMessage } from './use-delete-chat-message';
import { useUpdateChatMessage } from './use-update-chat-message';

export interface ChatMessageHandlers {
  branch: (throughMessageIndex: number, title?: string) => Promise<void>;
  deleteMessage: (messageIndex: number) => Promise<void>;
  endEdit: () => void;
  saveEdit: (messageIndex: number, content: string) => Promise<void>;
  startEdit: (messageIndex: number, content: string) => void;
}

export interface ChatMessageChanges {
  editing: MessageEditTarget | null;
  handlers: ChatMessageHandlers;
  isPending: boolean;
}

export function useChatMessageChanges(chatId: string): ChatMessageChanges {
  const [editing, setEditing] = useState<MessageEditTarget | null>(null);
  const navigate = useNavigate();
  const { isPending: isUpdating, mutateAsync: updateMessage } = useUpdateChatMessage(chatId);
  const { deleteMessage, isPending: isDeleting } = useDeleteChatMessage(chatId);
  const { isPending: isBranching, mutateAsync: branchChat } = useBranchChat(chatId, {
    onSuccess: async (response) => {
      await navigate({ to: '/chat/$chatId', params: { chatId: response.chat.id } });
    },
  });

  const handlers = useMemo<ChatMessageHandlers>(
    () => ({
      branch: async (throughMessageIndex, title) => {
        await branchChat({ throughMessageIndex, ...(title ? { title } : {}) });
      },
      deleteMessage,
      endEdit: () => setEditing(null),
      saveEdit: async (messageIndex, content) => {
        setEditing((current) => current && recordSubmittedContent(current, content));
        await updateMessage({ command: { content }, messageIndex });
      },
      startEdit: (messageIndex, content) => setEditing(startMessageEdit(messageIndex, content)),
    }),
    [branchChat, deleteMessage, updateMessage],
  );

  return { editing, handlers, isPending: isUpdating || isDeleting || isBranching };
}
