import assert from 'node:assert/strict';
import test from 'node:test';
import { githubIssues } from './github';

const local = {
  GITHUB_CLIENT_ID: 'sample',
  GITHUB_CLIENT_SECRET: 'private-test-value',
  GITHUB_REDIRECT_URI: 'http://localhost:3001/api/auth/github/callback',
  FRONTEND_URL: 'http://localhost:5173',
};

test('GitHub OAuth 支持本地双端口和线上同源回调', () => {
  assert.deepEqual(githubIssues(local), []);
  assert.deepEqual(githubIssues({
    ...local,
    FRONTEND_URL: 'https://resume.example.com/',
    GITHUB_REDIRECT_URI: 'https://resume.example.com/api/auth/github/callback',
  }), []);
});

test('缺少凭据或沿用旧模板时停用 GitHub 登录', () => {
  for (const id of [undefined, '', ' ', 'your-github-oauth-client-id']) {
    const errors = githubIssues({ ...local, GITHUB_CLIENT_ID: id });
    assert.match(errors.join(), /GITHUB_CLIENT_ID/);
    assert.ok(!errors.join().includes(local.GITHUB_CLIENT_SECRET));
  }
  for (const secret of [undefined, '', 'your-github-oauth-client-secret']) {
    assert.match(githubIssues({ ...local, GITHUB_CLIENT_SECRET: secret }).join(), /GITHUB_CLIENT_SECRET/);
  }
});

test('拒绝缺失、路径错误或携带额外参数的回调及非法前端地址', () => {
  for (const uri of [undefined, 'bad', local.FRONTEND_URL, local.GITHUB_REDIRECT_URI + '?x=1']) {
    assert.match(githubIssues({ ...local, GITHUB_REDIRECT_URI: uri }).join(), /GITHUB_REDIRECT_URI/);
  }
  assert.match(githubIssues({ ...local, FRONTEND_URL: 'file:///'}).join(), /FRONTEND_URL/);
});
