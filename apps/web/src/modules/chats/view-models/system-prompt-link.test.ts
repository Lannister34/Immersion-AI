import type { ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import {
  deriveLibraryLinkStatus,
  isEditedInChat,
  type LibrarySourceState,
  libraryPromptNameFromId,
  systemPromptMode,
  wouldLoseChatText,
} from './system-prompt-link';

const ORIGIN: ChatSystemPromptOriginDto = {
  baselineRevision: '1111111111111111',
  baselineText: 'Версия из библиотеки.',
  promptId: 'Ведущий.json',
};

function found(text: string, revision: string, builtIn = false): LibrarySourceState {
  return { kind: 'found', prompt: { builtIn, revision, text } };
}

const UNCHANGED = found(ORIGIN.baselineText, ORIGIN.baselineRevision);
const NEWER = found('Новая версия в библиотеке.', '2222222222222222');

describe('systemPromptMode', () => {
  it('tells the constructor, a hand-written prompt and a library copy apart', () => {
    expect(systemPromptMode({ systemPrompt: '  ', systemPromptOrigin: null })).toBe('constructor');
    expect(systemPromptMode({ systemPrompt: 'Свой текст', systemPromptOrigin: null })).toBe('manual');
    expect(systemPromptMode({ systemPrompt: '', systemPromptOrigin: ORIGIN })).toBe('library');
  });
});

describe('wouldLoseChatText', () => {
  it('protects a hand-written prompt and an edited copy, not an untouched copy or the constructor', () => {
    expect(wouldLoseChatText({ systemPrompt: '', systemPromptOrigin: null })).toBe(false);
    expect(wouldLoseChatText({ systemPrompt: 'Свой текст', systemPromptOrigin: null })).toBe(true);
    expect(wouldLoseChatText({ systemPrompt: ORIGIN.baselineText, systemPromptOrigin: ORIGIN })).toBe(false);
    expect(wouldLoseChatText({ systemPrompt: 'Правка', systemPromptOrigin: ORIGIN })).toBe(true);
    expect(isEditedInChat({ systemPrompt: '', systemPromptOrigin: ORIGIN })).toBe(true);
  });
});

describe('deriveLibraryLinkStatus', () => {
  it('reports an untouched copy of an unchanged prompt as in sync', () => {
    expect(deriveLibraryLinkStatus(ORIGIN, ORIGIN.baselineText, UNCHANGED)).toEqual({ kind: 'in-sync' });
  });

  it('offers to save a copy edited in the chat back to its source', () => {
    expect(deriveLibraryLinkStatus(ORIGIN, 'Правка в чате.', UNCHANGED)).toEqual({
      canSaveToSource: true,
      kind: 'edited',
    });
  });

  it('offers an update when only the library changed', () => {
    expect(deriveLibraryLinkStatus(ORIGIN, ORIGIN.baselineText, NEWER)).toEqual({ kind: 'library-changed' });
  });

  it('reports a conflict when both the chat and the library changed', () => {
    expect(deriveLibraryLinkStatus(ORIGIN, 'Правка в чате.', NEWER)).toEqual({
      canSaveToSource: true,
      kind: 'diverged',
    });
  });

  it('treats the chat as in sync when its text already equals the library text', () => {
    expect(deriveLibraryLinkStatus(ORIGIN, NEWER.kind === 'found' ? NEWER.prompt.text : '', NEWER)).toEqual({
      kind: 'in-sync',
    });
  });

  it('never offers to save over a built-in prompt', () => {
    const builtIn = found(ORIGIN.baselineText, ORIGIN.baselineRevision, true);
    const newerBuiltIn = found('Встроенный, новая версия.', '3333333333333333', true);

    expect(deriveLibraryLinkStatus(ORIGIN, 'Правка', builtIn)).toEqual({ canSaveToSource: false, kind: 'edited' });
    expect(deriveLibraryLinkStatus(ORIGIN, 'Правка', newerBuiltIn)).toEqual({
      canSaveToSource: false,
      kind: 'diverged',
    });
  });

  it('keeps the link inert once the source is deleted, remembering whether the chat edited its copy', () => {
    expect(deriveLibraryLinkStatus(ORIGIN, ORIGIN.baselineText, { kind: 'missing' })).toEqual({
      edited: false,
      kind: 'source-deleted',
    });
    expect(deriveLibraryLinkStatus(ORIGIN, 'Правка', { kind: 'missing' })).toEqual({
      edited: true,
      kind: 'source-deleted',
    });
  });

  it('waits while the source loads and says so when it cannot be read', () => {
    expect(deriveLibraryLinkStatus(ORIGIN, 'Правка', { kind: 'loading' })).toEqual({ kind: 'checking' });
    expect(deriveLibraryLinkStatus(ORIGIN, 'Правка', { kind: 'unavailable' })).toEqual({
      edited: true,
      kind: 'unavailable',
    });
  });
});

describe('libraryPromptNameFromId', () => {
  it('names a source the chat can no longer read after its file', () => {
    expect(libraryPromptNameFromId('Ведущий.json')).toBe('Ведущий');
    expect(libraryPromptNameFromId('builtin-game-master-by-image')).toBe('builtin-game-master-by-image');
  });
});
