import type { ScenarioSummaryDto } from '@immersion/contracts/scenarios';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { createEditorDraftStore } from '../../../shared/drafts/editor-draft-store';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { ScenarioRow } from './scenario-row';

const scenario: ScenarioSummaryDto = {
  concept: null,
  createdAt: '2026-10-01T09:00:00.000Z',
  id: 'gavan-noch',
  name: 'Ночная гавань',
  preview: 'Туман над причалом.',
  tags: ['нуар'],
  updatedAt: '2026-10-02T09:00:00.000Z',
};

function pressFocused(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
}

describe('ScenarioRow', () => {
  it('keeps focus on the same button when asking to delete, so keyboard users stay in place', async () => {
    await renderWithProviders(<ScenarioRow scenario={scenario} />);
    const askDelete = screen.getByTitle('Удалить сценарий');

    pressFocused(askDelete);

    expect(screen.getByText('Удалить')).toBe(askDelete);
    expect(document.activeElement).toBe(askDelete);
  });

  it('returns focus to the delete button when cancelling the delete, not to a button that starts a chat', async () => {
    await renderWithProviders(<ScenarioRow scenario={scenario} />);
    pressFocused(screen.getByTitle('Удалить сценарий'));

    pressFocused(screen.getByTitle('Не удалять'));

    expect(screen.getByText('Начать чат')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTitle('Удалить сценарий'));
  });

  it('shows why a delete failed and keeps asking', async () => {
    stubFetch().mockResolvedValue(
      Response.json({ code: 'scenario_not_found', message: 'Сценарий не найден.' }, { status: 404 }),
    );
    await renderWithProviders(<ScenarioRow scenario={scenario} />);

    fireEvent.click(screen.getByTitle('Удалить сценарий'));
    fireEvent.click(screen.getByText('Удалить'));

    expect((await screen.findByRole('alert')).textContent).toBe('Сценарий не найден.');
    expect(screen.getByTitle('Не удалять')).toBeTruthy();
  });

  it('forgets the unsaved editor draft of a scenario deleted from the list', async () => {
    const deletes: string[] = [];
    stubFetch().mockImplementation((input, init) => {
      if (init?.method === 'DELETE') {
        deletes.push(String(input));
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return new Promise<Response>(() => {});
    });
    const store = createEditorDraftStore();
    store.write('scenario', scenario.id, { name: 'Шхуна' }, scenario.updatedAt);
    store.write('scenario', 'mayak', { name: 'Маяк' }, scenario.updatedAt);
    await renderWithProviders(<ScenarioRow scenario={scenario} />, { editorDraftStore: store });

    fireEvent.click(screen.getByTitle('Удалить сценарий'));
    fireEvent.click(screen.getByText('Удалить'));

    await waitFor(() => expect(store.read('scenario', scenario.id)).toBeNull());
    expect(deletes).toHaveLength(1);
    expect(store.read('scenario', 'mayak')).not.toBeNull();
  });

  it('shows why a chat from the scenario did not start and offers the button again', async () => {
    const commands: unknown[] = [];
    stubFetch().mockImplementation((_input, init) => {
      commands.push(JSON.parse(String(init?.body)));
      return Promise.resolve(
        Response.json({ code: 'scenario_not_found', message: 'Сценарий не найден.' }, { status: 404 }),
      );
    });
    await renderWithProviders(<ScenarioRow scenario={scenario} />);
    const start = screen.getByTitle<HTMLButtonElement>('Начать новый чат по сценарию');

    fireEvent.click(start);

    expect((await screen.findByRole('alert')).textContent).toBe('Сценарий не найден.');
    expect(start.disabled).toBe(false);
    expect(commands).toEqual([{ scenarioId: scenario.id }]);
  });
});
