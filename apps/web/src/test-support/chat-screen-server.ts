import { buildChatReplyPromptPreview } from './chat-reply-prompt-preview-fixture';
import { buildChatSession } from './chat-session-fixture';
import { stubFetch } from './stub-fetch';

export interface ChatScreenRequest {
  body: unknown;
  method: string;
  pathname: string;
}

export type ChatScreenWriteRoute = (
  request: ChatScreenRequest,
  transcript: string[],
) => Promise<Response> | Response | undefined;

export interface ChatScreenServer {
  listRequests: () => number;
  previewRequests: () => number;
  transcript: string[];
}

export function serveChatScreen(
  chatId: string,
  contents: readonly string[],
  writeRoute: ChatScreenWriteRoute,
): ChatScreenServer {
  const transcript = [...contents];
  const sessionPath = `/api/chats/${encodeURIComponent(chatId)}`;
  let listRequests = 0;
  let previewRequests = 0;
  const neverAnswers = new Promise<Response>(() => {});

  stubFetch().mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://web.test');
    const method = init?.method ?? 'GET';
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

    const written = writeRoute({ body, method, pathname: url.pathname }, transcript);
    if (written) {
      return written;
    }
    if (url.pathname === sessionPath && method === 'GET') {
      return Response.json(buildChatSession(chatId, transcript));
    }
    if (url.pathname === '/api/chats' && method === 'GET') {
      listRequests += 1;
      return listRequests === 1 ? Response.json({ items: [buildChatSession(chatId, transcript).chat] }) : neverAnswers;
    }
    if (url.pathname === '/api/generation/chat-reply-preview') {
      previewRequests += 1;
      return previewRequests === 1
        ? Response.json(
            buildChatReplyPromptPreview({
              budgetStatus: 'fits',
              maxContextLength: 8192,
              maxTokens: 512,
              transcriptMessageCount: transcript.length,
              trimmedMessageCount: 0,
            }),
          )
        : neverAnswers;
    }
    throw new Error(`Unexpected ${method} ${url.pathname}`);
  });

  return {
    listRequests: () => listRequests,
    previewRequests: () => previewRequests,
    transcript,
  };
}
