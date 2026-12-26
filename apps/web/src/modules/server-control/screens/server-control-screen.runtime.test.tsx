import type { GenerationReadinessResponse } from '@immersion/contracts/generation';
import type { ApiProblem } from '@immersion/contracts/problems';
import type { ProviderSettingsSnapshot } from '@immersion/contracts/providers';
import {
  type RuntimeLogsResponse,
  type RuntimeModelSummary,
  type RuntimeOverviewResponse,
  RuntimeStartCommandSchema,
  type RuntimeStatusSnapshot,
} from '@immersion/contracts/runtime';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { manualQueryIntervals } from '../../../test-support/manual-query-intervals';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { stubResizeObserver } from '../../../test-support/stub-resize-observer';
import { generationReadinessQueryKey } from '../../generation';
import { ServerControlScreen } from '..';
import { runtimeOverviewQueryKey } from '../queries/runtime-overview-query';

const MODELS_DIR = 'D:\\Модели';
const START_FAILURE = 'Process exited with code 1';
const FAILED_LOAD_LOG_LINE = 'llama_model_load: не удалось выделить буфер CUDA';

type ListedModel = Omit<RuntimeModelSummary, 'isActive'>;

function model(name: string, path: string): ListedModel {
  return { name, path, size: 4_368_438_976, sourceDirectory: MODELS_DIR, visionProjectorPath: null };
}

const NESTED = model('mistral/secondary.gguf', `${MODELS_DIR}\\mistral\\secondary.gguf`);
const NESTED_AS_A_SCRIPT_TYPES_IT = 'D:/Модели/mistral/secondary.gguf';
const SAME_FILE_NAME = model('secondary.gguf', `${MODELS_DIR}\\secondary.gguf`);
const LISTED_MODELS = [NESTED, SAME_FILE_NAME];

function overviewWith(
  serverStatus: Partial<RuntimeStatusSnapshot>,
  activeModel: ListedModel | null = null,
): RuntimeOverviewResponse {
  return {
    engine: { defaultModelsDir: MODELS_DIR, executablePath: 'D:\\bin\\llama-server.exe', found: true },
    models: LISTED_MODELS.map((listed) => ({ ...listed, isActive: listed === activeModel })),
    modelsDirsStatus: [{ exists: true, path: MODELS_DIR }],
    serverConfig: {
      contextSize: 8192,
      flashAttention: true,
      gpuLayers: 99,
      modelsDirs: [MODELS_DIR],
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
      ...serverStatus,
    },
  };
}

const RUNNING_NESTED_STARTED_BY_SCRIPT = overviewWith(
  { model: 'secondary.gguf', modelPath: NESTED_AS_A_SCRIPT_TYPES_IT, pid: 4242, status: 'running' },
  NESTED,
);
const STARTING_NESTED = overviewWith(
  { model: 'secondary.gguf', modelPath: NESTED.path, pid: 4242, status: 'starting' },
  NESTED,
);
const FAILED_NESTED = overviewWith(
  { error: START_FAILURE, model: 'secondary.gguf', modelPath: NESTED.path, status: 'error' },
  NESTED,
);
const IDLE = overviewWith({});

const BUILTIN_PROVIDER: ProviderSettingsSnapshot = {
  activeProvider: 'koboldcpp',
  mode: 'builtin',
  providerConfigs: {},
  providerDefinitions: [],
};

const READINESS: GenerationReadinessResponse = {
  activeProvider: 'koboldcpp',
  issue: null,
  mode: 'builtin',
  runtime: null,
  status: 'ready',
  visionSupport: 'unknown',
};

const ACCEPTS_IMAGES: GenerationReadinessResponse = { ...READINESS, visionSupport: 'supported' };

const STILL_STARTING: GenerationReadinessResponse = {
  ...READINESS,
  issue: {
    code: 'builtin_runtime_starting',
    message: 'Встроенный сервер запускает модель. Дождитесь завершения загрузки.',
  },
  status: 'blocked',
};

const LOG_NOT_WRITTEN: ApiProblem = {
  code: 'runtime_log_not_written',
  message: 'Вывод этой модели не записывается: не удалось открыть файл логов.',
};

const LOG_UNREADABLE: ApiProblem = {
  code: 'runtime_log_unreadable',
  message: 'Не удалось прочитать файл логов llama-server.',
};

const LOGS: RuntimeLogsResponse = { lines: [FAILED_LOAD_LOG_LINE], status: 'error' };

interface RuntimeApiRequest {
  body: unknown;
  method: string;
  url: string;
}

interface FakeRuntimeApi {
  logs: () => Response;
  overview: RuntimeOverviewResponse;
  readiness: () => Response;
  requests: RuntimeApiRequest[];
  startRefusal: ApiProblem | null;
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
}

function startingOverview(body: unknown): RuntimeOverviewResponse {
  const { modelPath } = RuntimeStartCommandSchema.parse(body);
  const startedModel = LISTED_MODELS.find((listed) => listed.path === modelPath) ?? null;

  return overviewWith(
    { model: modelPath.split(/[\\/]/).at(-1) ?? null, modelPath, pid: 4242, status: 'starting' },
    startedModel,
  );
}

function arrangeRuntimeApi(
  initialOverview: RuntimeOverviewResponse,
  readiness: GenerationReadinessResponse,
): FakeRuntimeApi {
  const api: FakeRuntimeApi = {
    logs: () => json(LOGS),
    overview: initialOverview,
    readiness: () => json(readiness),
    requests: [],
    startRefusal: null,
  };

  stubFetch().mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body: unknown = init?.body ? JSON.parse(String(init.body)) : null;
    api.requests.push({ body, method, url });

    switch (`${method} ${url}`) {
      case 'GET /api/providers/settings':
        return json(BUILTIN_PROVIDER);
      case 'GET /api/generation/readiness':
        return api.readiness();
      case 'GET /api/runtime/overview':
        return json(api.overview);
      case 'GET /api/runtime/logs':
        return api.logs();
      case 'POST /api/runtime/start':
        if (api.startRefusal !== null) {
          return new Response(JSON.stringify(api.startRefusal), {
            headers: { 'Content-Type': 'application/json' },
            status: 400,
          });
        }
        api.overview = startingOverview(body);
        return json(api.overview);
      case 'POST /api/runtime/stop':
        api.overview = IDLE;
        return json(api.overview);
      default:
        throw new Error(`The runtime API fake has no answer for ${method} ${url}.`);
    }
  });

  return api;
}

function modelRow(name: string): HTMLElement {
  return screen.getByRole('row', { name: new RegExp(`^${name.replaceAll('.', '\\.')}`) });
}

async function renderServerPage(overview: RuntimeOverviewResponse, readiness = READINESS) {
  const api = arrangeRuntimeApi(overview, readiness);
  const rendered = await renderWithProviders(<ServerControlScreen />);
  await screen.findByRole('heading', { name: 'Модели' });

  return { api, ...rendered };
}

describe('ServerControlScreen', () => {
  it('marks only the model the API reports active, though a script started it by another spelling of its path', async () => {
    await renderServerPage(RUNNING_NESTED_STARTED_BY_SCRIPT);

    const nested = within(modelRow('mistral/secondary.gguf'));
    expect(nested.getByText('активна')).toBeDefined();
    expect(nested.queryByRole('button', { name: /Запустить/ })).toBeNull();

    const sameFileName = within(modelRow('secondary.gguf'));
    expect(sameFileName.queryByText('активна')).toBeNull();
    expect(sameFileName.getByRole('button', { name: /Запустить/ })).toBeDefined();
  });

  it('shows why the active model failed to start', async () => {
    await renderServerPage(FAILED_NESTED);

    expect(screen.getByText(START_FAILURE)).toBeDefined();
    expect(within(modelRow('mistral/secondary.gguf')).getByText('ошибка')).toBeDefined();
  });

  it('starts a model that failed to start again from its row', async () => {
    const { api } = await renderServerPage(FAILED_NESTED);

    fireEvent.click(within(modelRow('mistral/secondary.gguf')).getByRole('button', { name: /Запустить/ }));

    await waitFor(() =>
      expect(api.requests).toContainEqual({
        body: expect.objectContaining({ modelPath: NESTED.path }),
        method: 'POST',
        url: '/api/runtime/start',
      }),
    );
    expect(await within(modelRow('mistral/secondary.gguf')).findByText('запускается')).toBeDefined();
  });

  it('shows the server naming the model file it could not find when a start is refused', async () => {
    const { api } = await renderServerPage(IDLE);
    const refusal = `Файл модели не найден: ${NESTED.path}`;
    api.startRefusal = { code: 'runtime_model_not_found', message: refusal };

    fireEvent.click(within(modelRow('mistral/secondary.gguf')).getByRole('button', { name: /Запустить/ }));

    expect(await screen.findByText(refusal)).toBeDefined();
    expect(screen.queryByText('Не удалось запустить модель.')).toBeNull();
  });

  it('stops the runtime from the error state', async () => {
    const { api } = await renderServerPage(FAILED_NESTED);

    fireEvent.click(screen.getByRole('button', { name: /Остановить/ }));

    await waitFor(() => expect(api.requests).toContainEqual({ body: {}, method: 'POST', url: '/api/runtime/stop' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: /Остановить/ })).toBeNull());
  });

  it('offers no stop while the model is still starting', async () => {
    await renderServerPage(STARTING_NESTED);

    expect(screen.queryByRole('button', { name: /Остановить/ })).toBeNull();
  });

  it('calls the image support unknown, not the model unready, while readiness lags behind a running model', async () => {
    const { api, queryClient } = await renderServerPage(RUNNING_NESTED_STARTED_BY_SCRIPT, ACCEPTS_IMAGES);
    expect(await screen.findByText('Изображения: да')).toBeDefined();

    api.readiness = () => json(STILL_STARTING);
    await queryClient.refetchQueries({ queryKey: generationReadinessQueryKey });

    expect(await screen.findByText('Изображения: не определено')).toBeDefined();
  });

  it('keeps the last known image support of a running model when a readiness check fails', async () => {
    const { api, queryClient } = await renderServerPage(RUNNING_NESTED_STARTED_BY_SCRIPT, ACCEPTS_IMAGES);
    expect(await screen.findByText('Изображения: да')).toBeDefined();

    api.readiness = () => new Response('', { status: 500 });
    await queryClient.refetchQueries({ queryKey: generationReadinessQueryKey });
    api.overview = overviewWith(
      { model: 'secondary.gguf', modelPath: NESTED.path, pid: 5151, status: 'running' },
      NESTED,
    );
    await queryClient.refetchQueries({ queryKey: runtimeOverviewQueryKey });

    expect(await screen.findByText('pid 5151')).toBeDefined();
    expect(queryClient.getQueryState(generationReadinessQueryKey)?.status).toBe('error');
    expect(screen.getByText('Изображения: да')).toBeDefined();
  });

  it('expands the server logs on its own when a start fails', async () => {
    stubResizeObserver();
    const { api, queryClient } = await renderServerPage(STARTING_NESTED);
    expect(screen.queryByText(FAILED_LOAD_LOG_LINE)).toBeNull();

    api.overview = FAILED_NESTED;
    await queryClient.refetchQueries({ queryKey: runtimeOverviewQueryKey });

    expect(await screen.findByText(FAILED_LOAD_LOG_LINE)).toBeDefined();
  });

  it('drops the lines of the previous launch once another one runs, also when that one has no log', async () => {
    stubResizeObserver();
    const { api, queryClient } = await renderServerPage(RUNNING_NESTED_STARTED_BY_SCRIPT);
    fireEvent.click(screen.getByRole('button', { name: /Логи сервера/ }));
    expect(await screen.findByText(FAILED_LOAD_LOG_LINE)).toBeDefined();

    api.logs = () => Response.json(LOG_NOT_WRITTEN, { status: 409 });
    api.overview = overviewWith(
      { model: 'secondary.gguf', modelPath: NESTED.path, pid: 5151, status: 'running' },
      NESTED,
    );
    await queryClient.refetchQueries({ queryKey: runtimeOverviewQueryKey });

    expect(await screen.findByText(LOG_NOT_WRITTEN.message)).toBeDefined();
    expect(screen.queryByText(FAILED_LOAD_LOG_LINE)).toBeNull();
  });

  it('does not bring the lines of an earlier launch back once a launch without a log has ended', async () => {
    stubResizeObserver();
    const { api, queryClient } = await renderServerPage(IDLE);
    fireEvent.click(screen.getByRole('button', { name: /Логи сервера/ }));
    expect(await screen.findByText(FAILED_LOAD_LOG_LINE)).toBeDefined();

    api.logs = () => Response.json(LOG_NOT_WRITTEN, { status: 409 });
    api.overview = STARTING_NESTED;
    await queryClient.refetchQueries({ queryKey: runtimeOverviewQueryKey });
    expect(await screen.findByText(LOG_NOT_WRITTEN.message)).toBeDefined();

    api.overview = FAILED_NESTED;
    await queryClient.refetchQueries({ queryKey: runtimeOverviewQueryKey });
    await screen.findByText(START_FAILURE);
    manualQueryIntervals.fire();

    expect(await screen.findByText(LOG_NOT_WRITTEN.message)).toBeDefined();
    expect(screen.queryByText(new RegExp(FAILED_LOAD_LOG_LINE))).toBeNull();
  });

  it('keeps the lines of a launch on screen after it ends, also when the log cannot be read any more', async () => {
    stubResizeObserver();
    const { api, queryClient } = await renderServerPage(RUNNING_NESTED_STARTED_BY_SCRIPT);
    fireEvent.click(screen.getByRole('button', { name: /Логи сервера/ }));
    expect(await screen.findByText(FAILED_LOAD_LOG_LINE)).toBeDefined();

    api.logs = () => Response.json(LOG_UNREADABLE, { status: 500 });
    api.overview = IDLE;
    await queryClient.refetchQueries({ queryKey: runtimeOverviewQueryKey });
    manualQueryIntervals.fire();

    const body = await screen.findByText(new RegExp(LOG_UNREADABLE.message));
    expect(body.textContent).toBe(`${FAILED_LOAD_LOG_LINE}\n\n${LOG_UNREADABLE.message}`);
  });

  it('drops the lines of the previous launch when the next one fails to start and has no log', async () => {
    stubResizeObserver();
    const { api } = await renderServerPage(IDLE);
    fireEvent.click(screen.getByRole('button', { name: /Логи сервера/ }));
    expect(await screen.findByText(FAILED_LOAD_LOG_LINE)).toBeDefined();

    api.logs = () => Response.json(LOG_NOT_WRITTEN, { status: 409 });
    api.startRefusal = { code: 'runtime_start_failed', message: START_FAILURE };
    fireEvent.click(within(modelRow('mistral/secondary.gguf')).getByRole('button', { name: /Запустить/ }));

    expect(await screen.findByText(LOG_NOT_WRITTEN.message)).toBeDefined();
  });

  it('reads the log again as soon as a model is started, without waiting for the next poll', async () => {
    stubResizeObserver();
    const { api } = await renderServerPage(IDLE);
    api.logs = () => Response.json(LOG_NOT_WRITTEN, { status: 409 });
    fireEvent.click(screen.getByRole('button', { name: /Логи сервера/ }));
    expect(await screen.findByText(LOG_NOT_WRITTEN.message)).toBeDefined();

    api.logs = () => json(LOGS);
    api.startRefusal = { code: 'runtime_start_failed', message: START_FAILURE };
    fireEvent.click(within(modelRow('mistral/secondary.gguf')).getByRole('button', { name: /Запустить/ }));

    expect(await screen.findByText(FAILED_LOAD_LOG_LINE)).toBeDefined();
    expect(screen.queryByText(LOG_NOT_WRITTEN.message)).toBeNull();
  });
});
