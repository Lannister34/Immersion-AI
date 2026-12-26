import { useEditorDraft } from '../../../shared/drafts/use-editor-draft';
import { LibraryPromptForm } from '../components/library-prompt-form';
import type { LibraryPromptDraft } from '../hooks/use-library-prompt-form';

export function LibraryPromptNewScreen() {
  const draft = useEditorDraft<LibraryPromptDraft>({ entityId: null, kind: 'library-prompt', savedVersion: null });

  return <LibraryPromptForm draft={draft} saved={null} />;
}
