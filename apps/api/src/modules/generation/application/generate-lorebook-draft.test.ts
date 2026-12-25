import { describe, expect, it } from 'vitest';

import { createDraftGenerationPorts, type DraftGenerationPorts } from '../../../test-support/draft-generation-ports.js';
import { generateLorebookDraft } from './generate-lorebook-draft.js';
import { ProviderGenerationError } from './generation-errors.js';

function createPorts(): DraftGenerationPorts {
  return createDraftGenerationPorts({
    preset: { temperature: 0.65 },
    profile: { responseLanguage: 'ru', userName: 'Алексей' },
  });
}

function fenced(json: object): string {
  return `Вот лорбук:\n\`\`\`json\n${JSON.stringify(json, null, 2)}\n\`\`\`\nВ записях подставляй {{user}}.`;
}

function entry(index: number): object {
  return { comment: `Запись ${index}`, content: `Факт о мире номер ${index}.`, keys: [`ключ${index}`] };
}

describe('generateLorebookDraft', () => {
  it('parses entries from fenced model JSON', async () => {
    const { client, dependencies, endpoint } = createPorts();
    const controller = new AbortController();
    client.reply({
      content: fenced({
        entries: [
          { comment: 'Столица', content: 'Город на семи холмах.', keys: ['столица', 'город'] },
          { content: 'Глину везут из карьера за маяком.', key: 'глина' },
          { comment: 'Пустая', content: '   ', keys: ['пусто'] },
        ],
        name: 'Приморье',
      }),
    });

    const draft = await generateLorebookDraft({ concept: 'Приморский город гончаров', entryCount: 3 }, dependencies, {
      signal: controller.signal,
    });

    expect(draft).toEqual({
      entries: [
        { comment: 'Столица', content: 'Город на семи холмах.', keys: ['столица', 'город'] },
        { content: 'Глину везут из карьера за маяком.', keys: ['глина'] },
      ],
      name: 'Приморье',
    });
    expect(client.requests).toHaveLength(1);
    expect(client.requests[0]).toMatchObject({
      endpoint,
      requireCompleteReply: true,
      sampling: { temperature: 0.65 },
    });
    expect(client.requests[0]?.signal).toBe(controller.signal);
  });

  it('caps the entry count at 20', async () => {
    const { client, dependencies } = createPorts();
    client.reply({
      content: fenced({ entries: Array.from({ length: 25 }, (_, index) => entry(index + 1)), name: 'Большой мир' }),
    });

    const draft = await generateLorebookDraft({ concept: 'Огромный мир', entryCount: 20 }, dependencies);

    expect(draft.entries).toHaveLength(20);
    expect(draft.entries.at(-1)).toEqual(entry(20));
  });

  it('reports unusable model output as ProviderGenerationError', async () => {
    const { client, dependencies } = createPorts();
    client
      .reply({ content: 'Извините, я не могу составить лорбук.' })
      .reply({ content: fenced({ entries: [{ content: '', keys: ['пусто'] }], name: 'Пустой мир' }) });

    await expect(generateLorebookDraft({ concept: 'Мир', entryCount: 3 }, dependencies)).rejects.toBeInstanceOf(
      ProviderGenerationError,
    );
    await expect(generateLorebookDraft({ concept: 'Мир', entryCount: 3 }, dependencies)).rejects.toThrow(
      new ProviderGenerationError('Модель вернула черновик лорбука без пригодных записей. Попробуйте ещё раз.'),
    );
  });
});
