import {
  type PickRuntimeDirectoryCommand,
  PickRuntimeDirectoryCommandSchema,
  type PickRuntimeDirectoryResponse,
  PickRuntimeDirectoryResponseSchema,
} from '@immersion/contracts/runtime';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';
import { DIRECTORY_PICK_REQUEST_TIMEOUT_MS } from '../../../shared/api/request-timeouts';

export function pickRuntimeDirectory(
  command: PickRuntimeDirectoryCommand,
  options?: ApiRequestOptions,
): Promise<PickRuntimeDirectoryResponse> {
  return apiClient.post(
    '/api/runtime/pick-directory',
    command,
    PickRuntimeDirectoryCommandSchema,
    PickRuntimeDirectoryResponseSchema,
    { timeoutMs: DIRECTORY_PICK_REQUEST_TIMEOUT_MS, ...options },
  );
}
