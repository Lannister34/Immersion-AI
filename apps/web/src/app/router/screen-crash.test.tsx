import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiProblemError } from '../../test-support/api-problem-error';
import { createTestQueryClient } from '../../test-support/create-test-query-client';
import { reportCaughtError } from '../report-caught-error';
import { type AppRouter, createAppRouter } from '.';

interface Fault {
  thrown: unknown;
}

const faults = vi.hoisted(() => ({
  layout: null as Fault | null,
  screen: null as Fault | null,
}));

vi.mock('../layout/root-layout', async () => {
  const { Outlet } = await import('@tanstack/react-router');

  function RootLayout() {
    if (faults.layout) throw faults.layout.thrown;

    return (
      <>
        <nav>навигация</nav>
        <Outlet />
      </>
    );
  }

  return { RootLayout };
});

vi.mock('../../modules/scenarios', () => {
  function ScenariosScreen() {
    if (faults.screen) throw faults.screen.thrown;

    return <p>список сценариев</p>;
  }

  return { ScenarioEditorScreen: () => <p>редактор сценария</p>, ScenariosScreen };
});

function silenceConsole() {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  return vi.spyOn(console, 'error').mockImplementation(() => undefined);
}

async function renderCrashedAppAt(url: string): Promise<AppRouter> {
  const queryClient = createTestQueryClient();
  const router = createAppRouter(queryClient);
  router.update({ ...router.options, history: createMemoryHistory({ initialEntries: [url] }) });
  render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
    { onCaughtError: reportCaughtError },
  );

  await screen.findByRole('heading', { name: 'Не удалось открыть раздел' });

  return router;
}

function readDetails(): string | null | undefined {
  return screen.getByText('Подробности').closest('details')?.textContent;
}

afterEach(() => {
  faults.layout = null;
  faults.screen = null;
});

describe('a crash of one screen', () => {
  it('keeps the layout, tells what happened and is logged once with the component that threw', async () => {
    const consoleError = silenceConsole();
    const error = new TypeError("Cannot read properties of undefined (reading 'name')");
    faults.screen = { thrown: error };

    await renderCrashedAppAt('/scenarios');
    expect(screen.getByRole('navigation').textContent).toBe('навигация');
    expect(screen.getByText('Экран не открылся из-за ошибки интерфейса.')).toBeDefined();
    expect(readDetails()).toContain("Cannot read properties of undefined (reading 'name')");
    expect(consoleError.mock.calls).toEqual([[expect.any(String), error, expect.stringContaining('ScenariosScreen')]]);
  });

  it('shows the message of an API problem that is meant for the user', async () => {
    silenceConsole();
    faults.screen = { thrown: apiProblemError(503, 'storage_file_busy', 'Файл занят другой программой.') };

    await renderCrashedAppAt('/scenarios');
    expect(screen.getByText('Файл занят другой программой.')).toBeDefined();
  });

  it.each([
    ['a string with console format specifiers', '%s: сбой 100%'],
    ['a number', 404],
    ['a symbol', Symbol('сбой')],
  ])('shows and logs %s that was thrown instead of an Error', async (_kind, thrown) => {
    const consoleError = silenceConsole();
    faults.screen = { thrown };

    await renderCrashedAppAt('/scenarios');
    expect(screen.getByRole('navigation')).toBeDefined();
    expect(readDetails()).toContain(String(thrown));
    expect(consoleError.mock.calls).toEqual([[expect.not.stringContaining('%'), thrown, expect.any(String)]]);
  });

  it('opens the screen on Повторить once the fault is gone', async () => {
    silenceConsole();
    faults.screen = { thrown: new Error('сбой') };
    await renderCrashedAppAt('/scenarios');

    faults.screen = null;
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(await screen.findByText('список сценариев')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Не удалось открыть раздел' })).toBeNull();
  });

  it('is tried and logged once more when Повторить meets the same fault', async () => {
    const consoleError = silenceConsole();
    faults.screen = { thrown: new Error('первый сбой') };
    const router = await renderCrashedAppAt('/scenarios');

    faults.screen = { thrown: new Error('второй сбой') };
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));

    await waitFor(() => expect(readDetails()).toContain('второй сбой'));
    await waitFor(() => expect(router.state.status).toBe('idle'));
    expect(consoleError).toHaveBeenCalledTimes(2);
  });

  it('leaves the other screens reachable', async () => {
    silenceConsole();
    faults.screen = { thrown: new Error('сбой') };
    const router = await renderCrashedAppAt('/scenarios');

    await act(() => router.navigate({ to: '/scenarios/new' }));

    expect(await screen.findByText('редактор сценария')).toBeDefined();
    expect(screen.queryByRole('heading', { name: 'Не удалось открыть раздел' })).toBeNull();
  });
});

describe('a crash of the layout', () => {
  it('shows the same screen in place of the app, and Повторить brings the app back', async () => {
    silenceConsole();
    faults.layout = { thrown: new Error('сбой каркаса') };
    await renderCrashedAppAt('/scenarios');
    expect(readDetails()).toContain('сбой каркаса');

    faults.layout = null;
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(await screen.findByText('список сценариев')).toBeDefined();
    expect(screen.getByRole('navigation')).toBeDefined();
  });
});
