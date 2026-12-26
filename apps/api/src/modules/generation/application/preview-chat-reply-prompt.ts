import type { ChatSessionDto } from '@immersion/contracts/chats';
import {
  type ChatReplyPromptPreviewCommand,
  type ChatReplyPromptPreviewMessageOverride,
  type ChatReplyPromptPreviewResponse,
  ChatReplyPromptPreviewResponseSchema,
} from '@immersion/contracts/generation';

import { ChatMessageNotFoundError, ChatNotFoundError, deriveLastMessagePreview } from '../../chats/index.js';
import type { TokenCounter } from '../../prompting/index.js';
import type {
  ChatSessionPort,
  GenerationOptions,
  GenerationSettingsSource,
  PromptPlanPort,
} from './generation-ports.js';
import { type GenerationReadinessDependencies, getGenerationReadiness } from './get-generation-readiness.js';

export interface PreviewChatReplyPromptDependencies extends GenerationReadinessDependencies {
  readonly chats: Pick<ChatSessionPort, 'getChatSession'>;
  readonly prompting: Pick<PromptPlanPort, 'loadChatPromptContext' | 'resolveChatReplyGenerationPlan'>;
  readonly settings: GenerationSettingsSource;
  readonly tokenCounter: TokenCounter;
}

function withMessageOverrides(
  session: ChatSessionDto,
  overrides: ChatReplyPromptPreviewMessageOverride[] | undefined,
): ChatSessionDto {
  if (!overrides?.length) {
    return session;
  }

  const overrideMap = new Map<number, string>();
  for (const override of overrides) {
    if (override.messageIndex < 1 || override.messageIndex > session.messages.length) {
      throw new ChatMessageNotFoundError(session.chat.id, override.messageIndex);
    }
    overrideMap.set(override.messageIndex, override.content);
  }

  const nextMessages = session.messages.map((message, index) => {
    const content = overrideMap.get(index + 1);
    if (content === undefined) {
      return message;
    }
    return { ...message, content };
  });

  return {
    ...session,
    messages: nextMessages,
    chat: {
      ...session.chat,
      lastMessagePreview: deriveLastMessagePreview(nextMessages.at(-1)?.content),
    },
  };
}

function withDraftUserMessage(session: ChatSessionDto, draftUserMessage: string | undefined): ChatSessionDto {
  const normalizedDraft = draftUserMessage?.trim();

  if (!normalizedDraft) {
    return session;
  }

  const createdAt = new Date(0).toISOString();

  return {
    ...session,
    chat: {
      ...session.chat,
      messageCount: session.chat.messageCount + 1,
      lastMessagePreview: normalizedDraft,
    },
    messages: [
      ...session.messages,
      {
        attachments: [],
        reasoning: null,
        content: normalizedDraft,
        createdAt,
        id: `preview:${session.chat.id}`,
        role: 'user',
        stoppedAtTokenLimit: false,
      },
    ],
  };
}

export async function previewChatReplyPrompt(
  command: ChatReplyPromptPreviewCommand,
  dependencies: PreviewChatReplyPromptDependencies,
  options: GenerationOptions = {},
): Promise<ChatReplyPromptPreviewResponse> {
  const session = await dependencies.chats.getChatSession(command.chatId);

  if (!session) {
    throw new ChatNotFoundError(command.chatId);
  }

  const readiness = await getGenerationReadiness(dependencies);
  const { usability } = await dependencies.providers.getActiveProviderStatus();
  const { contextSize, model } = usability.ok ? usability.endpoint : { contextSize: null, model: null };
  const sessionWithOverrides = withMessageOverrides(session, command.messageOverrides);
  const sessionForPlan = withDraftUserMessage(sessionWithOverrides, command.draftUserMessage);
  const promptContext = await dependencies.prompting.loadChatPromptContext(sessionForPlan);
  const generationPlan = await dependencies.prompting.resolveChatReplyGenerationPlan({
    providerContextSize: contextSize,
    providerModelName: model,
    session: sessionForPlan,
    settings: dependencies.settings.getSettingsOverview(),
    signal: options.signal,
    subject: promptContext.subject,
    tokenCounter: dependencies.tokenCounter,
    triggeredLorebooks: promptContext.triggeredLorebooks,
  });
  const { systemMessageIncluded } = generationPlan.prompt.diagnostics;
  const systemMessageCount = systemMessageIncluded ? 1 : 0;

  return ChatReplyPromptPreviewResponseSchema.parse({
    chatId: command.chatId,
    diagnostics: {
      budgetStatus: generationPlan.prompt.diagnostics.budgetStatus,
      contextWindow: generationPlan.contextWindow,
      droppedLorebookEntryCount: generationPlan.prompt.diagnostics.droppedLorebookEntryCount,
      messageCount: generationPlan.providerRequest.messages.length,
      missingReferences: promptContext.missingReferences,
      promptSource: {
        kind: generationPlan.prompt.diagnostics.promptSource.kind,
      },
      renderer: generationPlan.prompt.diagnostics.renderer,
      systemMessageCount,
      systemPromptIncluded: systemMessageIncluded,
      systemPromptText: generationPlan.prompt.diagnostics.systemPromptText,
      tokenCountMethod: generationPlan.prompt.diagnostics.tokenCountMethod,
      tokenEstimate: generationPlan.prompt.diagnostics.tokenEstimate,
      transcriptMessageCount: generationPlan.providerRequest.messages.length - systemMessageCount,
      trimmedMessageCount: generationPlan.prompt.diagnostics.trimmedMessageCount,
    },
    effectiveSettings: {
      appliedChatOverrides: generationPlan.effectiveSettings.appliedChatOverrides,
      ignoredChatSamplerPresetId: generationPlan.effectiveSettings.ignoredChatSamplerPresetId,
      inheritedSamplerPreset: generationPlan.effectiveSettings.inheritedSamplerPreset,
      modelBindingPresetId: generationPlan.effectiveSettings.modelBindingPresetId,
      modelName: generationPlan.effectiveSettings.modelName,
      samplerPresetId: generationPlan.effectiveSettings.samplerPreset.id,
      samplerPresetName: generationPlan.effectiveSettings.samplerPreset.name,
      samplerPresetSource: generationPlan.effectiveSettings.samplerPresetSource,
      sampling: generationPlan.effectiveSettings.sampling,
    },
    provider: {
      contextSize,
      model,
      readiness,
    },
    request: {
      maxTokens: generationPlan.providerRequest.maxTokens,
      messages: generationPlan.providerRequest.messages,
      sampling: generationPlan.providerRequest.sampling,
    },
  });
}
