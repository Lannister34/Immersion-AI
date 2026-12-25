import type { ProviderApiKind } from '@immersion/contracts/providers';
import { getProviderApiKind } from '../domain/provider-catalog.js';
import { findCloudProviderReadinessIssue, resolveProviderModel } from '../domain/provider-readiness.js';
import { DEFAULT_OPENAI_COMPATIBLE_MODEL } from '../domain/provider-settings.js';
import { toProviderConfigView } from '../domain/provider-settings-snapshot.js';
import { normalizeProviderBaseUrl } from '../domain/provider-url.js';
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

  const baseUrl = normalizeProviderBaseUrl(config.url);

  if (baseUrl === null) {
    throw new GenerationProviderUnavailableError('URL внешнего API должен быть абсолютным HTTP(S)-адресом.');
  }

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
    apiKey: readUsableApiKey(config.apiKey),
    apiKind: getProviderApiKind(provider),
    baseUrl,
    contextSize: null,
    model,
  };
}
