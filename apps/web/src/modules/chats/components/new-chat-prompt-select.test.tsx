import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { NewChatPromptSelect } from './new-chat-prompt-select';

const ITEMS = [
  {
    builtIn: true,
    id: 'builtin-game-master-by-image',
    keepWorldNotes: false,
    name: 'Гейм-мастер по картинке',
    preview: 'Встроенный текст.',
    revision: '2222222222222222',
    updatedAt: null,
  },
];

describe('NewChatPromptSelect', () => {
  it('starts a chat with the chosen prompt only on a click', async () => {
    stubFetch().mockImplementation(() => Promise.resolve(Response.json({ items: ITEMS })));
    const onStart = vi.fn();
    await renderWithProviders(<NewChatPromptSelect disabled={false} onStart={onStart} />);

    const select = await screen.findByLabelText('Новый чат с промптом из библиотеки');
    expect(screen.queryByRole('button', { name: 'Начать' })).toBeNull();
    fireEvent.change(select, { target: { value: 'builtin-game-master-by-image' } });
    expect(onStart).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Начать' }));
    expect(onStart).toHaveBeenCalledWith('builtin-game-master-by-image');
  });

  it('shows nothing while the library is empty', async () => {
    stubFetch().mockImplementation(() => Promise.resolve(Response.json({ items: [] })));
    const { container, queryClient } = await renderWithProviders(
      <NewChatPromptSelect disabled={false} onStart={vi.fn()} />,
    );

    await waitFor(() => expect(queryClient.getQueryState(['prompt-library', 'list'])?.status).toBe('success'));
    expect(container.querySelector('select')).toBeNull();
  });
});
