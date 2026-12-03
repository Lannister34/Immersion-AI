import { LIBRARY_PROMPT_NAME_MAX_LENGTH } from '@immersion/contracts/prompt-library';

const COPY_SUFFIX = ' (копия)';

export function libraryPromptCopyName(name: string): string {
  const room = LIBRARY_PROMPT_NAME_MAX_LENGTH - COPY_SUFFIX.length;
  let base = '';
  for (const character of name.trim()) {
    if (base.length + character.length > room) break;
    base += character;
  }
  return `${base}${COPY_SUFFIX}`;
}
