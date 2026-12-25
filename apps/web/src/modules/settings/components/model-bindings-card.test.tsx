import {
  DEFAULT_SAMPLING_PARAMETERS,
  type SamplerPresetSummary,
  type SettingsOverviewResponse,
  type SettingsSamplerOverview,
  UpsertModelBindingCommandSchema,
} from '@immersion/contracts/settings';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createDeferred } from '../../../test-support/create-deferred';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { chatSessionDerivedQueryKey } from '../../chats/data';
import { settingsOverviewQueryKey } from '../queries/settings-overview-query';
import { SettingsScreen } from '../screens/settings-screen';

const BINDINGS_PATH = '/api/settings/sampler/bindings/';
const LIGHTHOUSE = 'Маяк #2 Q5.gguf';
const HARBOUR = 'gavan.gguf';
const PREVIEW_KEY = [...chatSessionDerivedQueryKey('chat-1'), 'reply-preview', ''];

const PRESETS: SamplerPresetSummary[] = [
  { ...DEFAULT_SAMPLING_PARAMETERS, id: 'default', name: 'Default' },
  { ...DEFAULT_SAMPLING_PARAMETERS, id: 'long', name: 'Длинный' },
  { ...DEFAULT_SAMPLING_PARAMETERS, id: 'short', name: 'Краткий' },
];

interface BindingWrite {
  method: string;
  modelName: string;
  presetId: string | null;
}

interface BindingServer {
  gates: Map<string, Promise<void>>;
  overviewReads: number;
  refusals: Map<string, string>;
  sampler: SettingsSamplerOverview;
  writes: BindingWrite[];
}

function samplerOf(bindings: Record<string, string>, presets = PRESETS): SettingsSamplerOverview {
  const modelBindings = Object.entries(bindings).map(([modelName, presetId]) => ({ modelName, presetId }));
  return { activePresetId: 'default', modelBindingCount: modelBindings.length, modelBindings, presets };
}

function overviewOf(sampler: SettingsSamplerOverview): SettingsOverviewResponse {
  return {
    profile: {
      messageFormatting: { actionsItalic: true, quotesHighlighted: false },
      responseLanguage: 'ru',
      streamingEnabled: true,
      systemPromptTemplate: '',
      thinkingEnabled: true,
      userName: 'Тестер',
      userPersona: '',
    },
    sampler,
  };
}

function bindingsAfter({ modelName, presetId }: BindingWrite, before: SettingsSamplerOverview): Record<string, string> {
  const bindings = Object.fromEntries(before.modelBindings.map((binding) => [binding.modelName, binding.presetId]));
  if (presetId === null) {
    return Object.fromEntries(Object.entries(bindings).filter(([name]) => name !== modelName));
  }
  return { ...bindings, [modelName]: presetId };
}

function serveBindings(bindings: Record<string, string>): BindingServer {
  const server: BindingServer = {
    gates: new Map(),
    overviewReads: 0,
    refusals: new Map(),
    sampler: samplerOf(bindings),
    writes: [],
  };

  stubFetch().mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), 'http://localhost');
    if (pathname === '/api/settings/overview') {
      server.overviewReads += 1;
      return Response.json(overviewOf(server.sampler));
    }
    if (!pathname.startsWith(BINDINGS_PATH)) return new Promise<Response>(() => {});

    const write: BindingWrite = {
      method: init?.method ?? 'GET',
      modelName: decodeURIComponent(pathname.slice(BINDINGS_PATH.length)),
      presetId: init?.body ? UpsertModelBindingCommandSchema.parse(JSON.parse(String(init.body))).presetId : null,
    };
    server.writes.push(write);
    const message = server.refusals.get(write.modelName);
    if (message === undefined) {
      server.sampler = samplerOf(bindingsAfter(write, server.sampler), server.sampler.presets);
    }
    const answer =
      message === undefined
        ? Response.json({ sampler: server.sampler })
        : Response.json({ code: 'sampler_preset_not_found', message }, { status: 404 });
    await server.gates.get(write.modelName);
    return answer;
  });

  return server;
}

async function openSettings() {
  const view = await renderWithProviders(<SettingsScreen />);
  await screen.findByLabelText('Имя файла модели');
  return view;
}

function modelInput(): HTMLInputElement {
  return screen.getByLabelText('Имя файла модели') as HTMLInputElement;
}

function formPreset(): HTMLSelectElement {
  return screen.getByLabelText('Preset') as HTMLSelectElement;
}

function rowPreset(modelName: string): HTMLSelectElement {
  return screen.getByLabelText(`Preset модели ${modelName}`) as HTMLSelectElement;
}

function rowOf(modelName: string): HTMLElement {
  const row = rowPreset(modelName).closest<HTMLElement>('.binding-row');
  if (!row) throw new Error(`No row holds the preset of ${modelName}.`);
  return row;
}

function savedPreset(modelName: string): string | null {
  const select = rowPreset(modelName);
  return select.disabled ? null : select.value;
}

function choose(select: HTMLSelectElement, value: string) {
  fireEvent.change(select, { target: { value } });
}

function typeModel(value: string) {
  fireEvent.change(modelInput(), { target: { value } });
}

function addButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Привязать' }) as HTMLButtonElement;
}

describe('ModelBindingsCard', () => {
  it('changing a row preset keeps the model name being typed', async () => {
    const server = serveBindings({ [LIGHTHOUSE]: 'default' });
    await openSettings();

    typeModel('nedopisa');
    choose(rowPreset(LIGHTHOUSE), 'long');

    await waitFor(() => expect(savedPreset(LIGHTHOUSE)).toBe('long'));
    expect(server.writes).toEqual([{ method: 'PUT', modelName: LIGHTHOUSE, presetId: 'long' }]);
    expect(modelInput().value).toBe('nedopisa');
    expect(server.overviewReads).toBe(1);
  });

  it('a binding change marks every chat reply preview stale', async () => {
    serveBindings({ [LIGHTHOUSE]: 'default' });
    const { queryClient } = await openSettings();
    queryClient.setQueryData(PREVIEW_KEY, 'предпросмотр');

    choose(rowPreset(LIGHTHOUSE), 'long');

    await waitFor(() => expect(queryClient.getQueryState(PREVIEW_KEY)?.isInvalidated).toBe(true));
  });

  it('a failed row update shows its error on the row, not on the add form', async () => {
    const server = serveBindings({ [HARBOUR]: 'default', [LIGHTHOUSE]: 'default' });
    server.refusals.set(LIGHTHOUSE, 'Preset не найден.');
    await openSettings();

    choose(rowPreset(LIGHTHOUSE), 'long');

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Preset не найден.');
    expect(rowOf(LIGHTHOUSE).contains(alert)).toBe(true);
    expect(rowPreset(LIGHTHOUSE).getAttribute('aria-describedby')).toBe(alert.id);
    expect(rowPreset(LIGHTHOUSE).value).toBe('default');
    expect(addButton().disabled).toBe(false);
  });

  it('two rows fail independently, and a retry clears only its own error', async () => {
    const server = serveBindings({ [HARBOUR]: 'default', [LIGHTHOUSE]: 'default' });
    const lighthouse = createDeferred<void>();
    const harbour = createDeferred<void>();
    server.gates.set(LIGHTHOUSE, lighthouse.promise).set(HARBOUR, harbour.promise);
    server.refusals.set(LIGHTHOUSE, 'Сбой маяка.').set(HARBOUR, 'Сбой гавани.');
    await openSettings();

    choose(rowPreset(LIGHTHOUSE), 'long');
    choose(rowPreset(HARBOUR), 'short');
    await waitFor(() => expect(server.writes).toHaveLength(2));
    await waitFor(() => expect(rowPreset(LIGHTHOUSE)).toMatchObject({ disabled: true, value: 'long' }));
    lighthouse.resolve();

    await within(rowOf(LIGHTHOUSE)).findByText('Сбой маяка.');
    expect(rowPreset(HARBOUR).disabled).toBe(true);
    harbour.resolve();
    await within(rowOf(HARBOUR)).findByText('Сбой гавани.');
    expect(screen.getAllByRole('alert')).toHaveLength(2);

    server.refusals.clear();
    choose(rowPreset(HARBOUR), 'short');

    await waitFor(() => expect(within(rowOf(HARBOUR)).queryByRole('alert')).toBeNull());
    await waitFor(() => expect(savedPreset(HARBOUR)).toBe('short'));
    expect(within(rowOf(LIGHTHOUSE)).getByRole('alert').textContent).toBe('Сбой маяка.');
  });

  it('two rows saved at once both keep their new preset when the answers come in reverse order', async () => {
    const server = serveBindings({ [HARBOUR]: 'default', [LIGHTHOUSE]: 'default' });
    const lighthouse = createDeferred<void>();
    const harbour = createDeferred<void>();
    server.gates.set(LIGHTHOUSE, lighthouse.promise).set(HARBOUR, harbour.promise);
    await openSettings();

    choose(rowPreset(LIGHTHOUSE), 'long');
    choose(rowPreset(HARBOUR), 'short');
    await waitFor(() => expect(server.writes).toHaveLength(2));
    harbour.resolve();
    await waitFor(() => expect(savedPreset(HARBOUR)).toBe('short'));
    lighthouse.resolve();

    await waitFor(() => expect([savedPreset(LIGHTHOUSE), savedPreset(HARBOUR)]).toEqual(['long', 'short']));
  });

  it('adds a binding, clears the name and keeps the chosen preset', async () => {
    const server = serveBindings({});
    await openSettings();

    choose(formPreset(), 'long');
    typeModel(`  ${LIGHTHOUSE} `);
    fireEvent.click(addButton());

    await waitFor(() => expect(rowPreset(LIGHTHOUSE).value).toBe('long'));
    expect(server.writes).toEqual([{ method: 'PUT', modelName: LIGHTHOUSE, presetId: 'long' }]);
    await waitFor(() => expect(modelInput().value).toBe(''));
    expect(formPreset().value).toBe('long');
    fireEvent.blur(modelInput());
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the next model name typed while a binding is being added', async () => {
    const server = serveBindings({});
    const answer = createDeferred<void>();
    server.gates.set(LIGHTHOUSE, answer.promise);
    await openSettings();

    typeModel(LIGHTHOUSE);
    fireEvent.click(addButton());
    await waitFor(() => expect(server.writes).toHaveLength(1));
    typeModel(HARBOUR);
    answer.resolve();

    await waitFor(() => expect(rowPreset(LIGHTHOUSE).value).toBe('default'));
    await waitFor(() => expect(addButton().disabled).toBe(false));
    expect(modelInput().value).toBe(HARBOUR);
  });

  it('a failed add keeps the name and shows its error outside the rows', async () => {
    const server = serveBindings({ [HARBOUR]: 'default' });
    server.refusals.set(LIGHTHOUSE, 'Preset не найден.');
    await openSettings();

    typeModel(LIGHTHOUSE);
    fireEvent.click(addButton());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Preset не найден.');
    expect(rowOf(HARBOUR).contains(alert)).toBe(false);
    expect(modelInput().value).toBe(LIGHTHOUSE);
  });

  it('explains a blank model name on its field and sends nothing', async () => {
    const server = serveBindings({});
    await openSettings();

    typeModel('   ');
    fireEvent.click(addButton());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Заполните поле');
    expect(modelInput().getAttribute('aria-describedby')).toBe(alert.id);
    expect(server.writes).toEqual([]);
  });

  it('binds to the active preset once the chosen preset is gone', async () => {
    const server = serveBindings({});
    const { queryClient } = await openSettings();
    choose(formPreset(), 'long');
    typeModel(LIGHTHOUSE);

    server.sampler = samplerOf({}, PRESETS.slice(0, 1));
    await act(() => queryClient.invalidateQueries({ queryKey: settingsOverviewQueryKey }));
    await waitFor(() => expect(formPreset().options).toHaveLength(1));
    expect(formPreset().value).toBe('default');
    expect(modelInput().value).toBe(LIGHTHOUSE);
    fireEvent.click(addButton());

    await waitFor(() => expect(server.writes).toEqual([{ method: 'PUT', modelName: LIGHTHOUSE, presetId: 'default' }]));
  });

  it('deletes a binding only after its confirmation', async () => {
    const server = serveBindings({ [HARBOUR]: 'default', [LIGHTHOUSE]: 'long' });
    await openSettings();

    fireEvent.click(within(rowOf(LIGHTHOUSE)).getByRole('button', { name: 'Удалить привязку' }));
    fireEvent.click(within(rowOf(LIGHTHOUSE)).getByRole('button', { name: 'Не удалять' }));
    expect(server.writes).toEqual([]);
    fireEvent.click(within(rowOf(LIGHTHOUSE)).getByRole('button', { name: 'Удалить привязку' }));
    fireEvent.click(within(rowOf(LIGHTHOUSE)).getByRole('button', { name: 'Удалить' }));

    await waitFor(() => expect(screen.queryByLabelText(`Preset модели ${LIGHTHOUSE}`)).toBeNull());
    expect(server.writes).toEqual([{ method: 'DELETE', modelName: LIGHTHOUSE, presetId: null }]);
    expect(rowPreset(HARBOUR).value).toBe('default');
  });

  it('two rows whose deletes fail each keep their own question and error', async () => {
    const server = serveBindings({ [HARBOUR]: 'default', [LIGHTHOUSE]: 'default' });
    server.refusals.set(LIGHTHOUSE, 'Маяк занят.').set(HARBOUR, 'Гавань занята.');
    await openSettings();

    for (const modelName of [LIGHTHOUSE, HARBOUR]) {
      fireEvent.click(within(rowOf(modelName)).getByRole('button', { name: 'Удалить привязку' }));
      fireEvent.click(within(rowOf(modelName)).getByRole('button', { name: 'Удалить' }));
    }

    expect((await within(rowOf(LIGHTHOUSE)).findByRole('alert')).textContent).toBe('Маяк занят.');
    expect((await within(rowOf(HARBOUR)).findByRole('alert')).textContent).toBe('Гавань занята.');
    fireEvent.click(within(rowOf(LIGHTHOUSE)).getByRole('button', { name: 'Не удалять' }));
    expect(within(rowOf(LIGHTHOUSE)).queryByRole('alert')).toBeNull();
    expect(within(rowOf(HARBOUR)).getByRole('alert').textContent).toBe('Гавань занята.');
  });

  it('a failed delete shows its error on the row, and a preset change after it clears the error', async () => {
    const server = serveBindings({ [LIGHTHOUSE]: 'default' });
    server.refusals.set(LIGHTHOUSE, 'Привязка не найдена.');
    await openSettings();

    fireEvent.click(screen.getByRole('button', { name: 'Удалить привязку' }));
    fireEvent.click(within(rowOf(LIGHTHOUSE)).getByRole('button', { name: 'Удалить' }));
    await within(rowOf(LIGHTHOUSE)).findByText('Привязка не найдена.');

    server.refusals.clear();
    choose(rowPreset(LIGHTHOUSE), 'long');

    await waitFor(() => expect(savedPreset(LIGHTHOUSE)).toBe('long'));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});
