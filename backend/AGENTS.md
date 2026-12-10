# Backend — Local agent guide

Parent instructions apply. This guide contains backend-specific additions.

## Responsibility and contracts

- `src/server.ts` starts infrastructure and the HTTP server; `src/app.ts` assembles
  Express. Preserve the existing route/controller/service boundaries and the
  repositories used by the affected module. AI workflows live in `src/ai/`.
- Keep user-owned data scoped to the authenticated user. Authentication uses a JWT
  cookie and sets `req.user.id` through `src/middlewares/auth.middleware.ts`.
  Preserve ownership checks when changing persistence or API behavior.
- `prisma/schema.prisma` and `prisma/migrations/` define the PostgreSQL data model.
  Include a migration when required by schema changes; preserve existing migrations
  and data. Do not run migration, seed, or template initialization against an
  unspecified database as a routine check.
- Use `pnpm prisma:generate` for client generation; it also runs the repository's
  Prisma type-layout compatibility script. Preserve `.pnpmrc` and the dependency
  build restrictions in `pnpm-workspace.yaml` rather than bypassing them silently.
- Check frontend consumers when changing API response shapes or streaming events.
  Preserve model configuration isolation and existing AI fallback behavior.

## Verification

Run from `backend/`:

- `pnpm lint` and `pnpm build` for relevant code changes. The build runs
  `tsc --noEmit` and then bundles the server with esbuild; it does not generate the
  Prisma client. Generate the client first when needed.
- Select the relevant manifest-defined unit test, such as `pnpm test:ats`,
  `pnpm test:content-quality`, `pnpm test:job-match`,
  `pnpm test:resume-optimization`, `pnpm test:resume-version`,
  `pnpm test:guest-migration`, or the interview tests. Inspect prerequisites and
  mocks before executing tests; do not assume every `test:*` script is isolated.
- `test:ai`, `test:ai:all`, `test:stage4-e2e`, `calibrate:*`, and `diagnose:model`
  are integration/evaluation tools. Inspect their database, model, and environment
  requirements first and follow `docs/evals/README.md` for real-model calls.
- Configuration requirements are defined in `src/config/env.ts`. Server startup
  connects to PostgreSQL and Redis, so `pnpm dev` is not an isolated smoke test.
- `pnpm test` discovers every `src/**/*.test.ts`; `pnpm test:watch` reruns on
  changes (restart after adding new files); `pnpm test:coverage` records raw V8
  coverage. These do not intentionally call real model services.
- `pnpm test:integration` loads the repository-root `.env.test` if present and requires a dedicated
  database named with an `_test` suffix. It writes and cleans up its own fixtures.
  Run `pnpm prisma:deploy:test` against that test database and build before executing it;
  see `docs/operations/development.md`. Do not use a production database.

Deployment uses Node 22 Docker images; the build's esbuild output target is Node 20.
Do not infer a package `engines` declaration from either setting.
