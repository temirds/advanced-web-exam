# Performance

## Scenario

`server/src/bench.ts`: 100 000 synthetic requests, 200 sequential calls per scenario as a staff user, measured
over HTTP on one machine (Windows 11, Node 20, PostgreSQL 16 in Docker). The first run has only primary keys
and unique constraints; the second adds `002_indexes.sql`.

```bash
BENCH_DATABASE_URL=postgres://postgres:postgres@localhost:5433/cityreq_bench npm run bench -w server
```

The database named in that variable is wiped.

## Results (13 December 2026)

| Scenario         | p50 before | p95 before | p50 after | p95 after |
| ---------------- | ---------- | ---------- | --------- | --------- |
| Newest page      | 153.5 ms   | 217.5 ms   | 28.2 ms   | 33.7 ms   |
| Filter by status | 104.8 ms   | 131.1 ms   | 20.1 ms   | 24.2 ms   |
| Text search      | 483.1 ms   | 595.8 ms   | 13.3 ms   | 15.1 ms   |

## Why it changed

- `(created_at DESC, id DESC)` lets PostgreSQL read the first page from the index instead of sorting every row.
- `(status, created_at DESC)` does the same for a filtered page.
- A trigram GIN index serves `ILIKE '%text%'`, which a normal B-tree cannot.

## Trade-offs and next bottlenecks

- Indexes use disk space and slow down writes; writes are rare compared with reads here.
- Each list call also runs `count(*)`, which now dominates the unfiltered page. An estimate or keyset
  pagination would remove it.
- A search string shorter than three characters cannot use the trigram index well.
- The admin screen is a separate bundle loaded on demand; the main script is about 102 kB gzipped.
- Photos are cached privately by the browser for a day.
- One client at a time was measured, so this says nothing about throughput under concurrency.
