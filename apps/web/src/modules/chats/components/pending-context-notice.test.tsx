import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { apiProblemError } from '../../../test-support/api-problem-error';
import { PendingContextNotice, type PendingContextNoticeProps } from './pending-context-notice';

const RESTART_FAILED = 'Модель не запустилась с контекстом 48000: llama-server завершился с кодом 1.';

const WAITING: PendingContextNoticeProps = {
  apply: () => undefined,
  error: null,
  isDraftSaved: true,
  isGenerating: false,
  isPreviewFetching: false,
  pendingContextSize: 48_000,
  phase: 'waiting',
  runningContextSize: 32_256,
};

function noticeText(): string {
  return (screen.getByRole('status').textContent ?? '').replace(/\u00a0/gu, ' ');
}

function applyButton(): HTMLButtonElement {
  return screen.getByRole<HTMLButtonElement>('button', { name: /Применить|Перезапускаем/ });
}

describe('PendingContextNotice', () => {
  it('says the new context is not applied and applies it with «Применить»', () => {
    const apply = vi.fn<() => void>();
    render(<PendingContextNotice {...WAITING} apply={apply} />);

    expect(noticeText()).toContain('Контекст 48 000 не применён: модель работает с контекстом 32 256');
    fireEvent.click(applyButton());

    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('offers no apply while a reply is generated, since the restart would cut it', () => {
    render(<PendingContextNotice {...WAITING} isGenerating />);

    expect(applyButton().disabled).toBe(true);
    expect(screen.getByText(/Дождитесь окончания генерации/u)).toBeDefined();
  });

  it('offers no apply until the edited context is saved, so it never applies a stale value', () => {
    render(<PendingContextNotice {...WAITING} isDraftSaved={false} />);

    expect(applyButton().disabled).toBe(true);
    expect(screen.getByText(/ещё не сохранены/u)).toBeDefined();
  });

  it('offers no apply while the preview is refetched', () => {
    render(<PendingContextNotice {...WAITING} isPreviewFetching />);

    expect(applyButton().disabled).toBe(true);
  });

  it('does not say the model works while it restarts', () => {
    render(<PendingContextNotice {...WAITING} isPreviewFetching phase="restarting" />);

    expect(noticeText()).toBe('Модель перезапускается с контекстом 48 000 вместо 32 256.Перезапускаем модель…');
    expect(applyButton().disabled).toBe(true);
  });

  it('shows why the restart failed, as the API words it', () => {
    const error = apiProblemError(502, 'runtime_context_apply_failed', RESTART_FAILED);
    render(<PendingContextNotice {...WAITING} error={error} />);

    expect(screen.getByText(RESTART_FAILED)).toBeDefined();
    expect(applyButton().disabled).toBe(false);
  });

  it('offers no apply for a model that is down, since there is nothing to restart', () => {
    const error = apiProblemError(502, 'runtime_context_apply_failed', RESTART_FAILED);
    render(<PendingContextNotice {...WAITING} error={error} phase="model-down" />);

    expect(noticeText()).not.toContain('модель работает');
    expect(screen.getByText(RESTART_FAILED)).toBeDefined();
    expect(applyButton().disabled).toBe(true);
  });
});
