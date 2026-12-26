import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { offeredVariables } from '../../../test-support/offered-variables';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { LibraryPromptNewScreen } from './library-prompt-new-screen';

describe('LibraryPromptNewScreen', () => {
  it('creates a prompt with a trimmed name and opens it, offering no actions before it exists', async () => {
    const created: unknown[] = [];
    stubFetch().mockImplementation((_input, init) => {
      if (init?.method === 'POST' && typeof init.body === 'string') {
        const body = JSON.parse(init.body) as { keepWorldNotes: boolean; name: string; text: string };
        created.push(body);
        return Promise.resolve(
          Response.json(
            {
              prompt: {
                builtIn: false,
                createdAt: '2026-12-02T10:00:00.000Z',
                id: 'Ведущий.json',
                keepWorldNotes: body.keepWorldNotes,
                name: body.name,
                revision: '1111111111111111',
                text: body.text,
                updatedAt: '2026-12-02T10:00:00.000Z',
              },
            },
            { status: 201 },
          ),
        );
      }
      return Promise.resolve(Response.json({ items: [] }));
    });
    const { router } = await renderWithProviders(<LibraryPromptNewScreen />);

    expect(screen.queryByRole('button', { name: /Начать чат/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Удалить/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Название/), { target: { value: '  Ведущий  ' } });
    fireEvent.change(screen.getByLabelText(/Текст промпта/), { target: { value: 'Ты ведущий.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/prompts/Ведущий.json'));
    expect(created).toEqual([{ keepWorldNotes: false, name: 'Ведущий', text: 'Ты ведущий.' }]);
  });

  it('creates a prompt that keeps world notes when the box is ticked', async () => {
    const created: unknown[] = [];
    stubFetch().mockImplementation((_input, init) => {
      if (init?.method === 'POST' && typeof init.body === 'string') {
        const body = JSON.parse(init.body) as { keepWorldNotes: boolean; name: string; text: string };
        created.push(body);
        return Promise.resolve(
          Response.json(
            {
              prompt: {
                builtIn: false,
                createdAt: '2026-12-02T10:00:00.000Z',
                id: 'Ведущий.json',
                keepWorldNotes: body.keepWorldNotes,
                name: body.name,
                revision: '1111111111111111',
                text: body.text,
                updatedAt: '2026-12-02T10:00:00.000Z',
              },
            },
            { status: 201 },
          ),
        );
      }
      return Promise.resolve(Response.json({ items: [] }));
    });
    const { router } = await renderWithProviders(<LibraryPromptNewScreen />);

    fireEvent.change(screen.getByLabelText(/Название/), { target: { value: '  Ведущий  ' } });
    fireEvent.change(screen.getByLabelText(/Текст промпта/), { target: { value: 'Ты ведущий.' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Вести заметки мира' }));
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/prompts/Ведущий.json'));
    expect(created).toEqual([{ keepWorldNotes: true, name: 'Ведущий', text: 'Ты ведущий.' }]);
  });

  it('offers every template variable for the text', async () => {
    stubFetch().mockImplementation(() => new Promise<Response>(() => {}));
    await renderWithProviders(<LibraryPromptNewScreen />);

    expect(offeredVariables(screen.getByLabelText(/Текст промпта/))).toEqual(
      TEMPLATE_VARIABLE_ALIASES.map((alias) => `{{${alias}}}`),
    );
  });
});
