import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, createRoute, createRouter, redirect } from '@tanstack/react-router';

import { CharactersScreen } from '../../modules/characters';
import { LorebooksScreen } from '../../modules/lorebooks';
import { ScenariosScreen } from '../../modules/scenarios';
import { ServerControlScreen } from '../../modules/server-control';
import { SettingsScreen } from '../../modules/settings';
import { CharacterEditorRouteComponent } from '../../routes/character-editor-route-component';
import { CharacterNewRouteComponent } from '../../routes/character-new-route-component';
import { ChatIndexRouteComponent } from '../../routes/chat-index-route-component';
import { ChatSessionRouteComponent } from '../../routes/chat-session-route-component';
import { LibraryPromptEditorRouteComponent } from '../../routes/library-prompt-editor-route-component';
import { LibraryPromptNewRouteComponent } from '../../routes/library-prompt-new-route-component';
import { LorebookEditorRouteComponent } from '../../routes/lorebook-editor-route-component';
import { LorebookNewRouteComponent } from '../../routes/lorebook-new-route-component';
import { NotFoundRouteComponent } from '../../routes/not-found-route-component';
import { PromptLibraryRouteComponent } from '../../routes/prompt-library-route-component';
import { RouteErrorScreen } from '../../routes/route-error-screen';
import { ScenarioEditorRouteComponent } from '../../routes/scenario-editor-route-component';
import { ScenarioNewRouteComponent } from '../../routes/scenario-new-route-component';
import { RootLayout } from '../layout/root-layout';

interface AppRouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<AppRouterContext>()({
  component: RootLayout,
  notFoundComponent: NotFoundRouteComponent,
});

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/chat' });
  },
});

interface ChatListSearch {
  character?: string;
}

function validateChatListSearch(search: Record<string, unknown>): ChatListSearch {
  const character = typeof search.character === 'string' ? search.character.trim() : '';

  return character.length > 0 ? { character } : {};
}

const chatIndexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chat',
  component: ChatIndexRouteComponent,
  validateSearch: validateChatListSearch,
});

const chatSessionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chat/$chatId',
  component: ChatSessionRouteComponent,
});

const charactersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/characters',
  component: CharactersScreen,
});

const characterNewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/characters/new',
  component: CharacterNewRouteComponent,
});

const characterEditorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/characters/$characterId',
  component: CharacterEditorRouteComponent,
});

const scenariosRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/scenarios',
  component: ScenariosScreen,
});

const scenarioNewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/scenarios/new',
  component: ScenarioNewRouteComponent,
});

const scenarioEditorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/scenarios/$scenarioId',
  component: ScenarioEditorRouteComponent,
});

const lorebooksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lorebooks',
  component: LorebooksScreen,
});

const lorebookNewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lorebooks/new',
  component: LorebookNewRouteComponent,
});

const lorebookEditorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lorebooks/$lorebookId',
  component: LorebookEditorRouteComponent,
});

const promptsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/prompts',
  component: PromptLibraryRouteComponent,
});

const promptNewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/prompts/new',
  component: LibraryPromptNewRouteComponent,
});

const promptEditorRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/prompts/$promptId',
  component: LibraryPromptEditorRouteComponent,
});

const serverRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/server',
  component: ServerControlScreen,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  component: SettingsScreen,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  chatIndexRoute,
  chatSessionRoute,
  charactersRoute,
  characterNewRoute,
  characterEditorRoute,
  scenariosRoute,
  scenarioNewRoute,
  scenarioEditorRoute,
  lorebooksRoute,
  lorebookNewRoute,
  lorebookEditorRoute,
  promptsRoute,
  promptNewRoute,
  promptEditorRoute,
  serverRoute,
  settingsRoute,
]);

export type AppRouter = ReturnType<typeof createRouter<typeof routeTree>>;

export function createAppRouter(queryClient: QueryClient): AppRouter {
  return createRouter({
    routeTree,
    context: {
      queryClient,
    },
    defaultErrorComponent: RouteErrorScreen,
    defaultPreload: 'intent',
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}
