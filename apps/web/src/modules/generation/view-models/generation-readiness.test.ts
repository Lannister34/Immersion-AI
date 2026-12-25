import type { GenerationReadinessResponse } from '@immersion/contracts/generation';
import { describe, expect, it } from 'vitest';

import { toGenerationReadiness } from './generation-readiness';

const READY: GenerationReadinessResponse = {
  activeProvider: 'koboldcpp',
  issue: null,
  mode: 'builtin',
  runtime: null,
  status: 'ready',
  visionSupport: 'supported',
};
const NOT_READY_LABEL = 'Изображения: модель не готова';

describe('toGenerationReadiness', () => {
  it('a ready model blocks nothing and names its mode and image support', () => {
    const view = toGenerationReadiness({ isError: false, isLoading: false, readiness: READY });

    expect(view.availability).toEqual({ blockReason: undefined, isBlocked: false });
    expect(view.mode).toBe('builtin');
    expect(view.vision.label).toBe('Изображения: да');
    expect(view.reportedVision.label).toBe('Изображения: да');
  });

  it('a blocked readiness reports its issue as the block reason', () => {
    const message = 'Встроенный сервер не запущен. Запустите модель на странице API.';
    const view = toGenerationReadiness({
      isError: false,
      isLoading: false,
      readiness: {
        ...READY,
        issue: { code: 'builtin_runtime_not_running', message },
        status: 'blocked',
        visionSupport: 'unknown',
      },
    });

    expect(view.availability).toEqual({ blockReason: message, isBlocked: true });
    expect(view.vision.label).toBe(NOT_READY_LABEL);
    expect(view.reportedVision.label).toBe('Изображения: не определено');
  });

  it('a blocked readiness without an issue still says what to do', () => {
    const view = toGenerationReadiness({
      isError: false,
      isLoading: false,
      readiness: { ...READY, status: 'blocked' },
    });

    expect(view.availability).toEqual({
      blockReason: 'Модель не готова. Запустите модель на странице API.',
      isBlocked: true,
    });
  });

  it('an unknown vision support still allows images', () => {
    const view = toGenerationReadiness({
      isError: false,
      isLoading: false,
      readiness: { ...READY, visionSupport: 'unknown' },
    });

    expect(view.vision.allowsImages).toBe(true);
    expect(view.vision.label).toBe('Изображения: не определено');
  });

  it('a text-only model refuses images', () => {
    const view = toGenerationReadiness({
      isError: false,
      isLoading: false,
      readiness: { ...READY, visionSupport: 'unsupported' },
    });

    expect(view.vision.allowsImages).toBe(false);
  });

  it('loading without data blocks with the checking message', () => {
    const view = toGenerationReadiness({ isError: false, isLoading: true, readiness: undefined });

    expect(view.availability).toEqual({ blockReason: 'Проверяем готовность модели...', isBlocked: true });
    expect(view.mode).toBeUndefined();
    expect(view.vision.label).toBe(NOT_READY_LABEL);
  });

  it('a failed check blocks a model that was ready before, and keeps what it reported', () => {
    const view = toGenerationReadiness({ isError: true, isLoading: false, readiness: READY });

    expect(view.availability).toEqual({
      blockReason: 'Не удалось проверить готовность модели. Проверьте API.',
      isBlocked: true,
    });
    expect(view.mode).toBe('builtin');
    expect(view.vision.label).toBe(NOT_READY_LABEL);
    expect(view.reportedVision.label).toBe('Изображения: да');
  });
});
