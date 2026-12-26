import { describe, expect, it } from 'vitest';

import { type PromptLorebookEntry, selectTriggeredLorebooks } from './select-triggered-lorebooks.js';

function entry(fields: Partial<PromptLorebookEntry>): PromptLorebookEntry {
  return { content: 'Статья.', enabled: true, keys: ['маяк'], priority: 0, ...fields };
}

function triggeredContents(entries: readonly PromptLorebookEntry[], text: string): string[] {
  return selectTriggeredLorebooks([{ entries, name: 'Мир' }], [{ content: text }]).flatMap((lorebook) =>
    lorebook.entries.map(({ content }) => content),
  );
}

function keyFiresOn(key: string, text: string): boolean {
  return triggeredContents([entry({ keys: [key] })], text).length > 0;
}

describe('selectTriggeredLorebooks', () => {
  it('a key in the 16th-last message fires and one only in the 17th-last does not', () => {
    const lorebooks = [{ entries: [entry({})], name: 'Мир' }];
    const messagesAfterKey = (count: number): { content: string }[] => [
      { content: 'Где маяк?' },
      ...Array.from({ length: count }, () => ({ content: '' })),
    ];

    expect(selectTriggeredLorebooks(lorebooks, messagesAfterKey(15))).toHaveLength(1);
    expect(selectTriggeredLorebooks(lorebooks, messagesAfterKey(16))).toEqual([]);
  });

  it('disabled entries, entries without text and entries without a filled key never fire', () => {
    const silent = [
      entry({ enabled: false }),
      entry({ content: ' \n ' }),
      entry({ keys: [] }),
      entry({ keys: ['', ' '] }),
    ];

    expect(triggeredContents(silent, 'Где маяк?')).toEqual([]);
  });

  it('nothing fires in a chat without messages', () => {
    expect(selectTriggeredLorebooks([{ entries: [entry({})], name: 'Мир' }], [])).toEqual([]);
  });

  it('entries of a lorebook are ordered by priority, and equal ones keep their order', () => {
    const entries = [
      entry({ content: 'Последняя.', priority: -1 }),
      entry({ content: 'Равная первая.' }),
      entry({ content: 'Равная вторая.' }),
      entry({ content: 'Главная.', priority: 100 }),
    ];

    expect(triggeredContents(entries, 'Где маяк?')).toEqual([
      'Главная.',
      'Равная первая.',
      'Равная вторая.',
      'Последняя.',
    ]);
  });

  it('lorebooks keep the order of the chat whatever their priorities, and a silent one is left out', () => {
    const selected = selectTriggeredLorebooks(
      [
        { entries: [entry({ priority: 1 })], name: 'Гавань' },
        { entries: [entry({ keys: ['дракон'], priority: 100 })], name: 'Тихая' },
        { entries: [entry({ priority: 100 })], name: 'Гавань' },
      ],
      [{ content: 'Где маяк?' }],
    );

    expect(selected).toEqual([
      { entries: [{ content: 'Статья.', keys: ['маяк'], priority: 1 }], name: 'Гавань' },
      { entries: [{ content: 'Статья.', keys: ['маяк'], priority: 100 }], name: 'Гавань' },
    ]);
  });

  it('matching ignores case and spaces around the key', () => {
    expect(keyFiresOn(' Дракон ', 'ДРАКОНОМ пугают детей')).toBe(true);
    expect(keyFiresOn('🐉 ДРАКОН', 'Вот он: 🐉 дракон!')).toBe(true);
  });

  it('ё and е are one letter, in the key and in the text', () => {
    expect(keyFiresOn('ёлка', 'Стоит елка.')).toBe(true);
    expect(keyFiresOn('елка', 'Стоит Ёлка.')).toBe(true);
    expect(keyFiresOn('ёлка', 'Стоит е\u0308лка.')).toBe(true);
    expect(keyFiresOn('Е\u0308лка', 'Стоит ёлка.')).toBe(true);
  });

  it('кот fires inside котёл under the substring rule', () => {
    expect(keyFiresOn('кот', 'На огне кипит котёл.')).toBe(true);
  });

  it('a key with pattern characters is matched as plain text', () => {
    expect(keyFiresOn('.*', 'Где маяк?')).toBe(false);
    expect(keyFiresOn('c++ (dev)', 'Пишу на C++ (dev).')).toBe(true);
  });

  it('a fired entry keeps its keys as they are written', () => {
    const [lorebook] = selectTriggeredLorebooks(
      [{ entries: [entry({ content: ' Ёлка до потолка.\n', keys: ['Ёлка', ' Хвоя '] })], name: 'Зимний лёд' }],
      [{ content: 'У нас елка.' }],
    );

    expect(lorebook).toEqual({
      entries: [{ content: 'Ёлка до потолка.', keys: ['Ёлка', ' Хвоя '], priority: 0 }],
      name: 'Зимний лёд',
    });
  });
});
