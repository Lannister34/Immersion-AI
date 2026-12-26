import {
  type ChatGenerationSettingsDto,
  ChatGenerationSettingsDtoSchema,
  type ChatSessionDto,
  type ChatSystemPromptOriginDto,
} from '@immersion/contracts/chats';
import { useQuery } from '@tanstack/react-query';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { buildChatSession } from '../../../test-support/chat-session-fixture';
import { createDeferred } from '../../../test-support/create-deferred';
import type { TestProvidersOptions } from '../../../test-support/create-test-providers';
import { createTestQueryClient } from '../../../test-support/create-test-query-client';
import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { EMPTY_CHAT_DRAFT } from '../drafts/chat-draft';
import { createChatDraftStore } from '../drafts/chat-draft-store';
import { rereadChatSession } from '../queries/chat-session-cache';
import { chatSessionQueryKey, chatSessionQueryOptions } from '../queries/chat-session-query';
import { CONSTRUCTOR_SYSTEM_PROMPT, type SystemPromptChoice } from '../view-models/system-prompt-choice';
import { useAutoSavedGenerationSettings } from './use-auto-saved-generation-settings';

const SETTINGS: ChatGenerationSettingsDto = {
  additionalInstructions: null,
  samplerPresetId: null,
  sampling: {
    contextTrimStrategy: null,
    maxContextLength: null,
    maxTokens: null,
    minP: null,
    presencePenalty: null,
    repeatPenalty: null,
    repeatPenaltyRange: null,
    temperature: null,
    topK: null,
    topP: null,
  },
  systemPrompt: null,
  systemPromptOrigin: null,
};

const ORIGIN: ChatSystemPromptOriginDto = {
  baselineRevision: '0123456789abcdef',
  baselineText: 'Ты ведущий.',
  promptId: 'Ведущий.json',
};

function recordSavedSettings(): unknown[] {
  const bodies: unknown[] = [];
  stubFetch().mockImplementation((_input, init) => {
    if (typeof init?.body === 'string') bodies.push(JSON.parse(init.body));
    return Promise.resolve(Response.json({ code: 'not_stubbed', message: 'not stubbed' }, { status: 500 }));
  });
  return bodies;
}

async function renderForm() {
  return renderHookWithProviders(() => useAutoSavedGenerationSettings('chat-1', SETTINGS));
}

describe('useAutoSavedGenerationSettings', () => {
  it('saves a library copy with its origin, keeping even a blank text linked', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();

    act(() => result.current.replaceSystemPrompt({ kind: 'library', origin: ORIGIN, text: '' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ systemPrompt: '', systemPromptOrigin: ORIGIN });
  });

  it('goes back to the constructor by dropping both the text and the origin', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();

    act(() => result.current.replaceSystemPrompt(CONSTRUCTOR_SYSTEM_PROMPT));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ systemPrompt: null, systemPromptOrigin: null });
  });

  it('relinks to a saved prompt while keeping the text typed meanwhile', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();

    act(() => result.current.setSystemPrompt('Правка', { immediate: true }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    act(() => result.current.relinkSystemPrompt(ORIGIN, { kind: 'manual', text: 'Правка' }));

    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toMatchObject({ systemPrompt: 'Правка', systemPromptOrigin: ORIGIN });
  });

  it('drops a relink whose chat moved to another source meanwhile', async () => {
    const copy: SystemPromptChoice = { kind: 'library', origin: ORIGIN, text: 'Копия' };
    const bodies = recordSavedSettings();
    const { result } = await renderForm();

    act(() => result.current.replaceSystemPrompt(copy));
    await waitFor(() => expect(bodies).toHaveLength(1));
    act(() => result.current.replaceSystemPrompt(CONSTRUCTOR_SYSTEM_PROMPT));
    await waitFor(() => expect(bodies).toHaveLength(2));
    act(() => result.current.relinkSystemPrompt({ ...ORIGIN, baselineRevision: 'ffffffffffffffff' }, copy));

    expect(result.current.draft.prompt).toEqual(CONSTRUCTOR_SYSTEM_PROMPT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bodies).toHaveLength(2);
  });

  it('drops a library copy when the chat prompt changed after it was asked for', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();
    act(() => result.current.setSystemPrompt('Свой текст', { immediate: true }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    act(() =>
      result.current.replaceSystemPrompt(
        { kind: 'library', origin: ORIGIN, text: 'Из библиотеки' },
        CONSTRUCTOR_SYSTEM_PROMPT,
      ),
    );

    expect(result.current.draft.prompt).toEqual({ kind: 'manual', text: 'Свой текст' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bodies).toHaveLength(1);
  });

  it('drops a relink after a hand-written prompt saved as new was replaced by the constructor', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();

    act(() => result.current.setSystemPrompt('Свой текст', { immediate: true }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    const startedFrom: SystemPromptChoice = { kind: 'manual', text: 'Свой текст' };
    act(() => result.current.replaceSystemPrompt(CONSTRUCTOR_SYSTEM_PROMPT));
    await waitFor(() => expect(bodies).toHaveLength(2));
    act(() => result.current.relinkSystemPrompt(ORIGIN, startedFrom));

    expect(result.current.draft.prompt).toEqual(CONSTRUCTOR_SYSTEM_PROMPT);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bodies).toHaveLength(2);
  });

  it('drops a relink of a hand-written prompt that was emptied while it was saved as new', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();

    act(() => result.current.setSystemPrompt('', { immediate: true }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    act(() => result.current.relinkSystemPrompt(ORIGIN, { kind: 'manual', text: 'Свой текст' }));

    expect(result.current.draft.prompt).toEqual({ kind: 'manual', text: '' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bodies).toHaveLength(1);
  });

  it('keeps text typed but not yet sent when a re-read after another failed write brings other settings', async () => {
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(chatSessionQueryKey('chat-1'), buildChatSession('chat-1', ['Привет']));
    stubFetch().mockImplementation(async () =>
      Response.json({
        ...buildChatSession('chat-1', ['Привет']),
        generationSettings: { ...SETTINGS, additionalInstructions: 'Из другой вкладки' },
      }),
    );
    const { result } = await renderHookWithProviders(
      () => {
        const { data } = useQuery({ ...chatSessionQueryOptions('chat-1'), staleTime: 60_000 });
        return {
          form: useAutoSavedGenerationSettings('chat-1', data?.generationSettings ?? SETTINGS),
          saved: data?.generationSettings.additionalInstructions,
        };
      },
      { queryClient },
    );

    act(() => result.current.form.setAdditionalInstructions('Пиши короче'));
    await act(() => rereadChatSession(queryClient, 'chat-1'));

    await waitFor(() => expect(result.current.saved).toBe('Из другой вкладки'));
    expect(result.current.form.draft.additionalInstructions).toBe('Пиши короче');
  });

  it('does not undo its own save by an older copy of the settings that was read while the save ran', async () => {
    const session = buildChatSession('chat-1', ['Привет']);
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(chatSessionQueryKey('chat-1'), session);
    const firstAnswer = createDeferred<void>();
    const saves: ChatGenerationSettingsDto[] = [];
    let reads = 0;
    stubFetch().mockImplementation(async (_input, init) => {
      if (init?.method !== 'PUT') {
        reads += 1;
        if (reads > 1) return new Promise<Response>(() => {});
        return Response.json({
          ...session,
          generationSettings: { ...SETTINGS, additionalInstructions: 'С телефона' },
        });
      }
      const generationSettings = ChatGenerationSettingsDtoSchema.parse(JSON.parse(String(init.body)));
      saves.push(generationSettings);
      if (saves.length === 1) await firstAnswer.promise;
      return Response.json({ ...session, generationSettings });
    });
    const { result } = await renderHookWithProviders(
      () => {
        const { data } = useQuery({ ...chatSessionQueryOptions('chat-1'), staleTime: 60_000 });
        return {
          form: useAutoSavedGenerationSettings('chat-1', data?.generationSettings ?? SETTINGS),
          saved: data?.generationSettings.additionalInstructions,
        };
      },
      { queryClient },
    );

    act(() => result.current.form.setSamplerPreset({ kind: 'pinned', presetId: 'preset-1' }));
    await waitFor(() => expect(saves).toHaveLength(1));
    await act(() => rereadChatSession(queryClient, 'chat-1'));
    await waitFor(() => expect(result.current.saved).toBe('С телефона'));
    act(() => result.current.form.setSampling('temperature', '0.5', { immediate: true }));
    firstAnswer.resolve();

    await waitFor(() => expect(saves).toHaveLength(2));
    expect(saves[1]).toMatchObject({ samplerPresetId: 'preset-1', sampling: { temperature: 0.5 } });
  });

  describe('when another tab pins a preset while a save made here is still waiting for its answer', () => {
    const PINNED_ELSEWHERE = { kind: 'pinned', presetId: 'preset-elsewhere' };

    async function openPanelOnSharedChat() {
      const session = buildChatSession('chat-1', ['Привет']);
      const queryClient = createTestQueryClient();
      queryClient.setQueryData(chatSessionQueryKey('chat-1'), session);
      const answer = createDeferred<void>();
      const rereadAfterAnswer = createDeferred<void>();
      const saves: ChatGenerationSettingsDto[] = [];
      let stored = SETTINGS;
      let isAnswered = false;
      stubFetch().mockImplementation(async (_input, init) => {
        if (init?.method !== 'PUT') {
          if (isAnswered) await rereadAfterAnswer.promise;
          return Response.json({ ...session, generationSettings: stored });
        }
        const generationSettings = ChatGenerationSettingsDtoSchema.parse(JSON.parse(String(init.body)));
        saves.push(generationSettings);
        stored = generationSettings;
        if (saves.length === 1) {
          await answer.promise;
          isAnswered = true;
        }
        return Response.json({ ...session, generationSettings });
      });
      const { result } = await renderHookWithProviders(
        () => {
          const { data } = useQuery({ ...chatSessionQueryOptions('chat-1'), staleTime: 60_000 });
          return {
            form: useAutoSavedGenerationSettings('chat-1', data?.generationSettings ?? SETTINGS),
            saved: data?.generationSettings,
          };
        },
        { queryClient },
      );

      act(() => result.current.form.setSampling('temperature', '0.5', { immediate: true }));
      await waitFor(() => expect(saves).toHaveLength(1));
      stored = { ...stored, samplerPresetId: PINNED_ELSEWHERE.presetId };
      await act(() => rereadChatSession(queryClient, 'chat-1'));
      await waitFor(() => expect(result.current.saved?.samplerPresetId).toBe(PINNED_ELSEWHERE.presetId));

      return { answer, queryClient, rereadAfterAnswer, result, saves };
    }

    it('shows that pin after the re-read, although it brings the settings already seen, and keeps it in the next save', async () => {
      const { answer, rereadAfterAnswer, result, saves } = await openPanelOnSharedChat();

      answer.resolve();
      rereadAfterAnswer.resolve();
      await waitFor(() => expect(result.current.form.draft.preset).toEqual(PINNED_ELSEWHERE));
      expect(result.current.form.draft.sampling.temperature).toBe('0.5');
      act(() => result.current.form.setAdditionalInstructions('Пиши короче'));

      await waitFor(() => expect(saves).toHaveLength(2));
      expect(saves[1]).toMatchObject({
        additionalInstructions: 'Пиши короче',
        samplerPresetId: PINNED_ELSEWHERE.presetId,
        sampling: { temperature: 0.5 },
      });
    });

    it('keeps that pin in a save of text typed before the re-read finished', async () => {
      const { answer, queryClient, rereadAfterAnswer, result, saves } = await openPanelOnSharedChat();
      const isRereading = () => queryClient.getQueryState(chatSessionQueryKey('chat-1'))?.fetchStatus === 'fetching';

      answer.resolve();
      await waitFor(() => expect(isRereading()).toBe(true));
      act(() => result.current.form.setAdditionalInstructions('Пиши короче'));
      rereadAfterAnswer.resolve();

      await waitFor(() => expect(saves).toHaveLength(2));
      expect(saves[1]).toMatchObject({
        additionalInstructions: 'Пиши короче',
        samplerPresetId: PINNED_ELSEWHERE.presetId,
      });
    });

    it('keeps that pin in an edit that waited for the answer and is saved before the re-read finished', async () => {
      const { answer, result, saves } = await openPanelOnSharedChat();

      act(() => result.current.form.setSampling('topP', '0.9', { immediate: true }));
      answer.resolve();

      await waitFor(() => expect(saves).toHaveLength(2));
      expect(saves[1]).toMatchObject({
        samplerPresetId: PINNED_ELSEWHERE.presetId,
        sampling: { temperature: 0.5, topP: 0.9 },
      });
    });

    it('keeps that pin in an edit made after the answer and saved before the re-read finished', async () => {
      const { answer, queryClient, result, saves } = await openPanelOnSharedChat();
      const isRereading = () => queryClient.getQueryState(chatSessionQueryKey('chat-1'))?.fetchStatus === 'fetching';

      answer.resolve();
      await waitFor(() => expect(isRereading()).toBe(true));
      act(() => result.current.form.setSampling('topP', '0.9', { immediate: true }));

      await waitFor(() => expect(saves).toHaveLength(2));
      expect(saves[1]).toMatchObject({
        samplerPresetId: PINNED_ELSEWHERE.presetId,
        sampling: { temperature: 0.5, topP: 0.9 },
      });
    });

    it('lets a preset chosen here meanwhile win over that pin', async () => {
      const { answer, result, saves } = await openPanelOnSharedChat();

      act(() => result.current.form.setSamplerPreset({ kind: 'pinned', presetId: 'preset-here' }));
      answer.resolve();

      await waitFor(() => expect(saves).toHaveLength(2));
      expect(saves[1]).toMatchObject({ samplerPresetId: 'preset-here', sampling: { temperature: 0.5 } });
    });
  });

  describe('when the server refuses the settings', () => {
    const REFUSAL = 'Ошибка в поле «Итоговый промпт» этого чата: блок {{#if …}} не закрыт — добавьте {{/if}}.';
    const MALFORMED = 'Ты ведущий. {{#if user}}';
    const MALFORMED_PROMPT: SystemPromptChoice = { kind: 'manual', text: MALFORMED };

    function sessionWith(settings: ChatGenerationSettingsDto): ChatSessionDto {
      return { ...buildChatSession('chat-1', ['Привет']), generationSettings: settings };
    }

    function stubSavingServer(firstAnswer: Promise<void> = Promise.resolve()) {
      const saves: ChatGenerationSettingsDto[] = [];
      let stored = SETTINGS;
      stubFetch().mockImplementation(async (_input, init) => {
        if (init?.method !== 'PUT') return Response.json(sessionWith(stored));
        const settings = ChatGenerationSettingsDtoSchema.parse(JSON.parse(String(init.body)));
        saves.push(settings);
        if (saves.length === 1) await firstAnswer;
        if (settings.systemPrompt === MALFORMED) {
          return Response.json({ code: 'invalid_prompt_template', message: REFUSAL }, { status: 422 });
        }
        stored = settings;
        return Response.json(sessionWith(stored));
      });
      return {
        changeOnPhone: (changes: Partial<ChatGenerationSettingsDto>) => {
          stored = { ...stored, ...changes };
          return sessionWith(stored);
        },
        saves,
      };
    }

    async function openPanel(
      providers: Pick<TestProvidersOptions, 'chatDraftStore' | 'queryClient'> = {},
      session: ChatSessionDto = sessionWith(SETTINGS),
    ) {
      const queryClient = providers.queryClient ?? createTestQueryClient();
      queryClient.setQueryData(chatSessionQueryKey('chat-1'), session);
      return renderHookWithProviders(
        () => {
          const { data } = useQuery({ ...chatSessionQueryOptions('chat-1'), staleTime: 60_000 });
          return {
            form: useAutoSavedGenerationSettings('chat-1', data?.generationSettings ?? SETTINGS),
            saved: data?.generationSettings,
          };
        },
        { ...providers, queryClient },
      );
    }

    it('shows its reason, keeps the typed text and does not send it again', async () => {
      const { saves } = stubSavingServer();
      const { result } = await openPanel();
      vi.useFakeTimers();
      onTestFinished(() => {
        vi.useRealTimers();
      });

      act(() => result.current.form.setSystemPrompt(MALFORMED));
      await act(() => vi.advanceTimersByTimeAsync(60_000));

      expect(result.current.form.saveError).toBe(REFUSAL);
      expect(result.current.form.draft.prompt).toEqual(MALFORMED_PROMPT);
      expect(saves).toHaveLength(1);
    });

    it('keeps text typed while an earlier save was still running, although that save brought other settings', async () => {
      const firstSave = createDeferred<void>();
      const { saves } = stubSavingServer(firstSave.promise);
      const { result } = await openPanel();

      act(() => result.current.form.setSamplerPreset({ kind: 'pinned', presetId: 'preset-1' }));
      await waitFor(() => expect(saves).toHaveLength(1));
      act(() => result.current.form.setSystemPrompt(MALFORMED, { immediate: true }));
      firstSave.resolve();

      await waitFor(() => expect(result.current.form.saveError).toBe(REFUSAL));
      expect(result.current.saved?.samplerPresetId).toBe('preset-1');
      expect(result.current.form.draft).toMatchObject({
        preset: { kind: 'pinned', presetId: 'preset-1' },
        prompt: MALFORMED_PROMPT,
      });
    });

    it('brings the text and the reason back when the panel is closed and opened again', async () => {
      const { saves } = stubSavingServer();
      const chatDraftStore = createChatDraftStore();
      const first = await openPanel({ chatDraftStore });

      act(() => first.result.current.form.setSystemPrompt(MALFORMED, { immediate: true }));
      await waitFor(() => expect(saves).toHaveLength(1));
      first.unmount();
      await waitFor(() => expect(chatDraftStore.read('chat-1').refusedSettings).not.toBeNull());
      const second = await openPanel({ chatDraftStore });

      expect(second.result.current.form.draft.prompt).toEqual(MALFORMED_PROMPT);
      expect(second.result.current.form.saveError).toBe(REFUSAL);
      expect(saves).toHaveLength(1);
    });

    it('shows a refusal that arrived after the panel was closed and opened again', async () => {
      const answer = createDeferred<void>();
      const { saves } = stubSavingServer(answer.promise);
      const chatDraftStore = createChatDraftStore();
      const first = await openPanel({ chatDraftStore });
      act(() => first.result.current.form.setSystemPrompt(MALFORMED, { immediate: true }));
      await waitFor(() => expect(saves).toHaveLength(1));
      first.unmount();

      const second = await openPanel({ chatDraftStore });
      answer.resolve();

      await waitFor(() => expect(second.result.current.form.saveError).toBe(REFUSAL));
      expect(second.result.current.form.draft.prompt).toEqual(MALFORMED_PROMPT);
    });

    it('takes settings changed on another device around the refused text and does not undo them', async () => {
      const server = stubSavingServer();
      const queryClient = createTestQueryClient();
      const { result } = await openPanel({ queryClient });
      act(() => result.current.form.setSystemPrompt(MALFORMED, { immediate: true }));
      await waitFor(() => expect(result.current.form.saveError).toBe(REFUSAL));

      server.changeOnPhone({ additionalInstructions: 'Короче.', samplerPresetId: 'preset-2' });
      await act(() => rereadChatSession(queryClient, 'chat-1'));
      await waitFor(() => expect(result.current.form.draft.preset).toEqual({ kind: 'pinned', presetId: 'preset-2' }));
      server.changeOnPhone({ samplerPresetId: 'preset-3' });
      await act(() => rereadChatSession(queryClient, 'chat-1'));

      await waitFor(() => expect(result.current.form.draft.preset).toEqual({ kind: 'pinned', presetId: 'preset-3' }));
      expect(result.current.form.draft).toMatchObject({ additionalInstructions: 'Короче.', prompt: MALFORMED_PROMPT });
      expect(result.current.form.saveError).toBe(REFUSAL);

      act(() => result.current.form.setSystemPrompt('Ты ведущий.', { immediate: true }));
      await waitFor(() => expect(result.current.form.saveError).toBeNull());
      expect(server.saves.at(-1)).toEqual({
        ...SETTINGS,
        additionalInstructions: 'Короче.',
        samplerPresetId: 'preset-3',
        systemPrompt: 'Ты ведущий.',
      });
    });

    it('opens on newer server settings with only the refused text laid over them', async () => {
      const firstSave = createDeferred<void>();
      const server = stubSavingServer(firstSave.promise);
      const chatDraftStore = createChatDraftStore();
      const first = await openPanel({ chatDraftStore });
      act(() => first.result.current.form.setSamplerPreset({ kind: 'pinned', presetId: 'preset-1' }));
      await waitFor(() => expect(server.saves).toHaveLength(1));
      act(() => first.result.current.form.setSystemPrompt(MALFORMED, { immediate: true }));
      firstSave.resolve();
      await waitFor(() => expect(first.result.current.form.saveError).toBe(REFUSAL));
      first.unmount();

      const second = await openPanel({ chatDraftStore }, server.changeOnPhone({ samplerPresetId: 'preset-2' }));

      expect(second.result.current.form.draft).toMatchObject({
        preset: { kind: 'pinned', presetId: 'preset-2' },
        prompt: MALFORMED_PROMPT,
      });
    });

    it('forgets the refusal once the corrected text is saved', async () => {
      stubSavingServer();
      const chatDraftStore = createChatDraftStore();
      const { result } = await openPanel({ chatDraftStore });
      const corrected = `${MALFORMED}{{user}}{{/if}}`;

      act(() => result.current.form.setSystemPrompt(MALFORMED, { immediate: true }));
      await waitFor(() => expect(result.current.form.saveError).toBe(REFUSAL));
      act(() => result.current.form.setSystemPrompt(corrected, { immediate: true }));

      await waitFor(() => expect(result.current.saved?.systemPrompt).toBe(corrected));
      expect(result.current.form.saveError).toBeNull();
      expect(result.current.form.draft.prompt).toEqual({ kind: 'manual', text: corrected });
      expect(chatDraftStore.read('chat-1')).toBe(EMPTY_CHAT_DRAFT);
    });
  });
});
