import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import type { LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { libraryPromptDetailQueryKey } from '../../prompt-library';
import type { AutoSavedGenerationSettings } from '../mutations/use-auto-saved-generation-settings';
import { type GenerationSettingsDraft, INHERIT_PRESET_VALUE } from '../view-models/generation-settings-draft';
import { createEmptySamplingDraft } from '../view-models/sampling-overrides';
import { systemPromptMode } from '../view-models/system-prompt-link';
import { SystemPromptSource } from './system-prompt-source';

const LIBRARY_PATH = '/api/prompt-library';
const HOST_ID = 'Ведущий.json';
const BUILT_IN_ID = 'builtin-game-master-by-image';

interface RecordedRequest {
  body: unknown;
  method: string;
  url: string;
}

interface FakeLibrary {
  hold: Promise<void> | null;
  holdReads: Promise<void> | null;
  prompts: Map<string, LibraryPromptDetailDto>;
  requests: RecordedRequest[];
}

function revisionOf(text: string): string {
  let hash = 0;
  for (const char of text) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return hash.toString(16).padStart(16, '0').slice(-16);
}

function prompt(
  id: string,
  name: string,
  text: string,
  builtIn = false,
  keepWorldNotes = false,
): LibraryPromptDetailDto {
  return { builtIn, createdAt: null, id, keepWorldNotes, name, revision: revisionOf(text), text, updatedAt: null };
}

function problem(status: number, code: string): Response {
  return Response.json({ code, message: code }, { status });
}

function serveLibrary(initial: LibraryPromptDetailDto[]): FakeLibrary {
  const library: FakeLibrary = {
    hold: null,
    holdReads: null,
    prompts: new Map(initial.map((item) => [item.id, item])),
    requests: [],
  };

  stubFetch().mockImplementation(async (input, init) => {
    const url = decodeURIComponent(String(input));
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
    library.requests.push({ body, method, url });

    if (url === LIBRARY_PATH && method === 'GET') {
      return Response.json({
        items: [...library.prompts.values()].map((item) => ({
          builtIn: item.builtIn,
          id: item.id,
          keepWorldNotes: item.keepWorldNotes,
          name: item.name,
          preview: item.text,
          revision: item.revision,
          updatedAt: item.updatedAt,
        })),
      });
    }
    if (url === LIBRARY_PATH && method === 'POST' && body) {
      if (library.hold) await library.hold;
      const created = prompt(
        `${String(body.name)}.json`,
        String(body.name),
        String(body.text),
        false,
        body.keepWorldNotes === true,
      );
      library.prompts.set(created.id, created);
      return Response.json({ prompt: created }, { status: 201 });
    }

    const id = url.slice(LIBRARY_PATH.length + 1);
    const current = library.prompts.get(id);
    if (!current) return problem(404, 'library_prompt_not_found');
    if (method === 'GET') {
      if (library.holdReads) await library.holdReads;
      return Response.json({ prompt: current });
    }
    if (method === 'PUT' && body) {
      if (library.hold) await library.hold;
      if (body.expectedRevision !== undefined && body.expectedRevision !== current.revision) {
        return problem(409, 'library_prompt_conflict');
      }
      const updated = prompt(id, current.name, String(body.text));
      library.prompts.set(id, updated);
      return Response.json({ prompt: updated });
    }
    return problem(500, 'unexpected');
  });

  return library;
}

function originOf(source: LibraryPromptDetailDto): ChatSystemPromptOriginDto {
  return { baselineRevision: source.revision, baselineText: source.text, promptId: source.id };
}

interface HostProps {
  initial: Pick<GenerationSettingsDraft, 'systemPrompt' | 'systemPromptOrigin'>;
  worldNotesEnabled?: boolean;
}

function Host({ initial, worldNotesEnabled = false }: HostProps) {
  const [notesEnabled, setNotesEnabled] = useState(worldNotesEnabled);
  const [draft, setDraft] = useState<GenerationSettingsDraft>({
    additionalInstructions: '',
    samplerPresetId: INHERIT_PRESET_VALUE,
    sampling: createEmptySamplingDraft(),
    ...initial,
  });
  const form: AutoSavedGenerationSettings = {
    adoptSamplerPreset: vi.fn(),
    draft,
    errors: {},
    relinkSystemPrompt: (origin, startedFrom) =>
      setDraft((current) =>
        JSON.stringify(current.systemPromptOrigin) === JSON.stringify(startedFrom.systemPromptOrigin) &&
        systemPromptMode(current) === systemPromptMode(startedFrom)
          ? { ...current, systemPromptOrigin: origin }
          : current,
      ),
    replaceSystemPrompt: (text, origin, expected) =>
      setDraft((current) =>
        expected &&
        (current.systemPrompt !== expected.systemPrompt ||
          JSON.stringify(current.systemPromptOrigin) !== JSON.stringify(expected.systemPromptOrigin))
          ? current
          : { ...current, systemPrompt: text, systemPromptOrigin: origin },
      ),
    resetModelOverrides: vi.fn(),
    saveError: null,
    setAdditionalInstructions: vi.fn(),
    setSampling: vi.fn(),
    setSamplerPresetId: vi.fn(),
    setSystemPrompt: (value) => setDraft((current) => ({ ...current, systemPrompt: value })),
  };

  return (
    <>
      <SystemPromptSource form={form} worldNotes={{ enabled: notesEnabled, setEnabled: setNotesEnabled }} />
      <span data-testid="world-notes">{notesEnabled ? 'on' : 'off'}</span>
      <button onClick={() => form.replaceSystemPrompt('', null)} type="button">
        Тестовая сборка заново
      </button>
      <pre data-testid="draft">{JSON.stringify(draft)}</pre>
    </>
  );
}

function currentDraft(): GenerationSettingsDraft {
  return JSON.parse(screen.getByTestId('draft').textContent ?? '{}') as GenerationSettingsDraft;
}

function sourceSelect(): HTMLSelectElement {
  return screen.getByLabelText('Системный промпт') as HTMLSelectElement;
}

async function linkStatus(text: string | RegExp): Promise<void> {
  await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(text));
}

const HOST = prompt(HOST_ID, 'Ведущий', 'Ты ведущий игры для {{user}}.');
const BUILT_IN = prompt(BUILT_IN_ID, 'Гейм-мастер по картинке', 'Встроенный текст.', true);

describe('SystemPromptSource', () => {
  it('copies a library prompt into a constructor chat and links it to its source', async () => {
    const library = serveLibrary([BUILT_IN, HOST]);
    await renderWithProviders(<Host initial={{ systemPrompt: '', systemPromptOrigin: null }} />);

    await waitFor(() => expect(within(sourceSelect()).getByRole('option', { name: 'Ведущий' })).toBeTruthy());
    fireEvent.change(sourceSelect(), { target: { value: `prompt:${HOST_ID}` } });
    expect(currentDraft()).toMatchObject({ systemPrompt: '', systemPromptOrigin: null });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));

    await waitFor(() => expect(currentDraft().systemPromptOrigin).toEqual(originOf(HOST)));
    expect(currentDraft().systemPrompt).toBe(HOST.text);
    await linkStatus('Копия промпта «Ведущий» из библиотеки.');
    expect(library.requests.filter((request) => request.method !== 'GET')).toEqual([]);
  });

  it('saves a copy edited in the chat back to its source with the baseline revision', async () => {
    const library = serveLibrary([HOST]);
    await renderWithProviders(
      <Host initial={{ systemPrompt: 'Правка в чате.', systemPromptOrigin: originOf(HOST) }} />,
    );

    await linkStatus('Изменён в этом чате');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить в библиотеку' }));

    await linkStatus('Копия промпта «Ведущий» из библиотеки.');
    expect(library.requests.find((request) => request.method === 'PUT')?.body).toEqual({
      expectedRevision: HOST.revision,
      text: 'Правка в чате.',
    });
    expect(currentDraft().systemPromptOrigin).toEqual({
      baselineRevision: revisionOf('Правка в чате.'),
      baselineText: 'Правка в чате.',
      promptId: HOST_ID,
    });
  });

  it('drops local edits back to the copied version', async () => {
    serveLibrary([HOST]);
    await renderWithProviders(<Host initial={{ systemPrompt: 'Правка', systemPromptOrigin: originOf(HOST) }} />);

    await linkStatus('Изменён в этом чате');
    fireEvent.click(screen.getByRole('button', { name: 'Отменить правки' }));

    await linkStatus('Копия промпта «Ведущий» из библиотеки.');
    expect(currentDraft().systemPrompt).toBe(HOST.text);
  });

  it('offers a library update only when the library changed, and applies it only on a click', async () => {
    const newer = prompt(HOST_ID, 'Ведущий', 'Новая версия.');
    const library = serveLibrary([newer]);
    await renderWithProviders(<Host initial={{ systemPrompt: HOST.text, systemPromptOrigin: originOf(HOST) }} />);

    await linkStatus('В библиотеке новая версия «Ведущий».');
    expect(currentDraft().systemPrompt).toBe(HOST.text);

    fireEvent.click(screen.getByRole('button', { name: 'Обновить из библиотеки' }));

    await linkStatus('Копия промпта «Ведущий» из библиотеки.');
    expect(currentDraft()).toMatchObject({ systemPrompt: 'Новая версия.', systemPromptOrigin: originOf(newer) });
    expect(library.requests.filter((request) => request.method !== 'GET')).toEqual([]);
  });

  it('refuses to overwrite a library prompt that changed meanwhile, then overwrites only when asked', async () => {
    const newer = prompt(HOST_ID, 'Ведущий', 'Версия из другого чата.');
    const library = serveLibrary([newer]);
    await renderWithProviders(<Host initial={{ systemPrompt: 'Моя правка.', systemPromptOrigin: originOf(HOST) }} />);

    await linkStatus('Изменён и в этом чате, и в библиотеке');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить в библиотеку' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('изменился с тех пор, как чат взял копию');
    expect(library.prompts.get(HOST_ID)?.text).toBe('Версия из другого чата.');

    fireEvent.click(within(alert).getByRole('button', { name: 'Перезаписать библиотеку' }));

    await linkStatus('Копия промпта «Ведущий» из библиотеки.');
    const puts = library.requests.filter((request) => request.method === 'PUT');
    expect(puts.map((request) => request.body)).toEqual([
      { expectedRevision: HOST.revision, text: 'Моя правка.' },
      { expectedRevision: newer.revision, text: 'Моя правка.' },
    ]);
    expect(library.prompts.get(HOST_ID)?.text).toBe('Моя правка.');
  });

  it('cancels a conflict without touching the library or the chat', async () => {
    const newer = prompt(HOST_ID, 'Ведущий', 'Версия из другого чата.');
    const library = serveLibrary([newer]);
    await renderWithProviders(<Host initial={{ systemPrompt: 'Моя правка.', systemPromptOrigin: originOf(HOST) }} />);

    await linkStatus('Изменён и в этом чате, и в библиотеке');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить в библиотеку' }));
    fireEvent.click(within(await screen.findByRole('alert')).getByRole('button', { name: 'Отмена' }));

    await linkStatus('Изменён и в этом чате, и в библиотеке');
    expect(library.prompts.get(HOST_ID)?.text).toBe('Версия из другого чата.');
    expect(currentDraft()).toMatchObject({ systemPrompt: 'Моя правка.', systemPromptOrigin: originOf(HOST) });
  });

  it('keeps the copy when the source is deleted and saves it as a new prompt', async () => {
    const library = serveLibrary([]);
    await renderWithProviders(<Host initial={{ systemPrompt: 'Правка', systemPromptOrigin: originOf(HOST) }} />);

    await linkStatus('«Ведущий» удалён из библиотеки — у чата осталась своя копия.');
    expect(within(sourceSelect()).getByRole('option', { name: 'Ведущий (удалён из библиотеки)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Сохранить в библиотеку' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить как новый' }));
    const nameInput = screen.getByLabelText('Имя нового промпта в библиотеке') as HTMLInputElement;
    expect(nameInput.value).toBe('Ведущий (копия)');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await linkStatus('Копия промпта «Ведущий (копия)» из библиотеки.');
    expect(library.requests.find((request) => request.method === 'POST')?.body).toEqual({
      keepWorldNotes: false,
      name: 'Ведущий (копия)',
      text: 'Правка',
    });
    expect(currentDraft().systemPromptOrigin?.promptId).toBe('Ведущий (копия).json');
  });

  it('reports a deleted source even while an earlier read of it is still cached', async () => {
    serveLibrary([]);
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(libraryPromptDetailQueryKey(HOST_ID), { prompt: HOST });
    await renderWithProviders(<Host initial={{ systemPrompt: HOST.text, systemPromptOrigin: originOf(HOST) }} />, {
      queryClient,
    });

    await linkStatus('«Ведущий» удалён из библиотеки — у чата осталась своя копия.');
    expect(screen.queryByRole('button', { name: 'Обновить из библиотеки' })).toBeNull();
  });

  it('never offers to save over a built-in prompt', async () => {
    serveLibrary([BUILT_IN]);
    await renderWithProviders(<Host initial={{ systemPrompt: 'Правка', systemPromptOrigin: originOf(BUILT_IN) }} />);

    await linkStatus('Изменён в этом чате');
    expect(screen.queryByRole('button', { name: 'Сохранить в библиотеку' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Сохранить как новый' })).toBeTruthy();
  });

  it('asks before replacing a hand-written prompt and keeps it on cancel', async () => {
    serveLibrary([HOST]);
    await renderWithProviders(<Host initial={{ systemPrompt: 'Свой текст', systemPromptOrigin: null }} />);

    expect(sourceSelect().value).toBe('manual');
    fireEvent.change(sourceSelect(), { target: { value: 'constructor' } });
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Отмена' }));
    expect(currentDraft().systemPrompt).toBe('Свой текст');

    fireEvent.change(sourceSelect(), { target: { value: 'constructor' } });
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Заменить' }));
    expect(currentDraft()).toMatchObject({ systemPrompt: '', systemPromptOrigin: null });
  });

  it('switches an untouched copy on a click without a warning', async () => {
    serveLibrary([HOST, BUILT_IN]);
    await renderWithProviders(<Host initial={{ systemPrompt: HOST.text, systemPromptOrigin: originOf(HOST) }} />);

    await linkStatus('Копия промпта «Ведущий» из библиотеки.');
    fireEvent.change(sourceSelect(), { target: { value: `prompt:${BUILT_IN_ID}` } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));

    await linkStatus('Копия промпта «Гейм-мастер по картинке» из библиотеки.');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(currentDraft().systemPrompt).toBe(BUILT_IN.text);
  });

  it('saves a hand-written prompt to the library and links the chat to it', async () => {
    const library = serveLibrary([]);
    await renderWithProviders(<Host initial={{ systemPrompt: 'Свой текст', systemPromptOrigin: null }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить в библиотеку' }));
    const nameInput = screen.getByLabelText('Имя нового промпта в библиотеке');
    fireEvent.change(nameInput, { target: { value: 'Ночной город' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await linkStatus('Копия промпта «Ночной город» из библиотеки.');
    expect(library.requests.find((request) => request.method === 'POST')?.body).toEqual({
      keepWorldNotes: false,
      name: 'Ночной город',
      text: 'Свой текст',
    });
  });

  it('turns world notes on when the chat takes a library prompt that keeps them', async () => {
    const keeper = prompt('Хроники.json', 'Хроники', 'Веди хронику мира.', false, true);
    serveLibrary([HOST, keeper]);
    await renderWithProviders(<Host initial={{ systemPrompt: '', systemPromptOrigin: null }} />);

    await waitFor(() => expect(within(sourceSelect()).getByRole('option', { name: 'Ведущий' })).toBeTruthy());
    fireEvent.change(sourceSelect(), { target: { value: `prompt:${HOST_ID}` } });
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));
    await waitFor(() => expect(currentDraft().systemPromptOrigin?.promptId).toBe(HOST_ID));
    expect(screen.getByTestId('world-notes').textContent).toBe('off');

    fireEvent.change(sourceSelect(), { target: { value: 'prompt:Хроники.json' } });
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));
    await waitFor(() => expect(screen.getByTestId('world-notes').textContent).toBe('on'));
    expect(currentDraft().systemPrompt).toBe(keeper.text);
  });

  it('leaves world notes on when the chat switches to a prompt without the flag', async () => {
    serveLibrary([HOST]);
    await renderWithProviders(<Host initial={{ systemPrompt: '', systemPromptOrigin: null }} worldNotesEnabled />);

    await waitFor(() => expect(within(sourceSelect()).getByRole('option', { name: 'Ведущий' })).toBeTruthy());
    fireEvent.change(sourceSelect(), { target: { value: `prompt:${HOST_ID}` } });
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));
    await waitFor(() => expect(currentDraft().systemPromptOrigin?.promptId).toBe(HOST_ID));
    expect(screen.getByTestId('world-notes').textContent).toBe('on');
  });

  it('saves a new library prompt with the flag when the chat keeps world notes', async () => {
    const library = serveLibrary([]);
    await renderWithProviders(
      <Host initial={{ systemPrompt: 'Свой мир', systemPromptOrigin: null }} worldNotesEnabled />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить в библиотеку' }));
    fireEvent.change(screen.getByLabelText('Имя нового промпта в библиотеке'), { target: { value: 'Мой мир' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await linkStatus('Копия промпта «Мой мир» из библиотеки.');
    expect(library.requests.find((request) => request.method === 'POST')?.body).toEqual({
      keepWorldNotes: true,
      name: 'Мой мир',
      text: 'Свой мир',
    });
  });

  it('closes a half-filled copy name form when the chat switches to another source', async () => {
    serveLibrary([HOST, BUILT_IN]);
    await renderWithProviders(<Host initial={{ systemPrompt: 'Правка', systemPromptOrigin: originOf(HOST) }} />);

    await linkStatus('Изменён в этом чате');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить как новый' }));
    expect((screen.getByLabelText('Имя нового промпта в библиотеке') as HTMLInputElement).value).toBe(
      'Ведущий (копия)',
    );

    fireEvent.change(sourceSelect(), { target: { value: `prompt:${BUILT_IN_ID}` } });
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Заменить' }));

    await linkStatus('Копия промпта «Гейм-мастер по картинке» из библиотеки.');
    expect(screen.queryByLabelText('Имя нового промпта в библиотеке')).toBeNull();
  });

  it('leaves the chat on the constructor when a save finishes after the user went back to it', async () => {
    const library = serveLibrary([HOST]);
    let release = () => {};
    library.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await renderWithProviders(<Host initial={{ systemPrompt: 'Правка', systemPromptOrigin: originOf(HOST) }} />);

    await linkStatus('Изменён в этом чате');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить в библиотеку' }));
    await waitFor(() => expect(library.requests.some((request) => request.method === 'PUT')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Тестовая сборка заново' }));
    release();

    await waitFor(() => expect(library.prompts.get(HOST_ID)?.text).toBe('Правка'));
    await waitFor(() => expect(screen.getByRole('combobox')).not.toHaveProperty('disabled', true));
    expect(currentDraft()).toMatchObject({ systemPrompt: '', systemPromptOrigin: null });
  });

  it('leaves the chat on the constructor when saving a hand-written prompt finishes after it was cleared', async () => {
    const library = serveLibrary([]);
    let release = () => {};
    library.hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await renderWithProviders(<Host initial={{ systemPrompt: 'Свой текст', systemPromptOrigin: null }} />);

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить в библиотеку' }));
    fireEvent.change(screen.getByLabelText('Имя нового промпта в библиотеке'), { target: { value: 'Ночной город' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(library.requests.some((request) => request.method === 'POST')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: 'Тестовая сборка заново' }));
    release();

    await waitFor(() => expect(library.prompts.has('Ночной город.json')).toBe(true));
    await waitFor(() => expect(screen.getByRole('combobox')).not.toHaveProperty('disabled', true));
    expect(currentDraft()).toMatchObject({ systemPrompt: '', systemPromptOrigin: null });
  });

  it('leaves the chat draft alone when a pick finishes after the panel was closed', async () => {
    const library = serveLibrary([HOST]);
    let release = () => {};
    const replaceSystemPrompt = vi.fn();
    const relinkSystemPrompt = vi.fn();
    const form: AutoSavedGenerationSettings = {
      adoptSamplerPreset: vi.fn(),
      draft: {
        additionalInstructions: '',
        samplerPresetId: INHERIT_PRESET_VALUE,
        sampling: createEmptySamplingDraft(),
        systemPrompt: '',
        systemPromptOrigin: null,
      },
      errors: {},
      relinkSystemPrompt,
      replaceSystemPrompt,
      resetModelOverrides: vi.fn(),
      saveError: null,
      setAdditionalInstructions: vi.fn(),
      setSampling: vi.fn(),
      setSamplerPresetId: vi.fn(),
      setSystemPrompt: vi.fn(),
    };
    const { unmount } = await renderWithProviders(
      <SystemPromptSource form={form} worldNotes={{ enabled: false, setEnabled: vi.fn() }} />,
    );

    await waitFor(() => expect(within(sourceSelect()).getByRole('option', { name: 'Ведущий' })).toBeTruthy());
    library.holdReads = new Promise<void>((resolve) => {
      release = resolve;
    });
    fireEvent.change(sourceSelect(), { target: { value: `prompt:${HOST_ID}` } });
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));
    await waitFor(() =>
      expect(library.requests.some((request) => request.url === `${LIBRARY_PATH}/${HOST_ID}`)).toBe(true),
    );
    unmount();
    release();

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(replaceSystemPrompt).not.toHaveBeenCalled();
    expect(relinkSystemPrompt).not.toHaveBeenCalled();
  });
});
