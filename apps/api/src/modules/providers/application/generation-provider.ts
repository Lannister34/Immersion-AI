import type { ProviderApiKind } from '@immersion/contracts/providers';
import { z } from 'zod';
import { getProviderApiKind } from '../domain/provider-catalog.js';
import { findCloudProviderReadinessIssue, resolveProviderModel } from '../domain/provider-readiness.js';
import { DEFAULT_OPENAI_COMPATIBLE_MODEL } from '../domain/provider-settings.js';
import { toProviderConfigView } from '../domain/provider-settings-snapshot.js';
import { readUsableApiKey } from '../domain/usable-api-key.js';
import type { GetProviderSettingsDependencies } from './get-provider-settings.js';
import type { RuntimeEndpointPort } from './runtime-endpoint-port.js';

export class GenerationProviderUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GenerationProviderUnavailableError';
  }
}

export interface GenerationProviderEndpoint {
  apiKey: string | null;
  apiKind: ProviderApiKind;
  baseUrl: string;
  contextSize: number | null;
  model: string;
}

function trimTrailingSlashes(value: string) {
  return value.replace(/\/+$/u, '');
}

export function normalizeGenerationProviderBaseUrl(value: string) {
  const trimmed = trimTrailingSlashes(value.trim());

  if (!trimmed) {
    throw new GenerationProviderUnavailableError('Provider URL is empty.');
  }

  const url = URL.parse(trimmed);

  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    throw new GenerationProviderUnavailableError(`Provider URL is invalid: ${value}`);
  }

  return trimTrailingSlashes(url.toString());
}

export function resolveVersionedUrl(baseUrl: string, path: string): string {
  const normalized = normalizeGenerationProviderBaseUrl(baseUrl);

  return normalized.endsWith('/v1') ? `${normalized}/${path}` : `${normalized}/v1/${path}`;
}

export function resolveChatCompletionsUrl(endpoint: GenerationProviderEndpoint) {
  return resolveVersionedUrl(endpoint.baseUrl, 'chat/completions');
}

export function resolveAnthropicMessagesUrl(endpoint: GenerationProviderEndpoint) {
  return resolveVersionedUrl(endpoint.baseUrl, 'messages');
}

export function resolveAnthropicModelUrl(endpoint: GenerationProviderEndpoint): string {
  return resolveVersionedUrl(endpoint.baseUrl, `models/${encodeURIComponent(endpoint.model)}`);
}

export interface ResolveGenerationProviderEndpointDependencies extends GetProviderSettingsDependencies {
  readonly runtimeEndpoint: RuntimeEndpointPort;
}

export async function resolveGenerationProviderEndpoint(
  dependencies: ResolveGenerationProviderEndpointDependencies,
): Promise<GenerationProviderEndpoint> {
  const settings = dependencies.providerSettings.read();

  if (settings.mode === 'builtin') {
    const runtimeEndpoint = await dependencies.runtimeEndpoint.getRunningEndpoint();

    if (!runtimeEndpoint) {
      throw new GenerationProviderUnavailableError('Встроенный сервер не запущен.');
    }

    return {
      apiKey: null,
      apiKind: 'openai-compatible',
      baseUrl: runtimeEndpoint.baseUrl,
      contextSize: runtimeEndpoint.contextSize,
      model: runtimeEndpoint.model?.trim() || DEFAULT_OPENAI_COMPATIBLE_MODEL,
    };
  }

  const config = settings.providerConfigs[settings.activeProvider];
  const configView = toProviderConfigView(config);

  if (!config.url.trim()) {
    throw new GenerationProviderUnavailableError('URL внешнего API не настроен.');
  }

  const parsedConfig = z
    .object({
      apiKey: z.string().min(1).optional(),
      model: z.string().min(1).optional(),
      url: z.string().min(1),
    })
    .parse({ url: config.url, apiKey: config.apiKey ?? undefined, model: configView.model });

  const provider = settings.activeProvider;
  const issue = findCloudProviderReadinessIssue(provider, configView);

  if (issue) {
    throw new GenerationProviderUnavailableError(issue.message);
  }

  const model = resolveProviderModel(provider, configView);

  if (!model) {
    throw new Error(`Provider ${provider} passed the readiness rule without a model.`);
  }

  return {
    apiKey: readUsableApiKey(parsedConfig.apiKey),
    apiKind: getProviderApiKind(provider),
    baseUrl: parsedConfig.url,
    contextSize: null,
    model,
  };
}
