import type { ChatMessageDto } from '@immersion/contracts/chats';
import type { MessageFormatting } from '@immersion/contracts/settings';
import { memo, useState } from 'react';
import { apiClient } from '../../../shared/api/app-api-client';
import { renderMessageContent } from '../view-models/message-content';
import { AttachmentViewer } from './attachment-viewer';
import { CutOffReplyMark } from './cut-off-reply-mark';
import { ReasoningBlock } from './reasoning-block';

export interface MessageViewProps {
  bubbleClassName: string;
  formatting: MessageFormatting;
  message: ChatMessageDto;
  showReasoning: boolean;
}

export const MessageView = memo(function MessageView({
  bubbleClassName,
  formatting,
  message,
  showReasoning,
}: MessageViewProps) {
  const [viewedAttachmentUrl, setViewedAttachmentUrl] = useState<string | null>(null);

  return (
    <>
      {showReasoning && message.reasoning ? <ReasoningBlock text={message.reasoning} /> : null}
      <div className={bubbleClassName}>
        {message.attachments.length > 0 ? (
          <div className="bubble__images">
            {message.attachments.map((attachment) => (
              <button
                aria-label="Открыть вложение"
                className="bubble__image-button"
                key={attachment.id}
                onClick={() => setViewedAttachmentUrl(apiClient.url(attachment.url))}
                type="button"
              >
                <img alt="Вложение сообщения" className="bubble__image" src={apiClient.url(attachment.url)} />
              </button>
            ))}
          </div>
        ) : null}
        {renderMessageContent(message.content, formatting)}
      </div>
      {message.stoppedAtTokenLimit && message.role === 'assistant' ? <CutOffReplyMark /> : null}
      {viewedAttachmentUrl ? (
        <AttachmentViewer onClose={() => setViewedAttachmentUrl(null)} url={viewedAttachmentUrl} />
      ) : null}
    </>
  );
});
