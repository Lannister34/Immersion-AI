import type { VisionSupport } from '@immersion/contracts/generation';
import { describe, expect, it } from 'vitest';

import { resolveCatalogVisionSupport, visionSourceByApiKind } from './cloud-vision-models.js';

function supportOf(apiKind: 'anthropic' | 'openai-cloud', model: string | null): VisionSupport {
  const source = visionSourceByApiKind[apiKind];

  if (source.kind !== 'catalog') {
    throw new Error(`${apiKind} has no model catalog.`);
  }

  return resolveCatalogVisionSupport(source, model);
}

describe('cloud vision models', () => {
  it('leaves an OpenAI-compatible server to the probe, since its model names say nothing', () => {
    expect(visionSourceByApiKind['openai-compatible']).toEqual({ kind: 'probe' });
  });

  it.each([
    'gpt-4o',
    'gpt-4o-2024-08-06',
    'chatgpt-4o-latest',
    'gpt-4.1-mini-2025-04-14',
    'o1',
    'o3-2025-04-16',
    'gpt-5-chat-latest',
    'gpt-5.4-mini-2026-03-17',
    'gpt-5.6',
    'gpt-6.3-astra',
    'chat-latest',
  ])('reports %s on the OpenAI API as supported', (model) => {
    expect(supportOf('openai-cloud', model)).toBe('supported');
  });

  it.each([
    'claude-3-opus-latest',
    'claude-3-5-sonnet-20241022',
    'claude-opus-4-20250514',
    'claude-sonnet-4-5',
    'claude-haiku-4-5-20251001',
    'claude-fable-5-2',
    'claude-opus-5-6',
    'claude-sonnet-5-6',
    'claude-haiku-5-5',
  ])('reports %s on the Anthropic API as supported', (model) => {
    expect(supportOf('anthropic', model)).toBe('supported');
  });

  it.each([
    'o3-mini',
    'o1-mini',
    'o1-preview',
    'gpt-4',
    'gpt-4-turbo-preview',
    'gpt-4o-audio-preview',
    'gpt-4o-realtime-preview-2024-12-17',
    'gpt-4o-mini-search-preview',
    'gpt-4o-transcribe',
    'gpt-6.2-cyber',
    'gpt-7',
    'deepseek-chat',
    'claude-sonnet-5-6',
  ])('reports %s on the OpenAI API as unknown', (model) => {
    expect(supportOf('openai-cloud', model)).toBe('unknown');
  });

  it.each([
    'claude-3-5-haiku-20241022',
    'claude-opus-6',
    'claude-sonnet-5-7',
    'claude',
    'gpt-4o',
  ])('reports %s on the Anthropic API as unknown', (model) => {
    expect(supportOf('anthropic', model)).toBe('unknown');
  });

  it.each([
    null,
    '',
    'GPT-4o',
    'gpt-4x1',
    'my-gpt-4o',
    'gpt-4o-2024-08-06-копия',
    'gpt-4o-20240806',
    'gpt-4o\ngpt-4o',
    '-2024-08-06',
    'constructor',
  ])('does not take %o for a listed model', (model) => {
    expect(supportOf('openai-cloud', model)).toBe('unknown');
  });

  it.each<['anthropic' | 'openai-cloud', string]>([
    ['openai-cloud', 'gpt-3.5-turbo'],
    ['openai-cloud', 'gpt-3.5-turbo-0125'],
    ['openai-cloud', 'text-embedding-3-large'],
    ['openai-cloud', 'davinci-002'],
    ['openai-cloud', 'babbage-002'],
    ['anthropic', 'claude-2.1'],
    ['anthropic', 'claude-instant-1.2'],
  ])('reports the text-only family of %s that %s belongs to as unsupported', (apiKind, model) => {
    expect(supportOf(apiKind, model)).toBe('unsupported');
  });
});
