import { useQuery } from '@tanstack/react-query';
import { Outlet } from '@tanstack/react-router';

import { characterListQueryOptions } from '../../modules/characters/queries/character-list-query';
import { chatListQueryOptions } from '../../modules/chats/queries/chat-list-query';
import { lorebookListQueryOptions } from '../../modules/lorebooks/queries/lorebook-list-query';
import { libraryPromptListQueryOptions } from '../../modules/prompt-library';
import { scenarioListQueryOptions } from '../../modules/scenarios/queries/scenario-list-query';
import { useRuntimeBadge } from '../../modules/server-control';
import { settingsOverviewQueryOptions } from '../../modules/settings';
import { Sidebar } from './sidebar';
import { useMobileNavigationOverlays } from './use-mobile-navigation-overlays';

export function RootLayout() {
  const { closeMobileNav, isMobileNavOpen } = useMobileNavigationOverlays();
  const runtime = useRuntimeBadge();
  const settingsQuery = useQuery(settingsOverviewQueryOptions());
  const chatListQuery = useQuery(chatListQueryOptions());
  const characterListQuery = useQuery(characterListQueryOptions());
  const scenarioListQuery = useQuery(scenarioListQueryOptions());
  const lorebookListQuery = useQuery(lorebookListQueryOptions());
  const libraryPromptListQuery = useQuery(libraryPromptListQueryOptions());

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
