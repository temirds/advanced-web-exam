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
| Staff, newest page              | 114.3 ms   | 126.5 ms   | 21.4 ms   | 27.0 ms   |
| Staff, status filter            | 79.7 ms    | 96.8 ms    | 15.3 ms   | 18.8 ms   |
| Staff, district filter          | 61.3 ms    | 74.9 ms    | 12.8 ms   | 15.7 ms   |
| Staff, search for a common word | 326.2 ms   | 402.9 ms   | 45.0 ms   | 60.3 ms   |
| Staff, search for a rare string | 274.2 ms   | 324.8 ms   | 10.0 ms   | 12.8 ms   |
| Citizen, own requests           | 43.0 ms    | 52.4 ms    | 9.1 ms    | 11.9 ms   |
| Newest page, 20 clients at once | 678.9 ms   | 879.1 ms   | 91.5 ms   | 256.3 ms  |

Throughput of the newest page with 20 clients rose from 28 to 181 requests per second.

## What the query plans show

| Query       | Before                                     | After                                              |
| ----------- | ------------------------------------------ | -------------------------------------------------- |
| Newest page | parallel sequential scan and sort, 35 ms   | index-only scan of 20 rows, 0.1 ms                 |
| Search      | sequential scan, 100 000 rows read, 175 ms | trigram bitmap scan, 0.5 ms                        |
| `count(*)`  | 28 ms                                      | 19 ms: an index does not avoid reading every entry |

## Trade-offs and next bottlenecks

- Indexes use disk space and slow down writes; writes are rare compared with reads here.
- The total for the pager (`count(*)`, 19 ms) is now far more expensive than fetching the page (0.1 ms). Keyset
  pagination or an estimated total would remove it.
- A search string shorter than three characters cannot use the trigram index.
- Under 20 concurrent clients the p95 is ten times the sequential one: one Node process and a pool of 10
  connections queue the work.
- The admin screen is a separate bundle loaded on demand; the main script is about 102 kB gzipped.
