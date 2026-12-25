import { describe, expect, it } from 'vitest';

import { createDraftGenerationPorts, type DraftGenerationPorts } from '../../../test-support/draft-generation-ports.js';
import {
  completeDraftText,
  completeJsonDraft,
  type JsonDraftCompletionSpec,
  requireDraftText,
} from './draft-completion.js';
import { generateCharacterField } from './generate-character-field.js';
import { generateScenarioFirstMessage } from './generate-scenario-first-message.js';
import { ProviderGenerationError } from './generation-errors.js';

interface RecipeCommand {
  readonly dish: string;
}

const RECIPE: JsonDraftCompletionSpec<RecipeCommand> = {
  adjustSampling: (sampling, command) => ({ ...sampling, temperature: command.dish === 'уха' ? 1.5 : 0.1 }),
  expectedOutput: 'рецепта',
  maxTokens: 321,
  prompts: {
    en: { systemInstruction: 'You are a cook.', userPrompt: (command) => `Cook ${command.dish}.` },
    ru: {
      systemInstruction: 'Ты повар.',
      userPrompt: (command, context) => `Приготовь для ${context.userName}: ${command.dish}.`,
    },
  },
};

function portsWithReply(content: string): DraftGenerationPorts {
  const ports = createDraftGenerationPorts({
    preset: { temperature: 0.65, topP: 0.9 },
    profile: { responseLanguage: 'ru', userName: 'Оля' },
  });
  ports.client.reply({ content });

  return ports;
}

describe('completeDraftText', () => {
  it('asks in the profile language with the adjusted sampling and returns the reply as written', async () => {
    const { client, dependencies } = portsWithReply(' Сварить бульон. ');
    const controller = new AbortController();

    const { context, text } = await completeDraftText(RECIPE, { dish: 'уха' }, dependencies, {
      signal: controller.signal,
    });

    expect(text).toBe(' Сварить бульон. ');
    expect(context.userName).toBe('Оля');
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0]).toMatchObject({
      maxTokens: 321,
      messages: [
        { role: 'system', parts: [{ type: 'text', text: 'Ты повар.' }] },
        { role: 'user', parts: [{ type: 'text', text: 'Приготовь для Оля: уха.' }] },
      ],
      sampling: { temperature: 1.5, topP: 0.9 },
    });
    expect(client.requests[0]?.signal).toBe(controller.signal);
  });

  it('does not ask the client to refuse a reply cut at the token limit', async () => {
    const { client, dependencies } = portsWithReply('Сварить');

    await completeDraftText(RECIPE, { dish: 'уха' }, dependencies);

    expect(client.requests[0]?.requireCompleteReply).toBeUndefined();
  });
});

describe('completeJsonDraft', () => {
  it('requires a complete reply and reads the JSON object out of it', async () => {
    const { client, dependencies } = portsWithReply('Вот рецепт: {"name": "Уха", "steps": 3}');

    const { record } = await completeJsonDraft(RECIPE, { dish: 'уха' }, dependencies);

    expect(record).toEqual({ name: 'Уха', steps: 3 });
    expect(client.requests[0]?.requireCompleteReply).toBe(true);
  });

  it('refuses model output that is JSON but not an object, naming what was expected', async () => {
    const { dependencies } = portsWithReply('["Уха", {"steps": 3}]');

    await expect(completeJsonDraft(RECIPE, { dish: 'уха' }, dependencies)).rejects.toThrow(
      new ProviderGenerationError('Модель вернула JSON неожиданной формы вместо рецепта. Попробуйте ещё раз.'),
    );
  });
});

describe('requireDraftText', () => {
  it('passes text through unchanged, spaces included', () => {
    expect(requireDraftText(' Уха ', 'рецепт без названия')).toBe(' Уха ');
  });

  it.each(['', ' \n\t'])('refuses blank text %j as a failed generation, naming what is missing', (value) => {
    expect(() => requireDraftText(value, 'рецепт без названия')).toThrow(
      new ProviderGenerationError('Модель вернула рецепт без названия. Попробуйте ещё раз.'),
    );
  });
});

describe('the plain-text drafts', () => {
  it('names the empty character field', async () => {
    const { dependencies } = portsWithReply(' \n ');

    await expect(generateCharacterField({ current: {}, field: 'name' }, dependencies)).rejects.toThrow(
      new ProviderGenerationError('Модель вернула пустое значение поля персонажа. Попробуйте ещё раз.'),
    );
  });

  it('names the empty scenario first message', async () => {
    const { dependencies } = portsWithReply(' \n ');

    await expect(generateScenarioFirstMessage({ concept: 'Рынок' }, dependencies)).rejects.toThrow(
      new ProviderGenerationError('Модель вернула пустое первое сообщение сценария. Попробуйте ещё раз.'),
    );
  });
});
