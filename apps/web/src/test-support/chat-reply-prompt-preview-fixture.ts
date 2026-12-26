import type { ReplyTokenLimit } from '@immersion/contracts/fields';
import {
  type ChatReplyPromptPreviewResponse,
  ChatReplyPromptPreviewResponseSchema,
  type ContextBudgetStatus,
  type GenerationReadinessResponse,
  type PromptContextWindow,
} from '@immersion/contracts/generation';

export interface ChatReplyPromptPreviewFixture {
  budgetStatus: ContextBudgetStatus;
  contextWindow?: PromptContextWindow;
  maxContextLength: number;
  maxTokens: ReplyTokenLimit;
  readiness?: GenerationReadinessResponse;
  replyReservation?: number;
  transcriptMessageCount: number;
  trimmedMessageCount: number;
  finalTotal?: number;
  worldNotesTokens?: number;
}

export function buildChatReplyPromptPreview(fixture: ChatReplyPromptPreviewFixture): ChatReplyPromptPreviewResponse {
  const sampling = {
    minP: 0.02,
    presencePenalty: 0,
    repeatPenalty: 1.05,
    repeatPenaltyRange: 2048,
    temperature: 1,
    topK: 0,
    topP: 1,
  };
  const noOverrides = {
    contextTrimStrategy: false,
    maxContextLength: false,
    maxTokens: false,
    minP: false,
    presencePenalty: false,
    repeatPenalty: false,
    repeatPenaltyRange: false,
    temperature: false,
    topK: false,
    topP: false,
  };

  return ChatReplyPromptPreviewResponseSchema.parse({
    chatId: 'nochnaya-gavan',
    diagnostics: {
      budgetStatus: fixture.budgetStatus,
      contextWindow: fixture.contextWindow ?? { pendingSize: null, size: fixture.maxContextLength, source: 'preset' },
      droppedLorebookEntryCount: 0,
      messageCount: fixture.transcriptMessageCount + 1,
      missingReferences: { characterId: null, lorebookIds: [], scenarioId: null },
      promptSource: { kind: 'default-template' },
      renderer: {
        cyclicVariables: [],
        invalidVariableTemplates: [],
        truncatedExpansions: [],
        unknownConditions: [],
        unresolvedVariables: [],
      },
      systemMessageCount: 1,
      systemPromptIncluded: true,
      systemPromptText: 'Ты ведущий ночной гавани.',
      tokenCountMethod: 'exact',
      tokenEstimate: {
        finalTotal: fixture.finalTotal ?? 120,
        promptBudget: 1,
        replyReservation: fixture.replyReservation ?? (fixture.maxTokens === 'unlimited' ? 1024 : fixture.maxTokens),
        system: 80,
        transcriptAfterTrim: 40,
        transcriptBeforeTrim: 4000,
        worldNotes: fixture.worldNotesTokens ?? 0,
      },
      transcriptMessageCount: fixture.transcriptMessageCount,
      trimmedMessageCount: fixture.trimmedMessageCount,
    },
    effectiveSettings: {
      appliedChatOverrides: noOverrides,
      ignoredChatSamplerPresetId: null,
      inheritedSamplerPreset: { id: 'dolgiy', source: 'active_preset' },
      modelBindingPresetId: null,
      modelName: 'Модель-тест.gguf',
      samplerPresetId: 'dolgiy',
      samplerPresetName: 'Долгий разговор',
      samplerPresetSource: 'active_preset',
      sampling: {
        ...sampling,
        contextTrimStrategy: 'trim_middle',
        maxContextLength: fixture.maxContextLength,
        maxTokens: fixture.maxTokens,
      },
    },
    provider: {
      contextSize: fixture.contextWindow?.source === 'runtime' ? fixture.contextWindow.size : null,
      model: 'Модель-тест.gguf',
      readiness: fixture.readiness ?? {
        activeProvider: 'koboldcpp',
        issue: null,
        mode: 'builtin',
        runtime: null,
        status: 'ready',
        visionSupport: 'unknown',
      },
    },
    request: {
      maxTokens: fixture.maxTokens === 'unlimited' ? null : fixture.maxTokens,
      messages: [
        { content: 'Ты капитан шхуны.', role: 'system' },
        { content: 'Держим курс на маяк.', role: 'user' },
      ],
      sampling,
    },
  });
}
