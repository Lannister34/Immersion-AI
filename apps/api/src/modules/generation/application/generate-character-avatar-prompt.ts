import {
  type CharacterDraftFields,
  type GenerateCharacterAvatarPromptCommand,
  type GenerateCharacterAvatarPromptResponse,
  GenerateCharacterAvatarPromptResponseSchema,
} from '@immersion/contracts/generation';

import { normalizeDraftText, resolveDraftGenerationContext } from './draft-generation-support.js';
import { ProviderGenerationError } from './generation-errors.js';
import type { DraftGenerationDependencies, GenerationOptions } from './generation-ports.js';
import { asJsonRecord, extractJsonFromModelOutput } from './model-json-output.js';
import { SKIP_THINKING_SERVER_EXTENSIONS } from './skip-thinking-server-extensions.js';

const AVATAR_PROMPT_MAX_TOKENS = 512;
const AVATAR_PROMPT_MAX_LENGTH = 2_000;

const AVATAR_PROMPT_SYSTEM_INSTRUCTION =
  'You are an expert at writing Stable Diffusion image generation prompts. Return ONLY valid JSON.';

function buildAvatarPromptUserMessage(card: CharacterDraftFields): string {
  return `Generate a Stable Diffusion portrait prompt for this character:
Name: ${card.name ?? ''}
Description: ${card.description ?? ''}
Personality: ${card.personality ?? ''}

Return JSON:
{
  "prompt": "comma-separated SD tags: subject description, art style (anime/realistic), quality tags like (masterpiece, best quality, detailed), lighting, colors"
}`;
}

export async function generateCharacterAvatarPrompt(
  command: GenerateCharacterAvatarPromptCommand,
  dependencies: DraftGenerationDependencies,
  options: GenerationOptions = {},
): Promise<GenerateCharacterAvatarPromptResponse> {
  const context = await resolveDraftGenerationContext(dependencies);
  const completion = await dependencies.chatCompletionClient.completeChat({
    endpoint: context.endpoint,
    maxTokens: AVATAR_PROMPT_MAX_TOKENS,
    messages: [
      {
        role: 'system',
        content: AVATAR_PROMPT_SYSTEM_INSTRUCTION,
      },
      {
        role: 'user',
        content: buildAvatarPromptUserMessage(command.card),
      },
    ],
    requireCompleteReply: true,
    sampling: context.sampling,
    serverExtensions: SKIP_THINKING_SERVER_EXTENSIONS,
    signal: options.signal,
  });
  const record = asJsonRecord(extractJsonFromModelOutput(completion.content), 'промпта для аватара');
  const prompt = normalizeDraftText(record.prompt ?? record.positive, AVATAR_PROMPT_MAX_LENGTH);

  if (prompt.length === 0) {
    throw new ProviderGenerationError('Модель вернула пустой промпт для аватара. Попробуйте ещё раз.');
  }

  return GenerateCharacterAvatarPromptResponseSchema.parse({ prompt });
}
