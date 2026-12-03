import type { ChatSummaryDto } from '@immersion/contracts/chats';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { useLibraryPromptChatStarter } from './use-library-prompt-chat-starter';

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
  title: 'Ведущий',
  updatedAt: '2026-12-02T10:00:00.000Z',
};

describe('useLibraryPromptChatStarter', () => {
  it('creates a chat from the prompt and opens it', async () => {
    const bodies: unknown[] = [];
    stubFetch().mockImplementation((_input, init) => {
      if (init?.method === 'POST' && typeof init.body === 'string') {
        bodies.push(JSON.parse(init.body));
        return Promise.resolve(Response.json({ chat: CREATED_CHAT }, { status: 201 }));
      }
      return Promise.resolve(Response.json({ items: [] }));
    });
    const { result, router } = await renderHookWithProviders(() => useLibraryPromptChatStarter());

    act(() => result.current.start('Ведущий.json'));

    await waitFor(() => expect(router.state.location.pathname).toBe('/chat/chat-1'));
    expect(bodies).toEqual([{ systemPromptId: 'Ведущий.json' }]);
  });

  it('reports which prompt failed to start a chat', async () => {
    stubFetch().mockImplementation(() =>
      Promise.resolve(Response.json({ code: 'library_prompt_not_found', message: 'gone' }, { status: 404 })),
    );
    const { result } = await renderHookWithProviders(() => useLibraryPromptChatStarter());

    act(() => result.current.start('Ведущий.json'));

    await waitFor(() => expect(result.current.failedPromptId).toBe('Ведущий.json'));
    expect(result.current.pendingPromptId).toBeNull();
    expect(result.current.error).toBeTruthy();
  });
});
