export interface LibraryPromptChatStarter {
  error: unknown;
  failedPromptId: string | null;
  pendingPromptId: string | null;
  start: (promptId: string) => void;
}
