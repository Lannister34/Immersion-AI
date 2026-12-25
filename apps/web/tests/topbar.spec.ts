import { expect, type Page, test } from '@playwright/test';

import { resetSmokeData } from './smoke-data-root.js';

const LONG_NAME = 'Смотритель маяка с очень длинным именем для узкой верхней панели';
const REFUSAL = 'Не удалось удалить: папка с изображениями занята другой программой. Закройте её и повторите.';

test.beforeEach(resetSmokeData);

async function createCharacter(page: Page): Promise<string> {
  const response = await page.request.post('/api/characters', { data: { name: LONG_NAME } });
  expect(response.status()).toBe(201);
  const { character } = (await response.json()) as { character: { id: string } };
  return character.id;
}

async function createChat(page: Page, characterId: string): Promise<string> {
  const response = await page.request.post('/api/chats', { data: { characterId } });
  expect(response.status()).toBe(201);
  const { chat } = (await response.json()) as { chat: { id: string } };
  return chat.id;
}

async function refuseDeletes(page: Page): Promise<void> {
  await page.route('**/api/**', (route) =>
    route.request().method() === 'DELETE'
      ? route.fulfill({ json: { code: 'storage_file_busy', message: REFUSAL }, status: 503 })
      : route.fallback(),
  );
}

async function expectRefusalBelowTopbar(page: Page): Promise<void> {
  const topbar = page.locator('.topbar');
  await topbar.getByRole('button', { name: 'Удалить' }).click();
  await topbar.getByRole('button', { name: 'Да, удалить' }).click();
  const refusal = topbar.getByRole('alert');
  await expect(refusal).toHaveText(REFUSAL);

  const bar = await topbar.boundingBox();
  const message = await refusal.boundingBox();
  if (!bar || !message) throw new Error('The topbar or its message is not on the screen.');

  expect(message.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  expect(message.x).toBeGreaterThanOrEqual(bar.x);
  expect(message.x + message.width).toBeLessThanOrEqual(bar.x + bar.width);
  expect(message.width).toBeGreaterThan(200);
}

async function expectTitleBesideActions(page: Page): Promise<void> {
  const title = await page.locator('.topbar__crumbs strong').boundingBox();
  const firstAction = await page.locator('.topbar__actions .btn').first().boundingBox();
  if (!title || !firstAction) throw new Error('The title or the actions are not on the screen.');

  expect(title.x + title.width).toBeLessThanOrEqual(firstAction.x);
}

test('shows a refused delete under the topbar of an editor in a narrow window, beside a shortened title', async ({
  page,
}) => {
  await page.setViewportSize({ height: 700, width: 800 });
  await refuseDeletes(page);
  await page.goto(`/characters/${encodeURIComponent(await createCharacter(page))}`);

  await expectRefusalBelowTopbar(page);
  await expectTitleBesideActions(page);
});

test('shows a refused delete under the topbar of a chat narrowed by its settings panel', async ({ page }) => {
  await page.setViewportSize({ height: 700, width: 1024 });
  await refuseDeletes(page);
  await page.goto(`/chat/${await createChat(page, await createCharacter(page))}`);
  await expect(page.getByText('Настройки чата')).toBeVisible();

  await expectRefusalBelowTopbar(page);
});
