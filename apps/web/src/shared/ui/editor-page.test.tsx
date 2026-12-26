import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { apiProblemError } from '../../test-support/api-problem-error';
import { renderWithProviders } from '../../test-support/render-with-providers';
import { type EditorLoadError, EditorPage } from './editor-page';

interface RenderPageProps {
  loadError: EditorLoadError | null;
}

function renderPage({ loadError }: RenderPageProps) {
  return renderWithProviders(
    <EditorPage crumbs={[{ label: 'Сценарии', to: '/scenarios' }]} loadError={loadError} subtitle="…" title="Сценарий">
      <p>форма</p>
    </EditorPage>,
  );
}

describe('EditorPage', () => {
  it('says in plain words that the API may be stopped when the record did not load', async () => {
    await renderPage({
      loadError: {
        error: new Error('GET /api/scenarios/gavan could not reach the server.'),
        title: 'Не загружен',
      },
    });

    expect(screen.getByRole('heading', { level: 2, name: 'Не загружен' })).toBeDefined();
    expect(screen.getByText('Возможно, API остановлен. Проверьте, что он запущен, и повторите попытку.')).toBeDefined();
    expect(screen.queryByText('форма')).toBeNull();
  });

  it('shows the reason the API gave instead of a guess', async () => {
    await renderPage({
      loadError: {
        error: apiProblemError(404, 'scenario_not_found', 'Сценарий не найден.'),
        title: 'Не загружен',
      },
    });

    expect(screen.getByText('Сценарий не найден.')).toBeDefined();
  });

  it('shows its content when nothing failed', async () => {
    await renderPage({ loadError: null });

    expect(screen.getByText('форма')).toBeDefined();
  });
});
