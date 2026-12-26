import type { ChatSummaryDto } from '@immersion/contracts/chats';

import type { ChatTitle } from '../mutations/use-chat-title';
import { useDraftContextStats } from '../queries/use-draft-context-stats';
import type { ContextStats } from '../view-models/context-stats';
import { ChatPhoneTitle } from './chat-phone-title';
import { ChatTitleEditor } from './chat-title-editor';

export interface ChatPhoneHeadingProps {
  canGenerateTitle: boolean;
  characterDisplay: string;
  chat: ChatSummaryDto;
  chatTitle: ChatTitle;
  isEditing: boolean;
  messageCount: number;
  onCloseEditor: () => void;
  stats: ContextStats | undefined;
}

export function ChatPhoneHeading({
  canGenerateTitle,
  characterDisplay,
  chat,
  chatTitle,
  isEditing,
  messageCount,
  onCloseEditor,
  stats,
}: ChatPhoneHeadingProps) {
  const draftStats = useDraftContextStats(chat.id);

  return (
    <ChatPhoneTitle
      avatarUrl={chat.characterAvatarUrl}
      characterName={characterDisplay}
      draftStats={draftStats}
      editor={
        isEditing ? (
          <ChatTitleEditor
            canGenerateTitle={canGenerateTitle}
            isGeneratingTitle={chatTitle.isGenerating}
            isRenaming={chatTitle.isRenaming}
            onClose={onCloseEditor}
            onGenerateTitle={chatTitle.generate}
            onRename={chatTitle.rename}
            title={chat.title}
          />
        ) : null
      }
      errorMessage={chatTitle.errorMessage}
      messageCount={messageCount}
      stats={stats}
      title={chat.title}
    />
  );
}
