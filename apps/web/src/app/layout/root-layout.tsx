import type { RuntimeOverviewResponse } from '@immersion/contracts/runtime';
import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { Outlet } from '@tanstack/react-router';

import { characterListQueryOptions } from '../../modules/characters/queries/character-list-query';
import { chatListQueryOptions } from '../../modules/chats/queries/chat-list-query';
import { lorebookListQueryOptions } from '../../modules/lorebooks/queries/lorebook-list-query';
import { libraryPromptListQueryOptions } from '../../modules/prompt-library';
import { scenarioListQueryOptions } from '../../modules/scenarios/queries/scenario-list-query';
import { runtimeOverviewQueryOptions } from '../../modules/server-control/queries/runtime-overview-query';
import { settingsOverviewQueryOptions } from '../../modules/settings';
import { pollingInterval } from '../../shared/api/poll-backoff';
import { type RuntimeBadgeStatus, Sidebar } from './sidebar';
import { useMobileNavigationOverlays } from './use-mobile-navigation-overlays';

const pollRuntimeOverview = pollingInterval(5_000);

interface RuntimeBadge {
  status: RuntimeBadgeStatus;
  label: string;
  detail?: string | undefined;
}

function describeRuntime(query: UseQueryResult<RuntimeOverviewResponse>): RuntimeBadge {
  if (query.isError) {
    return { status: 'error', label: 'Ошибка runtime', detail: 'API не отвечает' };
  }

  const overview = query.data;

  if (!overview) {
    return { status: 'stopped', label: 'Runtime ещё не загружен' };
  }

  const { serverStatus, serverConfig } = overview;

  switch (serverStatus.status) {
    case 'running': {
      const modelName = serverStatus.model ?? 'модель не выбрана';
      return { status: 'running', label: modelName, detail: `port ${serverConfig.port}` };
    }
    case 'starting':
      return { status: 'starting', label: 'Запуск runtime…' };
    case 'stopping':
      return { status: 'starting', label: 'Остановка runtime…' };
    case 'error':
      return { status: 'error', label: 'Ошибка запуска', detail: serverStatus.error ?? undefined };
    default:
      return { status: 'stopped', label: 'Runtime остановлен' };
  }
}

export function RootLayout() {
  const { closeMobileNav, isMobileNavOpen } = useMobileNavigationOverlays();
  const runtimeOverviewQuery = useQuery({
    ...runtimeOverviewQueryOptions(),
    refetchInterval: pollRuntimeOverview,
  });
  const settingsQuery = useQuery(settingsOverviewQueryOptions());
  const chatListQuery = useQuery(chatListQueryOptions());
  const characterListQuery = useQuery(characterListQueryOptions());
  const scenarioListQuery = useQuery(scenarioListQueryOptions());
  const lorebookListQuery = useQuery(lorebookListQueryOptions());
  const libraryPromptListQuery = useQuery(libraryPromptListQueryOptions());

  const runtime = describeRuntime(runtimeOverviewQuery);
  const userName = settingsQuery.data?.profile.userName?.trim();
  const persona = userName
    ? {
        initial: userName.slice(0, 1).toUpperCase(),
        name: userName,
      }
    : undefined;

  const workspaceCounts = {
    '/chat': chatListQuery.data?.items.length,
    '/characters': characterListQuery.data?.items.length,
    '/scenarios': scenarioListQuery.data?.items.length,
    '/lorebooks': lorebookListQuery.data?.items.length,
    '/prompts': libraryPromptListQuery.data?.items.length,
  } as const;

  return (
    <div className="frame">
      <Sidebar
        isMobileOpen={isMobileNavOpen}
        onMobileClose={closeMobileNav}
        persona={persona}
        runtime={runtime}
        workspaceCounts={workspaceCounts}
      />
      <Outlet />
    </div>
  );
}
