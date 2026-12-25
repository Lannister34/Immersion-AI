import {
  type GenerationReadinessIssue,
  type GenerationReadinessIssueCode,
  type GenerationReadinessResponse,
  GenerationReadinessResponseSchema,
  type VisionSupport,
} from '@immersion/contracts/generation';
import type { RuntimeOverviewResponse } from '@immersion/contracts/runtime';

import {
  type ActiveProviderStatus,
  describeProviderReadinessIssue,
  type ExternalProviderIssue,
} from '../../providers/index.js';
import type { ProviderStatusSource, RuntimeEndpointSource, VisionSupportProbe } from './generation-ports.js';

export interface GenerationReadinessDependencies {
  readonly providers: ProviderStatusSource;
  readonly runtime: RuntimeEndpointSource;
  readonly visionProbe: VisionSupportProbe;
}

type ReadinessSubject = Pick<ActiveProviderStatus, 'activeProvider' | 'mode'>;
type ExternalProviderStatus = Extract<ActiveProviderStatus, { mode: 'external' }>;

const externalReadinessIssueCodes: Record<ExternalProviderIssue, GenerationReadinessIssueCode> = {
  api_key_missing: 'external_provider_api_key_missing',
  model_missing: 'external_provider_model_missing',
  url_invalid: 'external_provider_url_invalid',
  url_login_unsupported: 'external_provider_url_login_unsupported',
  url_missing: 'external_provider_url_missing',
};

function toRuntimeSummary(runtime: RuntimeOverviewResponse) {
  return {
    model: runtime.serverStatus.model,
    port: runtime.serverStatus.port,
    status: runtime.serverStatus.status,
  };
}

function ready(subject: ReadinessSubject): GenerationReadinessResponse {
  return GenerationReadinessResponseSchema.parse({
    activeProvider: subject.activeProvider,
    issue: null,
    mode: subject.mode,
    runtime: null,
    status: 'ready',
    visionSupport: 'unknown',
  });
}

function blocked(
  subject: ReadinessSubject,
  issue: GenerationReadinessIssue,
  runtime: RuntimeOverviewResponse | null,
): GenerationReadinessResponse {
  return GenerationReadinessResponseSchema.parse({
    activeProvider: subject.activeProvider,
    issue,
    mode: subject.mode,
    runtime: runtime ? toRuntimeSummary(runtime) : null,
    status: 'blocked',
    visionSupport: 'unknown',
  });
}

async function getBuiltinReadiness(
  subject: ReadinessSubject,
  runtimeSource: Pick<RuntimeEndpointSource, 'getRuntimeOverview'>,
): Promise<GenerationReadinessResponse> {
  const runtime = await runtimeSource.getRuntimeOverview();

  if (runtime.serverStatus.status === 'running') {
    return GenerationReadinessResponseSchema.parse({
      activeProvider: subject.activeProvider,
      issue: null,
      mode: subject.mode,
      runtime: toRuntimeSummary(runtime),
      status: 'ready',
      visionSupport: 'unknown',
    });
  }

  if (runtime.serverStatus.status === 'starting') {
    return blocked(
      subject,
      {
        code: 'builtin_runtime_starting',
        message: 'Встроенный сервер запускает модель. Дождитесь завершения загрузки.',
      },
      runtime,
    );
  }

  if (runtime.serverStatus.status === 'stopping') {
    return blocked(
      subject,
      {
        code: 'builtin_runtime_stopping',
        message: 'Встроенный сервер останавливается. Дождитесь завершения операции.',
      },
      runtime,
    );
  }

  if (runtime.serverStatus.status === 'error') {
    return blocked(
      subject,
      {
        code: 'builtin_runtime_error',
        message: runtime.serverStatus.error ?? 'Встроенный сервер завершился с ошибкой.',
      },
      runtime,
    );
  }

  if (!runtime.engine.found) {
    return blocked(
      subject,
      {
        code: 'builtin_runtime_not_installed',
        message: 'llama-server не найден. Положите его в bin/ (на Windows запустите setup-llama.bat).',
      },
      runtime,
    );
  }

  if (runtime.models.length === 0) {
    return blocked(
      subject,
      {
        code: 'builtin_no_models',
        message: 'Модели .gguf не найдены. Добавьте модель или папку с моделями на странице API.',
      },
      runtime,
    );
  }

  return blocked(
    subject,
    {
      code: 'builtin_runtime_not_running',
      message: 'Встроенный сервер не запущен. Запустите модель на странице API.',
    },
    runtime,
  );
}

function getExternalReadiness(status: ExternalProviderStatus): GenerationReadinessResponse {
  const { usability } = status;

  if (usability.ok) {
    return ready(status);
  }

  return blocked(
    status,
    {
      code: externalReadinessIssueCodes[usability.issue],
      message: describeProviderReadinessIssue(usability.issue),
    },
    null,
  );
}

export function resolveBuiltinVisionSupport(visionProjectorPath: string | null): VisionSupport {
  return visionProjectorPath ? 'supported' : 'unsupported';
}

async function findVisionSupport(
  status: ActiveProviderStatus,
  { runtime, visionProbe }: GenerationReadinessDependencies,
): Promise<VisionSupport> {
  if (status.mode === 'builtin') {
    const runtimeEndpoint = await runtime.getRunningRuntimeEndpoint();

    return resolveBuiltinVisionSupport(runtimeEndpoint?.visionProjectorPath ?? null);
  }

  if (!status.usability.ok) {
    return 'unknown';
  }

  const { apiKey, apiKind, baseUrl, model } = status.usability.endpoint;

  return visionProbe.getVisionSupport({ apiKey, apiKind, baseUrl, model });
}

export async function getGenerationReadiness(
  dependencies: GenerationReadinessDependencies,
): Promise<GenerationReadinessResponse> {
  const status = await dependencies.providers.getActiveProviderStatus();
  const readiness =
    status.mode === 'builtin' ? await getBuiltinReadiness(status, dependencies.runtime) : getExternalReadiness(status);

  if (readiness.status !== 'ready') {
    return readiness;
  }

  try {
    return { ...readiness, visionSupport: await findVisionSupport(status, dependencies) };
  } catch {
    return readiness;
  }
}
