import type { RuntimeOverviewResponse } from '@immersion/contracts/runtime';
import { useQuery } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createDeferred } from '../../../test-support/create-deferred';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { runtimeOverviewQueryKey, runtimeOverviewQueryOptions } from '../queries/runtime-overview-query';
import { ModelDirsCard } from './model-dirs-card';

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

  it('a poll that started before the save does not bring the old directories back', async () => {
    let answerPoll: (response: Response) => void = () => undefined;
    const latePoll = new Promise<Response>((resolve) => {
      answerPoll = resolve;
    });
    const requests: string[] = [];
    stubFetch().mockImplementation(async (_input, init) => {
      const method = init?.method ?? 'GET';
      requests.push(method);

      if (method === 'PUT') {
        return Response.json(overviewWith(['models', NEW_DIR]));
      }

      return requests.length === 1 ? Response.json(overviewWith(['models'])) : latePoll;
    });
    const { queryClient } = await renderWithProviders(<ModelDirsPage />);
    const newDirInput = await screen.findByLabelText('Новый каталог моделей');

    const poll = queryClient.refetchQueries({ queryKey: runtimeOverviewQueryKey });
    await waitFor(() => expect(requests).toEqual(['GET', 'GET']));
    fireEvent.change(newDirInput, { target: { value: NEW_DIR } });
    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }));
    expect(await screen.findByText(NEW_DIR)).toBeDefined();

    answerPoll(Response.json(overviewWith(['models'])));
    await poll;
    await waitFor(() => expect(queryClient.isMutating() + queryClient.isFetching()).toBe(0));

    expect(screen.getByText(NEW_DIR)).toBeDefined();
    expect(requests).toEqual(['GET', 'GET', 'PUT']);
  });

  it('a failed folder dialog stops being reported once a path is typed, so a refused save is seen', async () => {
    const pickFailure = 'Не удалось открыть системный диалог выбора каталога. Введите путь вручную.';
    const saveFailure = 'Файл настроек занят другой программой.';
    stubFetch().mockImplementation(async (input, init) => {
      if (String(input).endsWith('/pick-directory')) {
        return Response.json({ code: 'directory_picker_failed', message: pickFailure }, { status: 502 });
      }

      return init?.method === 'PUT'
        ? Response.json({ code: 'storage_file_busy', message: saveFailure }, { status: 503 })
        : Response.json(overviewWith(['models']));
    });
    await renderWithProviders(<ModelDirsPage />);
    const newDirInput = await screen.findByLabelText('Новый каталог моделей');

    fireEvent.click(screen.getByRole('button', { name: 'Выбрать' }));
    expect((await screen.findByRole('alert')).textContent).toBe(pickFailure);

    fireEvent.change(newDirInput, { target: { value: NEW_DIR } });
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Добавить' }));
    expect((await screen.findByRole('alert')).textContent).toBe(saveFailure);
  });

  it('removing a directory after a failed folder dialog shows why the save was refused', async () => {
    const saveFailure = 'Файл настроек занят другой программой.';
    stubFetch().mockImplementation(async (input, init) => {
      if (String(input).endsWith('/pick-directory')) {
        return Response.json({ code: 'directory_picker_failed', message: 'Введите путь вручную.' }, { status: 502 });
      }

      return init?.method === 'PUT'
        ? Response.json({ code: 'storage_file_busy', message: saveFailure }, { status: 503 })
        : Response.json(overviewWith(['models']));
    });
    await renderWithProviders(<ModelDirsPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Выбрать' }));
    await screen.findByText('Введите путь вручную.');
    fireEvent.click(screen.getByRole('button', { name: 'Убрать' }));

    expect(await screen.findByText(saveFailure)).toBeDefined();
    expect(screen.queryByText('Введите путь вручную.')).toBeNull();
  });

  it('typing while the folder dialog is open keeps waiting for it and saves the folder it returns', async () => {
    const dialog = createDeferred<Response>();
    const saved: unknown[] = [];
    stubFetch().mockImplementation(async (input, init) => {
      if (String(input).endsWith('/pick-directory')) return dialog.promise;
      if (init?.method !== 'PUT') return Response.json(overviewWith(['models']));

      saved.push(JSON.parse(String(init.body)));
      return Response.json(overviewWith(['models', NEW_DIR]));
    });
    await renderWithProviders(<ModelDirsPage />);
    const newDirInput = await screen.findByLabelText('Новый каталог моделей');

    fireEvent.click(screen.getByRole('button', { name: 'Выбрать' }));
    const pending = await screen.findByRole<HTMLButtonElement>('button', { name: 'Ждём диалог…' });
    fireEvent.change(newDirInput, { target: { value: 'D:\\Черновик' } });
    expect(pending.textContent).toContain('Ждём диалог…');
    expect(pending.disabled).toBe(true);

    dialog.resolve(Response.json({ path: NEW_DIR }));
    expect(await screen.findByText(NEW_DIR)).toBeDefined();
    expect(saved).toEqual([{ modelsDirs: ['models', NEW_DIR] }]);
  });
});
