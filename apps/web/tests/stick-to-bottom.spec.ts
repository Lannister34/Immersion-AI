import type { ChatSessionDto } from '@immersion/contracts/chats';
import type { RuntimeLogsResponse } from '@immersion/contracts/runtime';
import type { SettingsOverviewResponse } from '@immersion/contracts/settings';
import { expect, type Locator, type Page, test } from '@playwright/test';

import { resetSmokeData } from './smoke-data-root.js';
import { STUB_PROVIDER_URL } from './smoke-servers.js';

const HELD_REPLY_URL = `${STUB_PROVIDER_URL}/held-reply`;
const SCROLLED_UP_PX = 400;
const TALL_IMAGE = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"/>';
const AFTER_NEXT_PAINT = 'new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))';

test.describe.configure({ mode: 'serial' });
test.beforeEach(resetSmokeData);
test.afterEach(async ({ request }) => {
  await request.delete(HELD_REPLY_URL);
});

const longTranscript = [
  JSON.stringify({ chat_metadata: { title: 'Длинный чат' }, character_name: '', user_name: 'Тестер' }),
  ...Array.from({ length: 40 }, (_, index) =>
    JSON.stringify({
      extra: index === 39 ? { reasoning: 'Строка размышления.\n'.repeat(20) } : {},
      is_user: index % 2 === 0,
      mes: `Реплика номер ${index + 1}`,
      send_date: '2026-01-01T00:00:01.000Z',
    }),
  ),
].join('\n');

async function importLongChat(page: Page): Promise<string> {
  const response = await page.request.post('/api/chats/import', {
    data: { contentBase64: Buffer.from(longTranscript, 'utf8').toString('base64') },
  });
  expect(response.status()).toBe(201);
  const { chat } = (await response.json()) as { chat: { id: string } };
  return chat.id;
}

function transcriptOf(page: Page): Locator {
  return page.locator('.chat-screen__transcript');
}

function distanceToBottom(scroller: Locator): Promise<number> {
  return scroller.evaluate((element) => Math.round(element.scrollHeight - element.scrollTop - element.clientHeight));
}

function scrollHeightOf(scroller: Locator): Promise<number> {
  return scroller.evaluate((element) => element.scrollHeight);
}

async function expectAtBottom(scroller: Locator): Promise<void> {
  await expect.poll(() => distanceToBottom(scroller)).toBeLessThanOrEqual(1);
}

async function expectFollows(page: Page, scroller: Locator, grow: () => Promise<unknown>): Promise<void> {
  const height = await scrollHeightOf(scroller);
  await grow();
  await expect.poll(() => scrollHeightOf(scroller)).toBeGreaterThan(height);
  await page.evaluate(AFTER_NEXT_PAINT);
  await expectAtBottom(scroller);
}

async function expectStaysPut(page: Page, scroller: Locator, grow: () => Promise<unknown>): Promise<void> {
  const height = await scrollHeightOf(scroller);
  const position = await scroller.evaluate((element) => element.scrollTop);
  await grow();
  await expect.poll(() => scrollHeightOf(scroller)).toBeGreaterThan(height);
  await page.evaluate(AFTER_NEXT_PAINT);
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(position);
}

async function wheelUp(page: Page, scroller: Locator, distance: number): Promise<void> {
  await scroller.hover();
  await page.mouse.wheel(0, -distance);
  await expect.poll(() => distanceToBottom(scroller)).toBe(distance);
}

async function wheelToBottom(page: Page, scroller: Locator): Promise<void> {
  await scroller.hover();
  await page.mouse.wheel(0, 10_000);
  await expectAtBottom(scroller);
}

async function sendReplyPart(page: Page, text: string): Promise<void> {
  await expect.poll(async () => (await page.request.post(HELD_REPLY_URL, { data: text })).status()).toBe(204);
}

test('opens a long chat at its last message and follows a streamed reply until the reader scrolls up', async ({
  page,
}) => {
  const settings = await page.request.patch('/api/providers/settings', {
    data: { activeProvider: 'custom', config: { model: 'stub-model', url: STUB_PROVIDER_URL }, mode: 'external' },
  });
  expect(settings.ok()).toBe(true);
  expect((await page.request.put(HELD_REPLY_URL)).status()).toBe(204);
  const transcript = transcriptOf(page);

  await page.goto(`/chat/${await importLongChat(page)}`);
  await expect(page.getByText('Реплика номер 40', { exact: true })).toBeInViewport();
  await expectAtBottom(transcript);

  await page.getByPlaceholder('Напишите сообщение…').fill('Расскажи длинную историю');
  await page.getByRole('button', { name: 'Отправить' }).click();
  await expect(page.getByText('печатает…')).toBeInViewport();
  await expectAtBottom(transcript);

  for (const part of ['Первая', 'Вторая', 'Третья']) {
    await expectFollows(page, transcript, () =>
      sendReplyPart(page, `${part} часть.\n\n${'Ещё строка.\n\n'.repeat(12)}`),
    );
  }

  await wheelUp(page, transcript, SCROLLED_UP_PX);
  await expectStaysPut(page, transcript, () => sendReplyPart(page, 'Ещё строка.\n\n'.repeat(12)));
  const readingPosition = await transcript.evaluate((element) => element.scrollTop);
  expect((await page.request.delete(HELD_REPLY_URL)).status()).toBe(204);
  await expect(page.getByText('печатает…')).toBeHidden();
  await page.evaluate(AFTER_NEXT_PAINT);
  expect(await transcript.evaluate((element) => element.scrollTop)).toBe(readingPosition);

  await wheelToBottom(page, transcript);
});

test('follows an image that loads late and an opened reasoning block only from the bottom', async ({ page }) => {
  let releaseImage = () => {};
  const imageReleased = new Promise<void>((resolve) => {
    releaseImage = resolve;
  });
  await page.route('**/late-image', async (route) => {
    await imageReleased;
    await route.fulfill({ body: TALL_IMAGE, contentType: 'image/svg+xml' });
  });
  const { profile } = (await (await page.request.get('/api/settings/overview')).json()) as SettingsOverviewResponse;
  const savedProfile = await page.request.put('/api/settings/profile', { data: { ...profile, thinkingEnabled: true } });
  expect(savedProfile.ok()).toBe(true);
  const chatId = await importLongChat(page);
  await page.route(`**/api/chats/${chatId}`, async (route) => {
    const response = await route.fetch();
    const session = (await response.json()) as ChatSessionDto;
    const messages = session.messages.map((message, index) =>
      index === session.messages.length - 1
        ? { ...message, attachments: [{ id: 'late.png', mimeType: 'image/png', url: '/late-image' }] }
        : message,
    );
    await route.fulfill({ json: { ...session, messages }, response });
  });
  const transcript = transcriptOf(page);
  const reasoningToggle = page.getByRole('button', { name: 'Размышления' });

  await page.goto(`/chat/${chatId}`);
  await expectAtBottom(transcript);
  await expectFollows(page, transcript, async () => releaseImage());
  await expectFollows(page, transcript, () => reasoningToggle.click());

  await reasoningToggle.click();
  await wheelToBottom(page, transcript);
  await wheelUp(page, transcript, 200);
  await expectStaysPut(page, transcript, () => reasoningToggle.click());
});

test('follows new server log lines until the reader scrolls up', async ({ page }) => {
  let logs: RuntimeLogsResponse = {
    lines: Array.from({ length: 60 }, (_, line) => `строка ${line}`),
    status: 'running',
  };
  await page.route('**/api/runtime/logs', (route) => route.fulfill({ json: logs }));
  const addLines = async () => {
    logs = { ...logs, lines: [...logs.lines, ...Array.from({ length: 10 }, (_, line) => `новая строка ${line}`)] };
  };
  const logLines = page.locator('pre');

  await page.goto('/server');
  await page.getByRole('button', { name: 'Встроенный' }).click();
  await page.getByRole('button', { name: /Логи сервера/ }).click();
  await expect(logLines).toContainText('строка 59');
  await expectAtBottom(logLines);
  await expectFollows(page, logLines, addLines);

  await wheelUp(page, logLines, 200);
  await expectStaysPut(page, logLines, addLines);
});
