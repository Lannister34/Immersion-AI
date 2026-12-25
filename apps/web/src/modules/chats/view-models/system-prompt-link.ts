import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';

export type SystemPromptMode = 'constructor' | 'library' | 'manual';

export interface SystemPromptDraft {
  systemPrompt: string;
  systemPromptOrigin: ChatSystemPromptOriginDto | null;
}

export interface LibrarySourcePrompt {
  builtIn: boolean;
  revision: string;
  text: string;
}

export type LibrarySourceState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'missing' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'found'; readonly prompt: LibrarySourcePrompt };

export type LibraryLinkStatus =
  | { readonly kind: 'checking' }
  | { readonly kind: 'unavailable'; readonly edited: boolean }
  | { readonly kind: 'in-sync' }
  | { readonly kind: 'edited'; readonly canSaveToSource: boolean }
  | { readonly kind: 'library-changed' }
  | { readonly kind: 'diverged'; readonly canSaveToSource: boolean }
  | { readonly kind: 'source-deleted'; readonly edited: boolean };

export function systemPromptOriginsEqual(
  left: ChatSystemPromptOriginDto | null,
  right: ChatSystemPromptOriginDto | null,
): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.promptId === right.promptId &&
    left.baselineRevision === right.baselineRevision &&
    left.baselineText === right.baselineText
  );
}

export function systemPromptDraftsEqual(left: SystemPromptDraft, right: SystemPromptDraft): boolean {
  return (
    left.systemPrompt === right.systemPrompt &&
    systemPromptOriginsEqual(left.systemPromptOrigin, right.systemPromptOrigin)
  );
}

export function systemPromptMode(draft: SystemPromptDraft): SystemPromptMode {
  if (draft.systemPromptOrigin !== null) return 'library';
  return draft.systemPrompt.trim().length > 0 ? 'manual' : 'constructor';
}

export function isEditedInChat(draft: SystemPromptDraft): boolean {
  const origin = draft.systemPromptOrigin;
  return origin !== null && draft.systemPrompt !== origin.baselineText;
}

export function wouldLoseChatText(draft: SystemPromptDraft): boolean {
  const mode = systemPromptMode(draft);
  return mode === 'manual' || (mode === 'library' && isEditedInChat(draft));
}

export function deriveLibraryLinkStatus(
  origin: ChatSystemPromptOriginDto,
  chatText: string,
  source: LibrarySourceState,
): LibraryLinkStatus {
  const edited = chatText !== origin.baselineText;

  switch (source.kind) {
    case 'loading':
      return { kind: 'checking' };
    case 'unavailable':
      return { edited, kind: 'unavailable' };
    case 'missing':
      return { edited, kind: 'source-deleted' };
    case 'found': {
      const { prompt } = source;
      if (chatText === prompt.text) return { kind: 'in-sync' };
      const libraryChanged = prompt.revision !== origin.baselineRevision;
      const canSaveToSource = !prompt.builtIn;
      if (edited && libraryChanged) return { canSaveToSource, kind: 'diverged' };
      if (edited) return { canSaveToSource, kind: 'edited' };
      if (libraryChanged) return { kind: 'library-changed' };
      return { kind: 'in-sync' };
    }
  }
}

export function libraryPromptNameFromId(promptId: string): string {
  return promptId.replace(/\.json$/i, '');
}
