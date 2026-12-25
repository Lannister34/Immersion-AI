import type { LibraryPromptSummaryDto } from '@immersion/contracts/prompt-library';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { createEditorDraftStore } from '../../../shared/drafts/editor-draft-store';
import { apiProblemError } from '../../../test-support/api-problem-error';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import type { LibraryPromptChatStarter } from '../view-models/library-prompt-chat-starter';
import { LibraryPromptRow } from './library-prompt-row';

const PROMPT: LibraryPromptSummaryDto = {
  builtIn: false,
  id: 'Ведущий.json',
  keepWorldNotes: false,
  name: 'Ведущий',
  preview: 'Ты ведущий игры.',
  revision: '1111111111111111',
  updatedAt: '2026-12-01T10:00:00.000Z',
};

const BUILT_IN: LibraryPromptSummaryDto = {
  builtIn: true,
  id: 'builtin-game-master-by-image',
  keepWorldNotes: false,
  name: 'Гейм-мастер по картинке',
  preview: 'Встроенный текст.',
  revision: '2222222222222222',
  updatedAt: null,
};

interface RecordedRequest {
  body: unknown;
  method: string;
  url: string;
}

function idleStarter(overrides: Partial<LibraryPromptChatStarter> = {}): LibraryPromptChatStarter {
  return { error: null, failedPromptId: null, pendingPromptId: null, start: vi.fn(), ...overrides };
}

function serve(respond: (request: RecordedRequest) => Response): RecordedRequest[] {
  const requests: RecordedRequest[] = [];
  stubFetch().mockImplementation((input, init) => {
    const request = {
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      method: init?.method ?? 'GET',
      url: decodeURIComponent(String(input)),
    };
    requests.push(request);
    return Promise.resolve(respond(request));
  });
  return requests;
}

describe('LibraryPromptRow', () => {
  it('deletes a prompt after asking and forgets its unsaved editor draft', async () => {
    const requests = serve(() => new Response(null, { status: 204 }));
    const store = createEditorDraftStore();
    store.write('library-prompt', PROMPT.id, { name: 'Черновик' }, PROMPT.updatedAt);
    await renderWithProviders(<LibraryPromptRow chatStarter={idleStarter()} prompt={PROMPT} />, {
      editorDraftStore: store,
    });

    fireEvent.click(screen.getByTitle('Удалить промпт'));
    fireEvent.click(screen.getByText('Удалить'));

    await waitFor(() => expect(store.read('library-prompt', PROMPT.id)).toBeNull());
    expect(requests.filter((request) => request.method === 'DELETE').map((request) => request.url)).toEqual([
      `/api/prompt-library/${PROMPT.id}`,
    ]);
  });

  it('says why a delete failed', async () => {
    serve(() => Response.json({ code: 'library_prompt_unreadable', message: 'broken' }, { status: 500 }));
    await renderWithProviders(<LibraryPromptRow chatStarter={idleStarter()} prompt={PROMPT} />);

    fireEvent.click(screen.getByTitle('Удалить промпт'));
    fireEvent.click(screen.getByText('Удалить'));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Файл промпта повреждён, поэтому он не перезаписывается.',
    );
  });

  it('copies a prompt under a copy name and opens the copy', async () => {
    const requests = serve((request) => {
      if (request.method === 'POST') {
        return Response.json(
          { prompt: { ...PROMPT, createdAt: null, id: 'Ведущий (копия).json', name: 'Ведущий (копия)', text: 'Ты.' } },
          { status: 201 },
        );
      }
      return Response.json({ prompt: { ...PROMPT, createdAt: null, text: 'Ты ведущий игры.' } });
    });
    const { router } = await renderWithProviders(<LibraryPromptRow chatStarter={idleStarter()} prompt={PROMPT} />);

    fireEvent.click(screen.getByTitle('Сделать копию'));

    await waitFor(() => expect(router.state.location.pathname).toBe('/prompts/Ведущий (копия).json'));
    expect(requests.find((request) => request.method === 'POST')?.body).toEqual({
      keepWorldNotes: false,
      name: 'Ведущий (копия)',
      text: 'Ты ведущий игры.',
    });
  });

  it('says why a copy failed', async () => {
    serve(() => Response.json({ code: 'library_prompt_not_found', message: 'gone' }, { status: 404 }));
    await renderWithProviders(<LibraryPromptRow chatStarter={idleStarter()} prompt={PROMPT} />);

    fireEvent.click(screen.getByTitle('Сделать копию'));

    expect((await screen.findByRole('alert')).textContent).toBe('Такого промпта в библиотеке больше нет.');
  });

  it('starts a chat through the starter and shows only its own failure', async () => {
    serve(() => Response.json({ items: [] }));
    const start = vi.fn();
    const { rerender } = await renderWithProviders(
      <LibraryPromptRow chatStarter={idleStarter({ start })} prompt={PROMPT} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Начать чат' }));
    expect(start).toHaveBeenCalledWith(PROMPT.id);

    const error = apiProblemError(404, 'library_prompt_not_found', 'gone');
    rerender(<LibraryPromptRow chatStarter={idleStarter({ error, failedPromptId: 'другой.json' })} prompt={PROMPT} />);
    expect(screen.queryByRole('alert')).toBeNull();

    rerender(<LibraryPromptRow chatStarter={idleStarter({ error, failedPromptId: PROMPT.id })} prompt={PROMPT} />);
    expect(screen.getByRole('alert').textContent).toBe('Такого промпта в библиотеке больше нет.');
  });

  it('offers no delete for a built-in prompt', async () => {
    serve(() => Response.json({ items: [] }));
    await renderWithProviders(<LibraryPromptRow chatStarter={idleStarter()} prompt={BUILT_IN} />);

    expect(screen.queryByTitle('Удалить промпт')).toBeNull();
    expect(screen.getByTitle('Сделать копию')).toBeTruthy();
  });
});
