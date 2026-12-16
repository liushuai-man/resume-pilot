import { test, expect } from '@playwright/test';

test('原地配置面试官、暂停保留草稿、断线只重试出题', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user-storage', JSON.stringify({ state: {
    user: { id: 'account-a', github_login: 'fixture' }, isLoggedIn: true, isGuest: false,
  }, version: 0 })));
  const personas = [
    { id: 'chen', name: '陈序', traits: '专业严谨', style: 'precise', prompt: '关注细节。' },
    { id: 'lin', name: '林知夏', traits: '温和耐心', style: 'patient', prompt: '先鼓励再追问。' },
  ].map(p => ({ ...p, preset: true, revision: 1 }));
  const q = { id: 'q', content: '介绍一个近期项目。' };
  const run = {
    sessionId: 's', revision: 1, phase: 'awaiting_answer', elapsedMs: 0, targetPosition: '前端工程师',
    resumeTitle: '前端开发简历', interviewer: personas[1], currentQuestion: q, questions: [q], answers: [],
    skipped: [], progress: { mainIndex: 1, mainMin: 5, mainLimit: 10, followUpsUsed: 0 },
  };
  let answers = 0;
  let pending = '';
  let retries = 0;
  let published = false;
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    if (path === '/api/auth/me') return ok({ id: 'account-a', github_login: 'fixture' });
    if (path === '/api/resume') return ok([{ id: 'r', title: '前端开发简历', content: { basicInfo: { name: '林晓' }, projects: [] } }]);
    if (path.endsWith('/capabilities')) return ok({ enabled: true, detailed: true });
    if (path.endsWith('/personas')) return ok(personas);
    if (path.endsWith('/start')) {
      expect(req.postDataJSON()).toMatchObject({ personaRef: { id: 'lin', revision: 1 }, override: '关注可访问性。' });
      return ok(run);
    }
    if (path.endsWith('/pause')) return ok({ ...run, revision: 2, phase: 'paused' });
    if (path.endsWith('/resume')) return ok({ ...run, revision: 3 });
    if (path.endsWith('/answer')) {
      answers++;
      expect(req.postDataJSON()).toMatchObject({ revision: 3, answer: '做了一个编辑器' });
      pending = req.postDataJSON().submissionId;
      return ok({ submissionId: pending });
    }
    if (path.endsWith('/sessions/s')) return ok({ ...run, currentQuestion: null, phase: 'awaiting_next', pendingSubmissionId: pending });
    if (path.endsWith('/results/result-a')) return ok({
      id: 'result-a', status: published ? 'completed' : 'failed', run: { session_id: 's', revision: 7 },
      position: run.targetPosition, created_at: '2026-12-16T00:00:00Z',
      report: published ? {
        reportVersion: 'interview-report-v4-main-group', overallScore: 80, dimensionScores: [],
        strengths: [], weaknesses: [], suggestions: [], questions: [q],
        answers: [{ questionId: q.id, content: '做了一个编辑器' }],
        questionEvaluations: [{ questionId: q.id, score: 8, feedback: '补充可访问性指标' }],
      } : null,
    });
    if (path.endsWith('/v2/finish')) {
      expect(req.postDataJSON()).toEqual({ sessionId: 's', revision: 7 });
      published = true;
      return ok({ phase: 'completed', resultId: 'result-a' });
    }
    if (path.endsWith('/next-question')) {
      expect(req.postDataJSON().submissionId).toBe(pending);
      if (!retries++) return route.fulfill({ status: 503, json: { message: '生成失败' } });
      return ok({ ...run, currentQuestion: { id: 'q2', content: '如何支持键盘操作？', followUpFrom: 'q' } });
    }
    return ok([]);
  });
  await page.goto('/interviews');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.getByText('准备面试', { exact: true }).click();
  await page.getByRole('button', { name: /林知夏/ }).click();
  await expect(page.locator('#role-prompt')).toHaveValue('先鼓励再追问。');
  await page.locator('#role-prompt').fill('关注可访问性。');
  await page.screenshot({ path: test.info().outputPath('setup.png'), fullPage: true, animations: 'disabled', scale: 'css' });
  await expect(page).toHaveURL(/\/interviews$/);
  await click('开始面试');
  const input = page.getByLabel('文字回答');
  await input.fill('做了一个编辑器');
  await click('对话式');
  await click('专注答题');
  await click('暂停');
  await click('继续面试');
  await expect(input).toHaveValue('做了一个编辑器');
  await click('提交回答');
  await click('重新生成下一题');
  await expect(page.getByText('如何支持键盘操作？')).toBeVisible();
  expect(answers).toBe(1);
  await page.goto('/interviews/results/result-a');
  await page.getByRole('button', { name: /重新执行/ }).click();
  await expect(page.getByText(/补充可访问性指标/)).toBeVisible();
});
