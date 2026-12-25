import fs from 'node:fs/promises';
import path from 'node:path';

import {
  type ChatMessageDto,
  type ChatSamplingOverridesDto,
  CreateChatResponseSchema,
  GetChatSessionResponseSchema,
  type UpdateChatGenerationSettingsCommand,
  UploadChatAttachmentResponseSchema,
} from '@immersion/contracts/chats';
import {
  ActiveGenerationJobProblemSchema,
  ChatReplyGenerationErrorResponseSchema,
  ChatReplyGenerationResponseSchema,
  ChatReplyPromptPreviewResponseSchema,
  GenerationJobResponseSchema,
  GenerationReadinessResponseSchema,
  ListGenerationJobsResponseSchema,
  StartChatReplyGenerationJobResponseSchema,
} from '@immersion/contracts/generation';
import type { RuntimeLaunchConfig } from '@immersion/contracts/runtime';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { ChatCompletionClient } from './modules/generation/index.js';
import type { VisionProbe } from './modules/providers/index.js';
import { CLIENT_DISCONNECT_LOG_MESSAGE, clientDisconnectOutcome } from './test-support/client-disconnect-outcome.js';
import { createDeferred } from './test-support/deferred.js';
import { waitForGenerationJob } from './test-support/generation-jobs.js';
import { seedRunningLlamaServer } from './test-support/llama-server-seeding.js';
import { openSocketRequest } from './test-support/open-socket-request.js';
import { readProviderChatRequest } from './test-support/provider-chat-request.js';
import { openAiChatCompletion, openAiChatStream, providerFailure } from './test-support/provider-responses.js';
import { createTestApi, type TestApi } from './test-support/test-api.js';
import { useTestApi } from './test-support/use-test-api.js';

const PROVIDER_URL = 'http://127.0.0.1:6006';
const CHAT_COMPLETIONS_URL = `${PROVIDER_URL}/v1/chat/completions`;
const TOKENIZER_PORT = 6011;
const TOKENIZER_URL = `http://127.0.0.1:${TOKENIZER_PORT}`;
const LlamaTokenizeRequestSchema = z.object({ content: z.string() });
const NO_SAMPLING_OVERRIDES: ChatSamplingOverridesDto = {
  contextTrimStrategy: null,
  maxContextLength: null,
  maxTokens: null,
  minP: null,
  presencePenalty: null,
  repeatPenalty: null,
  repeatPenaltyRange: null,
  temperature: null,
  topK: null,
  topP: null,
};

describe('generation routes', () => {
  const visionSupportProbe = vi.fn<VisionProbe['getVisionSupport']>();
  const api = useTestApi({
    fixture: 'smoke',
    llamaServerBinary: true,
    overrides: { visionProbe: { getVisionSupport: visionSupportProbe } },
  });

  beforeEach(async () => {
    await api().settings.useExternalProvider({ url: PROVIDER_URL });
    visionSupportProbe.mockReset().mockResolvedValue('unknown');
  });

  function answerWith(content: string) {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion(content));
  }

  function isTokenizerRequest(line: string, runtimeUrl: string) {
    return line === `POST ${runtimeUrl}/tokenize` || line === `POST ${runtimeUrl}/api/extra/tokencount`;
  }

  function sentBody(index = 0) {
    return readProviderChatRequest(api().http, index);
  }

  async function providerSamplingOf(presetId: string) {
    const preset = await api().settings.samplerPreset(presetId);

    return {
      max_tokens: preset.max_length,
      min_p: preset.min_p,
      presence_penalty: preset.presence_penalty,
      rep_pen: preset.rep_pen,
      rep_pen_range: preset.rep_pen_range,
      temperature: preset.temperature,
      top_k: preset.top_k,
      top_p: preset.top_p,
    };
  }

  async function activePresetSampling() {
    const { activePresetId } = await api().settings.read();

    if (activePresetId === undefined) {
      throw new Error('The stored settings name no active sampler preset.');
    }

    return providerSamplingOf(activePresetId);
  }

  async function presetSamplingBoundTo(model: string) {
    const { modelPresetMap = {} } = await api().settings.read();
    const presetId = modelPresetMap[model];

    if (presetId === undefined) {
      throw new Error(`The stored settings bind no sampler preset to ${model}.`);
    }

    return providerSamplingOf(presetId);
  }

  async function keepOnlyTheDefaultSamplerPreset() {
    await api().settings.patch({
      activePresetId: 'default',
      modelPresetMap: {},
      samplerPresets: [await api().settings.samplerPreset('default')],
    });
  }

  async function createChat(testApi: TestApi = api()) {
    const createResponse = await testApi.app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: {
        title: 'Generation MVP',
      },
    });

    return CreateChatResponseSchema.parse(createResponse.json()).chat;
  }

  function getMessagesByRole(messages: ChatMessageDto[]) {
    return messages.map((message) => ({
      content: message.content,
      role: message.role,
    }));
  }

  async function readTranscript(chatId: string) {
    const response = await api().app.inject({ method: 'GET', url: `/api/chats/${chatId}` });

    return getMessagesByRole(GetChatSessionResponseSchema.parse(response.json()).messages);
  }

  function runBuiltinServer(
    modelPath: string,
    port = 6006,
    mmprojPath: string | null = null,
    testApi: TestApi = api(),
    launchConfig: RuntimeLaunchConfig | null = null,
  ) {
    return seedRunningLlamaServer(testApi, { launchConfig, mmprojPath, modelPath, port });
  }

  async function updateChatGenerationSettings(chatId: string, payload: UpdateChatGenerationSettingsCommand) {
    const response = await api().app.inject({
      method: 'PUT',
      url: `/api/chats/${chatId}/generation-settings`,
      payload,
    });

    expect(response.statusCode).toBe(200);
  }

  async function readReadiness(testApi: TestApi = api()) {
    const response = await testApi.app.inject({
      method: 'GET',
      url: '/api/generation/readiness',
    });

    expect(response.statusCode).toBe(200);

    return GenerationReadinessResponseSchema.parse(response.json());
  }

  it('reports generation readiness for a configured external provider with the vision support its probe found', async () => {
    visionSupportProbe.mockResolvedValue('supported');

    expect(await readReadiness()).toEqual({
      activeProvider: 'custom',
      issue: null,
      mode: 'external',
      runtime: null,
      status: 'ready',
      visionSupport: 'supported',
    });
    expect(visionSupportProbe).toHaveBeenCalledWith({
      apiKey: 'secret-token',
      apiKind: 'openai-compatible',
      baseUrl: PROVIDER_URL,
      model: 'smoke-model',
    });
  });

  it('reports vision unknown for o3-mini and sends nothing to the cloud', async () => {
    const testApi = await createTestApi({ fixture: 'smoke' });
    await testApi.settings.patch({
      activeProvider: 'openai',
      backendMode: 'external',
      providerConfigs: { openai: { apiKey: 'sk-test', model: 'o3-mini', url: 'https://api.openai.com/v1' } },
    });

    const response = await testApi.app.inject({ method: 'GET', url: '/api/generation/readiness' });

    expect(GenerationReadinessResponseSchema.parse(response.json())).toMatchObject({
      status: 'ready',
      visionSupport: 'unknown',
    });
    expect(testApi.http.requestLines()).toEqual([]);
  });

  it('blocks generation readiness when the external provider URL is missing', async () => {
    await api().settings.patch({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: {
        custom: {
          url: '   ',
        },
      },
    });

    expect(await readReadiness()).toMatchObject({
      issue: {
        code: 'external_provider_url_missing',
      },
      mode: 'external',
      status: 'blocked',
    });
  });

  it('blocks generation readiness when the external provider URL is invalid', async () => {
    await api().settings.patch({
      activeProvider: 'custom',
      backendMode: 'external',
      providerConfigs: {
        custom: {
          url: 'not-a-url',
        },
      },
    });

    expect(await readReadiness()).toMatchObject({
      issue: {
        code: 'external_provider_url_invalid',
      },
      mode: 'external',
      status: 'blocked',
    });
  });

  it('blocks generation readiness when a cloud provider has no API key', async () => {
    await api().settings.patch({
      activeProvider: 'openai',
      backendMode: 'external',
      providerConfigs: {
        openai: {
          model: 'gpt-4o',
          url: 'https://api.openai.com/v1',
        },
      },
    });

    expect(await readReadiness()).toMatchObject({
      issue: {
        code: 'external_provider_api_key_missing',
        message: 'API-ключ провайдера не задан. Укажите его на странице API.',
      },
      mode: 'external',
      status: 'blocked',
    });
  });

  it('blocks generation readiness when builtin runtime is not running', async () => {
    await api().settings.patch({
      backendMode: 'builtin',
    });

    const payload = await readReadiness();

    expect(payload.mode).toBe('builtin');
    expect(payload.status).toBe('blocked');
    expect(payload.issue?.code).toBe('builtin_runtime_not_running');
    expect(payload.runtime).not.toBeNull();
    expect(api().http.requestLines()).toEqual([]);
  });

  it('leaves vision unknown while the built-in runtime is stopped, since there is nothing to ask', async () => {
    await api().settings.patch({
      backendMode: 'builtin',
    });

    const payload = await readReadiness();

    expect(payload.status).toBe('blocked');
    expect(payload.visionSupport).toBe('unknown');
  });

  it('reports built-in vision by the --mmproj launch recorded for the running server, not by the model file', async () => {
    const projectorApi = await createTestApi({ fixture: 'smoke', llamaServerBinary: true });

    for (const [testApi, mmprojPath, visionSupport] of [
      [api(), null, 'unsupported'],
      [projectorApi, path.join(projectorApi.dataRoot, 'mmproj-qwen-vl.gguf'), 'supported'],
    ] as const) {
      const modelPath = path.join(testApi.dataRoot, 'qwen-vl.gguf');
      await testApi.settings.patch({ backendMode: 'builtin' });
      await fs.writeFile(modelPath, 'gguf', 'utf8');
      await runBuiltinServer(modelPath, 6006, mmprojPath, testApi);

      expect(await readReadiness(testApi)).toMatchObject({ status: 'ready', visionSupport });
      expect(testApi.http.requestLines()).toEqual([]);
    }
  });

  it('keeps prompt preview available when builtin generation is blocked', async () => {
    await api().settings.patch({
      backendMode: 'builtin',
      responseLanguage: 'ru',
      systemPromptTemplate: 'Blocked runtime global prompt that must not leak.',
    });
    answerWith('Blocked preview must not call provider.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chat.id,
        draftUserMessage: 'Preview while runtime is blocked.',
      },
    });
    const payload = ChatReplyPromptPreviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.provider).toMatchObject({
      model: null,
      readiness: {
        mode: 'builtin',
        status: 'blocked',
      },
    });
    expect(payload.request.messages).toEqual([
      {
        role: 'user',
        content: 'Preview while runtime is blocked.',
      },
    ]);
    expect(api().http.requestLines()).toEqual([]);
  });

  async function readPreview(chatId: string) {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId, draftUserMessage: 'Привет.' },
    });

    expect(response.statusCode).toBe(200);

    return ChatReplyPromptPreviewResponseSchema.parse(response.json());
  }

  it('previews with the canonical name of a nested builtin model and its bound preset, as the reply is sent', async () => {
    const model = 'Автор/Квен-7B.gguf';
    const modelPath = path.join(api().dataRoot, 'models', 'Автор', 'Квен-7B.gguf');
    await fs.mkdir(path.dirname(modelPath), { recursive: true });
    await fs.writeFile(modelPath, 'gguf');
    await api().settings.patch({
      backendMode: 'builtin',
      llmServerConfig: { modelsDirs: [path.join(api().dataRoot, 'models')] },
      modelPresetMap: { [model]: 'smoke-model-preset' },
    });
    await runBuiltinServer(modelPath, 6006, null, api(), {
      contextSize: 12_288,
      flashAttention: false,
      gpuLayers: 0,
      threads: 0,
    });
    answerWith('Ответ.');
    const chat = await createChat();

    const preview = await readPreview(chat.id);
    await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId: chat.id, message: 'Привет.' },
    });
    const completionIndex = api().http.requestLines().indexOf(`POST ${CHAT_COMPLETIONS_URL}`);

    expect(preview.provider).toEqual({ contextSize: 12_288, model, readiness: await readReadiness() });
    expect(preview.effectiveSettings).toMatchObject({ modelBindingPresetId: 'smoke-model-preset', modelName: model });
    expect(sentBody(completionIndex)).toMatchObject({ ...(await presetSamplingBoundTo(model)), model });
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      'an external provider without a usable URL',
      () =>
        api().settings.patch({
          activeProvider: 'custom',
          backendMode: 'external',
          providerConfigs: { custom: { model: 'smoke-model', url: 'not-a-url' } },
        }),
    ],
    [
      'a cloud provider without a chosen model',
      () =>
        api().settings.patch({
          activeProvider: 'openai',
          backendMode: 'external',
          providerConfigs: { openai: { apiKey: 'sk-test', url: 'https://api.openai.com/v1' } },
        }),
    ],
    [
      'a built-in server that is still loading the bound model',
      async () => {
        await api().settings.patch({ backendMode: 'builtin' });
        await api().dependencies.runtimeProcess.start({
          contextSize: 12_288,
          flashAttention: false,
          gpuLayers: 0,
          modelName: 'smoke-model',
          modelPath: 'smoke-model',
          port: 6006,
          threads: 0,
        });
        expect(api().dependencies.runtimeProcess.getState().status).toBe('starting');
      },
    ],
  ])('previews without a model name or its bound preset for %s', async (_case, configure) => {
    await configure();
    const chat = await createChat();

    const preview = await readPreview(chat.id);

    expect(preview.provider).toEqual({ contextSize: null, model: null, readiness: await readReadiness() });
    expect(preview.provider.readiness.status).toBe('blocked');
    expect(preview.effectiveSettings).toMatchObject({
      modelBindingPresetId: null,
      modelName: null,
      samplerPresetSource: 'active_preset',
    });
    expect(api().http.requestLines()).toEqual([]);
  });

  it('reports approximate token counting in preview without tokenizing through an external provider', async () => {
    answerWith('Preview must not call provider.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chat.id,
        draftUserMessage: 'Считай токены эвристикой.',
      },
    });
    const payload = ChatReplyPromptPreviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.diagnostics.tokenCountMethod).toBe('approximate');
    expect(api().http.requestLines()).toEqual([]);
  });

  async function previewTokenizedTexts(testApi: TestApi, draftUserMessage: string) {
    await testApi.settings.patch({
      backendMode: 'builtin',
    });
    await runBuiltinServer(path.join(testApi.dataRoot, 'models', 'sandbox.gguf'), TOKENIZER_PORT, null, testApi);
    testApi.http.on('POST', `${TOKENIZER_URL}/tokenize`, (request) => {
      const { content } = request.json(LlamaTokenizeRequestSchema);

      return Response.json({ tokens: Array.from({ length: Math.ceil(content.length / 3) }, (_, index) => index) });
    });

    const chat = await createChat(testApi);
    const response = await testApi.app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chat.id,
        draftUserMessage,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(ChatReplyPromptPreviewResponseSchema.parse(response.json()).diagnostics.tokenCountMethod).toBe('exact');
    expect(testApi.http.requestLines().filter((line) => line !== `POST ${TOKENIZER_URL}/tokenize`)).toEqual([]);

    return testApi.http.requests.map((request) => request.json(LlamaTokenizeRequestSchema).content);
  }

  it('reports exact token counting in preview via the llama-server tokenize endpoint', async () => {
    const tokenizedTexts = await previewTokenizedTexts(api(), 'Считай токены точно через llama-server.');

    expect(tokenizedTexts[0]).toBe('');
    expect(tokenizedTexts.at(-1)).toContain('Считай токены точно через llama-server.');
  });

  it('token counts are cached per app', async () => {
    const draft = 'Считай токены в каждом приложении заново.';
    const firstAppTexts = await previewTokenizedTexts(api(), draft);
    const secondAppTexts = await previewTokenizedTexts(
      await createTestApi({ fixture: 'smoke', llamaServerBinary: true }),
      draft,
    );

    expect(firstAppTexts[0]).toBe('');
    expect(secondAppTexts).toEqual(firstAppTexts);
  });

  it('reports exact token counting in preview via the KoboldCpp tokencount endpoint', async () => {
    await api().settings.patch({
      backendMode: 'builtin',
    });
    await runBuiltinServer(path.join(api().dataRoot, 'models', 'sandbox.gguf'), TOKENIZER_PORT);
    api().http.on('POST', `${TOKENIZER_URL}/api/extra/tokencount`, (request) => {
      const { prompt } = request.json(z.object({ prompt: z.string() }));

      return Response.json({ value: Math.ceil(prompt.length / 3) });
    });

    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chat.id,
        draftUserMessage: 'Считай токены точно через KoboldCpp.',
      },
    });
    const payload = ChatReplyPromptPreviewResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.diagnostics.tokenCountMethod).toBe('exact');
    expect(api().http.requestLines()).toContain(`POST ${TOKENIZER_URL}/api/extra/tokencount`);
    expect(
      api()
        .http.requestLines()
        .filter((line) => !isTokenizerRequest(line, TOKENIZER_URL)),
    ).toEqual([]);
  });

  it('streams a job reply when streaming is enabled and stores the joined text', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () =>
      openAiChatStream([{ content: 'Пер' }, { content: 'вый ' }, { content: 'кусок.' }]),
    );

    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, message: 'Расскажи что-нибудь.', mode: 'reply' },
    });
    const payload = StartChatReplyGenerationJobResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(202);

    await waitForGenerationJob(api(), payload.job.id, 'completed');

    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
    expect(sentBody()).toMatchObject({ stream: true });
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи что-нибудь.' },
      { role: 'assistant', content: 'Первый кусок.' },
    ]);
  });

  it('asks the provider for a whole reply when the profile turns streaming off', async () => {
    await api().settings.patch({ streamingEnabled: false });
    answerWith('Целый ответ.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, message: 'Расскажи что-нибудь.', mode: 'reply' },
    });
    const payload = StartChatReplyGenerationJobResponseSchema.parse(response.json());

    await waitForGenerationJob(api(), payload.job.id, 'completed');

    expect(sentBody()).toMatchObject({ stream: false });
  });

  it('keeps the model reasoning out of the reply and stores it beside the message', async () => {
    answerWith('<think>Сначала прикину тон.</think>Привет! Чем помочь?');
    const chat = await createChat();

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId: chat.id, message: 'Привет.' },
    });
    const payload = ChatReplyGenerationResponseSchema.parse(response.json());
    const assistantMessage = payload.session.messages.at(-1);

    expect(response.statusCode).toBe(200);
    expect(assistantMessage?.content).toBe('Привет! Чем помочь?');
    expect(assistantMessage?.reasoning).toBe('Сначала прикину тон.');

    const sessionResponse = await api().app.inject({ method: 'GET', url: `/api/chats/${chat.id}` });
    const stored = GetChatSessionResponseSchema.parse(sessionResponse.json()).messages.at(-1);

    expect(stored?.content).toBe('Привет! Чем помочь?');
    expect(stored?.reasoning).toBe('Сначала прикину тон.');
  });

  it('sends an attached image and its text as parts of one OpenAI user message', async () => {
    answerWith('Вижу градиент.');
    const chat = await createChat();
    const png = Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
      'hex',
    );
    const uploadResponse = await api().app.inject({
      method: 'POST',
      url: `/api/chats/${chat.id}/attachments`,
      payload: { contentBase64: png.toString('base64'), mimeType: 'image/png' },
    });
    const attachmentId = UploadChatAttachmentResponseSchema.parse(uploadResponse.json()).attachment.id;

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { attachmentIds: [attachmentId], chatId: chat.id, message: 'Что на картинке?' },
    });

    expect(response.statusCode).toBe(200);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);

    const userMessage = sentBody().messages.find((message) => message.role === 'user');

    expect(userMessage?.content).toEqual([
      { image_url: { url: `data:image/png;base64,${png.toString('base64')}` }, type: 'image_url' },
      { text: 'Что на картинке?', type: 'text' },
    ]);
  });

  it('refuses an attachment the chat does not have before storing the user message', async () => {
    answerWith('Не должно вызываться.');
    const chat = await createChat();

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { attachmentIds: ['missing.png'], chatId: chat.id, message: 'Что на картинке?' },
    });
    const sessionResponse = await api().app.inject({ method: 'GET', url: `/api/chats/${chat.id}` });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'chat_attachment_not_found' });
    expect(GetChatSessionResponseSchema.parse(sessionResponse.json()).messages).toEqual([]);
    expect(api().http.requestLines()).toEqual([]);
  });

  it('calls the active provider without streaming and persists the user message with the assistant reply', async () => {
    answerWith('Assistant reply from provider.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Hello model.',
      },
    });
    const payload = ChatReplyGenerationResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(getMessagesByRole(payload.session.messages)).toEqual([
      {
        role: 'user',
        content: 'Hello model.',
      },
      {
        role: 'assistant',
        content: 'Assistant reply from provider.',
      },
    ]);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
    expect(api().http.requests[0]?.headers.get('authorization')).toBe('Bearer secret-token');
    expect(sentBody()).toMatchObject({
      ...(await presetSamplingBoundTo('smoke-model')),
      messages: expect.arrayContaining([
        {
          role: 'user',
          content: 'Hello model.',
        },
      ]),
      model: 'smoke-model',
      stream: false,
    });
    const submittedMessages = sentBody().messages.filter(
      (message) => message.role === 'user' && message.content === 'Hello model.',
    );

    expect(submittedMessages).toHaveLength(1);
    expect(await readTranscript(chat.id)).toEqual(getMessagesByRole(payload.session.messages));
  });

  it('previews a generic chat reply without leaking global RP prompt context or persisting the draft', async () => {
    await api().settings.patch({
      responseLanguage: 'ru',
      systemPromptTemplate: 'Roleplay prompt for {{user}}. {{#if userPersona}}Persona: {{userPersona}}{{/if}}',
      userName: 'Alex',
      userPersona: 'Careful tester.',
    });
    answerWith('Preview must not call provider.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chat.id,
        draftUserMessage: 'Plain preview message.',
      },
    });
    const payload = ChatReplyPromptPreviewResponseSchema.parse(response.json());
    const previewContent = payload.request.messages.map((message) => message.content).join('\n');

    expect(response.statusCode).toBe(200);
    expect(payload).toMatchObject({
      chatId: chat.id,
      diagnostics: {
        systemPromptIncluded: false,
        systemMessageCount: 0,
        transcriptMessageCount: 1,
      },
      provider: {
        model: 'smoke-model',
      },
    });
    expect(payload.request.messages).toEqual([
      {
        role: 'user',
        content: 'Plain preview message.',
      },
    ]);
    expect(previewContent).not.toContain('Roleplay prompt');
    expect(previewContent).not.toContain('Careful tester.');
    expect(previewContent).not.toContain('Answer in Russian');
    expect(JSON.stringify(payload)).not.toContain('secret-token');
    expect(JSON.stringify(payload)).not.toContain(PROVIDER_URL);
    expect(api().http.requestLines()).toEqual([]);
    expect(await readTranscript(chat.id)).toEqual([]);
  });

  it('previews the prompt with character description, personality, per-card scenario and seeded first message for a character chat', async () => {
    await api().settings.patch({ systemPromptTemplate: '' });
    const charactersDir = path.join(api().dataRoot, 'characters');
    await fs.mkdir(charactersDir, { recursive: true });
    await fs.writeFile(
      path.join(charactersDir, 'Aria.json'),
      JSON.stringify({
        name: 'Ария',
        description: 'Молодая скульпторша из Петербурга.',
        personality: 'Тихая, но острая на язык.',
        scenario: 'В мастерской вечером, в стенах пахнет глиной.',
        first_message: 'Привет, ты впервые в студии?',
      }),
      'utf8',
    );

    const createChatResponse = await api().app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { characterId: 'Aria.json' },
    });
    const createdChat = CreateChatResponseSchema.parse(createChatResponse.json()).chat;

    const previewResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId: createdChat.id, draftUserMessage: 'Расскажи о себе.' },
    });
    const preview = ChatReplyPromptPreviewResponseSchema.parse(previewResponse.json());
    const systemMessage = preview.request.messages.find((message) => message.role === 'system');

    expect(previewResponse.statusCode).toBe(200);
    expect(preview.diagnostics.systemPromptIncluded).toBe(true);
    expect(systemMessage).toBeDefined();
    expect(systemMessage?.content).toContain('Ария');
    expect(systemMessage?.content.split('Молодая скульпторша из Петербурга.')).toHaveLength(2);
    expect(systemMessage?.content.split('Тихая, но острая на язык.')).toHaveLength(2);
    expect(systemMessage?.content.split('В мастерской вечером, в стенах пахнет глиной.')).toHaveLength(2);
    expect(
      preview.request.messages.some(
        (m) => m.role === 'assistant' && m.content.includes('Привет, ты впервые в студии?'),
      ),
    ).toBe(true);
  });

  it('previews a system prompt that carries each card field once with its macros rendered', async () => {
    await api().settings.patch({
      systemPromptTemplate: 'Пиши как {{char}}.\n{{description}}\n{{personality}}\n{{scenario}}\n{{mesExample}}',
    });
    const charactersDir = path.join(api().dataRoot, 'characters');
    await fs.mkdir(charactersDir, { recursive: true });
    await fs.writeFile(
      path.join(charactersDir, 'Lena.json'),
      JSON.stringify({
        name: 'Лена',
        description: 'Однокурсница {{user}}.',
        personality: '{{char}} язвительна.',
        scenario: '{{user}} и {{char}} учатся в одном университете.',
        example_dialogue: '<START>\n{{user}}: Привет.\n{{char}}: Опять опоздал, {{user}}?',
      }),
      'utf8',
    );
    const createChatResponse = await api().app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { characterId: 'Lena.json' },
    });
    const chat = CreateChatResponseSchema.parse(createChatResponse.json()).chat;

    const previewResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId: chat.id, draftUserMessage: 'Привет.' },
    });
    const preview = ChatReplyPromptPreviewResponseSchema.parse(previewResponse.json());
    const systemContent = preview.request.messages.find((message) => message.role === 'system')?.content ?? '';

    expect(previewResponse.statusCode).toBe(200);
    expect(systemContent).toBe(
      [
        'Пиши как Лена.',
        'Однокурсница Тестер.',
        'Лена язвительна.',
        'Тестер и Лена учатся в одном университете.',
        '<START>',
        'Тестер: Привет.',
        'Лена: Опять опоздал, Тестер?',
        '',
        'Answer in Russian unless the user explicitly asks for another language.',
      ].join('\n'),
    );
  });

  it('injects scenario content into the prompt for a scenario-bound chat', async () => {
    await api().settings.patch({ systemPromptTemplate: '' });
    const scenariosDir = path.join(api().dataRoot, 'scenarios');
    await fs.mkdir(scenariosDir, { recursive: true });
    await fs.writeFile(
      path.join(scenariosDir, 'Ice training.json'),
      JSON.stringify({
        name: 'Ice training',
        content: 'A figure skater practises quads under the watchful coach Daniil Markovich.',
        concept: 'Pressure on the rink.',
      }),
      'utf8',
    );

    const createResponse = await api().app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { scenarioId: 'Ice training.json' },
    });
    const chatPayload = CreateChatResponseSchema.parse(createResponse.json());
    expect(createResponse.statusCode).toBe(201);
    expect(chatPayload.chat.scenarioId).toBe('Ice training.json');
    expect(chatPayload.chat.scenarioName).toBe('Ice training');
    expect(chatPayload.chat.title).toBe('Ice training');

    const previewResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId: chatPayload.chat.id, draftUserMessage: 'Start.' },
    });
    const preview = ChatReplyPromptPreviewResponseSchema.parse(previewResponse.json());
    const systemMessage = preview.request.messages.find((m) => m.role === 'system');
    expect(systemMessage?.content).toContain('figure skater practises quads');
  });

  it('injects matching lorebook entries into the prompt when keys are mentioned', async () => {
    const worldsDir = path.join(api().dataRoot, 'worlds');
    await fs.mkdir(worldsDir, { recursive: true });
    await fs.writeFile(
      path.join(worldsDir, 'Studio.json'),
      JSON.stringify({
        name: 'Студия «Меандр»',
        entries: [
          { keys: ['Меандр'], content: 'Студия керамики в Петербурге.', enabled: true, priority: 5 },
          { keys: ['обжиг'], content: 'Процесс обжига занимает 12 часов.', enabled: true, priority: 1 },
          { keys: ['неупомянуто'], content: 'Не должно сработать.', enabled: true, priority: 0 },
        ],
      }),
      'utf8',
    );

    const createResponse = await api().app.inject({
      method: 'POST',
      url: '/api/chats',
      payload: { lorebookIds: ['Studio.json'], title: 'lorebook chat' },
    });
    const chatPayload = CreateChatResponseSchema.parse(createResponse.json());
    expect(createResponse.statusCode).toBe(201);

    const previewResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chatPayload.chat.id,
        draftUserMessage: 'Расскажи про Меандр.',
      },
    });
    const preview = ChatReplyPromptPreviewResponseSchema.parse(previewResponse.json());
    const systemMessage = preview.request.messages.find((m) => m.role === 'system');
    expect(systemMessage?.content).toContain('World context');
    expect(systemMessage?.content).toContain('Студия керамики в Петербурге.');
    expect(systemMessage?.content).not.toContain('Процесс обжига занимает 12 часов.');
    expect(systemMessage?.content).not.toContain('Не должно сработать.');
  });

  it('replies in a chat linked to a scenario and a lorebook whose stored ids are not plain file names, without them', async () => {
    const worldsDir = path.join(api().dataRoot, 'worlds');
    await fs.mkdir(worldsDir, { recursive: true });
    await fs.writeFile(
      path.join(worldsDir, 'Studio.json'),
      JSON.stringify({ entries: [{ content: 'Студия керамики.', keys: ['Меандр'] }], name: 'Студия' }),
      'utf8',
    );
    const chatsDir = path.join(api().dataRoot, 'chats', '_no_character_');
    await fs.mkdir(chatsDir, { recursive: true });
    const header = {
      chat_metadata: { createdAt: '2026-01-01T00:00:00.000Z', title: 'Чужие ссылки' },
      lorebook_ids: ['tab\tname.json', 'Studio.json'],
      scenario_id: 'notes.json:hidden',
      user_name: 'Тестер',
    };
    await fs.writeFile(path.join(chatsDir, 'foreign-links.jsonl'), `${JSON.stringify(header)}\n`, 'utf8');
    answerWith('Ответ.');

    const reply = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId: 'foreign-links', message: 'Расскажи про Меандр.' },
    });

    expect(reply.statusCode).toBe(200);
    expect(JSON.stringify(sentBody().messages)).toContain('Студия керамики.');
    expect(api().logs.lines.filter((line) => line.level === 'warn')).toEqual([
      expect.objectContaining({ fileName: 'notes.json:hidden' }),
      expect.objectContaining({ fileName: 'tab\tname.json' }),
    ]);
  });

  it('keeps the generic helper prompt for chats without a character', async () => {
    const chat = await createChat();

    const previewResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId: chat.id, draftUserMessage: 'Plain question.' },
    });
    const preview = ChatReplyPromptPreviewResponseSchema.parse(previewResponse.json());

    expect(previewResponse.statusCode).toBe(200);
    expect(preview.diagnostics.systemPromptIncluded).toBe(false);
    expect(preview.diagnostics.systemMessageCount).toBe(0);
  });

  it('previews the prompt with an edited transcript message via messageOverrides', async () => {
    answerWith('Setup reply.');
    const chat = await createChat();

    const firstReplyResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Original prompt.',
      },
    });
    expect(firstReplyResponse.statusCode).toBe(200);

    const previewResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chat.id,
        messageOverrides: [{ messageIndex: 1, content: 'Edited prompt with extra context.' }],
      },
    });
    const preview = ChatReplyPromptPreviewResponseSchema.parse(previewResponse.json());
    const userTurnContents = preview.request.messages
      .filter((message) => message.role === 'user')
      .map((message) => message.content);

    expect(previewResponse.statusCode).toBe(200);
    expect(userTurnContents).toContain('Edited prompt with extra context.');
    expect(userTurnContents).not.toContain('Original prompt.');
    expect((await readTranscript(chat.id))[0]?.content).toBe('Original prompt.');
  });

  it('returns 404 when previewing with an out-of-range messageOverride index', async () => {
    const chat = await createChat();

    const previewResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chat.id,
        messageOverrides: [{ messageIndex: 9, content: 'no such message' }],
      },
    });

    expect(previewResponse.statusCode).toBe(404);
    expect(previewResponse.json()).toMatchObject({ code: 'chat_message_not_found' });
  });

  it('matches previewed provider payload to the real generation payload for the same draft', async () => {
    answerWith('Assistant reply after preview.');
    const chat = await createChat();
    const previewResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chat.id,
        draftUserMessage: 'Compare preview to generation.',
      },
    });
    const preview = ChatReplyPromptPreviewResponseSchema.parse(previewResponse.json());
    const generationResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Compare preview to generation.',
      },
    });
    const generationRequest = sentBody();

    expect(previewResponse.statusCode).toBe(200);
    expect(generationResponse.statusCode).toBe(200);
    expect(generationRequest.messages).toEqual(preview.request.messages);
    expect(generationRequest.max_tokens).toBe(preview.request.maxTokens);
    expect(generationRequest).toMatchObject({
      min_p: preview.request.sampling.minP,
      presence_penalty: preview.request.sampling.presencePenalty,
      rep_pen: preview.request.sampling.repeatPenalty,
      rep_pen_range: preview.request.sampling.repeatPenaltyRange,
      temperature: preview.request.sampling.temperature,
      top_k: preview.request.sampling.topK,
      top_p: preview.request.sampling.topP,
    });
  });

  it('does not render the global settings prompt template for generic chat replies', async () => {
    await api().settings.patch({
      responseLanguage: 'ru',
      systemPromptTemplate: 'Roleplay prompt for {{user}}. {{#if userPersona}}Persona: {{userPersona}}{{/if}}',
      userName: 'Alex',
      userPersona: 'Careful tester.',
    });
    answerWith('Assistant reply without global prompt.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Plain chat message.',
      },
    });

    expect(response.statusCode).toBe(200);
    const requestBody = sentBody();
    const submittedContent = requestBody.messages.map((message) => message.content).join('\n');

    expect(requestBody.messages.filter((message) => message.role === 'system')).toEqual([]);
    expect(submittedContent).toContain('Plain chat message.');
    expect(submittedContent).not.toContain('Roleplay prompt');
    expect(submittedContent).not.toContain('Careful tester.');
    expect(submittedContent).not.toContain('Answer in Russian');
  });

  it('starts a chat reply job without blocking provider completion', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: chat.id,
        message: 'Start async reply.',
      },
    });
    const payload = StartChatReplyGenerationJobResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(202);
    expect(payload.job).toMatchObject({
      chatId: chat.id,
      kind: 'chat_reply',
      status: 'queued',
    });
    expect(getMessagesByRole(payload.session.messages)).toEqual([
      {
        role: 'user',
        content: 'Start async reply.',
      },
    ]);

    await provider.started;

    const jobsResponse = await api().app.inject({
      method: 'GET',
      url: `/api/generation/jobs?chatId=${chat.id}`,
    });
    const jobsPayload = ListGenerationJobsResponseSchema.parse(jobsResponse.json());

    expect(jobsPayload.items).toEqual([expect.objectContaining({ id: payload.job.id, status: 'running' })]);

    provider.release(openAiChatCompletion('Async assistant reply.'));

    await waitForGenerationJob(api(), payload.job.id, 'completed');

    expect(await readTranscript(chat.id)).toEqual([
      {
        role: 'user',
        content: 'Start async reply.',
      },
      {
        role: 'assistant',
        content: 'Async assistant reply.',
      },
    ]);
  });

  it('cancels a chat reply job without appending an assistant reply', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    const startResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: chat.id,
        message: 'Cancel async reply.',
      },
    });
    const startPayload = StartChatReplyGenerationJobResponseSchema.parse(startResponse.json());

    const providerRequest = await provider.started;

    const cancelResponse = await api().app.inject({
      method: 'POST',
      url: `/api/generation/jobs/${startPayload.job.id}/cancel`,
    });
    const cancelPayload = GenerationJobResponseSchema.parse(cancelResponse.json());

    expect(cancelResponse.statusCode).toBe(200);
    expect(cancelPayload.job.status).toBe('canceled');
    expect(providerRequest.signal?.aborted).toBe(true);

    await waitForGenerationJob(api(), startPayload.job.id, 'canceled');

    expect(await readTranscript(chat.id)).toEqual([
      {
        role: 'user',
        content: 'Cancel async reply.',
      },
    ]);
  });

  it('returns 404 generation_job_not_found for an unknown job on get, cancel and events', async () => {
    const unknownJobId = '00000000-0000-4000-8000-000000000000';
    const requests = [
      { method: 'GET', url: `/api/generation/jobs/${unknownJobId}` },
      { method: 'POST', url: `/api/generation/jobs/${unknownJobId}/cancel` },
      { method: 'GET', url: `/api/generation/jobs/${unknownJobId}/events` },
    ] as const;

    for (const request of requests) {
      const response = await api().app.inject(request);

      expect(response.statusCode, request.url).toBe(404);
      expect(response.json(), request.url).toEqual({
        code: 'generation_job_not_found',
        message: 'Задача генерации не найдена.',
      });
    }
  });

  it('rejects a job id that is not a uuid with 400 validation_error before looking the job up', async () => {
    const response = await api().app.inject({ method: 'GET', url: '/api/generation/jobs/not-a-job/events' });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'validation_error' });
  });

  it('rejects an invalid job command with 400 validation_error without touching the chat', async () => {
    const chat = await createChat();
    const invalidCommands = [
      { url: '/api/generation/chat-reply-jobs', payload: { chatId: chat.id, message: '   ' } },
      { url: '/api/generation/chat-reply-jobs', payload: { attachmentIds: [], chatId: chat.id, message: '' } },
      { url: '/api/generation/chat-reply-jobs/regenerate', payload: { chatId: 42 } },
    ];

    for (const { payload, url } of invalidCommands) {
      const response = await api().app.inject({ method: 'POST', url, payload });

      expect(response.statusCode, url).toBe(400);
      expect(response.json(), url).toMatchObject({ code: 'validation_error' });
    }

    const jobsResponse = await api().app.inject({ method: 'GET', url: `/api/generation/jobs?chatId=${chat.id}` });

    expect(ListGenerationJobsResponseSchema.parse(jobsResponse.json()).items).toEqual([]);
    expect(await readTranscript(chat.id)).toEqual([]);
    expect(api().http.requestLines()).toEqual([]);
  });

  it('answers a second job for the same chat with 409 and the active job in a contracted body', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    const firstResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: chat.id,
        message: 'First active job.',
      },
    });
    const firstPayload = StartChatReplyGenerationJobResponseSchema.parse(firstResponse.json());

    await provider.started;

    const secondResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: chat.id,
        message: 'Second active job.',
      },
    });

    expect(secondResponse.statusCode).toBe(409);
    expect(ActiveGenerationJobProblemSchema.parse(secondResponse.json())).toEqual({
      code: 'active_generation_job_exists',
      job: expect.objectContaining({ chatId: chat.id, id: firstPayload.job.id, status: 'running' }),
      message: 'В этом чате уже идёт генерация.',
    });
    expect(await readTranscript(chat.id)).toEqual([
      {
        role: 'user',
        content: 'First active job.',
      },
    ]);

    await api().app.inject({
      method: 'POST',
      url: `/api/generation/jobs/${firstPayload.job.id}/cancel`,
    });
  });

  async function startHeldReplyJob(message: string) {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: chat.id,
        message,
      },
    });
    const { job } = StartChatReplyGenerationJobResponseSchema.parse(response.json());

    return { chat, job, providerRequest: await provider.started };
  }

  it('jobs of one app are invisible to another app', async () => {
    const { job } = await startHeldReplyJob('Only the first app runs this job.');
    const otherApp = (await createTestApi({ fixture: 'smoke' })).app;

    const otherJobResponse = await otherApp.inject({ method: 'GET', url: `/api/generation/jobs/${job.id}` });
    const otherJobsResponse = await otherApp.inject({ method: 'GET', url: '/api/generation/jobs' });
    const ownJobsResponse = await api().app.inject({ method: 'GET', url: '/api/generation/jobs' });

    expect(otherJobResponse.statusCode).toBe(404);
    expect(ListGenerationJobsResponseSchema.parse(otherJobsResponse.json()).items).toEqual([]);
    expect(ListGenerationJobsResponseSchema.parse(ownJobsResponse.json()).items).toEqual([
      expect.objectContaining({ id: job.id, status: 'running' }),
    ]);
  });

  it('closing the app cancels active jobs', async () => {
    const { chat, job, providerRequest } = await startHeldReplyJob('Close the app while I am generating.');

    await api().app.close();

    expect(api().dependencies.generationJobs.get(job.id)).toMatchObject({ error: null, status: 'canceled' });
    expect(providerRequest.signal?.aborted).toBe(true);
    expect(getMessagesByRole((await api().modules.chats.getChatSession(chat.id))?.messages ?? [])).toEqual([
      {
        role: 'user',
        content: 'Close the app while I am generating.',
      },
    ]);
  });

  it('aborts the provider call of a chat reply when the client disconnects mid-generation', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    const client = openSocketRequest(`${await api().listen()}/api/generation/chat-reply`, {
      chatId: chat.id,
      message: 'Answer while I am still connected.',
    });
    const providerRequest = await provider.started;

    expect(providerRequest.signal?.aborted).toBe(false);

    await client.disconnect();
    await provider.aborted;

    expect(providerRequest.signal?.aborted).toBe(true);
  });

  it('logs a client that disconnects mid-generation as a client disconnect, not as a server error', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    const client = openSocketRequest(`${await api().listen()}/api/generation/chat-reply`, {
      chatId: chat.id,
      message: 'Answer while I am still connected.',
    });
    await provider.started;
    const outcome = clientDisconnectOutcome(api().logs);

    await client.disconnect();

    expect(await outcome).toMatchObject({
      level: 'info',
      msg: CLIENT_DISCONNECT_LOG_MESSAGE,
      reqId: expect.any(String),
    });
    expect(api().logs.lines.filter((line) => line.level === 'error')).toEqual([]);
  });

  it('logs a client disconnect as such when the provider reply arrives after the client left', async () => {
    const providerCalled = createDeferred();
    const lateClient: ChatCompletionClient = {
      completeChat: (request) =>
        new Promise((resolve) => {
          request.signal?.addEventListener(
            'abort',
            () => resolve({ content: 'Too late.', finishReason: 'stop', reasoning: '', usage: null }),
            {
              once: true,
            },
          );
          providerCalled.resolve();
        }),
    };
    const testApi = await createTestApi({ fixture: 'smoke', overrides: { chatCompletionClient: lateClient } });
    await testApi.settings.useExternalProvider({ url: PROVIDER_URL });
    const chat = await createChat(testApi);
    const client = openSocketRequest(`${await testApi.listen()}/api/generation/chat-reply`, {
      chatId: chat.id,
      message: 'Answer after I leave.',
    });
    await providerCalled.promise;
    const outcome = clientDisconnectOutcome(testApi.logs);

    await client.disconnect();

    expect(await outcome).toMatchObject({ level: 'info', msg: CLIENT_DISCONNECT_LOG_MESSAGE });
    expect(testApi.logs.lines.filter((line) => line.level === 'error')).toEqual([]);
  });

  it('keeps a chat reply job running after the client that started it disconnects', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    const client = openSocketRequest(`${await api().listen()}/api/generation/chat-reply-jobs`, {
      chatId: chat.id,
      message: 'Keep generating after I leave.',
    });
    const providerRequest = await provider.started;
    const [job] = api().dependencies.generationJobs.list({ chatId: chat.id });

    await client.disconnect();
    provider.release(openAiChatCompletion('Generated after the client left.'));

    expect(job).toBeDefined();
    await waitForGenerationJob(api(), job?.id ?? '', 'completed');
    expect(providerRequest.signal?.aborted).toBe(false);
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Keep generating after I leave.' },
      { role: 'assistant', content: 'Generated after the client left.' },
    ]);
  });

  it('regenerates the last assistant reply by dropping it and producing a new one from the same user turn', async () => {
    api().http.once('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('First reply.'));
    api().http.once('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Regenerated reply.'));
    const chat = await createChat();

    const firstResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Tell me a joke.',
      },
    });
    expect(firstResponse.statusCode).toBe(200);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);

    const regenerateResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs/regenerate',
      payload: {
        chatId: chat.id,
      },
    });
    const regeneratePayload = StartChatReplyGenerationJobResponseSchema.parse(regenerateResponse.json());

    expect(regenerateResponse.statusCode).toBe(202);
    expect(regeneratePayload.job).toMatchObject({
      chatId: chat.id,
      kind: 'chat_reply',
    });
    expect(getMessagesByRole(regeneratePayload.session.messages)).toEqual([
      { role: 'user', content: 'Tell me a joke.' },
    ]);

    await waitForGenerationJob(api(), regeneratePayload.job.id, 'completed');

    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Tell me a joke.' },
      { role: 'assistant', content: 'Regenerated reply.' },
    ]);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`, `POST ${CHAT_COMPLETIONS_URL}`]);
    const userTurns = sentBody(1).messages.filter(
      (message) => message.role === 'user' && message.content === 'Tell me a joke.',
    );
    expect(userTurns).toHaveLength(1);
  });

  it('refuses to regenerate when the last message is not an assistant reply', async () => {
    const chat = await createChat();

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs/regenerate',
      payload: {
        chatId: chat.id,
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'no_assistant_message_to_regenerate',
    });
  });

  it('refuses to regenerate while a continue job is active, keeping the reply being continued', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'Расскажи про обжиг керамики.', createdAt: '2026-01-01T00:00:00.000Z' },
      { role: 'assistant', content: 'Обжиг превращает глину в керамику,', createdAt: '2026-01-01T00:00:01.000Z' },
    ]);
    const continueResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, mode: 'continue' },
    });
    const continuePayload = StartChatReplyGenerationJobResponseSchema.parse(continueResponse.json());
    await provider.started;

    const regenerateResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs/regenerate',
      payload: { chatId: chat.id },
    });

    expect(regenerateResponse.statusCode).toBe(409);
    expect(regenerateResponse.json()).toMatchObject({
      code: 'active_generation_job_exists',
      job: { id: continuePayload.job.id },
    });
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи про обжиг керамики.' },
      { role: 'assistant', content: 'Обжиг превращает глину в керамику,' },
    ]);

    provider.release(openAiChatCompletion('и это делает её прочной.'));
    await waitForGenerationJob(api(), continuePayload.job.id, 'completed');

    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи про обжиг керамики.' },
      { role: 'assistant', content: 'Обжиг превращает глину в керамику, и это делает её прочной.' },
    ]);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
  });

  it('refuses to regenerate an assistant reply with no user turn before it, keeping the greeting', async () => {
    answerWith('Не должно вызываться.');
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      { role: 'assistant', content: 'Добро пожаловать на маяк.', createdAt: '2026-01-01T00:00:00.000Z' },
    ]);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs/regenerate',
      payload: { chatId: chat.id },
    });
    const jobsResponse = await api().app.inject({ method: 'GET', url: `/api/generation/jobs?chatId=${chat.id}` });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'no_assistant_message_to_regenerate',
      message: 'Перегенерировать нечего: чат не заканчивается ответом персонажа на сообщение пользователя.',
    });
    expect(await readTranscript(chat.id)).toEqual([{ role: 'assistant', content: 'Добро пожаловать на маяк.' }]);
    expect(ListGenerationJobsResponseSchema.parse(jobsResponse.json()).items).toEqual([]);
    expect(api().http.requestLines()).toEqual([]);
  });

  it.each([
    {
      code: 'generation_provider_unavailable',
      makeGenerationImpossible: async () => {
        await api().settings.patch({ backendMode: 'builtin' });
      },
    },
    {
      code: 'invalid_chat_generation_settings',
      makeGenerationImpossible: async (chatId: string) => {
        await updateChatGenerationSettings(chatId, {
          additionalInstructions: null,
          samplerPresetId: 'smoke-model-preset',
          systemPrompt: null,
          systemPromptOrigin: null,
          sampling: NO_SAMPLING_OVERRIDES,
        });
        await keepOnlyTheDefaultSamplerPreset();
      },
    },
  ])('refuses to regenerate with $code before deleting the reply', async ({ code, makeGenerationImpossible }) => {
    answerWith('Не должно вызываться.');
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'Расскажи анекдот.', createdAt: '2026-01-01T00:00:00.000Z' },
      { role: 'assistant', content: 'Заходит как-то улитка в бар.', createdAt: '2026-01-01T00:00:01.000Z' },
    ]);
    await makeGenerationImpossible(chat.id);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs/regenerate',
      payload: { chatId: chat.id },
    });
    const jobsResponse = await api().app.inject({ method: 'GET', url: `/api/generation/jobs?chatId=${chat.id}` });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code });
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи анекдот.' },
      { role: 'assistant', content: 'Заходит как-то улитка в бар.' },
    ]);
    expect(ListGenerationJobsResponseSchema.parse(jobsResponse.json()).items).toEqual([]);
    expect(api().http.requestLines()).toEqual([]);
  });

  it('regenerates every trailing assistant message in one step from the user turn before them', async () => {
    answerWith('Новый ответ.');
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'Первый вопрос.', createdAt: '2026-01-01T00:00:00.000Z' },
      { role: 'assistant', content: 'Первый ответ.', createdAt: '2026-01-01T00:00:01.000Z' },
      { role: 'user', content: 'Второй вопрос.', createdAt: '2026-01-01T00:00:02.000Z' },
      { role: 'assistant', content: 'Начало ответа.', createdAt: '2026-01-01T00:00:03.000Z' },
      { role: 'assistant', content: 'Конец ответа.', createdAt: '2026-01-01T00:00:04.000Z' },
    ]);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs/regenerate',
      payload: { chatId: chat.id },
    });
    const payload = StartChatReplyGenerationJobResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(202);
    expect(getMessagesByRole(payload.session.messages)).toEqual([
      { role: 'user', content: 'Первый вопрос.' },
      { role: 'assistant', content: 'Первый ответ.' },
      { role: 'user', content: 'Второй вопрос.' },
    ]);

    await waitForGenerationJob(api(), payload.job.id, 'completed');

    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Первый вопрос.' },
      { role: 'assistant', content: 'Первый ответ.' },
      { role: 'user', content: 'Второй вопрос.' },
      { role: 'assistant', content: 'Новый ответ.' },
    ]);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
  });

  async function startRegenerateOf(oldReply: string) {
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'Расскажи легенду маяка.', createdAt: '2026-01-01T00:00:00.000Z' },
      { role: 'assistant', content: oldReply, createdAt: '2026-01-01T00:00:01.000Z' },
    ]);
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs/regenerate',
      payload: { chatId: chat.id },
    });
    expect(response.statusCode).toBe(202);

    return { chat, payload: StartChatReplyGenerationJobResponseSchema.parse(response.json()) };
  }

  it('answers the regenerate start with the transcript the reply will extend and keeps the old reply until it is replaced', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const { chat, payload } = await startRegenerateOf('Смотритель видел корабль-призрак.');
    await provider.started;

    expect(getMessagesByRole(payload.session.messages)).toEqual([{ role: 'user', content: 'Расскажи легенду маяка.' }]);
    expect(payload.session.chat).toMatchObject({ lastMessagePreview: 'Расскажи легенду маяка.', messageCount: 1 });
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи легенду маяка.' },
      { role: 'assistant', content: 'Смотритель видел корабль-призрак.' },
    ]);

    provider.release(openAiChatCompletion('Огонь маяка зажигается сам в шторм.'));
    await waitForGenerationJob(api(), payload.job.id, 'completed');

    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи легенду маяка.' },
      { role: 'assistant', content: 'Огонь маяка зажигается сам в шторм.' },
    ]);
  });

  it('keeps the old reply when the provider fails during regenerate', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => providerFailure());
    const { chat, payload } = await startRegenerateOf('Смотритель видел корабль-призрак.');

    const failedJob = await waitForGenerationJob(api(), payload.job.id, 'failed');

    expect(failedJob.error).toMatchObject({ code: 'provider_generation_failed' });
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи легенду маяка.' },
      { role: 'assistant', content: 'Смотритель видел корабль-призрак.' },
    ]);
  });

  it('keeps the old reply when the regenerate is canceled', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const { chat, payload } = await startRegenerateOf('Смотритель видел корабль-призрак.');
    await provider.started;

    const cancelResponse = await api().app.inject({
      method: 'POST',
      url: `/api/generation/jobs/${payload.job.id}/cancel`,
    });
    await waitForGenerationJob(api(), payload.job.id, 'canceled');

    expect(cancelResponse.statusCode).toBe(200);
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи легенду маяка.' },
      { role: 'assistant', content: 'Смотритель видел корабль-призрак.' },
    ]);
  });

  it('keeps the old reply, as edited, when the chat is edited during regenerate', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const { chat, payload } = await startRegenerateOf('Смотритель видел корабль-призрак.');
    await provider.started;

    const editResponse = await api().app.inject({
      method: 'PATCH',
      url: `/api/chats/${chat.id}/messages/2`,
      payload: { content: 'Смотритель видел два корабля-призрака.' },
    });
    provider.release(openAiChatCompletion('Огонь маяка зажигается сам в шторм.'));
    const failedJob = await waitForGenerationJob(api(), payload.job.id, 'failed');

    expect(editResponse.statusCode).toBe(200);
    expect(failedJob.error).toEqual({
      code: 'chat_changed_during_generation',
      message: 'Чат изменился во время генерации — ответ не был сохранён.',
    });
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи легенду маяка.' },
      { role: 'assistant', content: 'Смотритель видел два корабля-призрака.' },
    ]);
  });

  it('keeps the old reply and the edited question when the answered user message is edited during regenerate', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const { chat, payload } = await startRegenerateOf('Смотритель видел корабль-призрак.');
    await provider.started;

    const editResponse = await api().app.inject({
      method: 'PATCH',
      url: `/api/chats/${chat.id}/messages/1`,
      payload: { content: 'Расскажи легенду старого маяка.' },
    });
    provider.release(openAiChatCompletion('Огонь маяка зажигается сам в шторм.'));
    const failedJob = await waitForGenerationJob(api(), payload.job.id, 'failed');

    expect(editResponse.statusCode).toBe(200);
    expect(failedJob.error).toEqual({
      code: 'chat_changed_during_generation',
      message: 'Чат изменился во время генерации — ответ не был сохранён.',
    });
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи легенду старого маяка.' },
      { role: 'assistant', content: 'Смотритель видел корабль-призрак.' },
    ]);
  });

  it('drops the reply and keeps the transcript when the user message is deleted during generation', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    const startResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, message: 'Где ключ от маяка?' },
    });
    const startPayload = StartChatReplyGenerationJobResponseSchema.parse(startResponse.json());
    await provider.started;

    const deleteResponse = await api().app.inject({ method: 'DELETE', url: `/api/chats/${chat.id}/messages/1` });
    provider.release(openAiChatCompletion('Под ковриком у двери.'));
    const failedJob = await waitForGenerationJob(api(), startPayload.job.id, 'failed');

    expect(deleteResponse.statusCode).toBe(200);
    expect(failedJob.error).toEqual({
      code: 'chat_changed_during_generation',
      message: 'Чат изменился во время генерации — ответ не был сохранён.',
    });
    expect(await readTranscript(chat.id)).toEqual([]);
  });

  it('drops the answer when another user message is sent during generation', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'Сколько ступеней у маяка?', createdAt: '2026-01-01T00:00:00.000Z' },
    ]);
    const startResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, mode: 'answer' },
    });
    const startPayload = StartChatReplyGenerationJobResponseSchema.parse(startResponse.json());
    await provider.started;

    await api().modules.chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'И сколько окон?', createdAt: '2026-01-01T00:00:01.000Z' },
    ]);
    provider.release(openAiChatCompletion('Двести двенадцать.'));
    const failedJob = await waitForGenerationJob(api(), startPayload.job.id, 'failed');

    expect(failedJob.error).toMatchObject({ code: 'chat_changed_during_generation' });
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Сколько ступеней у маяка?' },
      { role: 'user', content: 'И сколько окон?' },
    ]);
  });

  it('saves the reply when only the chat title changes during generation', async () => {
    const provider = api().http.hold('POST', CHAT_COMPLETIONS_URL);
    const chat = await createChat();
    const startResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, message: 'Где ключ от маяка?' },
    });
    const startPayload = StartChatReplyGenerationJobResponseSchema.parse(startResponse.json());
    await provider.started;

    const renameResponse = await api().app.inject({
      method: 'PATCH',
      url: `/api/chats/${chat.id}/title`,
      payload: { title: 'Ключ от маяка' },
    });
    provider.release(openAiChatCompletion('Под ковриком у двери.'));
    await waitForGenerationJob(api(), startPayload.job.id, 'completed');

    expect(renameResponse.statusCode).toBe(200);
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Где ключ от маяка?' },
      { role: 'assistant', content: 'Под ковриком у двери.' },
    ]);
  });

  it('saves an answer and then a regenerate onto messages with surrounding whitespace and line breaks', async () => {
    api().http.once('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Двести двенадцать.'));
    api().http.once('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Ровно двести двенадцать.'));
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      { role: 'user', content: '  Сколько ступеней\r\nу маяка?\n\n', createdAt: '2026-01-01T00:00:00.000Z' },
    ]);

    const answerResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, mode: 'answer' },
    });
    await waitForGenerationJob(
      api(),
      StartChatReplyGenerationJobResponseSchema.parse(answerResponse.json()).job.id,
      'completed',
    );
    const editResponse = await api().app.inject({
      method: 'PATCH',
      url: `/api/chats/${chat.id}/messages/2`,
      payload: { content: '  Двести\r\nдвенадцать.\n  ' },
    });
    const regenerateResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs/regenerate',
      payload: { chatId: chat.id },
    });
    await waitForGenerationJob(
      api(),
      StartChatReplyGenerationJobResponseSchema.parse(regenerateResponse.json()).job.id,
      'completed',
    );

    expect(editResponse.statusCode).toBe(200);
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: '  Сколько ступеней\r\nу маяка?\n\n' },
      { role: 'assistant', content: 'Ровно двести двенадцать.' },
    ]);
  });

  it('answers the synchronous reply with 409 chat_changed_during_generation and saves nothing when the chat changes', async () => {
    const chat = await createChat();
    api().http.on('POST', CHAT_COMPLETIONS_URL, async () => {
      await api().modules.chats.appendChatMessages(chat.id, [
        { role: 'user', content: 'Я успел написать раньше ответа.', createdAt: '2026-01-01T00:00:05.000Z' },
      ]);

      return openAiChatCompletion('Потерянный ответ.');
    });

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId: chat.id, message: 'Расскажи про маяк.' },
    });

    expect(response.statusCode).toBe(409);
    expect(ChatReplyGenerationErrorResponseSchema.parse(response.json())).toMatchObject({
      code: 'chat_changed_during_generation',
      message: 'Чат изменился во время генерации — ответ не был сохранён.',
    });
    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи про маяк.' },
      { role: 'user', content: 'Я успел написать раньше ответа.' },
    ]);
  });

  it('continues the last assistant reply in place, sending it unchanged with a continue instruction in the profile language', async () => {
    answerWith('Это и делает её прочной.');
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      {
        role: 'user',
        content: 'Расскажи про обжиг керамики.',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        role: 'assistant',
        content: 'Обжиг превращает глину в керамику при высокой температуре, и',
        createdAt: '2026-01-01T00:00:01.000Z',
      },
    ]);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: chat.id,
        mode: 'continue',
      },
    });
    const payload = StartChatReplyGenerationJobResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(202);
    expect(payload.job).toMatchObject({
      chatId: chat.id,
      kind: 'chat_reply',
    });
    expect(payload.session.messages).toHaveLength(2);

    await waitForGenerationJob(api(), payload.job.id, 'completed');

    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи про обжиг керамики.' },
      {
        role: 'assistant',
        content: 'Обжиг превращает глину в керамику при высокой температуре, и Это и делает её прочной.',
      },
    ]);

    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
    const promptMessages = sentBody().messages;
    expect(
      promptMessages.some(
        (message) =>
          message.role === 'assistant' &&
          message.content === 'Обжиг превращает глину в керамику при высокой температуре, и',
      ),
    ).toBe(true);
    const trailingInstruction = promptMessages.at(-1);
    expect(trailingInstruction?.role).toBe('user');
    expect(trailingInstruction?.content).toContain('Continue your previous reply');
    expect(trailingInstruction?.content).toContain('Do not repeat');
    expect(trailingInstruction?.content).toContain('Write the continuation in Russian.');
  });

  it.each([
    ['ru', 'Write the continuation in Russian.'],
    ['en', 'Write the continuation in English.'],
    ['none', 'Write the continuation in the same language as your previous reply.'],
  ])('names the language of a continuation: %s', async (responseLanguage, languageSentence) => {
    await api().settings.patch({ responseLanguage });
    answerWith('и это делает её прочной.');
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'Расскажи про обжиг.', createdAt: '2026-01-01T00:00:00.000Z' },
      { role: 'assistant', content: 'Обжиг спекает глину,', createdAt: '2026-01-01T00:00:01.000Z' },
    ]);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, mode: 'continue' },
    });
    const { job } = StartChatReplyGenerationJobResponseSchema.parse(response.json());
    await waitForGenerationJob(api(), job.id, 'completed');

    expect(sentBody().messages.at(-1)?.content).toBe(
      `Continue your previous reply exactly from the point where it stops. Do not repeat or rephrase anything you already wrote, and do not add any preamble or commentary: output only the continuation text. ${languageSentence}`,
    );
  });

  it('counts the continue instruction inside the context budget, trimming older messages to fit it', async () => {
    answerWith('и это делает её прочной.');
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      {
        role: 'user',
        content: 'OLD_CONTEXT '.repeat(10),
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        role: 'assistant',
        content: 'PARTIAL_REPLY',
        createdAt: '2026-01-01T00:00:01.000Z',
      },
    ]);
    await updateChatGenerationSettings(chat.id, {
      additionalInstructions: null,
      samplerPresetId: null,
      systemPrompt: null,
      systemPromptOrigin: null,
      sampling: {
        ...NO_SAMPLING_OVERRIDES,
        contextTrimStrategy: 'trim_start',
        maxContextLength: 92,
        maxTokens: 24,
      },
    });

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, mode: 'continue' },
    });
    const payload = StartChatReplyGenerationJobResponseSchema.parse(response.json());
    await waitForGenerationJob(api(), payload.job.id, 'completed');
    const promptMessages = sentBody().messages;

    expect(promptMessages.map((message) => message.content).join('\n')).not.toContain('OLD_CONTEXT');
    expect(promptMessages.at(-2)?.content).toBe('PARTIAL_REPLY');
    expect(promptMessages.at(-1)?.content).toContain('Continue your previous reply');
  });

  it("budgets the built-in reply against the running llama-server's context, not a larger preset window it would cut silently", async () => {
    answerWith('Ответ в окне сервера.');
    await api().settings.patch({ backendMode: 'builtin' });
    await runBuiltinServer(path.join(api().dataRoot, 'models', 'sandbox.gguf'), 6006, null, api(), {
      contextSize: 74,
      flashAttention: false,
      gpuLayers: 0,
      threads: 0,
    });
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      { role: 'user', content: 'OLD_CONTEXT '.repeat(20), createdAt: '2026-01-01T00:00:00.000Z' },
      { role: 'assistant', content: 'Старый ответ.', createdAt: '2026-01-01T00:00:01.000Z' },
    ]);
    await updateChatGenerationSettings(chat.id, {
      additionalInstructions: null,
      samplerPresetId: null,
      systemPrompt: null,
      systemPromptOrigin: null,
      sampling: {
        ...NO_SAMPLING_OVERRIDES,
        contextTrimStrategy: 'trim_start',
        maxContextLength: 32_256,
        maxTokens: 24,
      },
    });

    const preview = ChatReplyPromptPreviewResponseSchema.parse(
      (
        await api().app.inject({
          method: 'POST',
          url: '/api/generation/chat-reply-preview',
          payload: { chatId: chat.id, draftUserMessage: 'Новый вопрос.' },
        })
      ).json(),
    );
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, message: 'Новый вопрос.', mode: 'reply' },
    });
    await waitForGenerationJob(
      api(),
      StartChatReplyGenerationJobResponseSchema.parse(response.json()).job.id,
      'completed',
    );
    const promptText = sentBody(api().http.requestLines().indexOf(`POST ${CHAT_COMPLETIONS_URL}`))
      .messages.map((message) => message.content)
      .join('\n');

    expect(preview.provider.contextSize).toBe(74);
    expect(preview.diagnostics.contextWindow).toEqual({ pendingSize: 32_256, size: 74, source: 'runtime' });
    expect(preview.effectiveSettings.sampling.maxContextLength).toBe(32_256);
    expect(preview.diagnostics.trimmedMessageCount).toBeGreaterThan(0);
    expect(promptText).not.toContain('OLD_CONTEXT');
    expect(promptText).toContain('Новый вопрос.');
  });

  it('answers the last user message without appending a new one', async () => {
    answerWith('Ответ на уже сохранённое сообщение.');
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      {
        role: 'user',
        content: 'Вопрос без ответа.',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: chat.id,
        mode: 'answer',
      },
    });

    expect(response.statusCode).toBe(202);
    const startPayload = StartChatReplyGenerationJobResponseSchema.parse(response.json());
    await waitForGenerationJob(api(), startPayload.job.id, 'completed');

    expect((await readTranscript(chat.id)).map((message) => message.content)).toEqual([
      'Вопрос без ответа.',
      'Ответ на уже сохранённое сообщение.',
    ]);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
  });

  it('refuses to answer when the last message is not a non-empty user message', async () => {
    answerWith('Should not be called.');

    const emptyChat = await createChat();
    const emptyChatResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: emptyChat.id,
        mode: 'answer',
      },
    });

    expect(emptyChatResponse.statusCode).toBe(409);
    expect(emptyChatResponse.json()).toMatchObject({ code: 'nothing_to_answer' });

    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      {
        role: 'assistant',
        content: 'Последним пишет персонаж.',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: chat.id,
        mode: 'answer',
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'nothing_to_answer' });
    expect(api().http.requestLines()).toEqual([]);
  });

  it('refuses to continue when the last message is not a non-empty assistant reply', async () => {
    answerWith('Should not be called.');

    const emptyChat = await createChat();
    const emptyChatResponse = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: emptyChat.id,
        mode: 'continue',
      },
    });

    expect(emptyChatResponse.statusCode).toBe(409);
    expect(emptyChatResponse.json()).toMatchObject({ code: 'nothing_to_continue' });

    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      {
        role: 'user',
        content: 'Последним пишет пользователь.',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: chat.id,
        mode: 'continue',
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'nothing_to_continue' });
    expect(api().http.requestLines()).toEqual([]);
    expect(await readTranscript(chat.id)).toHaveLength(1);
  });

  it.each(['answer', 'continue'] as const)('refuses to %s an empty chat without leaving a job behind', async (mode) => {
    answerWith('Не должно вызываться.');
    const chat = await createChat();

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: { chatId: chat.id, mode },
    });
    const jobsResponse = await api().app.inject({ method: 'GET', url: `/api/generation/jobs?chatId=${chat.id}` });

    expect(response.statusCode).toBe(409);
    expect(ListGenerationJobsResponseSchema.parse(jobsResponse.json()).items).toEqual([]);
    expect(api().http.requestLines()).toEqual([]);
  });

  it('fails the continue job without touching the transcript when the user posts a message mid-generation', async () => {
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      {
        role: 'user',
        content: 'Расскажи про обжиг керамики.',
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      {
        role: 'assistant',
        content: 'Обжиг превращает глину в керамику при высокой температуре, и',
        createdAt: '2026-01-01T00:00:01.000Z',
      },
    ]);

    api().http.on('POST', CHAT_COMPLETIONS_URL, async () => {
      await api().modules.chats.appendChatMessages(chat.id, [
        {
          role: 'user',
          content: 'Я успел написать раньше продолжения.',
          createdAt: '2026-01-01T00:00:02.000Z',
        },
      ]);

      return openAiChatCompletion('потерянное продолжение.');
    });

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs',
      payload: {
        chatId: chat.id,
        mode: 'continue',
      },
    });
    const payload = StartChatReplyGenerationJobResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(202);

    const failedJob = await waitForGenerationJob(api(), payload.job.id, 'failed');
    expect(failedJob.error).toMatchObject({ code: 'chat_changed_during_generation' });

    expect(await readTranscript(chat.id)).toEqual([
      { role: 'user', content: 'Расскажи про обжиг керамики.' },
      { role: 'assistant', content: 'Обжиг превращает глину в керамику при высокой температуре, и' },
      { role: 'user', content: 'Я успел написать раньше продолжения.' },
    ]);
  });

  it('returns 404 when regenerating a missing chat', async () => {
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-jobs/regenerate',
      payload: {
        chatId: 'never-existed',
      },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ code: 'chat_not_found' });
  });

  it('falls back to the active sampler preset when the provider model has no binding', async () => {
    await api().settings.useExternalProvider({ url: PROVIDER_URL, model: 'unbound-model' });
    answerWith('Assistant reply from unbound provider.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Use active preset.',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
    expect(sentBody()).toMatchObject({
      ...(await activePresetSampling()),
      model: 'unbound-model',
      stream: false,
    });
  });

  it('applies chat-owned generation settings over model-bound sampler presets', async () => {
    await api().settings.patch({
      responseLanguage: 'none',
      systemPromptTemplate: 'Global template that must not win for {{user}}.',
      userName: 'Prompt Tester',
    });
    answerWith('Assistant reply with chat overrides.');
    const chat = await createChat();

    await updateChatGenerationSettings(chat.id, {
      additionalInstructions: null,
      samplerPresetId: 'default',
      systemPrompt: 'Custom system prompt for this chat.',
      systemPromptOrigin: null,
      sampling: {
        ...NO_SAMPLING_OVERRIDES,
        maxContextLength: 4096,
        maxTokens: 222,
        temperature: 0.55,
      },
    });

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Use chat settings.',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
    expect(sentBody()).toMatchObject({
      ...(await providerSamplingOf('default')),
      max_tokens: 222,
      model: 'smoke-model',
      stream: false,
      temperature: 0.55,
    });
    const systemMessages = sentBody().messages.filter((message) => message.role === 'system');

    expect(systemMessages).toHaveLength(1);
    expect(systemMessages[0]?.content).toContain('Custom system prompt for this chat.');
    expect(systemMessages[0]?.content).not.toContain('Global template that must not win');
  });

  it('previews explicit chat system prompts without mixing in the global template', async () => {
    await api().settings.patch({
      responseLanguage: 'none',
      systemPromptTemplate: 'Global template that must not win for {{user}}.',
      userName: 'Prompt Tester',
    });
    const chat = await createChat();

    await updateChatGenerationSettings(chat.id, {
      additionalInstructions: null,
      samplerPresetId: null,
      systemPrompt: 'Custom system prompt for {{user}}.',
      systemPromptOrigin: null,
      sampling: NO_SAMPLING_OVERRIDES,
    });

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chat.id,
        draftUserMessage: 'Preview with explicit system prompt.',
      },
    });
    const payload = ChatReplyPromptPreviewResponseSchema.parse(response.json());
    const systemMessages = payload.request.messages.filter((message) => message.role === 'system');

    expect(response.statusCode).toBe(200);
    expect(payload.diagnostics).toMatchObject({
      promptSource: {
        kind: 'chat-override',
      },
      systemPromptIncluded: true,
      systemMessageCount: 1,
    });
    expect(systemMessages).toEqual([
      {
        role: 'system',
        content: 'Custom system prompt for Prompt Tester.',
      },
    ]);
    expect(systemMessages[0]?.content).not.toContain('Global template that must not win');
  });

  it.each([
    { included: true, systemMessageCount: 1, systemPrompt: 'Ты — рассказчик.' },
    { included: false, systemMessageCount: 0, systemPrompt: null },
  ])('counts an imported system line as transcript in the preview (system prompt: $systemPrompt)', async ({
    included,
    systemMessageCount,
    systemPrompt,
  }) => {
    const chat = await createChat();
    await api().modules.chats.appendChatMessages(chat.id, [
      { content: 'Наступает ночь.', createdAt: '2026-01-01T00:00:00.000Z', role: 'system' },
      { content: 'Кто там?', createdAt: '2026-01-01T00:00:01.000Z', role: 'assistant' },
    ]);
    await updateChatGenerationSettings(chat.id, {
      additionalInstructions: null,
      samplerPresetId: null,
      systemPrompt,
      systemPromptOrigin: null,
      sampling: NO_SAMPLING_OVERRIDES,
    });

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: { chatId: chat.id, draftUserMessage: 'Это я.' },
    });
    const { diagnostics, request } = ChatReplyPromptPreviewResponseSchema.parse(response.json());

    expect(diagnostics).toMatchObject({
      messageCount: systemMessageCount + 3,
      systemMessageCount,
      systemPromptIncluded: included,
      transcriptMessageCount: 3,
    });
    expect(request.messages.slice(systemMessageCount)).toEqual([
      { content: 'Наступает ночь.', role: 'system' },
      { content: 'Кто там?', role: 'assistant' },
      { content: 'Это я.', role: 'user' },
    ]);
  });

  it('applies effective generation settings before prompt context budgeting', async () => {
    await api().settings.patch({
      responseLanguage: 'none',
      systemPromptTemplate: 'Short prompt.',
    });
    answerWith('Assistant reply after prompt budgeting.');
    const chat = await createChat();

    await api().modules.chats.appendChatMessages(chat.id, [
      {
        content: 'OLD_CONTEXT '.repeat(80),
        createdAt: '2026-01-01T00:00:00.000Z',
        role: 'user',
      },
      {
        content: 'OLD_ASSISTANT '.repeat(80),
        createdAt: '2026-01-01T00:00:01.000Z',
        role: 'assistant',
      },
    ]);
    await updateChatGenerationSettings(chat.id, {
      additionalInstructions: null,
      samplerPresetId: null,
      systemPrompt: null,
      systemPromptOrigin: null,
      sampling: {
        ...NO_SAMPLING_OVERRIDES,
        contextTrimStrategy: 'trim_start',
        maxContextLength: 48,
        maxTokens: 24,
      },
    });

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'LATEST_USER_MESSAGE stays.',
      },
    });
    const submittedContent = sentBody()
      .messages.map((message) => message.content)
      .join('\n');

    expect(response.statusCode).toBe(200);
    expect(submittedContent).not.toContain('OLD_CONTEXT');
    expect(submittedContent).not.toContain('OLD_ASSISTANT');
    expect(submittedContent).toContain('LATEST_USER_MESSAGE stays.');
  });

  it('ignores stale sampler bindings and uses the active preset', async () => {
    await api().settings.patch({
      modelPresetMap: {
        'smoke-model': 'missing-preset',
      },
    });
    answerWith('Assistant reply with active preset.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Ignore stale binding.',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
    expect(sentBody()).toMatchObject({
      ...(await activePresetSampling()),
      model: 'smoke-model',
      stream: false,
    });
  });

  it('falls back to the active sampler preset when provider model is blank', async () => {
    await api().settings.useExternalProvider({ url: PROVIDER_URL, model: '   ' });
    answerWith('Assistant reply with default transport model.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Use fallback model and active preset.',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
    expect(sentBody()).toMatchObject({
      ...(await activePresetSampling()),
      model: 'local-model',
      stream: false,
    });
  });

  it('does not call the provider when chat generation settings reference a stale sampler preset', async () => {
    answerWith('Should not be generated.');
    const chat = await createChat();

    await updateChatGenerationSettings(chat.id, {
      additionalInstructions: null,
      samplerPresetId: 'smoke-model-preset',
      systemPrompt: null,
      systemPromptOrigin: null,
      sampling: NO_SAMPLING_OVERRIDES,
    });
    await keepOnlyTheDefaultSamplerPreset();

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Do not call provider with stale settings.',
      },
    });
    const payload = ChatReplyGenerationErrorResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(409);
    expect(payload).toMatchObject({
      code: 'invalid_chat_generation_settings',
      session: {
        messages: [
          {
            role: 'user',
            content: 'Do not call provider with stale settings.',
          },
        ],
      },
    });
    expect(api().http.requestLines()).toEqual([]);
  });

  it('rejects prompt preview when chat generation settings reference a stale sampler preset', async () => {
    answerWith('Should not be generated.');
    const chat = await createChat();

    await updateChatGenerationSettings(chat.id, {
      additionalInstructions: null,
      samplerPresetId: 'smoke-model-preset',
      systemPrompt: null,
      systemPromptOrigin: null,
      sampling: NO_SAMPLING_OVERRIDES,
    });
    await keepOnlyTheDefaultSamplerPreset();

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply-preview',
      payload: {
        chatId: chat.id,
        draftUserMessage: 'Do not preview stale settings.',
      },
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'invalid_chat_generation_settings',
      message: 'Предустановка, выбранная для чата, не найдена: smoke-model-preset',
    });
    expect(api().http.requestLines()).toEqual([]);
  });

  it.each([
    ['by the path the scan lists', (dataRoot: string) => path.join(dataRoot, 'models', 'nested', 'secondary.gguf')],
    [
      'by a path with forward slashes and ".."',
      (dataRoot: string) => `${dataRoot.split(path.sep).join('/')}/models/other/../nested/secondary.gguf`,
    ],
  ])('binds builtin runtime sampler presets by the canonical scanned model name in a single completion request, for a model started %s', async (_spelling, toStartPath) => {
    const nestedModelPath = toStartPath(api().dataRoot);
    await api().settings.patch({
      backendMode: 'builtin',
      modelPresetMap: {
        'nested/secondary.gguf': 'smoke-model-preset',
      },
    });
    await runBuiltinServer(nestedModelPath);
    answerWith('Assistant reply from builtin runtime.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Use builtin canonical model.',
      },
    });

    const completionIndex = api().http.requestLines().indexOf(`POST ${CHAT_COMPLETIONS_URL}`);

    expect(response.statusCode).toBe(200);
    expect(
      api()
        .http.requestLines()
        .filter((line) => !isTokenizerRequest(line, PROVIDER_URL)),
    ).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
    expect(api().http.requests[completionIndex]?.headers.get('authorization')).toBeNull();
    expect(sentBody(completionIndex)).toMatchObject({
      ...(await presetSamplingBoundTo('nested/secondary.gguf')),
      model: 'nested/secondary.gguf',
      stream: false,
    });
  });

  it('completes through the running model by its listed name while the stored runtime config and the model folders cannot be read', async () => {
    const unreadable = (): never => {
      throw new Error('EIO: i/o error, read');
    };
    const testApi = await createTestApi({
      fixture: 'smoke',
      llamaServerBinary: true,
      overrides: {
        modelScanner: { invalidate: () => undefined, scan: () => Promise.reject(new Error('EIO: i/o error, scandir')) },
        runtimeConfig: { merge: unreadable, read: unreadable },
      },
    });
    await testApi.settings.patch({ backendMode: 'builtin' });
    await seedRunningLlamaServer(testApi, {
      modelName: 'Автор/Квен-14B.gguf',
      modelPath: path.join(testApi.dataRoot, 'Модели', 'Автор', 'Квен-14B.gguf'),
      port: 6006,
    });
    testApi.http.on('POST', CHAT_COMPLETIONS_URL, () => openAiChatCompletion('Ответ модели.'));
    const chat = await createChat(testApi);

    const response = await testApi.app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId: chat.id, message: 'Привет.' },
    });
    const completionIndex = testApi.http.requestLines().indexOf(`POST ${CHAT_COMPLETIONS_URL}`);

    expect(response.statusCode, response.body).toBe(200);
    expect(readProviderChatRequest(testApi.http, completionIndex)).toMatchObject({ model: 'Автор/Квен-14B.gguf' });
  });

  it('persists the user message without an assistant reply when the provider fails', async () => {
    api().http.on('POST', CHAT_COMPLETIONS_URL, () => providerFailure());
    const chat = await createChat();

    await updateChatGenerationSettings(chat.id, {
      additionalInstructions: null,
      samplerPresetId: null,
      systemPrompt: 'Preserve this setting on provider failure.',
      systemPromptOrigin: null,
      sampling: NO_SAMPLING_OVERRIDES,
    });

    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Persist this before provider failure.',
      },
    });
    const errorPayload = ChatReplyGenerationErrorResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(502);
    expect(errorPayload).toMatchObject({
      code: 'provider_generation_failed',
      session: {
        messages: [
          {
            role: 'user',
            content: 'Persist this before provider failure.',
          },
        ],
        generationSettings: {
          systemPrompt: 'Preserve this setting on provider failure.',
        },
      },
    });
    expect(api().http.requestLines()).toEqual([`POST ${CHAT_COMPLETIONS_URL}`]);
    expect(await readTranscript(chat.id)).toEqual([
      {
        role: 'user',
        content: 'Persist this before provider failure.',
      },
    ]);
  });

  it('persists the user message when provider endpoint resolution is unavailable', async () => {
    await api().settings.patch({
      backendMode: 'builtin',
    });
    answerWith('Should not be called.');
    const chat = await createChat();
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: chat.id,
        message: 'Keep this while provider is offline.',
      },
    });
    const errorPayload = ChatReplyGenerationErrorResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(409);
    expect(errorPayload).toMatchObject({
      code: 'generation_provider_unavailable',
      session: {
        messages: [
          {
            role: 'user',
            content: 'Keep this while provider is offline.',
          },
        ],
      },
    });
    expect(api().http.requestLines()).toEqual([]);
    expect(await readTranscript(chat.id)).toEqual([
      {
        role: 'user',
        content: 'Keep this while provider is offline.',
      },
    ]);
  });

  it('refuses a cloud provider without a key or a model before calling it', async () => {
    answerWith('Should not be called.');
    const chat = await createChat();

    await api().settings.patch({
      activeProvider: 'openai',
      backendMode: 'external',
      providerConfigs: { openai: { model: 'gpt-4o', url: 'https://api.openai.com/v1' } },
    });
    const withoutKey = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId: chat.id, message: 'Привет.' },
    });

    expect(withoutKey.statusCode).toBe(409);
    expect(ChatReplyGenerationErrorResponseSchema.parse(withoutKey.json())).toMatchObject({
      code: 'generation_provider_unavailable',
      message: expect.stringContaining('API-ключ'),
    });

    await api().settings.patch({
      providerConfigs: { openai: { apiKey: 'sk-test', url: 'https://api.openai.com/v1' } },
    });
    const withoutModel = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: { chatId: chat.id, message: 'Ещё раз.' },
    });

    expect(withoutModel.statusCode).toBe(409);
    expect(ChatReplyGenerationErrorResponseSchema.parse(withoutModel.json())).toMatchObject({
      code: 'generation_provider_unavailable',
      message: expect.stringContaining('Модель'),
    });
    expect(api().http.requestLines()).toEqual([]);
  });

  it('returns 404 for a missing chat without calling the provider', async () => {
    answerWith('Should not be called.');
    const response = await api().app.inject({
      method: 'POST',
      url: '/api/generation/chat-reply',
      payload: {
        chatId: 'missing-chat',
        message: 'Hello?',
      },
    });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({
      code: 'chat_not_found',
    });
    expect(api().http.requestLines()).toEqual([]);
  });
});

describe('generation readiness in a project without bin/', () => {
  const api = useTestApi();

  it('blocks a built-in backend without llama-server and says where to put it, not an install page that does not exist', async () => {
    await api().settings.patch({ backendMode: 'builtin' });

    const response = await api().app.inject({ method: 'GET', url: '/api/generation/readiness' });
    const payload = GenerationReadinessResponseSchema.parse(response.json());

    expect(response.statusCode).toBe(200);
    expect(payload.status).toBe('blocked');
    expect(payload.issue).toEqual({
      code: 'builtin_runtime_not_installed',
      message: 'llama-server не найден. Положите его в bin/ (на Windows запустите setup-llama.bat).',
    });
  });
});
