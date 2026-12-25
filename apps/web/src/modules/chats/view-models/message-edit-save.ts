export type MessageEditSavePlan = { kind: 'ignore' } | { kind: 'close' } | { content: string; kind: 'save' };

interface MessageEditSaveInput {
  draft: string;
  hasSubmitted: boolean;
  isSaving: boolean;
  savedContent: string;
}

export function planMessageEditSave({
  draft,
  hasSubmitted,
  isSaving,
  savedContent,
}: MessageEditSaveInput): MessageEditSavePlan {
  if (isSaving) {
    return { kind: 'ignore' };
  }
  const content = draft.trim();
  if (!content) {
    return { kind: hasSubmitted ? 'ignore' : 'close' };
  }
  if (content === savedContent && !hasSubmitted) {
    return { kind: 'close' };
  }
  return { content, kind: 'save' };
}
