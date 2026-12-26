import { type ChatGenerationSettingsDto, ChatGenerationSettingsDtoSchema } from '@immersion/contracts/chats';
import type { ModelPresetBindingDto, SettingsOverviewResponse } from '@immersion/contracts/settings';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { buildChatReplyPromptPreview } from '../../../test-support/chat-reply-prompt-preview-fixture';
import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { buildSamplerPreset } from '../../../test-support/sampler-preset-fixture';
import { stubFetch } from '../../../test-support/stub-fetch';
import { stubResizeObserver } from '../../../test-support/stub-resize-observer';
import { rereadChatSession } from '../queries/chat-session-cache';
import { useChatPanelStore } from '../store/chat-panel-store';
import { ChatSessionScreen } from './chat-session-screen';

const CHAT_ID = 'chat-1';
const MODEL = 'Автор/Квен-7B.gguf';
const ASSEMBLED = 'Собранный промпт ночной гавани.';
const EMPTIED_HINT = 'Промпт сохранится, когда в нём появится текст';
const ACTIVE_ID = 'inherit';
const BOUND_ID = 'для модели';
const BOUND_TO_MODEL: ModelPresetBindingDto = { modelName: MODEL, presetId: BOUND_ID };

const PRESETS = [
  buildSamplerPreset({ id: ACTIVE_ID, name: 'Основной' }),
  buildSamplerPreset({ id: BOUND_ID, name: 'Для модели', temperature: 1.4 }),
];

interface PanelServer {
  bindings: ModelPresetBindingDto[];
  overviewHeldBy: Promise<void> | null;
  previewHeldBy: Promise<void> | null;
  refusal: string | null;
  saves: ChatGenerationSettingsDto[];
  settings: ChatGenerationSettingsDto;
}

function overviewOf(bindings: ModelPresetBindingDto[]): SettingsOverviewResponse {
  return {
    profile: {
      messageFormatting: { actionsItalic: true, quotesHighlighted: true },
      responseLanguage: 'ru',
      streamingEnabled: true,
      systemPromptTemplate: '',
      thinkingEnabled: false,
      userName: 'Миша',
      userPersona: '',
    },
    sampler: {
      activePresetId: ACTIVE_ID,
      modelBindingCount: bindings.length,
      modelBindings: bindings,
      presets: PRESETS,
    },
  };
}

function previewOf({ bindings, settings }: PanelServer) {
  const preview = buildChatReplyPromptPreview({
    budgetStatus: 'fits',
    maxContextLength: 8192,
    maxTokens: 512,
    transcriptMessageCount: 1,
    trimmedMessageCount: 0,
  });
  const pinned = settings.samplerPresetId !== null;
  const boundPresetId = bindings.find((binding) => binding.modelName === MODEL)?.presetId ?? null;
  const usedId = settings.samplerPresetId ?? boundPresetId ?? ACTIVE_ID;
  const inheritedSource = boundPresetId === null ? 'active_preset' : 'model_binding';

  return {
    ...preview,
    diagnostics: { ...preview.diagnostics, systemPromptText: settings.systemPrompt ?? ASSEMBLED },
    effectiveSettings: {
      ...preview.effectiveSettings,
      inheritedSamplerPreset: { id: boundPresetId ?? ACTIVE_ID, source: inheritedSource },
      modelBindingPresetId: pinned ? null : boundPresetId,
      modelName: MODEL,
      samplerPresetId: usedId,
      samplerPresetName: PRESETS.find((preset) => preset.id === usedId)?.name ?? usedId,
      samplerPresetSource: pinned ? 'chat_preset' : inheritedSource,
    },
  };
}

function servePanel(
  settings: Partial<ChatGenerationSettingsDto> = {},
  overrides: Partial<Omit<PanelServer, 'saves' | 'settings'>> = {},
): PanelServer {
  const session = () => ({ ...buildChatSession(CHAT_ID, ['Привет']), generationSettings: server.settings });
  const server: PanelServer = {
    bindings: [],
    overviewHeldBy: null,
    previewHeldBy: null,
    refusal: null,
    ...overrides,
    saves: [],
    settings: { ...buildChatSession(CHAT_ID, []).generationSettings, ...settings },
  };

  stubFetch().mockImplementation(async (input, init) => {
    const { pathname } = new URL(String(input), 'http://web.test');
    switch (pathname) {
      case `/api/chats/${CHAT_ID}`:
        return Response.json(session());
      case `/api/chats/${CHAT_ID}/generation-settings`: {
        const saved = ChatGenerationSettingsDtoSchema.parse(JSON.parse(String(init?.body)));
        server.saves.push(saved);
        if (server.refusal !== null) {
          return Response.json({ code: 'refused', message: server.refusal }, { status: 422 });
        }
        server.settings = saved;
        return Response.json(session());
      }
      case '/api/settings/overview':
        await server.overviewHeldBy;
        return Response.json(overviewOf(server.bindings));
      case '/api/generation/chat-reply-preview':
        await server.previewHeldBy;
        return Response.json(previewOf(server));
      case '/api/prompt-library':
        return Response.json({ items: [] });
      default:
        return new Promise<Response>(() => {});
    }
  });
  stubResizeObserver();

  return server;
}

async function openChat() {
  const opened = await renderWithProviders(<ChatSessionScreen chatId={CHAT_ID} />, {
    initialPath: `/chat/${CHAT_ID}`,
  });
  await screen.findByText('Настройки чата');
  return opened;
}

function presetSelect(): HTMLSelectElement {
  return screen.getByRole<HTMLSelectElement>('combobox', { name: 'Предустановка' });
}

function presetLabels(): string[] {
  return Array.from(presetSelect().options, (option) => option.text);
}

function shownPreset(): string | undefined {
  return presetSelect().selectedOptions[0]?.text;
}

function choosePreset(label: string): void {
  const option = Array.from(presetSelect().options).find(({ text }) => text === label);
  if (!option) throw new Error(`No preset is offered as «${label}».`);
  fireEvent.change(presetSelect(), { target: { value: option.value } });
}

async function openFinalPrompt(shown: string): Promise<HTMLTextAreaElement> {
  fireEvent.click(screen.getByText('Контекст', { selector: '.rp__tab' }));
  fireEvent.click(screen.getByRole('button', { name: /Итоговый промпт/u }));
  const field = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Итоговый промпт' });
  await waitFor(() => expect(field.value).toBe(shown));
  return field;
}

function type(field: HTMLElement, value: string): void {
  fireEvent.change(field, { target: { value } });
}

describe('the preset choice in the chat panel', () => {
  beforeEach(() => {
    useChatPanelStore.setState(useChatPanelStore.getInitialState());
  });

  it('keeps a pinned preset apart from the one bound to the model, which the chat would inherit', async () => {
    servePanel({ samplerPresetId: ACTIVE_ID }, { bindings: [BOUND_TO_MODEL] });
    await openChat();

    await waitFor(() => expect(presetLabels()).toEqual(['Для модели — от модели', 'Основной', 'Для модели']));
    expect(shownPreset()).toBe('Основной');
  });

  it('pins the preset the chat inherits anyway, and shows it as pinned after a reload', async () => {
    const server = servePanel();
    const { unmount } = await openChat();
    await waitFor(() => expect(shownPreset()).toBe('Основной — из настроек'));

    choosePreset('Основной');

    await waitFor(() => expect(server.settings.samplerPresetId).toBe(ACTIVE_ID));
    expect(shownPreset()).toBe('Основной');
    unmount();
    await openChat();
    await waitFor(() => expect(presetLabels()).toEqual(['Основной — из настроек', 'Основной', 'Для модели']));
    expect(shownPreset()).toBe('Основной');
  });

  it('returns to the inherited preset by its option', async () => {
    const server = servePanel({ samplerPresetId: BOUND_ID }, { bindings: [BOUND_TO_MODEL] });
    await openChat();
    await waitFor(() => expect(shownPreset()).toBe('Для модели'));

    choosePreset('Для модели — от модели');

    await waitFor(() => expect(server.settings.samplerPresetId).toBeNull());
    expect(shownPreset()).toBe('Для модели — от модели');
  });

  it('names no inherited preset and shows none of its values until the preview tells the model', async () => {
    const answer = createDeferred<void>();
    servePanel({}, { bindings: [BOUND_TO_MODEL], previewHeldBy: answer.promise });
    await openChat();
    await waitFor(() => expect(presetLabels()).toContain('Для модели'));
    const temperature = () => document.querySelector<HTMLInputElement>('#chat-sampling-temperature')?.value;

    expect(presetLabels().join()).not.toMatch(/от модели|из настроек/u);
    expect(temperature()).toBe('');

    await act(async () => answer.resolve());

    await waitFor(() => expect(shownPreset()).toBe('Для модели — от модели'));
    expect(temperature()).toBe('1.4');
  });

  it('does not show a pinned preset as inherited while the list of presets is still loading', async () => {
    const answer = createDeferred<void>();
    servePanel({ samplerPresetId: BOUND_ID }, { overviewHeldBy: answer.promise });
    await openChat();

    expect(shownPreset()).toBe('Закреплена за чатом');

    await act(async () => answer.resolve());

    await waitFor(() => expect(shownPreset()).toBe('Для модели'));
  });

  it('keeps the preset another tab pinned while the user was typing here', async () => {
    const server = servePanel();
    const { queryClient } = await openChat();
    fireEvent.click(screen.getByText('Контекст', { selector: '.rp__tab' }));

    type(screen.getByLabelText('Дополнительные инструкции'), 'Пиши короче.');
    server.settings = { ...server.settings, samplerPresetId: BOUND_ID };
    await act(() => rereadChatSession(queryClient, CHAT_ID));

    await waitFor(() => expect(server.saves).toHaveLength(1));
    expect(server.settings).toMatchObject({ additionalInstructions: 'Пиши короче.', samplerPresetId: BOUND_ID });
  });

  it('keeps a pinned preset pinned when the server refuses another setting', async () => {
    const server = servePanel({ samplerPresetId: ACTIVE_ID }, { refusal: 'Блок {{#if}} не закрыт.' });
    const { unmount } = await openChat();
    type(await openFinalPrompt(ASSEMBLED), '{{#if user}}');
    await screen.findByText('Блок {{#if}} не закрыт.');

    unmount();
    useChatPanelStore.getState().setTab('model');
    await openChat();

    await waitFor(() => expect(presetLabels()).toContain('Основной — из настроек'));
    expect(shownPreset()).toBe('Основной');
    expect(server.saves).toMatchObject([{ samplerPresetId: ACTIVE_ID }]);
  });
});

describe('the final prompt in the chat panel', () => {
  beforeEach(() => {
    useChatPanelStore.setState(useChatPanelStore.getInitialState());
  });

  it('stays empty and manual when cleared, and saves the old prompt with other edits until text is typed', async () => {
    const server = servePanel({ systemPrompt: 'Ты капитан шхуны.' });
    await openChat();
    const field = await openFinalPrompt('Ты капитан шхуны.');

    type(field, '');

    expect(field.value).toBe('');
    expect(screen.getByText(EMPTIED_HINT)).toBeTruthy();
    type(screen.getByLabelText('Дополнительные инструкции'), 'Пиши короче.');
    await waitFor(() => expect(server.settings.additionalInstructions).toBe('Пиши короче.'));
    expect(server.settings.systemPrompt).toBe('Ты капитан шхуны.');
    await waitFor(() => expect(field.value).toBe(''));
    expect(screen.getByText(EMPTIED_HINT)).toBeTruthy();

    type(field, 'Ты смотритель маяка.');

    await waitFor(() => expect(server.settings.systemPrompt).toBe('Ты смотритель маяка.'));
    expect(screen.queryByText(EMPTIED_HINT)).toBeNull();
    expect(server.saves.map(({ systemPrompt }) => systemPrompt)).not.toContain('');
  });

  it('leaves the chat on the assembled prompt while the cleared field waits for text', async () => {
    const server = servePanel();
    await openChat();
    const field = await openFinalPrompt(ASSEMBLED);

    type(field, '   ');

    expect(field.value).toBe('   ');
    expect(screen.getByText(EMPTIED_HINT)).toBeTruthy();
    await waitFor(() => expect(server.saves).toHaveLength(1));
    expect(server.saves).toMatchObject([{ systemPrompt: null, systemPromptOrigin: null }]);
  });

  it('returns to the assembled prompt from a cleared field', async () => {
    const server = servePanel({ systemPrompt: 'Ты капитан шхуны.' });
    await openChat();
    const field = await openFinalPrompt('Ты капитан шхуны.');
    type(field, '');

    fireEvent.click(screen.getByRole('button', { name: 'Собрать заново' }));

    await waitFor(() => expect(server.settings.systemPrompt).toBeNull());
    await waitFor(() => expect(field.value).toBe(ASSEMBLED));
    expect(screen.queryByText(EMPTIED_HINT)).toBeNull();
  });
});
