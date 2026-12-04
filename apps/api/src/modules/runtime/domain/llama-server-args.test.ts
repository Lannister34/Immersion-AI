import { describe, expect, it } from 'vitest';

import { buildLlamaServerArgs, type LlamaServerLaunchSettings } from './llama-server-args.js';

const settings: LlamaServerLaunchSettings = {
  contextSize: 8192,
  flashAttention: false,
  gpuLayers: 99,
  modelPath: 'D:/models/gemma.gguf',
  port: 5001,
  threads: 0,
};

describe('llama-server arguments', () => {
  it('passes the model, projector, flash-attention and thread arguments', () => {
    expect(
      buildLlamaServerArgs({
        ...settings,
        flashAttention: true,
        mmprojPath: 'D:/models/mmproj-gemma.gguf',
        threads: 6,
      }),
    ).toEqual([
      '-m',
      'D:/models/gemma.gguf',
      '-ngl',
      '99',
      '-c',
      '8192',
      '--host',
      '127.0.0.1',
      '--port',
      '5001',
      '--mmproj',
      'D:/models/mmproj-gemma.gguf',
      '-fa',
      'on',
      '--threads',
      '6',
    ]);
  });

  it('omits --threads when threads is 0', () => {
    expect(buildLlamaServerArgs(settings)).not.toContain('--threads');
  });

  it('omits the projector and flash attention when neither is asked for', () => {
    const args = buildLlamaServerArgs(settings);

    expect(args).not.toContain('--mmproj');
    expect(args).not.toContain('-fa');
  });

  it('binds llama-server to loopback', () => {
    const args = buildLlamaServerArgs(settings);

    expect(args[args.indexOf('--host') + 1]).toBe('127.0.0.1');
  });
});
