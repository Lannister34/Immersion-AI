import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ZodType } from 'zod';

import {
  ComfyUiGenerationReadinessFixtureSchema,
  ComfyUiRuntimeOverviewFixtureSchema,
} from './test-support/comfyui-node-response-fixture-schemas.js';
import { seedRunningLlamaServer } from './test-support/llama-server-seeding.js';
import { useManualLlamaServerStarts } from './test-support/manual-llama-server-starts.js';
import {
  OpenAiChatCompletionFixtureSchema,
  OpenAiModelListFixtureSchema,
} from './test-support/openai-response-fixture-schemas.js';
import { buildPng } from './test-support/png-image.js';
import { readProviderChatRequest } from './test-support/provider-chat-request.js';
import type { ProviderChatRequestFixture } from './test-support/provider-chat-request-fixture-schema.js';
import {
  type ProviderContentPartsFixture,
  ProviderContentPartsFixtureSchema,
} from './test-support/provider-content-parts-fixture-schema.js';
import { openAiChatCompletion, providerFailure } from './test-support/provider-responses.js';
import { requestOverSocket, type SocketResponse } from './test-support/socket-request.js';
import { useTestApi } from './test-support/use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6014';
const PROVIDER_CHAT_URL = `${PROVIDER_URL}/v1/chat/completions`;
const PROVIDER_MODEL = 'qwen3-vl-8b-instruct';
const PYTHON_URLLIB_HEADERS = {
  'Accept-Encoding': 'identity',
  Connection: 'close',
  Host: '127.0.0.1:4787',
  'User-Agent': 'Python-urllib/3.12',
};
const MODELS_DIRECTORY_NAME = 'модели ComfyUI';
const VISION_MODEL = 'Qwen3-VL-8B-Instruct-Q4_K_M.gguf';
const VISION_PROJECTOR = 'mmproj-Qwen3-VL-8B-Instruct-F16.gguf';
const TEXT_MODEL = 'Llama-3-8B-Instruct-Q4_K_M.gguf';
const THINKING_OFF = { enable_thinking: false };
const KILL_CONFIRMATION_MS = 3_000;
const STOP_ANSWER_MS = 5_000;
const HEALTH_POLL_MS = 500;

type HttpMethod = 'GET' | 'POST';

interface ContentPart {
  readonly type: 'image_url' | 'text';
  readonly image_url?: { readonly url: string };
  readonly text?: string;
}

interface ChatTurn {
  readonly role: 'assistant' | 'user';
  readonly content: string;
}

const SLOT_RESPONSE_FORMAT = {
  json_schema: {
    name: 'slots',
    schema: {
      additionalProperties: false,
      properties: { mood: { type: 'string' } },
      required: ['mood'],
      type: 'object',
    },
    strict: true,
  },
  type: 'json_schema',
};

function pngDataUrl(width: number, height: number): string {
  return `data:image/png;base64,${buildPng({ height, width }).toString('base64')}`;
}

function fullSizeFrameDataUrl(filler: string): string {
  return `data:image/png;base64,${filler.repeat(900 * 1024)}`;
}

function imagePart(url: string): ContentPart {
  return { image_url: { url }, type: 'image_url' };
}

function textPart(text: string): ContentPart {
  return { text, type: 'text' };
}

function visionProbeBody(pixel: string) {
  return {
    chat_template_kwargs: THINKING_OFF,
    max_tokens: 8,
    messages: [{ content: [imagePart(pixel), textPart('ok?')], role: 'user' }],
  };
}

function h3PrompterBody(userContent: readonly ContentPart[], laterTurns: readonly ChatTurn[] = []) {
  return {
    chat_template_kwargs: THINKING_OFF,
    enable_thinking: false,
    max_tokens: 4096,
    messages: [
      { content: 'You write MiniMax H3 prompts.', role: 'system' },
      { content: userContent, role: 'user' },
      ...laterTurns,
    ],
    seed: 2_147_483_647,
    temperature: 0.7,
  };
}

function qwenPrompterBody(maxTokens: number) {
  return {
    chat_template_kwargs: { enable_thinking: true },
    max_tokens: maxTokens,
    messages: [
      { content: 'You rewrite image prompts.', role: 'system' },
      { content: 'Тихая гавань на рассвете.\n\n(Write the rewritten prompt in English.)', role: 'user' },
    ],
    min_p: 0,
    presence_penalty: 1.5,
    seed: 0,
    temperature: 0.85,
    top_k: 20,
    top_p: 0.95,
  };
}

function readAsTheNode<T>(response: SocketResponse, schema: ZodType<T>): T {
  expect(response.status, response.body).toBe(200);

  return schema.parse(JSON.parse(response.body));
}

function expectAnErrorStatus(response: SocketResponse): void {
  expect(response.status, response.body).toBeGreaterThanOrEqual(400);
  expect(response.status, response.body).toBeLessThan(600);
}

function statusValuesIn(body: string): unknown[] {
  const values: unknown[] = [];
  JSON.parse(body, (key, value: unknown) => {
    if (key === 'status') {
      values.push(value);
    }

    return value;
  });

  return values;
}

function contentPartsOf(
  message: ProviderChatRequestFixture['messages'][number] | undefined,
): ProviderContentPartsFixture {
  return ProviderContentPartsFixtureSchema.parse(message?.content);
}

function userPartsOf(request: ProviderChatRequestFixture): ProviderContentPartsFixture {
  return contentPartsOf(request.messages.find((message) => message.role === 'user'));
}

function imageUrlsOf(parts: ProviderContentPartsFixture): string[] {
  return parts.flatMap((part) => part.image_url?.url ?? []);
}

function joinedTextOf(parts: ProviderContentPartsFixture): string {
  return parts.flatMap((part) => part.text ?? []).join('\n');
}

function jsonEscaped(text: string): string {
  return JSON.stringify(text).slice(1, -1);
}

describe('ComfyUI node pack replay in external mode: success shapes change only additively, failures owe only a 4xx or 5xx status', () => {
  const api = useTestApi();

  function modelsDirectory(): string {
    return path.join(api().dataRoot, MODELS_DIRECTORY_NAME);
  }

  async function callAsTheNode(method: HttpMethod, route: string, json?: unknown): Promise<SocketResponse> {
    const origin = await api().listen();

    return requestOverSocket(`${origin}${route}`, { headers: PYTHON_URLLIB_HEADERS, json, method });
  }

  beforeEach(async () => {
    const { settings } = api();
    await fs.mkdir(modelsDirectory(), { recursive: true });
    await Promise.all(
      [VISION_MODEL, VISION_PROJECTOR, TEXT_MODEL].map((name) =>
        fs.writeFile(path.join(modelsDirectory(), name), 'gguf'),
      ),
    );
    await settings.patch({ llmServerConfig: { modelsDirs: [modelsDirectory()] } });
    await settings.useExternalProvider({ model: PROVIDER_MODEL, url: PROVIDER_URL });
  });

  describe('runtime lifecycle as the ComfyUI nodes drive it', () => {
    function startBodyForAMissingModel() {
      const modelPath = path.join(modelsDirectory(), 'Удалённая-модель-Q4_K_M.gguf');
      const mmprojPath = path.join(modelsDirectory(), 'mmproj-Удалённая-модель-F16.gguf');

      expect(existsSync(modelPath), 'a start test must never name an existing model').toBe(false);

      return {
        contextSize: 32_768,
        flashAttention: true,
        gpuLayers: 999,
        mmprojPath,
        modelPath,
        port: 5001,
        threads: 0,
      };
    }

    it('serves the runtime overview fields llm_load reads: models in order with their projector, and the server status', async () => {
      const overview = readAsTheNode(
        await callAsTheNode('GET', '/api/runtime/overview'),
        ComfyUiRuntimeOverviewFixtureSchema,
      );
      const selectable = overview.models.filter((model) => !model.name.toLowerCase().includes('mmproj'));

      expect(
        selectable.map(({ name, path: modelPath, visionProjectorPath }) => ({ modelPath, name, visionProjectorPath })),
      ).toEqual([
        { modelPath: path.join(modelsDirectory(), TEXT_MODEL), name: TEXT_MODEL, visionProjectorPath: null },
        {
          modelPath: path.join(modelsDirectory(), VISION_MODEL),
          name: VISION_MODEL,
          visionProjectorPath: path.join(modelsDirectory(), VISION_PROJECTOR),
        },
      ]);
      expect(overview.serverStatus).toMatchObject({ error: null, modelPath: null, status: 'idle' });
    });

    it('answers the {} stop llm_unload sends with 200 and a JSON body while nothing runs, then serves the idle status it polls', async () => {
      const stopped = await callAsTheNode('POST', '/api/runtime/stop', {});
      const overview = readAsTheNode(
        await callAsTheNode('GET', '/api/runtime/overview'),
        ComfyUiRuntimeOverviewFixtureSchema,
      );

      expect(stopped.status, stopped.body).toBe(200);
      expect(() => JSON.parse(stopped.body)).not.toThrow();
      expect(overview.serverStatus.status).toBe('idle');
    });

    it('carries the start body llm_load sends up to the model check, whose refusal names the missing model before anything launches', async () => {
      const body = startBodyForAMissingModel();

      const response = await callAsTheNode('POST', '/api/runtime/start', body);

      expectAnErrorStatus(response);
      expect(response.body).toContain(jsonEscaped(body.modelPath));
    });
  });

  describe('generation readiness and /v1 as the ComfyUI nodes call them', () => {
    it('reports readiness mode and vision support', async () => {
      api().http.on('GET', `${PROVIDER_URL}/props`, () => Response.json({ modalities: { vision: true } }));

      const readiness = readAsTheNode(
        await callAsTheNode('GET', '/api/generation/readiness'),
        ComfyUiGenerationReadinessFixtureSchema,
      );

      expect(readiness).toMatchObject({ mode: 'external', visionSupport: 'supported' });
    });

    it('lists the served model on /v1/models, which llm_load polls before it calls the model ready', async () => {
      api().http.on('GET', `${PROVIDER_URL}/v1/models`, () => Response.json({ data: [{ id: PROVIDER_MODEL }] }));

      const models = readAsTheNode(await callAsTheNode('GET', '/v1/models'), OpenAiModelListFixtureSchema);

      expect(models.data.map((model) => model.id)).toEqual([PROVIDER_MODEL]);
    });

    it('answers the one-pixel vision probe llm_load sends before it trusts a running server', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () => openAiChatCompletion('ok'));
      const pixel = pngDataUrl(1, 1);

      const completion = readAsTheNode(
        await callAsTheNode('POST', '/v1/chat/completions', visionProbeBody(pixel)),
        OpenAiChatCompletionFixtureSchema,
      );
      const sent = readProviderChatRequest(api().http);

      expect(completion.choices[0].message.content).toBe('ok');
      expect(userPartsOf(sent)).toEqual([imagePart(pixel), textPart('ok?')]);
      expect(sent).toMatchObject({ chat_template_kwargs: THINKING_OFF, max_tokens: 8 });
    });

    it('completes the images-first request h3_prompter sends, delivering its images first, its legend and request as one text after them, its sampling and the thinking switch', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () => openAiChatCompletion('Девушка у окна, мягкий утренний свет.'));
      const references = [pngDataUrl(2, 1), pngDataUrl(1, 2)];
      const legend = 'The first 2 image(s) are <Picture 1>..<Picture 2>, in that order.';
      const request = 'Idea: девушка у окна\nDuration: 6s';

      const completion = readAsTheNode(
        await callAsTheNode(
          'POST',
          '/v1/chat/completions',
          h3PrompterBody([...references.map(imagePart), textPart(legend), textPart(request)]),
        ),
        OpenAiChatCompletionFixtureSchema,
      );
      const sent = readProviderChatRequest(api().http);

      expect(completion.choices[0]).toMatchObject({
        finish_reason: 'stop',
        message: { content: 'Девушка у окна, мягкий утренний свет.' },
      });
      expect(userPartsOf(sent)).toEqual([...references.map(imagePart), textPart(`${legend}\n${request}`)]);
      expect(sent).toMatchObject({
        chat_template_kwargs: THINKING_OFF,
        enable_thinking: false,
        max_tokens: 4096,
        seed: 2_147_483_647,
        temperature: 0.7,
      });
    });

    it('completes the request h3_prompter sends for nine references and a video, 18 MiB of frames that /api would refuse, each frame whole and in order', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () => openAiChatCompletion('Танец под дождём.'));
      const frames = [...'ABCDEFGHIJKLMNOPQRSTU'].map(fullSizeFrameDataUrl);
      const body = h3PrompterBody([...frames.map(imagePart), textPart('Idea: танец под дождём')]);

      const completion = readAsTheNode(
        await callAsTheNode('POST', '/v1/chat/completions', body),
        OpenAiChatCompletionFixtureSchema,
      );
      const delivered = imageUrlsOf(userPartsOf(readProviderChatRequest(api().http)));

      expect(frames.join('').length).toBeGreaterThan(18 * 1024 * 1024);
      expect(completion.choices[0].message.content).toBe('Танец под дождём.');
      expect(delivered).toHaveLength(frames.length);
      expect(frames.filter((frame, index) => delivered[index] !== frame)).toHaveLength(0);
    });

    it('delivers the interleaved request of an h3_prompter image mode with each image right after the text that names it', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () => openAiChatCompletion('{"caption":"A quiet harbour."}'));
      const opening = [
        'Rewrite the instruction for the image editor.',
        'Reference Image Count:\n2 input image(s), labeled <Picture 1> through <Picture 2>.',
        'Reference Media:\n- <Picture 1> [aspect_ratio 2:1]',
      ];
      const fromTheFirstImageOn = [
        imagePart(pngDataUrl(2, 1)),
        textPart('Reference Media:\n- <Picture 2> [aspect_ratio 1:2]'),
        imagePart(pngDataUrl(1, 2)),
        textPart('\nUser Editing Instruction (JSON string):\n"тихая гавань"\n'),
      ];

      await callAsTheNode(
        'POST',
        '/v1/chat/completions',
        h3PrompterBody([...opening.map(textPart), ...fromTheFirstImageOn]),
      );

      expect(userPartsOf(readProviderChatRequest(api().http))).toEqual([
        textPart(opening.join('\n')),
        ...fromTheFirstImageOn,
      ]);
    });

    it('passes the slot schema of an h3_prompter concept request to the provider as response_format', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () => openAiChatCompletion('{"mood":"тихая грусть"}'));

      const completion = readAsTheNode(
        await callAsTheNode('POST', '/v1/chat/completions', {
          ...h3PrompterBody([imagePart(pngDataUrl(1, 1)), textPart('Fill the open slots.')]),
          response_format: SLOT_RESPONSE_FORMAT,
        }),
        OpenAiChatCompletionFixtureSchema,
      );

      expect(completion.choices[0].message.content).toBe('{"mood":"тихая грусть"}');
      expect(readProviderChatRequest(api().http)).toMatchObject({ response_format: SLOT_RESPONSE_FORMAT });
    });

    it('completes the retry h3_prompter sends after rejecting a slot answer, keeping the first turn images, both later turns in order and the slot schema', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () => openAiChatCompletion('{"mood":"тихая грусть"}'));
      const references = [pngDataUrl(2, 1), pngDataUrl(1, 2)];
      const slotRequest = 'Fill the open slots: mood.';
      const rejectedAnswer: ChatTurn = { content: '{"mood": 7}', role: 'assistant' };
      const objection: ChatTurn = {
        content: 'That answer was rejected: mood must be a string. Return the corrected JSON object only.',
        role: 'user',
      };

      const completion = readAsTheNode(
        await callAsTheNode('POST', '/v1/chat/completions', {
          ...h3PrompterBody([...references.map(imagePart), textPart(slotRequest)], [rejectedAnswer, objection]),
          response_format: SLOT_RESPONSE_FORMAT,
        }),
        OpenAiChatCompletionFixtureSchema,
      );
      const sent = readProviderChatRequest(api().http);
      const firstUserParts = contentPartsOf(sent.messages[1]);

      expect(completion.choices[0].message.content).toBe('{"mood":"тихая грусть"}');
      expect(sent.messages.map((message) => message.role)).toEqual(['system', 'user', 'assistant', 'user']);
      expect(imageUrlsOf(firstUserParts)).toEqual(references);
      expect(joinedTextOf(firstUserParts)).toContain(slotRequest);
      expect(sent.messages.slice(2)).toEqual([rejectedAnswer, objection]);
      expect(sent).toMatchObject({
        chat_template_kwargs: THINKING_OFF,
        max_tokens: 4096,
        response_format: SLOT_RESPONSE_FORMAT,
        seed: 2_147_483_647,
        temperature: 0.7,
      });
    });

    it('completes the plain-text request qwen21_prompter sends, keeping thinking out of the content and honouring its top_p and presence_penalty', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () =>
        openAiChatCompletion('<think>Гавань, рассвет, тишина.</think>{"rewritten_prompt":"A quiet harbour at dawn."}'),
      );
      const body = qwenPrompterBody(16_256);

      const completion = readAsTheNode(
        await callAsTheNode('POST', '/v1/chat/completions', body),
        OpenAiChatCompletionFixtureSchema,
      );
      const sent = readProviderChatRequest(api().http);

      expect(completion.choices[0].message.content).toBe('{"rewritten_prompt":"A quiet harbour at dawn."}');
      expect(sent.messages).toEqual(body.messages);
      expect(sent).toMatchObject({
        chat_template_kwargs: { enable_thinking: true },
        max_tokens: 16_256,
        presence_penalty: 1.5,
        seed: 0,
        temperature: 0.85,
        top_p: 0.95,
      });
    });

    it('answers a reply that thinking used up with empty content and finish_reason length, which the nodes report', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () => openAiChatCompletion('<think>Сначала взвешу варианты'));

      const completion = readAsTheNode(
        await callAsTheNode('POST', '/v1/chat/completions', qwenPrompterBody(64)),
        OpenAiChatCompletionFixtureSchema,
      );

      expect(completion.choices[0]).toMatchObject({ finish_reason: 'length', message: { content: '' } });
    });

    it('answers the vision probe with 200 when its 8 tokens cut the reply, and says so in finish_reason', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () => openAiChatCompletion('The image shows a single', 'length'));

      const completion = readAsTheNode(
        await callAsTheNode('POST', '/v1/chat/completions', visionProbeBody(pngDataUrl(1, 1))),
        OpenAiChatCompletionFixtureSchema,
      );

      expect(completion.choices[0]).toMatchObject({
        finish_reason: 'length',
        message: { content: 'The image shows a single' },
      });
    });

    it('answers a reply the provider filtered away with empty content and finish_reason content_filter, which the nodes report', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () => openAiChatCompletion('', 'content_filter'));

      const completion = readAsTheNode(
        await callAsTheNode('POST', '/v1/chat/completions', qwenPrompterBody(64)),
        OpenAiChatCompletionFixtureSchema,
      );

      expect(completion.choices[0]).toMatchObject({ finish_reason: 'content_filter', message: { content: '' } });
    });

    it('answers a provider failure on /v1 with an error status, so the vision probe reads it as no vision', async () => {
      api().http.on('POST', PROVIDER_CHAT_URL, () => providerFailure());

      expectAnErrorStatus(await callAsTheNode('POST', '/v1/chat/completions', visionProbeBody(pngDataUrl(1, 1))));
    });

    it('answers /v1 with an error status while the provider URL is blank, without calling any provider', async () => {
      await api().settings.useExternalProvider({ model: PROVIDER_MODEL, url: '' });

      const response = await callAsTheNode('POST', '/v1/chat/completions', h3PrompterBody([textPart('Idea: пусто')]));

      expectAnErrorStatus(response);
      expect(api().http.requestLines()).toEqual([]);
    });
  });
});

describe('ComfyUI node pack replay in builtin mode: llm_load starts the model, the prompters use it, llm_unload stops it', () => {
  const starts = useManualLlamaServerStarts();
  const api = useTestApi({ llamaServerBinary: true });
  const BUILTIN_URL = 'http://127.0.0.1:5001';

  function modelsDirectory(): string {
    return path.join(api().dataRoot, MODELS_DIRECTORY_NAME);
  }

  async function callAsTheNode(method: HttpMethod, route: string, json?: unknown): Promise<SocketResponse> {
    const origin = await api().listen();

    return requestOverSocket(`${origin}${route}`, { headers: PYTHON_URLLIB_HEADERS, json, method });
  }

  async function readServerStatus() {
    return readAsTheNode(await callAsTheNode('GET', '/api/runtime/overview'), ComfyUiRuntimeOverviewFixtureSchema)
      .serverStatus;
  }

  beforeEach(async () => {
    const { settings } = api();
    await fs.mkdir(modelsDirectory(), { recursive: true });
    await Promise.all(
      [VISION_MODEL, VISION_PROJECTOR].map((name) => fs.writeFile(path.join(modelsDirectory(), name), 'gguf')),
    );
    await settings.patch({ backendMode: 'builtin', llmServerConfig: { modelsDirs: [modelsDirectory()] } });
  });

  it('starts the vision model with its projector, serves it as starting, then as running and vision-ready, lists it on /v1/models, completes /v1 through it, and stops on {}', async () => {
    const modelPath = path.join(modelsDirectory(), VISION_MODEL);
    const mmprojPath = path.join(modelsDirectory(), VISION_PROJECTOR);
    api().http.on('POST', `${BUILTIN_URL}/v1/chat/completions`, () => openAiChatCompletion('ok'));
    api().http.on('GET', `${BUILTIN_URL}/v1/models`, () => Response.json({ data: [{ id: VISION_MODEL }] }));

    const started = await callAsTheNode('POST', '/api/runtime/start', {
      contextSize: 32_768,
      flashAttention: true,
      gpuLayers: 999,
      mmprojPath,
      modelPath,
      port: 5001,
      threads: 0,
    });
    const loading = await readServerStatus();
    await starts.finish(api());
    const loaded = await readServerStatus();
    const readiness = readAsTheNode(
      await callAsTheNode('GET', '/api/generation/readiness'),
      ComfyUiGenerationReadinessFixtureSchema,
    );
    const listed = readAsTheNode(await callAsTheNode('GET', '/v1/models'), OpenAiModelListFixtureSchema);
    const pixel = pngDataUrl(1, 1);
    const completion = readAsTheNode(
      await callAsTheNode('POST', '/v1/chat/completions', visionProbeBody(pixel)),
      OpenAiChatCompletionFixtureSchema,
    );
    const sent = readProviderChatRequest(
      api().http,
      api().http.requestLines().indexOf(`POST ${BUILTIN_URL}/v1/chat/completions`),
    );
    const stopped = await callAsTheNode('POST', '/api/runtime/stop', {});

    expect(started.status, started.body).toBe(200);
    expect(loading).toMatchObject({ error: null, modelPath, status: 'starting' });
    expect(loaded).toMatchObject({ error: null, model: VISION_MODEL, modelPath, status: 'running' });
    expect(readiness).toMatchObject({ mode: 'builtin', visionSupport: 'supported' });
    expect(listed.data.map((model) => model.id)).toEqual([VISION_MODEL]);
    expect(completion.choices[0].message.content).toBe('ok');
    expect(imageUrlsOf(userPartsOf(sent))).toEqual([pixel]);
    expect(
      api()
        .http.requestLines()
        .filter((line) => line.endsWith('/chat/completions')),
    ).toEqual([`POST ${BUILTIN_URL}/v1/chat/completions`]);
    expect(stopped.status, stopped.body).toBe(200);
    expect(() => JSON.parse(stopped.body)).not.toThrow();
    expect(await readServerStatus()).toMatchObject({ modelPath: null, status: 'idle' });
    expect(api().llamaServer.launches.map(({ args }) => args)).toEqual([
      [
        ...['-m', modelPath, '-ngl', '999', '-c', '32768', '--host', '127.0.0.1', '--port', '5001'],
        ...['--mmproj', mmprojPath, '-fa', 'on'],
      ],
    ]);
  });

  it('keeps the model loaded when llm_load posts the configuration that already loads or runs again', async () => {
    const { llamaServer } = api();
    const startBody = {
      contextSize: 32_768,
      flashAttention: true,
      gpuLayers: 999,
      mmprojPath: path.join(modelsDirectory(), VISION_PROJECTOR),
      modelPath: path.join(modelsDirectory(), VISION_MODEL),
      port: 5001,
      threads: 0,
    };

    await callAsTheNode('POST', '/api/runtime/start', startBody);
    const whileLoading = await callAsTheNode('POST', '/api/runtime/start', startBody);
    await starts.finish(api());
    const whileRunning = await callAsTheNode('POST', '/api/runtime/start', startBody);

    expect(whileLoading.status, whileLoading.body).toBe(200);
    expect(statusValuesIn(whileLoading.body)).toEqual(['starting']);
    expect(whileRunning.status, whileRunning.body).toBe(200);
    expect(statusValuesIn(whileRunning.body)).toEqual(['running']);
    expect(llamaServer.launches).toHaveLength(1);
    expect(llamaServer.terminations).toEqual([]);
  });

  it('answers the {} stop of llm_unload before its 10-second timeout while «Применить» loads the model, and says idle only once that model is unloaded', async () => {
    const { app, llamaServer } = api();
    await seedRunningLlamaServer(api(), {
      launchConfig: { contextSize: 32_768, flashAttention: true, gpuLayers: 999, threads: 0 },
      modelPath: path.join(modelsDirectory(), VISION_MODEL),
      port: 5001,
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const applying = app.inject({
      method: 'POST',
      payload: { contextSize: 16_384 },
      url: '/api/runtime/apply-context',
    });
    await expect.poll(() => llamaServer.launches.length).toBe(1);
    llamaServer.setHealthy(5001, false);

    const stopping = callAsTheNode('POST', '/api/runtime/stop', {});
    await expect.poll(() => api().dependencies.runtimeProcess.getState().status).toBe('stopping');
    await vi.advanceTimersByTimeAsync(STOP_ANSWER_MS);
    const stopped = await stopping;
    const polledWhileLoading = await callAsTheNode('GET', '/api/runtime/overview');
    const aliveWhileLoading = llamaServer.alive.has(llamaServer.launchedPid());
    llamaServer.setHealthy(5001, true);
    await vi.advanceTimersByTimeAsync(HEALTH_POLL_MS);
    await applying;

    expect(stopped.status, stopped.body).toBe(200);
    expect(statusValuesIn(stopped.body)).toEqual(['stopping']);
    expect(statusValuesIn(polledWhileLoading.body)).toEqual(['stopping']);
    expect(aliveWhileLoading).toBe(true);
    await expect.poll(async () => (await readServerStatus()).status).toBe('idle');
    expect(llamaServer.launches).toHaveLength(1);
    expect(llamaServer.alive.size).toBe(0);
  });

  it('serves the error llm_load raises when the model dies while loading, until the {} stop of llm_unload clears it to idle', async () => {
    const started = await callAsTheNode('POST', '/api/runtime/start', {
      contextSize: 32_768,
      flashAttention: true,
      gpuLayers: 999,
      modelPath: path.join(modelsDirectory(), VISION_MODEL),
      port: 5001,
      threads: 0,
    });
    const loading = await readServerStatus();
    api().llamaServer.exit(api().llamaServer.launchedPid(), 1);
    const failed = await readServerStatus();
    const readiness = readAsTheNode(
      await callAsTheNode('GET', '/api/generation/readiness'),
      ComfyUiGenerationReadinessFixtureSchema,
    );
    const stopped = await callAsTheNode('POST', '/api/runtime/stop', {});

    expect(started.status, started.body).toBe(200);
    expect(loading).toMatchObject({ error: null, status: 'starting' });
    expect(failed).toMatchObject({ error: 'llama-server завершился с кодом 1', status: 'error' });
    expect(readiness).toMatchObject({ issue: { code: 'builtin_runtime_error' }, mode: 'builtin' });
    expect(stopped.status, stopped.body).toBe(200);
    expect(await readServerStatus()).toMatchObject({ error: null, modelPath: null, status: 'idle' });
  });

  it('never tells llm_unload that a model is gone while its kill fails, and kills it on the second {} stop', async () => {
    const { llamaServer } = api();
    const modelPath = path.join(modelsDirectory(), VISION_MODEL);
    const pid = await seedRunningLlamaServer(api(), { modelPath });
    llamaServer.surviveKills(pid);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });

    const stopping = callAsTheNode('POST', '/api/runtime/stop', {});
    await expect.poll(() => llamaServer.kills).toEqual([pid]);
    await vi.advanceTimersByTimeAsync(KILL_CONFIRMATION_MS);
    const failedStop = await stopping;
    const stillLoaded = await callAsTheNode('GET', '/api/runtime/overview');
    llamaServer.allowKills(pid);
    const secondStop = await callAsTheNode('POST', '/api/runtime/stop', {});

    expect(failedStop.status, failedStop.body).toBe(200);
    expect(statusValuesIn(failedStop.body)).toEqual(['error']);
    expect(statusValuesIn(stillLoaded.body)).toEqual(['error']);
    expect(readAsTheNode(stillLoaded, ComfyUiRuntimeOverviewFixtureSchema).serverStatus).toMatchObject({
      error: `Не удалось остановить llama-server (процесс ${pid})`,
      modelPath,
      pid,
    });
    expect(secondStop.status, secondStop.body).toBe(200);
    expect(llamaServer.kills).toEqual([pid, pid]);
    expect(await readServerStatus()).toMatchObject({ error: null, modelPath: null, status: 'idle' });
  });

  it('refuses a stop without the JSON body the nodes send and leaves the model running, then stops it on their {}', async () => {
    const { llamaServer } = api();
    const pid = await seedRunningLlamaServer(api(), { modelPath: path.join(modelsDirectory(), VISION_MODEL) });

    const refused = await callAsTheNode('POST', '/api/runtime/stop');
    const afterRefusal = await readServerStatus();
    const killsAfterRefusal = [...llamaServer.kills];
    const stopped = await callAsTheNode('POST', '/api/runtime/stop', {});

    expectAnErrorStatus(refused);
    expect(afterRefusal.status).toBe('running');
    expect(killsAfterRefusal).toEqual([]);
    expect(stopped.status, stopped.body).toBe(200);
    expect(statusValuesIn(stopped.body)).toEqual(['idle']);
    expect(llamaServer.kills).toEqual([pid]);
  });

  it('carries exactly one status key in the overview, since llm_unload takes an idle status at any depth for its own', async () => {
    const missingDirectory = path.join(api().dataRoot, 'нет такой папки');
    await api().settings.patch({ llmServerConfig: { modelsDirs: [modelsDirectory(), missingDirectory] } });

    const idle = await callAsTheNode('GET', '/api/runtime/overview');
    await seedRunningLlamaServer(api(), {
      launchConfig: { contextSize: 32_768, flashAttention: true, gpuLayers: 999, threads: 0 },
      mmprojPath: path.join(modelsDirectory(), VISION_PROJECTOR),
      modelPath: path.join(modelsDirectory(), VISION_MODEL),
    });
    const running = await callAsTheNode('GET', '/api/runtime/overview');

    expect(readAsTheNode(running, ComfyUiRuntimeOverviewFixtureSchema).models).toHaveLength(1);
    expect(statusValuesIn(idle.body)).toEqual(['idle']);
    expect(statusValuesIn(running.body)).toEqual(['running']);
  });
});
