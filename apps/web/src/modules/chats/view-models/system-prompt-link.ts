import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';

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
