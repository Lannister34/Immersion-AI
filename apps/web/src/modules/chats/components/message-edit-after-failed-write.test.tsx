import { UpdateChatMessageCommandSchema } from '@immersion/contracts/chats';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import {
  type ChatScreenServer,
  type ChatScreenWriteRoute,
  serveChatScreen,
} from '../../../test-support/chat-screen-server';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { useUpdateChatMessage } from '../mutations/use-update-chat-message';
import { useUpdateChatTitle } from '../mutations/use-update-chat-title';
import { chatSessionQueryKey, chatSessionQueryOptions } from '../queries/chat-session-query';
import { deriveMessageActions } from '../view-models/message-actions';
import { DEFAULT_MESSAGE_FORMATTING } from '../view-models/message-content';
import {
  hasSubmittedContent,
  type MessageEditTarget,
  recordSubmittedContent,
  startMessageEdit,
} from '../view-models/message-edit-target';
import { BubbleMessage } from './bubble-message';

const CHAT_ID = 'chat-1';
const SESSION_PATH = `/api/chats/${CHAT_ID}`;
const ORIGINAL = 'Привет, капитан';
const TRANSCRIPT = [ORIGINAL];
const DRAFT = 'Привет, капитан! \u{1F30A}';
const ARRIVED_MEANWHILE = 'Держу курс на маяк.';
const STALE_EDIT = 'Сообщение изменилось, правка не сохранена';
const RENAME_LABELS = {
  error: 'Переименование не удалось',
  idle: 'Переименовать',
  pending: 'Переименовываем',
  success: 'Переименовано',
};
const resolved = (): Promise<void> => Promise.resolve();

const refuse = (): Response => Response.json({ code: 'internal_error', message: 'Сбой записи.' }, { status: 500 });

interface RefusingServer extends ChatScreenServer {
  isReadBroken: boolean;
  readGate: Promise<void> | null;
  sessionReads: number;
}

function serveChatWrites(answerWrite: ChatScreenWriteRoute): RefusingServer {
  const state: Pick<RefusingServer, 'isReadBroken' | 'readGate' | 'sessionReads'> = {
    isReadBroken: false,
    readGate: null,
    sessionReads: 0,
  };
  const server = serveChatScreen(CHAT_ID, TRANSCRIPT, (request, transcript) => {
    if (request.method === 'PATCH') return answerWrite(request, transcript);
    if (request.pathname !== SESSION_PATH) return undefined;
    state.sessionReads += 1;
    if (state.isReadBroken) return Promise.reject(new TypeError('Failed to fetch'));
    return state.readGate?.then(() => Response.json(buildChatSession(CHAT_ID, transcript)));
  });
  return Object.assign(state, server);
}

const serveRefusedWrites = (): RefusingServer => serveChatWrites(refuse);

function OpenChat() {
  const { data: session, isError } = useQuery(chatSessionQueryOptions(CHAT_ID));
  const [editing, setEditing] = useState<MessageEditTarget | null>(null);
  const updateMessage = useUpdateChatMessage(CHAT_ID);
  const rename = useUpdateChatTitle(CHAT_ID);
  if (isError || !session) return <p>Чат не открыт</p>;

  const { canChangeMessages, editingMessageIndex, isEditStale } = deriveMessageActions({
    blockReason: undefined,
    editing,
    hasActiveJob: false,
    isGeneratingFirstMessage: false,
    isMutatingMessages: updateMessage.isPending,
    isReplyStarting: false,
    messages: session.messages,
  });
  return (
    <>
      <h1>{session.chat.title}</h1>
      {isEditStale ? <p role="alert">{STALE_EDIT}</p> : null}
      <button onClick={() => rename.mutate({ title: 'Буря' })} type="button">
        {RENAME_LABELS[rename.status]}
      </button>
      {session.messages.map((message, index) => (
        <BubbleMessage
          branchTitleDefault=""
          canChangeMessages={canChangeMessages}
          canRegenerate={false}
          characterAvatarUrl={null}
          formatting={DEFAULT_MESSAGE_FORMATTING}
          hasSubmittedEdit={hasSubmittedContent(editing)}
          isEditing={editingMessageIndex === index + 1}
          key={message.id}
          message={message}
          onBranch={resolved}
          onDelete={resolved}
          onEndEdit={() => setEditing(null)}
          onRegenerate={resolved}
          onSave={async (content) => {
            setEditing((current) => current && recordSubmittedContent(current, content));
            await updateMessage.mutateAsync({ command: { content }, messageIndex: index + 1 });
          }}
          onStartEdit={() => setEditing(startMessageEdit(index + 1, message.content))}
          showReasoning={false}
          time="12:00"
          who="Миша"
        />
      ))}
    </>
  );
}

interface AppliedWritesServer {
  saves: string[];
  server: RefusingServer;
}

function serveAppliedWritesWithTheFirstAnswerLost(): AppliedWritesServer {
  const saves: string[] = [];
  const server = serveChatWrites(({ body }, transcript) => {
    const { content } = UpdateChatMessageCommandSchema.parse(body);
    saves.push(content);
    transcript[0] = content;
    return saves.length === 1
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Response.json({ session: buildChatSession(CHAT_ID, transcript) });
  });
  return { saves, server };
}

async function typeAnEdit(): Promise<QueryClient> {
  const { queryClient } = await renderWithProviders(<OpenChat />);
  fireEvent.click(await screen.findByRole('button', { name: 'Редактировать' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: DRAFT } });
  return queryClient;
}

function save(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
}

async function expectTheRereadToFailQuietly(server: RefusingServer, queryClient: QueryClient): Promise<void> {
  const queryKey = chatSessionQueryKey(CHAT_ID);
  await waitFor(() => expect(server.sessionReads).toBe(2));
  await waitFor(() => expect(queryClient.isFetching({ exact: true, queryKey })).toBe(0));
  expect(queryClient.getQueryState(queryKey)?.status).toBe('success');
}

describe('an open message edit after a failed chat write', () => {
  it('keeps the typed text and shows the failure when the re-read answers', async () => {
    const server = serveRefusedWrites();
    await typeAnEdit();
    server.transcript.push(ARRIVED_MEANWHILE);

    save();

    expect(await screen.findByText(ARRIVED_MEANWHILE)).toBeTruthy();
    expect(await screen.findByText('Не удалось сохранить сообщение.')).toBeTruthy();
    expect(screen.getByRole('textbox')).toHaveProperty('value', DRAFT);
  });

  it('keeps the typed text and shows the failure when the server is gone and the re-read fails too', async () => {
    const server = serveRefusedWrites();
    const queryClient = await typeAnEdit();
    server.isReadBroken = true;

    save();
    await expectTheRereadToFailQuietly(server, queryClient);

    expect(await screen.findByText('Не удалось сохранить сообщение.')).toBeTruthy();
    expect(screen.getByRole('textbox')).toHaveProperty('value', DRAFT);
    expect(screen.queryByText('Чат не открыт')).toBeNull();
  });

  it('keeps the typed text when a rename succeeds during the refused save and the re-read fails', async () => {
    const answer = createDeferred<Response>();
    const { chat } = buildChatSession(CHAT_ID, TRANSCRIPT);
    const server = serveChatWrites(({ pathname }) =>
      pathname === `${SESSION_PATH}/title` ? Response.json({ chat: { ...chat, title: 'Буря' } }) : answer.promise,
    );
    const queryClient = await typeAnEdit();
    save();
    fireEvent.click(screen.getByRole('button', { name: 'Переименовать' }));
    expect(await screen.findByRole('button', { name: 'Переименовано' })).toBeTruthy();
    server.isReadBroken = true;

    answer.resolve(refuse());
    await expectTheRereadToFailQuietly(server, queryClient);

    expect(await screen.findByText('Не удалось сохранить сообщение.')).toBeTruthy();
    expect(screen.getByRole('textbox')).toHaveProperty('value', DRAFT);
    expect(screen.getByRole('heading').textContent).toBe('Буря');
  });

  it('survives the re-read that a failed rename starts', async () => {
    const server = serveRefusedWrites();
    await typeAnEdit();
    server.transcript.push(ARRIVED_MEANWHILE);

    fireEvent.click(screen.getByRole('button', { name: 'Переименовать' }));

    expect(await screen.findByText(ARRIVED_MEANWHILE)).toBeTruthy();
    expect(await screen.findByText('Переименование не удалось')).toBeTruthy();
    expect(screen.getByRole('heading').textContent).toBe('Тестовый чат');
    expect(screen.getByRole('textbox')).toHaveProperty('value', DRAFT);
  });

  it('keeps what is typed after a save that was applied but reported as failed, and saves it next', async () => {
    const { saves, server } = serveAppliedWritesWithTheFirstAnswerLost();
    const reread = createDeferred<void>();
    const typedLater = `${DRAFT} Держим курс на север.`;
    await typeAnEdit();
    server.readGate = reread.promise;
    server.transcript.push(ARRIVED_MEANWHILE);

    save();
    expect(await screen.findByText('Не удалось сохранить сообщение.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: typedLater } });
    reread.resolve();

    expect(await screen.findByText(ARRIVED_MEANWHILE)).toBeTruthy();
    expect(screen.getByRole('textbox')).toHaveProperty('value', typedLater);
    expect(screen.queryByText(STALE_EDIT)).toBeNull();

    save();
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(saves).toEqual([DRAFT, typedLater]);
    expect(screen.getByText(typedLater)).toBeTruthy();
    expect(screen.queryByText(STALE_EDIT)).toBeNull();
  });

  it('sends the applied text once more and closes without a leftover error when it is saved again as it is', async () => {
    const { saves, server } = serveAppliedWritesWithTheFirstAnswerLost();
    await typeAnEdit();
    server.transcript.push(ARRIVED_MEANWHILE);
    save();
    expect(await screen.findByText('Не удалось сохранить сообщение.')).toBeTruthy();
    expect(await screen.findByText(ARRIVED_MEANWHILE)).toBeTruthy();

    save();

    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(saves).toEqual([DRAFT, DRAFT]);
    expect(screen.getByText(DRAFT)).toBeTruthy();
    expect(screen.queryByText('Не удалось сохранить сообщение.')).toBeNull();
  });

  it('sends the original text again when it is typed back before the re-read of an applied save lands', async () => {
    const { saves, server } = serveAppliedWritesWithTheFirstAnswerLost();
    const reread = createDeferred<void>();
    await typeAnEdit();
    server.readGate = reread.promise;
    save();
    expect(await screen.findByText('Не удалось сохранить сообщение.')).toBeTruthy();

    fireEvent.change(screen.getByRole('textbox'), { target: { value: ORIGINAL } });
    save();

    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(saves).toEqual([DRAFT, ORIGINAL]);
    expect(server.transcript).toEqual([ORIGINAL]);
    expect(screen.getByText(ORIGINAL)).toBeTruthy();
    expect(screen.queryByText('Не удалось сохранить сообщение.')).toBeNull();
  });

  it('keeps sending the original text until a save of it succeeds, while the server still holds the applied one', async () => {
    const saves: string[] = [];
    const server = serveChatWrites(({ body }, transcript) => {
      const { content } = UpdateChatMessageCommandSchema.parse(body);
      saves.push(content);
      if (saves.length === 2) return refuse();
      transcript[0] = content;
      return saves.length === 1
        ? Promise.reject(new TypeError('Failed to fetch'))
        : Response.json({ session: buildChatSession(CHAT_ID, transcript) });
    });
    await typeAnEdit();
    server.isReadBroken = true;
    save();
    expect(await screen.findByText('Не удалось сохранить сообщение.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ORIGINAL } });
    save();
    await waitFor(() => expect(saves).toEqual([DRAFT, ORIGINAL]));
    expect(await screen.findByText('Не удалось сохранить сообщение.')).toBeTruthy();
    expect(server.transcript).toEqual([DRAFT]);
    server.isReadBroken = false;

    save();

    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull());
    expect(saves).toEqual([DRAFT, ORIGINAL, ORIGINAL]);
    expect(server.transcript).toEqual([ORIGINAL]);
    expect(screen.getByText(ORIGINAL)).toBeTruthy();
  });

  it('refuses the edit when the re-read brings a text somebody else wrote', async () => {
    const server = serveRefusedWrites();
    await typeAnEdit();
    server.transcript[0] = 'Привет, штурман';

    save();

    expect(await screen.findByText(STALE_EDIT)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Привет, штурман')).toBeTruthy();
  });
});
