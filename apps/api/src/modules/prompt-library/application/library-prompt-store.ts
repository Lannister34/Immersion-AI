import type { LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';

export interface LibraryPromptFields {
  keepWorldNotes: boolean;
  name: string;
  text: string;
}

export interface LibraryPromptUpdate {
  keepWorldNotes?: boolean;
  name?: string;
  text: string;
}

export interface LibraryPromptWriteGuard {
  assertWritable(current: LibraryPromptDetailDto): void;
}

export interface LibraryPromptStore {
  listLibraryPrompts(): Promise<LibraryPromptDetailDto[]>;
  readLibraryPrompt(id: string): Promise<LibraryPromptDetailDto | null>;
  createLibraryPrompt(fields: LibraryPromptFields, savedAt: string): Promise<LibraryPromptDetailDto>;
  updateLibraryPrompt(
    id: string,
    update: LibraryPromptUpdate,
    savedAt: string,
    guard: LibraryPromptWriteGuard,
  ): Promise<LibraryPromptDetailDto | null>;
  deleteLibraryPrompt(id: string): Promise<boolean>;
}
