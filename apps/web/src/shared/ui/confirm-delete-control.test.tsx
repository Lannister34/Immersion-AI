import { type UseMutationResult, useMutation } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { apiProblemError } from '../../test-support/api-problem-error';
import { createDeferred, type Deferred } from '../../test-support/create-deferred';
import { renderWithProviders } from '../../test-support/render-with-providers';
import { ApiError } from '../api/api-error';
import { ConfirmDeleteControl, type ConfirmDeleteControlProps } from './confirm-delete-control';

const FALLBACK = 'Не удалось удалить карту.';

interface DeletableMapProps extends Partial<ConfirmDeleteControlProps> {
  deleteMap: () => Promise<void>;
}

function DeletableMap({ deleteMap, ...overrides }: DeletableMapProps) {
  const deletion: UseMutationResult<void, Error, void> = useMutation({ mutationFn: deleteMap });

  return (
    <ConfirmDeleteControl
      confirmLabel="Удалить"
      error={deletion.error}
      errorFallback={FALLBACK}
      isPending={deletion.isPending}
      onCancel={deletion.reset}
      onConfirm={() => deletion.mutate()}
      triggerLabel="Удалить карту"
      variant="row"
      {...overrides}
    />
  );
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name });
}

function heldDeletes(): { answers: Deferred<void>[]; deleteMap: () => Promise<void> } {
  const answers: Deferred<void>[] = [];
  return {
    answers,
    deleteMap: () => {
      const answer = createDeferred<void>();
      answers.push(answer);
      return answer.promise;
    },
  };
}

describe('ConfirmDeleteControl', () => {
  it('a failed delete keeps the confirmation open and shows the server message', async () => {
    const message = 'Файл «<b>карта</b>.json» занят другой программой.';
    await renderWithProviders(
      <DeletableMap deleteMap={() => Promise.reject(apiProblemError(503, 'storage_file_busy', message))} />,
    );

    fireEvent.click(button('Удалить карту'));
    fireEvent.click(button('Удалить'));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(message);
    expect(alert.querySelector('b')).toBeNull();
    expect(button('Удалить').disabled).toBe(false);
    expect(button('Не удалять').disabled).toBe(false);
  });

  it('a delete that timed out asks the user to check whether it went through', async () => {
    const timeout = new ApiError('timed out', { kind: 'timeout', method: 'DELETE' });
    await renderWithProviders(<DeletableMap deleteMap={() => Promise.reject(timeout)} />);

    fireEvent.click(button('Удалить карту'));
    fireEvent.click(button('Удалить'));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Сервер не ответил вовремя. Проверьте, выполнилось ли действие, прежде чем повторять его.',
    );
  });

  it('a failure the server did not explain shows the fallback', async () => {
    await renderWithProviders(<DeletableMap deleteMap={() => Promise.reject(new TypeError('Failed to fetch'))} />);

    fireEvent.click(button('Удалить карту'));
    fireEvent.click(button('Удалить'));

    expect((await screen.findByRole('alert')).textContent).toBe(FALLBACK);
  });

  it('names the open confirmation by the delete it asks about, not by the question a second time', async () => {
    await renderWithProviders(<DeletableMap deleteMap={() => Promise.resolve()} question="Удалить карту мира?" />);

    fireEvent.click(button('Удалить карту'));

    expect(screen.getByRole('group').getAttribute('aria-label')).toBe('Удалить карту');
    expect(screen.getByText('Удалить карту мира?')).toBeDefined();
  });

  it('cancel closes the confirmation and clears the error', async () => {
    await renderWithProviders(<DeletableMap deleteMap={() => Promise.reject(new Error('refused'))} />);
    fireEvent.click(button('Удалить карту'));
    fireEvent.click(button('Удалить'));
    await screen.findByRole('alert');

    fireEvent.click(button('Не удалять'));

    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(button('Удалить карту'));
    expect(button('Удалить')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('both buttons are disabled while the delete is pending', async () => {
    const { answers, deleteMap } = heldDeletes();
    await renderWithProviders(<DeletableMap deleteMap={deleteMap} />);
    fireEvent.click(button('Удалить карту'));

    fireEvent.click(button('Удалить'));

    await waitFor(() => expect(button('…').disabled).toBe(true));
    expect(button('Не удалять').disabled).toBe(true);
    fireEvent.click(button('…'));
    expect(answers).toHaveLength(1);
  });

  it('a retry drops the old error, and a successful delete closes the confirmation', async () => {
    const { answers, deleteMap } = heldDeletes();
    await renderWithProviders(<DeletableMap deleteMap={deleteMap} />);
    fireEvent.click(button('Удалить карту'));
    fireEvent.click(button('Удалить'));
    await waitFor(() => expect(answers).toHaveLength(1));
    answers[0]?.reject(new Error('refused'));
    await screen.findByRole('alert');

    fireEvent.click(button('Удалить'));
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(screen.queryByRole('alert')).toBeNull();
    answers[1]?.resolve();

    await waitFor(() => expect(button('Удалить карту').disabled).toBe(false));
    expect(screen.queryByRole('button', { name: 'Удалить' })).toBeNull();
  });

  it('opens on the failure it is mounted over', async () => {
    await renderWithProviders(<DeletableMap deleteMap={() => Promise.resolve()} error={new Error('refused')} />);

    expect(screen.getByRole('alert').textContent).toBe(FALLBACK);
    expect(button('Удалить')).toBeTruthy();
  });

  it('hides the neighbouring actions while it asks', async () => {
    await renderWithProviders(
      <DeletableMap
        actionsAfter={<button type="button">Открыть</button>}
        actionsBefore={<button type="button">Копия</button>}
        deleteMap={() => Promise.resolve()}
      />,
    );
    expect(screen.getAllByRole('button').map((item) => item.textContent?.trim())).toEqual(['Копия', '', 'Открыть']);

    fireEvent.click(button('Удалить карту'));
    expect(screen.queryByText('Копия')).toBeNull();
    expect(screen.queryByText('Открыть')).toBeNull();

    fireEvent.click(button('Не удалять'));
    expect(button('Копия')).toBeTruthy();
    expect(button('Открыть')).toBeTruthy();
  });

  it.each([
    'menu',
    'overlay',
    'row',
    'toolbar',
  ] as const)('the %s variant keeps focus in the control', async (variant) => {
    await renderWithProviders(
      <DeletableMap
        actionsBefore={<button type="button">Копия</button>}
        deleteMap={() => Promise.resolve()}
        question="удалить карту?"
        variant={variant}
      />,
    );
    const ask = button('Удалить карту');

    ask.focus();
    fireEvent.click(ask);
    expect(document.activeElement).toBe(button('Удалить'));

    button('Не удалять').focus();
    fireEvent.click(button('Не удалять'));
    expect(document.activeElement).toBe(button('Удалить карту'));
  });

  it('a held key that asked for the delete does not confirm it', async () => {
    await renderWithProviders(<DeletableMap deleteMap={() => Promise.resolve()} />);
    fireEvent.click(button('Удалить карту'));

    expect(fireEvent.keyDown(button('Удалить'), { key: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(button('Удалить'), { key: 'Enter' })).toBe(true);
  });

  it('a disabled control does not ask', async () => {
    await renderWithProviders(<DeletableMap deleteMap={() => Promise.resolve()} disabled />);

    fireEvent.click(button('Удалить карту'));

    expect(button('Удалить карту').disabled).toBe(true);
  });

  it('shows the message its caller words for the error', async () => {
    const describeError = vi.fn(() => 'Такой карты больше нет.');
    const refusal = apiProblemError(404, 'map_not_found', 'gone');
    await renderWithProviders(<DeletableMap deleteMap={() => Promise.reject(refusal)} describeError={describeError} />);
    fireEvent.click(button('Удалить карту'));
    fireEvent.click(button('Удалить'));

    expect((await screen.findByRole('alert')).textContent).toBe('Такой карты больше нет.');
    expect(describeError).toHaveBeenCalledWith(refusal, FALLBACK);
  });
});
