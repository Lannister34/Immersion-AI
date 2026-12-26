import type { FormEvent, KeyboardEvent, ReactNode } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { useMediaQuery } from '../../../shared/hooks/use-media-query';
import { TOUCH_ONLY_QUERY } from '../../../shared/lib/media-queries';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import type { ChatReplyGeneration, VisionSupportViewModel } from '../../generation';
import { SEND_FAILED_MESSAGE, useChatDraft } from '../mutations/use-chat-draft';
import type { RequestTranscriptReply } from '../mutations/use-transcript-reply-request';
import { useDraftContextStats } from '../queries/use-draft-context-stats';
import { useChatPanelStore } from '../store/chat-panel-store';
import { deriveComposerActions } from '../view-models/composer-actions';
import { isSendKeystroke } from '../view-models/composer-keystroke';
import { Composer } from './composer';
import { ImageDropZone } from './image-drop-zone';

export interface ChatComposerSectionProps {
  attachmentsNotice: string | null;
  blockReason: string | undefined;
  canAnswer: boolean;
  canContinue: boolean;
  chatId: string;
  children: ReactNode;
  generation: Omit<ChatReplyGeneration, 'streamedReply'>;
  isEditStale: boolean;
  isEditingMessage: boolean;
  isGeneratingFirstMessage: boolean;
  isNarrowViewport: boolean;
  isReplyStarting: boolean;
  onAttachmentsNotice: (notice: string | null) => void;
  onCloseStaleEdit: () => void;
  onRequestReply: RequestTranscriptReply;
  vision: VisionSupportViewModel;
}

export function ChatComposerSection({
  attachmentsNotice,
  blockReason,
  canAnswer,
  canContinue,
  chatId,
  children,
  generation,
  isEditStale,
  isEditingMessage,
  isGeneratingFirstMessage,
  isNarrowViewport,
  isReplyStarting,
  onAttachmentsNotice,
  onCloseStaleEdit,
  onRequestReply,
  vision,
}: ChatComposerSectionProps) {
  const draft = useChatDraft(chatId);
  const draftStats = useDraftContextStats(chatId);
  const isTouchOnly = useMediaQuery(TOUCH_ONLY_QUERY);
  const openPanelTab = useChatPanelStore((state) => state.open);

  const isStreaming = generation.activeJob !== undefined;
  const isUploadingAttachment = draft.uploadingCount > 0;
  const { canAttachImages, canSend, sendRefusal } = deriveComposerActions({
    attachmentCount: draft.attachments.length,
    blockReason,
    hasActiveJob: isStreaming,
    isEditingMessage,
    isGeneratingFirstMessage,
    isReplyStarting,
    isSendingMessage: draft.isSending || generation.isSendingMessage,
    isUploadingAttachment,
    modelAcceptsImages: vision.allowsImages,
    text: draft.text,
  });
  const attachmentsUnavailableReason = vision.allowsImages ? 'Дождитесь отправки сообщения.' : vision.hint;
  const jobErrorMessage = generation.latestJob?.status === 'failed' ? generation.latestJob.error?.message : undefined;
  const generationErrorMessage = generation.error
    ? getApiErrorMessage(generation.error, SEND_FAILED_MESSAGE)
    : (draft.sendError ?? jobErrorMessage);

  const attachFiles = (files: readonly File[]) => {
    onAttachmentsNotice(null);
    draft.attach(files);
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    onAttachmentsNotice(null);
    await draft.send((message, attachments) => generation.request({ attachments, kind: 'reply', message }));
  };

  const sendOnEnter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isSendKeystroke(event, isTouchOnly)) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <ImageDropZone
      canAttachImages={canAttachImages}
      className="chat-screen__session"
      onAttachFiles={attachFiles}
      onNotice={onAttachmentsNotice}
      unavailableReason={attachmentsUnavailableReason}
    >
      {children}
      <div className="chat-screen__dock">
        <div className="chat-screen__dock-column">
          {generationErrorMessage ? <ErrorBanner tone="soft">{generationErrorMessage}</ErrorBanner> : null}
          {isEditStale ? (
            <div className="card row gap-8 chat-screen__stale-edit" role="alert">
              <span className="muted chat-screen__stale-edit-text">Сообщение изменилось, правка не сохранена</span>
              <button className="btn btn--xs btn--ghost-bordered" onClick={onCloseStaleEdit} type="button">
                Закрыть
              </button>
            </div>
          ) : null}
          <Composer
            attachments={draft.attachments}
            attachmentsError={draft.attachmentsError}
            attachmentsHint={vision.hint}
            attachmentsNotice={attachmentsNotice}
            attachmentsUnavailableReason={attachmentsUnavailableReason}
            autoGrow={isNarrowViewport}
            blockReason={blockReason}
            canAnswer={canAnswer}
            canAttachImages={canAttachImages}
            canContinue={canContinue}
            canSend={canSend}
            draftStats={draftStats}
            isStreaming={isStreaming}
            isUploadingAttachment={isUploadingAttachment}
            onAnswer={() => void onRequestReply('answer')}
            onAttachFiles={attachFiles}
            onAttachmentsNotice={onAttachmentsNotice}
            onCancel={generation.cancel}
            onChange={(event) => draft.setText(event.currentTarget.value)}
            onContinue={() => void onRequestReply('continue')}
            onKeyDown={sendOnEnter}
            onOpenContext={() => openPanelTab('context')}
            onOpenSettings={() => openPanelTab('model')}
            onRemoveAttachment={draft.remove}
            onSubmit={submit}
            sendRefusal={sendRefusal}
            value={draft.text}
          />
        </div>
      </div>
    </ImageDropZone>
  );
}
