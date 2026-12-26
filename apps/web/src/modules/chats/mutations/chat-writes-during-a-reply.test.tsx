import type { ChatGenerationSettingsDto, ChatSessionDto } from '@immersion/contracts/chats';
import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { buildRunningJob } from '../../../test-support/generation-job-fixture';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { type EventSourceStub, stubEventSource } from '../../../test-support/stub-event-source';
import { stubFetch } from '../../../test-support/stub-fetch';
import { useChatReplyGeneration, useStreamedReply } from '../../generation';
import { chatSessionQueryOptions } from '../queries/chat-session-query';
import { toGenerationSettingsDraft } from '../view-models/generation-settings-draft';
import {
  type ChatGenerationSettingsSave,
  useUpdateChatGenerationSettings,
} from './use-update-chat-generation-settings';
import { useUpdateChatTitle } from './use-update-chat-title';

const CHAT_ID = 'chat-1';
const SESSION_PATH = `/api/chats/${CHAT_ID}`;
const RUNNING_JOB = buildRunningJob(CHAT_ID, '3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b');
const TRANSCRIPT = ['Что на маяке?'];
const WITH_REPLY = [...TRANSCRIPT, 'Там горит свет'];
const SETTINGS: ChatGenerationSettingsDto = {
  ...buildChatSession(CHAT_ID, []).generationSettings,
  additionalInstructions: 'Пиши короче',
};
const SETTINGS_SAVE: ChatGenerationSettingsSave = {
  command: SETTINGS,
  edit: {
    base: toGenerationSettingsDraft(buildChatSession(CHAT_ID, []).generationSettings),
    draft: toGenerationSettingsDraft(SETTINGS),
  },
};

interface ReplyServer {
  answerWrite: (response: Response) => void;
  isSessionReadHeld: boolean;
  jobs: (typeof RUNNING_JOB)[];
  session: ChatSessionDto;
}

function serveReply(): ReplyServer {
  const write = createDeferred<Response>();
  const server: ReplyServer = {
    answerWrite: write.resolve,
    isSessionReadHeld: false,
    jobs: [RUNNING_JOB],
    session: buildChatSession(CHAT_ID, TRANSCRIPT),
  };
  stubFetch().mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), 'http://web.test');
    if (pathname === '/api/generation/jobs') return Response.json({ items: server.jobs });
    if (pathname === SESSION_PATH) {
      return server.isSessionReadHeld ? new Promise<Response>(() => {}) : Response.json(server.session);
    }
    if (pathname === `${SESSION_PATH}/title` || pathname === `${SESSION_PATH}/generation-settings`) {
      return write.promise;
    }
    throw new Error(`Unexpected ${init?.method ?? 'GET'} ${pathname}`);
  });
  return server;
}

async function renderStreamingChat(eventSources: EventSourceStub) {
  const { result } = await renderHookWithProviders(() => {
    const generation = useChatReplyGeneration(CHAT_ID);
    return {
      generation,
      rename: useUpdateChatTitle(CHAT_ID),
      saveSettings: useUpdateChatGenerationSettings(CHAT_ID),
      session: useQuery(chatSessionQueryOptions(CHAT_ID)),
      streamed: useStreamedReply(generation.streamedReply, generation.activeJob?.id),
    };
  });
  await waitFor(() => expect(eventSources.opened).toHaveLength(1));
  await waitFor(() => expect(result.current.session.isSuccess).toBe(true));
  act(() => eventSources.latest().emit('chat.reply.delta', { channel: 'reply', delta: 'Там горит', job: RUNNING_JOB }));

  return {
    messages: () => result.current.session.data?.messages.map((message) => message.content),
    result,
    title: () => result.current.session.data?.chat.title,
  };
}

function finishReply(server: ReplyServer, eventSources: EventSourceStub): void {
  const job = { ...RUNNING_JOB, status: 'completed' as const };
  server.jobs = [job];
  server.session = buildChatSession(CHAT_ID, WITH_REPLY);
  act(() => eventSources.latest().emit('chat.session.updated', { job, session: server.session }));
}

describe('a chat write that settles around a streaming reply', () => {
  it('a settings save that settles mid-stream leaves the streamed text alone, and the reply lands once', async () => {
    const eventSources = stubEventSource();
    const server = serveReply();
    const { messages, result } = await renderStreamingChat(eventSources);

    act(() => result.current.saveSettings.mutate(SETTINGS_SAVE));
    act(() => server.answerWrite(Response.json({ ...server.session, generationSettings: SETTINGS })));
    await waitFor(() => expect(result.current.saveSettings.isSuccess).toBe(true));

    expect(result.current.session.data?.generationSettings).toEqual(SETTINGS);
    expect(result.current.streamed.reply).toBe('Там горит');
    expect(messages()).toEqual(TRANSCRIPT);

    finishReply(server, eventSources);
    await waitFor(() => expect(messages()).toEqual(WITH_REPLY));
    expect(result.current.generation.activeJob).toBeUndefined();
    expect(result.current.streamed.reply).toBe('');
  });

  it('a settings answer from before the reply does not take the saved reply away', async () => {
    const eventSources = stubEventSource();
    const server = serveReply();
    const { messages, result } = await renderStreamingChat(eventSources);
    const beforeReply = { ...server.session, generationSettings: SETTINGS };

    act(() => result.current.saveSettings.mutate(SETTINGS_SAVE));
    server.isSessionReadHeld = true;
    finishReply(server, eventSources);
    await waitFor(() => expect(messages()).toEqual(WITH_REPLY));

    act(() => server.answerWrite(Response.json(beforeReply)));
    await waitFor(() => expect(result.current.saveSettings.isSuccess).toBe(true));

    expect(messages()).toEqual(WITH_REPLY);
    expect(result.current.streamed.reply).toBe('');
  });

  it('a failed rename does not roll the saved reply back, even while the re-read hangs', async () => {
    const eventSources = stubEventSource();
    const server = serveReply();
    const { messages, result, title } = await renderStreamingChat(eventSources);

    act(() => result.current.rename.mutate({ title: 'Буря' }));
    await waitFor(() => expect(title()).toBe('Буря'));
    server.isSessionReadHeld = true;
    finishReply(server, eventSources);
    await waitFor(() => expect(messages()).toEqual(WITH_REPLY));

    act(() => server.answerWrite(Response.json({ code: 'internal_error', message: 'Сбой записи.' }, { status: 500 })));
    await waitFor(() => expect(result.current.rename.isError).toBe(true));

    expect(messages()).toEqual(WITH_REPLY);
    expect(title()).toBe('Тестовый чат');
  });

  it('a successful rename keeps the reply that was saved meanwhile and ends on the new title', async () => {
    const eventSources = stubEventSource();
    const server = serveReply();
    const { messages, result, title } = await renderStreamingChat(eventSources);
    const renamed = { ...server.session.chat, title: 'Буря' };

    act(() => result.current.rename.mutate({ title: 'Буря' }));
    await waitFor(() => expect(title()).toBe('Буря'));
    finishReply(server, eventSources);
    await waitFor(() => expect(messages()).toEqual(WITH_REPLY));
    server.session = { ...server.session, chat: { ...server.session.chat, title: 'Буря' } };

    act(() => server.answerWrite(Response.json({ chat: renamed })));

    await waitFor(() => expect(title()).toBe('Буря'));
    expect(messages()).toEqual(WITH_REPLY);
    expect(result.current.session.data?.chat.messageCount).toBe(WITH_REPLY.length);
  });
});
