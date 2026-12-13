# City Requests

A portal where residents report city problems (potholes, dark street lamps, uncollected waste), staff work on
them, and administrators manage the service. Capstone project for Advanced Web Technologies (topic 8).

## Run

With Docker:

```bash
SEED_DEMO=true docker compose up --build   # PowerShell: $env:SEED_DEMO='true'; docker compose up --build
```

Open http://localhost:3000. API reference: http://localhost:3000/api/docs

Demo accounts, created in an empty database while `SEED_DEMO=true` (password `Demo-pass-2026`, or the value of `DEMO_PASSWORD`):

| Email               | Role    |
| ------------------- | ------- |
| citizen@example.com | citizen |
| staff@example.com   | staff   |
| admin@example.com   | admin   |

A session ends after 60 seconds without activity (`SESSION_IDLE_SECONDS`), to demonstrate the expiry.

These are public test credentials, so seeding is off by default. For a real installation start without it and
create the first administrator:

```bash
docker compose up -d --build
docker compose exec -e ADMIN_EMAIL=you@your-domain -e ADMIN_PASSWORD='...' app node server/dist/create-admin.js
```

Behind a reverse proxy set `TRUST_PROXY=1` (and `COOKIE_SECURE=true` with HTTPS).

## Develop

Requires Node 20.19+ (or 22) and PostgreSQL 16 (or Docker). `.env.example` lists the settings; Docker Compose
reads `.env`, the server itself reads only environment variables.

```bash
npm ci
docker run -d --name cityreq-testdb -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=cityreq_dev -p 5433:5432 postgres:16-alpine
docker exec cityreq-testdb createdb -U postgres cityreq_test
docker exec cityreq-testdb createdb -U postgres cityreq_e2e
export DATABASE_URL=postgres://postgres:postgres@localhost:5433/cityreq_dev SEED_DEMO=true
npm run dev:server   # API on :3000
npm run dev:web      # client on :5173, proxies /api
```

PowerShell: `$env:DATABASE_URL = '...'; $env:SEED_DEMO = 'true'`.

| Command                                          | What it does                                                                                          |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `npm test`                                       | Server integration tests (**they wipe** `TEST_DATABASE_URL`, default `cityreq_test`) and client tests |
| `npm run test:e2e`                               | Browser tests; needs `npm run build` and an empty `cityreq_e2e` database                              |
| `npm run lint`                                   | ESLint and Prettier                                                                                   |
| `npm run build`                                  | Type check and production build                                                                       |
| `BENCH_DATABASE_URL=... npm run bench -w server` | Latency measurement (**wipes that database**)                                                         |

## Layout

```
server/  Express API, SQL migrations, OpenAPI file, tests
web/     React client
docs/    requirements, architecture, security, performance
```

## Documentation

- [Requirements](docs/requirements.md)
- [Architecture and decisions](docs/architecture.md)
- [Security review](docs/security.md)
- [Performance](docs/performance.md)

## Known limitations

- Live updates are held in memory, so they work with a single server instance only.
- Photos are stored in the database; object storage would be better at scale.
- Registration checks that the email domain can receive mail, not that the mailbox exists (no confirmation
  letter), and there is no password reset. Both need a mail provider.
- No map or geocoding: location is a street address plus a district.

## Attribution

Libraries: Express, node-postgres, Zod, bcryptjs, Helmet, Multer, express-rate-limit, Swagger UI, React,
React Router, TanStack Query, Vite, Vitest, Testing Library, Supertest. Font: Overpass (SIL OFL 1.1).
Sample complaints name real public places in Almaty; the problems and all people in them are invented.

## AI assistance

The code and documentation were written with the help of an AI coding assistant (Claude Code) and reviewed by
the author. Declare and adjust this section according to the instructor's policy.

## License

MIT, see [LICENSE](LICENSE).
