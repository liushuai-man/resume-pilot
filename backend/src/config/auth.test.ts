import assert from 'node:assert/strict';
import test from 'node:test';
import jwt from 'jsonwebtoken';

test('未设置 JWT_EXPIRES_IN 时使用配置默认值签发七天有效的登录令牌', async () => {
  const original = process.env;
  try {
    process.env = {
      ...original,
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://localhost/resume_test',
      FRONTEND_URL: 'http://localhost:5173',
      JWT_SECRET: 'test-only',
    };
    delete process.env.JWT_EXPIRES_IN;
    const { authConfig } = await import('./auth');
    const { secret, expiresIn } = authConfig.jwt;
    const token = jwt.sign({ userId: 'test' }, secret, { expiresIn });
    const claims = jwt.verify(token, secret);
    assert.ok(typeof claims === 'object' && claims.exp && claims.iat);
    assert.equal(claims.exp - claims.iat, 7 * 24 * 60 * 60);
  } finally {
    process.env = original;
  }
});
