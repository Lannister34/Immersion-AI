import type { RuntimeConfigSnapshot, RuntimeServerStatus, RuntimeStatusSnapshot } from '@immersion/contracts/runtime';
import { describe, expect, it } from 'vitest';

import { toRuntimeLaunchFacts } from './runtime-launch-facts';

const serverConfig: RuntimeConfigSnapshot = {
  contextSize: 8192,
  flashAttention: true,
  gpuLayers: 40,
  modelsDirs: ['D:/Модели'],
  port: 5002,
  threads: 0,
};

function serverStatus(status: RuntimeServerStatus): RuntimeStatusSnapshot {
  return {
    error: null,
    launchConfig: { contextSize: 32_256, flashAttention: true, gpuLayers: 99, threads: 0 },
    model: 'Гемма-27B.gguf',
    modelPath: 'D:/Модели/Гемма-27B.gguf',
    pid: 4242,
    port: 5001,
    status,
  };
}

describe('toRuntimeLaunchFacts', () => {
  it.each(['running', 'starting'] as const)('takes the values of the launched process while it is %s', (status) => {
    expect(toRuntimeLaunchFacts({ serverConfig, serverStatus: serverStatus(status) })).toEqual({
      contextSize: 32_256,
      gpuLayers: 99,
      port: 5001,
    });
  });

  it.each([
    'idle',
    'stopping',
    'error',
  ] as const)('takes the saved port and GPU layers and no context while the server is %s', (status) => {
    expect(toRuntimeLaunchFacts({ serverConfig, serverStatus: serverStatus(status) })).toEqual({
      contextSize: null,
      gpuLayers: 40,
      port: 5002,
    });
  });

  it('leaves the parameters of a server started before they were recorded unknown, instead of the saved ones', () => {
    const status = { ...serverStatus('running'), launchConfig: null };

    expect(toRuntimeLaunchFacts({ serverConfig, serverStatus: status })).toEqual({
      contextSize: null,
      gpuLayers: null,
      port: 5001,
    });
  });
});
