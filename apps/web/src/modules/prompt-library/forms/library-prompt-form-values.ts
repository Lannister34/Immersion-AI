import type { LibraryPromptDetailDto } from '@immersion/contracts/prompt-library';

import type { LibraryPromptFormValues } from './library-prompt-form';

export function toLibraryPromptFormValues(detail: LibraryPromptDetailDto | null): LibraryPromptFormValues {
  return {
    keepWorldNotes: detail?.keepWorldNotes ?? false,
    name: detail?.name ?? '',
    text: detail?.text ?? '',
  };
}

export function showsLibraryPrompt(values: LibraryPromptFormValues, detail: LibraryPromptDetailDto): boolean {
  return (
    values.name.trim() === detail.name.trim() &&
    values.text === detail.text &&
    values.keepWorldNotes === detail.keepWorldNotes
  );
}
