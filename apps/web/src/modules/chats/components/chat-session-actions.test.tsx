import { fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { useChatPanelStore } from '../store/chat-panel-store';
import { ChatSessionActions } from './chat-session-actions';

const CHAT_ID = 'Маяк №1/гавань';
const EXPORT_PATH = `/api/chats/${encodeURIComponent(CHAT_ID)}/export`;

async function renderActions(isNarrowViewport: boolean): Promise<void> {
  await renderWithProviders(
    <ChatSessionActions
      chatId={CHAT_ID}
      deletion={{ error: null, isPending: false, mutate: vi.fn(), reset: vi.fn() }}
      isNarrowViewport={isNarrowViewport}
      onRename={vi.fn()}
      stats={undefined}
    />,
  );
}

function exportedPath(): string | null {
  return screen.getByRole('link', { name: 'Экспорт' }).getAttribute('href');
}

describe('ChatSessionActions', () => {
  afterEach(() => useChatPanelStore.setState(useChatPanelStore.getInitialState()));

  it('exports the chat it was given from the toolbar, whatever its id holds', async () => {
    await renderActions(false);

    expect(exportedPath()).toBe(EXPORT_PATH);
  });

  it('exports the same file from the phone menu, which also opens the panel on the chosen tab', async () => {
    useChatPanelStore.setState({ isOpen: false });
    await renderActions(true);
    fireEvent.click(screen.getByRole('button', { name: 'Действия с чатом' }));
    expect(exportedPath()).toBe(EXPORT_PATH);

    fireEvent.click(screen.getByRole('button', { name: 'Контекст чата' }));

    expect(useChatPanelStore.getState()).toMatchObject({ isOpen: true, tab: 'context' });
  });
});
