# City Requests Implementation Plan

**Goal:** The portal described in the spec, runnable with `docker compose up`, tested and documented.

**Spec:** `docs/superpowers/specs/2026-12-13-city-requests-design.md`

## Global Constraints
- TypeScript everywhere, npm workspaces `server`, `web`; Node 20.
- Error shape `{ error: { code, message, details? } }`; parameterized SQL only; Zod on every input.
- Status flow and access rules exactly as in the spec. Registration creates `citizen`.
- English UI; no gradients, pill shapes or emoji.
- Run only tests related to the change.

## Review Focus
- Two staff take the same request at once: one succeeds, the other gets 409.
- Citizen opens another citizen's request, photo, comments or event stream: 404 / no events.
- Non-image uploaded as photo, or over 2 MB: 400 / 413.
- Search text with `%`, `_`, quotes: matched literally.
- Session expires while a page is open: redirect to login, not a blank screen.

## Tasks
1. **Database and auth** — `server/src/{config,db,migrate,errors,app}.ts`, `server/migrations/001_init.sql`,
   `server/src/auth.ts`. `createApp(pool): Express`. Tests: register/login/logout/me, duplicate email 409,
   invalid body 400, forged cookie 401, foreign Origin 403.
2. **Requests API** — `server/src/{requests,admin,events}.ts`. `canTransition(from, to): boolean`,
   `GET /api/requests?q&status&category&mine&page&pageSize -> {items,total,page,pageSize}`.
   Tests: access rules, transitions, take conflict, literal search, photo validation, comments, stats, SSE filter.
3. **OpenAPI and seed** — `server/openapi.yaml`, `server/src/seed.ts` (demo accounts, sample requests).
4. **Client** — `web/src/{api,auth,App}.tsx`, `pages/{Login,RequestList,NewRequest,RequestDetail,Admin}.tsx`,
   `styles.css`. Component tests: form validation, list empty and error states.
5. **Delivery** — Dockerfile, docker-compose.yml, `.env.example`, ESLint, Prettier, `.github/workflows/ci.yml`.
6. **Evidence** — `server/src/bench.ts` (p95 of list endpoint, without and with `002_indexes.sql`),
   README, `docs/{requirements,architecture,security,performance}.md`, LICENSE.

Each task ends with its own tests passing and a commit.
