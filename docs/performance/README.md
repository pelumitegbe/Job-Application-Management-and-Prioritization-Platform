# Performance measurements: methodology and evidence

These measurements compare how much data each page loaded, and how long that took,
**before** Milestone 7A.2 (the frontend downloaded every application, capped at 1,000)
and **after** it (server-side aggregation and pagination). They were taken in two
independent sessions:

| Session | Code measured | Runs per page | Files |
| --- | --- | --- | --- |
| 7A.2 | *Before*: committed code `2249798` (pre-7A.2). *After*: 7A.2 working tree | 5 | `results/7a2-before.txt`, `results/7a2-after.txt` |
| 7A.3 rerun | *Before*: `git archive` of `2249798`, run separately. *After*: 7A.3 working tree | 7 | `results/7a3-rerun-before.txt`, `results/7a3-rerun-after.txt` |

## Test environment

- **Client and API server:** one Apple M4 MacBook (10 cores, 16 GB RAM), macOS 26.6.2,
  Node.js 25.8.1. The API ran locally (`node src/server.js`, `HTTP_LOGGING=false`).
  The client was a Node.js script on the same machine calling the API over
  `http://localhost`.
- **Database:** the project's MongoDB Atlas cluster, reached over the internet from
  the laptop. Only isolated databases were used: `job_application_platform_test`
  (7A.2) and a throwaway `job_application_platform_perf_test` (7A.3, dropped
  afterwards). The development database was never touched. The cluster tier and region
  were not recorded, so they are not stated here.
- **No other load** was deliberately running. Other processes on the laptop and
  internet latency to Atlas were not controlled (see Limitations).

## Datasets

`scripts/seedLarge.cjs` creates one throwaway user per dataset size (**150, 1,500 and
10,000 applications**). It registers the user through the API, then inserts the
applications directly with `insertMany` (inserting 10,000 through the API one at a
time would be slow and not part of what is measured). The data is generated with a
fixed-seed pseudo-random generator (seed 42), so every session produces the same
distribution:

- status: Saved 2/9, Applied 3/9, Interviewing 1/9, Offer 1/9, Rejected 2/9;
- 60% have a deadline between 45 days ago and 90 days ahead;
- 50% have a follow-up date between 30 days ago and 60 days ahead;
- `createdAt` spread over the past year; interest level 1–5; short synthetic notes.

Dates are relative to the day of the run, so absolute calendar contents differ between
sessions, but counts and payload sizes match. Request, record and byte counts were
**identical** in both sessions; see the result files.

## Procedure

`scripts/measure.mjs` replays, for each page, the exact API requests that page's code
makes, using `fetch` from Node.js. It does not drive a browser.

- **Before pattern** (pre-7A.2 frontend):
  - Dashboard: `GET /auth/me`, every page of `/applications` (100 per page, at most 10
    pages), `/priorities?limit=5`, and every page of `/priorities?includeRejected=true`
    (at most 10). The four groups run **concurrently**, as the old dashboard did; pages
    within a group run **sequentially**.
  - Priorities, Action Center and Calendar: every page of
    `/priorities?includeRejected=true` (at most 10), **sequentially**.
- **After pattern** (7A.2+ frontend):
  - Dashboard: `me`, `/stats`, `/applications?limit=3`, `/priorities?limit=5` and
    `/actions?limit=5`, **concurrently**.
  - Priorities: one request (`limit=10`). Action Center: one request (`limit=20`).
    Calendar: one request for the current month's 6-week grid.
- Each scenario was run **5 times (7A.2) or 7 times (7A.3)** in a row per user. The
  reported time is the **median wall-clock time** from the first request starting to
  the last response body being fully read, including JSON transfer over localhost and
  every database round trip to Atlas. The first run of each series (cold caches) is
  included in the median.
- **Bytes** are the response body sizes as received, **uncompressed**. The API does
  not compress responses, and the browser was not involved.
- **Records** count the applications, events or actions in the responses.
- Browser parsing and rendering time are **not** included.

Database query plans were captured separately with `scripts/explain.cjs`
(`explain("executionStats")`). Results are in `results/7a2-explain-*.txt`.

Bundle sizes (`results/7a2-build-*.txt`) come from `vite build`. Gzip and Brotli sizes
were computed with Node's `zlib` at default levels. They are Milestone 7A.2 records:
the `inter-*.woff2` files they list were the app's web font at the time, which the final
release no longer ships. The logs are kept as recorded.

## Results (median wall time)

| Page | Dataset | Before (7A.2, n=5) | Before (rerun, n=7) | After (7A.2, n=5) | After (rerun, n=7) |
| --- | --- | --- | --- | --- | --- |
| Dashboard | 150 | 6 req · 267.5 KiB · 479 ms | 351 ms | 5 req · 25.4 KiB · 188 ms | 192 ms |
| Dashboard | 1,500 | 22 req · 1,777.5 KiB · 3,525 ms | 2,674 ms | 5 req · 35.4 KiB · 272 ms | 281 ms |
| Dashboard | 10,000 | 22 req · 1,814.2 KiB · 15,191 ms | 8,346 ms | 5 req · 35.5 KiB · 447 ms | 386 ms |
| Priorities | 1,500 | 10 req · 1,285.6 KiB · 3,154 ms | 2,373 ms | 1 req · 13.1 KiB · 198 ms | 208 ms |
| Priorities | 10,000 | 10 req · 1,322.6 KiB · 8,629 ms | 6,833 ms | 1 req · 13.7 KiB · 334 ms | 351 ms |
| Action Center | 10,000 | 10 req · 1,322.6 KiB · 8,092 ms | 7,020 ms | 1 req · 103.9 KiB · 223 ms | 227 ms |
| Calendar (1 month) | 10,000 | 10 req · 1,322.6 KiB · 9,544 ms | 7,195 ms | 1 req · 2,748.2 KiB · 254 ms | 272 ms |

"req" includes the dashboard's `GET /api/auth/me`. "Before" results for 1,500 and
10,000 applications cover only the first 1,000 records, because of the old cap. They
were both slower and **incomplete**.

## Limitations affecting comparison

- **Small number of runs** (5 and 7) on one machine, with no confidence intervals. The
  two "before" sessions differ by up to 45% (15.2 s vs 8.3 s), mostly from internet
  latency to Atlas, which is paid once per sequential page. Compare the order of
  magnitude, not exact milliseconds.
- **Not a production environment.** Local API, remote database, laptop hardware. On
  Render the API and Atlas would usually be closer together, which would shrink the
  "before" numbers more than the "after" numbers (fewer round trips after).
- **No browser rendering** is measured. In particular, the old pages also spent time
  ranking and classifying up to 1,000 applications in JavaScript, which is not counted
  here.
- **Uncompressed sizes.** With HTTP compression the 10,000-application calendar
  response (2,814,132 bytes) would be 93,370 bytes gzip or 43,530 bytes Brotli
  (measured with Node's `zlib`). The API does not compress yet.
- **Synthetic data**, generated uniformly. Real accounts may cluster dates differently.
- The 7A.2 "before" run used the old index set (`{ user, createdAt, _id }` only). The
  7A.3 rerun recreated that condition by running the old code against a new, empty
  database.

## Reproducing

From `backend/`, with an Atlas or local URI for a database whose name ends in `_test`:

```bash
export TEST_MONGODB_URI="<connection string>" TEST_MONGODB_DB_NAME=job_application_platform_perf_test
PORT=5096 MONGODB_DB_NAME=$TEST_MONGODB_DB_NAME FRONTEND_ORIGIN=http://localhost:5173 HTTP_LOGGING=false node src/server.js &
node ../docs/performance/scripts/seedLarge.cjs "$PWD" http://localhost:5096 /tmp/perf-users.json 150,1500,10000
node ../docs/performance/scripts/measure.mjs http://localhost:5096 /tmp/perf-users.json after 7
node ../docs/performance/scripts/cleanup.cjs "$PWD" /tmp/perf-users.json
```

`/tmp/perf-users.json` contains the throwaway accounts' passwords. Delete it afterwards.
