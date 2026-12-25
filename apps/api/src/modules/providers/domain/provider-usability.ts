import type { ProviderApiKind, ProviderType } from '@immersion/contracts/providers';

import { getProviderApiKind, getProviderDefaultModel, isProviderApiKeyRequired } from './provider-catalog.js';
import {
  DEFAULT_OPENAI_COMPATIBLE_MODEL,
  type ProviderConnectionConfig,
  type ProviderSettings,
} from './provider-settings.js';
import { hasUrlLogin, normalizeProviderBaseUrl } from './provider-url.js';
import { readUsableApiKey } from './usable-api-key.js';

type BuiltinProviderIssue = 'builtin_not_running';
type ExternalTargetIssue = 'api_key_missing' | 'url_invalid' | 'url_login_unsupported' | 'url_missing';

export type ExternalProviderIssue = ExternalTargetIssue | 'model_missing';
export type ProviderTargetIssue = BuiltinProviderIssue | ExternalTargetIssue;
export type ProviderUsabilityIssue = BuiltinProviderIssue | ExternalProviderIssue;

export interface RunningBuiltinServer {
  readonly baseUrl: string;
  readonly contextSize: number | null;
  readonly model: string | null;
}

interface ProviderTarget {
  apiKey: string | null;
  apiKind: ProviderApiKind;
  baseUrl: string;
}

export interface GenerationProviderEndpoint extends ProviderTarget {
  contextSize: number | null;
  model: string;
}

export type ProviderTargetResult<Issue extends ProviderTargetIssue = ProviderTargetIssue> =
  | { readonly ok: true; readonly target: ProviderTarget }
  | { readonly ok: false; readonly issue: Issue; readonly baseUrl: string | null };

type ProviderUsability<Issue extends ProviderUsabilityIssue> =
  | { readonly ok: true; readonly endpoint: GenerationProviderEndpoint }
  | { readonly ok: false; readonly issue: Issue };

export type ActiveProviderStatus =
  | {
      readonly mode: 'builtin';
      readonly activeProvider: ProviderType;
      readonly usability: ProviderUsability<BuiltinProviderIssue>;
    }
  | {
      readonly mode: 'external';
      readonly activeProvider: ProviderType;
      readonly usability: ProviderUsability<ExternalProviderIssue>;
    };

export function resolveExternalProviderTarget(
  provider: ProviderType,
  config: Pick<ProviderConnectionConfig, 'apiKey' | 'url'>,
): ProviderTargetResult<ExternalTargetIssue> {
  if (!config.url.trim()) {
    return { ok: false, issue: 'url_missing', baseUrl: null };
  }

  const baseUrl = normalizeProviderBaseUrl(config.url);

  if (baseUrl === null) {
    return { ok: false, issue: 'url_invalid', baseUrl: null };
  }

  if (hasUrlLogin(new URL(baseUrl))) {
    return { ok: false, issue: 'url_login_unsupported', baseUrl: null };
  }

  const apiKey = readUsableApiKey(config.apiKey);

  if (apiKey === null && isProviderApiKeyRequired(provider)) {
    return { ok: false, issue: 'api_key_missing', baseUrl };
  }

  return { ok: true, target: { apiKey, apiKind: getProviderApiKind(provider), baseUrl } };
}

function judgeBuiltinServer(server: RunningBuiltinServer | null): ProviderUsability<BuiltinProviderIssue> {
  if (server === null) {
    return { ok: false, issue: 'builtin_not_running' };
  }

  return {
    ok: true,
    endpoint: {
      apiKey: null,
      apiKind: 'openai-compatible',
      baseUrl: server.baseUrl,
      contextSize: server.contextSize,
      model: server.model?.trim() || DEFAULT_OPENAI_COMPATIBLE_MODEL,
    },
  };
}

function judgeExternalProvider(
  provider: ProviderType,
  config: ProviderConnectionConfig,
): ProviderUsability<ExternalProviderIssue> {
  const result = resolveExternalProviderTarget(provider, config);

  if (!result.ok) {
    return { ok: false, issue: result.issue };
  }

  const model = config.model?.trim() || getProviderDefaultModel(provider);

  return model
    ? { ok: true, endpoint: { ...result.target, contextSize: null, model } }
    : { ok: false, issue: 'model_missing' };
}

export function resolveProviderTarget(
  settings: ProviderSettings,
  builtinServer: RunningBuiltinServer | null,
): ProviderTargetResult {
  if (settings.mode === 'external') {
    return resolveExternalProviderTarget(settings.activeProvider, settings.providerConfigs[settings.activeProvider]);
  }

  const usability = judgeBuiltinServer(builtinServer);

  return usability.ok ? { ok: true, target: usability.endpoint } : { ok: false, issue: usability.issue, baseUrl: null };
}

export function resolveActiveProviderStatus(
  settings: ProviderSettings,
  builtinServer: RunningBuiltinServer | null,
): ActiveProviderStatus {
  const { activeProvider, mode, providerConfigs } = settings;

  return mode === 'builtin'
    ? { mode, activeProvider, usability: judgeBuiltinServer(builtinServer) }
    : { mode, activeProvider, usability: judgeExternalProvider(activeProvider, providerConfigs[activeProvider]) };
}
