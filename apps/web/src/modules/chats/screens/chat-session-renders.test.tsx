import type { GenerationJobDto } from '@immersion/contracts/generation';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { FunctionComponent } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { NARROW_VIEWPORT_QUERY } from '../../../shared/lib/media-queries';
import { buildReplyJob } from '../../../test-support/generation-job-fixture';
import { mediaQueryStub } from '../../../test-support/media-query-stub';
import { type OpenedChatScreen, openChatScreen } from '../../../test-support/open-chat-screen';
import { type ReplyJobServer, serveReplyJobs } from '../../../test-support/serve-reply-jobs';
import { useChatPanelStore } from '../store/chat-panel-store';

type CountedComponent = 'composer' | 'header' | 'message' | 'panel';

const { counted, renders, resetRenders } = await vi.hoisted(async () => {
  const { createElement } = await import('react');
  const renders = { composer: 0, header: 0, message: 0, panel: 0 };

  function counted<Props extends object>(
    name: CountedComponent,
    component: FunctionComponent<Props>,
  ): FunctionComponent<Props> {
    return (props) => {
      renders[name] += 1;
      return createElement(component, props);
    };
  }

  function resetRenders(): void {
    Object.assign(renders, { composer: 0, header: 0, message: 0, panel: 0 });
  }

  return { counted, renders, resetRenders };
});

vi.mock('../components/bubble-message', async (importOriginal) => {
  const { BubbleMessage } = await importOriginal<typeof import('../components/bubble-message')>();
  return { BubbleMessage: counted('message', BubbleMessage) };
});

vi.mock('../components/chat-header', async (importOriginal) => {
  const { ChatHeader } = await importOriginal<typeof import('../components/chat-header')>();
  return { ChatHeader: counted('header', ChatHeader) };
});

vi.mock('../components/composer', async (importOriginal) => {
  const { Composer } = await importOriginal<typeof import('../components/composer')>();
  return { Composer: counted('composer', Composer) };
});

vi.mock('../components/model-tab', async (importOriginal) => {
  const { ModelTab } = await importOriginal<typeof import('../components/model-tab')>();
  return { ModelTab: counted('panel', ModelTab) };
});

const CHAT_ID = 'chat-1';
const LONG_CHAT = Array.from({ length: 400 }, (_, index) => `Запись ${index + 1} в журнале маяка.`);
const RUNNING_JOB = buildReplyJob(CHAT_ID, 1);

async function openLongChat(jobs: GenerationJobDto[] = []): Promise<OpenedChatScreen & { server: ReplyJobServer }> {
  const server = serveReplyJobs({ [CHAT_ID]: LONG_CHAT });
  server.jobs = jobs;
  const opened = await openChatScreen(server, CHAT_ID);
  await screen.findByPlaceholderText('Напишите сообщение…');
  expect(renders.message).toBeGreaterThanOrEqual(LONG_CHAT.length);
  resetRenders();
  return { ...opened, server };
}

function typeLetterByLetter(text: string): void {
  const composer = screen.getByPlaceholderText('Напишите сообщение…');
  for (let length = 1; length <= text.length; length += 1) {
    fireEvent.change(composer, { target: { value: text.slice(0, length) } });
  }
}

describe('ChatSessionScreen renders', () => {
  beforeEach(() => {
    resetRenders();
    useChatPanelStore.setState(useChatPanelStore.getInitialState());
  });

  it('typing re-renders the composer and nothing else of a long chat, also when the draft estimate comes', async () => {
    await openLongChat();

    typeLetterByLetter('Свет');

    expect(renders).toEqual({ composer: 4, header: 0, message: 0, panel: 0 });
    expect(await screen.findByText(/ток\. с черновиком$/u)).toBeDefined();
    expect(renders).toMatchObject({ header: 0, message: 0, panel: 0 });
  });

  it('typing on a phone re-renders no message, while the title shows the draft estimate', async () => {
    mediaQueryStub.matchOnly([NARROW_VIEWPORT_QUERY]);
    await openLongChat();

    typeLetterByLetter('Свет');

    expect(await screen.findByText(/с черновиком 1%/u)).toBeDefined();
    expect(renders).toMatchObject({ message: 0, panel: 0 });
  });

  it('each streamed delta re-renders the streaming bubble and nothing else of a long chat', async () => {
    const { eventSources } = await openLongChat([RUNNING_JOB]);
    await waitFor(() => expect(eventSources.opened).toHaveLength(1));

    for (const delta of ['Там', ' горит', ' свет']) {
      act(() => eventSources.latest().emit('chat.reply.delta', { channel: 'reply', delta, job: RUNNING_JOB }));
    }

    expect(screen.getByText('Там горит свет')).toBeDefined();
    expect(renders).toEqual({ composer: 0, header: 0, message: 0, panel: 0 });
  });

  it('a running job that reports itself between two deltas re-renders no message', async () => {
    const { eventSources } = await openLongChat([RUNNING_JOB]);
    await waitFor(() => expect(eventSources.opened).toHaveLength(1));
    const reported = { ...RUNNING_JOB, updatedAt: '2026-12-04T10:07:00.000Z' };

    act(() => eventSources.latest().emit('generation.job.updated', { job: reported }));
    await waitFor(() => expect(renders.header).toBeGreaterThan(0));
    act(() => eventSources.latest().emit('chat.reply.delta', { channel: 'reply', delta: 'Там', job: reported }));

    expect(screen.getByText('Там')).toBeDefined();
    expect(renders.message).toBe(0);
  });

  it('a change of the screen that is not about the messages re-renders none of them', async () => {
    const { container } = await openLongChat();
    const transcript = container.querySelector('.chat-screen__transcript');

    fireEvent.click(screen.getByText('Контекст', { selector: '.rp__tab' }));
    fireEvent.click(screen.getByTitle('Скрыть панель'));
    fireEvent.drop(transcript ?? container, {
      dataTransfer: { files: [new File(['x'], 'лоция.pdf', { type: 'application/pdf' })], types: ['Files'] },
    });

    expect(screen.queryByText('Настройки чата')).toBeNull();
    expect(screen.getByText(/остальные файлы пропущены/u)).toBeDefined();
    expect(renders.message).toBe(0);
  });
});
