import {
  type GenerateCharacterAvatarPromptCommand,
  type GenerateCharacterAvatarPromptResponse,
  GenerateCharacterAvatarPromptResponseSchema,
} from '@immersion/contracts/generation';

import {
  completeJsonDraft,
  type DraftPrompt,
  type JsonDraftCompletionSpec,
  requireDraftText,
} from './draft-completion.js';
import { normalizeDraftText } from './draft-generation-support.js';
import type { DraftGenerationDependencies, GenerationOptions } from './generation-ports.js';

const AVATAR_PROMPT_MAX_LENGTH = 2_000;

const ENGLISH_AVATAR_PROMPT: DraftPrompt<GenerateCharacterAvatarPromptCommand> = {
  systemInstruction: 'You are an expert at writing Stable Diffusion image generation prompts. Return ONLY valid JSON.',
  userPrompt: (command) => `Generate a Stable Diffusion portrait prompt for this character:
Name: ${command.card.name ?? ''}
Description: ${command.card.description ?? ''}
Personality: ${command.card.personality ?? ''}

Return JSON:
{
  "prompt": "comma-separated SD tags: subject description, art style (anime/realistic), quality tags like (masterpiece, best quality, detailed), lighting, colors"
}`,
};

const CHARACTER_AVATAR_PROMPT: JsonDraftCompletionSpec<GenerateCharacterAvatarPromptCommand> = {
  expectedOutput: 'промпта для аватара',
  maxTokens: 512,
  prompts: { en: ENGLISH_AVATAR_PROMPT, ru: ENGLISH_AVATAR_PROMPT },
};

export async function generateCharacterAvatarPrompt(
  command: GenerateCharacterAvatarPromptCommand,
  dependencies: DraftGenerationDependencies,
  options: GenerationOptions = {},
): Promise<GenerateCharacterAvatarPromptResponse> {
  const { record } = await completeJsonDraft(CHARACTER_AVATAR_PROMPT, command, dependencies, options);
  const prompt = requireDraftText(
    normalizeDraftText(record.prompt ?? record.positive, AVATAR_PROMPT_MAX_LENGTH),
    'пустой промпт для аватара',
  );

  return GenerateCharacterAvatarPromptResponseSchema.parse({ prompt });
}
