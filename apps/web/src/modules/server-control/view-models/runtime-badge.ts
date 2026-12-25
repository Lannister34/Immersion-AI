import type { RuntimeOverviewResponse } from '@immersion/contracts/runtime';

import { toRuntimeLaunchFacts } from './runtime-launch-facts';
import {
  RUNTIME_LOAD_FAILED_LABEL,
  RUNTIME_LOADING_LABEL,
  RUNTIME_STATUS_VIEW,
  RUNTIME_WITHOUT_MODEL_LABEL,
} from './runtime-status';

export interface RuntimeBadge {
  detail?: string | undefined;
  dotClass: string;
  label: string;
}

interface RuntimeBadgeSource {
  overview: RuntimeOverviewResponse | undefined;
  overviewFailed: boolean;
}

export function toRuntimeBadge({ overview, overviewFailed }: RuntimeBadgeSource): RuntimeBadge {
  if (overviewFailed) {
    return {
      detail: 'API не отвечает',
      dotClass: RUNTIME_STATUS_VIEW.error.dotClass,
      label: RUNTIME_LOAD_FAILED_LABEL,
    };
  }

  if (!overview) {
    return { dotClass: RUNTIME_STATUS_VIEW.idle.dotClass, label: RUNTIME_LOADING_LABEL };
  }

  const { error, model, status } = overview.serverStatus;
  const { dotClass, label } = RUNTIME_STATUS_VIEW[status];

  switch (status) {
    case 'running':
      return {
        detail: `port ${toRuntimeLaunchFacts(overview).port}`,
        dotClass,
        label: model ?? RUNTIME_WITHOUT_MODEL_LABEL,
      };
    case 'error':
      return { detail: error ?? undefined, dotClass, label: `Runtime: ${label}` };
    default:
      return { dotClass, label: `Runtime ${label}` };
  }
}
