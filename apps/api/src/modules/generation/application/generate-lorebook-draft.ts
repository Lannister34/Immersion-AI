import {
  LOREBOOK_ENTRY_CONTENT_MAX_LENGTH,
  LOREBOOK_ENTRY_KEY_MAX_COUNT,
  LOREBOOK_ENTRY_KEY_MAX_LENGTH,
  LOREBOOK_NAME_MAX_LENGTH,
} from '@immersion/contracts/fields';
import {
  type GeneratedLorebookEntryDraft,
  type GenerateLorebookDraftCommand,
  type GenerateLorebookDraftResponse,
  GenerateLorebookDraftResponseSchema,
} from '@immersion/contracts/generation';

import { completeJsonDraft, type JsonDraftCompletionSpec, requireDraftText } from './draft-completion.js';
import { normalizeDraftText } from './draft-generation-support.js';
import { ProviderGenerationError } from './generation-errors.js';
import type { DraftGenerationDependencies, GenerationOptions } from './generation-ports.js';
import { isJsonRecord } from './model-json-output.js';

const LOREBOOK_DRAFT_ENTRY_MAX_COUNT = 20;

const LOREBOOK_DRAFT: JsonDraftCompletionSpec<GenerateLorebookDraftCommand> = {
  expectedOutput: 'черновика лорбука',
  maxTokens: 3000,
  prompts: {
    en: {
      systemInstruction:
        'You are a worldbuilding assistant. Generate world info entries for a roleplay lorebook. Return ONLY valid JSON.',
      userPrompt: (
        command,
        context,
      ) => `Create a lorebook with ${command.entryCount} world info entries for this setting: ${command.concept}

Return a JSON object:
{
  "name": "Short lorebook title",
  "entries": [
    {
      "keys": ["keyword1", "keyword2"],
      "comment": "Entry title/description (short, like 'Capital City' or 'Magic System')",
      "content": "2-4 sentences of lore content that gets injected when keywords appear in chat"
    }
  ]
}

Each entry should cover a distinct aspect of the world. Cover: locations, factions, characters, history, technology/magic, culture. ${context.languageSentence}`,
    },
    ru: {
      systemInstruction:
        'Ты — помощник по построению миров. Генерируй записи лорбука для ролевой игры. Возвращай ТОЛЬКО валидный JSON.',
      userPrompt: (
        command,
        context,
      ) => `Создай лорбук с ${command.entryCount} записями для этого сеттинга: ${command.concept}

Верни JSON-объект:
{
  "name": "Короткое название лорбука",
  "entries": [
    {
      "keys": ["ключевое_слово1", "ключевое_слово2"],
      "comment": "Краткий заголовок записи (например: 'Столица', 'Система магии')",
      "content": "2-4 предложения лора, которые подставляются в чат при появлении ключевых слов"
    }
  ]
}

Каждая запись должна покрывать отдельный аспект мира: локации, фракции, персонажи, история, технологии/магия, культура. ${context.languageSentence}`,
    },
  },
};

function normalizeEntryKeys(entry: Record<string, unknown>): string[] {
  const rawKeys = entry.keys ?? entry.key;
  const keyValues = Array.isArray(rawKeys) ? rawKeys : [rawKeys];
  const keys: string[] = [];

  for (const keyValue of keyValues) {
    const key = normalizeDraftText(keyValue, LOREBOOK_ENTRY_KEY_MAX_LENGTH);

    if (key.length > 0 && !keys.includes(key)) {
      keys.push(key);
    }

    if (keys.length >= LOREBOOK_ENTRY_KEY_MAX_COUNT) {
      break;
    }
  }

  return keys;
}

function normalizeLorebookEntries(parsed: Record<string, unknown>): GeneratedLorebookEntryDraft[] {
  const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
  const entries: GeneratedLorebookEntryDraft[] = [];

  for (const rawEntry of rawEntries) {
    if (!isJsonRecord(rawEntry)) {
      continue;
    }

    const content = normalizeDraftText(rawEntry.content, LOREBOOK_ENTRY_CONTENT_MAX_LENGTH);

    if (content.length === 0) {
      continue;
    }

    const comment = normalizeDraftText(rawEntry.comment, 200);

    entries.push({
      ...(comment.length > 0 ? { comment } : {}),
      content,
      keys: normalizeEntryKeys(rawEntry),
    });

    if (entries.length >= LOREBOOK_DRAFT_ENTRY_MAX_COUNT) {
      break;
    }
  }

  return entries;
}

export async function generateLorebookDraft(
  command: GenerateLorebookDraftCommand,
  dependencies: DraftGenerationDependencies,
  options: GenerationOptions = {},
): Promise<GenerateLorebookDraftResponse> {
  const { record } = await completeJsonDraft(LOREBOOK_DRAFT, command, dependencies, options);
  const name = requireDraftText(
    normalizeDraftText(record.name, LOREBOOK_NAME_MAX_LENGTH),
    'черновик лорбука без названия',
  );
  const entries = normalizeLorebookEntries(record);

  if (entries.length === 0) {
    throw new ProviderGenerationError('Модель вернула черновик лорбука без пригодных записей. Попробуйте ещё раз.');
  }

  return GenerateLorebookDraftResponseSchema.parse({
    entries,
    name,
  });
}
