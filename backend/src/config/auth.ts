import type { StringValue } from 'ms';
import { env } from './env';
import { githubIssues } from './github';

const issues = githubIssues(env);
if (issues.length && (env.GITHUB_CLIENT_ID || env.GITHUB_CLIENT_SECRET)) {
  console.warn('GitHub 登录已停用', issues.join('，'));
}

export const authConfig = {
  jwt: {
    secret: process.env.JWT_SECRET!,
    expiresIn: process.env.JWT_EXPIRES_IN! as StringValue,
  },
  github: {
    enabled: issues.length === 0,
    clientId: env.GITHUB_CLIENT_ID,
    clientSecret: env.GITHUB_CLIENT_SECRET,
    redirectUri: env.GITHUB_REDIRECT_URI,
  },

  frontendUrl: env.FRONTEND_URL.replace(/\/$/, ''),
};
