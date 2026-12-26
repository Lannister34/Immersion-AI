import type { ApiProblem } from '@immersion/contracts/problems';
import type { RuntimeLogsResponse } from '@immersion/contracts/runtime';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { manualQueryIntervals } from '../../../test-support/manual-query-intervals';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubClipboard } from '../../../test-support/stub-clipboard';
import { stubFetch } from '../../../test-support/stub-fetch';
import { stubResizeObserver } from '../../../test-support/stub-resize-observer';
import { ServerLogsCard } from './server-logs-card';

const UNREADABLE: ApiProblem = {
  code: 'runtime_log_unreadable',
  message: 'Не удалось прочитать файл логов llama-server: D:/Данные/logs/llm-server.log.',
};

function logsOf(...lines: string[]): Response {
  return Response.json({ lines, status: 'running' } satisfies RuntimeLogsResponse);
}

function unreadable(): Response {
  return Response.json(UNREADABLE, { status: 500 });
}

async function openLogs(answer: () => Response) {
  stubFetch().mockImplementation(async () => answer());
  await renderWithProviders(<ServerLogsCard pid={4242} status="running" />);
  fireEvent.click(screen.getByRole('button', { name: /Логи сервера/ }));
}

describe('ServerLogsCard', () => {
  beforeEach(() => {
    stubResizeObserver();
  });

  it('copies every shown log line and confirms it', async () => {
    const written: string[] = [];
    stubClipboard(async (text) => {
      written.push(text);
    });
    stubFetch().mockImplementation(() =>
      Promise.resolve(Response.json({ lines: ['модель загружена', 'слушаю порт 5011'], status: 'running' })),
    );
    await renderWithProviders(<ServerLogsCard pid={4242} status="running" />);
    fireEvent.click(screen.getByRole('button', { name: 'Логи сервера' }));
    await screen.findByText(/слушаю порт 5011/);

    fireEvent.click(screen.getByRole('button', { name: 'Скопировать' }));

    expect(await screen.findByText('Скопировано')).toBeTruthy();
    expect(written).toEqual(['модель загружена\nслушаю порт 5011']);
  });

  it('says why the log cannot be read, instead of calling it empty', async () => {
    await openLogs(unreadable);

    expect(await screen.findByText(UNREADABLE.message)).toBeDefined();
    expect(screen.queryByText(/Логи пусты/)).toBeNull();
  });

  it('keeps the lines it has when the log stops being readable, adds the reason, and goes on polling until it is back', async () => {
    let answer = () => logsOf('модель загружена');
    await openLogs(() => answer());
    expect(await screen.findByText('модель загружена')).toBeDefined();

    answer = unreadable;
    manualQueryIntervals.fire();
    const withReason = await screen.findByText(/Не удалось прочитать файл логов/);
    expect(withReason.textContent).toBe(`модель загружена\n\n${UNREADABLE.message}`);

    answer = () => logsOf('модель загружена', 'ответ готов');
    manualQueryIntervals.fire();
    await waitFor(() => expect(withReason.textContent).toBe('модель загружена\nответ готов'));
  });
});
