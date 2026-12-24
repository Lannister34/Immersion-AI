import type { RuntimeOverviewResponse } from '@immersion/contracts/runtime';
import { useQuery } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '../../test-support/render-with-providers';
import { stubFetch } from '../../test-support/stub-fetch';
import { ModelDirsCard } from './model-dirs-card';
import { runtimeOverviewQueryOptions } from './queries/runtime-overview-query';

const NEW_DIR = 'D:\\Модели LLM';

function overviewWith(modelsDirs: string[]): RuntimeOverviewResponse {
  return {
    engine: { defaultModelsDir: 'models', executablePath: 'bin/llama-server', found: true },
    models: [],
    modelsDirsStatus: modelsDirs.map((path) => ({ exists: path !== NEW_DIR, path })),
    serverConfig: { contextSize: 8192, flashAttention: true, gpuLayers: 99, modelsDirs, port: 5001, threads: 0 },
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
}

function ModelDirsPage() {
  const { data } = useQuery(runtimeOverviewQueryOptions());

  return data ? <ModelDirsCard dirsStatus={data.modelsDirsStatus} serverConfig={data.serverConfig} /> : null;
}

describe('ModelDirsCard', () => {
  it('saving model directories shows the returned overview without refetching it', async () => {
    const requests: string[] = [];
    stubFetch().mockImplementation(async (_input, init) => {
      const method = init?.method ?? 'GET';
      requests.push(method);
      return Response.json(overviewWith(method === 'PUT' ? ['models', NEW_DIR] : ['models']));
    });
    const { queryClient } = await renderWithProviders(<ModelDirsPage />);

    fireEvent.change(await screen.findByLabelText('Новый каталог моделей'), { target: { value: NEW_DIR } });
    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }));

    expect(await screen.findByText(NEW_DIR)).toBeDefined();
    expect(screen.getByText('не найден')).toBeDefined();
    await waitFor(() => expect(queryClient.isMutating() + queryClient.isFetching()).toBe(0));
    expect(requests).toEqual(['GET', 'PUT']);
  });
});
