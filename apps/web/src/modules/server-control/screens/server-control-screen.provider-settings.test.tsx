import type { GenerationReadinessResponse } from '@immersion/contracts/generation';
import {
  PatchProviderSettingsCommandSchema,
  type ProviderMode,
  type ProviderSettingsSnapshot,
} from '@immersion/contracts/providers';
import type { RuntimeLogsResponse, RuntimeOverviewResponse } from '@immersion/contracts/runtime';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { chatSessionDerivedQueryKey } from '../../chats/data';
import { ServerControlScreen } from '..';
import { providerSettingsQueryKey } from '../queries/provider-settings-query';

const SAVED_NOTE = 'Настройки внешнего API сохранены.';
const LOAD_ERROR = 'Не удалось загрузить настройки провайдера.';

const OVERVIEW: RuntimeOverviewResponse = {
  engine: { defaultModelsDir: 'models', executablePath: 'bin/llama-server', found: true },
  models: [
    {
      isActive: false,
      name: 'Артемида.gguf',
      path: 'models/Артемида.gguf',
      size: 1024,
      sourceDirectory: 'models',
      visionProjectorPath: null,
    },
  ],
  modelsDirsStatus: [{ exists: true, path: 'models' }],
  serverConfig: {
    contextSize: 8192,
    flashAttention: true,
    gpuLayers: 99,
    modelsDirs: ['models'],
    port: 5001,
    threads: 0,
  },
  serverStatus: {
    error: null,
    launchConfig: null,
    model: null,
    modelPath: null,
    pid: null,
    port: 5001,
    status: 'idle',
  },
};

const READINESS: GenerationReadinessResponse = {
  activeProvider: 'custom',
  issue: null,
  mode: 'external',
  runtime: null,
  status: 'ready',
  visionSupport: 'unknown',
};

const LOGS: RuntimeLogsResponse = { lines: [], status: 'idle' };

function settingsIn(mode: ProviderMode): ProviderSettingsSnapshot {
  return {
    activeProvider: 'custom',
    mode,
    providerConfigs: { custom: { apiKeyConfigured: false, model: 'local-model', url: 'http://127.0.0.1:5001' } },
    providerDefinitions: [
      {
        apiKind: 'openai-compatible',
        fields: [
          { defaultValue: 'http://127.0.0.1:5001', key: 'url', required: true, type: 'text' },
          { key: 'apiKey', required: false, type: 'password' },
          { defaultValue: 'local-model', key: 'model', required: false, type: 'text' },
        ],
        label: 'OpenAI-совместимый API',
        type: 'custom',
      },
    ],
  };
}

interface FakeServerApi {
  countOf: (request: string) => number;
  patches: unknown[];
  heldSettingsAnswer: Promise<Response> | null;
  readinessHangs: boolean;
  settings: ProviderSettingsSnapshot;
  settingsLoadFails: boolean;
}

function applyPatch(settings: ProviderSettingsSnapshot, body: unknown): ProviderSettingsSnapshot {
  const {
    activeProvider = settings.activeProvider,
    config,
    mode = settings.mode,
  } = PatchProviderSettingsCommandSchema.parse(body);
  if (!config) return { ...settings, activeProvider, mode };

  const stored = settings.providerConfigs[activeProvider];
  const model = config.model ?? stored?.model;
  const view = {
    apiKeyConfigured: config.apiKey === undefined ? stored?.apiKeyConfigured === true : config.apiKey.length > 0,
    url: config.url ?? stored?.url ?? '',
    ...(model ? { model } : {}),
  };

  return {
    ...settings,
    activeProvider,
    mode,
    providerConfigs: { ...settings.providerConfigs, [activeProvider]: view },
  };
}

function arrangeServerApi(mode: ProviderMode): FakeServerApi {
  const requests: string[] = [];
  const api: FakeServerApi = {
    countOf: (request) => requests.filter((seen) => seen === request).length,
    heldSettingsAnswer: null,
    patches: [],
    readinessHangs: false,
    settings: settingsIn(mode),
    settingsLoadFails: false,
  };

  stubFetch().mockImplementation(async (input, init) => {
    const request = `${init?.method ?? 'GET'} ${String(input)}`;
    requests.push(request);

    switch (request) {
      case 'GET /api/providers/settings':
        if (api.heldSettingsAnswer) return api.heldSettingsAnswer;
        return api.settingsLoadFails
          ? Response.json({ code: 'internal_error', message: 'Internal server error' }, { status: 500 })
          : Response.json(api.settings);
      case 'PATCH /api/providers/settings': {
        const body: unknown = JSON.parse(String(init?.body));
        api.patches.push(body);
        api.settings = applyPatch(api.settings, body);
        return Response.json(api.settings);
      }
      case 'GET /api/generation/readiness':
        return api.readinessHangs ? new Promise<Response>(() => {}) : Response.json(READINESS);
      case 'GET /api/runtime/overview':
        return Response.json(OVERVIEW);
      case 'GET /api/runtime/logs':
        return Response.json(LOGS);
      default:
        throw new Error(`The server API fake has no answer for ${request}.`);
    }
  });

  return api;
}

function modeButton(name: 'Внешний API' | 'Встроенный'): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

describe('ServerControlScreen provider settings', () => {
  it('a failed provider settings load offers a retry and no runtime controls', async () => {
    const api = arrangeServerApi('builtin');
    api.settingsLoadFails = true;
    const { queryClient } = await renderWithProviders(<ServerControlScreen />);

    expect(await screen.findByText(LOAD_ERROR)).toBeDefined();
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByRole('button', { name: /Запустить/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Параметры/ })).toBeNull();
    expect(modeButton('Встроенный').disabled).toBe(true);
    expect(modeButton('Внешний API').disabled).toBe(true);

    api.settingsLoadFails = false;
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(await screen.findByRole('button', { name: /Запустить/ })).toBeDefined();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it('a failed refetch keeps the loaded page and the unsaved edits', async () => {
    const api = arrangeServerApi('external');
    const { queryClient } = await renderWithProviders(<ServerControlScreen />);
    fireEvent.change(await screen.findByLabelText('Модель'), { target: { value: 'черновик' } });

    api.settingsLoadFails = true;
    await queryClient.refetchQueries({ queryKey: providerSettingsQueryKey });

    expect(queryClient.getQueryState(providerSettingsQueryKey)?.status).toBe('error');
    expect(screen.getByLabelText<HTMLInputElement>('Модель').value).toBe('черновик');
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it('a settings read that started before the save does not bring the old values back', async () => {
    const api = arrangeServerApi('external');
    const { queryClient } = await renderWithProviders(<ServerControlScreen />);
    const modelInput = await screen.findByLabelText<HTMLInputElement>('Модель');
    const settingsBeforeSave = api.settings;
    let answerRead: (response: Response) => void = () => undefined;
    api.heldSettingsAnswer = new Promise<Response>((resolve) => {
      answerRead = resolve;
    });

    const read = queryClient.refetchQueries({ queryKey: providerSettingsQueryKey });
    await waitFor(() => expect(api.countOf('GET /api/providers/settings')).toBe(2));
    fireEvent.change(modelInput, { target: { value: 'новая-модель' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(await screen.findByText(SAVED_NOTE)).toBeDefined();

    answerRead(Response.json(settingsBeforeSave));
    await read;
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    expect(modelInput.value).toBe('новая-модель');
    expect(api.countOf('GET /api/providers/settings')).toBe(2);
  });

  it('switching mode sends a PATCH with only the mode', async () => {
    const api = arrangeServerApi('builtin');
    await renderWithProviders(<ServerControlScreen />);
    await screen.findByRole('button', { name: /Запустить/ });

    fireEvent.click(modeButton('Внешний API'));

    expect(await screen.findByLabelText('Base URL')).toBeDefined();
    expect(api.patches).toEqual([{ mode: 'external' }]);
    expect(screen.queryByText(SAVED_NOTE)).toBeNull();
  });

  it('keeps the model search and the open parameters over a switch to the external API and back', async () => {
    arrangeServerApi('builtin');
    await renderWithProviders(<ServerControlScreen />);
    await screen.findByRole('button', { name: /Запустить/ });
    fireEvent.click(screen.getByRole('button', { name: /Параметры/ }));
    fireEvent.change(screen.getByPlaceholderText('Имя модели'), { target: { value: 'нет такой' } });

    fireEvent.click(modeButton('Внешний API'));
    await screen.findByLabelText('Base URL');
    await waitFor(() => expect(modeButton('Встроенный').disabled).toBe(false));
    fireEvent.click(modeButton('Встроенный'));

    expect((await screen.findByPlaceholderText<HTMLInputElement>('Имя модели')).value).toBe('нет такой');
    expect(screen.getByLabelText('GPU-слои')).toBeDefined();
  });

  it('a successful switch refreshes generation readiness', async () => {
    const api = arrangeServerApi('builtin');
    const { queryClient } = await renderWithProviders(<ServerControlScreen />);
    await screen.findByRole('button', { name: /Запустить/ });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(api.countOf('GET /api/generation/readiness')).toBe(1);

    fireEvent.click(modeButton('Внешний API'));

    await waitFor(() => expect(api.countOf('GET /api/generation/readiness')).toBe(2));
  });

  it('a saved model marks the prompt previews of every chat stale, since readiness names no external model', async () => {
    arrangeServerApi('external');
    const { queryClient } = await renderWithProviders(<ServerControlScreen />);
    const previewKeys = ['mayak', 'gavan'].map((chatId) => [
      ...chatSessionDerivedQueryKey(chatId),
      'reply-preview',
      '',
    ]);
    for (const queryKey of previewKeys) queryClient.setQueryData(queryKey, {});
    const areStale = () => previewKeys.map((queryKey) => queryClient.getQueryState(queryKey)?.isInvalidated);
    fireEvent.change(await screen.findByLabelText('Модель'), { target: { value: 'новая-модель' } });
    expect(areStale()).toEqual([false, false]);

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await screen.findByText(SAVED_NOTE);
    expect(areStale()).toEqual([true, true]);
  });

  it('shows the saved confirmation after a successful save, without waiting for readiness', async () => {
    const api = arrangeServerApi('external');
    await renderWithProviders(<ServerControlScreen />);
    fireEvent.change(await screen.findByLabelText('Модель'), { target: { value: ' новая-модель ' } });
    await waitFor(() => expect(api.countOf('GET /api/generation/readiness')).toBe(1));
    api.readinessHangs = true;

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByText(SAVED_NOTE)).toBeDefined();
    expect(screen.getByLabelText<HTMLInputElement>('Модель').value).toBe('новая-модель');
    expect(api.countOf('GET /api/providers/settings')).toBe(1);
    expect(api.patches).toEqual([
      { activeProvider: 'custom', config: { model: 'новая-модель', url: 'http://127.0.0.1:5001' } },
    ]);
  });
});
