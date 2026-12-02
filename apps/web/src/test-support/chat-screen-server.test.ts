import { UpdateChatMessageCommandSchema } from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import { serveChatScreen } from './chat-screen-server';
import { buildChatSession } from './chat-session-fixture';

const CHAT_ID = 'chat-1';

function settlesFirst(held: Promise<Response>, answered: Promise<Response>): Promise<'answered' | 'held'> {
  return Promise.race([held.then(() => 'held' as const), answered.then(() => 'answered' as const)]);
}

describe('serveChatScreen', () => {
  it.each([
    ['chat list', '/api/chats', 'listRequests'],
    ['prompt preview', '/api/generation/chat-reply-preview', 'previewRequests'],
  ] as const)('answers the first %s request and holds every later one open', async (_name, path, counter) => {
    const server = serveChatScreen(CHAT_ID, ['привет'], () => undefined);

    const first = await fetch(path);
    expect(first.ok).toBe(true);

    const held = fetch(path);
    const answeredAfterIt = fetch(`/api/chats/${CHAT_ID}`);
    expect(await settlesFirst(held, answeredAfterIt)).toBe('answered');
    expect(server[counter]()).toBe(2);
  });

  it('serves the session from the transcript the write route changed', async () => {
    serveChatScreen(CHAT_ID, ['привет'], ({ body, method, pathname }, transcript) => {
      if (method === 'POST' && pathname === `/api/chats/${CHAT_ID}/messages`) {
        transcript.push(UpdateChatMessageCommandSchema.parse(body).content);
        return new Response(null, { status: 204 });
      }
      return undefined;
    });

    const written = await fetch(`/api/chats/${CHAT_ID}/messages`, {
      body: JSON.stringify({ content: 'ответ' }),
      method: 'POST',
    });
    const session = await (await fetch(`/api/chats/${CHAT_ID}`)).json();

    expect(written.status).toBe(204);
    expect(session).toEqual(buildChatSession(CHAT_ID, ['привет', 'ответ']));
  });

  it('lets the write route answer before the built-in routes', async () => {
    const server = serveChatScreen(CHAT_ID, ['привет'], ({ pathname }) =>
      pathname === '/api/chats' ? Response.json({ items: [] }) : undefined,
    );

    const list = await (await fetch('/api/chats')).json();

    expect(list).toEqual({ items: [] });
    expect(server.listRequests()).toBe(0);
  });

  it('refuses a request no route serves', async () => {
    serveChatScreen(CHAT_ID, ['привет'], () => undefined);

    await expect(fetch('/api/unknown', { method: 'DELETE' })).rejects.toThrow('Unexpected DELETE /api/unknown');
  });
});
