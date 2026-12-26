import type { ChatMessageDto } from '@immersion/contracts/chats';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { type CSSProperties, useState } from 'react';

import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { useMediaQuery } from '../../../shared/hooks/use-media-query';
import { NARROW_VIEWPORT_QUERY } from '../../../shared/lib/media-queries';
import { Topbar } from '../../../shared/ui/topbar';
import {
  chatReplyPromptPreviewQueryOptions,
  useChatReplyGeneration,
  useGenerateFirstMessage,
  useGenerationReadiness,
} from '../../generation';
import { settingsOverviewQueryOptions } from '../../settings';
import { ChatComposerSection } from '../components/chat-composer-section';
import { ChatHeader } from '../components/chat-header';
import { ChatPhoneHeading } from '../components/chat-phone-heading';
import { ChatSessionActions } from '../components/chat-session-actions';
import { ChatSessionNotice } from '../components/chat-session-notice';
import { ChatTranscript } from '../components/chat-transcript';
import { RightPanel } from '../components/right-panel';
import { useNarrowChatSheet } from '../components/use-narrow-chat-sheet';
import { useChatDraftSelection } from '../drafts/use-chat-draft-selection';
import { useChatMessageChanges } from '../mutations/use-chat-message-changes';
import { useChatTitle } from '../mutations/use-chat-title';
import { useDeleteChat } from '../mutations/use-delete-chat';
import { usePendingContextApply } from '../mutations/use-pending-context-apply';
import { useTranscriptReplyRequest } from '../mutations/use-transcript-reply-request';
import { useWorldNotesEditor } from '../mutations/use-world-notes-editor';
import { chatSessionQueryOptions } from '../queries/chat-session-query';
import { useChatPanelStore } from '../store/chat-panel-store';
import { toContextStats } from '../view-models/context-stats';
import { DISABLED_WORLD_NOTES } from '../view-models/disabled-world-notes';
import { deriveMessageActions } from '../view-models/message-actions';
import { DEFAULT_MESSAGE_FORMATTING } from '../view-models/message-content';
import { hasSubmittedContent } from '../view-models/message-edit-target';

export interface ChatSessionScreenProps {
  chatId: string;
}

const NO_MESSAGES: ChatMessageDto[] = [];

export function ChatSessionScreen({ chatId }: ChatSessionScreenProps) {
  const navigate = useNavigate();
  const isNarrowViewport = useMediaQuery(NARROW_VIEWPORT_QUERY);
  const panel = useChatPanelStore();
  useNarrowChatSheet({ close: panel.close, isNarrowViewport, isOpen: panel.isOpen });

  const chatSessionQuery = useQuery(chatSessionQueryOptions(chatId));
  const settingsOverviewQuery = useQuery(settingsOverviewQueryOptions());
  const promptPreviewQuery = useQuery(chatReplyPromptPreviewQueryOptions(chatId));
  const { availability, vision } = useGenerationReadiness();

  const [attachmentsNotice, setAttachmentsNotice] = useState<string | null>(null);
  const [isEditingPhoneTitle, setIsEditingPhoneTitle] = useState(false);
  const chatTitle = useChatTitle(chatId);
  const messageChanges = useChatMessageChanges(chatId);
  const chatDeletion = useDeleteChat(chatId, {
    onSuccess: async () => {
      await navigate({ to: '/chat' });
    },
  });
  const firstMessage = useGenerateFirstMessage(chatId);
  const generation = useChatReplyGeneration(chatId);
  const requestTranscriptReply = useTranscriptReplyRequest(chatId, generation.request);
  const isSendingDraft = useChatDraftSelection(chatId, (draft) => draft.isSending);
  const pendingContextApply = usePendingContextApply(
    promptPreviewQuery.data?.diagnostics.contextWindow,
    chatSessionQuery.data?.generationSettings,
  );
  const worldNotesEditor = useWorldNotesEditor(
    chatId,
    chatSessionQuery.data?.worldNotes ?? DISABLED_WORLD_NOTES,
    chatSessionQuery.data?.messages ?? NO_MESSAGES,
  );

  if (chatSessionQuery.isLoading) {
    return <ChatSessionNotice crumb="Загрузка…" text="Получаем сохранённую сессию из backend." title="Загрузка чата" />;
  }

  if (chatSessionQuery.isError || !chatSessionQuery.data) {
    return (
      <ChatSessionNotice
        crumb="Чат не найден"
        text="Чат не найден или backend не смог прочитать его файл."
        title="Не удалось открыть чат"
      />
    );
  }

  const session = chatSessionQuery.data;
  const { chat } = session;
  const messageCount = session.messages.length;
  const characterDisplay = chat.characterName ?? 'Свободный чат';
  const { activeJob } = generation;
  const isStreaming = activeJob !== undefined;
  const isReplyStarting = generation.isPending || isSendingDraft;
  const messageActions = deriveMessageActions({
    blockReason: availability.blockReason,
    editing: messageChanges.editing,
    hasActiveJob: isStreaming,
    isGeneratingFirstMessage: firstMessage.isPending,
    isMutatingMessages: messageChanges.isPending,
    isReplyStarting,
    messages: session.messages,
  });
  const canGenerateTitle = !isStreaming && !availability.isBlocked && messageCount > 0;
  const profile = settingsOverviewQuery.data?.profile;
  const promptPreview = promptPreviewQuery.data;
  const stats = toContextStats(promptPreview);
  const isPanelDocked = panel.isOpen && !isNarrowViewport;

  return (
    <div
      className={isPanelDocked ? 'chat-screen chat-screen--docked' : 'chat-screen'}
      style={isPanelDocked ? ({ '--chat-panel-width': `${panel.width}px` } as CSSProperties) : undefined}
    >
      <main className="main">
        <Topbar
          actions={
            <ChatSessionActions
              chatId={chatId}
              deletion={chatDeletion}
              isNarrowViewport={isNarrowViewport}
              onRename={() => setIsEditingPhoneTitle(true)}
              stats={stats}
            />
          }
          crumbs={[
            { label: 'Чаты', to: '/chat' },
            { label: characterDisplay, strong: true },
          ]}
          heading={
            isNarrowViewport ? (
              <ChatPhoneHeading
                canGenerateTitle={canGenerateTitle}
                characterDisplay={characterDisplay}
                chat={chat}
                chatTitle={chatTitle}
                isEditing={isEditingPhoneTitle}
                messageCount={messageCount}
                onCloseEditor={() => setIsEditingPhoneTitle(false)}
                stats={stats}
              />
            ) : undefined
          }
        />
        <ChatComposerSection
          attachmentsNotice={attachmentsNotice}
          blockReason={availability.blockReason}
          canAnswer={messageActions.canAnswer}
          canContinue={messageActions.canContinue}
          chatId={chatId}
          generation={generation}
          isEditingMessage={messageChanges.editing !== null}
          isEditStale={messageActions.isEditStale}
          isGeneratingFirstMessage={firstMessage.isPending}
          isNarrowViewport={isNarrowViewport}
          isReplyStarting={isReplyStarting}
          onAttachmentsNotice={setAttachmentsNotice}
          onCloseStaleEdit={messageChanges.handlers.endEdit}
          onRequestReply={requestTranscriptReply}
          vision={vision}
        >
          {isNarrowViewport ? null : (
            <ChatHeader
              avatarUrl={chat.characterAvatarUrl}
              canGenerateTitle={canGenerateTitle}
              characterName={characterDisplay}
              errorMessage={chatTitle.errorMessage}
              isGeneratingTitle={chatTitle.isGenerating}
              isRenaming={chatTitle.isRenaming}
              messageCount={messageCount}
              onGenerateTitle={chatTitle.generate}
              onRename={chatTitle.rename}
              stats={stats}
              title={chat.title}
              updatedAt={chat.updatedAt}
            />
          )}
          <ChatTranscript
            activeJobId={activeJob?.id}
            activeJobStartedAt={activeJob?.startedAt ?? activeJob?.createdAt ?? null}
            canChangeMessages={messageActions.canChangeMessages}
            characterDisplay={characterDisplay}
            editingMessageIndex={messageActions.editingMessageIndex}
            firstMessageError={
              firstMessage.error
                ? getApiErrorMessage(firstMessage.error, 'Не удалось сгенерировать первое сообщение.')
                : null
            }
            formatting={profile?.messageFormatting ?? DEFAULT_MESSAGE_FORMATTING}
            handlers={messageChanges.handlers}
            hasSubmittedEdit={hasSubmittedContent(messageChanges.editing)}
            isGeneratingFirstMessage={firstMessage.isPending}
            isGenerationBlocked={availability.isBlocked}
            isStreamLost={generation.isStreamLost}
            onGenerateFirstMessage={firstMessage.mutate}
            onRequestReply={requestTranscriptReply}
            regenerableMessageIndex={messageActions.regenerableMessageIndex}
            session={session}
            showReasoning={profile?.thinkingEnabled ?? true}
            streamedReply={generation.streamedReply}
          />
        </ChatComposerSection>
      </main>
      {panel.isOpen ? (
        <RightPanel
          assembledPrompt={promptPreview?.diagnostics.systemPromptText ?? undefined}
          characterAvatarUrl={chat.characterAvatarUrl}
          characterId={chat.characterId}
          characterName={chat.characterName}
          chatId={chatId}
          effectiveSampling={promptPreview?.effectiveSettings.sampling}
          generationSettings={session.generationSettings}
          ignoredPresetId={promptPreview?.effectiveSettings.ignoredChatSamplerPresetId ?? null}
          lorebookIds={chat.lorebookIds}
          modelBindingPresetId={promptPreview?.effectiveSettings.modelBindingPresetId ?? null}
          onClose={panel.close}
          onTabChange={panel.setTab}
          pendingContext={
            pendingContextApply && {
              ...pendingContextApply,
              isGenerating: isStreaming,
              isPreviewFetching: promptPreviewQuery.isFetching,
            }
          }
          scenarioName={chat.scenarioName}
          settingsOverview={settingsOverviewQuery.data}
          tab={panel.tab}
          worldNotes={worldNotesEditor}
        />
      ) : null}
    </div>
  );
}
