import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { NARROW_VIEWPORT_QUERY } from '../../../shared/lib/media-queries';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { mediaQueryStub } from '../../../test-support/media-query-stub';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { stubResizeObserver } from '../../../test-support/stub-resize-observer';
import { ChatSessionScreen } from './chat-session-screen';

const CHAT_ID = 'chat-1';
const MESSAGE = 'Держу курс на маяк.';
const BUSY = 'Не удалось удалить чат: папка с изображениями занята другой программой.';

function serveChat(answerDelete: () => Response) {
  stubFetch().mockImplementation((input, init) => {
    const { pathname } = new URL(String(input), 'http://web.test');
    if (pathname === `/api/chats/${CHAT_ID}`) {
      return Promise.resolve(
        init?.method === 'DELETE' ? answerDelete() : Response.json(buildChatSession(CHAT_ID, [MESSAGE])),
      );
    }
    return new Promise<Response>(() => {});
  });
}

const refuse = () => Response.json({ code: 'chat_attachments_busy', message: BUSY }, { status: 503 });

async function openChat() {
  stubResizeObserver();
  const view = await renderWithProviders(<ChatSessionScreen chatId={CHAT_ID} />, { initialPath: `/chat/${CHAT_ID}` });
  await screen.findByText(MESSAGE);
  return view;
}

describe('ChatSessionScreen delete', () => {
  it('a refused delete keeps the chat open and the question asked, and shows the server message once', async () => {
    serveChat(refuse);
    const { router } = await openChat();

    fireEvent.click(screen.getByTitle('Удалить чат'));
    expect(screen.getByText('удалить весь чат?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    expect((await screen.findByRole('alert')).textContent).toBe(BUSY);
    expect(screen.getAllByText(BUSY)).toHaveLength(1);
    expect(screen.getByText('удалить весь чат?')).toBeTruthy();
    expect(screen.getByText(MESSAGE)).toBeTruthy();
    expect(router.state.location.pathname).toBe(`/chat/${CHAT_ID}`);
  });

  it('a refused delete shows its message in the phone menu', async () => {
    mediaQueryStub.matchOnly([NARROW_VIEWPORT_QUERY]);
    serveChat(refuse);
    await openChat();

    fireEvent.click(screen.getByRole('button', { name: 'Действия с чатом' }));
    fireEvent.click(screen.getByRole('button', { name: 'Удалить чат' }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    expect((await screen.findByRole('alert')).textContent).toBe(BUSY);
    expect(screen.getAllByText(BUSY)).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Отменить' }));
    expect(screen.queryByText(BUSY)).toBeNull();
    expect(screen.getByRole('button', { name: 'Удалить чат' })).toBeTruthy();
  });

  it('a deleted chat opens the chat list', async () => {
    serveChat(() => new Response(null, { status: 204 }));
    const { router } = await openChat();

    fireEvent.click(screen.getByTitle('Удалить чат'));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/chat'));
  });
});
