import {
  DEFAULT_SAMPLING_PARAMETERS,
  type SettingsOverviewResponse,
  type SettingsProfile,
  type SettingsSamplerOverview,
} from '@immersion/contracts/settings';
import { type QueryClient, QueryObserver } from '@tanstack/react-query';
import { describe, expect, it, onTestFinished } from 'vitest';

import { createDeferred } from '../../../test-support/create-deferred';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { hangUntilAborted } from '../../../test-support/hang-until-aborted';
import { stubFetch } from '../../../test-support/stub-fetch';
import { waitUntilPasses } from '../../../test-support/wait-until-passes';
import { chatSessionDerivedQueryKey, chatSessionQueryKey } from '../../chats/data';
import { applySettingsSnapshot, readCachedSettingsOverview } from './settings-overview-cache';
import { settingsOverviewQueryKey, settingsOverviewQueryOptions } from './settings-overview-query';

const PROFILE: SettingsProfile = {
  messageFormatting: { actionsItalic: true, quotesHighlighted: false },
  responseLanguage: 'ru',
  streamingEnabled: true,
  systemPromptTemplate: '',
  thinkingEnabled: true,
  userName: 'Тестер',
  userPersona: '',
};

function samplerBinding(...modelNames: string[]): SettingsSamplerOverview {
  return {
    activePresetId: 'default',
    modelBindingCount: modelNames.length,
    modelBindings: modelNames.map((modelName) => ({ modelName, presetId: 'default' })),
    presets: [{ ...DEFAULT_SAMPLING_PARAMETERS, id: 'default', name: 'Default' }],
  };
}

const BEFORE: SettingsOverviewResponse = { profile: PROFILE, sampler: samplerBinding() };

function arrangeCache(overview: SettingsOverviewResponse = BEFORE): QueryClient {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(settingsOverviewQueryKey, overview);
  return queryClient;
}

function openOverview(queryClient: QueryClient): void {
  const observer = new QueryObserver(queryClient, { ...settingsOverviewQueryOptions(), staleTime: 60_000 });
  onTestFinished(observer.subscribe(() => undefined));
}

function isStale(queryClient: QueryClient, queryKey: readonly unknown[]): boolean | undefined {
  return queryClient.getQueryState(queryKey)?.isInvalidated;
}

describe('applySettingsSnapshot', () => {
  it('a snapshot merges into the cached overview without refetching it', async () => {
    const fetch = stubFetch();
    const queryClient = arrangeCache();
    openOverview(queryClient);
    const sampler = samplerBinding('Маяк.gguf');

    await applySettingsSnapshot(queryClient, { sampler }, readCachedSettingsOverview(queryClient));

    expect(readCachedSettingsOverview(queryClient)).toEqual({ profile: PROFILE, sampler });
    expect(isStale(queryClient, settingsOverviewQueryKey)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('marks every chat reply preview stale and leaves the chats themselves alone', async () => {
    const queryClient = arrangeCache();
    const previews = ['mayak', 'gavan'].map((chatId) => [...chatSessionDerivedQueryKey(chatId), 'reply-preview', '']);
    for (const queryKey of [...previews, chatSessionQueryKey('mayak')]) {
      queryClient.setQueryData(queryKey, 'данные');
    }

    await applySettingsSnapshot(queryClient, { profile: PROFILE }, readCachedSettingsOverview(queryClient));

    expect(previews.map((queryKey) => isStale(queryClient, queryKey))).toEqual([true, true]);
    expect(isStale(queryClient, chatSessionQueryKey('mayak'))).toBe(false);
  });

  it('with no overview cached, writes no partial one', async () => {
    const queryClient = createTestQueryClient();

    await applySettingsSnapshot(queryClient, { sampler: samplerBinding('Маяк.gguf') }, undefined);

    expect(readCachedSettingsOverview(queryClient)).toBeUndefined();
  });

  it('an answer that comes after a later write is not written, and the server is asked instead', async () => {
    const stored = { ...BEFORE, sampler: samplerBinding('Маяк.gguf', 'Гавань.gguf') };
    const fetch = stubFetch().mockResolvedValue(Response.json(stored));
    const queryClient = arrangeCache();
    openOverview(queryClient);
    const sentFrom = readCachedSettingsOverview(queryClient);

    await applySettingsSnapshot(queryClient, { sampler: stored.sampler }, sentFrom);
    expect(fetch).not.toHaveBeenCalled();
    await applySettingsSnapshot(queryClient, { sampler: samplerBinding('Маяк.gguf') }, sentFrom);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(readCachedSettingsOverview(queryClient)).toEqual(stored);
  });

  it('a read that started before the write cannot bring the old settings back', async () => {
    const restarted = createDeferred<Response>();
    const fetch = stubFetch().mockImplementationOnce(hangUntilAborted).mockReturnValueOnce(restarted.promise);
    const queryClient = arrangeCache();
    openOverview(queryClient);
    void queryClient.invalidateQueries({ queryKey: settingsOverviewQueryKey });
    await waitUntilPasses(() => expect(fetch).toHaveBeenCalledTimes(1));
    const after = { ...BEFORE, sampler: samplerBinding('Маяк.gguf') };

    await applySettingsSnapshot(queryClient, { sampler: after.sampler }, readCachedSettingsOverview(queryClient));

    expect(readCachedSettingsOverview(queryClient)).toEqual(after);
    await waitUntilPasses(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    restarted.resolve(Response.json(after));
    await waitUntilPasses(() => expect(queryClient.isFetching()).toBe(0));
    expect(readCachedSettingsOverview(queryClient)).toEqual(after);
  });
});
