import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { offeredVariables } from '../../../test-support/offered-variables';
import { newEditorEntry } from '../forms/editor-entry';
import { LorebookEntryCard } from './lorebook-entry-card';

describe('LorebookEntryCard', () => {
  it('offers and highlights no variable, because the engine never renders the text of an entry', () => {
    const { container } = render(
      <LorebookEntryCard
        busy={false}
        entry={newEditorEntry('{{user}} ждёт {{char}}.', ['маяк'])}
        index={0}
        onChange={vi.fn()}
        onRemove={vi.fn()}
      />,
    );
    const content = screen.getByLabelText<HTMLTextAreaElement>('Контекст');

    expect(content.value).toBe('{{user}} ждёт {{char}}.');
    expect(offeredVariables(content)).toEqual([]);
    expect(container.querySelectorAll('mark')).toHaveLength(0);
  });
});
