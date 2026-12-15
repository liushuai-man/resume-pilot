# Frontend — Local agent guide

Parent instructions apply. This guide contains frontend-specific additions.

## Responsibility and contracts

- This is a React 18 SPA built with Vite, not Next.js. Keep routing in `src/router/`,
  API integration in `src/api/`, state in `src/store/`, and guest persistence in
  `src/services/guest-workspace.ts` using the surrounding patterns.
- Extract repeated UI and behavior into shared components. Use
  `src/components/common/CrudButton.tsx` for CRUD buttons and configure shared
  colors in `src/theme/colors.css` instead of hardcoding colors per page.
- Preserve Mantine 7, Tailwind, and the existing theme provider and CSS conventions.
  Check installed component types and current usage before using version-specific
  APIs. The `@/` alias resolves to `src/` in TypeScript and Vite.
- Keep resume types, migration, pagination, preview, and print behavior compatible
  when changing editor data or layout. Consult `docs/modules/resume-editor-and-templates.md`
  and `docs/modules/resume-preview-thumbnails.md` from the repository root.
- Preserve guest workspace isolation and migration behavior; consult
  `docs/design/guest-experience.md` for the intended permission boundaries.
- For API changes, check the corresponding backend route, payload, authentication,
  and streaming contracts; coordinate both sides where necessary.

## Verification

Run from `frontend/`:

- `pnpm lint` and `pnpm build` for relevant code changes; the build runs TypeScript
  before Vite.
- `pnpm test:pagination` covers pagination and resume migration.
- `pnpm test:guest` covers guest samples and workspace behavior.
- `pnpm test` discovers every `src/**/*.test.ts` using frontend-local `tsx`.
  `pnpm test:watch` reruns on changes; restart it after adding new test files.
  `pnpm test:coverage` prints coverage and saves raw V8 data to `coverage/`.
- After `pnpm build` and `pnpm exec playwright install chromium`, run
  `pnpm test:e2e` for desktop/mobile guest smoke tests. `pnpm test:hmr` checks Vite
  module updates using a disposable file. Both manage their own local web server.
- For visual changes, use `pnpm dev` or `pnpm preview` after building and check the
  affected UI, responsive layouts, and print/preview flow when relevant. Report if
  visual verification could not be performed.

Vite uses strict port 5173 and proxies `/api` and `/uploads` to port 3001 by
default, matching the backend. Use `DEV_API_TARGET` to override the proxy target.
An empty `VITE_API_BASE_URL` uses same-origin `/api` requests.
