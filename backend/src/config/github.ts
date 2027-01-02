type Settings = {
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GITHUB_REDIRECT_URI?: string;
  FRONTEND_URL?: string;
};

function httpUrl(value?: string) {
  if (!value || !URL.canParse(value)) return;
  const url = new URL(value);
  if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password &&
      !value.includes('?') && !value.includes('#')) return url;
}

export function githubIssues(settings: Settings): string[] {
  const issues: string[] = [];
  const { GITHUB_CLIENT_ID: id, GITHUB_CLIENT_SECRET: secret } = settings;
  if (!id || /\s/.test(id) || id === 'your-github-oauth-client-id') {
    issues.push('请填写有效的 GITHUB_CLIENT_ID');
  }
  if (!secret || /\s/.test(secret) || secret === 'your-github-oauth-client-secret') {
    issues.push('请填写有效的 GITHUB_CLIENT_SECRET');
  }
  const callback = httpUrl(settings.GITHUB_REDIRECT_URI);
  if (callback?.pathname !== '/api/auth/github/callback') {
    issues.push('GITHUB_REDIRECT_URI 应为 HTTP(S) 地址且路径为 /api/auth/github/callback');
  }
  if (httpUrl(settings.FRONTEND_URL)?.pathname !== '/') {
    issues.push('FRONTEND_URL 应为前端 HTTP(S) 源地址');
  }
  return issues;
}
