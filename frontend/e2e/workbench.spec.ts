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
    if (url.pathname.startsWith('/api/interview/v2/') && !url.pathname.endsWith('/personas')) return ok([]);
    if (url.pathname.endsWith('/personas')) return ok([{ id: 'chen', name: '陈序', prompt: '追问', style: 'precise', preset: true, revision: 1 }]);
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
  const requests: string[] = [];
  page.on('request', req => requests.push(new URL(req.url()).pathname));
  await page.goto('/jobs');
  const job = page.getByRole('button', { name: /前端开发.*查看岗位/ });
  await expect(job).toBeVisible();
  expect(requests).not.toContain('/api/jobs/job-a/profiles');
  expect(requests).not.toContain('/api/jobs/job-a/match/latest');
  await job.click();
  await expect(page.getByRole('link', { name: '准备岗位面试' })).toBeVisible();
  expect(requests).not.toContain('/api/jobs/job-a/match/latest');
  await page.getByRole('button', { name: '简历匹配', exact: true }).click();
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
  await page.reload();
  await expect(page.getByRole('combobox', { name: '选择评估简历' })).toHaveValue('resume-b');
  await expect(page.getByText('83', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: '准备岗位面试' }).click();
  await page.getByText('准备面试', { exact: true }).click();
  await expect(page.getByRole('heading', { name: '面试记录' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: '简历', exact: true })).toHaveValue('简历乙');
  await expect(page.getByRole('textbox', { name: '目标岗位', exact: true })).toHaveValue(/前端开发/);
  await expect(page.getByRole('button', { name: '开始面试', exact: true })).toBeEnabled();
});


for (const enterInterview of [false, true]) test(enterInterview
  ? '面试准备核对编辑中和已保存的草稿，应用成功才跳转'
  : 'Chat confirms JD creation and runs structure checking through the business API', async ({ page }) => {
  const date = '2026-01-01T00:00:00.000Z';
  const resume = { id: 'resume-a', title: '测试简历', updated_at: date, content: {} };
  const session = { id: '11111111-1111-4111-8111-111111111111', title: '测试会话' };
  const jobs: Array<{ id: string; title: string; rawText: string }> = [];
  const confirmed = { id: 'profile-ready', jobDescriptionId: 'job-ready', jobTitle: '已确认岗位', version: 1, status: 'confirmed' };
  const readyJob = { id: 'job-ready', title: '已确认岗位', rawText: '岗位需要沟通', latestProfile: confirmed };
  let applied = 0;
  let stale = false;
  let reviewDraft: object | null = null;
  const match = () => ({
    id: 'analysis', jobDescriptionId: readyJob.id, jobProfileId: confirmed.id, jobProfileVersion: 1,
    resumeId: resume.id, resumeUpdatedAt: resume.updated_at, score: 82, dimensions: [], overallConfidence: 1,
    modelName: 'fixture', promptVersion: 'v1', evaluatorVersion: 'v1', createdAt: date, stale: false,
    requirements: [{ requirementId: 'communication', requirementName: '沟通', category: 'required_skill',
      status: 'insufficient_evidence', confidence: 1, jdEvidence: '岗位需要沟通', section: 'projects' }],
  });
  await page.addInitScript(() => localStorage.setItem('user-storage', JSON.stringify({ state: {
    user: { id: 'account-a', github_login: 'fixture' }, isLoggedIn: true, isGuest: false,
  }, version: 0 })));
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    if (path === '/api/auth/me') return ok({ id: 'account-a', github_login: 'fixture' });
    if (path === '/api/resume') return ok([resume]);
    if (path === '/api/ai/workbench/sessions') return ok([session]);
    if (path === '/api/ai/workbench/sessions/' + session.id) return ok({ ...session, resumeId: resume.id, messages: [] });
    if (path === '/api/ai/workbench/sessions/' + session.id + '/review-draft') {
      if (req.method() === 'PUT') {
        const draft = req.postDataJSON().draft;
        reviewDraft = draft ? { ...draft, jobProfileId: confirmed.id } : null;
        return ok(null);
      }
      return ok(reviewDraft);
    }
    if (path === '/api/jobs' && req.method() === 'POST') {
      const job = { id: 'job-saved', ...req.postDataJSON() };
      jobs.push(job);
      return ok(job);
    }
    if (path === '/api/jobs') return ok([readyJob, ...jobs]);
    if (path === '/api/jobs/job-ready/profiles') return ok([confirmed]);
    if (path === '/api/jobs/job-ready/match/latest') return ok({ ...match(), stale });
    if (path === '/api/jobs/job-ready/match') {
      expect(req.postDataJSON()).toMatchObject({ resumeId: resume.id });
      return ok(match());
    }
    if (path === '/api/jobs/job-ready/match/optimize') return ok({
      analysisId: 'analysis', requirementIndex: 0, fieldId: 'project-description', requirementName: '沟通',
      jdEvidence: '岗位需要沟通', originalText: '维护后台', suggestedText: '与产品团队共同维护后台',
      reason: '描述协作范围', usedUserFacts: [], mode: 'suggestion', suggestionToken: 'fixture',
    });
    if (path === '/api/jobs/job-ready/match/apply') {
      expect(req.postDataJSON()).toMatchObject({ analysisId: 'analysis', requirementIndex: 0, suggestedText: '与产品团队共同维护后台' });
      applied++;
      resume.updated_at = '2026-01-02T00:00:00.000Z';
      return ok({ resume, versionId: 'version', actionId: 'action' });
    }
    if (path.endsWith('/profiles')) return ok([]);
    if (path === '/api/resume/resume-a/ats' && req.method() === 'POST') {
      return ok({ resumeId: resume.id, resumeTitle: resume.title, resumeUpdatedAt: date, score: 71, maxScore: 100,
        scorerVersion: 'fixture', analyzedAt: date, summary: { errors: 0, warnings: 0, suggestions: 0 },
        dimensions: [], issues: [], limitations: [] });
    }
    return ok(null);
  });
  await page.goto('/workbench?resume=resume-a&chat=' + session.id);
  const input = page.getByRole('textbox', { name: '向 Agent 发送消息' });
  await input.fill('添加 JD');
  await page.getByRole('button', { name: '发送消息' }).click();
  const task = page.getByRole('region', { name: '添加 JD' });
  await task.getByLabel('岗位名称').fill('真实保存路径测试');
  await task.getByLabel('JD 原文').fill('负责前端平台的设计和维护，需要与跨职能团队共同推动需求交付和体验改进。');
  expect(jobs).toHaveLength(0);
  await task.getByRole('button', { name: '确认并保存 JD' }).click();
  await expect(page.getByRole('textbox', { name: '选择目标岗位' })).toHaveValue('真实保存路径测试');
  await page.getByRole('button', { name: '检查简历结构', exact: true }).click();
  await page.getByRole('button', { name: '运行结构检查', exact: true }).click();
  await expect(page.getByText('71', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: '前往岗位信息' }).click();
  await expect(page.getByText('真实保存路径测试', { exact: true })).toBeVisible();
  await page.goto('/workbench?resume=resume-a&chat=' + session.id + '&jobId=job-ready&jobProfileId=profile-ready');
  await page.getByRole('button', { name: '岗位匹配', exact: true }).click();
  await page.getByRole('button', { name: '运行岗位匹配', exact: true }).click();
  await page.getByRole('button', { name: '审阅改动', exact: true }).click();
  await page.getByRole('button', { name: '生成岗位定向建议' }).click();
  await expect(page.getByRole('textbox', { name: '建议文本（可调整）' })).toHaveValue('与产品团队共同维护后台');
  expect(applied).toBe(0);
  const prepare = page.getByRole('button', { name: '准备面试', exact: true });
  if (enterInterview) {
    const editor = page.getByRole('textbox', { name: '建议文本（可调整）' });
    await editor.fill('尚未保存的编辑');
    await prepare.click();
    await expect(page.getByRole('dialog')).toContainText('尚未保存的编辑');
    await page.getByRole('button', { name: '返回审阅' }).click();
    await expect(editor).toHaveValue('尚未保存的编辑');
    await editor.fill('与产品团队共同维护后台');
  }
  await page.getByRole('button', { name: '保存审阅草稿', exact: true }).click();
  await expect(page.getByText('此会话有已保存的审阅草稿。')).toBeVisible();
  if (enterInterview) {
    const target = /\/interviews\?resumeId=resume-a&jobId=job-ready&jobProfileId=profile-ready/;
    await prepare.click();
    await page.getByRole('button', { name: '使用正式版本' }).click();
    await expect(page).toHaveURL(target);
    expect(applied).toBe(0);
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('此会话有已保存的审阅草稿。')).toBeVisible();
    await prepare.click();
    stale = true;
    const apply = page.getByRole('button', { name: '应用后准备面试' });
    await apply.click();
    await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
    expect(applied).toBe(0);
    stale = false;
    await apply.click();
    await expect(page).toHaveURL(target);
    expect(applied).toBe(1);
    return;
  }
  await page.reload();
  await page.getByRole('button', { name: '恢复审阅草稿', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '建议文本（可调整）' })).toHaveValue('与产品团队共同维护后台');
  await page.getByRole('button', { name: '应用建议', exact: true }).click();
  await expect(page.getByText('已应用并创建快照', { exact: true })).toBeVisible();
  expect(applied).toBe(1);
});


test('interview recovery keeps the saved session after a transient failure', async ({ page }) => {
  const key = 'resume-pilot:active-interview-session:account-a';
  const question = { id: 'q1', content: '请介绍你的项目。', section: '项目', sectionKey: 'projects', dimensionKeys: [] };
  let restoreRequests = 0;
  await page.addInitScript((storageKey) => {
    localStorage.setItem('user-storage', JSON.stringify({ state: {
      user: { id: 'account-a', github_login: 'fixture' }, isLoggedIn: true, isGuest: false,
    }, version: 0 }));
    localStorage.setItem(storageKey, 'active-session');
  }, key);
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    if (path === '/api/auth/me') return ok({ id: 'account-a', github_login: 'fixture' });
    if (path === '/api/resume') return ok([{ id: 'resume-a', title: '简历甲', content: {} }]);
    if (path === '/api/interview/sessions/active-session') {
      if (++restoreRequests === 1) return route.fulfill({ json: { code: -1, message: '暂时离线', data: null } });
      return ok({
        sessionId: 'active-session', resumeId: 'resume-a', targetPosition: '通用', maxQuestions: 3, minQuestions: 3,
        questionCountMode: 'fixed', questions: [question], answers: [], currentQuestion: question, isFinished: false,
        nextQuestionPending: false, context: { resumeTitle: '简历甲', resumeContent: {}, jobProfile: null, rubric: { mode: 'general', version: 'test' } },
      });
    }
    return ok([]);
  });
  await page.goto('/interviews');
  await expect(page.getByRole('alert')).toContainText('原场次已保留');
  await expect(page.getByRole('button', { name: '开始面试', exact: true })).toHaveCount(0);
  expect(await page.evaluate((storageKey) => localStorage.getItem(storageKey), key)).toBe('active-session');
  await page.getByRole('button', { name: '重试恢复面试' }).click();
  await expect(page.getByText('请介绍你的项目。', { exact: true })).toBeVisible();
  expect(restoreRequests).toBe(2);
});

test('切换简历不触发空保存，编辑后只提交当前简历及其版本', async ({ page }) => {
  const user = { id: 'account-a', github_login: 'fixture' };
  const version = '2026-01-01T00:00:00.000Z';
  const writes: { path: string; version: string }[] = [];
  await page.addInitScript(user => localStorage.setItem('user-storage', JSON.stringify({
    state: { user, isLoggedIn: true, isGuest: false }, version: 0,
  })), user);
  await page.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const id = path.split('/').pop();
    if (req.method() === 'PUT') writes.push({ path, version: req.postDataJSON().expectedUpdatedAt });
    const data = path === '/api/auth/me' ? user : path === '/api/resume' ? [] : {
      id, title: '简历' + id, updated_at: version, user_id: user.id,
      content: { basicInfo: { name: '测试' }, experience: [], education: [], skills: [], projects: [] },
    };
    await route.fulfill({ json: { code: 200, data } });
  });
  const title = page.getByPlaceholder('简历标题');
  await page.goto('/resumes/A/edit');
  await expect(title).toHaveValue('简历A');
  const navigate = (path: string) => page.evaluate(path => {
    history.pushState({}, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await navigate('/resumes');
  await expect(title).toHaveCount(0);
  await navigate('/resumes/B/edit');
  await expect(title).toHaveValue('简历B');
  await page.waitForTimeout(2300);
  expect(writes).toEqual([]);
  await title.fill('修改后的简历B');
  await title.press('Enter');
  await expect.poll(() => writes).toEqual([{ path: '/api/resume/B', version }]);
});

test('job draft is edited inline and confirmed before matching the selected resume', async ({ page }) => {
  const profile = {
    id: 'draft-a', jobDescriptionId: 'job-a', jobTitle: '前端开发', version: 1, status: 'draft',
    responsibilities: [], requiredSkills: [], preferredSkills: [], keywords: [],
  };
  const calls: string[] = [];
  await page.addInitScript(() => localStorage.setItem('user-storage', JSON.stringify({ state: {
    user: { id: 'account-a', github_login: 'fixture' }, isLoggedIn: true, isGuest: false,
  }, version: 0 })));
  await page.route('**/api/**', route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    if (path === '/api/auth/me') return ok({ id: 'account-a', github_login: 'fixture' });
    if (path === '/api/resume') return ok([{ id: 'a', title: '简历甲' }, { id: 'b', title: '简历乙' }]);
    if (path === '/api/jobs') return ok([{ id: 'job-a', title: '前端开发', rawText: '岗位需要沟通', latestProfile: profile }]);
    if (path.endsWith('/profiles')) return ok([profile]);
    if (path.endsWith('/profiles/draft-a') && req.method() === 'PUT') {
      calls.push(req.postDataJSON().jobTitle);
      return ok({ ...profile, ...req.postDataJSON() });
    }
    if (path.endsWith('/profiles/draft-a/confirm')) {
      calls.push('confirm');
      return ok({ ...profile, status: 'confirmed', jobTitle: '前端工程师' });
    }
    if (path === '/api/jobs/tasks' && req.method() === 'POST') {
      calls.push('match');
      expect(req.postDataJSON()).toEqual({ kind: 'match', jobId: 'job-a', resumeId: 'b', profileId: 'draft-a' });
      return ok({ id: 'task', kind: 'match', status: 'queued', job_id: 'job-a', resume_id: 'b' });
    }
    if (path === '/api/jobs/tasks') return ok([]);
    if (path.endsWith('/match/latest')) {
      calls.push('latest');
      return ok({ id: 'result', jobProfileId: profile.id, jobProfileVersion: 1, score: 87,
        createdAt: '2026-01-01T00:00:00.000Z', overallConfidence: 1, requirements: [], dimensions: [] });
    }

    return ok(null);
  });
  await page.goto('/jobs');
  await page.getByRole('button', { name: /前端开发.*查看岗位/ }).click();
  await page.getByRole('button', { name: '编辑画像' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const title = page.getByRole('textbox', { name: '岗位', exact: true });
  await title.fill('取消修改');
  await page.getByRole('button', { name: '取消编辑' }).click();
  await expect(title).toHaveCount(0);
  await page.getByRole('button', { name: '编辑画像' }).click();
  await expect(title).toHaveValue('前端开发');
  await title.fill('前端工程师');
  await page.getByLabel('选择首次匹配简历').selectOption('b');
  await page.getByRole('button', { name: '确认画像并开始匹配' }).click();
  await expect(page.getByText('87', { exact: true })).toBeVisible();
  expect(calls).toEqual(['前端工程师', 'confirm', 'match', 'latest']);
});

test('job screenshots resume after reload, require review and show stale scores', async ({ page }) => {
  const draft = '前端工程师\n示例科技有限公司\n负责企业管理系统前端工程化，熟悉 TypeScript 与自动化测试。';
  const jobs = [{ id: 'old', title: '旧岗位', rawText: draft, latestProfile: { status: 'confirmed' },
    matches: [{ resumeId: 'a', resumeTitle: '简历甲', score: 76, stale: true }] }];
  let uploaded = false;
  let accepted = false;
  let ready = false;
  let created = false;
  await page.addInitScript(() => localStorage.setItem('user-storage', JSON.stringify({ state: {
    user: { id: 'account-a', github_login: 'fixture' }, isLoggedIn: true, isGuest: false,
  }, version: 0 })));
  await page.route('**/api/**', route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ok = (data: unknown) => route.fulfill({ json: { code: 200, data } });
    if (path === '/api/auth/me') return ok({ id: 'account-a', github_login: 'fixture' });
    if (path === '/api/jobs/tasks' && req.method() === 'POST') {
      if (req.headers()['content-type'].includes('multipart')) {
        expect(req.postData()?.match(/name="images"/g)).toHaveLength(2);
        uploaded = true;
        return ok({ id: 'scan', kind: 'ocr', status: 'queued' });
      }
      expect(req.postDataJSON()).toEqual({ kind: 'profile', jobId: 'new' });
      accepted = true;
      return ok({ id: 'parse', kind: 'profile', job_id: 'new', status: 'queued' });
    }
    if (path === '/api/jobs/tasks/scan') { uploaded = false; return ok(null); }
    if (path === '/api/jobs/tasks') return ok(accepted
      ? [{ id: 'parse', kind: 'profile', job_id: 'new', status: 'running' }]
      : uploaded ? [{ id: 'scan', kind: 'ocr', status: ready ? 'completed' : 'running', draft: ready ? draft : null }] : []);
    if (path === '/api/jobs' && req.method() === 'POST') {
      expect(req.postDataJSON()).toMatchObject({ title: '前端工程师', company: '示例科技有限公司', rawText: draft });
      created = true;
      return ok({ id: 'new', ...req.postDataJSON() });
    }
    if (path === '/api/jobs') return ok(jobs);
    return ok(null);
  });
  await page.goto('/jobs');
  await expect(page.getByRole('button', { name: /76 分.*需更新.*简历甲/ })).toBeVisible();
  await page.getByRole('button', { name: '新增岗位' }).click();
  const image = { name: 'test.png', mimeType: 'image/png', buffer: Buffer.from('fixture') };
  await page.locator('input[type=file][multiple]').setInputFiles([image, image]);
  await page.getByRole('button', { name: '识别 2 张截图' }).click();
  await expect(page.getByText(/识别截图.*处理中/)).toBeVisible();
  ready = true;
  await page.reload();
  await page.getByRole('button', { name: '核对草稿' }).click();
  await expect(page.getByPlaceholder('在这里粘贴 JD 原文...')).toHaveValue(draft);
  expect(created).toBe(false);
  await page.getByRole('button', { name: '保存并分析' }).click();
  await expect(page.getByRole('button', { name: /前端工程师.*生成中/ })).toBeVisible();
  expect(accepted).toBe(true);
});
