import type { ChatMessageDto } from '@immersion/contracts/chats';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  type FormEvent,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';

import { Topbar } from '../../../app/layout/topbar';
import { useUiShellStore } from '../../../app/store/ui-shell';
import { isApiProblem } from '../../../shared/api/api-error';
import { apiClient } from '../../../shared/api/app-api-client';
import { getApiErrorMessage } from '../../../shared/api/get-api-error-message';
import { NARROW_VIEWPORT_QUERY, TOUCH_ONLY_QUERY } from '../../../shared/lib/media-queries';
import { useDebouncedValue } from '../../../shared/lib/use-debounced-value';
import { useMediaQuery } from '../../../shared/lib/use-media-query';
import { ErrorBanner } from '../../../shared/ui/error-banner';
import { DownloadIcon, SparkleIcon, TrashIcon } from '../../../shared/ui/icons';
import {
  chatReplyPromptPreviewQueryOptions,
  describeVisionSupport,
  generationReadinessQueryOptions,
  toGenerationAvailabilityViewModel,
  useChatReplyGeneration,
  useGenerateChatTitle,
  useGenerateFirstMessage,
} from '../../generation';
import { settingsOverviewQueryOptions } from '../../settings';
import { useBranchChat } from '../mutations/use-branch-chat';
import { SEND_FAILED_MESSAGE, useChatDraft } from '../mutations/use-chat-draft';
import { useDeleteChat } from '../mutations/use-delete-chat';
import { useDeleteChatMessage } from '../mutations/use-delete-chat-message';
import { useUpdateChatMessage } from '../mutations/use-update-chat-message';
import { useUpdateChatTitle } from '../mutations/use-update-chat-title';
import { useWorldNotesEditor } from '../mutations/use-world-notes-editor';
import { chatSessionQueryOptions } from '../queries/chat-session-query';
import { deriveComposerActions } from '../view-models/composer-actions';
import { isSendKeystroke } from '../view-models/composer-keystroke';
import { toContextStats } from '../view-models/context-stats';
import { DISABLED_WORLD_NOTES } from '../view-models/disabled-world-notes';
import { deriveMessageActions } from '../view-models/message-actions';
import { DEFAULT_MESSAGE_FORMATTING } from '../view-models/message-content';
import type { MessageEditTarget } from '../view-models/message-edit-target';
import { toPendingRuntimeContext } from '../view-models/pending-runtime-context';
import { BubbleMessage } from './bubble-message';
import { ChatActionsMenu } from './chat-actions-menu';
import { ChatHeader } from './chat-header';
import { ChatPhoneTitle } from './chat-phone-title';
import { ChatTitleEditor } from './chat-title-editor';
import { Composer } from './composer';
import { ImageDropZone } from './image-drop-zone';
import { RightPanel } from './right-panel';
import { StreamingReply } from './streaming-reply';
import { useNarrowChatSheet } from './use-narrow-chat-sheet';

export interface ChatSessionScreenProps {
  chatId: string;
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function describeGenerateTitleError(error: unknown): string | null {
  if (!error) {
    return null;
  }
  if (isApiProblem(error, 'chat_title_conflict')) {
    return 'Чат уже переименовали вручную — оставили ваш вариант.';
  }
  return getApiErrorMessage(error, 'Не удалось сгенерировать название.');
}

const ignoreErrorShownByGenerationState = (): void => undefined;
const NO_MESSAGES: ChatMessageDto[] = [];

export function ChatSessionScreen({ chatId }: ChatSessionScreenProps) {
  const [editing, setEditing] = useState<MessageEditTarget | null>(null);
  const draft = useChatDraft(chatId);
  const draftMessage = draft.text;
  const [dropNotice, setDropNotice] = useState<string | null>(null);
  const debouncedDraftMessage = useDebouncedValue(draftMessage, 400);
  const panelTab = useUiShellStore((state) => state.chatRightPanelTab);
  const setPanelTab = useUiShellStore((state) => state.setChatRightPanelTab);
  const isPanelOpen = useUiShellStore((state) => state.chatRightPanelOpen);
  const closePanel = useUiShellStore((state) => state.closeChatRightPanel);
  const openPanelTab = useUiShellStore((state) => state.openChatRightPanelTab);
  const panelWidth = useUiShellStore((state) => state.chatPanelWidth);
  const setPanelWidth = useUiShellStore((state) => state.setChatPanelWidth);
  const isNarrowViewport = useMediaQuery(NARROW_VIEWPORT_QUERY);
  const isTouchOnly = useMediaQuery(TOUCH_ONLY_QUERY);
  useNarrowChatSheet({ close: closePanel, isNarrowViewport, isOpen: isPanelOpen });
  const navigate = useNavigate();

  const startPanelResize = (event: ReactPointerEvent<HTMLElement>) => {
    event.preventDefault();
    const onPointerMove = (moveEvent: PointerEvent) => {
      setPanelWidth(window.innerWidth - moveEvent.clientX);
    };
    const onPointerUp = () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
    };
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
  };

  const chatSessionQuery = useQuery(chatSessionQueryOptions(chatId));
  const generationReadinessQuery = useQuery(generationReadinessQueryOptions());
  const promptPreviewQuery = useQuery(chatReplyPromptPreviewQueryOptions(chatId));
  const draftPromptPreviewQuery = useQuery(chatReplyPromptPreviewQueryOptions(chatId, debouncedDraftMessage));
  const settingsOverviewQuery = useQuery(settingsOverviewQueryOptions());
  const worldNotesEditor = useWorldNotesEditor(
    chatId,
    chatSessionQuery.data?.worldNotes ?? DISABLED_WORLD_NOTES,
    chatSessionQuery.data?.messages ?? NO_MESSAGES,
  );
  const updateMessageMutation = useUpdateChatMessage(chatId);
  const messageDeletion = useDeleteChatMessage(chatId);
  const branchChatMutation = useBranchChat(chatId, {
    onSuccess: async (response) => {
      await navigate({ to: '/chat/$chatId', params: { chatId: response.chat.id } });
    },
  });
  const deleteChatMutation = useDeleteChat(chatId, {
    onSuccess: async () => {
      await navigate({ to: '/chat' });
    },
  });
  const [confirmDeleteChat, setConfirmDeleteChat] = useState(false);
  const [isEditingPhoneTitle, setIsEditingPhoneTitle] = useState(false);
  const renameChatMutation = useUpdateChatTitle(chatId);
  const chatReplyGeneration = useChatReplyGeneration(chatId);
  const generateTitleMutation = useGenerateChatTitle(chatId);
  const generateFirstMessageMutation = useGenerateFirstMessage(chatId);

  const transcriptRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const transcriptMessageCount = chatSessionQuery.data?.messages.length;
  const transcriptHeightSignature = [
    transcriptMessageCount ?? -1,
    chatSessionQuery.data?.messages.at(-1)?.content.length ?? 0,
    chatReplyGeneration.activeJob ? 1 : 0,
  ].join(':');

  const handleTranscriptScroll = () => {
    const element = transcriptRef.current;
    if (!element) {
      return;
    }
    stickToBottomRef.current = element.scrollHeight - element.scrollTop - element.clientHeight < 80;
  };

  useEffect(() => {
    const element = transcriptRef.current;
    if (transcriptHeightSignature.startsWith('-1:') || !stickToBottomRef.current || !element) {
      return;
    }
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
  }, [transcriptHeightSignature]);

  if (chatSessionQuery.isLoading) {
    return (
      <main className="main">
        <Topbar
          crumbs={[
            { label: 'Чаты', to: '/chat' },
            { label: 'Загрузка…', strong: true },
          ]}
        />
        <div className="empty empty--screen">
          <h2>Загрузка чата</h2>
          <p>Получаем сохранённую сессию из backend.</p>
        </div>
      </main>
    );
  }

  if (chatSessionQuery.isError || !chatSessionQuery.data) {
    return (
      <main className="main">
        <Topbar
          crumbs={[
            { label: 'Чаты', to: '/chat' },
            { label: 'Чат не найден', strong: true },
          ]}
        />
        <div className="empty empty--screen">
          <h2>Не удалось открыть чат</h2>
          <p>Чат не найден или backend не смог прочитать его файл.</p>
        </div>
      </main>
    );
  }

  const session = chatSessionQuery.data;
  const generationAvailability = toGenerationAvailabilityViewModel({
    isError: generationReadinessQuery.isError,
    isLoading: generationReadinessQuery.isLoading,
    readiness: generationReadinessQuery.data,
  });
  const jobErrorMessage =
    chatReplyGeneration.latestJob?.status === 'failed' ? chatReplyGeneration.latestJob.error?.message : undefined;
  const generationErrorMessage = chatReplyGeneration.error
    ? getApiErrorMessage(chatReplyGeneration.error, SEND_FAILED_MESSAGE)
    : (draft.sendError ?? jobErrorMessage);
  const deleteChatErrorMessage = deleteChatMutation.error
    ? getApiErrorMessage(deleteChatMutation.error, 'Не удалось удалить чат.')
    : null;
  const renameChatErrorMessage = renameChatMutation.error
    ? getApiErrorMessage(renameChatMutation.error, 'Не удалось переименовать чат.')
    : null;
  const generateTitleErrorMessage = describeGenerateTitleError(generateTitleMutation.error);
  const generateFirstMessageErrorMessage = generateFirstMessageMutation.error
    ? getApiErrorMessage(generateFirstMessageMutation.error, 'Не удалось сгенерировать первое сообщение.')
    : null;

  const blockReason = generationAvailability.blockReason;
  const isStreaming = Boolean(chatReplyGeneration.activeJob);
  const vision = describeVisionSupport(
    generationAvailability.isBlocked ? 'model-not-ready' : generationReadinessQuery.data?.visionSupport,
  );
  const isSendingMessage = draft.isSending || chatReplyGeneration.isSendingMessage;
  const isReplyStarting = chatReplyGeneration.isPending || draft.isSending;
  const showReasoning = settingsOverviewQuery.data?.profile.thinkingEnabled ?? true;
  const messageActions = deriveMessageActions({
    blockReason,
    editing,
    hasActiveJob: isStreaming,
    isGeneratingFirstMessage: generateFirstMessageMutation.isPending,
    isMutatingMessages: updateMessageMutation.isPending || messageDeletion.isPending || branchChatMutation.isPending,
    isReplyStarting,
    messages: session.messages,
  });
  const composerActions = deriveComposerActions({
    attachmentCount: draft.attachments.length,
    blockReason,
    hasActiveJob: isStreaming,
    isEditingMessage: editing !== null,
    isGeneratingFirstMessage: generateFirstMessageMutation.isPending,
    isReplyStarting,
    isSendingMessage,
    isUploadingAttachment: draft.uploadingCount > 0,
    modelAcceptsImages: vision.allowsImages,
    text: draftMessage,
  });
  const { canAnswer, canContinue } = messageActions;
  const { canAttachImages, canSend } = composerActions;

  const onSubmit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    setDropNotice(null);
    await draft.send(chatReplyGeneration.start);
  };

  const attachFiles = (files: readonly File[]) => {
    setDropNotice(null);
    draft.attach(files);
  };
  const attachmentsUnavailableReason = vision.allowsImages ? 'Дождитесь отправки сообщения.' : vision.hint;

  const onContinue = async () => {
    if (!canContinue) return;
    await chatReplyGeneration.continueLast().catch(ignoreErrorShownByGenerationState);
  };

  const onAnswer = async () => {
    if (!canAnswer) return;
    await chatReplyGeneration.answerLast().catch(ignoreErrorShownByGenerationState);
  };

  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isSendKeystroke(event, isTouchOnly)) {
      event.preventDefault();
      void onSubmit();
    }
  };

  const characterDisplay = session.characterName ?? 'Свободный чат';
  const messageCount = session.messages.length;
  const lastUpdated = session.chat.updatedAt;
  const tokenStats = toContextStats(promptPreviewQuery.data);
  const hasDraftEstimate = draftMessage.trim().length > 0 && debouncedDraftMessage.trim().length > 0;
  const draftTokenStats = hasDraftEstimate ? toContextStats(draftPromptPreviewQuery.data) : undefined;
  const assembledPrompt = promptPreviewQuery.data?.diagnostics.systemPromptText ?? undefined;
  const exportUrl = apiClient.url(`/api/chats/${encodeURIComponent(chatId)}/export`);
  const canGenerateTitle = !isStreaming && !generationAvailability.isBlocked && messageCount > 0;
  const generateTitle = () => {
    if (!generateTitleMutation.isPending) {
      generateTitleMutation.mutate();
    }
  };
  const renameChat = (title: string) => renameChatMutation.mutate({ title });

  const renderTranscriptMessages = () => {
    const baseTitle = session.chat.title.trim();
    const defaultBranchTitle = baseTitle.endsWith(' (ветка)') ? baseTitle : `${baseTitle || 'Новая ветка'} (ветка)`;
    return session.messages.map((message, index) => {
      const messageIndex = index + 1;
      return (
        <BubbleMessage
          attachments={message.attachments}
          reasoning={message.reasoning}
          showReasoning={showReasoning}
          stoppedAtTokenLimit={message.stoppedAtTokenLimit}
          branchTitleDefault={defaultBranchTitle}
          canChangeMessages={messageActions.canChangeMessages}
          canRegenerate={messageIndex === messageActions.regenerableMessageIndex}
          characterAvatarUrl={session.characterAvatarUrl}
          formatting={settingsOverviewQuery.data?.profile.messageFormatting ?? DEFAULT_MESSAGE_FORMATTING}
          isEditing={messageIndex === messageActions.editingMessageIndex}
          isSystem={message.role === 'system'}
          isUser={message.role === 'user'}
          key={message.id}
          onBranch={async (title) => {
            await branchChatMutation.mutateAsync({
              throughMessageIndex: messageIndex,
              ...(title ? { title } : {}),
            });
          }}
          onDelete={() => messageDeletion.deleteMessage(messageIndex)}
          onEndEdit={() => setEditing(null)}
          onRegenerate={async () => {
            await chatReplyGeneration.regenerate().catch(ignoreErrorShownByGenerationState);
          }}
          onSave={async (content) => {
            await updateMessageMutation.mutateAsync({
              command: { content },
              messageIndex,
            });
          }}
          onStartEdit={() => setEditing({ baseContent: message.content, messageIndex })}
          text={message.content}
          time={formatTime(message.createdAt)}
          who={message.role === 'user' ? session.userName : characterDisplay}
        />
      );
    });
  };

  return (
    <div
      className="chat-screen"
      style={isPanelOpen && !isNarrowViewport ? { gridTemplateColumns: `minmax(0, 1fr) ${panelWidth}px` } : undefined}
    >
      <main className="main">
        <Topbar
          crumbs={[
            { label: 'Чаты', to: '/chat' },
            { label: characterDisplay, strong: true },
          ]}
          heading={
            isNarrowViewport ? (
              <ChatPhoneTitle
                avatarUrl={session.characterAvatarUrl}
                characterName={characterDisplay}
                draftStats={draftTokenStats}
                editor={
                  isEditingPhoneTitle ? (
                    <ChatTitleEditor
                      canGenerateTitle={canGenerateTitle}
                      isGeneratingTitle={generateTitleMutation.isPending}
                      isRenaming={renameChatMutation.isPending}
                      onClose={() => setIsEditingPhoneTitle(false)}
                      onGenerateTitle={generateTitle}
                      onRename={renameChat}
                      title={session.chat.title}
                    />
                  ) : null
                }
                errorMessage={renameChatErrorMessage ?? generateTitleErrorMessage ?? deleteChatErrorMessage}
                messageCount={messageCount}
                stats={tokenStats}
                title={session.chat.title}
              />
            ) : undefined
          }
          actions={
            isNarrowViewport ? (
              <ChatActionsMenu
                exportUrl={exportUrl}
                isDeleting={deleteChatMutation.isPending}
                onDelete={() => deleteChatMutation.mutate()}
                onOpenContext={() => openPanelTab('context')}
                onOpenSettings={() => openPanelTab('model')}
                onRename={() => setIsEditingPhoneTitle(true)}
                stats={tokenStats}
              />
            ) : (
              <>
                {deleteChatErrorMessage ? (
                  <span style={{ color: 'var(--danger)', fontSize: 'var(--fz-xs)' }}>{deleteChatErrorMessage}</span>
                ) : null}
                <a className="btn" download href={exportUrl} title="Скачать JSONL-снимок чата">
                  <DownloadIcon size={14} /> <span className="btn__label">Экспорт</span>
                </a>
                {confirmDeleteChat ? (
                  <>
                    <span className="muted topbar__note">удалить весь чат?</span>
                    <button
                      className="btn btn--danger"
                      disabled={deleteChatMutation.isPending}
                      onClick={() => deleteChatMutation.mutate()}
                      type="button"
                    >
                      Да, удалить
                    </button>
                    <button
                      className="btn"
                      disabled={deleteChatMutation.isPending}
                      onClick={() => setConfirmDeleteChat(false)}
                      type="button"
                    >
                      Отменить
                    </button>
                  </>
                ) : (
                  <button className="btn" onClick={() => setConfirmDeleteChat(true)} title="Удалить чат" type="button">
                    <TrashIcon size={14} /> <span className="btn__label">Удалить</span>
                  </button>
                )}
              </>
            )
          }
        />
        <ImageDropZone
          canAttachImages={canAttachImages}
          className="chat-screen__session"
          onAttachFiles={attachFiles}
          onNotice={setDropNotice}
          unavailableReason={attachmentsUnavailableReason}
        >
          {isNarrowViewport ? null : (
            <ChatHeader
              avatarUrl={session.characterAvatarUrl}
              canGenerateTitle={canGenerateTitle}
              characterName={characterDisplay}
              errorMessage={renameChatErrorMessage ?? generateTitleErrorMessage}
              isGeneratingTitle={generateTitleMutation.isPending}
              isRenaming={renameChatMutation.isPending}
              messageCount={messageCount}
              onGenerateTitle={generateTitle}
              onRename={renameChat}
              stats={tokenStats}
              title={session.chat.title}
              updatedAt={lastUpdated}
            />
          )}
          <div className="chat-screen__transcript" onScroll={handleTranscriptScroll} ref={transcriptRef}>
            <div className="chat-screen__transcript-column">
              {session.messages.length === 0 ? (
                <div className="empty">
                  <h2>В этом чате пока нет сообщений</h2>
                  <p>
                    {session.characterName
                      ? `Напишите ${session.characterName} первое сообщение — модель ответит в роли персонажа.`
                      : 'Свободный чат: модель отвечает без привязки к персонажу или сценарию.'}
                  </p>
                  {!isStreaming ? (
                    <>
                      <button
                        className="btn"
                        disabled={generateFirstMessageMutation.isPending || generationAvailability.isBlocked}
                        onClick={() => {
                          if (!generateFirstMessageMutation.isPending) {
                            generateFirstMessageMutation.mutate();
                          }
                        }}
                        style={{ marginTop: 12 }}
                        type="button"
                      >
                        <SparkleIcon size={14} />{' '}
                        {generateFirstMessageMutation.isPending ? 'Генерируем…' : 'Сгенерировать первое сообщение'}
                      </button>
                      {generateFirstMessageErrorMessage ? (
                        <p style={{ color: 'var(--danger)', fontSize: 'var(--fz-xs)', marginTop: 8 }}>
                          {generateFirstMessageErrorMessage}
                        </p>
                      ) : null}
                    </>
                  ) : null}
                </div>
              ) : (
                renderTranscriptMessages()
              )}
              {isStreaming ? (
                <StreamingReply
                  avatarUrl={session.characterAvatarUrl}
                  formatting={settingsOverviewQuery.data?.profile.messageFormatting ?? DEFAULT_MESSAGE_FORMATTING}
                  isStreamLost={chatReplyGeneration.isStreamLost}
                  reasoning={chatReplyGeneration.streamedReasoning}
                  showReasoning={showReasoning}
                  startedAt={
                    chatReplyGeneration.activeJob?.startedAt ?? chatReplyGeneration.activeJob?.createdAt ?? null
                  }
                  text={chatReplyGeneration.streamedReply}
                  who={characterDisplay}
                />
              ) : null}
            </div>
          </div>
          <div className="chat-screen__dock">
            <div className="chat-screen__dock-column">
              {generationErrorMessage ? <ErrorBanner tone="soft">{generationErrorMessage}</ErrorBanner> : null}
              {messageActions.isEditStale ? (
                <div
                  className="card"
                  role="alert"
                  style={{
                    alignItems: 'center',
                    display: 'flex',
                    gap: 8,
                    padding: '8px 12px',
                    marginBottom: 8,
                    fontSize: 'var(--fz-sm)',
                  }}
                >
                  <span className="muted" style={{ marginRight: 'auto' }}>
                    Сообщение изменилось, правка не сохранена
                  </span>
                  <button className="btn btn--xs btn--ghost-bordered" onClick={() => setEditing(null)} type="button">
                    Закрыть
                  </button>
                </div>
              ) : null}
              <Composer
                attachments={draft.attachments}
                attachmentsError={draft.attachmentsError}
                attachmentsHint={vision.hint}
                attachmentsNotice={dropNotice}
                attachmentsUnavailableReason={attachmentsUnavailableReason}
                autoGrow={isNarrowViewport}
                blockReason={blockReason}
                canAttachImages={canAttachImages}
                isUploadingAttachment={draft.uploadingCount > 0}
                onAttachFiles={attachFiles}
                onAttachmentsNotice={setDropNotice}
                onRemoveAttachment={draft.remove}
                canAnswer={canAnswer}
                canContinue={canContinue}
                canSend={canSend}
                draftStats={draftTokenStats}
                isStreaming={isStreaming}
                onCancel={chatReplyGeneration.cancel}
                onChange={(event) => draft.setText(event.currentTarget.value)}
                onAnswer={() => void onAnswer()}
                onContinue={() => void onContinue()}
                onKeyDown={onComposerKeyDown}
                onOpenContext={() => openPanelTab('context')}
                onOpenSettings={() => openPanelTab('model')}
                onSubmit={onSubmit}
                sendRefusal={composerActions.sendRefusal}
                value={draftMessage}
              />
            </div>
          </div>
        </ImageDropZone>
      </main>
      {isPanelOpen ? (
        <RightPanel
          assembledPrompt={assembledPrompt}
          characterAvatarUrl={session.characterAvatarUrl}
          characterId={session.characterId}
          characterName={session.characterName}
          chatId={chatId}
          effectiveSampling={promptPreviewQuery.data?.effectiveSettings.sampling}
          generationSettings={session.generationSettings}
          lorebookIds={session.lorebookIds}
          modelBindingPresetId={promptPreviewQuery.data?.effectiveSettings.modelBindingPresetId ?? null}
          onClose={closePanel}
          onResizeStart={startPanelResize}
          onTabChange={setPanelTab}
          pendingRuntimeContext={toPendingRuntimeContext(
            promptPreviewQuery.data?.diagnostics.contextWindow,
            isStreaming,
            promptPreviewQuery.isFetching,
          )}
          scenarioName={session.scenarioName}
          settingsOverview={settingsOverviewQuery.data}
          tab={panelTab}
          worldNotes={worldNotesEditor}
        />
      ) : null}
    </div>
  );
}
