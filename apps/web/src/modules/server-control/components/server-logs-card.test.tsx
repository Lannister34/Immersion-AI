import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubClipboard } from '../../../test-support/stub-clipboard';
import { stubFetch } from '../../../test-support/stub-fetch';
import { stubResizeObserver } from '../../../test-support/stub-resize-observer';
import { ServerLogsCard } from './server-logs-card';

describe('ServerLogsCard', () => {
  it('copies every shown log line and confirms it', async () => {
    stubResizeObserver();
    const written: string[] = [];
    stubClipboard(async (text) => {
      written.push(text);
    });
    stubFetch().mockImplementation(() =>
      Promise.resolve(Response.json({ lines: ['модель загружена', 'слушаю порт 5011'], status: 'running' })),
    );
    await renderWithProviders(<ServerLogsCard status="running" />);
    fireEvent.click(screen.getByRole('button', { name: 'Логи сервера' }));
    await screen.findByText(/слушаю порт 5011/);

    fireEvent.click(screen.getByRole('button', { name: 'Скопировать' }));

    expect(await screen.findByText('Скопировано')).toBeTruthy();
    expect(written).toEqual(['модель загружена\nслушаю порт 5011']);
  });
});
