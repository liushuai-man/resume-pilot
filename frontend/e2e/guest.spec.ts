import { test, expect, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const pageErrors: string[] = [];
  errors.set(page, pageErrors);
  page.on('pageerror', (error) => pageErrors.push(error.message));
  // Offline guest tests: no OAuth or model calls, and no live user data.
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/me') {
      await route.fulfill({ status: 401, json: { code: 401, message: 'Unauthorized' } });
    } else if (url.pathname === '/api/resume/templates') {
      await route.fulfill({ json: { code: 200, data: [] } });
    } else {
      await route.fulfill({ status: 503, json: { code: 503, message: 'Offline test' } });
    }
  });
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page)).toEqual([]);
});

async function enterGuest(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: '不登录，直接使用' }).click();
  await expect(page).toHaveURL('/resumes');
}

test('landing uses the same-origin API when no API base URL is configured', async ({ page }) => {
  const session = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/auth/me');
  await page.goto('/');
  expect(new URL((await session).url()).origin).toBe('http://127.0.0.1:4173');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('求职证据');
});

test('guest can create, cache, and reload a local resume without a cloud write', async ({ page }) => {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/') && request.method() !== 'GET') {
      writes.push(`${request.method()} ${request.url()}`);
    }
  });
  await enterGuest(page);
  await page.getByRole('button', { name: '创建简历', exact: true }).click();
  await expect(page).toHaveURL(/\/resumes\/guest-[^/]+\/edit$/);
  const title = page.getByPlaceholder('简历标题');
  await title.fill('浏览器测试草稿');
  await title.press('Enter');
  await page.getByRole('button', { name: '缓存到本机', exact: true }).click();
  await expect(page.getByText('草稿已缓存到当前浏览器，登录后才能云端保存', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '我的简历', exact: true }).last().click();
  await expect(page).toHaveURL('/resumes');
  await expect(page.getByText('浏览器测试草稿', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('浏览器测试草稿', { exact: true })).toBeVisible();
  expect(writes).toEqual([]);
});

test('guest file import leads to login', async ({ page }) => {
  await enterGuest(page);
  await page.locator('input[type=file]').setInputFiles({
    name: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test fixture'),
  });
  await expect(page).toHaveURL('/auth/login');
});
