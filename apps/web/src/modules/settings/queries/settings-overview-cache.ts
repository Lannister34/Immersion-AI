import type { SettingsOverviewResponse } from '@immersion/contracts/settings';
import type { QueryClient } from '@tanstack/react-query';

import { invalidateChatSessionDerivedQueries } from '../../chats/data';
import { settingsOverviewQueryKey } from './settings-overview-query';

export type SettingsOverviewPatch = Partial<Pick<SettingsOverviewResponse, 'profile' | 'sampler'>>;

export function readCachedSettingsOverview(queryClient: QueryClient): SettingsOverviewResponse | undefined {
  return queryClient.getQueryData<SettingsOverviewResponse>(settingsOverviewQueryKey);
}

export async function applySettingsSnapshot(
  queryClient: QueryClient,
  patch: SettingsOverviewPatch,
  sentFrom: SettingsOverviewResponse | undefined,
): Promise<void> {
  void invalidateChatSessionDerivedQueries(queryClient);

  const cached = readCachedSettingsOverview(queryClient);
  if (cached === undefined || cached !== sentFrom) {
    await queryClient.invalidateQueries({ queryKey: settingsOverviewQueryKey });
    return;
  }

  queryClient.setQueryData<SettingsOverviewResponse>(settingsOverviewQueryKey, { ...cached, ...patch });
  if (queryClient.isFetching({ queryKey: settingsOverviewQueryKey }) > 0) {
    void queryClient.invalidateQueries({ queryKey: settingsOverviewQueryKey });
  }
}
