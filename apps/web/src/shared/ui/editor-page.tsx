import type { ReactNode } from 'react';

import { getApiErrorMessage } from '../api/get-api-error-message';
import { ListState } from './list-state';
import { Topbar, type TopbarCrumb } from './topbar';

const LOAD_ERROR_FALLBACK = 'Возможно, API остановлен. Проверьте, что он запущен, и повторите попытку.';

export interface EditorLoadError {
  describeError?: (error: unknown, fallback: string) => string;
  error: Error;
  title: string;
}

export interface EditorPageProps {
  actions?: ReactNode;
  children?: ReactNode;
  crumbs: TopbarCrumb[];
  loadError?: EditorLoadError | null;
  notice?: ReactNode;
  subtitle: string;
  title: string;
}

interface LoadErrorStateProps {
  loadError: EditorLoadError;
}

function LoadErrorState({ loadError }: LoadErrorStateProps) {
  const describeError = loadError.describeError ?? getApiErrorMessage;

  return (
    <ListState
      description={describeError(loadError.error, LOAD_ERROR_FALLBACK)}
      status="error"
      title={loadError.title}
    />
  );
}

export function EditorPage({ actions, children, crumbs, loadError = null, notice, subtitle, title }: EditorPageProps) {
  return (
    <main className="main">
      <Topbar actions={actions} crumbs={crumbs} />
      <div className="page">
        <div className="page__head">
          <div className="page__title-row">
            <div className="page__heading">
              <h1 className="page__title">{title}</h1>
              <div className="page__sub">{subtitle}</div>
              {notice}
            </div>
          </div>
        </div>
        <div className="page__body">{loadError ? <LoadErrorState loadError={loadError} /> : children}</div>
      </div>
    </main>
  );
}
