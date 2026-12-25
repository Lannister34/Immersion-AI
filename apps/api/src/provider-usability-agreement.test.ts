import { type GenerationReadinessIssue, GenerationReadinessResponseSchema } from '@immersion/contracts/generation';
import { ProviderConnectionResponseSchema, type ProviderType } from '@immersion/contracts/providers';
import type { RuntimeServerStatus } from '@immersion/contracts/runtime';
import { describe, expect, it, vi } from 'vitest';

import { createSerialQueue } from './platform/concurrency/serial-queue.js';
import { seedRunningLlamaServer } from './test-support/llama-server-seeding.js';
import { OpenAiErrorFixtureSchema } from './test-support/openai-response-fixture-schemas.js';
import { anthropicMessage, openAiChatCompletion } from './test-support/provider-responses.js';
import { useTestApi } from './test-support/use-test-api.js';

interface ExternalConfiguration {
  readonly provider: ProviderType;
  readonly url: string;
  readonly apiKey?: string | undefined;
  readonly model?: string | undefined;
}

interface IssueAnswers {
  readonly readiness: GenerationReadinessIssue;
  readonly completionMessage: string;
  readonly connection: { readonly code: string; readonly message: string } | null;
}

const SECRET = /canary/u;
const USABLE_KEY = 'sk-canary-usable';
const LINE_BREAK_KEY = 'sk-canary-line\nbreak';
const URL_LOGIN = 'canary-логин:canary-пароль';
const LOGIN_UNSUPPORTED =
  'Логин и пароль в URL внешнего API не поддерживаются. Уберите их, а ключ укажите в поле «API-ключ» на странице API.';

const URLS = [
  '',
  ' \t ',
  'not-a-url',
  '127.0.0.1:6001',
  `ftp://${URL_LOGIN}@127.0.0.1`,
  `http://${URL_LOGIN}@host:99999`,
  `http://${URL_LOGIN}@127.0.0.1:6001`,
  'https://canary-token@127.0.0.1:6001/v1',
  'http://127.0.0.1:6001',
  '  HTTP://127.0.0.1:6001/proxy/v1//  ',
];
const API_KEYS = [undefined, '   ', LINE_BREAK_KEY, `  ${USABLE_KEY}  `];
const MODELS = [undefined, '   ', 'модель/α-7b'];

const EVERY_CREDENTIAL = API_KEYS.flatMap((apiKey) => MODELS.map((model) => ({ apiKey, model })));

function externalConfigurationsOf(provider: ProviderType): ExternalConfiguration[] {
  return URLS.flatMap((url) => EVERY_CREDENTIAL.map((credential) => ({ provider, url, ...credential })));
}

describe('readiness, the reply, the connection test and the model probe judge a provider alike', () => {
  const api = useTestApi({
    llamaServerBinary: true,
    overrides: { visionProbe: { getVisionSupport: () => Promise.resolve('unknown') } },
  });

  async function store(backendMode: 'builtin' | 'external', configuration: ExternalConfiguration): Promise<void> {
    const { provider, ...config } = configuration;

    await api().settings.write({ activeProvider: provider, backendMode, providerConfigs: { [provider]: config } });
  }

  function answerEveryProvider(): void {
    api().http.on('POST', /\/chat\/completions$/u, () => openAiChatCompletion('Привет.'));
    api().http.on('POST', /\/messages$/u, () => anthropicMessage('Привет.'));
    api().http.on('GET', /\/models$/u, () => Response.json({ data: [{ id: 'listed' }] }));
  }

  function sentRequests(from: number): string[] {
    return api()
      .http.requestLines()
      .slice(from)
      .filter((line) => /\/(?:chat\/completions|messages|models)$/u.test(line));
  }

  async function readReadiness() {
    const response = await api().app.inject({ method: 'GET', url: '/api/generation/readiness' });

    return { body: response.body, readiness: GenerationReadinessResponseSchema.parse(response.json()) };
  }

  async function requestCompletion() {
    const sentBefore = api().http.requests.length;
    const response = await api().app.inject({
      method: 'POST',
      payload: { messages: [{ content: 'Привет.', role: 'user' }] },
      url: '/v1/chat/completions',
    });

    return { response, sent: sentRequests(sentBefore) };
  }

  async function testConnection() {
    const sentBefore = api().http.requests.length;
    const response = await api().app.inject({ method: 'GET', url: '/api/providers/connection' });

    return {
      body: response.body,
      connection: ProviderConnectionResponseSchema.parse(response.json()),
      sent: sentRequests(sentBefore),
    };
  }

  async function probeModels({ provider, url }: ExternalConfiguration) {
    const sentBefore = api().http.requests.length;
    const response = await api().app.inject({
      method: 'POST',
      payload: { provider, url },
      url: '/api/providers/models',
    });

    return {
      body: response.body,
      probed: ProviderConnectionResponseSchema.parse(response.json()),
      sent: sentRequests(sentBefore),
    };
  }

  function runServer(modelName = 'Гемма-27B.gguf'): Promise<number> {
    return seedRunningLlamaServer(api(), { modelName, modelPath: 'Гемма-27B.gguf' });
  }

  function startServer(): Promise<void> {
    return api().dependencies.runtimeProcess.start({
      contextSize: 8192,
      flashAttention: false,
      gpuLayers: 0,
      modelName: 'm.gguf',
      modelPath: 'm.gguf',
      port: 6006,
      threads: 1,
    });
  }

  async function crashServer(): Promise<void> {
    await startServer();
    api().llamaServer.exit(api().llamaServer.launchedPid(), 1);
  }

  async function beginStoppingServer(): Promise<void> {
    await runServer();
    vi.spyOn(api().llamaServer.processControl, 'kill').mockReturnValue(new Promise(() => undefined));
    void api().dependencies.runtimeProcess.stop(createSerialQueue());
  }

  async function stopServer(): Promise<void> {
    await runServer();
    await api().dependencies.runtimeProcess.stop(createSerialQueue());
  }

  it.each<[ProviderType, number]>([
    ['koboldcpp', 24],
    ['custom', 24],
    ['openai', 2],
    ['anthropic', 2],
  ])('answers every stored %s configuration the same way on all four, %d of them usable', async (provider, usable) => {
    answerEveryProvider();
    const ready: ExternalConfiguration[] = [];

    for (const configuration of externalConfigurationsOf(provider)) {
      await store('external', configuration);

      const { body: readinessBody, readiness } = await readReadiness();
      const completion = await requestCompletion();
      const { body: connectionBody, connection, sent: connectionRequests } = await testConnection();
      const context = JSON.stringify(configuration);

      if (readiness.status === 'ready') {
        ready.push(configuration);
        expect(completion.response.statusCode, context).toBe(200);
        expect(completion.sent, context).toHaveLength(1);
        expect(connection.status, context).toBe('ok');
      } else {
        const refusal = OpenAiErrorFixtureSchema.parse(completion.response.json()).error;
        expect(completion.response.statusCode, context).toBe(503);
        expect(refusal.code, context).toBe('provider_unavailable');
        expect(readiness.issue?.message.startsWith(refusal.message), context).toBe(true);
        expect(completion.sent, context).toEqual([]);

        const modelMissing = readiness.issue?.code === 'external_provider_model_missing';
        expect(connectionRequests, context).toHaveLength(modelMissing ? 1 : 0);
        expect(connection.issue && `external_${connection.issue.code}`, context).toBe(
          modelMissing ? null : readiness.issue?.code,
        );
      }

      const bodies = [readinessBody, completion.response.body, connectionBody];

      if (configuration.url !== '') {
        const { body: probeBody, probed, sent: probeRequests } = await probeModels(configuration);
        bodies.push(probeBody);
        expect(probed, context).toEqual(connection);
        expect(probeRequests, context).toEqual(connectionRequests);
      }

      for (const body of bodies) {
        expect(body, context).not.toMatch(SECRET);
      }
    }

    expect(ready).toHaveLength(usable);
    expect(JSON.stringify(api().logs.lines)).not.toMatch(SECRET);
  });

  it.each<[string, () => unknown, RuntimeServerStatus, boolean]>([
    ['idle', () => undefined, 'idle', false],
    ['running', () => runServer(), 'running', true],
    ['running a model without a name', () => runServer(' '), 'running', true],
    ['starting', startServer, 'starting', false],
    ['stopping', beginStoppingServer, 'stopping', false],
    ['crashed', crashServer, 'error', false],
    ['stopped', stopServer, 'idle', false],
  ])('answers a built-in server that is %s the same way, whatever the external provider holds', async (_state, enter, status, usable) => {
    answerEveryProvider();
    await enter();
    expect(api().dependencies.runtimeProcess.getState().status).toBe(status);

    for (const configuration of [
      { provider: 'openai', url: '' },
      { apiKey: USABLE_KEY, model: 'gpt-4o', provider: 'openai', url: 'http://127.0.0.1:6001' },
    ] satisfies ExternalConfiguration[]) {
      await store('builtin', configuration);

      const { readiness } = await readReadiness();
      const completion = await requestCompletion();
      const { connection } = await testConnection();

      expect(readiness.status).toBe(usable ? 'ready' : 'blocked');
      expect(completion.response.statusCode).toBe(usable ? 200 : 503);
      expect(completion.sent).toHaveLength(usable ? 1 : 0);
      expect(connection.status).toBe(usable ? 'ok' : 'error');
      expect(connection.issue?.code).toBe(usable ? undefined : 'builtin_runtime_not_running');
    }
  });

  it.each<[ExternalConfiguration, IssueAnswers]>([
    [
      { provider: 'custom', url: '   ' },
      {
        readiness: {
          code: 'external_provider_url_missing',
          message: 'URL внешнего API не настроен. Укажите endpoint на странице API.',
        },
        completionMessage: 'URL внешнего API не настроен.',
        connection: { code: 'provider_url_missing', message: 'URL внешнего API не настроен.' },
      },
    ],
    [
      { provider: 'custom', url: 'ftp://127.0.0.1' },
      {
        readiness: {
          code: 'external_provider_url_invalid',
          message: 'URL внешнего API должен быть абсолютным HTTP(S)-адресом.',
        },
        completionMessage: 'URL внешнего API должен быть абсолютным HTTP(S)-адресом.',
        connection: {
          code: 'provider_url_invalid',
          message: 'URL внешнего API должен быть абсолютным HTTP(S)-адресом.',
        },
      },
    ],
    [
      { provider: 'custom', url: `http://${URL_LOGIN}@127.0.0.1:6001` },
      {
        readiness: { code: 'external_provider_url_login_unsupported', message: LOGIN_UNSUPPORTED },
        completionMessage: LOGIN_UNSUPPORTED,
        connection: { code: 'provider_url_login_unsupported', message: LOGIN_UNSUPPORTED },
      },
    ],
    [
      { model: 'gpt-4o', provider: 'openai', url: 'https://api.openai.com/v1' },
      {
        readiness: {
          code: 'external_provider_api_key_missing',
          message: 'API-ключ провайдера не задан. Укажите его на странице API.',
        },
        completionMessage: 'API-ключ провайдера не задан. Укажите его на странице API.',
        connection: {
          code: 'provider_api_key_missing',
          message: 'API-ключ провайдера не задан — список моделей запросить не у кого.',
        },
      },
    ],
    [
      { apiKey: USABLE_KEY, provider: 'openai', url: 'https://api.openai.com/v1' },
      {
        readiness: {
          code: 'external_provider_model_missing',
          message: 'Модель провайдера не выбрана. Выберите её на странице API.',
        },
        completionMessage: 'Модель провайдера не выбрана. Выберите её на странице API.',
        connection: null,
      },
    ],
  ])('names the problem of %o in the words of each reader', async (configuration, answers) => {
    answerEveryProvider();
    await store('external', configuration);

    const { readiness } = await readReadiness();
    const { response } = await requestCompletion();
    const { connection } = await testConnection();

    expect(readiness).toMatchObject({ issue: answers.readiness, runtime: null, status: 'blocked' });
    expect(OpenAiErrorFixtureSchema.parse(response.json()).error.message).toBe(answers.completionMessage);
    expect(connection.issue).toEqual(answers.connection);
  });
});
