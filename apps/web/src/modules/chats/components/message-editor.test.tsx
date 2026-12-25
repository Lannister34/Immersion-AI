import { act, fireEvent, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { renderWithProviders } from '../../../test-support/render-with-providers';
import { CHAT_TEXT_LIMITS } from '../view-models/chat-text-limits';
import { MessageEditor, type MessageEditorProps } from './message-editor';

const SAVED = 'Привет, капитан';

interface EditorWithDraftProps extends Pick<MessageEditorProps, 'onEndEdit' | 'onError' | 'onSave'> {}

function EditorWithDraft(handlers: EditorWithDraftProps) {
  const [draft, setDraft] = useState(SAVED);

  return (
    <MessageEditor
      bubbleClassName="bubble"
      draft={draft}
      hasSubmitted={false}
      onDraftChange={setDraft}
      savedContent={SAVED}
      {...handlers}
    />
  );
}

async function renderEditor(props: Partial<EditorWithDraftProps> = {}) {
  const handlers = {
    onEndEdit: vi.fn<() => void>(),
    onError: vi.fn<(message: string | null) => void>(),
    onSave: vi.fn<(content: string) => Promise<void>>(() => Promise.resolve()),
    ...props,
  };
  const { queryClient } = await renderWithProviders(<EditorWithDraft {...handlers} />);
  return { ...handlers, queryClient };
}

function typeDraft(value: string): void {
  fireEvent.change(screen.getByRole('textbox'), { target: { value } });
}

async function pressKey(init: { ctrlKey?: boolean; key: string; metaKey?: boolean }): Promise<void> {
  await act(async () => {
    fireEvent.keyDown(screen.getByRole('textbox'), init);
  });
}

describe('MessageEditor', () => {
  it('keeps its footer still while typing: no live character or token count and no estimate request', async () => {
    const { queryClient } = await renderEditor();

    typeDraft('Привет, капитан! Держим курс на север.');

    expect(screen.queryByText(/симв\./)).toBeNull();
    expect(screen.queryByText(/ток\./)).toBeNull();
    expect(screen.queryByText('пересчёт…')).toBeNull();
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
    expect(screen.getByRole('button', { name: 'Сохранить' }).hasAttribute('disabled')).toBe(false);
  });

  it.each([{ ctrlKey: true }, { metaKey: true }])('Enter with %j saves the trimmed draft', async (modifier) => {
    const { onEndEdit, onSave } = await renderEditor();
    typeDraft('  Курс на север.\nПолный ход!  ');

    await pressKey({ key: 'Enter', ...modifier });

    expect(onSave).toHaveBeenCalledExactlyOnceWith('Курс на север.\nПолный ход!');
    expect(onEndEdit).toHaveBeenCalledTimes(1);
  });

  it('plain Enter only breaks the line', async () => {
    const { onEndEdit, onSave } = await renderEditor();
    typeDraft('Курс на север.');

    await pressKey({ key: 'Enter' });

    expect(onSave).not.toHaveBeenCalled();
    expect(onEndEdit).not.toHaveBeenCalled();
  });

  it('Escape cancels without saving', async () => {
    const { onEndEdit, onSave } = await renderEditor();
    typeDraft('Курс на север.');

    await pressKey({ key: 'Escape' });

    expect(onEndEdit).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('stops at the contract length of an edited message', async () => {
    await renderEditor();

    expect(screen.getByRole<HTMLTextAreaElement>('textbox').maxLength).toBe(CHAT_TEXT_LIMITS.messageEdit);
  });

  it('refuses to save a blank draft', async () => {
    await renderEditor();

    typeDraft(' \n ');

    expect(screen.getByRole('button', { name: 'Сохранить' }).hasAttribute('disabled')).toBe(true);
  });

  it('ignores a second save and a cancel until the running save settles', async () => {
    let finishSave: () => void = () => undefined;
    const onSave = vi.fn<(content: string) => Promise<void>>(
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        }),
    );
    const { onEndEdit } = await renderEditor({ onSave });
    typeDraft('Курс на север.');

    await pressKey({ ctrlKey: true, key: 'Enter' });
    await pressKey({ ctrlKey: true, key: 'Enter' });
    await pressKey({ key: 'Escape' });
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onEndEdit).not.toHaveBeenCalled();

    await act(async () => finishSave());
    expect(onEndEdit).toHaveBeenCalledTimes(1);
  });

  it('keeps the draft open and reports why a save failed', async () => {
    const { onEndEdit, onError } = await renderEditor({ onSave: () => Promise.reject(new Error('socket hang up')) });
    typeDraft('Курс на север.');

    await pressKey({ ctrlKey: true, key: 'Enter' });

    expect(onError).toHaveBeenLastCalledWith('Не удалось сохранить сообщение.');
    expect(onEndEdit).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('Курс на север.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Сохранить' }).hasAttribute('disabled')).toBe(false);
  });
});
