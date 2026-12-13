# Performance

## Scenario

`server/src/bench.ts`: 100 000 synthetic requests from 500 residents in 8 districts, measured over HTTP on one
machine (Windows 11, Node 20, PostgreSQL 16 in Docker). Each scenario is 200 calls, sequential except the last.
The first run has no secondary indexes; the second applies `002_indexes.sql` and `003_workflow.sql`.

```bash
BENCH_DATABASE_URL=postgres://postgres:postgres@localhost:5433/cityreq_bench npm run bench -w server
```

The database named in that variable is wiped. The script also prints `EXPLAIN (ANALYZE, BUFFERS)` plans.

## Results (13 December 2026)

| Scenario                        | p50 before | p95 before | p50 after | p95 after |
| ------------------------------- | ---------- | ---------- | --------- | --------- |
| Staff, newest page              | 119.9 ms   | 134.1 ms   | 21.5 ms   | 28.8 ms   |
| Staff, status filter            | 85.2 ms    | 104.3 ms   | 16.0 ms   | 19.5 ms   |
| Staff, district filter          | 57.7 ms    | 72.4 ms    | 13.4 ms   | 16.4 ms   |
| Staff, search for a common word | 365.7 ms   | 424.4 ms   | 51.0 ms   | 64.0 ms   |
| Staff, search for a rare string | 293.8 ms   | 342.9 ms   | 10.7 ms   | 12.5 ms   |
| Citizen, own requests           | 39.2 ms    | 50.6 ms    | 8.9 ms    | 11.3 ms   |
| Newest page, 20 clients at once | 613.3 ms   | 799.4 ms   | 92.9 ms   | 212.7 ms  |

Throughput of the newest page with 20 clients rose from 31 to 187 requests per second.

## What the query plans show

| Query       | Before                                  | After                                              |
| ----------- | --------------------------------------- | -------------------------------------------------- |
| Newest page | all rows joined and sorted, 110 ms      | index scan stops after 20 rows, 0.4 ms             |
| Search      | sequential scan of 100 000 rows, 113 ms | trigram bitmap scan, 1.1 ms                        |
| `count(*)`  | 20 ms                                   | 17 ms: an index does not avoid reading every entry |

## Trade-offs and next bottlenecks

- Nothing is cached by the browser (`no-store`), trading repeat downloads of photos for privacy on shared computers.
- Indexes use disk space and slow down writes; writes are rare compared with reads here.
- The total for the pager (`count(*)`, 17 ms) is now far more expensive than fetching the page (0.4 ms). Keyset
  pagination or an estimated total would remove it.
- A search string shorter than three characters cannot use the trigram index.
- Under 20 concurrent clients the p95 is about seven times the sequential one and misses the 200 ms target: one Node process and a pool of 10
  connections queue the work.
- The admin screen is a separate bundle loaded on demand; the main script is about 102 kB gzipped.
