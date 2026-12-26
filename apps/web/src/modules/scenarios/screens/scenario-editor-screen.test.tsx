import type { GenerateScenarioDraftResponse } from '@immersion/contracts/generation';
import type { SaveScenarioCommand, ScenarioDetailDto } from '@immersion/contracts/scenarios';
import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createEditorDraftStore, type EditorDraftStore } from '../../../shared/drafts/editor-draft-store';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { offeredVariables } from '../../../test-support/offered-variables';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { scenarioDetailQueryKey } from '../queries/scenario-detail-query';
import { ScenarioEditorScreen } from './scenario-editor-screen';

const SCENARIO_ID = 'gavan-noch';
const SCENARIO_URL = `/api/scenarios/${SCENARIO_ID}`;
const RESTORED_NOTICE = 'Восстановлен несохранённый черновик.';

const SAVED_SCENARIO: ScenarioDetailDto = {
  concept: 'Туман над причалом',
  content: 'Ночь, пустая гавань, где-то звонит рында.',
  createdAt: '2026-10-01T09:00:00.000Z',
  firstMessage: '',
  id: SCENARIO_ID,
  name: 'Ночная гавань',
  tags: ['нуар'],
  updatedAt: '2026-10-02T09:00:00.000Z',
};

const READY_FOR_GENERATION = {
  activeProvider: 'koboldcpp',
  issue: null,
  mode: 'builtin',
  runtime: null,
  status: 'ready',
  visionSupport: 'unknown',
};

interface ScenarioServer {
  deleteRefusal: string | null;
  deleted: boolean;
  saveRefusal: string | null;
  pendingDraft: ((draft: GenerateScenarioDraftResponse) => void) | null;
  pendingFirstMessage: ((value: string) => void) | null;
  pendingSave: (() => void) | null;
  saved: ScenarioDetailDto;
  saves: SaveScenarioCommand[];
}

interface ScenarioServerOptions {
  holdSaves?: boolean;
  saved?: ScenarioDetailDto;
}

function serveScenario({ holdSaves = false, saved = SAVED_SCENARIO }: ScenarioServerOptions = {}): ScenarioServer {
  const server: ScenarioServer = {
    deleted: false,
    deleteRefusal: null,
    pendingDraft: null,
    pendingFirstMessage: null,
    pendingSave: null,
    saveRefusal: null,
    saved,
    saves: [],
  };
  stubFetch().mockImplementation((input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.endsWith('/api/generation/readiness')) {
      return Promise.resolve(Response.json(READY_FOR_GENERATION));
    }
    if (url.endsWith('/api/generation/scenario-first-message')) {
      return new Promise<Response>((resolve) => {
        server.pendingFirstMessage = (value) => resolve(Response.json({ value }));
      });
    }
    if (url.endsWith('/api/generation/scenario')) {
      return new Promise<Response>((resolve) => {
        server.pendingDraft = (draft) => resolve(Response.json(draft));
      });
    }
    if (url.endsWith(SCENARIO_URL) && method === 'GET') {
      return Promise.resolve(Response.json({ scenario: server.saved }));
    }
    const isSave =
      (url.endsWith(SCENARIO_URL) && method === 'PUT') || (url.endsWith('/api/scenarios') && method === 'POST');
    if (isSave && typeof init?.body === 'string') {
      const command = JSON.parse(init.body) as SaveScenarioCommand;
      server.saves.push(command);
      if (server.saveRefusal !== null) {
        const refusal = { code: 'invalid_prompt_template', message: server.saveRefusal };
        return Promise.resolve(Response.json(refusal, { status: 422 }));
      }
      const respond = () => {
        server.saved = { ...server.saved, ...command, updatedAt: '2026-10-05T09:00:00.000Z' };
        return Response.json({ scenario: server.saved });
      };
      if (!holdSaves) return Promise.resolve(respond());
      return new Promise<Response>((resolve) => {
        server.pendingSave = () => resolve(respond());
      });
    }
    if (url.endsWith(SCENARIO_URL) && method === 'DELETE') {
      if (server.deleteRefusal !== null) {
        const refusal = { code: 'storage_file_busy', message: server.deleteRefusal };
        return Promise.resolve(Response.json(refusal, { status: 503 }));
      }
      server.deleted = true;
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    return new Promise<Response>(() => {});
  });
  return server;
}

async function openEditor(scenarioId: string | null, editorDraftStore: EditorDraftStore) {
  const view = await renderWithProviders(<ScenarioEditorScreen scenarioId={scenarioId} />, {
    editorDraftStore,
    queryClient: createTestQueryClient(),
  });
  if (scenarioId !== null) {
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ночная гавань'));
  }
  return view;
}

function field(label: string): HTMLInputElement | HTMLTextAreaElement {
  return screen.getByLabelText(label);
}

function type(label: string, value: string) {
  fireEvent.change(field(label), { target: { value } });
}

describe('ScenarioEditorScreen drafts', () => {
  it('brings back what was typed into a new scenario after leaving the editor', async () => {
    serveScenario();
    const store = createEditorDraftStore();
    const first = await openEditor(null, store);
    type('Название *', 'Шхуна «Призрак»');
    type('Сцена', 'Палуба скрипит под ногами {{user}}.');
    first.unmount();

    await openEditor(null, store);

    expect(field('Название *').value).toBe('Шхуна «Призрак»');
    expect(field('Сцена').value).toBe('Палуба скрипит под ногами {{user}}.');
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
  });

  it('opens a new scenario empty and without a notice when nothing was left unsaved', async () => {
    serveScenario();

    await openEditor(null, createEditorDraftStore());

    expect(field('Название *').value).toBe('');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('discards a restored new-scenario draft back to an empty form for good', async () => {
    serveScenario();
    const store = createEditorDraftStore();
    const first = await openEditor(null, store);
    type('Название *', 'Шхуна «Призрак»');
    first.unmount();
    const second = await openEditor(null, store);

    fireEvent.click(screen.getByRole('button', { name: 'Отбросить черновик' }));

    expect(field('Название *').value).toBe('');
    expect(screen.queryByRole('status')).toBeNull();
    second.unmount();
    await openEditor(null, store);
    expect(field('Название *').value).toBe('');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('restores edits of a saved scenario over its saved version and discards back to it', async () => {
    serveScenario();
    const store = createEditorDraftStore();
    const first = await openEditor(SCENARIO_ID, store);
    type('Сцена', 'Рассвет, гавань оживает.');
    first.unmount();

    await openEditor(SCENARIO_ID, store);
    expect(field('Сцена').value).toBe('Рассвет, гавань оживает.');
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);

    fireEvent.click(screen.getByRole('button', { name: 'Отбросить черновик' }));

    expect(field('Сцена').value).toBe(SAVED_SCENARIO.content);
    expect(screen.queryByRole('status')).toBeNull();
    expect(store.read('scenario', SCENARIO_ID)).toBeNull();
  });

  it('clears the draft when the scenario is saved', async () => {
    const server = serveScenario();
    const store = createEditorDraftStore();
    const first = await openEditor(SCENARIO_ID, store);
    type('Сцена', 'Рассвет, гавань оживает.');

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(server.saves).toHaveLength(1));
    await waitFor(() => expect(store.read('scenario', SCENARIO_ID)).toBeNull());
    first.unmount();
    await openEditor(SCENARIO_ID, store);
    expect(field('Сцена').value).toBe('Рассвет, гавань оживает.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('names the malformed field of a refused save and keeps what was typed', async () => {
    const server = serveScenario();
    server.saveRefusal = 'Ошибка в поле «Первая фраза» сценария: {{/if}} стоит без открывающего {{#if …}}.';
    const store = createEditorDraftStore();
    await openEditor(SCENARIO_ID, store);
    type('Первая фраза', 'Туман.{{/if}}');

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByText(server.saveRefusal)).toBeDefined();
    expect(field('Первая фраза').value).toBe('Туман.{{/if}}');
    expect(store.read('scenario', SCENARIO_ID)).not.toBeNull();
  });

  it('leaves no draft when the saved scenario only reformats what was typed', async () => {
    const server = serveScenario();
    const store = createEditorDraftStore();
    const first = await openEditor(SCENARIO_ID, store);
    type('Теги', 'нуар,ночь');

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(server.saved.tags).toEqual(['нуар', 'ночь']));
    await waitFor(() => expect(store.read('scenario', SCENARIO_ID)).toBeNull());
    first.unmount();
    await openEditor(SCENARIO_ID, store);
    expect(field('Теги').value).toBe('нуар, ночь');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps a generated value that lands while a save is still running', async () => {
    const server = serveScenario({ holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openEditor(SCENARIO_ID, store);
    type('Сцена', 'Рассвет, гавань оживает.');
    const generate = screen.getByRole('button', { name: /Сгенерировать первую фразу/ });
    await waitFor(() => expect(generate).toHaveProperty('disabled', false));
    fireEvent.click(generate);
    await waitFor(() => expect(server.pendingFirstMessage).not.toBeNull());

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    act(() => server.pendingFirstMessage?.('Где-то скрипит причал.'));
    await waitFor(() => expect(field('Первая фраза').value).toBe('Где-то скрипит причал.'));
    act(() => server.pendingSave?.());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Сохранить' })).toBeDefined());
    first.unmount();

    await openEditor(SCENARIO_ID, store);
    expect(field('Сцена').value).toBe('Рассвет, гавань оживает.');
    expect(field('Первая фраза').value).toBe('Где-то скрипит причал.');
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
  });

  it('clears the draft when the scenario is deleted', async () => {
    const server = serveScenario();
    const store = createEditorDraftStore();
    await openEditor(SCENARIO_ID, store);
    type('Сцена', 'Рассвет, гавань оживает.');

    fireEvent.click(screen.getByRole('button', { name: /Удалить/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    await waitFor(() => expect(server.deleted).toBe(true));
    await waitFor(() => expect(store.read('scenario', SCENARIO_ID)).toBeNull());
  });

  it('keeps the draft and says why once when the delete is refused', async () => {
    const server = serveScenario();
    server.deleteRefusal = 'Сценарий занят другой программой.';
    const store = createEditorDraftStore();
    await openEditor(SCENARIO_ID, store);
    type('Сцена', 'Рассвет, гавань оживает.');

    fireEvent.click(screen.getByRole('button', { name: /Удалить/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Сценарий занят другой программой.');
    expect(screen.getByRole('button', { name: 'Да, удалить' })).toBeTruthy();
    expect(field('Сцена').value).toBe('Рассвет, гавань оживает.');
    expect(store.read('scenario', SCENARIO_ID)).not.toBeNull();
  });

  it('warns that saving the draft overwrites a saved version that changed meanwhile', async () => {
    serveScenario({ saved: { ...SAVED_SCENARIO, content: 'Шторм.', updatedAt: '2026-10-04T09:00:00.000Z' } });
    const store = createEditorDraftStore();
    store.write(
      'scenario',
      SCENARIO_ID,
      {
        concept: SAVED_SCENARIO.concept,
        content: 'Рассвет.',
        firstMessage: '',
        name: 'Ночная гавань',
        tagsText: 'нуар',
      },
      SAVED_SCENARIO.updatedAt,
    );

    await openEditor(SCENARIO_ID, store);

    expect(field('Сцена').value).toBe('Рассвет.');
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toContain('сохранённая версия с тех пор изменилась'),
    );
    expect(screen.queryByTitle('Скрыть уведомление')).toBeNull();
  });
});

describe('ScenarioEditorScreen chat start', () => {
  function refuseChatStart(readEntity: () => Response): unknown[] {
    const commands: unknown[] = [];
    stubFetch().mockImplementation((input, init) => {
      const url = String(input);
      if (url.endsWith('/api/chats') && init?.method === 'POST') {
        commands.push(JSON.parse(String(init.body)));
        return Promise.resolve(
          Response.json({ code: 'scenario_not_found', message: 'Сценарий не найден.' }, { status: 404 }),
        );
      }
      if (url.endsWith(`/api/scenarios/${SCENARIO_ID}`)) return Promise.resolve(readEntity());
      return new Promise<Response>(() => {});
    });
    return commands;
  }

  it('shows why the chat did not start and offers the button again', async () => {
    const commands = refuseChatStart(() => Response.json({ scenario: SAVED_SCENARIO }));
    await renderWithProviders(<ScenarioEditorScreen scenarioId={SCENARIO_ID} />);
    await screen.findByRole('heading', { level: 1, name: 'Ночная гавань' });
    const start = screen.getByTitle<HTMLButtonElement>('Создать новый чат с этим сценарием');

    fireEvent.click(start);

    expect((await screen.findByRole('alert')).textContent).toBe('Сценарий не найден.');
    expect(start.disabled).toBe(false);
    expect(commands).toEqual([{ scenarioId: SCENARIO_ID }]);
  });

  it('shows a failed start even when the scenario itself could not be loaded', async () => {
    refuseChatStart(() =>
      Response.json({ code: 'scenario_not_found', message: 'Сценарий не найден.' }, { status: 404 }),
    );
    await renderWithProviders(<ScenarioEditorScreen scenarioId={SCENARIO_ID} />);
    await screen.findByRole('heading', { level: 2, name: 'Не удалось загрузить сценарий' });

    fireEvent.click(screen.getByTitle('Создать новый чат с этим сценарием'));

    expect((await screen.findByRole('alert')).textContent).toBe('Сценарий не найден.');
  });
});

describe('ScenarioEditorScreen template variables', () => {
  it('offers the scene every variable but its own, and the first message all of them', async () => {
    serveScenario();
    await renderWithProviders(<ScenarioEditorScreen scenarioId={null} />);

    const all = TEMPLATE_VARIABLE_ALIASES.map((alias) => `{{${alias}}}`);
    expect(offeredVariables(screen.getByLabelText('Сцена'))).toEqual(all.filter((name) => name !== '{{scenario}}'));
    expect(offeredVariables(screen.getByLabelText('Первая фраза'))).toEqual(all);
  });

  it('says what the character variables of each field become in a chat without a character', async () => {
    serveScenario();
    await renderWithProviders(<ScenarioEditorScreen scenarioId={null} />);

    expect(
      screen.getByText(
        /В чате без персонажа \{\{char\}\} — название сценария, \{\{description\}\} — его концепт, а \{\{personality\}\} и \{\{mesExample\}\} пусты/u,
      ),
    ).toBeDefined();
    expect(
      screen.getByText(
        /В чате без персонажа \{\{char\}\}, \{\{description\}\}, \{\{personality\}\} и \{\{mesExample\}\} в нём пусты/u,
      ),
    ).toBeDefined();
  });
});

describe('ScenarioEditorScreen form', () => {
  function button(name: string | RegExp): HTMLButtonElement {
    return screen.getByRole<HTMLButtonElement>('button', { name });
  }

  async function answerSave(server: ScenarioServer) {
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    await act(async () => server.pendingSave?.());
  }

  it('is clean and offers a chat after a save that reformats what was typed', async () => {
    const server = serveScenario();
    await openEditor(SCENARIO_ID, createEditorDraftStore());
    type('Название *', '  Ночная гавань II ');
    type('Теги', 'нуар,ночь');
    expect(button(/Начать чат/).disabled).toBe(true);

    fireEvent.click(button('Сохранить'));

    await waitFor(() => expect(field('Теги').value).toBe('нуар, ночь'));
    expect(field('Название *').value).toBe('Ночная гавань II');
    expect(server.saves).toEqual([
      {
        concept: 'Туман над причалом',
        content: SAVED_SCENARIO.content,
        firstMessage: '',
        name: 'Ночная гавань II',
        tags: ['нуар', 'ночь'],
      },
    ]);
    await waitFor(() => expect(button(/Начать чат/).disabled).toBe(false));
    expect(button('Сохранить').disabled).toBe(true);
  });

  it('keeps what is typed while a save is in flight as unsaved text', async () => {
    const server = serveScenario({ holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openEditor(SCENARIO_ID, store);
    type('Сцена', 'Рассвет, гавань оживает.');
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());

    type('Сцена', 'Рассвет, гавань оживает. Кричат чайки.');
    type('Концепт', 'Утро');
    await answerSave(server);

    await waitFor(() => expect(button('Сохранить').disabled).toBe(false));
    expect(field('Сцена').value).toBe('Рассвет, гавань оживает. Кричат чайки.');
    expect(field('Концепт').value).toBe('Утро');
    expect(button(/Начать чат/).disabled).toBe(true);
    first.unmount();
    await openEditor(SCENARIO_ID, store);
    expect(field('Концепт').value).toBe('Утро');
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
  });

  it('keeps what was typed during a save when the editor is left before the answer', async () => {
    const server = serveScenario({ holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openEditor(SCENARIO_ID, store);
    type('Сцена', 'Рассвет, гавань оживает.');
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    type('Концепт', 'Утро');
    first.unmount();

    await answerSave(server);
    await waitFor(() => expect(store.read('scenario', SCENARIO_ID)?.baseVersion).toBe('2026-10-05T09:00:00.000Z'));

    await openEditor(SCENARIO_ID, store);
    expect(field('Концепт').value).toBe('Утро');
    expect(field('Сцена').value).toBe('Рассвет, гавань оживает.');
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
  });

  it('keeps what a later visit typed when the save of an earlier visit is answered', async () => {
    const server = serveScenario({ holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openEditor(SCENARIO_ID, store);
    type('Сцена', 'Рассвет.');
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    type('Концепт', 'Утро');
    first.unmount();
    const second = await openEditor(SCENARIO_ID, store);
    type('Сцена', 'Рассвет. Кричат чайки.');
    second.unmount();

    await answerSave(server);
    await waitFor(() =>
      expect(first.queryClient.getQueryData(scenarioDetailQueryKey(SCENARIO_ID))).toEqual({ scenario: server.saved }),
    );

    await openEditor(SCENARIO_ID, store);
    expect(field('Сцена').value).toBe('Рассвет. Кричат чайки.');
    expect(field('Концепт').value).toBe('Утро');
    expect(button('Сохранить').disabled).toBe(false);
  });

  it('keeps no draft of a new scenario that a later visit only looked at while it was being created', async () => {
    const server = serveScenario({ holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openEditor(null, store);
    type('Название *', 'Ночная гавань');
    fireEvent.click(button('Создать'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    first.unmount();
    const second = await openEditor(null, store);
    expect(field('Название *').value).toBe('Ночная гавань');
    second.unmount();

    await answerSave(server);

    await waitFor(() => expect(store.read('scenario', null)).toBeNull());
  });

  it('keeps the line breaks of a stored one-line field that was only visited', async () => {
    const saved = { ...SAVED_SCENARIO, concept: 'Туман\nнад причалом', tags: ['нуар\nночь'] };
    const server = serveScenario({ saved });
    const store = createEditorDraftStore();
    await openEditor(SCENARIO_ID, store);

    for (const label of ['Название *', 'Концепт', 'Теги']) {
      fireEvent.focus(field(label));
      fireEvent.blur(field(label));
    }

    await waitFor(() => expect(button(/Начать чат/).disabled).toBe(false));
    expect(button('Сохранить').disabled).toBe(true);
    expect(store.read('scenario', SCENARIO_ID)).toBeNull();
    type('Сцена', 'Рассвет.');
    fireEvent.click(button('Сохранить'));
    await waitFor(() => expect(server.saves).toHaveLength(1));
    expect(server.saves[0]).toMatchObject({ concept: saved.concept, content: 'Рассвет.', tags: saved.tags });
  });

  it('keeps unsaved edits when the scenario is read again', async () => {
    const server = serveScenario();
    const { queryClient } = await openEditor(SCENARIO_ID, createEditorDraftStore());
    type('Концепт', '');
    type('Сцена', 'Рассвет, гавань оживает.');
    server.saved = { ...SAVED_SCENARIO, concept: 'Шторм', content: 'Шторм.', name: 'Штормовая гавань' };

    await act(() => queryClient.refetchQueries({ queryKey: scenarioDetailQueryKey(SCENARIO_ID) }));

    await waitFor(() => expect(field('Название *').value).toBe('Штормовая гавань'));
    expect(field('Концепт').value).toBe('');
    expect(field('Сцена').value).toBe('Рассвет, гавань оживает.');
    expect(button('Сохранить').disabled).toBe(false);
  });

  it('offers to save a restored draft', async () => {
    const server = serveScenario();
    const store = createEditorDraftStore();
    const first = await openEditor(SCENARIO_ID, store);
    type('Концепт', '');
    first.unmount();
    await openEditor(SCENARIO_ID, store);
    expect(field('Концепт').value).toBe('');

    fireEvent.click(button('Сохранить'));

    await waitFor(() => expect(server.saves).toHaveLength(1));
    expect(server.saves[0]?.concept).toBe('');
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('opens the created scenario with what was typed while it was being created', async () => {
    const server = serveScenario({ holdSaves: true });
    const store = createEditorDraftStore();
    const first = await openEditor(null, store);
    type('Название *', ' Ночная гавань ');
    fireEvent.click(button('Создать'));
    await waitFor(() => expect(server.pendingSave).not.toBeNull());
    type('Сцена', 'Палуба скрипит.');
    await answerSave(server);
    await waitFor(() => expect(first.router.state.location.pathname).toBe(`/scenarios/${SCENARIO_ID}`));
    first.unmount();

    const created = await openEditor(SCENARIO_ID, store);

    expect(field('Сцена').value).toBe('Палуба скрипит.');
    expect(button('Сохранить').disabled).toBe(false);
    expect(screen.getByRole('status').textContent).toContain(RESTORED_NOTICE);
    created.unmount();
    await openEditor(null, store);
    expect(field('Название *').value).toBe('');
  });

  it('fills a generated draft around what the user typed meanwhile and offers to save it', async () => {
    const server = serveScenario();
    await openEditor(null, createEditorDraftStore());
    type('Концепт', 'Туман над причалом');
    await waitFor(() => expect(button(/Сгенерировать по концепту/).disabled).toBe(false));
    fireEvent.click(button(/Сгенерировать по концепту/));
    await waitFor(() => expect(server.pendingDraft).not.toBeNull());
    expect(field('Концепт')).toHaveProperty('disabled', true);

    type('Название *', 'Своё название');
    type('Первая фраза', 'Своя фраза');
    await act(async () =>
      server.pendingDraft?.({ content: 'Туман.', firstMessage: ' ', name: 'Из модели', tags: ['нуар', 'туман'] }),
    );

    await waitFor(() => expect(field('Сцена').value).toBe('Туман.'));
    expect(field('Название *').value).toBe('Своё название');
    expect(field('Первая фраза').value).toBe('Своя фраза');
    expect(field('Теги').value).toBe('нуар, туман');
    fireEvent.click(button('Создать'));
    await waitFor(() => expect(server.saves).toHaveLength(1));
    expect(server.saves[0]).toEqual({
      concept: 'Туман над причалом',
      content: 'Туман.',
      firstMessage: 'Своя фраза',
      name: 'Своё название',
      tags: ['нуар', 'туман'],
    });
  });

  it('names a blank name, a scene over the limit and a long tag on their fields without a request', async () => {
    const server = serveScenario({ saved: { ...SAVED_SCENARIO, content: 'ж'.repeat(20_001) } });
    await openEditor(SCENARIO_ID, createEditorDraftStore());
    expect(field('Сцена').value).toHaveLength(20_001);
    type('Название *', ' ');
    type('Теги', 'ё'.repeat(61));

    fireEvent.click(button('Сохранить'));

    await waitFor(() => expect(field('Название *').getAttribute('aria-invalid')).toBe('true'));
    const errorOf = (label: string) =>
      document.getElementById(field(label).getAttribute('aria-describedby') ?? '')?.textContent;
    expect(errorOf('Название *')).toBe('Заполните поле');
    expect(errorOf('Сцена')).toBe('Не длиннее 20000 символов');
    expect(errorOf('Теги')).toBe('Не длиннее 60 символов');
    expect(field('Сцена').value).toHaveLength(20_001);
    expect(server.saves).toEqual([]);
  });

  it('saves other edits over a stored malformed first message', async () => {
    const server = serveScenario({ saved: { ...SAVED_SCENARIO, firstMessage: 'Туман.{{/if}}' } });
    await openEditor(SCENARIO_ID, createEditorDraftStore());
    type('Концепт', 'Шторм');

    fireEvent.click(button('Сохранить'));

    await waitFor(() => expect(server.saves).toHaveLength(1));
    expect(server.saves[0]).toMatchObject({ concept: 'Шторм', firstMessage: 'Туман.{{/if}}' });
  });

  it('inserts a variable at the caret of the scene and offers to save it', async () => {
    serveScenario();
    await openEditor(SCENARIO_ID, createEditorDraftStore());
    const scene = field('Сцена');
    scene.focus();
    scene.setSelectionRange(5, 5);

    const [insertUser] = screen.getAllByRole('button', { name: '{{user}}' });
    if (insertUser) fireEvent.click(insertUser);

    expect(field('Сцена').value).toBe('Ночь,{{user}} пустая гавань, где-то звонит рында.');
    expect(field('Сцена').selectionStart).toBe(5 + '{{user}}'.length);
    expect(button('Сохранить').disabled).toBe(false);
  });

  it('cancel returns to the saved scenario and forgets the draft', async () => {
    serveScenario();
    const store = createEditorDraftStore();
    await openEditor(SCENARIO_ID, store);
    type('Сцена', 'Рассвет, гавань оживает.');

    fireEvent.click(button('Отменить'));

    await waitFor(() => expect(field('Сцена').value).toBe(SAVED_SCENARIO.content));
    expect(store.read('scenario', SCENARIO_ID)).toBeNull();
    expect(button(/Начать чат/).disabled).toBe(false);
  });

  it('offers no fields to type into until the scenario is loaded', async () => {
    stubFetch().mockImplementation(() => new Promise<Response>(() => {}));
    await renderWithProviders(<ScenarioEditorScreen scenarioId={SCENARIO_ID} />);

    expect(screen.getByRole('heading', { name: 'Загрузка…' })).toBeDefined();
    expect(screen.queryByLabelText('Сцена')).toBeNull();
  });
});
