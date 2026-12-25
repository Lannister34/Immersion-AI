import type { RuntimeOverviewResponse, RuntimeStatusSnapshot } from '@immersion/contracts/runtime';
import { describe, expect, it } from 'vitest';

import { toRuntimeBadge } from './runtime-badge';

const START_FAILURE = 'llama-server завершился с кодом 1';

function overviewWith(serverStatus: Partial<RuntimeStatusSnapshot>): RuntimeOverviewResponse {
  return {
    engine: { defaultModelsDir: 'models', executablePath: 'bin/llama-server', found: true },
    models: [],
    modelsDirsStatus: [],
    serverConfig: { contextSize: 8192, flashAttention: true, gpuLayers: 99, modelsDirs: [], port: 5002, threads: 0 },
    serverStatus: {
      error: null,
      launchConfig: null,
      model: null,
      modelPath: null,
      pid: null,
      port: 5001,
      status: 'idle',
      ...serverStatus,
    },
  };
}

function badgeOf(serverStatus: Partial<RuntimeStatusSnapshot>) {
  return toRuntimeBadge({ overview: overviewWith(serverStatus), overviewFailed: false });
}

describe('toRuntimeBadge', () => {
  it.each([
    ['idle', 'Runtime остановлен', 'dot dot--idle'],
    ['starting', 'Runtime запускается', 'dot dot--pulse'],
    ['stopping', 'Runtime останавливается', 'dot dot--pulse'],
  ] as const)('names the %s runtime with the word of the server page', (status, label, dotClass) => {
    expect(badgeOf({ model: 'Гемма-27B.gguf', status })).toEqual({ dotClass, label });
  });

  it('shows the running model and the port its server listens on, not the saved one', () => {
    expect(badgeOf({ model: 'Гемма-27B.gguf', status: 'running' })).toEqual({
      detail: 'port 5001',
      dotClass: 'dot dot--running',
      label: 'Гемма-27B.gguf',
    });
  });

  it('says that no model is chosen when the running server names none', () => {
    expect(badgeOf({ status: 'running' }).label).toBe('Модель не выбрана');
  });

  it('shows why the runtime failed, also when it gives no reason', () => {
    const badge = { dotClass: 'dot dot--danger', label: 'Runtime: ошибка' };

    expect(badgeOf({ error: START_FAILURE, status: 'error' })).toEqual({ ...badge, detail: START_FAILURE });
    expect(badgeOf({ status: 'error' })).toEqual(badge);
  });

  it('shows a loading runtime before the first answer', () => {
    expect(toRuntimeBadge({ overview: undefined, overviewFailed: false })).toEqual({
      dotClass: 'dot dot--idle',
      label: 'Загрузка runtime',
    });
  });

  it('shows an unreachable API as an error, even over the last known running state', () => {
    const lastKnown = overviewWith({ model: 'Гемма-27B.gguf', status: 'running' });
    const unreachable = {
      detail: 'API не отвечает',
      dotClass: 'dot dot--danger',
      label: 'Не удалось загрузить runtime',
    };

    expect(toRuntimeBadge({ overview: undefined, overviewFailed: true })).toEqual(unreachable);
    expect(toRuntimeBadge({ overview: lastKnown, overviewFailed: true })).toEqual(unreachable);
  });
});
