import type { GenerationJobDto, GenerationReadinessResponse } from '@immersion/contracts/generation';
import { waitFor } from '@testing-library/react';

import { buildChatReplyPromptPreview } from './chat-reply-prompt-preview-fixture';
import type { ChatScreenRequest } from './chat-screen-server';
import { buildChatSession } from './chat-session-fixture';
import { createDeferred } from './create-deferred';
import { buildReplyJob } from './generation-job-fixture';
import { stubFetch } from './stub-fetch';

const FIRST_STARTED_JOB_ORDER = 5;

const READY: GenerationReadinessResponse = {
  activeProvider: 'koboldcpp',
  issue: null,
  mode: 'builtin',
  runtime: null,
  status: 'ready',
  visionSupport: 'supported',
};

interface StartBody {
  chatId: string;
  message?: string;
  mode?: string;
}

interface HeldReplyStart {
  accept: () => GenerationJobDto;
  body: unknown;
  refuse: (status: number, code: string, message: string) => void;
}

export interface ReplyJobServer {
  answerCancel: (job: GenerationJobDto) => Response;
  answerFirst: (request: ChatScreenRequest) => Promise<Response> | Response | undefined;
  heldStart: (order: number) => Promise<HeldReplyStart>;
  isSessionHeld: boolean;
  jobs: GenerationJobDto[];
  reads: (pathname: string) => number;
  starts: HeldReplyStart[];
  transcripts: Record<string, string[]>;
}

export function serveReplyJobs(transcripts: Record<string, string[]>): ReplyJobServer {
  const reads = new Map<string, number>();
  let latestJobOrder = FIRST_STARTED_JOB_ORDER - 1;
  const server: ReplyJobServer = {
    answerCancel: (job) => {
      const canceled: GenerationJobDto = { ...job, status: 'canceled' };
      server.jobs = server.jobs.map((item) => (item.id === job.id ? canceled : item));
      return Response.json({ job: canceled });
    },
    answerFirst: () => undefined,
    heldStart: (order) =>
      waitFor(() => {
        const start = server.starts[order - 1];
        if (!start) throw new Error(`Start ${order} was not requested.`);
        return start;
      }),
    isSessionHeld: false,
    jobs: [],
    reads: (pathname) => reads.get(pathname) ?? 0,
    starts: [],
    transcripts,
  };

  const holdStart = (body: StartBody, isRegenerate: boolean): Promise<Response> => {
    const answer = createDeferred<Response>();
    const transcriptOf = () => server.transcripts[body.chatId] ?? [];
    server.starts.push({
      accept: () => {
        latestJobOrder += 1;
        const job = buildReplyJob(body.chatId, latestJobOrder);
        server.jobs = [job, ...server.jobs];
        if (body.mode === 'reply') {
          server.transcripts[body.chatId] = [...transcriptOf(), body.message ?? ''];
        }
        const answered = isRegenerate ? transcriptOf().slice(0, -1) : transcriptOf();
        answer.resolve(Response.json({ job, session: buildChatSession(body.chatId, answered) }, { status: 202 }));
        return job;
      },
      body,
      refuse: (status, code, message) => answer.resolve(Response.json({ code, message }, { status })),
    });
    return answer.promise;
  };

  stubFetch().mockImplementation(async (input, init) => {
    const { pathname, searchParams } = new URL(String(input), 'http://web.test');
    reads.set(pathname, (reads.get(pathname) ?? 0) + 1);
    const openedChatId = /^\/api\/chats\/([^/]+)$/u.exec(pathname)?.[1];
    const canceledJobId = /^\/api\/generation\/jobs\/([^/]+)\/cancel$/u.exec(pathname)?.[1];
    const canceledJob = server.jobs.find((job) => job.id === canceledJobId);
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const answered = server.answerFirst({ body, method: init?.method ?? 'GET', pathname });

    if (answered) return answered;
    if (openedChatId) {
      return server.isSessionHeld
        ? new Promise<Response>(() => {})
        : Response.json(buildChatSession(openedChatId, server.transcripts[openedChatId] ?? []));
    }
    if (canceledJob) return server.answerCancel(canceledJob);
    switch (pathname) {
      case '/api/generation/jobs':
        return Response.json({ items: server.jobs.filter((job) => job.chatId === searchParams.get('chatId')) });
      case '/api/generation/readiness':
        return Response.json(READY);
      case '/api/generation/chat-reply-preview':
        return Response.json(
          buildChatReplyPromptPreview({
            budgetStatus: 'fits',
            maxContextLength: 8192,
            maxTokens: 512,
            readiness: READY,
            transcriptMessageCount: (server.transcripts[JSON.parse(String(init?.body)).chatId] ?? []).length,
            trimmedMessageCount: 0,
          }),
        );
      case '/api/generation/chat-reply-jobs':
        return holdStart(JSON.parse(String(init?.body)), false);
      case '/api/generation/chat-reply-jobs/regenerate':
        return holdStart(JSON.parse(String(init?.body)), true);
      default:
        return new Promise<Response>(() => {});
    }
  });

  return server;
}
