import { useStartChat } from '../../chat-start';
import type { LibraryPromptChatStarter } from '../../prompt-library';

export function useLibraryPromptChatStarter(): LibraryPromptChatStarter {
  const { command, error, isPending, start } = useStartChat();
  const promptId = command?.systemPromptId ?? null;

  return {
    error,
    failedPromptId: error === null ? null : promptId,
    pendingPromptId: isPending ? promptId : null,
    start: (nextPromptId) => start({ systemPromptId: nextPromptId }),
  };
}
