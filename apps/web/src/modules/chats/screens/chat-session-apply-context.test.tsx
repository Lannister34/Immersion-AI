import type { GenerationReadinessResponse, PromptContextWindow } from '@immersion/contracts/generation';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildChatReplyPromptPreview } from '../../../test-support/chat-reply-prompt-preview-fixture';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { manualQueryIntervals } from '../../../test-support/manual-query-intervals';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { stubResizeObserver } from '../../../test-support/stub-resize-observer';
import { ChatSessionScreen } from './chat-session-screen';

const CHAT_ID = 'chat-1';
const RUNNING_ESTIMATE = /^120 \/ 32 256 · /u;
const NO_RUNTIME_WINDOW_ESTIMATE = /^120 \/ 48 000 · /u;
const ROLLED_BACK =
  'Модель не запустилась с контекстом 48000: llama-server завершился с кодом 1. Она снова работает с прежним контекстом 32256.';
const NOT_ROLLED_BACK =
  'Модель не запустилась с контекстом 48000: llama-server завершился с кодом 1. С прежним контекстом 32256 она тоже не запустилась.';

const READY: GenerationReadinessResponse = {
  activeProvider: 'koboldcpp',
  issue: null,
  mode: 'builtin',
  runtime: { model: 'Автор/Квен-7B.gguf', port: 5011, status: 'running' },
  status: 'ready',
  visionSupport: 'unsupported',
};
const STARTING: GenerationReadinessResponse = {
  ...READY,
  issue: { code: 'builtin_runtime_starting', message: 'Встроенный сервер запускает модель.' },
  runtime: { model: 'Автор/Квен-7B.gguf', port: 5011, status: 'starting' },
  status: 'blocked',
  visionSupport: 'unknown',
};
const CRASHED: GenerationReadinessResponse = {
  ...STARTING,
  issue: { code: 'builtin_runtime_not_running', message: 'Встроенный сервер не запущен.' },
  runtime: { model: null, port: 5011, status: 'error' },
};

const PENDING_WINDOW: PromptContextWindow = { pendingSize: 48_000, size: 32_256, source: 'runtime' };
const NO_RUNTIME_WINDOW: PromptContextWindow = { pendingSize: null, size: 48_000, source: 'preset' };

async function openChatWithPendingContext() {
  const applyAnswer = createDeferred<Response>();
  const server = { readiness: READY };

  stubFetch().mockImplementation((input) => {
    const { pathname } = new URL(String(input), 'http://web.test');
    if (pathname === `/api/chats/${CHAT_ID}`)
      return Promise.resolve(Response.json(buildChatSession(CHAT_ID, ['Держу курс на маяк.'])));
    if (pathname === '/api/generation/readiness') return Promise.resolve(Response.json(server.readiness));
    if (pathname === '/api/generation/chat-reply-preview')
      return Promise.resolve(
        Response.json(
          buildChatReplyPromptPreview({
            budgetStatus: 'fits',
            contextWindow: server.readiness.status === 'ready' ? PENDING_WINDOW : NO_RUNTIME_WINDOW,
            maxContextLength: 48_000,
            maxTokens: 512,
            readiness: server.readiness,
            transcriptMessageCount: 1,
            trimmedMessageCount: 0,
          }),
        ),
      );
    if (pathname === '/api/runtime/apply-context') return applyAnswer.promise;
    return new Promise<Response>(() => {});
  });
  stubResizeObserver();
  await renderWithProviders(<ChatSessionScreen chatId={CHAT_ID} />, { initialPath: `/chat/${CHAT_ID}` });
  await screen.findByText(RUNNING_ESTIMATE);

  return {
    pollFinds: (readiness: GenerationReadinessResponse) => {
      server.readiness = readiness;
      manualQueryIntervals.fire();
    },
    refuseApply: (message: string, readiness: GenerationReadinessResponse) => {
      server.readiness = readiness;
      applyAnswer.resolve(Response.json({ code: 'runtime_context_apply_failed', message }, { status: 502 }));
    },
  };
}

async function clickApply(): Promise<void> {
  const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Применить' });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  await screen.findByRole('button', { name: 'Перезапускаем модель…' });
}

describe('ChatSessionScreen applying a context', () => {
  it('shows the restart while the model has no context window, and then why it failed', async () => {
    const { pollFinds, refuseApply } = await openChatWithPendingContext();
    await clickApply();

    pollFinds(STARTING);

    await screen.findByText(NO_RUNTIME_WINDOW_ESTIMATE);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Перезапускаем модель…' }).disabled).toBe(true);

    refuseApply(ROLLED_BACK, READY);

    expect(await screen.findByText(ROLLED_BACK)).toBeDefined();
    await screen.findByText(RUNNING_ESTIMATE);
    expect(screen.getByRole('button', { name: 'Применить' })).toBeDefined();
  });

  it('keeps the error of a model that did not start again, over a visit to the other tab and further polls', async () => {
    const { pollFinds, refuseApply } = await openChatWithPendingContext();
    await clickApply();
    pollFinds(STARTING);
    await screen.findByText(NO_RUNTIME_WINDOW_ESTIMATE);

    refuseApply(NOT_ROLLED_BACK, CRASHED);
    await screen.findByText(NOT_ROLLED_BACK);
    fireEvent.click(screen.getByRole('button', { name: 'Контекст' }));
    expect(screen.queryByText(NOT_ROLLED_BACK)).toBeNull();
    pollFinds(STARTING);
    await screen.findByPlaceholderText('Встроенный сервер запускает модель.');
    fireEvent.click(screen.getByRole('button', { name: 'Модель' }));

    expect(screen.getByText(NOT_ROLLED_BACK)).toBeDefined();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Применить' }).disabled).toBe(true);
  });
});
