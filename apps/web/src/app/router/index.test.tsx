import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ChatListFilter } from '../../modules/chats';
import { type AppRouter, createAppRouter } from '.';

interface ChatListScreenProps {
  filter: ChatListFilter;
  onFilterChange: (filter: ChatListFilter) => void;
}

interface ChatSessionScreenProps {
  chatId: string;
}

interface CharacterEditorScreenProps {
  characterId: string | null;
}

interface ScenarioEditorScreenProps {
  scenarioId: string | null;
}

interface LorebookEditorScreenProps {
  lorebookId: string | null;
}

interface LibraryPromptEditorScreenProps {
  promptId: string | null;
}

interface EditorProbeProps {
  label: string;
}

vi.mock('../layout/root-layout', async () => {
  const { Outlet } = await import('@tanstack/react-router');
  return { RootLayout: () => <Outlet /> };
});

vi.mock('../../modules/chats', async () => {
  const { useState } = await import('react');

  function ChatSessionScreen({ chatId }: ChatSessionScreenProps) {
    const [draft, setDraft] = useState('');

    return (
      <>
        <p>{`chat session:${chatId}`}</p>
        <input
          autoComplete="off"
          aria-label={`draft of ${chatId}`}
          onChange={(event) => setDraft(event.currentTarget.value)}
          value={draft}
        />
      </>
    );
  }

  return {
    ChatListScreen: ({ filter, onFilterChange }: ChatListScreenProps) => (
      <>
        <p>{`chat list:${filter.kind === 'character' ? filter.characterId : filter.kind}`}</p>
        <button onClick={() => onFilterChange({ kind: 'character', characterId: '123' })} type="button">
          character 123
        </button>
        <button onClick={() => onFilterChange({ kind: 'free' })} type="button">
          free
        </button>
        <button onClick={() => onFilterChange({ kind: 'all' })} type="button">
          all
        </button>
      </>
    ),
    ChatSessionScreen,
    useLibraryPromptChatStarter: () => ({ error: null, failedPromptId: null, pendingPromptId: null, start: () => {} }),
  };
});

const { EditorProbe } = await vi.hoisted(async () => {
  const { useState } = await import('react');

  function EditorProbe({ label }: EditorProbeProps) {
    const [value, setValue] = useState('');

    return (
      <>
        <p>{label}</p>
        <input
          autoComplete="off"
          aria-label={`input of ${label}`}
          onChange={(event) => setValue(event.currentTarget.value)}
          value={value}
        />
      </>
    );
  }

  return { EditorProbe };
});

vi.mock('../../modules/characters', () => ({
  CharactersScreen: () => <p>characters</p>,
  CharacterEditorScreen: ({ characterId }: CharacterEditorScreenProps) => (
    <EditorProbe label={`character editor:${String(characterId)}`} />
  ),
}));

vi.mock('../../modules/scenarios', () => ({
  ScenariosScreen: () => <p>scenarios</p>,
  ScenarioEditorScreen: ({ scenarioId }: ScenarioEditorScreenProps) => (
    <EditorProbe label={`scenario editor:${String(scenarioId)}`} />
  ),
}));

vi.mock('../../modules/lorebooks', () => ({
  LorebooksScreen: () => <p>lorebooks</p>,
  LorebookEditorScreen: ({ lorebookId }: LorebookEditorScreenProps) => (
    <EditorProbe label={`lorebook editor:${String(lorebookId)}`} />
  ),
}));

vi.mock('../../modules/prompt-library', () => ({
  PromptLibraryScreen: () => <p>prompt library</p>,
  LibraryPromptEditorScreen: ({ promptId }: LibraryPromptEditorScreenProps) => (
    <EditorProbe label={`prompt editor:${promptId}`} />
  ),
  LibraryPromptNewScreen: () => <EditorProbe label="prompt editor:null" />,
}));

vi.mock('../../modules/server-control', () => ({ ServerControlScreen: () => <p>server</p> }));

vi.mock('../../modules/settings', () => ({ SettingsScreen: () => <p>settings</p> }));

interface LoadedApp {
  app: ReactElement;
  router: AppRouter;
}

async function loadAppAt(url: string): Promise<LoadedApp> {
  const queryClient = new QueryClient();
  const router = createAppRouter(queryClient);
  router.update({ ...router.options, history: createMemoryHistory({ initialEntries: [url] }) });
  await router.load();

  return {
    app: (
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    ),
    router,
  };
}

async function renderAt(url: string): Promise<string> {
  const { app } = await loadAppAt(url);

  return renderToString(app);
}

describe('app router', () => {
  it.each([
    ['/chat/7f9c1d2e-0000-4000-8000-000000000001', 'chat session:7f9c1d2e-0000-4000-8000-000000000001'],
    ['/characters/new', 'character editor:null'],
    ['/characters/aria-card', 'character editor:aria-card'],
    ['/scenarios/new', 'scenario editor:null'],
    ['/scenarios/harbour-night', 'scenario editor:harbour-night'],
    ['/lorebooks/new', 'lorebook editor:null'],
    ['/lorebooks/meander-studio', 'lorebook editor:meander-studio'],
    ['/prompts', 'prompt library'],
    ['/prompts/new', 'prompt editor:null'],
    [`/prompts/${encodeURIComponent('Ведущий.json')}`, 'prompt editor:Ведущий.json'],
  ])('a code-based route has its path as its id, so getRouteApi of %s renders %s', async (url, expected) => {
    expect(await renderAt(url)).toContain(expected);
  });

  it.each([
    ['/chat', 'all'],
    [`/chat?characterId=${encodeURIComponent('шкипер.json')}`, 'шкипер.json'],
    ['/chat?free=true', 'free'],
    ['/chat?characterId=aria.json&free=true', 'aria.json'],
  ])('hands the search of %s to the chat list as the filter %s', async (url, filter) => {
    expect(await renderAt(url)).toContain(`<p>chat list:${filter}</p>`);
  });

  it.each([
    `/chat?character=${encodeURIComponent('Мария')}`,
    '/chat?characterId=%20',
    '/chat?characterId=123',
    '/chat?characterId=["a.json"]',
    '/chat?free=false',
    '/chat?free=1',
  ])('opens the full chat list for the old or invalid search of %s', async (url) => {
    expect(await renderAt(url)).toContain('<p>chat list:all</p>');
  });

  it('reads back the filter it wrote into the address, also for an id that looks like a number', async () => {
    const { app, router } = await loadAppAt('/chat');
    render(app);

    fireEvent.click(await screen.findByRole('button', { name: 'character 123' }));
    expect(await screen.findByText('chat list:123')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'free' }));
    expect(await screen.findByText('chat list:free')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'all' }));
    expect(await screen.findByText('chat list:all')).toBeDefined();
    expect(router.state.location.href).toBe('/chat');
  });

  it('redirects the root path to the chat list and leaves no root entry behind for the back button', async () => {
    const { app, router } = await loadAppAt('/');
    render(app);

    expect(await screen.findByText('chat list:all')).toBeDefined();
    expect(router.state.location.pathname).toBe('/chat');
    expect(router.history.length).toBe(1);
  });

  it('renders the not-found screen for an unknown path', async () => {
    expect(await renderAt('/missing-route')).toContain('Страница не найдена');
  });

  it('mounts a new chat screen for each chat id, so a draft typed in one chat is gone in the next', async () => {
    const firstChatId = '7f9c1d2e-0000-4000-8000-000000000001';
    const branchChatId = '7f9c1d2e-0000-4000-8000-000000000002';
    const { app, router } = await loadAppAt(`/chat/${firstChatId}`);
    render(app);
    const firstDraft = await screen.findByRole('textbox', { name: `draft of ${firstChatId}` });
    fireEvent.change(firstDraft, { target: { value: 'черновик' } });
    expect(firstDraft).toHaveProperty('value', 'черновик');

    await act(() => router.navigate({ to: '/chat/$chatId', params: { chatId: branchChatId } }));

    const branchDraft = await screen.findByRole('textbox', { name: `draft of ${branchChatId}` });
    expect(branchDraft).toHaveProperty('value', '');
  });

  it.each([
    ['character', '/characters/first', { to: '/characters/$characterId', params: { characterId: 'second' } }],
    ['scenario', '/scenarios/first', { to: '/scenarios/$scenarioId', params: { scenarioId: 'second' } }],
    ['lorebook', '/lorebooks/first', { to: '/lorebooks/$lorebookId', params: { lorebookId: 'second' } }],
    ['prompt', '/prompts/first', { to: '/prompts/$promptId', params: { promptId: 'second' } }],
  ] as const)('mounts a new %s editor for each id, so one entity never shows the state of another', async (kind, url, next) => {
    const { app, router } = await loadAppAt(url);
    render(app);
    const firstInput = await screen.findByRole('textbox', { name: `input of ${kind} editor:first` });
    fireEvent.change(firstInput, { target: { value: 'правка' } });

    await act(() => router.navigate(next));

    const secondInput = await screen.findByRole('textbox', { name: `input of ${kind} editor:second` });
    expect(secondInput).toHaveProperty('value', '');
  });
});
