import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';

// Never run fixtures or cleanup against a developer's normal database.
const database = new URL(process.env.DATABASE_URL || 'postgresql://localhost/missing');
if (!database.pathname.endsWith('_test')) {
  throw new Error('Integration tests require a dedicated database whose name ends with _test');
}
const { app } = await import('../src/app');
const { prisma } = await import('../src/database/prisma');
const owner = randomUUID();
const outsider = randomUUID();
const resumeId = randomUUID();
let server: Server;
let base: string;

const cookie = (userId: string) => `token=${jwt.sign({ userId }, process.env.JWT_SECRET!, { expiresIn: '5m' })}`;

before(async () => {
  await prisma.$connect();
  await prisma.user.createMany({ data: [owner, outsider].map((id) => ({
    id, github_id: `integration-${id}`, github_login: `integration-${id}`,
  })) });
  await prisma.resume.create({ data: {
    id: resumeId, user_id: owner, title: 'Integration fixture', content: { blocks: [] },
  } });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  try {
    await prisma.user.deleteMany({ where: { id: { in: [owner, outsider] } } });
  } finally {
    await prisma.$disconnect();
  }
});

test('health endpoint and credentialed CORS are available', async () => {
  const response = await fetch(`${base}/health`, { headers: { Origin: 'http://localhost:5173' } });
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { status: string }).status, 'ok');
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
});

test('missing and invalid cookies cannot read private resumes', async () => {
  for (const headers of [{} as Record<string, string>, { Cookie: 'token=invalid' }]) {
    const response = await fetch(`${base}/api/resume/${resumeId}`, { headers });
    assert.equal(response.status, 401);
  }
});

test('owner can read a resume; another user cannot read, update, or delete it', async () => {
  const response = await fetch(`${base}/api/resume/${resumeId}`, { headers: { Cookie: cookie(owner) } });
  assert.equal(response.status, 200);
  assert.equal(((await response.json()) as { data: { id: string } }).data.id, resumeId);
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const denied = await fetch(`${base}/api/resume/${resumeId}`, {
      method, headers: { Cookie: cookie(outsider), 'Content-Type': 'application/json' },
      ...(method === 'PUT' ? { body: JSON.stringify({ title: 'unauthorized', content: {} }) } : {}),
    });
    assert.equal(denied.status, 403, method);
  }
  assert.equal((await prisma.resume.findUnique({ where: { id: resumeId } })).title, 'Integration fixture');
});

test('soft-deleted resumes cannot be read or updated', async () => {
  await prisma.resume.update({ where: { id: resumeId }, data: { is_deleted: true } });
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const response = await fetch(`${base}/api/resume/${resumeId}`, {
      method, headers: { Cookie: cookie(owner), 'Content-Type': 'application/json' },
      ...(method === 'PUT' ? { body: JSON.stringify({ title: 'deleted update', content: {} }) } : {}),
    });
    assert.equal(response.status, 404, method);
  }
});

test('workbench sessions enforce owner, resume scope, deletion and interview separation without model calls', async () => {
  const resource = await prisma.resume.create({ data: { user_id: owner, title: 'Workbench fixture', content: {} } });
  const call = (path: string, method = 'GET', userId = owner, data?: unknown) => fetch(`${base}/api/ai/workbench/sessions${path}`, {
    method, headers: { Cookie: cookie(userId), 'Content-Type': 'application/json' },
    ...(data ? { body: JSON.stringify(data) } : {}),
  });
  const created = await call('', 'POST', owner, { resumeId: resource.id });
  assert.equal(created.status, 200);
  const session = ((await created.json()) as { data: { id: string } }).data;
  assert.equal((await call(`/${session.id}`, 'GET', outsider)).status, 404);
  assert.equal((await call(`/${session.id}`, 'DELETE', outsider)).status, 404);
  assert.equal((await call('', 'POST', outsider, { resumeId: resource.id })).status, 404);
  assert.equal(((await (await call('')).json()) as { data: unknown[] }).data.length, 0);
  assert.equal(((await (await call(`?resumeId=${resource.id}`)).json()) as { data: unknown[] }).data.length, 1);
  const denied = await call(`/${session.id}/messages/stream`, 'POST', outsider, { requestId: randomUUID(), text: 'no model call' });
  assert.equal(denied.status, 404);
  const interview = await prisma.chatSession.create({ data: { user_id: owner, resume_id: resource.id, title: 'fixture', session_type: 'interview' } });
  assert.equal((await call(`/${interview.id}`)).status, 404);
  await prisma.resume.update({ where: { id: resource.id }, data: { is_deleted: true } });
  assert.equal((await call(`/${session.id}`)).status, 404);
  await prisma.resume.update({ where: { id: resource.id }, data: { is_deleted: false } });
  assert.equal((await call(`/${session.id}`, 'DELETE')).status, 200);
  assert.equal((await call(`/${session.id}`)).status, 404);
});
