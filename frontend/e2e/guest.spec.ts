import { test, expect, type Page } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const pageErrors: string[] = [];
  errors.set(page, pageErrors);
  page.on('pageerror', (error) => pageErrors.push(error.message));
  // Offline guest tests: no OAuth or model calls, and no live user data.
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/')) return route.continue();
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

test('Markdown 只读预览保留布局、隔离外部资源并报告异常源码', async ({ page }) => {
  await enterGuest(page);
  const source = [
    '::: header', '# 林知夏', ':::',
    '::: sidebar right', '::: tags', 'React | Vue', ':::', ':::',
    '::: row', '**研发工程师**', '||', '2024', ':::',
    '![头像](https://example.invalid/photo.png)', '<img src="https://example.invalid/raw.png">',
  ].join('\n');
  const remote: string[] = [];
  await page.route('https://example.invalid/**', route => {
    remote.push(route.request().url());
    return route.abort();
  });
  let markdown = { version: 1, source, theme: 'classic' };
  await page.route('**/api/resume/markdown-demo', route => route.fulfill({
    json: { code: 200, data: { id: 'markdown-demo', template_id: 'sidebar', content: { _markdown: markdown } } },
  }));
  await page.goto('/resume/markdown-demo/print');
  const paper = page.locator('.resume-preview-page');
  await expect(paper.locator('header h1')).toHaveText('林知夏');
  await expect(paper.locator('aside span')).toHaveText(['React', 'Vue']);
  await expect(paper.locator('article strong')).toHaveText('研发工程师');
  const left = async (selector: string) =>
    paper.locator(selector).evaluate(node => node.getBoundingClientRect().left);
  expect(await left('aside')).toBeGreaterThan(await left('article'));
  const color = await paper.locator('header').evaluate(node => getComputedStyle(node).color);
  markdown = { ...markdown, theme: 'modern', source: source.replace('sidebar right', 'sidebar left') };
  await page.reload();
  await expect(paper.locator('header')).not.toHaveCSS('color', color);
  expect(await left('aside')).toBeLessThan(await left('article'));
  await expect(paper.locator('img')).toHaveCount(0);
  expect(remote).toEqual([]);
  markdown.source = '正文\n::: sidebar';
  await page.reload();
  await expect(page.locator('[data-resume-print-error]')).toContainText('第 2 行');
  await expect(page.locator('[data-resume-preview-ready=true]')).toHaveCount(0);
});

test('游客从首页打开未知版本 Markdown 时保持只读', async ({ page }) => {
  await enterGuest(page);
  // Let the application create the workspace and its IndexedDB schema first.
  await expect.poll(() => page.evaluate(async () => {
    const dbs = await indexedDB.databases();
    return dbs.some(db => db.name === 'resume-pilot-guest-workspace' && db.version === 1);
  })).toBe(true);
  await page.evaluate(async () => {
    const workspaceId = localStorage.getItem('resume-pilot:guest-workspace-id');
    const id = 'guest-markdown';
    const now = new Date().toISOString();
    const content = { _markdown: { version: 2, source: '# 只读样例' } };
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('resume-pilot-guest-workspace');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const transaction = db.transaction('entities', 'readwrite');
        transaction.objectStore('entities').put({
          key: `${workspaceId}:resume:${id}`, workspaceId, entityId: id, entityType: 'resume',
          schemaVersion: 1, updatedAt: now, syncState: 'local',
          payload: { id, title: '区域文档', content, created_at: now, updated_at: now },
        });
        transaction.oncomplete = () => { db.close(); resolve(); };
        transaction.onabort = () => reject(transaction.error);
      };
    });
  });
  await page.reload();
  const warning = page.getByText('无法识别此简历格式，请使用兼容版本打开。');
  await expect(warning).toHaveCount(1);
  await page.getByRole('button', { name: '只读预览', exact: true }).click();
  await expect(page.getByText('区域文档 · 只读预览')).toBeVisible();
  await expect(page.getByPlaceholder('简历标题')).toHaveCount(0);
  await expect(warning).toBeVisible();
  await expect(page.getByLabel('Markdown 源码')).toHaveCount(0);
  await page.getByRole('link', { name: '返回我的简历' }).click();
  await expect(page).toHaveURL('/resumes');
});

test('游客 Markdown 组件、撤销、切换主题与本机保存', async ({ page }) => {
  await enterGuest(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const mobile = page.viewportSize()!.width < 768;
  await button('Markdown 简历').click();
  const field = page.getByLabel('Markdown 源码');
  await field.fill('# 林知夏\n\nReact | Vue');
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(7, el.value.length));
  await button('组件').click();
  await button('插入技能标签').click();
  await expect(field).toHaveValue(/::: tags\nReact \| Vue\n:::/);
  await button('撤销').click();
  await expect(field).toHaveValue('# 林知夏\n\nReact | Vue');
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(7, el.value.length));
  await button('标签').click();
  const original = await field.inputValue();
  if (mobile) await button('预览').click();
  const paper = page.locator('.resume-preview-page');
  await expect(paper.locator('article span')).toHaveText(['React', 'Vue']);
  await page.getByLabel('视觉主题').selectOption('modern');
  await expect(field).toHaveValue(original);
  await page.getByLabel('页面布局').selectOption('right');
  await expect(paper.locator('aside')).toBeVisible();
  await page.getByLabel('页面布局').selectOption('');
  await expect(field).toHaveValue(original);
  if (mobile) await button('写作').click();
  await page.getByLabel('简历标题').fill('设计师方向');
  await button('返回我的简历').click();
  await expect(page.getByText('设计师方向', { exact: true })).toBeVisible();
  await page.reload();
  await button('编辑 Markdown').click();
  await expect(field).toHaveValue(original);
  if (mobile) await button('预览').click();
  await expect(page.getByLabel('视觉主题')).toHaveValue('modern');
  expect(await paper.evaluate(el => el.getBoundingClientRect().width)).toBeLessThanOrEqual(page.viewportSize()!.width);
});

test('Markdown 连续输入按服务端版本依次保存', async ({ page }) => {
  const user = { id: 'ui-test-user', github_login: 'ui-test' };
  const versions = [0, 1, 2].map(n => new Date(1700000000000 + n).toISOString());
  const doc = { user_id: user.id, id: 'md-queue', title: '草稿', updated_at: versions[0],
    content: { _markdown: { version: 1, source: '' } } };
  await page.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: user } }));
  const writes: string[][] = [];
  let finishFirst!: () => void;
  const waitForTyping = new Promise<void>(resolve => { finishFirst = resolve; });
  await page.route('**/api/resume/md-queue', async route => {
    if (route.request().method() === 'PUT') {
      const payload = route.request().postDataJSON();
      writes.push([payload.expectedUpdatedAt, payload.content._markdown.source]);
      if (writes.length === 1) await waitForTyping;
      doc.content = payload.content;
      doc.updated_at = versions[writes.length];
    }
    await route.fulfill({ json: { code: 200, data: doc } });
  });
  await page.goto('/resumes/md-queue/edit');
  const field = page.getByLabel('Markdown 源码');
  await field.fill('# 初稿');
  await expect.poll(() => writes.length).toBe(1);
  await field.fill('# 新稿');
  finishFirst();
  await expect.poll(() => writes).toEqual([[versions[0], '# 初稿'], [versions[1], '# 新稿']]);
  await expect(page.getByText(/已保存/).filter({ visible: true }).first()).toBeVisible();
  await page.reload();
  await expect(field).toHaveValue('# 新稿');
});

test('登录用户 Markdown 保存带版本，冲突时保留当前输入', async ({ page }) => {
  const user = { id: 'ui-test-user', github_login: 'ui-test' };
  const version = '2026-01-01T12:00:00.000Z';
  const doc = { user_id: user.id, id: 'md-test', title: '云端', updated_at: version,
    content: { _markdown: { version: 1, source: '# 原稿' }, extra: '保留' } };
  await page.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: user } }));
  const writes: unknown[] = [];
  await page.route('**/api/resume/md-test', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { code: 200, data: doc } });
    writes.push(route.request().postDataJSON());
    return route.fulfill({ status: 409, json: { code: 409, message: '版本冲突' } });
  });
  await page.goto('/resumes/md-test/edit');
  const field = page.getByLabel('Markdown 源码');
  await field.fill('# 修改稿');
  await expect(page.getByText(/简历已在别处更新/).filter({ visible: true }).first()).toBeVisible();
  expect(writes).toMatchObject([{ expectedUpdatedAt: version, content: { _markdown: { source: '# 修改稿' }, extra: '保留' } }]);
  await expect(field).toHaveValue('# 修改稿');
});

async function navigateFromSidebar(page: Page, name: string) {
  const opener = page.getByRole('button', { name: '打开导航', exact: true });
  if (page.viewportSize()!.width < 768) await opener.click();
  await page.getByRole('button', { name, exact: true }).click();
}

test('landing uses the same-origin API when no API base URL is configured', async ({ page, baseURL }) => {
  const session = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/auth/me');
  await page.goto('/');
  expect(new URL((await session).url()).origin).toBe(new URL(baseURL!).origin);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('写好简历');
  await page.getByRole('button', { name: '模拟面试', exact: true }).click();
  await expect(page.getByText('你为什么决定删掉这两步？')).toBeVisible();
});

test('guest can create, cache, and reload a local resume without a cloud write', async ({ page }) => {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/') && request.method() !== 'GET') {
      writes.push(`${request.method()} ${request.url()}`);
    }
  });
  await enterGuest(page);
  const create = page.getByRole('button', { name: '创建简历', exact: true });
  await expect(create).toHaveCSS('background-color', 'rgb(23, 107, 82)');
  await create.click();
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

test('sidebar separates primary modules from settings and profile', async ({ page, isMobile }) => {
  await enterGuest(page);
  if (isMobile) await page.getByRole('button', { name: '打开导航' }).click();
  const avatar = page.getByRole('button', { name: '个人中心', exact: true });
  if (isMobile) await avatar.click({ trial: true });
  const profile = await avatar.boundingBox();
  const settings = await page.getByRole('button', { name: '设置', exact: true }).boundingBox();
  expect(profile).not.toBeNull();
  const contact = page.getByRole('button', { name: '联系作者', exact: true });
  const mail = (await contact.boundingBox())!;
  expect(mail.y + mail.height).toBeLessThan(settings!.y);
  for (const icon of [mail, settings!]) {
    expect(icon.x + icon.width / 2).toBeCloseTo(profile!.x + profile!.width / 2, 0);
  }
  expect(settings!.y + settings!.height).toBeLessThan(profile!.y);
  const login = page.getByRole('button', { name: '登录', exact: true });
  expect((await login.boundingBox())!.y).toEqual(profile!.y);
  await expect(login).toHaveText('登录');
  if (!isMobile) {
    await contact.hover();
    const tip = page.getByRole('tooltip', { name: '联系作者' });
    await expect(tip).toBeVisible();
    await expect(tip).toHaveCSS('backdrop-filter', 'blur(6px)');
    await expect(tip.locator('span')).toHaveCSS('filter', 'blur(0.25px)');
    await expect.poll(async () => (await tip.boundingBox())?.x).toBeGreaterThan(mail.x + mail.width);
  }
  const labels = ['我的简历', 'Chat', '模拟面试', '岗位信息', '个人中心'];
  const positions = await Promise.all(labels.map(async (name) => {
    const button = page.getByRole('button', { name, exact: true });
    return (await button.boundingBox())!.y;
  }));
  expect(positions).toEqual([...positions].sort((a, b) => a - b));
  expect(profile!.y + profile!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  if (isMobile) {
    await page.getByRole('button', { name: '关闭导航' }).click();
  } else {
    await page.getByRole('button', { name: '收起导航' }).click();
    await expect(page.getByRole('button', { name: '展开导航' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: '展开导航' })).toBeVisible();
    const compactSettings = await page.getByRole('button', { name: '设置', exact: true }).boundingBox();
    expect((await contact.boundingBox())!.y).toBeLessThan(compactSettings!.y);
    expect(compactSettings!.y).toBeLessThan((await page.getByRole('button', { name: '个人中心' }).boundingBox())!.y);
    await page.getByRole('button', { name: '展开导航' }).click();
  }
  await navigateFromSidebar(page, '个人中心');
  await expect(page.getByText('成果保存在当前设备', { exact: true })).toBeVisible();
  await expect(page.getByText('GitHub 账号已连接', { exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('manual editing keeps field AI without a chat panel', async ({ page }) => {
  await enterGuest(page);
  await page.getByRole('button', { name: '创建简历', exact: true }).click();
  await expect(page.getByPlaceholder('简历标题')).toBeVisible();
  const expand = page.getByRole('button', { name: '展开编辑区' });
  if (await expand.isVisible()) await expand.click();
  await page.getByText('个人信息', { exact: true }).first().click();
  const editor = page.getByRole('dialog', { name: '编辑个人信息' });
  await editor.getByRole('textbox', { name: '姓名', exact: true }).fill('测试同学');
  await editor.getByRole('button', { name: 'AI 辅助编辑' }).click();
  await expect(page.getByRole('menuitem', { name: 'AI 润色', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: 'AI 补全', exact: true }).click();
  await expect(page.getByText('登录并连接 AI 模型后即可使用润色和补全。', { exact: true })).toBeVisible();
  await editor.getByRole('button', { name: '完成编辑' }).click();
  await expect(page.getByRole('heading', { name: '测试同学', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '向 Agent 发送消息' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '展开 AI 助手' })).toHaveCount(0);
  await page.evaluate(() => {
    window.print = () => { document.body.dataset.printed = document.querySelector('#resume-print .print-sheet')?.textContent || ''; };
  });
  await page.getByRole('button', { name: '打印 / 另存为 PDF', exact: true }).click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', /测试同学/);
  await expect(page.locator('#resume-print')).toHaveCount(0);
});

test('workbench scopes a resume, adds tools, and never fabricates a guest analysis', async ({ page }) => {
  await enterGuest(page);
  await page.getByRole('button', { name: '创建简历', exact: true }).click();
  await page.getByPlaceholder('简历标题').fill('工作台测试简历');
  await page.getByRole('button', { name: '缓存到本机', exact: true }).click();
  await expect(page.getByText(/已缓存/).first()).toBeVisible();
  await page.goto('/resumes');
  await page.getByRole('button', { name: '创建简历', exact: true }).click();
  await page.getByPlaceholder('简历标题').fill('另一份工作台简历');
  await page.getByRole('button', { name: '缓存到本机', exact: true }).click();
  await expect(page.getByText(/已缓存/).first()).toBeVisible();
  await page.goto('/resumes');
  await page.getByRole('group', { name: '工作台测试简历操作' }).getByRole('button', { name: '在 Chat 中修改' }).click();
  const firstLocation = page.url();
  await expect(page.getByRole('textbox', { name: '选择工作区简历' })).toHaveValue('工作台测试简历');
  await navigateFromSidebar(page, '我的简历');
  await page.getByRole('group', { name: '另一份工作台简历操作' }).getByRole('button', { name: '在 Chat 中修改' }).click();
  await expect(page.getByRole('textbox', { name: '选择工作区简历' })).toHaveValue('另一份工作台简历');
  expect(page.url()).not.toBe(firstLocation);
  await page.goto(firstLocation);
  await expect(page.getByRole('heading', { name: '一起打磨这份简历。' })).toBeVisible();
  await page.getByRole('textbox', { name: '向 Agent 发送消息' }).fill('请检查我的简历');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '向 Agent 发送消息' })).toHaveValue('请检查我的简历');
  await expect(page.getByRole('button', { name: '登录并连接' })).toBeVisible();
  await page.getByRole('button', { name: '添加工具' }).click();
  await page.getByRole('menuitem', { name: '简历预览', exact: true }).click();
  await expect(page.getByRole('tab', { name: '简历预览', exact: true })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: '添加工具' }).click();
  await page.getByRole('menuitem', { name: 'ATS 与评估', exact: true }).click();
  await expect(page.getByRole('combobox', { name: '选择评估简历' })).toBeDisabled();
  await page.getByRole('button', { name: '结构初检', exact: true }).click();
  await expect(page.getByText('游客示例结果只适用于示例简历。请登录后分析你自己的简历。', { exact: true })).toBeVisible();
  await expect(page.getByText('选择简历后开始体检', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('interview preparation has its own page and preserves the chat draft', async ({ page }) => {
  await enterGuest(page);
  await navigateFromSidebar(page, 'Chat');
  const input = page.getByRole('textbox', { name: '向 Agent 发送消息' });
  await input.fill('准备面试后继续这个话题');
  await page.getByRole('button', { name: '准备面试', exact: true }).click();
  await expect(page).toHaveURL('/interviews');
  await expect(page.getByRole('heading', { name: '面试记录' })).toBeVisible();
  await page.getByText('准备面试', { exact: true }).click();
  await expect(page.getByRole('textbox', { name: '简历', exact: true })).toBeVisible();
  await expect(page.getByText('游客示例练习', { exact: false })).toBeVisible();
  await navigateFromSidebar(page, 'Chat');
  await expect(input).toHaveValue('准备面试后继续这个话题');
});

test('signed-in workbench renders streamed replies and restores the conversation after reload', async ({ page }) => {
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { code: 200, data: { id: 'ui-test-user', github_login: 'ui-test' } } }));
  await page.route('**/api/resume', (route) => route.fulfill({ json: { code: 200, data: [] } }));
  const payloads: Array<{ requestId: string; text: string; resumeId?: string }> = [];
  const sessions: Array<{ id: string; title: string; resume_id: null }> = [];
  const history = new Map<string, Array<{ id: string; role: string; content: string; status: string; requestId: string }>>();
  await page.route('**/api/ai/workbench/sessions**', async (route) => {
    const req = route.request(); const url = new URL(req.url());
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    if (url.pathname === '/api/ai/workbench/sessions') {
      if (req.method() === 'GET') return ok(sessions);
      const session = { id: crypto.randomUUID(), title: '对话', resume_id: null };
      sessions.unshift(session); history.set(session.id, []); return ok(session);
    }
    const id = url.pathname.split('/')[5];
    if (url.pathname.endsWith('/stream')) {
      const data = req.postDataJSON(); payloads.push(data);
      history.set(id, [{ id: 'u', role: 'user', content: data.text, status: 'done', requestId: data.requestId }, { id: 'a', role: 'assistant', content: '先梳理你的经历。', status: 'done', requestId: data.requestId }]);
      return route.fulfill({ contentType: 'text/event-stream', body: 'data: {"type":"delta","delta":"先梳理你的经历。"}\n\ndata: {"type":"completed","content":"先梳理你的经历。"}\n\n' });
    }
    return ok({ id, resumeId: null, messages: history.get(id) || [] });
  });
  await page.goto('/');
  await expect(page).toHaveURL('/resumes');
  await navigateFromSidebar(page, 'Chat');
  await page.getByRole('textbox', { name: '向 Agent 发送消息' }).fill('如何开始？');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.getByText('先梳理你的经历。', { exact: true })).toBeVisible();
  expect(payloads).toHaveLength(1);
  expect(payloads[0].resumeId).toBeUndefined();
  expect(payloads[0].text).toBe('如何开始？');
  expect(payloads[0].requestId).toMatch(/^[0-9a-f-]{36}$/);
  expect(await page.evaluate(() => sessionStorage.getItem('resume-pilot:workbench-chat:ui-test-user:general:default'))).toBeNull();
  await page.reload();
  await expect(page.getByText('先梳理你的经历。', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '新建对话', exact: true }).click();
  await expect(page.getByRole('heading', { name: '今天，想从哪里开始？' })).toBeVisible();
  await expect(page.getByText('先梳理你的经历。', { exact: true })).toHaveCount(0);
});

test('landing login opens GitHub authorization and handles unavailable OAuth', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '登录', exact: true }).first().click();
  await expect(page).toHaveURL('/auth/login');
  await page.route('**/api/auth/github?**', route => route.fulfill({
    status: 302, headers: { location: '/auth/login?error=oauth_unavailable' },
  }));
  const request = page.waitForRequest('**/api/auth/github?**');
  await page.getByRole('button', { name: '使用 GitHub 登录' }).click();
  expect(new URL((await request).url()).searchParams.get('returnTo')).toBe('/resumes');
  await expect(page.getByText(/服务端尚未配置/).first()).toBeVisible();
});

test('appearance follows system changes until explicitly overridden', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await enterGuest(page);
  await navigateFromSidebar(page, '设置');
  const root = page.locator('html');
  await expect(page.getByRole('button', { name: '跟随系统' })).toHaveAttribute('aria-pressed', 'true');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: '浅色' }).click();
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: '跟随系统' }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await navigateFromSidebar(page, '岗位信息');
  const create = page.getByRole('button', { name: '新增岗位' });
  await expect(create).toHaveCSS('background-color', 'rgb(23, 107, 82)');
  await create.click();
  const modal = page.getByRole('dialog', { name: '新增岗位' });
  await expect(modal.getByPlaceholder('岗位名称（可选）')).toBeVisible();
  await modal.getByRole('button', { name: '取消' }).click();
  await page.getByRole('button', { name: /系统集成工程师.*查看岗位/ }).click();
  await expect(page.getByText('Docker 容器化', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'JD 原文' }).click();
  await expect(page.getByRole('button', { name: '删除岗位' })).toHaveCSS('background-color', 'rgb(23, 107, 82)');
  await expect(page.getByText(/负责企业信息系统的部署/)).toBeVisible();
  await page.getByRole('button', { name: '← 岗位总览' }).click();
  await expect(page.getByRole('searchbox', { name: '搜索岗位或公司' })).toBeVisible();
});

test('Chat keeps the welcome and composer together on large displays and phones', async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 2560, height: 1440 });
  await enterGuest(page);
  await navigateFromSidebar(page, 'Chat');
  const heading = page.getByRole('heading', { name: '今天，想从哪里开始？' });
  const composer = page.getByRole('textbox', { name: '向 Agent 发送消息' });
  await expect(heading).toBeVisible();
  await expect(composer).toBeInViewport();
  const title = (await heading.boundingBox())!;
  const input = (await composer.boundingBox())!;
  expect(Math.abs(title.x + title.width / 2 - input.x - input.width / 2)).toBeLessThan(3);
  expect(input.y - title.y).toBeLessThan(360);
  if (!isMobile) expect(input.width).toBeGreaterThan(800);
});

test('imported PDF preview paginates, recovers from errors and stays read-only', async ({ page }) => {
  const resume = {
    id: 'sample-file', title: '导入测试', created_at: '2026-01-01', updated_at: '2026-01-01',
    content: { isUploadedFile: true, fileType: 'pdf', pageCount: 2, fileUrl: 'sample.pdf' },
  };
  await page.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { id: 'tester', github_login: 'tester' } } }));
  await page.route('**/api/resume', route => route.fulfill({ json: { code: 200, data: [resume] } }));
  await page.route('**/api/upload/resume/sample-file/preview?*', route =>
    route.request().url().endsWith('page=2')
      ? route.fulfill({ status: 404 })
      : route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="140"/>' }));
  await page.goto('/');
  await page.getByRole('button', { name: '导入测试更多操作' }).click();
  await page.getByRole('menuitem', { name: '预览简历' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('导入文件仅供查看，不支持编辑')).toBeVisible();
  const first = dialog.getByRole('img', { name: '导入测试第 1 页' });
  await expect(first).toHaveJSProperty('naturalWidth', 100);
  await dialog.getByRole('button', { name: '下一页' }).click();
  await expect(dialog.getByRole('alert')).toContainText('暂时无法预览');
  await dialog.getByRole('button', { name: '上一页' }).click();
  await expect(first).toHaveJSProperty('naturalWidth', 100);
  await expect(dialog.getByRole('button', { name: '上一页' })).toBeDisabled();
});

test('游客切换实战与陪练、复盘示例，开始训练只引导登录', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await enterGuest(page);
  const calls: string[] = [];
  page.on('request', req => {
    if (/\/api\/(interview|ai|model)|\/api\/.*generate/.test(req.url()) || req.method() === 'POST') calls.push(req.url());
  });
  await navigateFromSidebar(page, '模拟面试');
  await page.getByText('准备面试', { exact: true }).click();
  const portraits = page.locator('#simulation-setup button[aria-pressed] img');
  await expect(portraits).toHaveCount(5);
  await expect.poll(() => portraits.evaluateAll(images => new Set(images
    .filter(image => image instanceof HTMLImageElement && image.naturalWidth > 0)
    .map(image => image.getAttribute('src'))).size)).toBe(5);
  await page.getByText('林知夏', { exact: true }).click();
  await expect(page.getByText('林知夏 · 系统预设')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: '查看面试记录' }).click();
  await expect(page.getByText(/示例报告 ·/)).toBeVisible();
  await expect(page.getByRole('heading', { name: /逐题复盘/ })).toBeVisible();
  await page.getByRole('button', { name: '专项训练' }).first().click();
  await expect(page.getByText(/示例反馈 ·/)).toBeVisible();
  await page.getByRole('button', { name: '开始陪练' }).click();
  await expect(page).toHaveURL(/auth\/login/);
  expect(calls).toEqual([]);
});

for (const template of ['classic', 'modern', 'minimal', 'sidebar']) {
  test('client PDF renders A4 pages for ' + template, async ({ page, isMobile }) => {
    test.skip(isMobile, 'Desktop Chromium PDF inspection');
    const resume = {
      id: 'print-test', title: '打印样例', updated_at: '2026-01-01',
      content: {
        basicInfo: { name: '测试同学' }, _documentLayout: { template },
        experience: Array.from({ length: 23 }, (_, i) => ({
          id: String(i), position: '工程师' + i, company: '测试公司', description: '**Markdown** 项目经历',
        })),
      },
    };
    const requests: string[] = [];
    page.on('request', req => { if (req.url().includes('export-pdf')) requests.push(req.url()); });
    await page.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { id: 'tester', github_login: 'tester' } } }));
    await page.route('**/api/resume', route => route.fulfill({ json: { code: 200, data: [resume] } }));
    await page.route('**/api/resume/print-test', route => route.fulfill({ json: { code: 200, data: resume } }));
    // Preserve only the print subtree as it existed at the native dialog boundary.
    await page.addInitScript(() => {
      window.print = () => document.body.append(document.getElementById('resume-print')!.cloneNode(true));
    });
    await page.goto('/resumes');
    await expect(page.locator('article .resume-preview-page').first()).toContainText('测试同学');
    await page.locator('article button').first().click();
    await page.getByRole('dialog').getByText('打印 / 另存为 PDF').click();
    const sheets = page.locator('#resume-print .print-sheet');
    await expect(sheets.first()).toContainText('测试同学');
    await expect(sheets.last()).toContainText('工程师22');
    await expect(sheets.locator('strong').first()).toHaveText('Markdown');
    expect(await sheets.count()).toBeGreaterThan(1);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#root')).toBeHidden();
    const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1');
    expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(await sheets.count());
    expect(pdf).toMatch(/\/MediaBox\s*\[0 0 59[45][\d.]* 84[12]/);
    await page.emulateMedia({ media: 'screen' });
    await page.goto('/resumes/print-test/edit');
    await page.getByRole('button', { name: '打印 / 另存为 PDF' }).click();
    await expect(sheets.last()).toContainText('工程师22');
    expect(requests).toEqual([]);
  });
}

test('Markdown resume prints across pages without writes or editor controls', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop Chromium PDF inspection');
  const source = ['::: header', '# 简历样例', ':::', '## 工作经历',
    ...Array.from({ length: 90 }, (_, i) => '- **项目** ' + i), '## 结束标记'].join('\n');
  const resume = { id: 'md', title: '只读文档', content: { _markdown: { version: 1, source, theme: 'modern' } } };
  const writes: string[] = [];
  page.on('request', req => { if (req.method() !== 'GET') writes.push(req.url()); });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { code: 200, data: { id: 'tester', github_login: 'tester' } } }));
  await page.route('**/api/resume/md', route => route.fulfill({ json: { code: 200, data: resume } }));
  await page.addInitScript(() => {
    window.print = () => document.body.append(document.getElementById('resume-print')!.cloneNode(true));
  });
  await page.goto('/resumes/md/edit');
  await page.getByRole('button', { name: '打印 / 另存为 PDF' }).click();
  await expect(page.locator('#resume-print li')).toHaveCount(90);
  await expect(page.locator('#resume-print')).toContainText('结束标记');
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1');
  expect(pdf.match(/\/Type\s*\/Page\b/g)?.length).toBe(3);
  expect(writes).toEqual([]);
});
