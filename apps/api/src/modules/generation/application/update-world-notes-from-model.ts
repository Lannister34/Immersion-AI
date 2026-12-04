import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { ChatCompletionClient } from './chat-completion-client.js';
import {
  type FittingChatReplyDependencies,
  type FittingChatReplyPlan,
  planFittingChatReply,
} from './chat-reply-generation.js';
import { PromptExceedsContextError } from './generation-errors.js';
import type { ChatSessionPort } from './generation-ports.js';
import { SKIP_THINKING_SERVER_EXTENSIONS } from './skip-thinking-server-extensions.js';
import { buildWorldNotesInstruction, parseWorldNotesModelOutput } from './world-notes-model-protocol.js';
import type { WorldNotesUpdateOutcome } from './world-notes-updater.js';

const WORLD_NOTES_MAX_TOKENS = 3072;
const WORLD_NOTES_MAX_TEMPERATURE = 0.3;

export interface UpdateWorldNotesFromModelDependencies extends FittingChatReplyDependencies {
  readonly backgroundChatCompletionClient: ChatCompletionClient;
  readonly chats: FittingChatReplyDependencies['chats'] &
    Pick<ChatSessionPort, 'getChatSession' | 'recordModelWorldNotes'>;
}

export interface UpdateWorldNotesFromModelOptions {
  readonly force: boolean;
  readonly signal: AbortSignal;
  onProgress(): void;
}

function withNotesReplyBudget(session: ChatSessionDto): ChatSessionDto {
  return {
    ...session,
    generationSettings: {
      ...session.generationSettings,
      sampling: { ...session.generationSettings.sampling, maxTokens: WORLD_NOTES_MAX_TOKENS },
    },
  };
}

async function planNotesUpdate(
  session: ChatSessionDto,
  dependencies: UpdateWorldNotesFromModelDependencies,
): Promise<FittingChatReplyPlan> {
  try {
    return await planFittingChatReply(withNotesReplyBudget(session), dependencies, buildWorldNotesInstruction);
  } catch (error) {
    if (!(error instanceof PromptExceedsContextError)) throw error;
    return planFittingChatReply(session, dependencies, buildWorldNotesInstruction);
  }
}

function notesReplyLimit({ generationPlan }: FittingChatReplyPlan): number | null {
  const reservation = generationPlan.prompt.diagnostics.tokenEstimate.replyReservation;
  return generationPlan.providerRequest.maxTokens ?? (reservation > 0 ? reservation : null);
}

export async function updateWorldNotesFromModel(
  chatId: string,
  dependencies: UpdateWorldNotesFromModelDependencies,
  { force, onProgress, signal }: UpdateWorldNotesFromModelOptions,
): Promise<WorldNotesUpdateOutcome> {
  const session = await dependencies.chats.getChatSession(chatId);
  if (!session) return 'missing';
  const notes = session.worldNotes;
  if (!notes.enabled || (!notes.behindTranscript && !force)) return 'done';

  signal.throwIfAborted();
  const plan = await planNotesUpdate(session, dependencies);
  signal.throwIfAborted();
  const { endpoint, generationPlan } = plan;
  const { sampling } = generationPlan.providerRequest;
  const completion = await dependencies.backgroundChatCompletionClient.completeChat({
    endpoint,
    maxTokens: notesReplyLimit(plan),
    messages: generationPlan.providerRequest.messages,
    onDelta: () => onProgress(),
    requireCompleteReply: true,
    sampling: { ...sampling, temperature: Math.min(sampling.temperature, WORLD_NOTES_MAX_TEMPERATURE) },
    serverExtensions: SKIP_THINKING_SERVER_EXTENSIONS,
    signal,
  });
  signal.throwIfAborted();
  const output = parseWorldNotesModelOutput(completion.content);

  const outcome = await dependencies.chats.recordModelWorldNotes({
    chatId,
    coveredMessages: session.messages,
    expectedRevision: notes.revision,
    text: output.kind === 'notes' ? output.text : null,
  });

  if (outcome === 'missing') return 'missing';
  return outcome === 'revision-changed' || outcome === 'transcript-changed' ? 'retry' : 'done';
}
