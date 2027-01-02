# Resume Pilot — Agent guide

## Project and boundaries

Resume Pilot is an AI resume optimization and interview platform. `frontend/`
contains the React/Vite application; `backend/` contains the Express API, Prisma
schema and migrations, AI workflows, and evaluations. `docker/`, the Compose
files, and `.github/workflows/deploy.yml` define deployment.

Read `frontend/AGENTS.md` or `backend/AGENTS.md` before editing that application,
including when working from the repository root. Shared guidance lives here;
local guides contain application-specific contracts.

## Working agreement

- State material assumptions and a verifiable success check before implementation.
- Make the smallest change that solves the request and preserve existing conventions.
  Resolve consequential ambiguity before dependent work; continue independent work.
- Use the declared `pnpm@10.33.2` and each application's own lockfile. The root
  package orchestrates commands without merging the applications into a shared
  workspace. Keep dependency changes scoped to the affected application.
- Follow the existing TypeScript, import, and styling conventions. Both packages
  use ESM and strict TypeScript. Do not introduce a formatter or dependencies just
  to initialize or maintain these instructions.
- Run checks appropriate to the changed behavior and report actual results and
  limitations. Prose-only changes need reference and diff checks, not a full build.
- Preserve unrelated user changes. Update guidance for durable constraints, not as
  a task log. Do not read or expose credentials or commit local environment files.
- Local commits are authorized by default in this project. Commit each small,
  coherent change as soon as its relevant checks pass, before starting the next
  independent change. Do not wait for a reminder or ask again for each commit.
  Keep related implementation, tests, and documentation together, and avoid
  batching unrelated work at the end. Push only when explicitly authorized.
- Use `type(scope): 中文说明` for Git commit subjects, with an English type
  and scope and an ASCII colon. Write descriptions and commit bodies in Chinese.

## Sources of truth

- Start with `docs/README.md` for document authority and current product scope.
  Until V3 acceptance is complete, V2 documents describe implemented behavior;
  V3 documents describe goals and implementation constraints. Do not treat archive
  material or unapproved design drafts as accepted requirements.
- Preserve accepted decisions in `docs/decisions/`. In particular, ADR-001 keeps
  snapshots as recovery infrastructure and presents optimization history to users,
  rather than adding a general version-management product.
- Keep scoring rules, prompts, models, JobProfile, and Rubric versions traceable,
  as required by the documentation maintenance rules.
- Real-model evaluations follow `docs/evals/README.md`: identify the data
  destination and obtain authorization before sending data. Do not mark an
  evaluation as passed without executing it.
- Use `package.json`, configuration, and source code to check executable behavior.
  Document a material conflict with prose instead of silently inventing policy.

## Commands and verification

Commands below are defined in the package manifests; they are not a claim that
checks have passed in the current checkout. Run them from the stated directory.

| Directory | Purpose | Command |
| --- | --- | --- |
| `frontend/`, `backend/` | Install locked dependencies | `pnpm install --frozen-lockfile` |
| `frontend/`, `backend/` | Start that application | `pnpm dev` |
| `frontend/`, `backend/` | Lint that application | `pnpm lint` |
| `frontend/`, `backend/` | Type-check and build | `pnpm build` |

From the root, `pnpm run setup` installs both applications and generates Prisma
without overwriting the root `.env`; `pnpm dev` starts both
watchers; `pnpm check` runs lint, type checks, discovered unit tests, and builds.
`pnpm test:e2e` checks the built guest UI, and `pnpm test:hmr` checks Vite updates.
See `docs/operations/development.md` for infrastructure and integration commands.

Use the relevant `test:*` scripts and local guides for test selection. Neither
package defines a formatter script. ESLint recommended correctness rules apply,
with legacy `any` and unused declarations excluded. CI tests Node 22/24, fresh
migrations, API isolation, browser flows, and HMR before publishing. With
`ECS_DEPLOY_ENABLED=true`, production deploys on pushes to `main`, manual runs
on `main`, and a daily 02:15 Asia/Shanghai catch-up for missing releases. Dependency audits are reporting-only until the
documented backlog is resolved. Do not push or deploy as a verification step.

## Skills

The repository ships `.codex/skills/frontend-design/SKILL.md` for new UI or
substantial visual redesign. Read it when applicable. Preserve the established
product design for routine fixes. Personal skills installed outside this repository
are not shared project dependencies or automatically enabled workflows.

<!-- change-handoff:start -->
## Change handoff

For coding tasks in this project, read and follow the change-handoff skill at
`C:/Users/ls/.codex/skills/change-handoff/SKILL.md`.
Maintain one lightweight local notes file per task under .change-handoff/tasks/.
Record material decisions and actual verification; checkpoint successful commits.
Keep ordinary recording unobtrusive. Push does not generate another document.
Generate or refresh a review report only when the user requests review or a report.
<!-- change-handoff:end -->
