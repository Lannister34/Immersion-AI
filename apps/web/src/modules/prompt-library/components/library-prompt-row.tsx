import type { LibraryPromptSummaryDto } from '@immersion/contracts/prompt-library';
import { Link } from '@tanstack/react-router';

import { formatRelative } from '../../../shared/lib/format-relative';
import { ConfirmDeleteControl } from '../../../shared/ui/confirm-delete-control';
import { CopyIcon } from '../../../shared/ui/icons';
import { libraryPromptErrorMessage } from '../lib/library-prompt-errors';
import { useDeleteLibraryPrompt } from '../mutations/use-delete-library-prompt';
import { useDuplicateLibraryPrompt } from '../mutations/use-duplicate-library-prompt';
import type { LibraryPromptChatStarter } from '../view-models/library-prompt-chat-starter';

export interface LibraryPromptRowProps {
  chatStarter: LibraryPromptChatStarter;
  prompt: LibraryPromptSummaryDto;
}

function rowErrorMessage(duplicateError: Error | null, startError: unknown): string | null {
  if (duplicateError) return libraryPromptErrorMessage(duplicateError, 'Не удалось сделать копию.');
  if (startError) return libraryPromptErrorMessage(startError, 'Не удалось начать чат.');
  return null;
}

export function LibraryPromptRow({ chatStarter, prompt }: LibraryPromptRowProps) {
  const duplicate = useDuplicateLibraryPrompt(prompt.id);
  const remove = useDeleteLibraryPrompt(prompt.id);
  const isStarting = chatStarter.pendingPromptId === prompt.id;
  const errorText = rowErrorMessage(
    duplicate.error,
    chatStarter.failedPromptId === prompt.id ? chatStarter.error : null,
  );

  const libraryActions = (
    <>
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
        <div className="row gap-4 scenario-row__actions">
          {prompt.builtIn ? (
            libraryActions
          ) : (
            <ConfirmDeleteControl
              actionsAfter={libraryActions}
              confirmLabel="Удалить"
              confirmTitle="Удалить промпт"
              describeError={libraryPromptErrorMessage}
              error={remove.error}
              errorFallback="Не удалось удалить промпт."
              isPending={remove.isPending}
              onCancel={remove.reset}
              onConfirm={() => remove.mutate()}
              triggerLabel="Удалить промпт"
              variant="row"
            />
          )}
        </div>
      </div>
    </div>
  );
}
