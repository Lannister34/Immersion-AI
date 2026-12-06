import type { ChatCompletionClient, ChatCompletionRequest } from '../chat-completion-client.js';
import type { FittingChatReplyPlan } from '../chat-reply-generation.js';
import { SKIP_THINKING_SERVER_EXTENSIONS } from '../skip-thinking-server-extensions.js';

const WORLD_NOTES_MAX_TEMPERATURE = 0.3;

export interface WorldNotesCompletionOptions {
  readonly client: ChatCompletionClient;
  readonly signal: AbortSignal;
  onProgress(): void;
}

function notesReplyLimit({ generationPlan }: FittingChatReplyPlan): number | null {
  const reservation = generationPlan.prompt.diagnostics.tokenEstimate.replyReservation;
  return generationPlan.providerRequest.maxTokens ?? (reservation > 0 ? reservation : null);
}

export async function requestWorldNotesCompletion(
  plan: FittingChatReplyPlan,
  messages: ChatCompletionRequest['messages'],
  { client, onProgress, signal }: WorldNotesCompletionOptions,
): Promise<string> {
  const { sampling } = plan.generationPlan.providerRequest;
  const completion = await client.completeChat({
    endpoint: plan.endpoint,
    maxTokens: notesReplyLimit(plan),
    messages,
    onDelta: () => onProgress(),
    requireCompleteReply: true,
    sampling: { ...sampling, temperature: Math.min(sampling.temperature, WORLD_NOTES_MAX_TEMPERATURE) },
    serverExtensions: SKIP_THINKING_SERVER_EXTENSIONS,
    signal,
  });
  signal.throwIfAborted();
  return completion.content;
}
