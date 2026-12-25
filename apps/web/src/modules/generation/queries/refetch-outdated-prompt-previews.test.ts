import type { GenerationReadinessResponse } from '@immersion/contracts/generation';
import { QueryObserver } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildChatReplyPromptPreview } from '../../../test-support/chat-reply-prompt-preview-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { waitUntilPasses } from '../../../test-support/wait-until-passes';
import { previewChatReplyPrompt } from '../api/preview-chat-reply-prompt';
import { chatReplyPromptPreviewQueryOptions } from './chat-reply-prompt-preview-query';
import { refetchOutdatedPromptPreviews } from './refetch-outdated-prompt-previews';

vi.mock('../api/preview-chat-reply-prompt', () => ({ previewChatReplyPrompt: vi.fn() }));

const CHAT_ID = 'nochnaya-gavan';
const DRAFT = 'Держим курс';

const LOADING: GenerationReadinessResponse = {
  activeProvider: 'koboldcpp',
  issue: { code: 'builtin_runtime_starting', message: 'Встроенный сервер запускает модель.' },
  mode: 'builtin',
  runtime: { model: 'Автор/Квен-7B.gguf', port: 5011, status: 'starting' },
  status: 'blocked',
  visionSupport: 'unknown',
};
const READY: GenerationReadinessResponse = {
  activeProvider: 'koboldcpp',
  issue: null,
  mode: 'builtin',
  runtime: { model: 'Автор/Квен-7B.gguf', port: 5011, status: 'running' },
  status: 'ready',
  visionSupport: 'supported',
};
const STOPPED: GenerationReadinessResponse = {
  ...LOADING,
  issue: { code: 'builtin_runtime_not_running', message: 'Встроенный сервер не запущен.' },
  runtime: { model: null, port: 5011, status: 'idle' },
};
const EXTERNAL: GenerationReadinessResponse = { ...READY, mode: 'external', runtime: null };

function previewUnder(readiness: GenerationReadinessResponse, finalTotal = 100) {
  return buildChatReplyPromptPreview({
    budgetStatus: 'fits',
    finalTotal,
    maxContextLength: 32_768,
    maxTokens: 512,
    readiness,
    transcriptMessageCount: 1,
    trimmedMessageCount: 0,
  });
}

function openPreview(readiness: GenerationReadinessResponse, draft = '') {
  const queryClient = createTestQueryClient();
  const options = { ...chatReplyPromptPreviewQueryOptions(CHAT_ID, draft), staleTime: Number.POSITIVE_INFINITY };
  queryClient.setQueryData(options.queryKey, previewUnder(readiness));
  const observer = new QueryObserver(queryClient, options);

  return { close: observer.subscribe(() => undefined), observer, options, queryClient };
}

describe('refetchOutdatedPromptPreviews', () => {
  beforeEach(() => {
    vi.mocked(previewChatReplyPrompt).mockReset();
  });

  it.each<[string, GenerationReadinessResponse, GenerationReadinessResponse]>([
    ['the model has loaded', LOADING, READY],
    ['the model has stopped', READY, STOPPED],
    ['another model runs', READY, { ...READY, runtime: { model: 'Гемма-27B.gguf', port: 5011, status: 'running' } }],
    ['an external provider replaced the built-in model', READY, EXTERNAL],
    ['another external provider is active', EXTERNAL, { ...EXTERNAL, activeProvider: 'openai' }],
  ])('reads an open preview again once %s, and keeps its estimate meanwhile', async (_case, previewed, current) => {
    const { close, observer, queryClient } = openPreview(previewed);
    const answer = createDeferred<ReturnType<typeof previewUnder>>();
    vi.mocked(previewChatReplyPrompt).mockReturnValue(answer.promise);

    refetchOutdatedPromptPreviews(queryClient, current);

    await waitUntilPasses(() => expect(previewChatReplyPrompt).toHaveBeenCalledTimes(1));
    expect(observer.getCurrentResult()).toMatchObject({ isFetching: true });
    expect(observer.getCurrentResult().data?.diagnostics.tokenEstimate.finalTotal).toBe(100);

    answer.resolve(previewUnder(current, 140));
    await waitUntilPasses(() =>
      expect(observer.getCurrentResult().data?.diagnostics.tokenEstimate.finalTotal).toBe(140),
    );
    refetchOutdatedPromptPreviews(queryClient, current);

    expect(observer.getCurrentResult().isFetching).toBe(false);
    expect(previewChatReplyPrompt).toHaveBeenCalledTimes(1);
    close();
  });

  it.each<[string, GenerationReadinessResponse, GenerationReadinessResponse]>([
    ['nothing changed', READY, READY],
    ['only the image support changed', READY, { ...READY, visionSupport: 'unsupported' }],
    ['the reason the model cannot answer changed', LOADING, STOPPED],
  ])('leaves an open preview alone when %s', (_case, previewed, current) => {
    const { close, observer, queryClient } = openPreview(previewed);

    refetchOutdatedPromptPreviews(queryClient, current);

    expect(observer.getCurrentResult()).toMatchObject({ isFetching: false, isStale: false });
    expect(previewChatReplyPrompt).not.toHaveBeenCalled();
    close();
  });

  it('reads the estimate of an open draft again too', async () => {
    const { close, queryClient } = openPreview(LOADING, DRAFT);
    vi.mocked(previewChatReplyPrompt).mockResolvedValue(previewUnder(READY));

    refetchOutdatedPromptPreviews(queryClient, READY);

    await waitUntilPasses(() => expect(previewChatReplyPrompt).toHaveBeenCalledTimes(1));
    expect(vi.mocked(previewChatReplyPrompt).mock.calls[0]?.[0]).toEqual({ chatId: CHAT_ID, draftUserMessage: DRAFT });
    close();
  });

  it('only marks the preview of a closed chat stale, so it is read when the chat opens', () => {
    const { close, options, queryClient } = openPreview(LOADING);
    close();

    refetchOutdatedPromptPreviews(queryClient, READY);

    expect(previewChatReplyPrompt).not.toHaveBeenCalled();
    expect(queryClient.getQueryState(options.queryKey)).toMatchObject({ fetchStatus: 'idle', isInvalidated: true });
  });

  it('leaves a query of another area alone, even one with the same word at the same place', () => {
    const queryClient = createTestQueryClient();
    const foreignKey = ['lorebooks', 'session', CHAT_ID, 'derived', 'reply-preview', ''];
    queryClient.setQueryData(foreignKey, { items: [] });

    refetchOutdatedPromptPreviews(queryClient, READY);

    expect(queryClient.getQueryState(foreignKey)?.isInvalidated).toBe(false);
  });

  it('does not repeat a failed read on every poll', async () => {
    const { close, observer, queryClient } = openPreview(LOADING);
    vi.mocked(previewChatReplyPrompt).mockRejectedValue(new Error('The preview failed.'));

    refetchOutdatedPromptPreviews(queryClient, READY);
    await waitUntilPasses(() => expect(observer.getCurrentResult().isError).toBe(true));
    refetchOutdatedPromptPreviews(queryClient, READY);

    expect(observer.getCurrentResult().isFetching).toBe(false);
    expect(previewChatReplyPrompt).toHaveBeenCalledTimes(1);
    close();
  });
});
