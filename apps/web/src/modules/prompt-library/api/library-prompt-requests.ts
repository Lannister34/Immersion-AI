import {
  type CreateLibraryPromptCommand,
  CreateLibraryPromptCommandSchema,
  type LibraryPromptDetailResponse,
  LibraryPromptDetailResponseSchema,
  type LibraryPromptListResponse,
  LibraryPromptListResponseSchema,
  type UpdateLibraryPromptCommand,
  UpdateLibraryPromptCommandSchema,
} from '@immersion/contracts/prompt-library';

import type { ApiRequestOptions } from '../../../shared/api/api-client';
import { apiClient } from '../../../shared/api/app-api-client';

const LIBRARY_PROMPTS_PATH = '/api/prompt-library';

function libraryPromptPath(promptId: string): string {
  return `${LIBRARY_PROMPTS_PATH}/${encodeURIComponent(promptId)}`;
}

export function listLibraryPrompts(options?: ApiRequestOptions): Promise<LibraryPromptListResponse> {
  return apiClient.get(LIBRARY_PROMPTS_PATH, LibraryPromptListResponseSchema, options);
}

export function getLibraryPrompt(promptId: string, options?: ApiRequestOptions): Promise<LibraryPromptDetailResponse> {
  return apiClient.get(libraryPromptPath(promptId), LibraryPromptDetailResponseSchema, options);
}

export function createLibraryPrompt(
  command: CreateLibraryPromptCommand,
  options?: ApiRequestOptions,
): Promise<LibraryPromptDetailResponse> {
  return apiClient.post(
    LIBRARY_PROMPTS_PATH,
    command,
    CreateLibraryPromptCommandSchema,
    LibraryPromptDetailResponseSchema,
    options,
  );
}

export function updateLibraryPrompt(
  promptId: string,
  command: UpdateLibraryPromptCommand,
  options?: ApiRequestOptions,
): Promise<LibraryPromptDetailResponse> {
  return apiClient.put(
    libraryPromptPath(promptId),
    command,
    UpdateLibraryPromptCommandSchema,
    LibraryPromptDetailResponseSchema,
    options,
  );
}

export async function overwriteLibraryPrompt(
  promptId: string,
  fields: Omit<UpdateLibraryPromptCommand, 'expectedRevision'>,
  options?: ApiRequestOptions,
): Promise<LibraryPromptDetailResponse> {
  const { prompt } = await getLibraryPrompt(promptId, options);
  return updateLibraryPrompt(promptId, { ...fields, expectedRevision: prompt.revision }, options);
}

export function deleteLibraryPrompt(promptId: string, options?: ApiRequestOptions): Promise<void> {
  return apiClient.deleteWithoutContent(libraryPromptPath(promptId), options);
}
