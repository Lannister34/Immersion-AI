import type { GenerationReadinessResponse } from '@immersion/contracts/generation';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { buildChatReplyPromptPreview } from '../../../test-support/chat-reply-prompt-preview-fixture';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { manualQueryIntervals } from '../../../test-support/manual-query-intervals';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { stubResizeObserver } from '../../../test-support/stub-resize-observer';
import { generationReadinessQueryKey } from '../../generation';
import { ChatSessionScreen } from './chat-session-screen';

const CHAT_ID = 'chat-1';
const MESSAGE = 'Держу курс на маяк.';
const NOT_RUNNING = 'Встроенный сервер не запущен. Запустите модель на странице API.';
const STILL_LOADING = 'Встроенный сервер запускает модель. Дождитесь завершения загрузки.';
const CHECK_FAILED = 'Не удалось проверить готовность модели. Проверьте API.';
const PRESET_ESTIMATE = /^120 \/ 32 768 · /u;
const RUNNING_ESTIMATE = /^120 \/ 12 288 · /u;
const MODEL_NOT_READY_HINT =
  'Модель ещё не готова. Изображения можно прикрепить сейчас, а отправить — когда модель запустится.';

const READY: GenerationReadinessResponse = {
  activeProvider: 'koboldcpp',
  issue: null,
  mode: 'builtin',
  runtime: null,
  status: 'ready',
  visionSupport: 'unsupported',
};
const STOPPED: GenerationReadinessResponse = {
  ...READY,
  issue: { code: 'builtin_runtime_not_running', message: NOT_RUNNING },
  status: 'blocked',
  visionSupport: 'unknown',
};
const LOADING: GenerationReadinessResponse = {
  ...STOPPED,
  issue: { code: 'builtin_runtime_starting', message: STILL_LOADING },
  runtime: { model: 'Автор/Квен-7B.gguf', port: 5011, status: 'starting' },
};

function neverAnswers(): Promise<Response> {
  return new Promise<Response>(() => {});
}

function previewUnder(readiness: GenerationReadinessResponse, maxContextLength: number): Response {
  return Response.json(
    buildChatReplyPromptPreview({
      budgetStatus: 'fits',
      maxContextLength,
      maxTokens: 512,
      readiness,
      transcriptMessageCount: 1,
      trimmedMessageCount: 0,
    }),
  );
}

async function openChat(answerReadiness: () => Response, answerPreview: () => Promise<Response> = neverAnswers) {
  const readiness = { answer: answerReadiness };
  stubFetch().mockImplementation((input) => {
    const { pathname } = new URL(String(input), 'http://web.test');
    if (pathname === `/api/chats/${CHAT_ID}`)
      return Promise.resolve(Response.json(buildChatSession(CHAT_ID, [MESSAGE])));
    if (pathname === '/api/generation/readiness') return Promise.resolve(readiness.answer());
    if (pathname === '/api/generation/chat-reply-preview') return answerPreview();
    return neverAnswers();
  });
  stubResizeObserver();
  const { queryClient } = await renderWithProviders(<ChatSessionScreen chatId={CHAT_ID} />, {
    initialPath: `/chat/${CHAT_ID}`,
  });
  await screen.findByText(MESSAGE);

  return {
    pollNext: (answer: () => Response) => {
      readiness.answer = answer;
      manualQueryIntervals.fire();
    },
    answerNext: async (answer: () => Response) => {
      readiness.answer = answer;
      await queryClient.refetchQueries({ queryKey: generationReadinessQueryKey });
    },
  };
}

function attachButton(title: string): Promise<HTMLButtonElement> {
  return screen.findByTitle<HTMLButtonElement>(title);
}

describe('ChatSessionScreen readiness', () => {
  it('says why a stopped model cannot answer, and still takes images', async () => {
    await openChat(() => Response.json(STOPPED));

    expect(await screen.findByPlaceholderText(NOT_RUNNING)).toBeDefined();
    expect((await attachButton(MODEL_NOT_READY_HINT)).disabled).toBe(false);
  });

  it('refuses images once a text-only model is ready', async () => {
    const { answerNext } = await openChat(() => Response.json(STOPPED));
    await attachButton(MODEL_NOT_READY_HINT);

    await answerNext(() => Response.json(READY));

    expect((await attachButton('Загруженная модель работает только с текстом.')).disabled).toBe(true);
    expect(screen.getByPlaceholderText('Напишите сообщение…')).toBeDefined();
  });

  it('takes images again when a check fails after a text-only model was ready', async () => {
    const { answerNext } = await openChat(() => Response.json(READY));
    await attachButton('Загруженная модель работает только с текстом.');

    await answerNext(() => new Response('', { status: 500 }));

    await waitFor(() => expect(screen.getByPlaceholderText(CHECK_FAILED)).toBeDefined());
    expect((await attachButton(MODEL_NOT_READY_HINT)).disabled).toBe(false);
  });
  it('reads the prompt preview again once the model has loaded, with the old estimate on screen meanwhile', async () => {
    const reread = createDeferred<Response>();
    const answerPreview = vi
      .fn(() => reread.promise)
      .mockImplementationOnce(() => Promise.resolve(previewUnder(LOADING, 32_768)));
    const { pollNext } = await openChat(() => Response.json(LOADING), answerPreview);
    await screen.findByText(PRESET_ESTIMATE);
    await screen.findByPlaceholderText(STILL_LOADING);
    expect(answerPreview).toHaveBeenCalledTimes(1);

    pollNext(() => Response.json(READY));

    await screen.findByPlaceholderText('Напишите сообщение…');
    await waitFor(() => expect(answerPreview).toHaveBeenCalledTimes(2));
    expect(screen.getByText(PRESET_ESTIMATE)).toBeDefined();

    reread.resolve(previewUnder(READY, 12_288));

    expect(await screen.findByText(RUNNING_ESTIMATE)).toBeDefined();
    expect(answerPreview).toHaveBeenCalledTimes(2);
  });

  it('keeps the prompt preview when a poll finds the same model ready', async () => {
    const answerPreview = vi.fn(() => Promise.resolve(previewUnder(READY, 12_288)));
    const { pollNext } = await openChat(() => Response.json(READY), answerPreview);
    await screen.findByText(RUNNING_ESTIMATE);
    await attachButton('Загруженная модель работает только с текстом.');

    pollNext(() => Response.json({ ...READY, visionSupport: 'supported' }));

    await waitFor(() => expect(screen.queryByTitle('Загруженная модель работает только с текстом.')).toBeNull());
    expect(answerPreview).toHaveBeenCalledTimes(1);
  });
});
