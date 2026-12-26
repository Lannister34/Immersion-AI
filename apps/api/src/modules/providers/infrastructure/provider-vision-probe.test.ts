import type { VisionSupport } from '@immersion/contracts/generation';
import type { ProviderApiKind } from '@immersion/contracts/providers';
import { describe, expect, it } from 'vitest';

import { globalHttpFetch } from '../../../platform/outbound-http/global-http-fetch.js';
import { createCapturingLogger, type LogLine } from '../../../test-support/capturing-logger.js';
import { createHttpStub, type HttpStub } from '../../../test-support/http-stub.js';
import { createManualClock, type ManualClock } from '../../../test-support/manual-clock.js';
import { startRedirectingServers } from '../../../test-support/redirecting-servers.js';
import type { VisionProbeTarget } from '../application/vision-probe.js';
import { ProviderVisionProbe } from './provider-vision-probe.js';

interface ProbeHarness {
  readonly probe: ProviderVisionProbe;
  readonly http: HttpStub;
  readonly clock: ManualClock;
  readonly lines: readonly LogLine[];
}

function buildProbe(responses: Record<string, unknown>): ProbeHarness {
  const http = createHttpStub();
  const clock = createManualClock({ stepMs: 0 });
  const { lines, logger } = createCapturingLogger();

  for (const [url, payload] of Object.entries(responses)) {
    http.on('GET', url, () => Response.json(payload));
  }

  return { probe: new ProviderVisionProbe({ clock, httpFetch: http.fetch, logger }), http, clock, lines };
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

const PROBED_PATHS = ['/props', '/api/v1/models', '/api/v0/models'];

function networkFailure(code: string): TypeError {
  return new TypeError('fetch failed', { cause: Object.assign(new Error('Нет связи.'), { code }) });
}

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

  it.each<[ProviderApiKind, string, VisionSupport]>([
    ['anthropic', 'claude-sonnet-4-5', 'supported'],
    ['anthropic', 'claude-3-5-haiku-20241022', 'unknown'],
    ['openai-cloud', 'gpt-4o', 'supported'],
    ['openai-cloud', 'gpt-3.5-turbo', 'unsupported'],
    ['openai-cloud', 'o3-mini', 'unknown'],
  ])('never sends a request to the %s API: %s reads as %s by its name alone', async (apiKind, model, support) => {
    const { probe, http } = buildProbe({ 'http://127.0.0.1:5001/props': { modalities: { vision: true } } });

    await expect(probe.getVisionSupport({ ...TARGET, apiKey: 'sk-cloud', apiKind, model })).resolves.toBe(support);
    expect(http.requests).toEqual([]);
  });

  it('asks an OpenAI-compatible server about a model named like a cloud one', async () => {
    const { probe } = buildProbe({ 'http://127.0.0.1:5001/props': { modalities: { vision: true } } });

    await expect(probe.getVisionSupport({ ...TARGET, model: 'gpt-3.5-turbo' })).resolves.toBe('supported');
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

  it('refuses a redirect from the server, so its key never reaches the redirect target', async () => {
    const servers = await startRedirectingServers();
    const { lines, logger } = createCapturingLogger();
    const probe = new ProviderVisionProbe({ clock: createManualClock(), httpFetch: globalHttpFetch, logger });

    const support = await probe.getVisionSupport({
      apiKey: 'sk-canary-vision',
      apiKind: 'openai-compatible',
      baseUrl: `${servers.redirectingOrigin}/v1`,
      model: 'Qwen3-VL',
    });

    expect(support).toBe('unknown');
    expect(servers.redirected.map(({ headers }) => headers.authorization)).toEqual([
      'Bearer sk-canary-vision',
      'Bearer sk-canary-vision',
      'Bearer sk-canary-vision',
    ]);
    expect(servers.collected).toEqual([]);
    expect(JSON.stringify(lines)).not.toContain('sk-canary');
  });

  it('answers unknown when the request fails with an error that quotes the key and the address, and logs neither', async () => {
    const { lines, logger } = createCapturingLogger();
    const probe = new ProviderVisionProbe({
      clock: createManualClock(),
      httpFetch: (url) => Promise.reject(new TypeError(`"Bearer sk-canary" is invalid for ${url}`)),
      logger,
    });

    await expect(
      probe.getVisionSupport({
        ...TARGET,
        apiKey: 'sk-canary',
        baseUrl: 'http://writer:hunter2@127.0.0.1:5001/secret-path?key=hunter3',
      }),
    ).resolves.toBe('unknown');
    expect(lines).toEqual([
      expect.objectContaining({
        failures: PROBED_PATHS.map((path) => ({ path, reason: 'TypeError' })),
        level: 'warn',
        origin: 'http://127.0.0.1:5001',
      }),
    ]);
    expect(JSON.stringify(lines)).not.toMatch(/sk-canary|hunter2|hunter3|secret-path/u);
  });

  it('warns once while a server stays unreachable, however often readiness is polled', async () => {
    const { clock, http, lines, probe } = buildProbe({});
    http.on('GET', /^http:\/\/127\.0\.0\.1:5001\//u, () => Promise.reject(networkFailure('ECONNREFUSED')));

    for (let poll = 0; poll < 3; poll += 1) {
      await probe.getVisionSupport(TARGET);
      clock.advance(30_000);
    }

    expect(http.requests).toHaveLength(9);
    expect(lines.map(({ failures }) => failures)).toEqual([
      PROBED_PATHS.map((path) => ({ path, reason: 'ECONNREFUSED' })),
    ]);
  });

  it('warns again after the failure changed, the server changed, or it answered in between', async () => {
    let answer: () => Promise<Response> = () => Promise.reject(networkFailure('ECONNREFUSED'));
    const { clock, http, lines, probe } = buildProbe({});
    http.on('GET', /^http:/u, () => answer());
    const poll = async (target: VisionProbeTarget = TARGET) => {
      const linesBefore = lines.length;
      await probe.getVisionSupport(target);
      clock.advance(60_000);

      return lines.length - linesBefore;
    };

    expect(await poll()).toBe(1);
    answer = () => Promise.reject(networkFailure('ENOTFOUND'));
    expect(await poll()).toBe(1);
    expect(await poll({ ...TARGET, baseUrl: 'http://127.0.0.1:5002' })).toBe(1);
    answer = () => Promise.resolve(Response.json({ modalities: { vision: true } }));
    expect(await poll()).toBe(0);
    answer = () => Promise.reject(networkFailure('ENOTFOUND'));
    expect(await poll()).toBe(1);
    expect(await poll()).toBe(0);
  });

  it('logs nothing for a server that only lacks the probed addresses, or that a later address explains', async () => {
    const bare = buildProbe({});
    bare.http.on('GET', /^http:/u, () => new Response(null, { status: 404 }));
    const lmStudio = buildProbe({
      'http://127.0.0.1:5001/api/v1/models': { models: [{ capabilities: { vision: true }, key: 'Qwen3-VL' }] },
    });

    await expect(bare.probe.getVisionSupport(TARGET)).resolves.toBe('unknown');
    await expect(lmStudio.probe.getVisionSupport(TARGET)).resolves.toBe('supported');

    expect(bare.lines).toEqual([]);
    expect(lmStudio.lines).toEqual([]);
  });
});
