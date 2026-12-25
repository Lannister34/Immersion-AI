import { describe, expect, it } from 'vitest';

import { RuntimeContextApplyFailedError, type RuntimeRestartFailure } from './runtime-errors.js';

describe('RuntimeContextApplyFailedError', () => {
  it('says the model runs again with the previous context when the rollback succeeded', () => {
    const error = new RuntimeContextApplyFailedError({
      previousContextSize: 32_256,
      reason: 'llama-server завершился с кодом 1',
      requestedContextSize: 96_000,
      rollback: null,
      stage: 'launch',
    });

    expect(error.message).toBe(
      'Модель не запустилась с контекстом 96000: llama-server завершился с кодом 1. Она снова работает с прежним контекстом 32256.',
    );
  });

  it('says the rollback failed too, with its reason, instead of claiming the model runs', () => {
    const error = new RuntimeContextApplyFailedError({
      previousContextSize: 32_256,
      reason: 'llama-server завершился с кодом 1',
      requestedContextSize: 96_000,
      rollback: { reason: 'llama-server завершился с кодом 3', stage: 'launch' },
      stage: 'launch',
    });

    expect(error.message).toContain(
      'Запустить её с прежним контекстом 32256 тоже не удалось: llama-server завершился с кодом 3.',
    );
    expect(error.message).not.toContain('снова работает');
  });

  it.each<[string, RuntimeRestartFailure | null, string]>([
    [
      'another failed stop',
      { reason: 'Не удалось остановить llama-server (процесс 7)', stage: 'stop' },
      'Контекст 96000 не применён: Не удалось остановить llama-server (процесс 7). Попробуйте остановить модель на странице API.',
    ],
    [
      'the model running again',
      null,
      'Контекст 96000 не применён: Не удалось остановить llama-server (процесс 7). Модель снова запущена с прежним контекстом 32256.',
    ],
    [
      'a failed launch',
      { reason: 'llama-server завершился с кодом 3', stage: 'launch' },
      'Контекст 96000 не применён: Не удалось остановить llama-server (процесс 7). Запустить модель с прежним контекстом 32256 тоже не удалось: llama-server завершился с кодом 3.',
    ],
  ])('does not say the model failed to load when the running server would not stop, with a rollback that ends in %s', (_ending, rollback, message) => {
    const error = new RuntimeContextApplyFailedError({
      previousContextSize: 32_256,
      reason: 'Не удалось остановить llama-server (процесс 7)',
      requestedContextSize: 96_000,
      rollback,
      stage: 'stop',
    });

    expect(error.message).toBe(message);
  });

  it.each([
    'launch',
    'stop',
  ] as const)('says after a failed %s that the model is being stopped and the previous context is not back, when a stop waits', (stage) => {
    const error = new RuntimeContextApplyFailedError({
      previousContextSize: 32_256,
      reason: 'llama-server завершился с кодом 1',
      requestedContextSize: 96_000,
      rollback: 'left-to-awaited-stop',
      stage,
    });

    expect(error.message).toBe(
      'Контекст 96000 не применён: llama-server завершился с кодом 1. Модель останавливается: её попросили остановить, поэтому прежний контекст 32256 не возвращён.',
    );
  });

  it.each([
    ['launch', 'Модель не запустилась с контекстом 96000: Не хватает памяти. Запустить её с прежним контекстом 32256'],
    ['stop', 'Контекст 96000 не применён: Не хватает памяти. Запустить модель с прежним контекстом 32256'],
  ] as const)('ends a reason that is a whole sentence with one full stop after a failed %s', (stage, beginning) => {
    const error = new RuntimeContextApplyFailedError({
      previousContextSize: 32_256,
      reason: 'Не хватает памяти.',
      requestedContextSize: 96_000,
      rollback: { reason: 'Процесс завершился сам.', stage: 'launch' },
      stage,
    });

    expect(error.message).toBe(`${beginning} тоже не удалось: Процесс завершился сам.`);
  });
});
