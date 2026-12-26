import {
  type ChatMessageDto,
  type ChatSessionDto,
  type ChatWorldNotesDto,
  WORLD_NOTES_PINNED_MAX_LENGTH,
  WORLD_NOTES_TEXT_MAX_LENGTH,
} from '@immersion/contracts/chats';
import { describe, expect, it } from 'vitest';

import { chatSessionFixture } from '../../test-support/chat-session-fixture.js';
import { samplerPresetFixture } from '../../test-support/sampler-preset-fixture.js';
import { settingsOverviewFixture } from '../../test-support/settings-overview-fixture.js';
import { disabledWorldNotes, enabledWorldNotes } from '../../test-support/world-notes-fixture.js';
import {
  type BuildChatReplyPromptInput,
  buildChatReplyPromptBundleWithTokenCounter,
  type ChatReplyPromptBundle,
} from './application/build-chat-reply-prompt.js';
import { heuristicTokenCounter } from './application/token-counter.js';
import { buildWorldNotesSection } from './application/world-notes-section.js';

const settings = settingsOverviewFixture({ profile: { responseLanguage: 'ru', userName: 'Вера' } });

const preset = samplerPresetFixture({ contextTrimStrategy: 'trim_start', maxTokens: 512 });

const GAME_MASTER_PROMPT = 'Ты — ведущий игры для {{user}}.';

function message(index: number, role: ChatMessageDto['role'], content: string): ChatMessageDto {
  return {
    attachments: [],
    content,
    createdAt: '2026-12-03T09:00:00.000Z',
    id: `chat-1:${index}`,
    reasoning: null,
    role,
    stoppedAtTokenLimit: false,
  };
}

function session(
  worldNotes: ChatWorldNotesDto,
  messages: ChatMessageDto[],
  systemPrompt: string | null,
): ChatSessionDto {
  return chatSessionFixture({ messages, systemPrompt, title: 'Маяк', userName: 'Вера', worldNotes });
}

function buildEstimatedBundle(input: BuildChatReplyPromptInput): Promise<ChatReplyPromptBundle> {
  return buildChatReplyPromptBundleWithTokenCounter(input, heuristicTokenCounter);
}

const NOTES = enabledWorldNotes({ pinned: 'Вера — археолог.', revision: 2, text: 'Ингрид — смотритель маяка 🌫️.' });
const TRANSCRIPT = [message(1, 'user', 'Картинка: маяк.'), message(2, 'assistant', 'Ингрид машет фонарём.')];

describe('world notes in the chat prompt', () => {
  it('puts pinned text and the notes right after a library prompt, in the one system message', async () => {
    const bundle = await buildEstimatedBundle({
      samplerPreset: preset,
      session: session(NOTES, TRANSCRIPT, GAME_MASTER_PROMPT),
      settings,
      subject: { mode: 'plain' },
    });

    expect(bundle.messages.map((entry) => entry.role)).toEqual(['system', 'user', 'assistant']);
    expect(bundle.messages[0]?.content).toBe(
      [
        'Ты — ведущий игры для Вера.',
        'World notes: background of this story that the messages do not show. Stay consistent with it. Let what is hidden show only through the story; never state it outright.',
        'Pinned by the user:\nВера — археолог.',
        'Notes:\nИнгрид — смотритель маяка 🌫️.',
      ].join('\n\n'),
    );
    expect(bundle.diagnostics.systemPromptText).toBe('Ты — ведущий игры для Вера.');
  });

  it('adds the notes after the whole assembled prompt in the constructor mode', async () => {
    const bundle = await buildEstimatedBundle({
      samplerPreset: preset,
      session: session(NOTES, TRANSCRIPT, null),
      settings,
      subject: {
        character: {
          description: 'Смотритель маяка.',
          mesExample: null,
          name: 'Ингрид',
          personality: null,
          systemPrompt: null,
        },
        mode: 'character',
        scene: null,
      },
    });
    const system = bundle.messages[0]?.content ?? '';

    expect(system.endsWith('Notes:\nИнгрид — смотритель маяка 🌫️.')).toBe(true);
    expect(system.indexOf('Answer in Russian')).toBeLessThan(system.indexOf('World notes:'));
    expect(bundle.diagnostics.systemPromptText).not.toContain('World notes');
  });

  it('sends the notes as the only system message when the chat has no system prompt', async () => {
    const chat = { ...session(NOTES, TRANSCRIPT, null), userName: 'Вера' };
    const bundle = await buildEstimatedBundle({
      samplerPreset: preset,
      session: chat,
      settings: { ...settings, profile: { ...settings.profile, responseLanguage: 'none' } },
      subject: { mode: 'plain' },
    });

    expect(bundle.messages[0]?.content.startsWith('World notes:')).toBe(true);
    expect(bundle.diagnostics.systemPromptText).toBeNull();
  });

  it.each([
    ['disabled notes', disabledWorldNotes()],
    ['enabled notes with nothing written yet', enabledWorldNotes({ pinned: '  ', text: '\n' })],
  ])('leaves %s out of the prompt and out of the token count', async (_name, worldNotes) => {
    const bundle = await buildEstimatedBundle({
      samplerPreset: preset,
      session: session(worldNotes, TRANSCRIPT, GAME_MASTER_PROMPT),
      settings,
      subject: { mode: 'plain' },
    });

    expect(bundle.messages[0]?.content).toBe('Ты — ведущий игры для Вера.');
    expect(bundle.diagnostics.tokenEstimate.worldNotes).toBe(0);
  });

  it('counts the notes inside the system tokens and reports their share', async () => {
    const without = await buildEstimatedBundle({
      samplerPreset: preset,
      session: session(disabledWorldNotes(), TRANSCRIPT, GAME_MASTER_PROMPT),
      settings,
      subject: { mode: 'plain' },
    });
    const withNotes = await buildEstimatedBundle({
      samplerPreset: preset,
      session: session(NOTES, TRANSCRIPT, GAME_MASTER_PROMPT),
      settings,
      subject: { mode: 'plain' },
    });

    expect(withNotes.diagnostics.tokenEstimate.worldNotes).toBeGreaterThan(0);
    expect(withNotes.diagnostics.tokenEstimate.system).toBeGreaterThan(without.diagnostics.tokenEstimate.system);
  });

  it('never trims notes at their caps with the history: old messages go first', async () => {
    const fullNotes = enabledWorldNotes({
      pinned: 'П'.repeat(WORLD_NOTES_PINNED_MAX_LENGTH),
      text: 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH),
    });
    const longTranscript = Array.from({ length: 40 }, (_, index) =>
      message(index + 1, index % 2 === 0 ? 'user' : 'assistant', `Реплика ${index + 1}: ${'слово '.repeat(60)}`),
    );
    const bundle = await buildEstimatedBundle({
      samplerPreset: { ...preset, maxContextLength: 4096 },
      session: session(fullNotes, longTranscript, GAME_MASTER_PROMPT),
      settings,
      subject: { mode: 'plain' },
    });

    expect(bundle.diagnostics.budgetStatus).toBe('trimmed');
    expect(bundle.messages[0]?.content).toContain('Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH));
    expect(bundle.messages.at(-1)?.content).toContain('Реплика 40');
    expect(bundle.messages.some((entry) => entry.content.includes('Реплика 1:'))).toBe(false);
  });

  it('reports a system prompt that no longer fits once the notes at their caps join it', async () => {
    const fullNotes = enabledWorldNotes({ text: 'Ж'.repeat(WORLD_NOTES_TEXT_MAX_LENGTH) });
    const smallWindow = { ...preset, maxContextLength: 1024, maxTokens: 256 };

    const bundle = await buildEstimatedBundle({
      samplerPreset: smallWindow,
      session: session(fullNotes, TRANSCRIPT, GAME_MASTER_PROMPT),
      settings,
      subject: { mode: 'plain' },
    });
    const withoutNotes = await buildEstimatedBundle({
      samplerPreset: smallWindow,
      session: session(disabledWorldNotes(), TRANSCRIPT, GAME_MASTER_PROMPT),
      settings,
      subject: { mode: 'plain' },
    });

    expect(bundle.diagnostics.budgetStatus).toBe('system-exceeds-budget');
    expect(withoutNotes.diagnostics.budgetStatus).toBe('fits');
  });

  it('builds no section for disabled or empty notes and trims what it shows', () => {
    expect(buildWorldNotesSection({ enabled: false, pinned: 'a', text: 'b' })).toBeNull();
    expect(buildWorldNotesSection({ enabled: true, pinned: '', text: '  ' })).toBeNull();
    expect(buildWorldNotesSection({ enabled: true, pinned: '', text: '  Остров.  ' })).toBe(
      'World notes: background of this story that the messages do not show. Stay consistent with it. Let what is hidden show only through the story; never state it outright.\n\nNotes:\nОстров.',
    );
  });
});
