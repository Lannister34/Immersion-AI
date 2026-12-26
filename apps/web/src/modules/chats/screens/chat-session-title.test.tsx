import { act, fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { NARROW_VIEWPORT_QUERY } from '../../../shared/lib/media-queries';
import { mediaQueryStub } from '../../../test-support/media-query-stub';
import { openChatScreen } from '../../../test-support/open-chat-screen';
import { serveReplyJobs } from '../../../test-support/serve-reply-jobs';

const CHAT_ID = 'chat-1';
const RENAME_FAILED = 'Чат занят другой записью.';
const RENAMED_BY_HAND = 'Чат уже переименовали вручную — оставили ваш вариант.';

async function openChatThatRefusesTitles(): Promise<void> {
  const server = serveReplyJobs({ [CHAT_ID]: ['Что на маяке?', 'Там горит свет.'] });
  server.answerFirst = ({ pathname }) => {
    if (pathname === `/api/chats/${CHAT_ID}/title`) {
      return Response.json({ code: 'chat_busy', message: RENAME_FAILED }, { status: 409 });
    }
    return pathname === '/api/generation/chat-title'
      ? Response.json({ code: 'chat_title_conflict', message: 'Title changed.' }, { status: 409 })
      : undefined;
  };
  await openChatScreen(server, CHAT_ID);
  await screen.findByRole('button', { name: 'Продолжить' });
}

function rename(title: string): void {
  const input = screen.getByRole('textbox', { name: 'Название чата' });
  fireEvent.change(input, { target: { value: title } });
  fireEvent.keyDown(input, { key: 'Enter' });
}

describe('ChatSessionScreen title', () => {
  it('a refused rename is reported in the header and still there after the viewport turns narrow', async () => {
    await openChatThatRefusesTitles();
    fireEvent.click(screen.getByTitle('Переименовать чат'));

    rename('Буря');

    expect(await screen.findByText(RENAME_FAILED)).toBeDefined();
    act(() => mediaQueryStub.matchOnly([NARROW_VIEWPORT_QUERY]));
    expect(screen.getByRole('alert').textContent).toBe(RENAME_FAILED);
  });

  it('a generated title that lost to a rename by hand says so', async () => {
    await openChatThatRefusesTitles();
    fireEvent.click(screen.getByTitle('Переименовать чат'));

    fireEvent.click(screen.getByRole('button', { name: 'сгенерировать по переписке' }));

    expect(await screen.findByText(RENAMED_BY_HAND)).toBeDefined();
  });

  it('rename in the phone menu opens the title editor in the top bar, and a rotation there and back keeps it', async () => {
    mediaQueryStub.matchOnly([NARROW_VIEWPORT_QUERY]);
    await openChatThatRefusesTitles();

    fireEvent.click(screen.getByRole('button', { name: 'Действия с чатом' }));
    fireEvent.click(screen.getByRole('button', { name: 'Переименовать' }));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Название чата' }));

    act(() => mediaQueryStub.matchOnly([]));
    expect(screen.queryByRole('textbox', { name: 'Название чата' })).toBeNull();
    act(() => mediaQueryStub.matchOnly([NARROW_VIEWPORT_QUERY]));
    expect(screen.getByRole('textbox', { name: 'Название чата' })).toBeDefined();
  });
});
