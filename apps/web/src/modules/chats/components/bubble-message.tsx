import type { ChatMessageDto, ChatMessageRole } from '@immersion/contracts/chats';
import type { MessageFormatting } from '@immersion/contracts/settings';
import { useState } from 'react';
import { avatarInitial } from '../../../shared/lib/avatar';
import { Avatar } from '../../../shared/ui/avatar';
import { MessageActionBar } from './message-action-bar';
import { MessageEditor } from './message-editor';
import { MessageView } from './message-view';

export interface BubbleMessageProps {
  branchTitleDefault: string;
  canChangeMessages: boolean;
  canRegenerate: boolean;
  characterAvatarUrl: string | null;
  formatting: MessageFormatting;
  hasSubmittedEdit: boolean;
  isEditing: boolean;
  message: ChatMessageDto;
  onBranch: (title?: string) => Promise<void>;
  onDelete: () => Promise<void>;
  onEndEdit: () => void;
  onRegenerate: () => Promise<void>;
  onSave: (content: string) => Promise<void>;
  onStartEdit: () => void;
  showReasoning: boolean;
  time: string;
  who: string;
}

interface SpeakerLook {
  bubbleClassName: string;
  rowClassName: string;
}

const SPEAKER_LOOKS: Record<Exclude<ChatMessageRole, 'system'>, SpeakerLook> = {
  assistant: {
    bubbleClassName: 'bubble',
    rowClassName: 'bubble-row',
  },
  user: {
    bubbleClassName: 'bubble bubble--user',
    rowClassName: 'bubble-row bubble-row--user',
  },
};

export function BubbleMessage({
  branchTitleDefault,
  canChangeMessages,
  canRegenerate,
  characterAvatarUrl,
  formatting,
  hasSubmittedEdit,
  isEditing,
  message,
  onBranch,
  onDelete,
  onEndEdit,
  onRegenerate,
  onSave,
  onStartEdit,
  showReasoning,
  time,
  who,
}: BubbleMessageProps) {
  const [draft, setDraft] = useState(message.content);
  const [branchTitle, setBranchTitle] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (message.role === 'system') {
    return <div className="bubble--system bubble">{message.content}</div>;
  }

  const look = SPEAKER_LOOKS[message.role];
  const isActionsPinned = isEditing || branchTitle !== null;

  const handleStartEdit = () => {
    setDraft(message.content);
    setActionError(null);
    onStartEdit();
  };

  return (
    <div className={look.rowClassName} data-actions={isActionsPinned ? 'pinned' : 'auto'}>
      {message.role === 'user' ? (
        <div className="avatar avatar--36 avatar--user">{avatarInitial(who)}</div>
      ) : (
        <Avatar name={who} size={36} url={characterAvatarUrl} />
      )}
      <div className={isEditing ? 'bubble-row__body bubble-row__body--editing' : 'bubble-row__body'}>
        <div className="muted row gap-8 bubble-row__heading">
          <strong className="bubble-row__speaker">{who}</strong>
          <span className="mono">{time}</span>
        </div>
        {isEditing ? (
          <MessageEditor
            bubbleClassName={look.bubbleClassName}
            draft={draft}
            hasSubmitted={hasSubmittedEdit}
            onDraftChange={setDraft}
            onEndEdit={onEndEdit}
            onError={setActionError}
            onSave={onSave}
            savedContent={message.content}
          />
        ) : (
          <>
            <MessageView
              bubbleClassName={look.bubbleClassName}
              formatting={formatting}
              message={message}
              showReasoning={showReasoning}
            />
            <MessageActionBar
              branchTitle={branchTitle}
              branchTitleDefault={branchTitleDefault}
              canChangeMessages={canChangeMessages}
              canRegenerate={canRegenerate}
              content={message.content}
              onBranch={onBranch}
              onBranchTitleChange={setBranchTitle}
              onDelete={onDelete}
              onError={setActionError}
              onRegenerate={onRegenerate}
              onStartEdit={handleStartEdit}
            />
          </>
        )}
        {actionError ? <div className="error-line error-line--small bubble-row__error">{actionError}</div> : null}
      </div>
    </div>
  );
}
