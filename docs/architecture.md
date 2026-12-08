# Architecture, performance and security (Milestones 7A.2–7B.1)

This document describes how data moves through the platform after Milestone 7A.2, why,
and what was measured. The README covers setup and the API contracts in detail.

## 1. Overview

```
React 19 SPA (Vite)                    Express 5 API                      MongoDB (Mongoose 9)
───────────────────                    ─────────────                      ────────────────────
pages (lazy-loaded) ──► hooks ──► services/applicationService.js ──HTTP──► routes → validators →
                                    (fetch + AbortSignal)                  controllers → services ──► jobapplications
AuthContext (session, outage state)                                        (owner-scoped queries)     users
```

- Every request carries the JWT (`Authorization: Bearer`). `authenticate` verifies it and
  sets `req.user`; every application query includes `{ user: req.user.id }`.
- Scoring (`services/priorityScoring.js`) depends on "today" in the user's time zone,
  so scores are computed per request and never stored.

## 2. Audit findings (before 7A.2)

| Area | Finding | Impact |
| --- | --- | --- |
| Dashboard | Downloaded up to 10 × 100 applications to count statuses and build top priorities and upcoming actions; 22 requests for a 1,500-application account | 3.5 s at 1,500, 15 s at 10,000; counts wrong past 1,000 |
| Priorities, Action Center, Calendar | Each downloaded every application (capped at 1,000) and ranked/classified in the browser | 3–10 s; silently incomplete above 1,000 (an "incomplete" notice was shown) |
| Indexes | Only `{ user, createdAt }` existed; date-window queries scanned the whole account | Full per-user scans |
| Bundle | One 504 KB (148 KB gzip) chunk; Vite's >500 kB warning | Slower first load |
| Auth outage | API down during a page reload → treated as logged out, sent to /login | Lost place; looked like a logout |
| Hardening | No security headers, single CORS origin, default body limit, no rate limiting on login/register | Brute-force and spraying possible |
| Tooling | No linter; `npm audit` reported a mongoose advisory | — |

## 3. Data fetching after 7A.2

| Page | Requests | Endpoint(s) |
| --- | --- | --- |
| Dashboard | 4 | `/stats`, `/applications?page=1&limit=3` (recent), `/priorities?limit=5`, `/actions?limit=5` |
| Applications | 1 per page | `/applications?page&limit` (unchanged; 10 per page) |
| Priorities | 1 per page/filter | `/priorities?page&limit&category&status&includeRejected` |
| Action Center | 1 (+1 per "Show more") | `/actions?limit=20`, then `/actions?section=<id>&page=N` |
| Calendar | 1 per visible month, cached | `/calendar?from&to` covering the 6-week grid |

Server-side work per endpoint:

- **`/stats`**: one `$group` over `{ user }` by status — answered from the
  `{ user, status, deadline }` index (covered, no documents read).
- **`/priorities`**: loads non-rejected applications (rejected only with
  `includeRejected`), scores and sorts them (O(n log n)), assigns global ranks, *then*
  filters by category/status and slices one page. The summary is computed over the
  whole ranking in the same pass.
- **`/actions`**: queries only applications with a follow-up or a Saved deadline before
  the end of the 7-day window (`$or` on the two date indexes), classifies them into
  overdue / today / upcoming / expired, sorts each section, returns one page per section
  plus exact counts.
- **`/calendar`**: queries only dates inside `[from, to]` (max 92 days) via the same
  indexes and returns sorted events.

Frontend caching: the calendar keeps a per-session `Map` keyed by
`timezone|from|to`; it is cleared when any application changes (`onApplicationsChanged`)
or when the scoring day rolls over. All hooks abort stale requests with `AbortController`
and ignore out-of-order responses.

## 4. Database indexes

Declared in `backend/src/models/JobApplication.js`:

| Index | Used by |
| --- | --- |
| `{ user: 1, createdAt: -1, _id: -1 }` | Applications list sort/pagination; stable tie-break |
| `{ user: 1, followUpDate: 1 }` | Action Center and Calendar follow-up windows |
| `{ user: 1, status: 1, deadline: 1 }` | Saved-deadline windows; `/priorities` (`status ≠ Rejected`); covered `/stats` grouping |
| `{ email: 1 }` unique (users) | Login, registration |

`explain('executionStats')` on the 10,000-application test account (measured):

| Query | Plan | Docs examined | Returned |
| --- | --- | --- | --- |
| List page 1 | `IXSCAN(user_1_createdAt_-1__id_-1)` → LIMIT | 20 | 20 |
| Priorities (non-rejected) | `IXSCAN(user_1_status_1_deadline_1)` | 7,779 | 7,779 |
| Actions window | `OR` of both date indexes | 2,714 | 2,264 |
| Calendar 6-week range | `OR` of both date indexes | 2,807 | 2,298 |
| Stats `$group` | covered `ixseek(user_1_status_1_deadline_1)` | 0 | 5 |

The integration test `aggregates.integration.test.js` asserts the date-index use.

## 5. Measurements

All numbers were **measured** against the isolated `job_application_platform_test`
database on the development machine (local API, MongoDB Atlas), median of repeated runs,
with seeded test accounts of 150, 1,500 and 10,000 applications. They are indicative of
relative change, not production latency, and they are **not** measurements of the
deployed Vercel application. The full methodology (environment, dataset
generation, request patterns, repetitions, what is and isn't included) and the raw
result files are in [docs/performance/](performance/README.md).

### API (wall time for everything a page loads)

| Account | Page | Before | After |
| --- | --- | --- | --- |
| 150 | Dashboard | 6 req · 267.5 KiB · 479 ms | 5 req · 25.4 KiB · 188 ms |
| 1,500 | Dashboard | 22 req · 1,777 KiB · 3,525 ms | 5 req · 35.4 KiB · 272 ms |
| 10,000 | Dashboard | 22 req · 1,814 KiB · 15,191 ms | 5 req · 35.5 KiB · 447 ms |
| 1,500 | Priorities | 10 req · 1,286 KiB · ~3.1 s (capped at 1,000) | 1 req · 13.1 KiB · 198 ms |
| 10,000 | Priorities | 8,629 ms (capped) | 1 req · 13.7 KiB · 334 ms |
| 10,000 | Action Center | 8,092 ms (capped) | 1 req · 103.9 KiB · 223 ms |
| 10,000 | Calendar (one month) | 9,544 ms (capped) | 1 req · 2,058 events · 2.7 MB · 254 ms |

(The dashboard "after" count includes one auth `me` request; the browser shows 4 data
requests. In development, React StrictMode fires and aborts a first set.)

### Independent rerun (Milestone 7A.3)

To check the 7A.2 numbers, the old code (`git archive` of commit `2249798`) and the
current code were run again, one after the other, against a fresh throwaway
`job_application_platform_perf_test` database with the same seeded datasets (median of
7 runs, not 5). Request, record and byte counts matched 7A.2 exactly. Times are kept
separate from the table above:

| Account | Page | Before (old code) | After (current code) |
| --- | --- | --- | --- |
| 150 | Dashboard | 351 ms | 192 ms |
| 1,500 | Dashboard | 2,674 ms | 281 ms |
| 10,000 | Dashboard | 8,346 ms | 386 ms |
| 1,500 | Priorities | 2,373 ms | 208 ms |
| 10,000 | Priorities | 6,833 ms | 351 ms |
| 10,000 | Action Center | 7,020 ms | 227 ms |
| 10,000 | Calendar (one month) | 7,195 ms | 272 ms |

"After" times agree with 7A.2 within about 15%. "Before" times are 20–45% lower than in
7A.2. The old code makes up to 10 sequential round trips to the remote database, so it
is the most sensitive to internet latency, which varied between sessions. The
conclusion holds in both sessions. **Measured** page load times were 9.5–38× shorter at
1,500 and 10,000 applications, and results are now complete past 1,000 applications.
These ratios compare different amounts of work, not equivalent workloads: "before" read
and processed at most 1,000 applications, while "after" covers the full dataset. Only
the 150-application account is a like-for-like comparison (1.8–2.5× faster).

### Bundle (production build)

| | Before | After |
| --- | --- | --- |
| Initial JS (raw) | 504,261 B | 432,712 B |
| Initial JS (gzip) | 147,948 B | 135,130 B |
| Initial JS (brotli) | 124,590 B | 117,535 B |
| >500 kB warning | yes | no |

Route chunks (gzip): Action Center 2.8 KB, Applications 3.6 KB, Bulk add 4.3 KB,
Calendar 5.1 KB, Priorities 5.2 KB, Settings 2.4 KB, shared dialogs 3.4 KB. React DOM
makes up about 73% of the entry chunk, so further gains would need a smaller runtime.

These sizes were recorded in Milestone 7A.2 (`docs/performance/results/7a2-build-*.txt`)
and were not remeasured for later releases. Those logs also list the self-hosted Inter
font files of that time; the final release uses the system font stack and ships no font
files.

## 6. Security

| Control | Where | Detail |
| --- | --- | --- |
| Security headers | `app.js` (Helmet) | CSP, HSTS, `nosniff`, `SAMEORIGIN`, `no-referrer`; `X-Powered-By` removed |
| CORS | `config/security.js` | `FRONTEND_ORIGIN` is a comma list of exact origins; wildcards, paths and trailing slashes rejected; required when `NODE_ENV=production` |
| Body size | `app.js` | JSON bodies limited to 100 KB → `413` |
| Login rate limit | `middleware/rateLimiters.js` | 10 failed attempts per account per client IP per 15 min (key = IP + case-insensitive email, so one attacker cannot lock the real user out from another address); 100 attempts per IP per 15 min (password spraying); successful logins don't count |
| Registration rate limit | same | 20 per IP per hour |
| Client IP | `TRUST_PROXY` | Off by default; a hop count only (`true` refused, so clients cannot spoof `X-Forwarded-For`) |
| Input validation | `validators/` | Unknown query parameters and non-string credentials → `400` (blocks NoSQL operator injection) |
| Errors | `errorHandler.js` | Never include stack traces or internal messages |
| Passwords | `User` model | bcrypt; `passwordHash` has `select: false` |
| Logging | `requestLogger.js` | Never logs bodies, tokens or secrets |

**Token storage trade-off.** The JWT is kept in `sessionStorage` (cleared when the tab
closes). It is readable by any script on the page, so an XSS bug could steal it; the CSP
and React's escaping reduce that risk. An `HttpOnly` cookie would hide it from scripts but
would require CSRF protection and same-site deployment — a candidate for a later
milestone. Other consequences of the current design:

- Each tab has its own session; opening the app in a new tab requires logging in again.
- Logging out clears the token in that tab only. The token itself stays valid until it
  expires (1 hour); there is no server-side revocation list.
- A token for an account that has since been deleted keeps a valid signature until it
  expires. Verified in 7A.3: it can read nothing (lists are empty, records `404`, and
  `/me`, priorities, actions and calendar return `401`), and creating an application
  fails because the user no longer exists.
- Browser extensions with page access can read `sessionStorage`.

**Auth outage handling.** When restoring a session fails for a reason other than an
invalid/expired token (network error, 5xx), the session is kept and a recovery screen
("Can't reach the server") offers *Try again* and *Log out*. It retries automatically when
the browser comes back online or the tab becomes visible. Only `401` or an expired token
ends the session.

**Dependency audit.** `npm audit` reports 0 vulnerabilities in both packages after
updating mongoose 9.12.1 → 9.13.2 (sanitizeFilter / sanitizeProjection advisory; the
projection issue was relevant because of `select: false` on `passwordHash`).

**Production configuration.** Set `NODE_ENV=production`, `FRONTEND_ORIGIN` (exact
origins), a long random `JWT_SECRET`, `MONGODB_URI`, `MONGODB_DB_NAME`, and
`TRUST_PROXY=1` when behind one reverse proxy. That is the case on Vercel, whose
documentation says it overwrites `X-Forwarded-For` with the client IP, and on Render.
Serve over HTTPS. See [deployment.md](deployment.md).

## 6a. Serverless deployment (Milestone 7B.1)

Production runs the API as one Vercel Function (Express preset, Fluid compute, Hobby
plan, region `iad1` next to Atlas `us-east-1`). The routes, controllers, services,
validators and security middleware are the same as with the long-running server. Only
the entry point differs:

| | Long-running server (`src/server.js`) | Serverless (`index.js` → `src/serverless.js`) |
| --- | --- | --- |
| Used by | `npm run dev`, `npm start`, Render fallback | Vercel |
| Configuration check | at startup; exits on error | at module load; on error every request gets a safe `503` and the reason is logged |
| Database connection | before `listen()`; startup fails if unreachable | on the first `/api` request per instance, shared by concurrent requests; retried by the next request after a failure (`503` meanwhile) |
| Indexes | `User.init()`, `JobApplication.init()` before `listen()` | once per instance, after connecting (`Model.init()`, rebuilt explicitly if that build failed) |
| Connection pool | driver default (100) | 10 per instance |
| Process lifecycle | `SIGINT`/`SIGTERM` graceful shutdown | none; the platform owns the process |

The database gate is middleware that `createApp({ beforeApiRoutes })` mounts on `/api`
after Helmet, CORS and body parsing, and before rate limiting and the routes. So no
database-dependent handler runs before initialization succeeds. Preflights, security
headers and CORS headers work even when the database is down, and rate-limit counters
don't count requests that only got a `503`.

**Entry-point detection.** Vercel's Express preset takes the first of `app`, `index`,
`server`, `src/app`, `src/index`, `src/server` (any JS/TS extension) whose source imports
`express`. This is documented by Vercel and confirmed in the `@vercel/express` 32.0.0
builder source. A local `vercel build` (CLI 68.7.0) chose `index.js`, logged the expected
"Multiple entrypoints found: index.js, src/app.js. Using index.js.", and produced an
`index.func` function for `nodejs22.x`. That built function was then loaded on Node 22
against the `_test` database: concurrent health checks, register, login, `/me`, create,
priorities and error responses all behaved as expected.

**Node version.** An open-ended `engines` range made Vercel ignore the project setting
and select Node 26. Both packages now declare `"node": "22.x"`.

**Consequences.** Rate limits are per instance. Cold starts include the MongoDB
handshake. Responses are capped at 4.5 MB. Runtime logs are kept 1 hour on Hobby. The
Atlas project's IP access list must allow `0.0.0.0/0`. See
[deployment.md](deployment.md#21-what-allowing-00000-means-for-this-atlas-project).

## 7. Limitations and risks

- **Rate limits are in memory, per instance.** On Vercel each function instance counts
  separately and loses its counts when recycled, so an attacker spread over several
  instances gets several times the allowance. Accepted for this release. A shared store
  would remove it.
- **Response size.** Vercel Functions return at most 4.5 MB. The largest local
  benchmark response (below) is 2.8 MB.
- **Ranking is O(n log n) per request.** Fine at 10,000 applications (~0.3 s), but it
  grows with the account because scores depend on "today" and can't be indexed.
- **Calendar payload for very dense months.** 2,058 events = 2.7 MB at 10,000
  applications. Response compression or a compact event shape would cut this: measured
  with Node's `zlib`, the 2,814,132-byte response is 93,370 bytes gzip or 43,530 bytes
  Brotli. The API does not compress responses yet (recommended, non-blocking).
- **Development double requests.** React StrictMode mounts effects twice in dev only.
- **Orphaned development index.** An interim `user_1_deadline_1` index may exist in a
  development database that ran interim code. It is unused; drop it with
  `db.jobapplications.dropIndex("user_1_deadline_1")`.
