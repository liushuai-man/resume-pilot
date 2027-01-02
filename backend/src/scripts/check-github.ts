import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { githubIssues } from '../config/github';

const production = process.argv[2] === '--production';
const file = production ? '.env.production' : '.env';

function check() {
  if (process.argv.length > (production ? 3 : 2)) {
    console.error('用法 pnpm check:github [--production]');
    return 1;
  }
  let settings: ReturnType<typeof parseEnv>;
  try {
    settings = parseEnv(readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'));
  } catch {
    console.error(`无法读取根目录 ${file}`);
    return 1;
  }
  const issues = githubIssues(settings);
  const origin = settings.FRONTEND_URL?.replace(/\/$/, '');
  if ((settings.CORS_ORIGIN ?? 'http://localhost:5173') !== origin) {
    issues.push('CORS_ORIGIN 应与 FRONTEND_URL 的源一致');
  }
  if (production) {
    if (!origin?.startsWith('https://') || settings.COOKIE_SECURE !== 'true') {
      issues.push('生产环境请使用 HTTPS 并设置 COOKIE_SECURE=true');
    }
    if (settings.GITHUB_REDIRECT_URI !== `${origin}/api/auth/github/callback`) {
      issues.push('生产同源部署请使用前端公网地址作为 GITHUB_REDIRECT_URI 的源');
    }
  } else {
    if (origin?.startsWith('http://') && (settings.COOKIE_SECURE ?? 'false') !== 'false') {
      issues.push('本地 HTTP 开发请设置 COOKIE_SECURE=false');
    }
    if (!issues.length && settings.GITHUB_REDIRECT_URI &&
        new URL(settings.GITHUB_REDIRECT_URI).hostname !== new URL(settings.FRONTEND_URL!).hostname) {
      issues.push('本地请统一前端与回调的主机名，避免混用 localhost 和 127.0.0.1');
    }
  }
  if (issues.length) {
    console.error(`${file} GitHub 登录检查未通过\n${issues.join('\n')}`);
    return 1;
  }
  console.log(`${file} GitHub 登录配置格式检查通过，未连接 GitHub`);
  return 0;
}

process.exitCode = check();
