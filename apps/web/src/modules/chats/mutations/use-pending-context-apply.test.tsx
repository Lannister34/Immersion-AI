import type { ChatGenerationSettingsDto } from '@immersion/contracts/chats';
import type { PromptContextWindow } from '@immersion/contracts/generation';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { usePendingContextApply } from './use-pending-context-apply';

const RESTART_FAILED = 'Модель не запустилась с контекстом 48000: llama-server завершился с кодом 1.';
const SIZES = { pendingContextSize: 48_000, runningContextSize: 32_256 };

const PENDING: PromptContextWindow = { pendingSize: 48_000, size: 32_256, source: 'runtime' };
const APPLIED: PromptContextWindow = { pendingSize: null, size: 48_000, source: 'runtime' };
const NO_RUNTIME_WINDOW: PromptContextWindow = { pendingSize: null, size: 48_000, source: 'preset' };

const SETTINGS: ChatGenerationSettingsDto = buildChatSession('chat-1', []).generationSettings;
const OTHER_PRESET: ChatGenerationSettingsDto = { ...SETTINGS, samplerPresetId: 'dolgiy' };
const OTHER_CONTEXT: ChatGenerationSettingsDto = {
  ...SETTINGS,
  sampling: { ...SETTINGS.sampling, maxContextLength: 40_000 },
};

interface HookProps {
  contextWindow: PromptContextWindow;
  settings: ChatGenerationSettingsDto;
}

async function arrangeApply() {
  const sizes: unknown[] = [];
  let answer = createDeferred<Response>();
  stubFetch().mockImplementation((input, init) => {
    if (!String(input).endsWith('/api/runtime/apply-context')) return new Promise<Response>(() => {});
    sizes.push(JSON.parse(String(init?.body)));
    answer = createDeferred<Response>();
    return answer.promise;
  });
  const hook = await renderHookWithProviders(
    ({ contextWindow, settings }: HookProps) => usePendingContextApply(contextWindow, settings),
    { initialProps: { contextWindow: PENDING, settings: SETTINGS } },
  );
  const phase = () => hook.result.current?.phase;

  const start = async () => {
    const sent = sizes.length;
    act(() => hook.result.current?.apply());
    await waitFor(() => expect(sizes).toHaveLength(sent + 1));
    await waitFor(() => expect(phase()).toBe('restarting'));
  };
  const refuse = async () => {
    answer.resolve(Response.json({ code: 'runtime_context_apply_failed', message: RESTART_FAILED }, { status: 502 }));
    await waitFor(() => expect(phase()).not.toBe('restarting'));
  };

  return {
    notice: () => hook.result.current,
    refuse,
    show: (contextWindow: PromptContextWindow, settings = SETTINGS) => hook.rerender({ contextWindow, settings }),
    sizes,
    start,
  };
}

describe('usePendingContextApply', () => {
  it('sends the pending size and keeps the sizes of the restart while the preview has no runtime window', async () => {
    const { notice, show, sizes, start } = await arrangeApply();
    expect(notice()).toMatchObject({ ...SIZES, error: null, phase: 'waiting' });

    await start();
    show(NO_RUNTIME_WINDOW);

    expect(sizes).toEqual([{ contextSize: 48_000 }]);
    expect(notice()).toMatchObject({ ...SIZES, error: null, phase: 'restarting' });
  });

  it('keeps the error with the pending context after a rollback, until the next apply', async () => {
    const { notice, refuse, start } = await arrangeApply();
    await start();
    await refuse();
    expect(notice()).toMatchObject({ ...SIZES, error: { problem: { message: RESTART_FAILED } }, phase: 'waiting' });

    await start();

    expect(notice()?.error).toBeNull();
  });

  it('keeps the error of a model that is down, and drops it for good once a model runs the context', async () => {
    const { notice, refuse, show, start } = await arrangeApply();
    await start();
    show(NO_RUNTIME_WINDOW);
    await refuse();
    expect(notice()).toMatchObject({ ...SIZES, error: { problem: { message: RESTART_FAILED } }, phase: 'model-down' });

    show(APPLIED);
    expect(notice()).toBeNull();

    show(PENDING);
    expect(notice()).toMatchObject({ error: null, phase: 'waiting' });
  });

  it.each([
    ['preset', OTHER_PRESET],
    ['context size', OTHER_CONTEXT],
  ])('drops the error for good once the chat takes another %s', async (_what, settings) => {
    const { notice, refuse, show, start } = await arrangeApply();
    await start();
    show(NO_RUNTIME_WINDOW);
    await refuse();

    show(NO_RUNTIME_WINDOW, settings);
    expect(notice()).toBeNull();

    show(PENDING);
    expect(notice()).toMatchObject({ error: null, phase: 'waiting' });
  });

  it('still tells of the failure when the preset changed during the restart', async () => {
    const { notice, refuse, show, start } = await arrangeApply();
    await start();
    show(NO_RUNTIME_WINDOW, OTHER_PRESET);
    expect(notice()?.phase).toBe('restarting');

    await refuse();

    expect(notice()).toMatchObject({ error: { problem: { message: RESTART_FAILED } }, phase: 'model-down' });
  });
});
