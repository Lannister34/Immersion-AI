import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiProblemError } from '../../../test-support/api-problem-error';
import { buildContextStats } from '../../../test-support/context-stats-fixture';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { ChatActionsMenu, type ChatActionsMenuProps } from './chat-actions-menu';

async function renderMenu(props: Partial<ChatActionsMenuProps> = {}) {
  const handlers = {
    onCancelDelete: vi.fn<() => void>(),
    onDelete: vi.fn<() => void>(),
    onOpenContext: vi.fn<() => void>(),
    onOpenSettings: vi.fn<() => void>(),
    onRename: vi.fn<() => void>(),
  };
  const menuWith = (changed: Partial<ChatActionsMenuProps>) => (
    <ChatActionsMenu
      deleteError={null}
      exportUrl="/api/chats/chat-1/export"
      isDeleting={false}
      stats={buildContextStats()}
      {...handlers}
      {...props}
      {...changed}
    />
  );
  const { rerender } = await renderWithProviders(menuWith({}));
  return { ...handlers, update: (changed: Partial<ChatActionsMenuProps>) => rerender(menuWith(changed)) };
}

function openMenu(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Действия с чатом' }));
}

describe('ChatActionsMenu', () => {
  it('keeps every chat action behind one button until it is opened', async () => {
    await renderMenu();

    const trigger = screen.getByRole('button', { name: 'Действия с чатом' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Параметры модели' })).toBeNull();

    openMenu();

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    for (const name of ['Параметры модели', 'Контекст чата', 'Переименовать', 'Удалить чат']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByRole('link', { name: 'Экспорт' }).getAttribute('href')).toBe('/api/chats/chat-1/export');
    expect(screen.getByTitle('Подробности о контексте')).toBeTruthy();
  });

  it.each([
    ['Параметры модели', 'onOpenSettings'],
    ['Контекст чата', 'onOpenContext'],
    ['Переименовать', 'onRename'],
  ] as const)('runs "%s" and closes the menu', async (name, handler) => {
    const handlers = await renderMenu();
    openMenu();

    fireEvent.click(screen.getByRole('button', { name }));

    expect(handlers[handler]).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name })).toBeNull();
  });

  it('asks before deleting the chat and lets the question be dismissed', async () => {
    const { onDelete } = await renderMenu();
    openMenu();

    fireEvent.click(screen.getByRole('button', { name: 'Удалить чат' }));
    expect(screen.getByText('Удалить весь чат?')).toBeTruthy();
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Отменить' }));
    expect(screen.queryByText('Удалить весь чат?')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Удалить чат' }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('opened again while the chat is being deleted, shows the question with its answers blocked', async () => {
    await renderMenu({ isDeleting: true });
    openMenu();

    expect(screen.getByRole('button', { name: 'Да, удалить' }).hasAttribute('disabled')).toBe(true);
  });

  it('opens by itself on a failed delete, so the failure is seen even when the menu was closed meanwhile', async () => {
    const { onCancelDelete, update } = await renderMenu();
    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить чат' }));
    fireEvent.click(screen.getByRole('button', { name: 'Да, удалить' }));
    update({ isDeleting: true });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Удалить весь чат?')).toBeNull();
    expect(onCancelDelete).not.toHaveBeenCalled();

    update({ deleteError: apiProblemError(503, 'chat_attachments_busy', 'Папка с изображениями занята.') });

    expect(screen.getByRole('alert').textContent).toBe('Папка с изображениями занята.');
    expect(screen.getByText('Удалить весь чат?')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancelDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Удалить весь чат?')).toBeNull();
  });

  it('closes on Escape and on a tap outside, and forgets a pending delete question', async () => {
    await renderMenu();
    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить чат' }));

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Удалить весь чат?')).toBeNull();

    openMenu();
    expect(screen.getByRole('button', { name: 'Удалить чат' })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('button', { name: 'Удалить чат' })).toBeNull();
  });

  it('stays open when the context details inside it are expanded', async () => {
    await renderMenu();
    openMenu();

    fireEvent.pointerDown(screen.getByTitle('Подробности о контексте'));
    fireEvent.click(screen.getByTitle('Подробности о контексте'));

    expect(screen.getByText('окно контекста')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Параметры модели' })).toBeTruthy();
  });
});
