import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { test, expect } from '@playwright/test';

test('Vite updates an accepted module without reloading the page', async ({ page }) => {
  await mkdir('.cache', { recursive: true });
  const file = `.cache/hmr-${randomUUID()}.js`;
  const source = (value: string) => `window.__resumePilotHmr = ${JSON.stringify(value)};
if (import.meta.hot) import.meta.hot.accept();\n`;
  await writeFile(file, source('before'));
  try {
    await page.route('**/api/**', (route) => route.fulfill({ status: 401, json: { code: 401 } }));
    await page.goto('/');
    await page.evaluate(async (modulePath) => { await import(modulePath); }, `/${file}`);
    const probe = () => page.evaluate(() => Reflect.get(window, '__resumePilotHmr'));
    await expect.poll(probe).toBe('before');
    await page.evaluate(() => Reflect.set(window, '__resumePilotPageMarker', 'original page'));
    await writeFile(file, source('after'));
    await expect.poll(probe).toBe('after');
    expect(await page.evaluate(() => Reflect.get(window, '__resumePilotPageMarker'))).toBe('original page');
  } finally {
    await unlink(file);
  }
});
