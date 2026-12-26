import { type ChatGenerationSettingsDto, ChatGenerationSettingsDtoSchema } from '@immersion/contracts/chats';
import type { RuntimeOverviewResponse, RuntimeStatusSnapshot } from '@immersion/contracts/runtime';
import { expect, type Page, test } from '@playwright/test';

import { resetSmokeData } from './smoke-data-root.js';

async function generationSettingsSaved(page: Page, isTheSave: (body: ChatGenerationSettingsDto) => boolean) {
  const response = await page.waitForResponse((candidate) => {
    const request = candidate.request();
    return (
      candidate.url().includes('/generation-settings') &&
      request.method() === 'PUT' &&
      isTheSave(ChatGenerationSettingsDtoSchema.parse(request.postDataJSON()))
    );
  });
  expect(response.ok()).toBe(true);
}

test.describe.configure({ mode: 'serial' });

function chatTitle(page: Page) {
  return page.getByRole('heading', { level: 1 });
}

test.beforeEach(resetSmokeData);

test('redirects root to chats and exposes the full sidebar navigation', async ({ page }) => {
  await page.goto('/');

  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole('heading', { name: 'Чаты' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Чаты' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Персонажи' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Сценарии' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Лорбуки' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Промпты' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Настройки' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'API / Сервер' })).toBeVisible();
});

test('shows the LLM-runtime page with its mode switcher and the server logs of the built-in mode', async ({ page }) => {
  await page.goto('/server');

  await expect(page.getByRole('heading', { exact: true, name: 'LLM-runtime' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Встроенный' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Внешний API' })).toBeVisible();

  await page.getByRole('button', { name: 'Встроенный' }).click();

  const logsToggle = page.getByRole('button', { name: /Логи сервера/ });
  await expect(logsToggle).toBeVisible();
  await logsToggle.click();
  await expect(page.getByText('Логи пусты. Запустите модель, чтобы увидеть вывод llama-server.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Скопировать' })).toBeVisible();
});

test('adds and removes a models directory on /server without a save step, keeping each change across reloads', async ({
  page,
}) => {
  await page.goto('/server');
  await page.getByRole('button', { name: 'Встроенный' }).click();

  await page.getByRole('button', { name: 'Параметры' }).click();
  await expect(page.getByRole('heading', { name: 'Каталоги моделей' })).toBeVisible();

  const addedConfig = page.waitForResponse(
    (response) => response.url().includes('/api/runtime/config') && response.request().method() === 'PUT',
  );
  await page.getByLabel('Новый каталог моделей').fill('C:\\smoke-models-extra');
  await page.getByRole('button', { name: 'Добавить' }).click();
  expect((await addedConfig).status()).toBe(200);

  await expect(page.getByText('2 каталога')).toBeVisible();
  const missingDirectoryBadges = page.getByText('не найден', { exact: true });
  await expect(missingDirectoryBadges).toHaveCount(1);

  await page.reload();
  await page.getByRole('button', { name: 'Параметры' }).click();
  await expect(page.getByText('C:\\smoke-models-extra')).toBeVisible();

  const removedConfig = page.waitForResponse(
    (response) => response.url().includes('/api/runtime/config') && response.request().method() === 'PUT',
  );
  await page.locator('li', { hasText: 'C:\\smoke-models-extra' }).getByRole('button', { name: 'Убрать' }).click();
  expect((await removedConfig).status()).toBe(200);

  await page.reload();
  await page.getByRole('button', { name: 'Параметры' }).click();
  await expect(page.getByText('C:\\smoke-models-extra')).toBeHidden();
});

test('shows a failed model start with its error and logs and lets it be retried', async ({ page }) => {
  const startFailure = 'Process exited with code 1';
  const failedLoadLogLine = 'llama_model_load: не удалось выделить буфер CUDA';
  const modelsDir = '/smoke-models';
  const failedModel = {
    name: 'nested/secondary.gguf',
    path: `${modelsDir}/nested/secondary.gguf`,
    size: 4_368_438_976,
    sourceDirectory: modelsDir,
    visionProjectorPath: null,
    isActive: true,
  };
  let serverStatus: RuntimeStatusSnapshot = {
    error: null,
    launchConfig: null,
    model: 'secondary.gguf',
    modelPath: failedModel.path,
    pid: 4242,
    port: 5001,
    status: 'starting',
  };
  const overview = (): RuntimeOverviewResponse => ({
    engine: { defaultModelsDir: modelsDir, executablePath: '/smoke-bin/llama-server', found: true },
    models: [failedModel],
    modelsDirsStatus: [{ exists: true, path: modelsDir }],
    serverConfig: {
      contextSize: 8192,
      flashAttention: true,
      gpuLayers: 99,
      modelsDirs: [modelsDir],
      port: 5001,
      threads: 0,
    },
    serverStatus,
  });
  await page.route('**/api/runtime/overview', (route) => route.fulfill({ json: overview() }));
  await page.route('**/api/runtime/logs', (route) =>
    route.fulfill({ json: { lines: [failedLoadLogLine], status: serverStatus.status } }),
  );

  await page.goto('/server');
  await page.getByRole('button', { name: 'Встроенный' }).click();
  const failedModelRow = page.getByRole('row', { name: /^nested\/secondary\.gguf/ });
  await expect(failedModelRow.getByText('запускается')).toBeVisible();
  await expect(page.getByText(failedLoadLogLine)).toBeHidden();

  serverStatus = { ...serverStatus, error: startFailure, pid: null, status: 'error' };

  await expect(page.getByRole('link', { name: /Runtime: ошибка/ })).toContainText(startFailure);
  await expect(page.getByRole('main').getByText(startFailure)).toBeVisible();
  await expect(page.getByText(failedLoadLogLine)).toBeVisible();
  await expect(failedModelRow.getByRole('button', { name: 'Запустить' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Остановить' })).toBeVisible();
});

test('renders editable profile and sampler sections on /settings', async ({ page }) => {
  await page.goto('/settings');

  await expect(page.getByRole('heading', { name: 'Настройки' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Профиль / Persona' })).toBeVisible();
  await expect(page.getByLabel('Имя', { exact: true })).toHaveValue('Тестер');
  await expect(page.getByRole('heading', { name: 'System Prompt' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sampler Presets' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Model Bindings' })).toBeVisible();
});

test('saves the profile and keeps the saved note', async ({ page }) => {
  await page.goto('/settings');
  await page.getByLabel('Имя', { exact: true }).fill('Тестер Два');
  await page.getByPlaceholder(/Reply as/).fill('Пиши кратко.');

  const saveResponse = page.waitForResponse(
    (response) => response.url().includes('/api/settings/profile') && response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Сохранить профиль' }).click();
  expect((await saveResponse).status()).toBe(200);
  await expect(page.getByText('сохранено', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Имя', { exact: true })).toHaveValue('Тестер Два');
  await expect(page.getByPlaceholder(/Reply as/)).toHaveValue('Пиши кратко.');
});

test('saves the Default preset with values off the old step grid', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('button', { exact: true, name: 'Default' }).click();

  await page.getByLabel('Temperature', { exact: true }).fill('0,73');
  await page.getByLabel('Max Length', { exact: true }).fill('600');

  const saveResponse = page.waitForResponse(
    (response) =>
      response.url().includes('/api/settings/sampler/presets/default') && response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Сохранить preset' }).click();
  expect((await saveResponse).status()).toBe(200);

  await page.reload();
  await page.getByRole('button', { exact: true, name: 'Default' }).click();
  await expect(page.getByLabel('Temperature', { exact: true })).toHaveValue('0.73');
  await expect(page.getByLabel('Max Length', { exact: true })).toHaveValue('600');
});

test('adds a model binding, changes its preset and deletes it', async ({ page }) => {
  const modelName = 'Маяк #2 Q5.gguf';
  const bindingAnswer = (method: string) =>
    page.waitForResponse(
      (response) =>
        response.url().includes('/api/settings/sampler/bindings/') && response.request().method() === method,
    );
  await page.goto('/settings');

  const added = bindingAnswer('PUT');
  await page.getByLabel('Имя файла модели').fill(modelName);
  await page.getByRole('button', { name: 'Привязать' }).click();
  expect((await added).status()).toBe(200);
  await expect(page.getByLabel('Имя файла модели')).toHaveValue('');
  const rowPreset = page.getByLabel(`Preset модели ${modelName}`);
  await expect(rowPreset).toHaveValue('default');

  await page.getByLabel('Имя файла модели').fill('nedopisa');
  const changed = bindingAnswer('PUT');
  await rowPreset.selectOption('smoke-model-preset');
  expect((await changed).status()).toBe(200);
  await expect(rowPreset).toBeEnabled();
  await expect(page.getByLabel('Имя файла модели')).toHaveValue('nedopisa');

  await page.reload();
  await expect(rowPreset).toHaveValue('smoke-model-preset');

  const row = page.locator('.binding-row').filter({ has: rowPreset });
  await row.getByRole('button', { name: 'Удалить привязку' }).click();
  const deleted = bindingAnswer('DELETE');
  await row.getByRole('button', { exact: true, name: 'Удалить' }).click();
  expect((await deleted).status()).toBe(200);
  await expect(rowPreset).toHaveCount(0);
});

test('shows a route-level not-found screen for unknown paths', async ({ page }) => {
  await page.goto('/missing-route');

  await expect(page.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible();
  await expect(page.getByText('Проверьте адрес или вернитесь в доступные разделы приложения.')).toBeVisible();
});

const importedChatTranscript = [
  JSON.stringify({
    chat_metadata: {
      createdAt: '2026-01-01T00:00:00.000Z',
      title: 'Импортированный смоук-чат',
      updatedAt: '2026-01-01T00:00:02.000Z',
    },
    user_name: 'Тестер',
    character_name: '',
  }),
  JSON.stringify({ is_user: true, mes: 'Привет из файла', send_date: '2026-01-01T00:00:01.000Z' }),
  JSON.stringify({ is_user: false, mes: 'Ответ из файла', send_date: '2026-01-01T00:00:02.000Z' }),
].join('\n');

async function importChatFromList(page: Page) {
  await page.goto('/chat');
  await expect(page.getByRole('heading', { name: 'Чаты' })).toBeVisible();

  const importResponse = page.waitForResponse(
    (response) => response.url().includes('/api/chats/import') && response.request().method() === 'POST',
  );
  await page.locator('input[type="file"]').setInputFiles({
    buffer: Buffer.from(importedChatTranscript, 'utf8'),
    mimeType: 'application/x-ndjson',
    name: 'export.jsonl',
  });
  expect((await importResponse).status()).toBe(201);

  await expect(page).toHaveURL(/\/chat\/[A-Za-z0-9_-]+$/);
  await expect(chatTitle(page)).toHaveText('Импортированный смоук-чат');
}

test('imports a chat from a JSONL export file and opens the new session', async ({ page }) => {
  await importChatFromList(page);

  await expect(page.getByText('Привет из файла')).toBeVisible();
  await expect(page.getByText('Ответ из файла')).toBeVisible();
});

interface LoadedFontFace {
  family: string;
  status: string;
  unicodeRange: string;
}

const LOAD_CYRILLIC_INTERFACE_FACES = `(async () => {
  const faces = [
    ...(await document.fonts.load('600 16px Inter', 'Привет, ёж')),
    ...(await document.fonts.load('500 16px "JetBrains Mono"', 'Привет, ёж')),
  ];
  return faces.map((face) => ({ family: face.family, status: face.status, unicodeRange: face.unicodeRange }));
})()`;

test('loads every page and resource from its own host and renders the interface fonts in Cyrillic', async ({
  baseURL,
  page,
}) => {
  const appHost = new URL(baseURL ?? '').host;
  const foreignRequests: string[] = [];
  const recordIfForeign = (address: string) => {
    const url = new URL(address);
    if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && url.host !== appHost) {
      foreignRequests.push(address);
    }
  };
  page.on('request', (request) => recordIfForeign(request.url()));
  page.on('websocket', (socket) => recordIfForeign(socket.url()));

  await importChatFromList(page);
  await expect(page.getByText('Привет из файла')).toBeVisible();
  const loadedFaces = await page.evaluate<LoadedFontFace[]>(LOAD_CYRILLIC_INTERFACE_FACES);
  expect(loadedFaces).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        family: 'Inter',
        status: 'loaded',
        unicodeRange: expect.stringContaining('U+400-45F'),
      }),
      expect.objectContaining({
        family: 'JetBrains Mono',
        status: 'loaded',
        unicodeRange: expect.stringContaining('U+400-45F'),
      }),
    ]),
  );

  for (const [path, heading] of [
    ['/characters', 'Персонажи'],
    ['/prompts', 'Промпты'],
    ['/prompts/builtin-game-master-by-image', 'Гейм-мастер по картинке'],
    ['/settings', 'Настройки'],
    ['/server', 'LLM-runtime'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { exact: true, level: 1, name: heading })).toBeVisible();
  }

  expect(foreignRequests).toEqual([]);
});

test('starts a branch with an empty composer and no pending delete', async ({ page }) => {
  await importChatFromList(page);
  const sourceChatUrl = page.url();

  const composer = page.getByRole('main').locator('textarea');
  await composer.fill('черновик');
  await page.getByTitle('Удалить чат').click();
  await expect(page.getByText('удалить весь чат?', { exact: true })).toBeVisible();

  await page.getByTitle('Разветвить с этой реплики').first().click();
  await page.getByPlaceholder('Название ветки').press('Enter');

  await expect(page).not.toHaveURL(sourceChatUrl);
  await expect(page).toHaveURL(/\/chat\/[A-Za-z0-9_-]+$/);
  await expect(chatTitle(page)).toHaveText('Импортированный смоук-чат (ветка)');
  await expect(composer).toHaveValue('');
  await expect(page.getByText('удалить весь чат?', { exact: true })).toBeHidden();
});

test('opens a freshly created chat from the list, renames it inline, and surfaces the new title on reload', async ({
  page,
}) => {
  await page.goto('/chat');

  await expect(page.getByRole('heading', { name: 'Чаты' })).toBeVisible();
  await page.getByRole('button', { name: /Свободный чат/i }).click();

  await expect(page).toHaveURL(/\/chat\/[A-Za-z0-9_-]+$/);

  const renameButton = page.locator('button[title="Переименовать чат"]');
  await expect(renameButton).toBeVisible();
  await renameButton.click();

  const renameInput = page.getByRole('textbox').first();
  await renameInput.fill('Renamed smoke chat');
  const putRename = page.waitForResponse(
    (response) => response.url().includes('/title') && response.request().method() === 'PATCH',
  );
  await renameInput.press('Enter');
  await putRename;
  await expect(chatTitle(page)).toHaveText('Renamed smoke chat');

  await page.reload();
  await expect(chatTitle(page)).toHaveText('Renamed smoke chat');
});

test('overrides a model parameter and chat instructions from the settings panel', async ({ page }) => {
  await page.goto('/chat');

  await expect(page.getByRole('heading', { name: 'Чаты' })).toBeVisible();
  await page.getByRole('button', { name: /Свободный чат/i }).click();
  await expect(page).toHaveURL(/\/chat\/[A-Za-z0-9_-]+$/);

  const resetButton = page.getByRole('button', { name: 'Сбросить изменения' });
  await expect(resetButton).toBeHidden();

  const savedTemperature = generationSettingsSaved(page, (body) => body.sampling.temperature === 1.25);
  await page.locator('#chat-sampling-temperature').fill('1.25');
  await savedTemperature;
  await expect(resetButton).toBeVisible();

  const steppedTemperature = generationSettingsSaved(page, (body) => body.sampling.temperature === 1.3);
  await page.getByRole('button', { name: /Увеличить Temperature/ }).click();
  await expect(page.locator('#chat-sampling-temperature')).toHaveValue('1.3');
  await steppedTemperature;

  const clearedTemperature = generationSettingsSaved(page, (body) => body.sampling.temperature === null);
  await resetButton.click();
  await clearedTemperature;
  await expect(resetButton).toBeHidden();

  const presetSelect = page.locator('#chat-sampler-preset');
  const inheritOption = presetSelect.locator('option', { hasText: /( — из настроек| — от модели)$/ });
  await expect(inheritOption).toHaveCount(1);
  const inheritedName = (await inheritOption.innerText()).replace(/( — из настроек| — от модели)$/, '');
  const pinnedPreset = generationSettingsSaved(page, (body) => body.samplerPresetId !== null);
  await presetSelect.selectOption({ label: inheritedName });
  await pinnedPreset;
  await page.reload();
  await expect(presetSelect.locator('option:checked')).toHaveText(inheritedName);

  await page.getByRole('button', { name: 'Контекст', exact: true }).click();
  const savedInstructions = generationSettingsSaved(page, (body) => body.additionalInstructions === 'Отвечай коротко.');
  await page.locator('#chat-additional-instructions').fill('Отвечай коротко.');
  await savedInstructions;

  await page.reload();
  const contextTab = page.getByRole('button', { name: 'Контекст', exact: true });
  await expect(contextTab).toBeVisible({ timeout: 10_000 });
  await contextTab.click();
  await expect(page.locator('#chat-additional-instructions')).toHaveValue('Отвечай коротко.');
});

test('copies a library prompt into a chat, saves local edits back, and refuses a stale save until told to overwrite', async ({
  page,
}) => {
  await page.goto('/prompts/new');
  await page.locator('#library-prompt-name').fill('Ведущий смоука');
  await page.locator('#library-prompt-text').fill('Ты ведущий игры для {{user}}.');
  await page.getByRole('button', { name: 'Создать' }).click();
  await expect(page).toHaveURL(/\/prompts\/(?!new$)[^/]+$/);
  const promptId = decodeURIComponent(new URL(page.url()).pathname.split('/').at(-1) ?? '');

  await page.getByRole('button', { name: /Начать чат/ }).click();
  await expect(page).toHaveURL(/\/chat\/[A-Za-z0-9_-]+$/);
  await page.getByRole('button', { name: 'Контекст', exact: true }).click();
  const status = page.getByRole('status').filter({ hasText: 'Ведущий смоука' });
  await expect(status).toHaveText('Копия промпта «Ведущий смоука» из библиотеки.');

  await page.getByRole('button', { name: /Итоговый промпт/ }).click();
  const chatPrompt = page.getByRole('textbox', { name: 'Итоговый промпт' });
  await expect(chatPrompt).toHaveValue('Ты ведущий игры для {{user}}.');
  const savedEdit = generationSettingsSaved(page, (body) => body.systemPrompt === 'Ты ведущий игры. Правка из чата.');
  await chatPrompt.fill('Ты ведущий игры. Правка из чата.');
  await savedEdit;
  await expect(status).toContainText('Изменён в этом чате');

  await page.getByRole('button', { name: 'Сохранить в библиотеку' }).click();
  await expect(status).toHaveText('Копия промпта «Ведущий смоука» из библиотеки.');
  const afterSave = await page.request.get(`/api/prompt-library/${encodeURIComponent(promptId)}`);
  const saved = (await afterSave.json()) as { prompt: { revision: string; text: string } };
  expect(saved.prompt.text).toBe('Ты ведущий игры. Правка из чата.');

  const elsewhere = await page.request.put(`/api/prompt-library/${encodeURIComponent(promptId)}`, {
    data: { expectedRevision: saved.prompt.revision, text: 'Правка из другого чата.' },
  });
  expect(elsewhere.ok()).toBe(true);
  const savedSecondEdit = generationSettingsSaved(page, (body) => body.systemPrompt === 'Вторая правка из этого чата.');
  await chatPrompt.fill('Вторая правка из этого чата.');
  await savedSecondEdit;
  await page.reload();
  await page.getByRole('button', { name: 'Контекст', exact: true }).click();
  await expect(status).toContainText('Изменён и в этом чате, и в библиотеке');

  await page.getByRole('button', { name: 'Сохранить в библиотеку' }).click();
  const conflict = page.getByRole('alert').filter({ hasText: 'изменился с тех пор' });
  await expect(conflict).toBeVisible();
  const untouched = await page.request.get(`/api/prompt-library/${encodeURIComponent(promptId)}`);
  expect(((await untouched.json()) as { prompt: { text: string } }).prompt.text).toBe('Правка из другого чата.');

  await conflict.getByRole('button', { name: 'Перезаписать библиотеку' }).click();
  await expect(status).toHaveText('Копия промпта «Ведущий смоука» из библиотеки.');
  const overwritten = await page.request.get(`/api/prompt-library/${encodeURIComponent(promptId)}`);
  expect(((await overwritten.json()) as { prompt: { text: string } }).prompt.text).toBe('Вторая правка из этого чата.');

  await page.goto('/chat');
  await page.getByLabel('Новый чат с промптом из библиотеки').selectOption({ label: 'Ведущий смоука' });
  await page.getByRole('button', { name: 'Начать', exact: true }).click();
  await expect(page).toHaveURL(/\/chat\/[A-Za-z0-9_-]+$/);
  await page.getByRole('button', { name: 'Контекст', exact: true }).click();
  await expect(status).toHaveText('Копия промпта «Ведущий смоука» из библиотеки.');
  await page.getByRole('button', { name: /Итоговый промпт/ }).click();
  await expect(page.getByRole('textbox', { name: 'Итоговый промпт' })).toHaveValue('Вторая правка из этого чата.');
});

test('creates a character together with the avatar picked before the first save, then deletes it', async ({ page }) => {
  await page.goto('/characters/new');

  await page.locator('#character-name').fill('Смоук аватар');
  await page.locator('input[type="file"]').setInputFiles({
    buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('pixels')]),
    mimeType: 'image/png',
    name: 'avatar.png',
  });
  await expect(page.getByText('Аватар загрузится вместе с карточкой.')).toBeVisible();

  const uploadedAvatar = page.waitForResponse(
    (response) => response.url().includes('/avatar') && response.request().method() === 'PUT',
  );
  await page.getByRole('button', { name: 'Создать' }).click();
  expect((await uploadedAvatar).status()).toBe(200);

  await expect(page).toHaveURL(/\/characters$/);
  const cardLink = page.getByRole('link', { name: 'Открыть карточку: Смоук аватар' });
  await expect(cardLink).toBeVisible();

  await cardLink.click();
  await expect(page).toHaveURL(/\/characters\/.+/);
  await expect(page.locator('#character-name')).toHaveValue('Смоук аватар');
  await page.getByRole('button', { name: 'Удалить', exact: true }).click();
  await page.getByRole('button', { name: 'Да, удалить' }).click();
  await expect(page).toHaveURL(/\/characters$/);
  await expect(cardLink).toBeHidden();
});

test('offers the cloud providers with their defaults and refuses a model list without a key', async ({ page }) => {
  await page.goto('/server');

  await expect(page.locator('#provider-type')).toBeVisible();
  await page.locator('#provider-type').selectOption('anthropic');
  await expect(page.locator('#provider-url')).toHaveValue('https://api.anthropic.com/v1');
  await expect(page.locator('#provider-model')).toHaveAttribute('placeholder', 'claude-sonnet-4-5');
  await expect(page.locator('#provider-api-key')).toHaveAttribute('placeholder', 'sk-ant-…');

  await page.getByRole('button', { name: 'Список моделей' }).click();
  await expect(page.getByText('API-ключ провайдера не задан — список моделей запросить не у кого.')).toBeVisible();

  await page.locator('#provider-type').selectOption('openai');
  await expect(page.locator('#provider-url')).toHaveValue('https://api.openai.com/v1');
  await expect(page.locator('#provider-model')).toHaveAttribute('placeholder', 'gpt-4o');
});

test('drops the fetched model list when another provider is selected', async ({ page }) => {
  await page.route('**/api/providers/models', (route) =>
    route.fulfill({
      json: {
        activeProvider: 'custom',
        endpoint: 'http://127.0.0.1:5001/v1/models',
        issue: null,
        mode: 'external',
        models: [{ id: 'smoke-model-a' }, { id: 'smoke-model-b' }],
        status: 'ok',
      },
    }),
  );
  await page.goto('/server');

  await page.locator('#provider-type').selectOption('custom');
  await page.getByRole('button', { name: 'Список моделей' }).click();
  await expect(page.locator('#provider-models option')).toHaveCount(2);
  await expect(page.getByText('Провайдер вернул 2 модели — они подсказываются в поле.')).toBeVisible();

  await page.locator('#provider-type').selectOption('koboldcpp');
  await expect(page.locator('#provider-models option')).toHaveCount(0);
});

function providerSettingsPatch(page: Page) {
  return page.waitForResponse(
    (response) => response.url().includes('/api/providers/settings') && response.request().method() === 'PATCH',
  );
}

test('saves the external provider as a patch that names only that provider', async ({ page }) => {
  await page.goto('/server');
  await page.locator('#provider-type').selectOption('anthropic');
  await page.locator('#provider-model').fill(' claude-smoke ');

  const saved = providerSettingsPatch(page);
  await page.getByRole('button', { name: 'Сохранить' }).click();
  const response = await saved;

  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toEqual({
    activeProvider: 'anthropic',
    config: { model: 'claude-smoke', url: 'https://api.anthropic.com/v1' },
  });
  await expect(page.getByText('Настройки внешнего API сохранены.')).toBeVisible();
  await expect(page.locator('#provider-model')).toHaveValue('claude-smoke');

  await page.reload();
  await expect(page.locator('#provider-type')).toHaveValue('anthropic');
  await expect(page.locator('#provider-model')).toHaveValue('claude-smoke');
});

test('switches the provider mode with a patch that carries only the mode', async ({ page }) => {
  await page.goto('/server');
  await expect(page.locator('#provider-type')).toBeVisible();

  const switched = providerSettingsPatch(page);
  await page.getByRole('button', { name: 'Встроенный' }).click();
  const response = await switched;

  expect(response.ok()).toBe(true);
  expect(response.request().postDataJSON()).toEqual({ mode: 'builtin' });
  await expect(page.getByRole('heading', { exact: true, name: 'Модели' })).toBeVisible();
});
