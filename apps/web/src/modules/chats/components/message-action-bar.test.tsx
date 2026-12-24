import { act, fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { apiProblemError } from '../../../test-support/api-problem-error';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubClipboard } from '../../../test-support/stub-clipboard';
import { CHAT_TEXT_LIMITS } from '../view-models/chat-text-limits';
import { MessageActionBar, type MessageActionBarProps } from './message-action-bar';

async function renderBar(props: Partial<MessageActionBarProps> = {}) {
  const handlers = {
    onBranch: vi.fn<(title?: string) => Promise<void>>(() => Promise.resolve()),
    onBranchTitleChange: vi.fn<(title: string | null) => void>(),
    onDelete: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    onError: vi.fn<(message: string | null) => void>(),
    onRegenerate: vi.fn<() => Promise<void>>(() => Promise.resolve()),
    onStartEdit: vi.fn<() => void>(),
  };
  await renderWithProviders(
    <MessageActionBar
      branchTitle={null}
      branchTitleDefault="Чат (ветка)"
      canChangeMessages
      canRegenerate
      content="*Поднимает парус.* «Вперёд!»"
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

async function clickAndSettle(name: string): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }));
  });
}

async function pressEnterInBranchTitle(): Promise<void> {
  await act(async () => {
    fireEvent.keyDown(screen.getByPlaceholderText('Название ветки'), { key: 'Enter' });
  });
}

function isDisabled(name: string): boolean {
  return screen.getByRole('button', { name }).hasAttribute('disabled');
}

describe('MessageActionBar', () => {
  it('a successful copy takes the message text with its markup and confirms it', async () => {
    const written: string[] = [];
    stubClipboard(async (text) => {
      written.push(text);
    });
    await renderBar();

    await clickAndSettle('Копировать');

    expect(written).toEqual(['*Поднимает парус.* «Вперёд!»']);
    expect(screen.getByText('Скопировано')).toBeTruthy();
  });

  it('a rejected clipboard write shows that the copy failed', async () => {
    stubClipboard(() => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')));
    await renderBar();

    await clickAndSettle('Копировать');

    expect(screen.getByText('Не удалось скопировать')).toBeTruthy();
    expect(screen.queryByText('Скопировано')).toBeNull();
  });

  it('only copying stays available while messages cannot be changed', async () => {
    await renderBar({ canChangeMessages: false });

    for (const name of ['Перегенерировать', 'Редактировать', 'Удалить сообщение', 'Разветвить с этой реплики']) {
      expect(isDisabled(name)).toBe(true);
    }
    expect(isDisabled('Копировать')).toBe(false);
  });

  it('locks the other changes while a delete runs and reports why it failed', async () => {
    let refuse: (error: Error) => void = () => undefined;
    const { onError } = await renderBar({
      onDelete: () =>
        new Promise((_resolve, reject) => {
          refuse = reject;
        }),
    });

    await clickAndSettle('Удалить сообщение');
    expect(isDisabled('Редактировать')).toBe(true);
    expect(onError.mock.calls).toEqual([[null]]);

    await act(async () => refuse(apiProblemError(409, 'chat_write_conflict', 'Чат изменился.')));

    expect(onError).toHaveBeenLastCalledWith('Чат изменился.');
    expect(isDisabled('Редактировать')).toBe(false);
  });

  it('opens the branch form with the default title', async () => {
    const { onBranchTitleChange } = await renderBar();

    await clickAndSettle('Разветвить с этой реплики');

    expect(onBranchTitleChange).toHaveBeenCalledExactlyOnceWith('Чат (ветка)');
  });

  it.each([
    ['  Буря  ', 'Буря'],
    ['   ', undefined],
  ])('branches with the title %j sent as %j and closes the form', async (typed, sent) => {
    const { onBranch, onBranchTitleChange } = await renderBar({ branchTitle: typed });

    await clickAndSettle('Создать');

    expect(onBranch).toHaveBeenCalledExactlyOnceWith(sent);
    expect(onBranchTitleChange).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('the branch title stops at its contract length', async () => {
    await renderBar({ branchTitle: 'Буря' });

    expect(screen.getByPlaceholderText<HTMLInputElement>('Название ветки').maxLength).toBe(
      CHAT_TEXT_LIMITS.branchTitle,
    );
  });

  it('keeps the branch form open when the branch fails', async () => {
    const { onBranchTitleChange, onError } = await renderBar({
      branchTitle: 'Буря',
      onBranch: () => Promise.reject(new Error('socket hang up')),
    });

    await pressEnterInBranchTitle();

    expect(onError).toHaveBeenLastCalledWith('Не удалось создать ветку.');
    expect(onBranchTitleChange).not.toHaveBeenCalled();
  });

  it('a second Enter while the branch is being created does not create another', async () => {
    let finish: () => void = () => undefined;
    const onBranch = vi.fn<(title?: string) => Promise<void>>(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const { onBranchTitleChange } = await renderBar({ branchTitle: 'Буря', onBranch });

    await pressEnterInBranchTitle();
    await pressEnterInBranchTitle();

    expect(onBranch).toHaveBeenCalledExactlyOnceWith('Буря');

    await act(async () => finish());
    expect(onBranchTitleChange).toHaveBeenCalledExactlyOnceWith(null);
  });

  it('Enter does not branch while messages cannot be changed', async () => {
    const { onBranch } = await renderBar({ branchTitle: 'Буря', canChangeMessages: false });

    await pressEnterInBranchTitle();

    expect(isDisabled('Создать')).toBe(true);
    expect(onBranch).not.toHaveBeenCalled();
  });

  it('Escape closes the branch form without branching', async () => {
    const { onBranch, onBranchTitleChange } = await renderBar({ branchTitle: 'Буря' });

    fireEvent.keyDown(screen.getByPlaceholderText('Название ветки'), { key: 'Escape' });

    expect(onBranchTitleChange).toHaveBeenCalledExactlyOnceWith(null);
    expect(onBranch).not.toHaveBeenCalled();
  });
});
