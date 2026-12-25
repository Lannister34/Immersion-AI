import type { ProviderApiKind } from '@immersion/contracts/providers';
import { describe, expect, it } from 'vitest';

import { globalHttpFetch } from '../../../platform/outbound-http/global-http-fetch.js';
import { createHttpStub, type HttpStub } from '../../../test-support/http-stub.js';
import { createManualClock, type ManualClock } from '../../../test-support/manual-clock.js';
import { startRedirectingServers } from '../../../test-support/redirecting-servers.js';
import type { VisionProbeTarget } from '../application/vision-probe.js';
import { ProviderVisionProbe } from './provider-vision-probe.js';

interface ProbeHarness {
  readonly probe: ProviderVisionProbe;
  readonly http: HttpStub;
  readonly clock: ManualClock;
}

function buildProbe(responses: Record<string, unknown>): ProbeHarness {
  const http = createHttpStub();
  const clock = createManualClock({ stepMs: 0 });

  for (const [url, payload] of Object.entries(responses)) {
    http.on('GET', url, () => Response.json(payload));
  }

  return { probe: new ProviderVisionProbe({ clock, httpFetch: http.fetch }), http, clock };
}

function requestedUrls(http: HttpStub): string[] {
  return http.requests.map((request) => request.url);
}

const TARGET: VisionProbeTarget = {
  apiKey: null,
  apiKind: 'openai-compatible',
  baseUrl: 'http://127.0.0.1:5001',
  model: 'Qwen3-VL',
};

function buildProtectedProbe(acceptedKey: string): ProbeHarness {
  const harness = buildProbe({});

  harness.http.on('GET', /^http:\/\/127\.0\.0\.1:5001\//u, ({ headers, url }) => {
    if (headers.get('authorization') !== `Bearer ${acceptedKey}`) {
      return Response.json({ error: { message: 'Invalid API Key' } }, { status: 401 });
    }

    return url.endsWith('/props')
      ? Response.json({ modalities: { vision: true } })
      : new Response(null, { status: 404 });
  });

  return harness;
}

describe('ProviderVisionProbe', () => {
  it('reads vision from the llama.cpp props endpoint', async () => {
    const { probe } = buildProbe({
      'http://127.0.0.1:5001/props': { modalities: { audio: false, vision: true } },
    });

    await expect(probe.getVisionSupport(TARGET)).resolves.toBe('supported');
  });

  it('asks for JSON through the HTTP port with an abort signal on the request', async () => {
    const { probe, http } = buildProbe({ 'http://127.0.0.1:5001/props': { modalities: { vision: true } } });

    await probe.getVisionSupport(TARGET);

    expect(http.requestLines()).toEqual(['GET http://127.0.0.1:5001/props']);
    expect(http.requests[0]?.headers.get('Accept')).toBe('application/json');
    expect(http.requests[0]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('reports a text-only llama.cpp model as unsupported', async () => {
    const { probe } = buildProbe({
      'http://127.0.0.1:5001/props': { modalities: { audio: false, vision: false } },
    });

    await expect(probe.getVisionSupport(TARGET)).resolves.toBe('unsupported');
  });

  it('falls back to the LM Studio model catalog when props says nothing', async () => {
    const { probe } = buildProbe({
      'http://127.0.0.1:5001/props': { model_path: 'whatever.gguf' },
      'http://127.0.0.1:5001/api/v1/models': {
        models: [
          { capabilities: { vision: false }, key: 'other-model', type: 'llm' },
          { capabilities: { trained_for_tool_use: true, vision: true }, key: 'Qwen3-VL', type: 'llm' },
        ],
      },
    });

    await expect(probe.getVisionSupport(TARGET)).resolves.toBe('supported');
  });

  it('understands the older LM Studio vlm model type', async () => {
    const { probe } = buildProbe({
      'http://127.0.0.1:5001/api/v0/models': { data: [{ id: 'Qwen3-VL', type: 'vlm' }] },
    });

    await expect(probe.getVisionSupport(TARGET)).resolves.toBe('supported');
  });

  it('stays unknown, not unsupported, for a server that answers nothing familiar, so images are not refused on a guess', async () => {
    const { probe } = buildProbe({});

    await expect(probe.getVisionSupport(TARGET)).resolves.toBe('unknown');
  });

  it('skips malformed catalog records instead of losing the whole list to one of them', async () => {
    const { probe } = buildProbe({
      'http://127.0.0.1:5001/api/v1/models': {
        models: [null, 'модель', { key: 7 }, { capabilities: 'vision', key: 'Qwen3-VL', type: 'vlm' }],
      },
    });

    await expect(probe.getVisionSupport(TARGET)).resolves.toBe('supported');
  });

  it('stays unknown when the catalog has no entry for the configured model', async () => {
    const { probe } = buildProbe({
      'http://127.0.0.1:5001/api/v1/models': { models: [{ capabilities: { vision: true }, key: 'another' }] },
    });

    await expect(probe.getVisionSupport(TARGET)).resolves.toBe('unknown');
  });

  it('answers for cloud providers by model name, without asking them', async () => {
    const { probe, http } = buildProbe({});
    const anthropic = {
      apiKey: 'sk-ant',
      apiKind: 'anthropic' as const,
      baseUrl: 'https://api.anthropic.com/v1',
      provider: 'anthropic' as const,
    };
    const openai = {
      apiKey: 'sk-oa',
      apiKind: 'openai-cloud' as const,
      baseUrl: 'https://api.openai.com/v1',
      provider: 'openai' as const,
    };

    await expect(probe.getVisionSupport({ ...anthropic, model: 'claude-sonnet-4-5' })).resolves.toBe('supported');
    await expect(probe.getVisionSupport({ ...openai, model: 'gpt-4o' })).resolves.toBe('supported');
    await expect(probe.getVisionSupport({ ...openai, model: 'gpt-3.5-turbo' })).resolves.toBe('unsupported');
    expect(http.requests).toEqual([]);
  });

  it('still probes the server when the provider is a local OpenAI-compatible one', async () => {
    const { probe } = buildProbe({ 'http://127.0.0.1:5001/props': { modalities: { vision: true } } });

    await expect(probe.getVisionSupport({ ...TARGET, provider: 'custom' })).resolves.toBe('supported');
  });

  it('asks the server root when the configured url ends in /v1', async () => {
    const { probe, http } = buildProbe({ 'http://127.0.0.1:5001/props': { modalities: { vision: true } } });

    await expect(probe.getVisionSupport({ ...TARGET, baseUrl: 'http://127.0.0.1:5001/v1/' })).resolves.toBe(
      'supported',
    );
    expect(requestedUrls(http)).toEqual(['http://127.0.0.1:5001/props']);
  });

  it.each([
    '',
    'not-a-url',
    'ftp://127.0.0.1:5001',
  ])('answers unknown for the unusable url "%s" without asking anyone', async (baseUrl) => {
    const { probe, http } = buildProbe({});

    await expect(probe.getVisionSupport({ ...TARGET, baseUrl })).resolves.toBe('unknown');
    expect(http.requests).toEqual([]);
  });

  it('caches a known answer instead of probing on every readiness poll', async () => {
    const { probe, http } = buildProbe({ 'http://127.0.0.1:5001/props': { modalities: { vision: true } } });

    await probe.getVisionSupport(TARGET);
    await probe.getVisionSupport(TARGET);

    expect(requestedUrls(http)).toEqual(['http://127.0.0.1:5001/props']);
  });

  it('asks again once a known answer is a minute old, since a foreign server can be restarted with other flags', async () => {
    const { probe, http, clock } = buildProbe({ 'http://127.0.0.1:5001/props': { modalities: { vision: true } } });

    await probe.getVisionSupport(TARGET);
    clock.advance(59_999);
    await probe.getVisionSupport(TARGET);
    clock.advance(1);
    await probe.getVisionSupport(TARGET);

    expect(requestedUrls(http)).toEqual(['http://127.0.0.1:5001/props', 'http://127.0.0.1:5001/props']);
  });

  it('asks again once an unknown answer is half a minute old, since the server may still be loading the model', async () => {
    const { probe, http, clock } = buildProbe({
      'http://127.0.0.1:5001/props': {},
      'http://127.0.0.1:5001/api/v1/models': {},
      'http://127.0.0.1:5001/api/v0/models': {},
    });
    const oneRound = [
      'http://127.0.0.1:5001/props',
      'http://127.0.0.1:5001/api/v1/models',
      'http://127.0.0.1:5001/api/v0/models',
    ];

    await probe.getVisionSupport(TARGET);
    clock.advance(29_999);
    await probe.getVisionSupport(TARGET);
    const callsBeforeExpiry = requestedUrls(http);
    clock.advance(1);
    await expect(probe.getVisionSupport(TARGET)).resolves.toBe('unknown');

    expect(callsBeforeExpiry).toEqual(oneRound);
    expect(requestedUrls(http)).toEqual([...oneRound, ...oneRound]);
  });

  it('probes again for another model on the same endpoint', async () => {
    const { probe, http } = buildProbe({ 'http://127.0.0.1:5001/props': { modalities: { vision: true } } });

    await probe.getVisionSupport(TARGET);
    await probe.getVisionSupport({ ...TARGET, model: 'another-model' });

    expect(http.requests).toHaveLength(2);
  });

  it('sends the configured API key to the server, so a protected one answers instead of reading as unknown', async () => {
    const { probe, http } = buildProtectedProbe('sk-local');

    await expect(probe.getVisionSupport({ ...TARGET, apiKey: 'sk-local' })).resolves.toBe('supported');
    expect(http.requestLines()).toEqual(['GET http://127.0.0.1:5001/props']);
  });

  it('a corrected API key re-probes at once, without waiting for the unknown answer to expire', async () => {
    const { probe } = buildProtectedProbe('sk-corrected');

    await expect(probe.getVisionSupport({ ...TARGET, apiKey: 'sk-mistyped' })).resolves.toBe('unknown');
    await expect(probe.getVisionSupport({ ...TARGET, apiKey: 'sk-corrected' })).resolves.toBe('supported');
  });

  it('sends no key header to a server without a key', async () => {
    const { probe, http } = buildProbe({});

    await probe.getVisionSupport(TARGET);

    expect(http.requests).toHaveLength(3);
    expect(http.requests.map(({ headers }) => Object.fromEntries(headers))).toEqual(
      http.requests.map(() => ({ accept: 'application/json' })),
    );
  });

  it.each<[ProviderApiKind, string]>([
    ['anthropic', 'sk-canary-vision'],
    ['openai-cloud', 'Bearer sk-canary-vision'],
    ['openai-compatible', 'Bearer sk-canary-vision'],
  ])('refuses a redirect from the %s server, so its key never reaches the redirect target', async (apiKind, sentKey) => {
    const servers = await startRedirectingServers();
    const probe = new ProviderVisionProbe({ clock: createManualClock(), httpFetch: globalHttpFetch });

    const support = await probe.getVisionSupport({
      apiKey: 'sk-canary-vision',
      apiKind,
      baseUrl: `${servers.redirectingOrigin}/v1`,
      model: 'Qwen3-VL',
    });

    expect(support).toBe('unknown');
    expect(servers.redirected.map(({ headers }) => headers['x-api-key'] ?? headers.authorization)).toEqual([
      sentKey,
      sentKey,
      sentKey,
    ]);
    expect(servers.collected).toEqual([]);
  });

  it('answers unknown when the request fails with an error that quotes the key', async () => {
    const probe = new ProviderVisionProbe({
      clock: createManualClock(),
      httpFetch: () => Promise.reject(new TypeError('Headers.append: "Bearer sk-canary" is invalid')),
    });

    await expect(probe.getVisionSupport({ ...TARGET, apiKey: 'sk-canary' })).resolves.toBe('unknown');
  });
});
