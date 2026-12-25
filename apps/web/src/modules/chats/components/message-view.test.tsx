import type { ChatMessageDto } from '@immersion/contracts/chats';
import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildChatMessage } from '../../../test-support/chat-session-fixture';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { DEFAULT_MESSAGE_FORMATTING } from '../view-models/message-content';
import { MessageView } from './message-view';

async function renderView(message: Partial<ChatMessageDto>, showReasoning = true) {
  return renderWithProviders(
    <MessageView
      bubbleClassName="bubble"
      formatting={DEFAULT_MESSAGE_FORMATTING}
      message={buildChatMessage(message)}
      showReasoning={showReasoning}
    />,
  );
}

describe('MessageView', () => {
  it.each([
    ['assistant', 1],
    ['user', 0],
  ] as const)('marks a cut-off message of the %s %i time(s)', async (role, marks) => {
    await renderView({ role, stoppedAtTokenLimit: true });

    expect(screen.queryAllByRole('note')).toHaveLength(marks);
  });

  it('offers the reasoning only while it is switched on', async () => {
    const { unmount } = await renderView({ reasoning: 'Ветер крепчает.', role: 'assistant' });
    expect(screen.getByRole('button', { name: 'Размышления' })).toBeTruthy();
    unmount();

    await renderView({ reasoning: 'Ветер крепчает.', role: 'assistant' }, false);
    expect(screen.queryByRole('button', { name: 'Размышления' })).toBeNull();
  });

  it('opens an attached image and closes it again', async () => {
    await renderView({
      attachments: [{ id: 'image-1', mimeType: 'image/png', url: '/api/chats/chat-1/attachments/image-1' }],
      content: '',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Открыть вложение' }));
    expect(screen.getByRole('dialog', { name: 'Просмотр вложения' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Закрыть просмотр' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
