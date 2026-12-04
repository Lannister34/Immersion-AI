import type { ChatSummaryDto } from '@immersion/contracts/chats';
import type { LibraryPromptSummaryDto } from '@immersion/contracts/prompt-library';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { ChatListScreen } from './chat-list-screen';

const LIBRARY_PROMPT: LibraryPromptSummaryDto = {
  builtIn: true,
  id: 'builtin-game-master-by-image',
  keepWorldNotes: false,
  name: 'Гейм-мастер по картинке',
  preview: 'Встроенный текст.',
  revision: '2222222222222222',
  updatedAt: null,
};

const CREATED_CHAT: ChatSummaryDto = {
  characterAvatarUrl: null,
  characterId: null,
  characterName: null,
  createdAt: '2026-12-02T10:00:00.000Z',
  id: 'chat-1',
  lastMessagePreview: null,
  lorebookIds: [],
  messageCount: 0,
  scenarioId: null,
  scenarioName: null,
  title: 'Гейм-мастер по картинке',
  updatedAt: '2026-12-02T10:00:00.000Z',
};

describe('ChatListScreen', () => {
  it('creates a chat from the library prompt chosen in «С промптом…» and opens it', async () => {
    const created: unknown[] = [];
    stubFetch().mockImplementation((input, init) => {
      const url = String(input);
      if (url.startsWith('/api/prompt-library')) return Promise.resolve(Response.json({ items: [LIBRARY_PROMPT] }));
      if (init?.method === 'POST' && typeof init.body === 'string') {
        created.push(JSON.parse(init.body));
        return Promise.resolve(Response.json({ chat: CREATED_CHAT }, { status: 201 }));
      }
      return Promise.resolve(Response.json({ items: [] }));
    });
    const { router } = await renderWithProviders(<ChatListScreen characterFilter={null} />);

    fireEvent.change(await screen.findByLabelText('Новый чат с промптом из библиотеки'), {
      target: { value: LIBRARY_PROMPT.id },
    });
    expect(created).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Начать' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/chat/chat-1'));
    expect(created).toEqual([{ systemPromptId: LIBRARY_PROMPT.id }]);
  });
});
