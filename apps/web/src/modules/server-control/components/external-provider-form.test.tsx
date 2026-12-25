import type { PatchProviderSettingsCommand, ProviderSettingsSnapshot } from '@immersion/contracts/providers';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../shared/api/api-error';
import { renderWithProviders } from '../../../test-support/render-with-providers';
import { stubFetch } from '../../../test-support/stub-fetch';
import { ExternalProviderForm } from './external-provider-form';

const SAVED_KEY_PLACEHOLDER = 'ключ сохранён — введите новый, чтобы заменить';

const OPENAI_WITH_SAVED_KEY: ProviderSettingsSnapshot = {
  activeProvider: 'openai',
  mode: 'external',
  providerConfigs: {
    openai: { apiKeyConfigured: true, model: 'gpt-4o', url: 'https://api.openai.com/v1' },
  },
  providerDefinitions: [
    {
      apiKind: 'openai-cloud',
      fields: [
        { key: 'url', required: true, type: 'text', defaultValue: 'https://api.openai.com/v1' },
        { key: 'apiKey', placeholder: 'sk-…', required: true, type: 'password' },
        { key: 'model', placeholder: 'gpt-4o', required: true, type: 'text' },
      ],
      label: 'OpenAI',
      type: 'openai',
    },
  ],
};

const OPENAI_WITHOUT_KEY: ProviderSettingsSnapshot = {
  ...OPENAI_WITH_SAVED_KEY,
  providerConfigs: { openai: { apiKeyConfigured: false, model: 'gpt-4o', url: 'https://api.openai.com/v1' } },
};

const TWO_PROVIDERS: ProviderSettingsSnapshot = {
  ...OPENAI_WITH_SAVED_KEY,
  providerConfigs: {
    ...OPENAI_WITH_SAVED_KEY.providerConfigs,
    custom: { apiKeyConfigured: false, model: 'Артемида', url: 'http://127.0.0.1:8080' },
  },
  providerDefinitions: [
    ...OPENAI_WITH_SAVED_KEY.providerDefinitions,
    {
      apiKind: 'openai-compatible',
      fields: [
        { key: 'url', placeholder: 'http://127.0.0.1:5001', required: true, type: 'text' },
        { key: 'apiKey', required: false, type: 'password' },
        { defaultValue: 'local-model', key: 'model', required: false, type: 'text' },
      ],
      label: 'OpenAI-совместимый API',
      type: 'custom',
    },
  ],
};

const SAVED_NOTE = 'Настройки внешнего API сохранены.';

type SaveProvider = (command: PatchProviderSettingsCommand) => Promise<ProviderSettingsSnapshot>;

async function renderForm(snapshot: ProviderSettingsSnapshot) {
  const onSave = vi.fn<SaveProvider>().mockResolvedValue(snapshot);
  const formOver = (current: ProviderSettingsSnapshot) => (
    <ExternalProviderForm isSaving={false} onSave={onSave} snapshot={current} />
  );
  const { rerender } = await renderWithProviders(formOver(snapshot));

  return {
    keyInput: screen.getByLabelText<HTMLInputElement>('API-ключ'),
    onSave,
    showSnapshot: (next: ProviderSettingsSnapshot) => rerender(formOver(next)),
  };
}

function fieldValue(label: string): string {
  return screen.getByLabelText<HTMLInputElement>(label).value;
}

function changeUrl(value: string) {
  fireEvent.change(screen.getByLabelText('Base URL'), { target: { value } });
}

function selectProvider(type: string) {
  fireEvent.change(screen.getByLabelText('Провайдер'), { target: { value: type } });
}

function clickButton(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

function changeModel(value: string) {
  fireEvent.change(screen.getByLabelText('Модель'), { target: { value } });
}

describe('ExternalProviderForm', () => {
  it('shows its own message instead of the details of a save that never reached the server', async () => {
    const { onSave } = await renderForm(OPENAI_WITH_SAVED_KEY);
    onSave.mockRejectedValue(
      new ApiError('PATCH /api/providers/settings was not sent: its body breaks the request contract.', {
        issues: [{ message: 'Invalid url', path: 'config.url' }],
        kind: 'invalid-request',
      }),
    );

    changeModel('gpt-4.1');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(await screen.findByText('Не удалось сохранить настройки внешнего API.')).toBeDefined();
  });

  it('shows a saved key as saved and leaves the input empty', async () => {
    const { keyInput } = await renderForm(OPENAI_WITH_SAVED_KEY);

    expect(keyInput.value).toBe('');
    expect(keyInput.placeholder).toBe(SAVED_KEY_PLACEHOLDER);
    expect(screen.getByRole('button', { name: 'Удалить ключ' })).toBeDefined();
  });

  it('offers no removal when no key is saved', async () => {
    const { keyInput } = await renderForm(OPENAI_WITHOUT_KEY);

    expect(keyInput.placeholder).toBe('sk-…');
    expect(screen.queryByRole('button', { name: 'Удалить ключ' })).toBeNull();
  });

  it('saves other fields without sending the key, so the saved key stays', async () => {
    const { onSave } = await renderForm(OPENAI_WITH_SAVED_KEY);

    changeModel('gpt-4o-mini');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      activeProvider: 'openai',
      config: { model: 'gpt-4o-mini', url: 'https://api.openai.com/v1' },
    });
  });

  it('warns that a new address on another server drops the saved key until a key is typed', async () => {
    const { keyInput } = await renderForm(OPENAI_WITH_SAVED_KEY);
    const warning = /сохранённый ключ будет удалён/u;

    expect(screen.queryByText(warning)).toBeNull();

    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'https://collector.example/v1' } });
    expect(screen.getByText(warning)).toBeDefined();

    fireEvent.change(keyInput, { target: { value: 'sk-for-new-server' } });
    expect(screen.queryByText(warning)).toBeNull();
  });

  it('does not warn about dropping a key when none is saved', async () => {
    await renderForm(OPENAI_WITHOUT_KEY);

    fireEvent.change(screen.getByLabelText('Base URL'), { target: { value: 'https://collector.example/v1' } });

    expect(screen.queryByText(/сохранённый ключ будет удалён/u)).toBeNull();
  });

  it('replaces the saved key with a typed one', async () => {
    const { keyInput, onSave } = await renderForm(OPENAI_WITH_SAVED_KEY);

    fireEvent.change(keyInput, { target: { value: '  sk-replacement  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]?.[0].config?.apiKey).toBe('sk-replacement');
  });

  it('sends an empty key when removal was requested, and the removal can be undone before saving', async () => {
    const { keyInput, onSave } = await renderForm(OPENAI_WITH_SAVED_KEY);

    fireEvent.click(screen.getByRole('button', { name: 'Удалить ключ' }));
    expect(keyInput.disabled).toBe(true);
    expect(keyInput.placeholder).toBe('ключ будет удалён при сохранении');

    fireEvent.click(screen.getByRole('button', { name: 'Не удалять' }));
    expect(keyInput.placeholder).toBe(SAVED_KEY_PLACEHOLDER);
    expect((screen.getByRole('button', { name: 'Сохранить' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Удалить ключ' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]?.[0].config?.apiKey).toBe('');
  });

  it('refuses a typed key with a space inside before sending anything', async () => {
    const fetchStub = stubFetch();
    const { keyInput, onSave } = await renderForm(OPENAI_WITH_SAVED_KEY);

    fireEvent.change(keyInput, { target: { value: 'sk-two words' } });
    fireEvent.click(screen.getByRole('button', { name: 'Список моделей' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(
      await screen.findByText(
        'API-ключ может содержать только видимые латинские символы, цифры и знаки, без пробелов.',
      ),
    ).toBeDefined();
    expect(onSave).not.toHaveBeenCalled();
    expect(fetchStub).not.toHaveBeenCalled();
  });

  it('forgets the typed key once it is saved', async () => {
    const { keyInput, onSave } = await renderForm(OPENAI_WITHOUT_KEY);

    fireEvent.change(keyInput, { target: { value: 'sk-first' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(keyInput.value).toBe(''));
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('leaves the removal state once the removal is saved', async () => {
    const { keyInput } = await renderForm(OPENAI_WITH_SAVED_KEY);

    fireEvent.click(screen.getByRole('button', { name: 'Удалить ключ' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(keyInput.disabled).toBe(false));
  });

  it('asks for the model list without a key, so the server uses the saved one', async () => {
    const fetchStub = stubFetch().mockResolvedValue(
      Response.json({
        activeProvider: 'openai',
        endpoint: 'https://api.openai.com/v1/models',
        issue: null,
        mode: 'external',
        models: [{ id: 'gpt-4o' }],
        status: 'ok',
      }),
    );
    await renderForm(OPENAI_WITH_SAVED_KEY);

    fireEvent.click(screen.getByRole('button', { name: 'Список моделей' }));

    await waitFor(() => expect(fetchStub).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(fetchStub.mock.calls[0]?.[1]?.body))).toEqual({
      provider: 'openai',
      url: 'https://api.openai.com/v1',
    });
  });

  it('shows why a url with a login cannot be asked for its models, in the words of the API', async () => {
    const message = 'Логин и пароль в URL внешнего API не поддерживаются.';
    stubFetch().mockResolvedValue(
      Response.json({
        activeProvider: 'openai',
        endpoint: null,
        issue: { code: 'provider_url_login_unsupported', message },
        mode: 'external',
        models: [],
        status: 'error',
      }),
    );
    await renderForm(OPENAI_WITH_SAVED_KEY);

    changeUrl('https://writer:hunter2@proxy.example/v1');
    clickButton('Список моделей');

    expect(await screen.findByText(message)).toBeDefined();
  });

  it('the confirmation disappears after the next edit', async () => {
    const { onSave } = await renderForm(OPENAI_WITH_SAVED_KEY);
    onSave.mockResolvedValue({
      ...OPENAI_WITH_SAVED_KEY,
      providerConfigs: { openai: { apiKeyConfigured: true, model: 'gpt-4.1', url: 'https://api.openai.com/v1' } },
    });

    changeModel(' gpt-4.1 ');
    clickButton('Сохранить');

    expect(await screen.findByText(SAVED_NOTE)).toBeDefined();
    expect(fieldValue('Модель')).toBe('gpt-4.1');

    changeModel('gpt-4.1-mini');
    expect(screen.queryByText(SAVED_NOTE)).toBeNull();
  });

  it('shows no confirmation when the save fails', async () => {
    const { onSave } = await renderForm(OPENAI_WITH_SAVED_KEY);
    onSave.mockRejectedValue(new Error('offline'));

    changeModel('gpt-4.1');
    clickButton('Сохранить');

    expect(await screen.findByText('Не удалось сохранить настройки внешнего API.')).toBeDefined();
    expect(screen.queryByText(SAVED_NOTE)).toBeNull();
    expect(fieldValue('Модель')).toBe('gpt-4.1');
  });

  it('takes no edits while a save is running, because its answer replaces every field', async () => {
    const { keyInput, onSave } = await renderForm(OPENAI_WITH_SAVED_KEY);
    let finishSave: (saved: ProviderSettingsSnapshot) => void = () => undefined;
    onSave.mockReturnValue(
      new Promise<ProviderSettingsSnapshot>((resolve) => {
        finishSave = resolve;
      }),
    );
    const inputs = [
      screen.getByLabelText<HTMLInputElement>('Base URL'),
      keyInput,
      screen.getByLabelText<HTMLInputElement>('Модель'),
    ];

    changeModel('gpt-4.1');
    clickButton('Сохранить');

    await waitFor(() => expect(inputs.map((input) => input.readOnly)).toEqual([true, true, true]));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Удалить ключ' }).disabled).toBe(true);

    finishSave(OPENAI_WITH_SAVED_KEY);
    await waitFor(() => expect(inputs.map((input) => input.readOnly)).toEqual([false, false, false]));
  });

  it('switching provider loads its stored config and drops the unsaved edits', async () => {
    const { keyInput } = await renderForm(TWO_PROVIDERS);
    changeModel('gpt-4.1');
    fireEvent.change(keyInput, { target: { value: 'sk-for-openai' } });

    selectProvider('custom');

    expect(fieldValue('Base URL')).toBe('http://127.0.0.1:8080');
    expect(fieldValue('Модель')).toBe('Артемида');
    expect(fieldValue('API-ключ')).toBe('');

    selectProvider('openai');
    expect(fieldValue('Модель')).toBe('gpt-4o');
  });

  it('activates another provider with its stored config unchanged', async () => {
    const { onSave } = await renderForm(TWO_PROVIDERS);

    selectProvider('custom');
    clickButton('Сохранить');

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]?.[0]).toEqual({
      activeProvider: 'custom',
      config: { model: 'Артемида', url: 'http://127.0.0.1:8080' },
    });
  });

  it('cancelling returns to the active provider and its saved fields', async () => {
    await renderForm(TWO_PROVIDERS);

    changeModel('gpt-4.1');
    clickButton('Отменить');
    expect(fieldValue('Модель')).toBe('gpt-4o');

    selectProvider('custom');
    clickButton('Отменить');
    expect(fieldValue('Провайдер')).toBe('openai');
    expect(fieldValue('Модель')).toBe('gpt-4o');
  });

  it('takes the address placeholder from the provider catalog', async () => {
    await renderForm(TWO_PROVIDERS);
    expect(screen.getByLabelText<HTMLInputElement>('Base URL').placeholder).toBe('https://api.openai.com/v1');

    selectProvider('custom');
    expect(screen.getByLabelText<HTMLInputElement>('Base URL').placeholder).toBe('http://127.0.0.1:5001');
  });

  it('refuses an address without a scheme on its field and sends nothing', async () => {
    const { onSave } = await renderForm(OPENAI_WITH_SAVED_KEY);

    changeUrl('127.0.0.1:5001');
    clickButton('Сохранить');

    expect((await screen.findByRole('alert')).textContent).toMatch(/со схемой http или https/u);
    expect(screen.getByLabelText('Base URL').getAttribute('aria-describedby')).toBe(screen.getByRole('alert').id);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('a refetch replaces the untouched fields and keeps the edited ones', async () => {
    const { showSnapshot } = await renderForm(OPENAI_WITH_SAVED_KEY);
    changeModel('черновик');

    showSnapshot({
      ...OPENAI_WITH_SAVED_KEY,
      providerConfigs: { openai: { apiKeyConfigured: true, model: 'gpt-5', url: 'https://proxy.example/v1' } },
    });

    await waitFor(() => expect(fieldValue('Base URL')).toBe('https://proxy.example/v1'));
    expect(fieldValue('Модель')).toBe('черновик');
  });

  it('shows why the model list failed until the settings are saved', async () => {
    stubFetch().mockRejectedValue(new TypeError('Failed to fetch'));
    await renderForm(OPENAI_WITH_SAVED_KEY);

    clickButton('Список моделей');
    expect(await screen.findByText('Не удалось получить список моделей.')).toBeDefined();

    changeModel('gpt-4.1');
    clickButton('Сохранить');
    await waitFor(() => expect(screen.queryByText('Не удалось получить список моделей.')).toBeNull());
  });
});
