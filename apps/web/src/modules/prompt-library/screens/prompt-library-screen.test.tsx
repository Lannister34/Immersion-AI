import type { LibraryPromptSummaryDto } from '@immersion/contracts/prompt-library';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import type { LibraryPromptChatStarter } from '../view-models/library-prompt-chat-starter';
import { PromptLibraryScreen } from './prompt-library-screen';

const LISTED: LibraryPromptSummaryDto = {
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
}

const STARTER: LibraryPromptChatStarter = { error: null, failedPromptId: null, pendingPromptId: null, start: vi.fn() };

function serve(): RecordedRequest[] {
  const requests: RecordedRequest[] = [];
  stubFetch().mockImplementation((_input, init) => {
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as { name: string; text: string }) : undefined;
    requests.push({ body, method });
    if (method === 'POST' && body) {
      const id = `${body.name}.json`;
      return Promise.resolve(
        Response.json(
          {
            prompt: {
              builtIn: false,
              createdAt: null,
              id,
              keepWorldNotes: false,
              name: body.name,
              revision: '3333333333333333',
              text: body.text,
              updatedAt: null,
            },
          },
          { status: 201 },
        ),
      );
    }
    return Promise.resolve(Response.json({ items: [LISTED] }));
  });
  return requests;
}

function importInput(): HTMLInputElement {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('no import input');
  return input;
}

describe('PromptLibraryScreen', () => {
  it('imports a text file as a prompt named after the file and opens it', async () => {
    const requests = serve();
    const { router } = await renderWithProviders(<PromptLibraryScreen chatStarter={STARTER} />);
    await screen.findByText('Гейм-мастер по картинке');

    const file = new File(['Ты рассказчик нуара.'], 'Нуар.txt', { type: 'text/plain' });
    fireEvent.change(importInput(), { target: { files: [file] } });

    await waitFor(() => expect(router.state.location.pathname).toBe('/prompts/Нуар.json'));
    expect(requests.find((request) => request.method === 'POST')?.body).toEqual({
      keepWorldNotes: false,
      name: 'Нуар',
      text: 'Ты рассказчик нуара.',
    });
  });

  it('says what is malformed in the text of a refused file', async () => {
    const message = 'Ошибка в поле «Текст промпта» в библиотеке: блок {{#if …}} не закрыт — добавьте {{/if}}.';
    stubFetch().mockImplementation(async (_input, init) =>
      init?.method === 'POST'
        ? Response.json({ code: 'invalid_prompt_template', message }, { status: 422 })
        : Response.json({ items: [LISTED] }),
    );
    await renderWithProviders(<PromptLibraryScreen chatStarter={STARTER} />);
    await screen.findByText('Гейм-мастер по картинке');

    const file = new File(['Ты {{#if user}}рассказчик.'], 'Нуар.txt', { type: 'text/plain' });
    fireEvent.change(importInput(), { target: { files: [file] } });

    expect(await screen.findByText(message)).toBeDefined();
  });

  it('refuses a malformed .json file without calling the API', async () => {
    const requests = serve();
    await renderWithProviders(<PromptLibraryScreen chatStarter={STARTER} />);
    await screen.findByText('Гейм-мастер по картинке');

    fireEvent.change(importInput(), { target: { files: [new File(['{ не json'], 'Сломанный.json')] } });

    expect((await screen.findByRole('alert')).textContent).toBe('Файл .json не читается: проверьте, что это JSON.');
    expect(requests.filter((request) => request.method === 'POST')).toEqual([]);
  });

  it('refuses a file too large to be a prompt before reading it', async () => {
    const requests = serve();
    await renderWithProviders(<PromptLibraryScreen chatStarter={STARTER} />);
    await screen.findByText('Гейм-мастер по картинке');

    const file = new File(['x'.repeat(512 * 1024 + 1)], 'Огромный.txt', { type: 'text/plain' });
    fireEvent.change(importInput(), { target: { files: [file] } });

    expect((await screen.findByRole('alert')).textContent).toBe('Файл больше 512 КБ — это не похоже на промпт.');
    expect(requests.filter((request) => request.method === 'POST')).toEqual([]);
  });

  it('finds a prompt by the start of its text, which is all the list holds of it', async () => {
    serve();
    await renderWithProviders(<PromptLibraryScreen chatStarter={STARTER} />);
    await screen.findByText('Гейм-мастер по картинке');
    const search = screen.getByPlaceholderText('Имя или начало текста…');

    fireEvent.change(search, { target: { value: 'ВСТРОЕННЫЙ' } });
    expect(screen.getByText('Гейм-мастер по картинке')).toBeDefined();

    fireEvent.change(search, { target: { value: 'детектив' } });
    expect(screen.getByText('Поиск не дал совпадений по имени или началу текста.')).toBeDefined();
  });
});

describe('PromptLibraryScreen load failure', () => {
  it('loads the list again when the retry is pressed', async () => {
    let failuresLeft = 1;
    stubFetch().mockImplementation(async (input) => {
      if (!String(input).startsWith('/api/prompt-library')) return Response.json({ items: [] });
      if (failuresLeft === 0) return Response.json({ items: [LISTED] });
      failuresLeft -= 1;
      return Response.json({ code: 'internal_error', message: 'Unexpected error.' }, { status: 500 });
    });
    await renderWithProviders(<PromptLibraryScreen chatStarter={STARTER} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));

    expect(await screen.findByText('Гейм-мастер по картинке')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Не удалось загрузить промпты' })).toBeNull();
  });
});
