# Architecture

## Context

```mermaid
flowchart LR
  C[Citizen] --> A[City Requests]
  S[Staff] --> A
  M[Administrator] --> A
```

## Components

```mermaid
flowchart LR
  subgraph Browser
    R[React pages] --> Q[TanStack Query cache]
  end
  subgraph Server["Node.js / Express"]
    MW[helmet, origin check, session] --> RT[routers: auth, requests, admin]
    RT --> H[event hub, SSE]
  end
  Q -- "JSON over HTTPS" --> MW
  H -- "Server-Sent Events" --> Q
  RT -- "parameterized SQL" --> DB[(PostgreSQL)]
```

## Deployment

```mermaid
flowchart LR
  U[Browser] -->|HTTP or HTTPS via proxy/tunnel| APP[app container: API + built client]
  APP --> DB[(db container: PostgreSQL, named volume)]
```

`docker compose up` builds the image and waits for a healthy database. Migrations run at start-up under an
advisory lock. `/api/health` checks the database and is used by the container health check.

## Data model

```mermaid
erDiagram
  users ||--o{ sessions : has
  users ||--o{ requests : "reports"
  users |o--o{ requests : "is assigned"
  categories ||--o{ requests : groups
  requests ||--o{ comments : has
  requests ||--o{ status_events : has
  users ||--o{ comments : writes
  users ||--o{ status_events : causes
```

Constraints live in `server/migrations/001_init.sql` (unique email and category, checked role, status and
lengths, foreign keys); indexes in `002_indexes.sql`; audit notes, further checks and filter indexes in `003_workflow.sql`.

## Status flow

```mermaid
stateDiagram-v2
  [*] --> new
  new --> in_progress
  new --> rejected
  in_progress --> resolved
  in_progress --> rejected
  resolved --> in_progress : reopen
```

## Request path, from click to storage

"Start work" → `PATCH /api/requests/:id/status` → session cookie resolved to a user → role check → Zod validation
→ transaction: lock the row, check assignee and transition, update it, insert a status event → publish an SSE
event → browsers of the author and staff refetch.

## Decisions

| Decision                        | Alternative        | Why, and the cost                                                                                            |
| ------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------ |
| Modular monolith                | Microservices      | One team and one database; a single deployable is simpler to run and secure. Parts cannot scale separately.  |
| React SPA + REST API            | Next.js full-stack | The API and its access rules are explicit and testable. No server rendering, more code.                      |
| PostgreSQL                      | MongoDB            | Relations, constraints and row locks fit the workflow. Schema changes need migrations.                       |
| Server sessions in cookies      | JWT in the browser | Can be revoked at once and is invisible to scripts. One database lookup per request.                         |
| SSE                             | WebSocket          | Updates flow one way; SSE is plain HTTP and reconnects by itself.                                            |
| SSE message only says "changed" | Sending the data   | The client refetches through the normal access checks, so the stream cannot leak content. One extra request. |
| Plain SQL                       | ORM                | Queries, locks and indexes are visible. Mapping is written by hand.                                          |

## Failure handling

- Database down: health returns 503, requests return 500 with the common error shape.
- Database restart: the pool drops broken connections and opens new ones; containers restart unless stopped.
- Lost event stream: the client reconnects and refetches everything it shows.
- Concurrent changes: a row lock (`SELECT ... FOR UPDATE`) for status changes and for taking a request.
- Serverless would not suit the long-lived event stream; scaling out would need a shared channel such as
  PostgreSQL `LISTEN/NOTIFY` or Redis for the hub.
