import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { DEFAULT_MESSAGE_FORMATTING } from '../view-models/message-content';
import { BubbleMessage } from './bubble-message';

const resolved = (): Promise<void> => Promise.resolve();
const ignore = (): void => undefined;

describe('BubbleMessage edit form', () => {
  it('keeps its footer still while typing: no live character or token count and no estimate request', async () => {
    const { queryClient } = await renderWithProviders(
      <BubbleMessage
        attachments={[]}
        branchTitleDefault="Чат (ветка)"
        canChangeMessages
        canRegenerate={false}
        characterAvatarUrl={null}
        formatting={DEFAULT_MESSAGE_FORMATTING}
        isEditing
        isSystem={false}
        isUser
        onBranch={resolved}
        onDelete={resolved}
        onEndEdit={ignore}
        onRegenerate={resolved}
        onSave={resolved}
        onStartEdit={ignore}
        reasoning={null}
        showReasoning={false}
        stoppedAtTokenLimit={false}
        text="Привет, капитан"
        time="12:00"
        who="Миша"
      />,
    );

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Привет, капитан! Держим курс на север.' } });

    expect(screen.queryByText(/симв\./)).toBeNull();
    expect(screen.queryByText(/ток\./)).toBeNull();
    expect(screen.queryByText('пересчёт…')).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Сохранить' }).hasAttribute('disabled')).toBe(false);
  });
});
