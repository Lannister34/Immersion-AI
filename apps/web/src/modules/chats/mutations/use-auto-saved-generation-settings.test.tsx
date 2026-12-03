import type { ChatGenerationSettingsDto, ChatSystemPromptOriginDto } from '@immersion/contracts/chats';
import { act, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { renderHookWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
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

    act(() => result.current.replaceSystemPrompt('', ORIGIN));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ systemPrompt: '', systemPromptOrigin: ORIGIN });
  });

  it('goes back to the constructor by clearing both the text and the origin', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();

    act(() => result.current.replaceSystemPrompt('', null));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ systemPrompt: null, systemPromptOrigin: null });
  });

  it('relinks to a saved prompt while keeping the text typed meanwhile', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();

    act(() => result.current.setSystemPrompt('Правка', { immediate: true }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    act(() => result.current.relinkSystemPrompt(ORIGIN, { systemPrompt: 'Правка', systemPromptOrigin: null }));

    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toMatchObject({ systemPrompt: 'Правка', systemPromptOrigin: ORIGIN });
  });

  it('drops a relink whose chat moved to another source meanwhile', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();

    act(() => result.current.replaceSystemPrompt('Копия', ORIGIN));
    await waitFor(() => expect(bodies).toHaveLength(1));
    act(() => result.current.replaceSystemPrompt('', null));
    await waitFor(() => expect(bodies).toHaveLength(2));
    act(() =>
      result.current.relinkSystemPrompt(
        { ...ORIGIN, baselineRevision: 'ffffffffffffffff' },
        { systemPrompt: 'Копия', systemPromptOrigin: ORIGIN },
      ),
    );

    expect(result.current.draft).toMatchObject({ systemPrompt: '', systemPromptOrigin: null });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bodies).toHaveLength(2);
  });

  it('drops a library copy when the chat prompt changed after it was asked for', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();
    const startedFrom = { systemPrompt: '', systemPromptOrigin: null };

    act(() => result.current.setSystemPrompt('Свой текст', { immediate: true }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    act(() => result.current.replaceSystemPrompt('Из библиотеки', ORIGIN, startedFrom));

    expect(result.current.draft).toMatchObject({ systemPrompt: 'Свой текст', systemPromptOrigin: null });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bodies).toHaveLength(1);
  });

  it('drops a relink after a hand-written prompt saved as new was cleared back to the constructor', async () => {
    const bodies = recordSavedSettings();
    const { result } = await renderForm();

    act(() => result.current.setSystemPrompt('Свой текст', { immediate: true }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    const startedFrom = { systemPrompt: 'Свой текст', systemPromptOrigin: null };
    act(() => result.current.replaceSystemPrompt('', null));
    await waitFor(() => expect(bodies).toHaveLength(2));
    act(() => result.current.relinkSystemPrompt(ORIGIN, startedFrom));

    expect(result.current.draft).toMatchObject({ systemPrompt: '', systemPromptOrigin: null });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bodies).toHaveLength(2);
  });
});
