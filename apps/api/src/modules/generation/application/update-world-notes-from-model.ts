import type { ChatSessionDto } from '@immersion/contracts/chats';

import type { LogPort } from '../../../platform/logging/log-port.js';
import { countTokensUntilOver, type TokenCounter } from '../../prompting/index.js';
import { attachPromptImages } from './attach-prompt-images.js';
import type { ChatCompletionClient } from './chat-completion-client.js';
import {
  type FittingChatReplyDependencies,
  type FittingChatReplyOptions,
  type FittingChatReplyPlan,
  planFittingChatReply,
} from './chat-reply-generation.js';
import { PromptExceedsContextError } from './generation-errors.js';
import type { ChatSessionPort } from './generation-ports.js';
import { compressWorldNotesWithModel } from './world-notes/compress-world-notes-with-model.js';
import { requestWorldNotesCompletion } from './world-notes/request-world-notes-completion.js';
import { resolveWorldNotesModelEdits, type WorldNotesIssue } from './world-notes/resolve-world-notes-model-edits.js';
import {
  chronicleToRecord,
  fitWorldNotesChronicle,
  selectWorldNotesChronicle,
  type WorldNotesChronicleBlock,
  type WorldNotesChronicleRange,
} from './world-notes/world-notes-chronicle.js';
import { WORLD_NOTES_SIZE_CAP } from './world-notes/world-notes-sections.js';
import { buildWorldNotesUpdateInstruction } from './world-notes/world-notes-update-instruction.js';
import type { WorldNotesUpdateOutcome } from './world-notes-updater.js';

const WORLD_NOTES_MAX_TOKENS = 3072;
const CHRONICLE_SHARE_OF_PROMPT = 0.25;
const CHRONICLE_TOKENS_WITHOUT_BUDGET = 4096;
const CHRONICLE_MIN_TOKENS = 256;

export interface UpdateWorldNotesFromModelDependencies extends FittingChatReplyDependencies {
  readonly backgroundChatCompletionClient: ChatCompletionClient;
  readonly chats: Pick<ChatSessionPort, 'getChatSession' | 'readChatAttachmentDataUrl' | 'recordModelWorldNotes'>;
  readonly logger: LogPort;
}

export interface UpdateWorldNotesFromModelOptions {
  readonly force: boolean;
  readonly signal: AbortSignal;
  onProgress(): void;
}

interface ChroniclePlan {
  readonly block: WorldNotesChronicleBlock | null;
  readonly range: WorldNotesChronicleRange;
  readonly trimmedMessageIds: ReadonlySet<string>;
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

function promptBudgetOf({ generationPlan }: FittingChatReplyPlan): number {
  return generationPlan.prompt.diagnostics.tokenEstimate.promptBudget;
}

async function planUnlessItExceedsContext(
  session: ChatSessionDto,
  dependencies: UpdateWorldNotesFromModelDependencies,
  options: FittingChatReplyOptions,
): Promise<FittingChatReplyPlan | null> {
  try {
    return await planFittingChatReply(session, dependencies, options);
  } catch (error) {
    if (error instanceof PromptExceedsContextError) return null;
    throw error;
  }
}

async function planNotesUpdate(
  session: ChatSessionDto,
  dependencies: UpdateWorldNotesFromModelDependencies,
  instruction: string,
  signal: AbortSignal,
): Promise<FittingChatReplyPlan> {
  const options = { buildTrailingInstruction: () => instruction, signal };
  const notesRoomPlan = await planUnlessItExceedsContext(withNotesReplyBudget(session), dependencies, options);
  if (notesRoomPlan === null) return planFittingChatReply(session, dependencies, options);
  if (notesRoomPlan.generationPlan.prompt.diagnostics.droppedLorebookEntryCount === 0) return notesRoomPlan;

  const replyRoomPlan = await planUnlessItExceedsContext(session, dependencies, options);
  return replyRoomPlan !== null && promptBudgetOf(replyRoomPlan) > promptBudgetOf(notesRoomPlan)
    ? replyRoomPlan
    : notesRoomPlan;
}

function chronicleTokenBudget(storyPlan: FittingChatReplyPlan): number {
  const promptBudget = promptBudgetOf(storyPlan);
  if (promptBudget <= 0) return CHRONICLE_TOKENS_WITHOUT_BUDGET;
  return Math.max(CHRONICLE_MIN_TOKENS, Math.floor(promptBudget * CHRONICLE_SHARE_OF_PROMPT));
}

function protagonistOf(session: ChatSessionDto): string {
  return session.userName.trim() || 'the user';
}

async function planChronicle(
  session: ChatSessionDto,
  storyPlan: FittingChatReplyPlan,
  tokenCounter: TokenCounter,
  signal: AbortSignal,
): Promise<ChroniclePlan> {
  const trimmedMessageIds = new Set(storyPlan.generationPlan.prompt.diagnostics.trimmedMessageIds);
  const selection = selectWorldNotesChronicle({
    chronicle: session.worldNotes.chronicle,
    messages: session.messages,
    speakers: {
      assistant: session.characterName ?? session.chat.characterName ?? 'Narrator',
      user: session.userName,
    },
    trimmedMessageIds,
  });

  if (selection.pending.length === 0) {
    return { block: null, range: selection.range, trimmedMessageIds };
  }

  const tokenBudget = chronicleTokenBudget(storyPlan);
  const texts = selection.pending.map((message) => message.text);
  const counts = await countTokensUntilOver(texts, tokenBudget, tokenCounter, { signal });
  return {
    block: fitWorldNotesChronicle(selection, counts, tokenBudget),
    range: selection.range,
    trimmedMessageIds,
  };
}

function logIssues(logger: LogPort, chatId: string, issues: readonly WorldNotesIssue[]): void {
  if (issues.length > 0) {
    logger.warn({ chatId, issues }, 'World notes edits skipped.');
  }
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
  const storyPlan = await planFittingChatReply(session, dependencies, { signal });
  const chronicle = await planChronicle(session, storyPlan, dependencies.tokenCounter, signal);
  const visibleSession: ChatSessionDto = {
    ...session,
    messages: session.messages.filter((message) => !chronicle.trimmedMessageIds.has(message.id)),
  };
  const instruction = buildWorldNotesUpdateInstruction({
    droppedMessages: chronicle.block?.text ?? null,
    notesLength: notes.text.length,
    protagonist: protagonistOf(session),
  });
  signal.throwIfAborted();
  const plan = await planNotesUpdate(visibleSession, dependencies, instruction, signal);
  const messages = await attachPromptImages(chatId, plan.generationPlan.providerRequest.messages, dependencies.chats, {
    signal,
  });
  const completion = { client: dependencies.backgroundChatCompletionClient, onProgress, signal };
  const content = await requestWorldNotesCompletion(plan, messages, completion);

  const edits = resolveWorldNotesModelEdits(content, {
    chronicleOpen: chronicle.block !== null,
    currentText: notes.text,
    pinned: notes.pinned,
  });
  logIssues(dependencies.logger, chatId, edits.issues);
  if (edits.kind === 'refused') throw edits.error;

  let text = edits.text;
  if (text !== null && text.length > WORLD_NOTES_SIZE_CAP) {
    const compressed = await compressWorldNotesWithModel({ pinned: notes.pinned, plan, text }, completion);
    logIssues(dependencies.logger, chatId, compressed.issues);
    text = compressed.text;
  }

  const outcome = await dependencies.chats.recordModelWorldNotes({
    chatId,
    chronicle: chronicleToRecord(chronicle.range, chronicle.block, edits.chronicleWritten),
    coveredMessages: session.messages,
    expectedRevision: notes.revision,
    text,
  });

  if (outcome === 'missing') return 'missing';
  return outcome === 'revision-changed' || outcome === 'transcript-changed' ? 'retry' : 'done';
}
