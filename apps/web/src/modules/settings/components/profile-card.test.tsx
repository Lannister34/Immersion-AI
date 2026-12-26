import type { SettingsOverviewResponse, SettingsProfile } from '@immersion/contracts/settings';
import { TEMPLATE_VARIABLE_ALIASES } from '@immersion/contracts/templates';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { offeredVariables } from '../../../test-support/offered-variables';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { settingsOverviewQueryKey } from '../queries/settings-overview-query';
import { SettingsScreen } from '../screens/settings-screen';

const PROFILE: SettingsProfile = {
  messageFormatting: { actionsItalic: true, quotesHighlighted: false },
  responseLanguage: 'ru',
  streamingEnabled: true,
  systemPromptTemplate: 'Отвечай за {{char}}.',
  thinkingEnabled: true,
  userName: 'Тестер',
  userPersona: 'Капитан',
};

interface ProfileServer {
  answerRefetch: () => void;
  answerSave: () => void;
  received: SettingsProfile[];
  stored: SettingsProfile;
}

interface ProfileServerOptions {
  failure?: string;
  holdsAnswers?: boolean;
  stored?: SettingsProfile;
}

function overviewOf(profile: SettingsProfile): SettingsOverviewResponse {
  return { profile, sampler: { activePresetId: '', modelBindingCount: 0, modelBindings: [], presets: [] } };
}

function createGate(): { open: () => void; opened: Promise<void> } {
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

function serveProfile({ failure, holdsAnswers = false, stored = PROFILE }: ProfileServerOptions = {}): ProfileServer {
  const saveAnswer = createGate();
  const refetchAnswer = createGate();
  const server: ProfileServer = {
    answerRefetch: refetchAnswer.open,
    answerSave: saveAnswer.open,
    received: [],
    stored,
  };
  if (!holdsAnswers) {
    saveAnswer.open();
    refetchAnswer.open();
  }

  stubFetch().mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.endsWith('/api/settings/overview')) {
      if (server.received.length > 0) await refetchAnswer.opened;
      return Response.json(overviewOf(server.stored));
    }
    if (url.endsWith('/api/settings/profile') && init?.method === 'PUT') {
      const command = JSON.parse(String(init.body)) as SettingsProfile;
      server.received.push(command);
      await saveAnswer.opened;
      if (failure) {
        return Response.json({ code: 'settings_write_failed', message: failure }, { status: 500 });
      }
      server.stored = command;
      return Response.json({ profile: command });
    }
    return new Promise<Response>(() => {});
  });
  return server;
}

async function openSettings(server: ProfileServer) {
  const view = await renderWithProviders(<SettingsScreen />);
  await waitFor(() => expect(nameInput().value).toBe(server.stored.userName));
  return view;
}

function nameInput(): HTMLInputElement {
  return screen.getByLabelText('Имя') as HTMLInputElement;
}

function personaInput(): HTMLTextAreaElement {
  return screen.getByLabelText('Описание персоны') as HTMLTextAreaElement;
}

function templateInput(): HTMLTextAreaElement {
  return screen.getByPlaceholderText(/Reply as/) as HTMLTextAreaElement;
}

function languageSelect(): HTMLSelectElement {
  return screen.getByLabelText('Язык ответа модели') as HTMLSelectElement;
}

function toggle(name: RegExp): HTMLInputElement {
  return screen.getByRole('checkbox', { name }) as HTMLInputElement;
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: /Сохранить профиль|Сохраняем…/ }) as HTMLButtonElement;
}

function type(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
}

describe('ProfileCard', () => {
  it('saves every field, with the system prompt that sits outside the form', async () => {
    const server = serveProfile();
    await openSettings(server);
    expect(saveButton().disabled).toBe(true);

    type(personaInput(), 'Боцман');
    type(templateInput(), 'Пиши кратко.');
    fireEvent.change(languageSelect(), { target: { value: 'none' } });
    fireEvent.click(toggle(/Стриминг ответа/));
    fireEvent.click(toggle(/Подсветка речи/));
    fireEvent.click(saveButton());

    await waitFor(() => expect(server.received).toHaveLength(1));
    expect(server.received[0]).toEqual({
      messageFormatting: { actionsItalic: true, quotesHighlighted: true },
      responseLanguage: 'none',
      streamingEnabled: false,
      systemPromptTemplate: 'Пиши кратко.',
      thinkingEnabled: true,
      userName: 'Тестер',
      userPersona: 'Боцман',
    });
    await screen.findByText('сохранено');
    expect(templateInput().value).toBe('Пиши кратко.');
    expect(templateInput().disabled).toBe(false);
  });

  it('a save that trims the name shows the saved name, a clean form and the saved note', async () => {
    const server = serveProfile();
    await openSettings(server);

    type(nameInput(), '  Тестер Два ');
    fireEvent.click(saveButton());

    await screen.findByText('сохранено');
    expect(nameInput().value).toBe('Тестер Два');
    expect(saveButton().disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Отменить' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('spaces typed around the saved name leave nothing to save', async () => {
    await openSettings(serveProfile());

    type(nameInput(), ' Тестер ');

    expect(saveButton().disabled).toBe(true);
  });

  it('hides the saved note at the next edit and returns it when the edit is discarded', async () => {
    await openSettings(serveProfile());
    type(nameInput(), 'Тестер Два');
    fireEvent.click(saveButton());
    await screen.findByText('сохранено');

    type(templateInput(), 'Другой шаблон');
    expect(screen.queryByText('сохранено')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Отменить' }));
    await screen.findByText('сохранено');
    expect(templateInput().value).toBe(PROFILE.systemPromptTemplate);
    expect(nameInput().value).toBe('Тестер Два');
  });

  it('explains an empty name on its field and does not save it', async () => {
    const server = serveProfile();
    await openSettings(server);

    type(nameInput(), '   ');
    fireEvent.click(saveButton());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Заполните поле');
    expect(nameInput().getAttribute('aria-describedby')).toBe(alert.id);
    expect(server.received).toEqual([]);
  });

  it('explains a stored system prompt over the length limit under its own field', async () => {
    const server = serveProfile({ stored: { ...PROFILE, systemPromptTemplate: 'я'.repeat(20_001) } });
    await openSettings(server);

    type(nameInput(), 'Тестер Два');
    fireEvent.click(saveButton());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent?.replace(/\s/gu, ' ')).toBe('Не длиннее 20000 символов');
    expect(templateInput().getAttribute('aria-describedby')).toBe(alert.id);
    expect(server.received).toEqual([]);
  });

  it('explains a stored persona over the length limit under its own field and moves the focus there', async () => {
    const server = serveProfile({ stored: { ...PROFILE, userPersona: 'я'.repeat(20_001) } });
    await openSettings(server);

    type(nameInput(), 'Тестер Два');
    fireEvent.click(saveButton());

    const alert = await screen.findByRole('alert');
    expect(personaInput().getAttribute('aria-describedby')).toBe(alert.id);
    expect(personaInput().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(personaInput());
    expect(server.received).toEqual([]);
  });

  it('offers every variable for the system prompt, and all but itself for the persona', async () => {
    await openSettings(serveProfile());

    const all = TEMPLATE_VARIABLE_ALIASES.map((alias) => `{{${alias}}}`);
    expect(offeredVariables(templateInput())).toEqual(all);
    expect(offeredVariables(personaInput())).toEqual(all.filter((name) => name !== '{{userPersona}}'));
  });

  it('marks the variables that work in the system prompt and saves an inserted one', async () => {
    const server = serveProfile({ stored: { ...PROFILE, systemPromptTemplate: '{{User}} и {{scenario}}' } });
    const { container } = await openSettings(server);
    const card = container.querySelector<HTMLElement>('#prompts');
    if (card === null) throw new Error('The system prompt card is missing.');
    expect([...container.querySelectorAll('#prompts mark')].map(({ textContent }) => textContent)).toEqual([
      '{{scenario}}',
    ]);

    templateInput().setSelectionRange(0, '{{User}}'.length);
    fireEvent.click(within(card).getByRole('button', { name: '{{user}}' }));
    fireEvent.click(saveButton());

    await waitFor(() => expect(server.received).toHaveLength(1));
    expect(server.received[0]?.systemPromptTemplate).toBe('{{user}} и {{scenario}}');
  });

  it('keeps the draft and shows no saved note when the save fails', async () => {
    await openSettings(serveProfile({ failure: 'Диск переполнен.' }));

    type(nameInput(), 'Тестер Два');
    fireEvent.click(saveButton());

    expect((await screen.findByRole('alert')).textContent).toBe('Диск переполнен.');
    expect(screen.queryByText('сохранено')).toBeNull();
    expect(nameInput().value).toBe('Тестер Два');
    expect(saveButton().disabled).toBe(false);
  });

  it('keeps what the user changes while a save is in flight, even back to the old value', async () => {
    const server = serveProfile({ holdsAnswers: true });
    await openSettings(server);

    type(nameInput(), ' Новый ');
    fireEvent.click(toggle(/Показывать reasoning/));
    fireEvent.click(saveButton());
    await waitFor(() => expect(server.received).toHaveLength(1));
    expect(server.received[0]?.thinkingEnabled).toBe(false);

    fireEvent.click(toggle(/Показывать reasoning/));
    type(personaInput(), 'Боцман');
    server.answerSave();
    await screen.findByText('Н');
    server.answerRefetch();

    await waitFor(() => expect(saveButton().textContent).toBe('Сохранить профиль'));
    expect(nameInput().value).toBe('Новый');
    expect(personaInput().value).toBe('Боцман');
    expect(toggle(/Показывать reasoning/).checked).toBe(true);
    expect(saveButton().disabled).toBe(false);
    expect(screen.queryByText('сохранено')).toBeNull();
  });

  it('a refetch replaces the fields the user has not edited and keeps the edited one', async () => {
    const server = serveProfile();
    const view = await openSettings(server);

    type(templateInput(), 'Мой черновик');
    server.stored = { ...PROFILE, systemPromptTemplate: 'Чужой шаблон', userPersona: 'Юнга' };
    await act(() => view.queryClient.invalidateQueries({ queryKey: settingsOverviewQueryKey }));

    await waitFor(() => expect(personaInput().value).toBe('Юнга'));
    expect(templateInput().value).toBe('Мой черновик');
    expect(saveButton().disabled).toBe(false);
  });
});
