import type { GenerationReadinessResponse } from '@immersion/contracts/generation';
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { stubResizeObserver } from '../../../test-support/stub-resize-observer';
import { generationReadinessQueryKey } from '../../generation';
import { ChatSessionScreen } from './chat-session-screen';

const CHAT_ID = 'chat-1';
const MESSAGE = 'Держу курс на маяк.';
const NOT_RUNNING = 'Встроенный сервер не запущен. Запустите модель на странице API.';
const CHECK_FAILED = 'Не удалось проверить готовность модели. Проверьте API.';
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

async function openChat(answerReadiness: () => Response) {
  const readiness = { answer: answerReadiness };
  stubFetch().mockImplementation((input) => {
    const { pathname } = new URL(String(input), 'http://web.test');
    if (pathname === `/api/chats/${CHAT_ID}`)
      return Promise.resolve(Response.json(buildChatSession(CHAT_ID, [MESSAGE])));
    if (pathname === '/api/generation/readiness') return Promise.resolve(readiness.answer());
    return new Promise<Response>(() => {});
  });
  stubResizeObserver();
  const { queryClient } = await renderWithProviders(<ChatSessionScreen chatId={CHAT_ID} />, {
    initialPath: `/chat/${CHAT_ID}`,
  });
  await screen.findByText(MESSAGE);

  return {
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
});
