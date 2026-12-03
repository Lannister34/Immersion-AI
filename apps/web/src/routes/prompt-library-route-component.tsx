import { useLibraryPromptChatStarter } from '../modules/chats';
import { PromptLibraryScreen } from '../modules/prompt-library';

export function PromptLibraryRouteComponent() {
  const chatStarter = useLibraryPromptChatStarter();
  return <PromptLibraryScreen chatStarter={chatStarter} />;
}
