import type { ReactNode } from 'react';

export type ListStateStatus = 'empty' | 'error' | 'loading' | 'no-match';

export interface ListStateProps {
  actions?: ReactNode;
  description?: ReactNode;
  isRetrying?: boolean;
  onRetry?: () => void;
  status: ListStateStatus;
  title?: string;
}

interface ListStateCopy {
  description?: string;
  title?: string;
}

const DEFAULT_COPY: Record<ListStateStatus, ListStateCopy> = {
  empty: {},
  error: { description: 'Проверьте, что API запущен, и повторите попытку.' },
  loading: { description: 'Загружаем…' },
  'no-match': { title: 'Ничего не найдено' },
};

export function ListState({ actions, description, isRetrying = false, onRetry, status, title }: ListStateProps) {
  const defaults = DEFAULT_COPY[status];
  const shownTitle = title ?? defaults.title;
  const shownDescription = description ?? defaults.description;

  return (
    <div className="empty">
      {shownTitle ? <h2>{shownTitle}</h2> : null}
      {shownDescription ? <p>{shownDescription}</p> : null}
      {actions || onRetry ? (
        <div className="row gap-8 empty__actions">
          {actions}
          {onRetry ? (
            <button className="btn btn--ghost-bordered" disabled={isRetrying} onClick={onRetry} type="button">
              Повторить
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
