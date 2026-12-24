import { describe, expect, it } from 'vitest';

import { resolveFinishReason } from './resolve-finish-reason.js';

describe('resolveFinishReason', () => {
  it.each([
    ['length', 'Оборванный отв'],
    ['length', ''],
    ['content_filter', 'Начало'],
    ['content_filter', ''],
    ['stop', 'Готово.'],
  ] as const)('keeps the reason %s the provider gave for the content "%s"', (finishReason, content) => {
    expect(resolveFinishReason({ content, finishReason })).toBe(finishReason);
  });

  it.each([
    'stop',
    null,
  ] as const)('reports length for a reply without content whose provider said %s, since the nodes read it as spent on thinking', (finishReason) => {
    expect(resolveFinishReason({ content: '', finishReason })).toBe('length');
  });

  it('reports stop for a reply with content whose provider gave no known reason', () => {
    expect(resolveFinishReason({ content: 'Готово.', finishReason: null })).toBe('stop');
  });
});
