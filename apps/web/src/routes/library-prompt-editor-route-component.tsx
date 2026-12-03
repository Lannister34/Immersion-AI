import { getRouteApi } from '@tanstack/react-router';

import { useLibraryPromptChatStarter } from '../modules/chats';
import { LibraryPromptEditorScreen } from '../modules/prompt-library';

const libraryPromptEditorRouteApi = getRouteApi('/prompts/$promptId');

export function LibraryPromptEditorRouteComponent() {
  const { promptId } = libraryPromptEditorRouteApi.useParams();
  const chatStarter = useLibraryPromptChatStarter();
  return <LibraryPromptEditorScreen chatStarter={chatStarter} key={promptId} promptId={promptId} />;
}
