import type { LibraryPromptSummaryDto } from '@immersion/contracts/prompt-library';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';

import { formatRelative } from '../../../shared/lib/format-relative';
import { CopyIcon, TrashIcon, XIcon } from '../../../shared/ui/icons';
import { libraryPromptErrorMessage } from '../lib/library-prompt-errors';
import type { LibraryPromptChatStarter } from '../library-prompt-chat-starter';
import { useDeleteLibraryPrompt } from '../mutations/use-delete-library-prompt';
import { useDuplicateLibraryPrompt } from '../mutations/use-duplicate-library-prompt';

export interface LibraryPromptRowProps {
  chatStarter: LibraryPromptChatStarter;
  prompt: LibraryPromptSummaryDto;
}

function rowErrorMessage(deleteError: Error | null, duplicateError: Error | null, startError: unknown): string | null {
  if (deleteError) return libraryPromptErrorMessage(deleteError, 'Не удалось удалить промпт.');
  if (duplicateError) return libraryPromptErrorMessage(duplicateError, 'Не удалось сделать копию.');
  if (startError) return libraryPromptErrorMessage(startError, 'Не удалось начать чат.');
  return null;
}

export function LibraryPromptRow({ chatStarter, prompt }: LibraryPromptRowProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const duplicate = useDuplicateLibraryPrompt(prompt.id);
  const remove = useDeleteLibraryPrompt(prompt.id, { onSuccess: () => setConfirmDelete(false) });
  const isStarting = chatStarter.pendingPromptId === prompt.id;
  const errorText = rowErrorMessage(
    remove.error,
    duplicate.error,
    chatStarter.failedPromptId === prompt.id ? chatStarter.error : null,
  );

  return (
    <div className="card card-hover scenario-row">
      <Link
        aria-label={`Открыть промпт: ${prompt.name}`}
        params={{ promptId: prompt.id }}
        style={{ position: 'absolute', inset: 0, zIndex: 1, cursor: 'pointer' }}
        to="/prompts/$promptId"
      />
      <div style={{ minWidth: 0, display: 'grid', gap: 6 }}>
        <div className="row gap-8" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 'var(--fz-md)', overflowWrap: 'anywhere' }}>{prompt.name}</strong>
          {prompt.builtIn ? <span className="tag">встроенный</span> : null}
        </div>
        <div
          className="muted"
          style={{
            fontSize: 'var(--fz-sm)',
            lineHeight: 1.5,
            display: '-webkit-box',
            WebkitLineClamp: 3,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            overflowWrap: 'anywhere',
          }}
        >
          {prompt.preview}
        </div>
        {errorText ? (
          <div role="alert" style={{ color: 'var(--danger)', fontSize: 'var(--fz-xs)' }}>
            {errorText}
          </div>
        ) : null}
      </div>
      <div className="col scenario-row__side">
        <span className="muted mono" style={{ fontSize: 'var(--fz-xs)' }}>
          {prompt.updatedAt ? formatRelative(prompt.updatedAt) : 'в приложении'}
        </span>
        <div className="row gap-4" style={{ position: 'relative', zIndex: 2 }}>
          {confirmDelete ? (
            <>
              <button
                className="btn btn--xs btn--danger"
                disabled={remove.isPending}
                onClick={() => remove.mutate()}
                title="Удалить промпт"
                type="button"
              >
                {remove.isPending ? '…' : 'Удалить'}
              </button>
              <button
                className="btn btn--icon btn--xs"
                disabled={remove.isPending}
                onClick={() => setConfirmDelete(false)}
                title="Не удалять"
                type="button"
              >
                <XIcon size={11} />
              </button>
            </>
          ) : (
            <>
              {prompt.builtIn ? null : (
                <button
                  className="btn btn--icon btn--xs"
                  onClick={() => setConfirmDelete(true)}
                  title="Удалить промпт"
                  type="button"
                >
                  <TrashIcon size={11} />
                </button>
              )}
              <button
                className="btn btn--icon btn--xs"
                disabled={duplicate.isPending}
                onClick={() => duplicate.mutate()}
                title="Сделать копию"
                type="button"
              >
                <CopyIcon size={11} />
              </button>
              <button
                className="btn btn--xs btn--primary"
                disabled={chatStarter.pendingPromptId !== null}
                onClick={() => chatStarter.start(prompt.id)}
                title="Начать новый чат с этим промптом"
                type="button"
              >
                {isStarting ? '…' : 'Начать чат'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
