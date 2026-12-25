import type { ChatSummaryDto } from '@immersion/contracts/chats';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { hangUntilAborted } from '../../../test-support/hang-until-aborted';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { chatSessionQueryKey } from '../queries/chat-session-query';
import { ChatListRow } from './chat-list-row';

const CHAT: ChatSummaryDto = buildChatSession('chat-1', ['Привет', 'Здравствуй']).chat;
const BUSY = 'Не удалось удалить чат: папка с изображениями занята другой программой.';

function askAndConfirm() {
  fireEvent.click(screen.getByTitle('Удалить чат'));
  fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));
}

describe('ChatListRow', () => {
  it('a refused delete keeps the chat, its cached session and the question, and shows the server message', async () => {
    stubFetch().mockResolvedValue(Response.json({ code: 'chat_attachments_busy', message: BUSY }, { status: 503 }));
    const { queryClient } = await renderWithProviders(<ChatListRow chat={CHAT} />);
    queryClient.setQueryData(chatSessionQueryKey(CHAT.id), buildChatSession(CHAT.id, ['Привет']));

    askAndConfirm();

    expect((await screen.findByRole('alert')).textContent).toBe(BUSY);
    expect(screen.getByRole('link', { name: `Открыть чат: ${CHAT.title}` })).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Удалить' }).disabled).toBe(false);
    expect(queryClient.getQueryData(chatSessionQueryKey(CHAT.id))).toBeDefined();
  });

  it('a delete that times out is sent once and asks the user to check whether it went through', async () => {
    const fetch = stubFetch().mockImplementation(hangUntilAborted);
    await renderWithProviders(<ChatListRow chat={CHAT} />);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    askAndConfirm();
    await vi.advanceTimersByTimeAsync(DEFAULT_REQUEST_TIMEOUT_MS * 3);
    vi.useRealTimers();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Сервер не ответил вовремя. Проверьте, выполнилось ли действие, прежде чем повторять его.',
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('keeps its own labels: «Отменить» for the cancel, «Удалить» also while deleting', async () => {
    stubFetch().mockImplementation(() => new Promise<Response>(() => {}));
    await renderWithProviders(<ChatListRow chat={CHAT} />);

    askAndConfirm();

    await waitFor(() => expect(screen.getByTitle<HTMLButtonElement>('Отменить').disabled).toBe(true));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Удалить' }).disabled).toBe(true);
  });

  it('a deleted chat loses its draft and its cached session', async () => {
    stubFetch().mockResolvedValue(new Response(null, { status: 204 }));
    const { chatDraftStore, queryClient } = await renderWithProviders(<ChatListRow chat={CHAT} />);
    queryClient.setQueryData(chatSessionQueryKey(CHAT.id), buildChatSession(CHAT.id, ['Привет']));
    chatDraftStore.update(CHAT.id, (draft) => ({ ...draft, text: 'Недописанное' }));

    askAndConfirm();

    await waitFor(() => expect(chatDraftStore.read(CHAT.id).text).toBe(''));
    expect(queryClient.getQueryData(chatSessionQueryKey(CHAT.id))).toBeUndefined();
  });
});
