import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { CHAT_TEXT_LIMITS } from '../view-models/chat-text-limits';
import { ChatTitleEditor, type ChatTitleEditorProps } from './chat-title-editor';

async function renderEditor(props: Partial<ChatTitleEditorProps> = {}) {
  const handlers = {
    onClose: vi.fn<() => void>(),
    onGenerateTitle: vi.fn<() => void>(),
    onRename: vi.fn<(title: string) => void>(),
  };
  await renderWithProviders(
    <ChatTitleEditor
      canGenerateTitle
      isGeneratingTitle={false}
      isRenaming={false}
      title="Руины на Терции"
      {...handlers}
      {...props}
    />,
  );
  return { ...handlers, input: screen.getByDisplayValue<HTMLInputElement>('Руины на Терции') };
}

describe('ChatTitleEditor', () => {
  it('renames the chat with the trimmed title on Enter and closes once, even if the field blurs afterwards', async () => {
    const { input, onClose, onRename } = await renderEditor();

    fireEvent.change(input, { target: { value: '  Протеанский зал  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    fireEvent.blur(input);

    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith('Протеанский зал');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes without renaming when the title is unchanged or blank', async () => {
    const { input, onClose, onRename } = await renderEditor();

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));

    expect(onRename).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('stops at the contract title length', async () => {
    const { input } = await renderEditor();

    expect(input.maxLength).toBe(CHAT_TEXT_LIMITS.title);
  });

  it('drops the edit on Escape', async () => {
    const { input, onClose, onRename } = await renderEditor();

    fireEvent.change(input, { target: { value: 'Другое название' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.blur(input);

    expect(onRename).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the editor open while a rename is still being saved', async () => {
    const { input, onClose, onRename } = await renderEditor({ isRenaming: true });

    fireEvent.blur(input);

    expect(onRename).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('offers to generate the title from the conversation only when that is possible', async () => {
    const { onClose, onGenerateTitle } = await renderEditor();

    fireEvent.click(screen.getByRole('button', { name: /сгенерировать по переписке/ }));

    expect(onGenerateTitle).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('hides the generate offer when the chat cannot generate a title', async () => {
    await renderEditor({ canGenerateTitle: false });

    expect(screen.queryByRole('button', { name: /сгенерировать/ })).toBeNull();
  });
});
