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
