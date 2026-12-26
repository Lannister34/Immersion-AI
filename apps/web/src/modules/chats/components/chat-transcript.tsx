import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { MessageFormatting } from '@immersion/contracts/settings';
import { memo } from 'react';

import { useStickToBottom } from '../../../shared/hooks/use-stick-to-bottom';
import type { StreamedReplySource } from '../../generation';
import type { ChatMessageHandlers } from '../mutations/use-chat-message-changes';
import type { RequestTranscriptReply } from '../mutations/use-transcript-reply-request';
import { formatMessageTime } from '../view-models/message-time';
import { BubbleMessage } from './bubble-message';
import { EmptyTranscript } from './empty-transcript';
import { StreamingReply } from './streaming-reply';

export interface ChatTranscriptProps {
  activeJobId: string | undefined;
  activeJobStartedAt: string | null;
  canChangeMessages: boolean;
  characterDisplay: string;
  editingMessageIndex: number | null;
  firstMessageError: string | null;
  formatting: MessageFormatting;
  handlers: ChatMessageHandlers;
  hasSubmittedEdit: boolean;
  isGeneratingFirstMessage: boolean;
  isGenerationBlocked: boolean;
  isStreamLost: boolean;
  onGenerateFirstMessage: () => void;
  onRequestReply: RequestTranscriptReply;
  regenerableMessageIndex: number | null;
  session: ChatSessionDto;
  showReasoning: boolean;
  streamedReply: StreamedReplySource;
}

const BOTTOM_THRESHOLD_PX = 80;

function suggestBranchTitle(chatTitle: string): string {
  const baseTitle = chatTitle.trim();
  return baseTitle.endsWith(' (ветка)') ? baseTitle : `${baseTitle || 'Новая ветка'} (ветка)`;
}

export const ChatTranscript = memo(function ChatTranscript({
  activeJobId,
  activeJobStartedAt,
  canChangeMessages,
  characterDisplay,
  editingMessageIndex,
  firstMessageError,
  formatting,
  handlers,
  hasSubmittedEdit,
  isGeneratingFirstMessage,
  isGenerationBlocked,
  isStreamLost,
  onGenerateFirstMessage,
  onRequestReply,
  regenerableMessageIndex,
  session,
  showReasoning,
  streamedReply,
}: ChatTranscriptProps) {
  const { containerRef, contentRef } = useStickToBottom(BOTTOM_THRESHOLD_PX);
  const { chat, messages, userName } = session;
  const branchTitleDefault = suggestBranchTitle(chat.title);

  return (
    <div className="chat-screen__transcript" ref={containerRef}>
      <div className="chat-screen__transcript-column" ref={contentRef}>
        {messages.length === 0 ? (
          <EmptyTranscript
            characterName={chat.characterName}
            errorMessage={firstMessageError}
            isGenerating={isGeneratingFirstMessage}
            isGenerationBlocked={isGenerationBlocked}
            isReplyStreaming={activeJobId !== undefined}
            onGenerateFirstMessage={onGenerateFirstMessage}
            scenarioName={chat.scenarioName}
          />
        ) : (
          messages.map((message, index) => {
            const messageIndex = index + 1;
            return (
              <BubbleMessage
                branchTitleDefault={branchTitleDefault}
                canChangeMessages={canChangeMessages}
                canRegenerate={messageIndex === regenerableMessageIndex}
                characterAvatarUrl={chat.characterAvatarUrl}
                formatting={formatting}
                hasSubmittedEdit={hasSubmittedEdit}
                isEditing={messageIndex === editingMessageIndex}
                key={message.id}
                message={message}
                onBranch={(title) => handlers.branch(messageIndex, title)}
                onDelete={() => handlers.deleteMessage(messageIndex)}
                onEndEdit={handlers.endEdit}
                onRegenerate={() => onRequestReply('regenerate')}
                onSave={(content) => handlers.saveEdit(messageIndex, content)}
                onStartEdit={() => handlers.startEdit(messageIndex, message.content)}
                showReasoning={showReasoning}
                time={formatMessageTime(message.createdAt)}
                who={message.role === 'user' ? userName : characterDisplay}
              />
            );
          })
        )}
        {activeJobId !== undefined ? (
          <StreamingReply
            avatarUrl={chat.characterAvatarUrl}
            formatting={formatting}
            isStreamLost={isStreamLost}
            jobId={activeJobId}
            showReasoning={showReasoning}
            source={streamedReply}
            startedAt={activeJobStartedAt}
            who={characterDisplay}
          />
        ) : null}
      </div>
    </div>
  );
});
