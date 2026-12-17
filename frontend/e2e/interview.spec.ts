import { test, expect } from '@playwright/test';

test('无简历陪练支持提示、刷新恢复、重答和查看小结', async ({ page }) => {
  const user = { id: 'practice-user', github_login: 'fixture' };
  await page.addInitScript(user => localStorage.setItem('user-storage', JSON.stringify({
    state: { user, isLoggedIn: true, isGuest: false }, version: 0,
  })), user);
  const goal = '解释技术取舍';
  const q = { id: 'q', content: '为什么选择这一方案？' };
  const attempts: { attemptId: string; answer: string; questionId: string; question: string; hint: string; feedback: string; retry: boolean }[] = [];
  let phase = '';
  let revision = 0;
  let hint = '';
  let failed = false;
  let submission: { submissionId: string; answer: string };
  let count = 0;
  const summary = { session_id: 's', goal, completed_at: '2026-12-16T00:00:00Z', summary: '练习 1 题，作答 2 次，其中重答 1 次。' };
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    const show = () => ok({ sessionId: 's', mode: 'coaching', phase, revision, currentQuestion: q,
      practice: { goal, attempts, hint, replacementsLeft: 3 }, progress: { mainIndex: 1, mainLimit: 3 },
      pendingSubmissionId: phase === 'awaiting_feedback' ? submission.submissionId : undefined });
    if (path === '/api/auth/me') return ok(user);
    if (path.endsWith('/personas')) return ok([{ id: 'coach', name: '林教练', traits: '耐心', revision: 3, prompt: '耐心引导' }]);
    if (path.endsWith('/capabilities')) return ok({ enabled: false, coaching: true });
    if (path.endsWith('/practice-summaries')) return ok(phase === 'completed' ? [summary] : []);
    if (path.endsWith('/practice-summaries/s')) return ok({ ...summary, attempts });
    if (path.endsWith('/sessions')) return ok(!phase || phase === 'completed' ? [] : [{
      session_id: 's', mode: 'coaching', phase, revision, session: { title: goal }, updated_at: summary.completed_at,
    }]);
    if (path.endsWith('/sessions/s')) return show();
    if (path.endsWith('/start')) {
      expect(req.postDataJSON()).toEqual({ mode: 'coaching', goal, plan: 'decisions', personaRef: { id: 'coach', revision: 3 }, startKey: expect.any(String) });
      phase = 'awaiting_answer';
      return show();
    }
    if (path.endsWith('/practice-actions')) {
      const body = req.postDataJSON();
      expect(body).toMatchObject({ revision, questionId: 'q', actionId: expect.any(String) });
      if (body.action === 'hint') hint = '先说资源限制。';
      if (body.action === 'retry') phase = 'awaiting_answer';
      revision++;
      return show();
    }
    if (path.endsWith('/answer')) {
      count++;
      submission = req.postDataJSON();
      phase = 'awaiting_feedback';
      revision++;
      return ok({ submissionId: submission.submissionId });
    }
    if (path.endsWith('/next-question')) {
      expect(req.postDataJSON().submissionId).toEqual(submission.submissionId);
      if (!failed) {
        failed = true;
        return route.fulfill({ status: 503, json: { message: '反馈暂不可用' } });
      }
      attempts.push({ attemptId: submission.submissionId, answer: submission.answer, questionId: q.id,
        question: q.content, hint, retry: !!attempts.length, feedback: attempts.length ? '交代了时间限制。' : '请补充限制条件。' });
      phase = 'reviewing';
      revision++;
      return show();
    }
    if (path.endsWith('/finish')) {
      phase = 'completed';
      return ok({ mode: 'coaching', sessionId: 's', phase, summaryId: 's' });
    }
    return ok([]);
  });
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await page.goto('/interviews');
  await page.getByText('设置目标').click();
  await click(goal);
  await expect(page.getByLabel('训练目标')).toHaveValue(goal);
  await page.getByLabel('训练计划').selectOption('decisions');
  await page.getByLabel('陪练教练').selectOption('coach');
  await click('开始陪练');
  await click('提示');
  await expect(page.getByText('先说资源限制。')).toBeVisible();
  const answer = page.getByLabel('陪练回答');
  await answer.fill('交付更快');
  await click('获取反馈');
  await expect(page.getByRole('button', { name: '继续获取反馈' })).toBeVisible();
  await page.reload();
  await click('继续练习');
  await click('继续获取反馈');
  await click('再答一次');
  await expect(answer).toHaveValue('');
  await answer.fill('上线只剩两天，复用已有服务能缩短交付时间。');
  await click('获取反馈');
  await expect(page.getByText('交代了时间限制。')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('practice.png'), scale: 'css' });
  page.once('dialog', dialog => dialog.accept());
  await click('结束练习');
  await expect(page.getByText(summary.summary)).toBeVisible();
  await click('返回面试首页');
  await page.getByRole('button', { name: /重答 1 次/ }).click();
  await expect(page.getByText('陪练反馈')).toHaveCount(2);
  expect(count).toBe(2);
});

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
  const answered = { ...run, answers: [{ questionId: q.id, content: '做了一个编辑器' }] };
  let answers = 0;
  let pending = '';
  let retries = 0;
  let published = false;
  let deepReview = false;
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    if (path === '/api/auth/me') return ok({ id: 'account-a', github_login: 'fixture' });
    if (path === '/api/resume') return ok([{ id: 'r', title: '前端开发简历', content: { basicInfo: { name: '林晓' }, projects: [] } }]);
    if (path.endsWith('/capabilities')) return ok({ enabled: true, detailed: true, coaching: true });
    if (path.endsWith('/personas')) return ok(personas);
    if (path.endsWith('/sessions')) return ok([{
      session_id: 'older', mode: 'simulation', phase: 'paused', updated_at: '2026-12-16T00:00:00Z',
      session: { title: '旧面试' }, targetPosition: '前端工程师', resumeTitle: '冻结简历', profileVersion: 2,
      answered: 2, skipped: 1,
    }]);
    if (path.endsWith('/start')) {
      expect(req.postDataJSON()).toMatchObject({ personalized: true, personaRef: { id: 'lin', revision: 1 }, override: '关注可访问性。' });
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
    if (path.endsWith('/sessions/s')) return ok({ ...answered, currentQuestion: null, phase: 'awaiting_next', pendingSubmissionId: pending });
    if (path.endsWith('/results/result-a')) return ok({
      id: 'result-a', status: published ? 'completed' : 'failed', run: { session_id: 's', revision: 7 },
      position: run.targetPosition, created_at: '2026-12-16T00:00:00Z',
      report: published ? {
        reportVersion: 'interview-report-v4-main-group', overallScore: 80, dimensionScores: [],
        strengths: [], weaknesses: [], suggestions: [], questions: [q],
        answers: [{ questionId: q.id, content: deepReview ? '编辑器耗时降低20%' : '做了一个编辑器' }],
        review: deepReview ? {
          version: 'simulation-review-v1',
          impressions: [{ questionId: q.id, text: '我希望了解测量方式', quote: '编辑器耗时降低20%' }],
          plan: [{ questionId: q.id, goal: '解释编辑器性能指标', exercise: '重答并说明基线' }],
          items: [{ questionId: q.id, intent: '验证效果', outline: '说明基线与结果',
            checks: [{ resumeQuote: '耗时降低30%', answerQuote: '耗时降低20%' }] }],
        } : undefined,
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
      return ok({ ...answered, currentQuestion: { id: 'q2', content: '如何支持键盘操作？', followUpFrom: 'q' } });
    }
    return ok([]);
  });
  await page.goto('/interviews');
  const click = (name: string) => page.getByRole('button', { name, exact: true }).click();
  await expect(page.getByText('已暂停 · 已答 2 题 · 跳过 1 题')).toBeVisible();
  await expect(page.getByText('冻结简历 · 前端工程师 · 画像 V2')).toBeVisible();
  await page.getByText('准备面试', { exact: true }).click();
  await page.getByRole('button', { name: /林知夏/ }).click();
  await expect(page.locator('#role-prompt')).toHaveValue('先鼓励再追问。');
  await page.locator('#role-prompt').fill('关注可访问性。');
  await page.screenshot({ path: test.info().outputPath('setup.png'), fullPage: true, animations: 'disabled', scale: 'css' });
  await expect(page).toHaveURL(/\/interviews$/);
  const personalize = page.getByRole('checkbox', { name: /本场启用历史个性化/ });
  await expect(personalize).not.toBeChecked();
  await personalize.check();
  await click('开始面试');
  const input = page.getByLabel('文字回答');
  await input.fill('做了一个编辑器');
  await expect(page.getByRole('button', { name: /对话式|专注答题|沉浸式/ })).toHaveCount(0);
  await click('暂停');
  await click('继续面试');
  await expect(input).toHaveValue('做了一个编辑器');
  await click('提交回答');
  const log = page.getByRole('log', { name: '面试对话' });
  await expect(log).toContainText('做了一个编辑器');
  await click('重新生成下一题');
  await expect(page.getByText('如何支持键盘操作？')).toBeVisible();
  await expect(log).toContainText(q.content);
  await expect(log.getByText('做了一个编辑器')).toHaveCount(1);
  await expect(input).toHaveValue('');
  await page.screenshot({ path: test.info().outputPath('conversation.png'), scale: 'css' });
  expect(answers).toBe(1);
  await page.goto('/interviews/results/result-a');
  await page.getByRole('button', { name: /重新执行/ }).click();
  await expect(page.getByText(/补充可访问性指标/)).toBeVisible();
  await click('专项训练');
  await expect(page.getByLabel('训练目标')).toHaveValue(q.content);
  deepReview = true;
  await page.goto('/interviews/results/result-a');
  await expect(page.getByText('面试官印象')).toBeVisible();
  await page.getByText('查看第 1 次回答').first().click();
  await expect(page.locator('#answer-q')).toBeInViewport();
  await expect(page.getByText('简历数据待核实')).toBeVisible();
  await expect(page.getByText(/参考思路 · 说明基线/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: test.info().outputPath('review.png'), scale: 'css', fullPage: true });
  await click('练习这个目标');
  await expect(page.getByLabel('训练目标')).toHaveValue('解释编辑器性能指标');
});

test('报告进入 Chat，切到追问重答并返回原题，来源删除后不可读', async ({ page }) => {
  const user = { id: 'review-user', github_login: 'fixture' };
  await page.addInitScript(user => localStorage.setItem('user-storage', JSON.stringify({
    state: { user, isLoggedIn: true, isGuest: false }, version: 0,
  })), user);
  const questions = [{ id: 'main', content: '介绍一次性能优化' },
    { id: 'follow', content: '如何确认收益？', followUpFrom: 'main' }];
  let removed = false;
  let sent;
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    if (path.endsWith('/auth/me')) return ok(user);
    if (path.endsWith('/capabilities')) return ok({ coaching: false });
    if (path.endsWith('/results/r')) return ok({
      id: 'r', status: 'completed', position: '开发', created_at: '2026-12-16T00:00:00Z',
      report: { reportVersion: 'interview-report-v4-main-group', overallScore: 70,
        dimensionScores: [], strengths: [], weaknesses: [], suggestions: [], questions,
        answers: questions.map(q => ({ questionId: q.id, content: q.id + '原回答' })),
        questionEvaluations: questions.map(q => ({ questionId: q.id, score: 7, feedback: '补充依据' })) },
    });
    if (path.endsWith('/interview-review')) {
      if (removed) return route.fulfill({ status: 404, json: { code: 404, message: '来源已删除' } });
      const q = questions.find(q => q.id === req.postDataJSON().questionId)!;
      return ok({ id: 'review-s', options: questions, context: { question: q.content, answer: q.id + '原回答',
        evaluation: { score: 7, feedback: '补充依据' } } });
    }
    if (path.endsWith('/sessions/review-s')) return ok({ id: 'review-s', resumeId: null, messages: [] });
    if (path.endsWith('/review-s/messages/stream')) {
      sent = req.postDataJSON();
      return route.fulfill({ contentType: 'text/event-stream', body: 'data: {"type":"completed","content":"新回答补充了基线"}\n\n' });
    }
    return ok([]);
  });
  await page.goto('/interviews/results/r');
  await page.getByText('在 Chat 讨论').first().click();
  await page.getByLabel('向 Agent 发送消息').fill('第一题草稿');
  await page.getByLabel('切换复盘题目').selectOption('follow');
  await page.getByRole('button', { name: '重新作答' }).click();
  const box = page.getByLabel('向 Agent 发送消息');
  await expect(box).toHaveValue('');
  await box.fill('基线是三秒');
  await page.getByRole('button', { name: '发送消息', exact: true }).click();
  await expect(page.getByText('新回答补充了基线')).toBeVisible();
  expect(sent).toMatchObject({ review: { resultId: 'r', questionId: 'follow', mode: 'retry' }, text: '基线是三秒' });
  await page.screenshot({ path: test.info().outputPath('review-chat.png'), scale: 'css' });
  await page.getByText('返回报告原题').click();
  await expect(page).toHaveURL(/results\/r#answer-follow/);
  await expect(page.locator('#answer-follow')).toBeInViewport();
  await expect(page.locator('#answer-follow')).toContainText('7/10');
  removed = true;
  await page.locator('#answer-follow').getByText('重新作答').click();
  await expect(page.getByText(/无法读取复盘/)).toBeVisible();
  await expect(box).toHaveCount(0);
});

test('成长趋势按同口径分组，样本不足时隐藏分数变化', async ({ page }) => {
  const user = { id: 'growth-user', github_login: 'fixture' };
  await page.addInitScript(user => localStorage.setItem('user-storage', JSON.stringify({
    state: { user, isLoggedIn: true, isGuest: false }, version: 0,
  })), user);
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    const trend = ['a', 'a', 'b', undefined].map((comparisonKey, i) => ({
      comparisonKey, id: 'r' + i, position: '开发', date: '2026-12-1' + i, score: 60 + i,
    }));
    const data = path.endsWith('/profile/overview') ? {
      user, interview: { trend }, positionProfiles: [], capabilityProfile: [], capabilityMinimumSamples: 3,
    } : user;
    return route.fulfill({ json: { code: 200, data } });
  });
  await page.goto('/profile/insights');
  const selector = page.getByLabel('选择趋势分组');
  await expect(selector.locator('option')).toHaveCount(2);
  await expect(page.getByRole('button', { name: /的面试报告/ })).toHaveCount(2);
  await selector.selectOption('b');
  await expect(page.getByText(/可比证据不足/)).toBeVisible();
  await expect(page.getByRole('button', { name: /的面试报告/ })).toHaveCount(0);
});
