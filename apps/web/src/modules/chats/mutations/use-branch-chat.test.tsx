import type { BranchChatResponse } from '@immersion/contracts/chats';
import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { type ChatScreenServer, serveChatScreen } from '../../../test-support/chat-screen-server';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { chatListQueryOptions } from '../queries/chat-list-query';
import { useBranchChat } from './use-branch-chat';

const SOURCE_CHAT_ID = 'chat-1';
const BRANCH_CHAT_ID = 'chat-2';

interface BranchServer extends ChatScreenServer {
  branchCommands: unknown[];
}

function serveBranching(): BranchServer {
  const branchCommands: unknown[] = [];

  const server = serveChatScreen(SOURCE_CHAT_ID, ['привет', 'здравствуй'], ({ body, method, pathname }) => {
    if (pathname === `/api/chats/${SOURCE_CHAT_ID}/branch` && method === 'POST') {
      branchCommands.push(body);
      return Response.json({ chat: buildChatSession(BRANCH_CHAT_ID, ['привет']).chat });
    }
    return undefined;
  });

  return { ...server, branchCommands };
}

describe('useBranchChat', () => {
  it('hands the new chat on as soon as the branch answers, while the chat list is still refetching', async () => {
    const server = serveBranching();
    const openBranch = vi.fn<(response: BranchChatResponse) => void>();
    const { result } = await renderHookWithProviders(() => ({
      branch: useBranchChat(SOURCE_CHAT_ID, { onSuccess: openBranch }),
      list: useQuery(chatListQueryOptions()),
    }));
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    const listBefore = server.listRequests();

    let settled = false;
    act(() => {
      void result.current.branch.mutateAsync({ throughMessageIndex: 1 }).then(() => {
        settled = true;
      });
    });

    await waitFor(() => expect(settled).toBe(true));
    await waitFor(() => expect(result.current.branch.isPending).toBe(false));
    expect(server.branchCommands).toEqual([{ throughMessageIndex: 1 }]);
    expect(openBranch).toHaveBeenCalledOnce();
    expect(openBranch.mock.calls[0]?.[0].chat.id).toBe(BRANCH_CHAT_ID);
    expect(server.listRequests()).toBeGreaterThan(listBefore);
  });
});
