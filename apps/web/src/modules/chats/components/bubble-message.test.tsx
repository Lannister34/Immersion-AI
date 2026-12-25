import { act, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { buildChatMessage } from '../../../test-support/chat-session-fixture';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { DEFAULT_MESSAGE_FORMATTING } from '../view-models/message-content';
import { BubbleMessage, type BubbleMessageProps } from './bubble-message';

const resolved = (): Promise<void> => Promise.resolve();

interface EditableBubbleProps extends Partial<BubbleMessageProps> {}

function EditableBubble(props: EditableBubbleProps) {
  const [isEditing, setIsEditing] = useState(false);

  return (
    <BubbleMessage
      branchTitleDefault="Чат (ветка)"
      canChangeMessages={!isEditing}
      canRegenerate={false}
      characterAvatarUrl={null}
      formatting={DEFAULT_MESSAGE_FORMATTING}
      hasSubmittedEdit={false}
      isEditing={isEditing}
      message={buildChatMessage({ content: 'Привет, капитан' })}
      onBranch={resolved}
      onDelete={resolved}
      onEndEdit={() => setIsEditing(false)}
      onRegenerate={resolved}
      onSave={resolved}
      onStartEdit={() => setIsEditing(true)}
      showReasoning={false}
      time="12:00"
      who="Миша"
      {...props}
    />
  );
}

function rowPin(container: HTMLElement): string | null | undefined {
  return container.querySelector('.bubble-row')?.getAttribute('data-actions');
}

describe('BubbleMessage', () => {
  it('shows a system line as plain text with no speaker and no actions', async () => {
    await renderWithProviders(
      <EditableBubble message={buildChatMessage({ content: '*Наступила ночь*', role: 'system' })} />,
    );

    expect(screen.getByText('*Наступила ночь*')).toBeTruthy();
    expect(screen.queryByText('Миша')).toBeNull();
    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('swaps the text and its actions for an editor that starts from the message text each time', async () => {
    const { container } = await renderWithProviders(<EditableBubble />);
    expect(rowPin(container)).toBe('auto');

    fireEvent.click(screen.getByRole('button', { name: 'Редактировать' }));
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'Привет, капитан');
    expect(screen.queryByRole('button', { name: 'Копировать' })).toBeNull();
    expect(rowPin(container)).toBe('pinned');

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Черновик' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отменить' }));
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Редактировать' }));
    expect(screen.getByRole('textbox')).toHaveProperty('value', 'Привет, капитан');
  });

  it('shows why a delete failed until the message is edited', async () => {
    await renderWithProviders(<EditableBubble onDelete={() => Promise.reject(new Error('socket hang up'))} />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Удалить сообщение' }));
    });
    expect(screen.getByText('Не удалось удалить сообщение.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Редактировать' }));
    expect(screen.queryByText('Не удалось удалить сообщение.')).toBeNull();
  });

  it('keeps the actions pinned while a branch is named, and the typed title across an edit', async () => {
    const { container } = await renderWithProviders(<EditableBubble />);
    fireEvent.click(screen.getByRole('button', { name: 'Разветвить с этой реплики' }));
    expect(rowPin(container)).toBe('pinned');
    fireEvent.change(screen.getByPlaceholderText('Название ветки'), { target: { value: 'Буря' } });

    fireEvent.click(screen.getByRole('button', { name: 'Редактировать' }));
    expect(screen.queryByPlaceholderText('Название ветки')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Отменить' }));

    expect(screen.getByPlaceholderText('Название ветки')).toHaveProperty('value', 'Буря');
  });
});
