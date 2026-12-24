import { expect, test } from '@playwright/test';

interface ScrolledBox {
  clientHeight: number;
  clientWidth: number;
  scrollHeight: number;
  scrollTop: number;
}

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('keeps the variable highlight on its words when a template field scrolls', async ({ page }) => {
  await page.goto('/scenarios/new');
  const field = page.locator('.tpl-field').filter({ has: page.getByLabel('Сцена') });
  const input = field.locator('.tpl-field__input');
  const highlight = field.locator('.tpl-field__backdrop');
  const layoutOf = (element: ScrolledBox) => ({
    height: element.clientHeight,
    scrollTop: element.scrollTop,
    textHeight: element.scrollHeight,
    width: element.clientWidth,
  });

  await input.fill('{{user}} и {{char}} встретились на вокзале в дождливый вечер. '.repeat(40));
  await input.evaluate((element) => element.scrollTo(0, element.scrollHeight));

  await expect.poll(() => input.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const inputLayout = await input.evaluate(layoutOf);
  await expect.poll(() => highlight.evaluate(layoutOf)).toEqual(inputLayout);
});
