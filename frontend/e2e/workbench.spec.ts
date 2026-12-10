import { test, expect } from '@playwright/test';

test('account chat loads cloud history, persists replies, detects truncation and deletes', async ({ page }) => {
  const sessionId = '11111111-1111-4111-8111-111111111111';
  const messages: { id: string; role: string; content: string; status: string; requestId: string }[] = [];
  let exists = false;
  let truncate = false;
  await page.addInitScript(() => localStorage.setItem('user-storage', JSON.stringify({ state: {
    user: { id: 'account-a', github_login: 'fixture' }, isLoggedIn: true, isGuest: false,
  }, version: 0 })));
  await page.route('**/api/**', async (route) => {
    const req = route.request(); const path = new URL(req.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    if (path === '/api/auth/me') return ok({ id: 'account-a', github_login: 'fixture' });
    if (path === '/api/resume') return ok([]);
    if (path === '/api/ai/workbench/sessions') {
      if (req.method() === 'POST') exists = true;
      const session = { id: sessionId, title: '测试会话', resume_id: null };
      return ok(req.method() === 'POST' ? session : exists ? [session] : []);
    }
    if (path.endsWith('/messages/stream')) {
      const data = req.postDataJSON();
      expect(Object.keys(data).sort()).toEqual(['requestId', 'text']);
      if (!truncate) messages.push({ id: 'user', role: 'user', content: data.text, status: 'done', requestId: data.requestId }, { id: 'assistant', role: 'assistant', content: '云端保存的回复', status: 'done', requestId: data.requestId });
      return route.fulfill({ contentType: 'text/event-stream', body: `data: ${JSON.stringify({ type: 'delta', delta: '云端保存的回复' })}\n\n` + (truncate ? '' : `data: ${JSON.stringify({ type: 'completed', content: '云端保存的回复' })}\n\n`) });
    }
    if (path === `/api/ai/workbench/sessions/${sessionId}`) {
      if (req.method() === 'DELETE') { exists = false; messages.length = 0; return ok(null); }
      return ok({ id: sessionId, resumeId: null, messages });
    }
    return ok([]);
  });
  await page.goto('/workbench');
  const input = page.getByRole('textbox', { name: '向 Agent 发送消息' });
  await input.fill('整理求职计划');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.getByText('云端保存的回复', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('云端保存的回复', { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('workbench.png') });
  truncate = true;
  await input.fill('模拟断线');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('连接已中断');
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: '删除', exact: true }).click();
  await expect(page.getByText('今天，想从哪里开始？', { exact: true })).toBeVisible();
});


test('job reports stay scoped during resume switching and historical evidence remains readable', async ({ page }) => {
  const date = '2026-01-01T00:00:00.000Z';
  const profile = { id: 'profile-2', jobDescriptionId: 'job-a', jobTitle: '前端开发', version: 2, status: 'confirmed', responsibilities: [], requiredSkills: [], preferredSkills: [], keywords: [], createdAt: date, updatedAt: date };
  const report = (resumeId: string, version: number, score: number) => ({
    id: resumeId + '-' + version, jobDescriptionId: 'job-a', jobProfileId: 'profile-' + version,
    jobProfileVersion: version, resumeId, resumeUpdatedAt: date, createdAt: date, score,
    overallConfidence: 1, modelName: 'fixture', promptVersion: 'v1', evaluatorVersion: 'v1',
    dimensions: [], stale: version === 1,
    requirements: [{ requirementId: 'requirement', requirementName: '沟通', category: 'required_skill',
      status: 'insufficient_evidence', confidence: 1, jdEvidence: '岗位需要沟通', section: 'projects' }],
  });
  let releaseOld!: () => void;
  let oldStarted!: () => void;
  const old = new Promise<void>((done) => { releaseOld = done; });
  const requested = new Promise<void>((done) => { oldStarted = done; });
  await page.addInitScript(() => localStorage.setItem('user-storage', JSON.stringify({ state: {
    user: { id: 'account-a', github_login: 'fixture' }, isLoggedIn: true, isGuest: false,
  }, version: 0 })));
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    if (url.pathname === '/api/auth/me') return ok({ id: 'account-a', github_login: 'fixture' });
    if (url.pathname === '/api/resume') return ok([{ id: 'resume-a', title: '简历甲', content: {} }, { id: 'resume-b', title: '简历乙', content: {} }]);
    if (url.pathname === '/api/interviews/results' || url.pathname === '/api/interview/results') return ok([]);
    if (url.pathname === '/api/jobs') return ok([{ id: 'job-a', title: '前端开发', rawText: '岗位需要沟通', latestProfile: profile }]);
    if (url.pathname.endsWith('/profiles')) return ok([profile]);
    if (url.pathname.endsWith('/match/latest')) {
      if (url.searchParams.get('resumeId') === 'resume-a') {
        oldStarted();
        await old;
        return ok(report('resume-a', 2, 42));
      }
      return ok(report('resume-b', 2, 83));
    }
    if (url.pathname.endsWith('/match/history')) {
      expect(url.searchParams.get('resumeId')).toBe('resume-b');
      return ok([report('resume-b', 2, 83), report('resume-b', 1, 60)]);
    }
    return ok(null);
  });
  await page.goto('/jobs');
  await page.getByRole('button', { name: 'ATS 与岗位匹配' }).click();
  await requested;
  await page.getByRole('combobox', { name: '选择评估简历' }).selectOption('resume-b');
  await page.getByRole('button', { name: '岗位匹配分' }).click();
  await expect(page.getByText('83', { exact: true })).toBeVisible();
  const arrival = page.waitForResponse((response) => response.url().includes('/match/latest') && response.url().includes('resume-a'));
  releaseOld();
  await arrival;
  await page.getByRole('button', { name: '查看匹配历史' }).click();
  await expect(page.getByText('83', { exact: true })).toBeVisible();
  await expect(page.getByText('42', { exact: true })).toHaveCount(0);
  await page.getByRole('combobox', { name: '选择匹配记录' }).selectOption('resume-b-1');
  await expect(page.getByText('报告已过期')).toBeVisible();
  await expect(page.getByText('JD 证据：岗位需要沟通')).toBeVisible();
  await expect(page.getByRole('link', { name: '定位并优化' })).toHaveCount(0);
  await page.getByRole('link', { name: '准备岗位面试' }).click();
  await expect(page.getByRole('heading', { name: '准备模拟面试' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '面试记录' })).toBeVisible();
  await expect(page.getByRole('button', { name: '选择简历', exact: true })).toContainText('简历乙');
  await expect(page.getByRole('button', { name: '选择目标岗位' })).toContainText('前端开发');
  await expect(page.getByRole('button', { name: '开始面试', exact: true })).toBeEnabled();
});
