import fs from 'node:fs/promises';
import path from 'node:path';

import { StartChatReplyGenerationJobResponseSchema } from '@immersion/contracts/generation';
import { beforeEach, describe, expect, it } from 'vitest';

import type { LogLine } from '../../../../test-support/capturing-logger.js';
import { waitForGenerationJob } from '../../../../test-support/generation-jobs.js';
import { openAiChatCompletion } from '../../../../test-support/provider-responses.js';
import { useTestApi } from '../../../../test-support/use-test-api.js';
import { waitForWorldNotesUpdate } from '../../../../test-support/world-notes-updates.js';

const PROVIDER_URL = 'http://127.0.0.1:6024';
const JOBS_URL = '/api/generation/chat-reply-jobs';
const CHAT_ID = 'lost-links';
const MISSING_REFERENCES = {
  characterId: 'card-7.json',
  lorebookIds: ['book-3.json', 'book-9.json'],
  scenarioId: 'scene-2.json',
};
const LINKS_TO_NOTHING = {
  character_id: 'card-7.json',
  character_name: 'Ингрид',
  lorebook_ids: ['book-3.json', 'harbour.json', 'book-9.json', 'book-3.json'],
  scenario_id: 'scene-2.json',
  scenario_name: 'Шторм',
};

type Role = 'assistant' | 'user';

describe('the log of library records missing from a generated prompt', () => {
  const api = useTestApi({ fixture: 'smoke' });

  beforeEach(async () => {
    const worldsDir = path.join(api().dataRoot, 'worlds');
    await fs.mkdir(worldsDir, { recursive: true });
    await fs.writeFile(
      path.join(worldsDir, 'harbour.json'),
      JSON.stringify({ entries: [{ content: 'Маяк погас.', keys: ['маяк'] }], name: 'Гавань' }),
      'utf8',
    );
    await fs.writeFile(path.join(worldsDir, 'book-9.json'), '{"entries": [', 'utf8');
    await api().settings.useExternalProvider({ url: PROVIDER_URL });
    api().http.on('POST', `${PROVIDER_URL}/v1/chat/completions`, () => openAiChatCompletion('NO_CHANGES'));
  });

  async function storeChat(links: Record<string, unknown>, roles: readonly Role[]): Promise<void> {
    const chatsDir = path.join(api().dataRoot, 'chats', '_no_character_');
    const header = {
      chat_metadata: { createdAt: '2026-01-01T00:00:00.000Z', title: 'Ночная гавань' },
      user_name: 'Вера',
      ...links,
    };
    const messages = roles.map((role, index) => ({
      is_user: role === 'user',
      mes: `Ход ${index}: где маяк?`,
      name: role === 'user' ? 'Вера' : 'Ингрид',
      send_date: `2026-01-01T00:00:0${index}.000Z`,
    }));
    await fs.mkdir(chatsDir, { recursive: true });
    await fs.writeFile(
      path.join(chatsDir, `${CHAT_ID}.jsonl`),
      [header, ...messages].map((line) => `${JSON.stringify(line)}\n`).join(''),
      'utf8',
    );
  }

  async function send(method: 'POST' | 'PUT', url: string, payload: Record<string, unknown>, status: number) {
    const response = await api().app.inject({ method, payload, url });
    expect(response.statusCode, response.body).toBe(status);

    return response;
  }

  async function runWaited(url: string, payload: Record<string, unknown> = {}): Promise<void> {
    await send('POST', url, { chatId: CHAT_ID, ...payload }, 200);
  }

  async function runJob(url: string, payload: Record<string, unknown> = {}): Promise<void> {
    const started = await send('POST', url, { chatId: CHAT_ID, ...payload }, 202);
    const { job } = StartChatReplyGenerationJobResponseSchema.parse(started.json());
    await waitForGenerationJob(api(), job.id, 'completed');
  }

  async function refreshWorldNotes(): Promise<void> {
    await send('PUT', `/api/chats/${CHAT_ID}/world-notes/enabled`, { enabled: true }, 200);
    await send('POST', `/api/generation/world-notes/${CHAT_ID}/refresh`, {}, 202);
    const status = await waitForWorldNotesUpdate(api().modules.generation.worldNotesUpdates, CHAT_ID);
    expect(status.state).toBe('idle');
  }

  function warnings(): LogLine[] {
    return api().logs.lines.filter((line) => line.level === 'warn');
  }

  function missingReferenceWarnings(): LogLine[] {
    return warnings().filter((line) => 'missingReferences' in line);
  }

  it.each<{ operation: string; roles: Role[]; run: () => Promise<void> }>([
    {
      operation: 'a reply that is waited for',
      roles: [],
      run: () => runWaited('/api/generation/chat-reply', { message: 'Где маяк?' }),
    },
    { operation: 'a reply job', roles: [], run: () => runJob(JOBS_URL, { message: 'Где маяк?' }) },
    { operation: 'an answer', roles: ['user'], run: () => runJob(JOBS_URL, { mode: 'answer' }) },
    { operation: 'a continuation', roles: ['user', 'assistant'], run: () => runJob(JOBS_URL, { mode: 'continue' }) },
    { operation: 'a regeneration', roles: ['user', 'assistant'], run: () => runJob(`${JOBS_URL}/regenerate`) },
    { operation: 'a first message', roles: [], run: () => runWaited('/api/generation/first-message') },
  ])('$operation warns once, with the ids of the records it goes without', async ({ roles, run }) => {
    await storeChat(LINKS_TO_NOTHING, roles);

    await run();

    expect(missingReferenceWarnings()).toEqual([
      expect.objectContaining({ chatId: CHAT_ID, missingReferences: MISSING_REFERENCES }),
    ]);
  });

  it('names no person, no title and no chat text, and does not repeat the words of the store about a damaged file', async () => {
    await storeChat(LINKS_TO_NOTHING, ['user']);

    await runJob(JOBS_URL, { mode: 'answer' });

    const [storeWarning, generationWarning, ...others] = warnings();
    expect(others).toEqual([]);
    expect(storeWarning).toMatchObject({ fileName: 'book-9.json' });
    expect(generationWarning).toMatchObject({ missingReferences: MISSING_REFERENCES });
    expect(generationWarning?.msg).not.toBe(storeWarning?.msg);
    expect(JSON.stringify(generationWarning)).not.toMatch(/[а-яё]/iu);
  });

  it.each<{ operation: string; run: () => Promise<void> }>([
    { operation: 'the preview', run: () => runWaited('/api/generation/chat-reply-preview') },
    { operation: 'a world notes update', run: refreshWorldNotes },
  ])('$operation does not warn', async ({ run }) => {
    await storeChat(LINKS_TO_NOTHING, ['user', 'assistant']);

    await run();

    expect(missingReferenceWarnings()).toEqual([]);
  });

  it('a chat whose links all resolve, or that only names its character, gets no warning', async () => {
    await storeChat({ character_name: 'Ингрид', lorebook_ids: ['harbour.json'] }, ['user']);

    await runJob(JOBS_URL, { mode: 'answer' });

    expect(warnings()).toEqual([]);
  });
});
