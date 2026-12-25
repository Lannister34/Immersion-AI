import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ListState } from './list-state';

describe('ListState', () => {
  it('the error state asks to check the API and offers a retry that calls back', () => {
    const onRetry = vi.fn();
    render(<ListState onRetry={onRetry} status="error" title="Не удалось загрузить лорбуки" />);

    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(screen.getByRole('heading').textContent).toBe('Не удалось загрузить лорбуки');
    expect(screen.getByText('Проверьте, что API запущен, и повторите попытку.')).toBeDefined();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('takes no second retry while one is running', () => {
    const onRetry = vi.fn();
    render(<ListState isRetrying onRetry={onRetry} status="error" />);

    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(onRetry).not.toHaveBeenCalled();
  });

  it('the no-match state says nothing was found and what the search looked through', () => {
    render(<ListState description="Поиск не дал совпадений по имени или тегам." status="no-match" />);

    expect(screen.getByRole('heading').textContent).toBe('Ничего не найдено');
    expect(screen.getByText('Поиск не дал совпадений по имени или тегам.')).toBeDefined();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('the loading state shows its text without a heading', () => {
    render(<ListState status="loading" />);

    expect(screen.getByText('Загружаем…')).toBeDefined();
    expect(screen.queryByRole('heading')).toBeNull();
  });
});
