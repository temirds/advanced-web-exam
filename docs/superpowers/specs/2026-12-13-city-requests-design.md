# City Service Request Portal — design

## Intent
Capstone for Advanced Web Technologies (topic 8). It must meet the baseline in the course spec (section 3.3)
and stay simple enough for the student to explain at the defense.

## Goals
- Citizens report problems (address, category, photo) and follow their status.
- Staff take requests, change status, comment. Admins assign staff, manage categories, see a summary.
- Status changes appear live without reload.

## Non-goals
Real maps/geocoding, email/SMS, password reset, multi-tenant, microservices. Report and slides come later.

## Approaches
1. **React SPA + Express REST API + PostgreSQL** (chosen): API, access rules and request path are explicit.
2. Next.js full-stack: less code, but the REST/authorization boundary is harder to show.
3. Firebase/serverless: fast, but little server work of our own to present.

## Architecture
Monorepo with npm workspaces: `server/` (Express, TypeScript, Zod, `pg` with plain SQL migrations) and
`web/` (React, TypeScript, Vite, React Router, TanStack Query). In production Express serves the built client,
so one origin and one container plus PostgreSQL (Docker Compose).

## Data
- `users` (email unique, bcrypt hash, role: citizen|staff|admin)
- `sessions` (hash of random token, user, expiry)
- `categories` (name unique, active)
- `requests` (title, description, address, district, category, author, assignee, status, photo, timestamps)
- `comments` (request, author, body)
- `status_events` (request, actor, from, to, time) — audit trail

Status flow: new → in_progress → resolved; new|in_progress → rejected; resolved → in_progress (reopen).
A status change locks the row and writes the request and the event in one transaction.

## Access
- Citizen: create; read and comment only own requests.
- Staff: read all; take unassigned; change status of requests assigned to them; comment.
- Admin: everything, including assigning, categories, user roles, stats.
- Registration always creates a citizen.

## API
Auth (register, login, logout, me), requests (list with search/filter/pagination, create, read, change status,
assign, comments), photo, categories (list, create, update), users (list, change role), stats, SSE stream, health.
Errors share one shape: `{ error: { code, message, details? } }`. OpenAPI served at `/api/docs`.

## Security
httpOnly SameSite=Lax session cookie, Origin check on writes, rate limit on auth, helmet, parameterized SQL,
Zod on every input, photo type checked by content and capped at 2 MB, secrets only from environment.

## Real-time
SSE, events filtered by the same access rules. Browser reconnects automatically and refetches on reconnect.

## Pages
Login/register, request list, new request, request detail, admin (summary, categories, users).

## Visual direction
Municipal signage and work order: white, black text, one signal color, dense list instead of cards.
No gradients, pill shapes or emoji. English UI. Responsive, keyboard accessible.

## Quality
Vitest + Supertest against real PostgreSQL, a few component tests, ESLint + Prettier, GitHub Actions,
performance measurement of the list endpoint before and after indexes on seeded data.
README declares AI assistance.

## Open
Hosting of the public demo (GitHub Pages can only hold the static client) — decided after the app works.
