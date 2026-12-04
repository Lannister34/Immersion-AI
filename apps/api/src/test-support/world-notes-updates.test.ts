import type { WorldNotesUpdateState, WorldNotesUpdateStatusDto } from '@immersion/contracts/generation';
import { describe, expect, it, onTestFinished } from 'vitest';

import type { WorldNotesUpdateStatusFeed, WorldNotesUpdateStatusListener } from '../modules/generation/index.js';
import { createDeferred } from './deferred.js';
import { waitForWorldNotesUpdate } from './world-notes-updates.js';

interface ScriptedFeed extends WorldNotesUpdateStatusFeed {
  readonly listenerCount: () => number;
  publish(chatId: string, state: WorldNotesUpdateState, error?: string): void;
}

function status(chatId: string, state: WorldNotesUpdateState, error: string | null = null): WorldNotesUpdateStatusDto {
  const finishedAt = state === 'idle' || state === 'failed' ? '2026-12-04T10:00:00.000Z' : null;
  return { chatId, error, finishedAt, state };
}

function createScriptedFeed(initial: WorldNotesUpdateStatusDto): ScriptedFeed {
  const statuses = new Map([[initial.chatId, initial]]);
  const listeners = new Set<WorldNotesUpdateStatusListener>();

  return {
    getStatus: (chatId) => statuses.get(chatId) ?? status(chatId, 'idle'),
    listenerCount: () => listeners.size,
    publish(chatId, state, error) {
      const next = status(chatId, state, error ?? null);
      statuses.set(chatId, next);
      for (const listener of listeners) listener(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

describe('waitForWorldNotesUpdate', () => {
  it('answers from the current status when the chat has already settled', async () => {
    const feed = createScriptedFeed(status('chat-a', 'failed', 'Провайдер недоступен.'));

    await expect(waitForWorldNotesUpdate(feed, 'chat-a')).resolves.toMatchObject({
      error: 'Провайдер недоступен.',
      state: 'failed',
    });
    expect(feed.listenerCount()).toBe(0);
  });

  it('follows a queued update through running, ignoring other chats, and settles with its status', async () => {
    const feed = createScriptedFeed(status('chat-a', 'queued'));
    const outcome = createDeferred<WorldNotesUpdateStatusDto>();
    void waitForWorldNotesUpdate(feed, 'chat-a').then(outcome.resolve);

    feed.publish('chat-a', 'running');
    feed.publish('chat-b', 'idle');
    feed.publish('chat-a', 'queued');
    feed.publish('chat-a', 'running');
    feed.publish('chat-a', 'idle');

    expect(await outcome.promise).toMatchObject({ chatId: 'chat-a', error: null, state: 'idle' });
    expect(feed.listenerCount()).toBe(0);
  });

  it('stops waiting when the test finishes first', () => {
    const feed = createScriptedFeed(status('chat-a', 'running'));
    const outcome = createDeferred<unknown>();
    onTestFinished(async () => {
      expect(await outcome.promise).toEqual(
        new Error('The test finished while waiting for the world notes update of chat chat-a to settle.'),
      );
      expect(feed.listenerCount()).toBe(0);
    });

    waitForWorldNotesUpdate(feed, 'chat-a').then(() => outcome.resolve('resolved'), outcome.resolve);

    expect(feed.listenerCount()).toBe(1);
  });
});
