import { describe, expect, it } from 'vitest';

import type { VisionProbeTarget } from '../application/vision-probe.js';
import { visionProbeCacheKey } from './vision-probe-cache-key.js';

const TARGET: VisionProbeTarget = {
  apiKey: 'sk-canary-vision',
  apiKind: 'openai-compatible',
  baseUrl: 'http://127.0.0.1:5001',
  model: 'Qwen3-VL',
  provider: 'custom',
};

describe('visionProbeCacheKey', () => {
  it('is the same for the same target', () => {
    expect(visionProbeCacheKey({ ...TARGET })).toBe(visionProbeCacheKey(TARGET));
  });

  it('holds a SHA-256 fingerprint of the API key and never the key itself', () => {
    const cacheKey = visionProbeCacheKey(TARGET);

    expect(cacheKey).not.toContain('sk-canary');
    expect(cacheKey).toMatch(/[0-9a-f]{64}$/u);
  });

  it.each<[string, Partial<VisionProbeTarget>]>([
    ['API key', { apiKey: 'sk-canary-corrected' }],
    ['missing API key', { apiKey: null }],
    ['API kind', { apiKind: 'anthropic' }],
    ['base URL', { baseUrl: 'http://127.0.0.1:5002' }],
    ['model', { model: 'Qwen3' }],
    ['provider', { provider: 'koboldcpp' }],
  ])('differs for another %s', (_name, change) => {
    expect(visionProbeCacheKey({ ...TARGET, ...change })).not.toBe(visionProbeCacheKey(TARGET));
  });
});
