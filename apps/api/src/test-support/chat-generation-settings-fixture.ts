import type { ChatGenerationSettingsDto } from '@immersion/contracts/chats';

export function chatGenerationSettingsFixture(
  overrides: Partial<ChatGenerationSettingsDto> = {},
): ChatGenerationSettingsDto {
  return {
    additionalInstructions: null,
    samplerPresetId: null,
    sampling: {
      contextTrimStrategy: null,
      maxContextLength: null,
      maxTokens: null,
      minP: null,
      presencePenalty: null,
      repeatPenalty: null,
      repeatPenaltyRange: null,
      temperature: null,
      topK: null,
      topP: null,
    },
    systemPrompt: null,
    systemPromptOrigin: null,
    ...overrides,
  };
}
