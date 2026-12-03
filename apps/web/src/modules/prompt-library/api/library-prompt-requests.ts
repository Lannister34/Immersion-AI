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

import { apiDeleteNoContent, apiGet, apiPost, apiPut } from '../../../shared/api/client';

const LIBRARY_PROMPTS_PATH = '/api/prompt-library';

function libraryPromptPath(promptId: string): string {
  return `${LIBRARY_PROMPTS_PATH}/${encodeURIComponent(promptId)}`;
}

export function listLibraryPrompts(): Promise<LibraryPromptListResponse> {
  return apiGet(LIBRARY_PROMPTS_PATH, LibraryPromptListResponseSchema);
}

export function getLibraryPrompt(promptId: string): Promise<LibraryPromptDetailResponse> {
  return apiGet(libraryPromptPath(promptId), LibraryPromptDetailResponseSchema);
}

export function createLibraryPrompt(command: CreateLibraryPromptCommand): Promise<LibraryPromptDetailResponse> {
  return apiPost(LIBRARY_PROMPTS_PATH, command, CreateLibraryPromptCommandSchema, LibraryPromptDetailResponseSchema);
}

export function updateLibraryPrompt(
  promptId: string,
  command: UpdateLibraryPromptCommand,
): Promise<LibraryPromptDetailResponse> {
  return apiPut(
    libraryPromptPath(promptId),
    command,
    UpdateLibraryPromptCommandSchema,
    LibraryPromptDetailResponseSchema,
  );
}

export async function overwriteLibraryPrompt(
  promptId: string,
  fields: Omit<UpdateLibraryPromptCommand, 'expectedRevision'>,
): Promise<LibraryPromptDetailResponse> {
  const { prompt } = await getLibraryPrompt(promptId);
  return updateLibraryPrompt(promptId, { ...fields, expectedRevision: prompt.revision });
}

export function deleteLibraryPrompt(promptId: string): Promise<void> {
  return apiDeleteNoContent(libraryPromptPath(promptId));
}
