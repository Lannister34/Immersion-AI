import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { buildContextStats } from '../../../test-support/context-stats-fixture';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { ChatActionsMenu, type ChatActionsMenuProps } from './chat-actions-menu';

async function renderMenu(props: Partial<ChatActionsMenuProps> = {}) {
  const handlers = {
    onDelete: vi.fn<() => void>(),
    onOpenContext: vi.fn<() => void>(),
    onOpenSettings: vi.fn<() => void>(),
    onRename: vi.fn<() => void>(),
  };
  await renderWithProviders(
    <ChatActionsMenu
      exportUrl="/api/chats/chat-1/export"
      isDeleting={false}
      stats={buildContextStats()}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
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

  it('blocks a second delete while one is running', async () => {
    await renderMenu({ isDeleting: true });
    openMenu();
    fireEvent.click(screen.getByRole('button', { name: 'Удалить чат' }));

    expect(screen.getByRole('button', { name: 'Да, удалить' }).hasAttribute('disabled')).toBe(true);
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
