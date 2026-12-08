# Evaluation summary

A consolidated record of the verified technical evidence for JobTrack (Job Application
Management and Prioritization Platform), for the
academic poster and presentation. Every figure here comes from a recorded test run,
benchmark file or the source code. Sources are listed in
[Appendix: evidence sources](#appendix-evidence-sources). Where something was not
measured, this document says so.

- **Live application:** https://job-track-platform.vercel.app
- **API:** https://job-application-management-and-prio.vercel.app (`/api/*` only)

---

## 1. Problem and objectives

**Problem.** Job seekers juggle many applications, each with a deadline, a follow-up
date, a hiring stage and a level of interest. Spreadsheets and to-do lists store this
information but don't say which application needs attention first. Missed deadlines and
forgotten follow-ups cost opportunities.

**Objectives.**
1. Track applications through their full life cycle (Saved → Applied → Interviewing →
   Offer / Rejected) with secure, per-user data.
2. Rank applications with a **transparent, explainable** priority score instead of a
   black box.
3. Surface time-critical work (overdue, due today, upcoming, missed deadlines) in an
   Action Center and a calendar, using the **user's own time zone** for "today".
4. Stay fast and correct as an account grows (tested up to 10,000 applications).
5. Deploy securely to production, with accessibility and automated testing as
   first-class requirements.

---

## 2. System architecture and key design decisions

```
 Browser (React 19 SPA, lazy-loaded pages)
    │ HTTPS
    ├──► Vercel "frontend" project: static Vite build, SPA rewrites, security headers
    └──► Vercel "backend" project: Express 5 app as one Vercel Function (region iad1)
            Helmet → CORS allow-list → JSON body limit → DB-readiness gate → rate limits
            → validators → controllers → services (every query scoped to the JWT's user)
            │ TLS
            └──► MongoDB Atlas M0 (AWS us-east-1), database job_application_platform_prod
```

| Decision | Reason | Trade-off |
| --- | --- | --- |
| **Compute priorities per request, never store them** | Scores depend on "today" in the user's time zone, so a stored score would be stale the next day | Ranking is O(n log n) per request (about 0.3 s at 10,000 applications locally) |
| **Pure scoring module** (`priorityScoring.js`), with the reference date passed in | Deterministic and unit-testable without a database or clock | The caller must supply the date |
| **Server-side aggregation** (Milestone 7A.2): `/stats`, `/priorities`, `/actions` and `/calendar` compute over the full dataset | The original frontend downloaded up to 1,000 applications per page and computed in the browser, which was slow and **incomplete** above 1,000 | More API endpoints to maintain |
| **Global ranking, then pagination** | Page 2 really is ranks 11–20 | The whole eligible set is ranked for each page |
| **Date-only fields stored as UTC midnight; "today" = local date in the user's IANA zone** | Deadlines don't shift when the user changes time zone | The day boundary depends on the saved zone (UTC by default) |
| **Compound indexes** `{user, createdAt, _id}`, `{user, followUpDate}`, `{user, status, deadline}` | Owner-scoped list ordering and date-window queries without full scans | Extra write cost (negligible at this scale) |
| **Stateless JWT in `sessionStorage`** (1-hour lifetime, `Authorization` header) | No cookies, so no CSRF surface; simple cross-origin deployment | XSS could read the token; no server-side revocation |
| **Serverless adapter** (`backend/index.js` → `src/serverless.js`) | Lets the Express app run as a Vercel Function: one connection per instance (pool 10), a shared initialization promise, safe `503` on failure | In-memory rate limits are per instance |
| **Lazy-loaded routes** | Smaller first load (initial JS 504 KB → 433 KB raw) | One extra request per page on first visit |

---

## 3. Course concepts demonstrated

| Concept | Where it appears |
| --- | --- |
| Client–server architecture, HTTP and REST | Resource-oriented API (`/api/applications`, `/api/auth`) with correct methods and status codes (200/201/400/401/404/409/413/429/503) |
| JSON APIs and validation | Server-side validators reject unknown fields and query parameters, and MongoDB operators; consistent `{status, message, errors}` error shape |
| Single-page applications and client-side routing | React Router with protected and guest routes; Vercel rewrites so deep links and reloads work |
| Component-based UI, hooks and context | Reusable components, custom data hooks with `AbortController`, `AuthContext` for the session |
| Forms and accessibility | Labelled fields, `aria-invalid` / `aria-describedby`, focus moved to the first error, keyboard-operable calendar grid (roving tabindex) |
| Responsive design | Layouts checked at 320, 375, 390, 768, 1024 and 1440 px with no horizontal overflow |
| Authentication and authorization | bcrypt password hashing, JWT (HS256, 1 h), per-user ownership on every query, `404` for other users' records |
| Web security | Helmet (CSP, HSTS, nosniff, frame options), exact-origin CORS, body-size limit, rate limiting, NoSQL-injection guards, safe error messages, log redaction |
| NoSQL databases and ODMs | MongoDB with Mongoose schemas, validation, compound indexes, aggregation (`$match` + `$group`) and `explain()`-verified index use |
| Performance engineering | Server-side aggregation, pagination, indexes, code splitting, benchmarks with documented methodology |
| Testing | Unit, HTTP-level, component and integration tests (632 automated in the final run; 627 before deployment), plus browser end-to-end and production smoke tests |
| Configuration and deployment | Environment variables per environment, least-privilege database users, serverless deployment on Vercel, CDN caching of hashed assets |
| Dates and internationalisation | IANA time zones via `Intl.DateTimeFormat`, date-only semantics, refresh at local midnight |

---

## 4. Priority scoring methodology

```text
P = 0.40·D + 0.25·F + 0.20·S + 0.15·I
```

Each factor is scored 0–100, so P is too. P is computed at full precision and rounded
to the nearest whole number (.5 rounds up). The source is
`backend/src/services/priorityScoring.js`.

| Factor | Weight | Rule |
| --- | --- | --- |
| **D**: deadline urgency | 0.40 | Only while status is **Saved**. Today 100 · in 1–2 days 90 · 3–7 days 70 · 8–14 days 40 · 15–30 days 20 · more than 30 days 10 · no deadline 0 · passed 0 (flagged "expired") |
| **F**: follow-up urgency | 0.25 | Overdue 100 · today 100 · 1–2 days 85 · 3–7 days 60 · 8–14 days 30 · more than 14 days 10 · none 0 |
| **S**: stage | 0.20 | Saved 40 · Applied 60 · Interviewing 90 · Offer 100 · Rejected 0 |
| **I**: interest | 0.15 | Interest level × 20 (1–5 → 20–100) |

- **Categories:** Critical ≥ 75 · High 50–74 · Medium 25–49 · Low 1–24 · No action 0.
- **Rejected** applications always score 0 ("No action"). Their underlying weighted sum
  is still reported as `rawScore`, and they are excluded from the ranking unless
  requested.
- **Ties:** higher score first, then the earlier next action date, then the
  application id.
- **"Today"** is the calendar date in the user's saved time zone.

Every response includes each factor's score, weight, contribution and a plain-English
explanation. The frontend shows these in a breakdown panel.

### Worked examples

All of these were checked by running the real `scoreApplication()` function.
Examples 1–4 use reference date 2026-11-23.

**Example 1: urgent saved application (High).** Saved, deadline 2026-11-25 (in 2 days),
follow-up 2026-11-30 (in 7 days), interest 4.

| Factor | Rule | Score | × Weight | Contribution |
| --- | --- | --- | --- | --- |
| D | deadline in 1–2 days | 90 | 0.40 | 36 |
| F | follow-up in 3–7 days | 60 | 0.25 | 15 |
| S | Saved | 40 | 0.20 | 8 |
| I | 4 × 20 | 80 | 0.15 | 12 |
| **P** | | | | **71 → High** |

The **same application after it is submitted** (Applied): D becomes 0 because the
deadline no longer matters, and S becomes 60. P = 0 + 15 + 12 + 12 = **39 → Medium**. If
it is **Rejected**: P = **0 → No action** (raw weighted sum 27, overridden).

**Example 2: everything due now (Critical).** Saved, deadline today, follow-up 2 days
overdue, interest 5.

| D | F | S | I | P |
| --- | --- | --- | --- | --- |
| 100 × 0.40 = 40 | 100 × 0.25 = 25 | 40 × 0.20 = 8 | 100 × 0.15 = 15 | **88 → Critical** |

**Example 3: active interview (Medium, rounding).** Interviewing, follow-up tomorrow,
interest 3, no deadline.

| D | F | S | I | P |
| --- | --- | --- | --- | --- |
| 0 (not Saved) | 85 × 0.25 = 21.25 | 90 × 0.20 = 18 | 60 × 0.15 = 9 | raw 48.25 → **48 → Medium** |

**Example 4: missed deadline (Low).** Saved, deadline passed 5 days ago, no follow-up,
interest 2.

| D | F | S | I | P |
| --- | --- | --- | --- | --- |
| 0 (expired) | 0 | 40 × 0.20 = 8 | 40 × 0.15 = 6 | **14 → Low** |

**Example 5: from the production smoke test.** These scores were returned by the
deployed API (Milestone 7B.5) and agree with local computation:
- Saved, deadline in 3 days, no follow-up, interest 4: 28 + 0 + 8 + 12 = **48
  (Medium)**. It ranked first among the test account's applications.
- Applied, follow-up in 1 day, interest 3: 0 + 21.25 + 12 + 9 = 42.25 → **42
  (Medium)**.
- Saved, deadline passed 5 days ago, interest 2: **14 (Low)**.

The weights encode a judgment: a deadline that can still be met matters most, then a
due follow-up, then stage, then interest. They are fixed in code and were **not**
calibrated or evaluated with real users. See [Future improvements](#15-future-improvements).

---

## 5. Performance benchmark methodology

Full details, raw files and scripts are in [docs/performance/](performance/README.md).

- **Question:** how much data, how many requests and how much time each page needed
  before Milestone 7A.2 (the browser downloaded applications and computed locally) and
  after it (server-side aggregation).
- **Environment:**
  - The API and the client script ran on one Apple M4 laptop (16 GB, macOS 26.6.2,
    Node.js 25.8.1).
  - The database was the project's MongoDB Atlas cluster, reached over the internet.
  - Only isolated `_test` databases were used. Atlas region and tier were not recorded
    at the time.
- **Datasets:** three throwaway accounts with **150, 1,500 and 10,000** applications.
  They were generated by a fixed-seed generator (seed 42) with realistic mixes of
  statuses and dates (60% with a deadline, 50% with a follow-up).
- **Procedure:**
  - A Node.js script replayed exactly the HTTP requests each page's code makes.
    "Before" repeats the old pattern: dashboard groups run concurrently, pages within a
    group sequentially, at most 10 pages of 100. "After" uses the new endpoints.
  - Reported time is the **median wall-clock time** over 5 runs (Milestone 7A.2) and,
    in an independent rerun, 7 runs (Milestone 7A.3).
  - Bytes are uncompressed response bodies.
- **Not included:** browser parsing and rendering, and production network conditions.
  These numbers come from a laptop talking to a remote database. They are **not**
  measurements of the deployed application.

### Important caveat: the workloads are not strictly equivalent

**The original implementation capped retrieval at 1,000 applications** (10 pages of
100). For the 1,500- and 10,000-application accounts, the "before" figures therefore
cover only the first 1,000 records: counts, rankings and calendars were silently
incomplete. The "after" figures process the **entire** dataset. So the large-dataset
comparisons set a slower, incomplete computation against a faster, complete one. They
are not a like-for-like workload. The 150-application row is the only fully equivalent
comparison.

---

## 6. Before-and-after performance results

Median wall time for everything the page loads.

| Page | Account size | Before (7A.2, n=5) | After (7A.2, n=5) | Speed-up | Before (rerun, n=7) | After (rerun, n=7) | Speed-up |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Dashboard | 150 | 479 ms | 188 ms | 2.5× | 351 ms | 192 ms | 1.8× |
| Dashboard | 1,500 | 3,525 ms | 272 ms | 13.0× | 2,674 ms | 281 ms | 9.5× |
| Dashboard | 10,000 | 15,191 ms | 447 ms | 34.0× | 8,346 ms | 386 ms | 21.6× |
| Priorities | 1,500 | 3,154 ms | 198 ms | 15.9× | 2,373 ms | 208 ms | 11.4× |
| Priorities | 10,000 | 8,629 ms | 334 ms | 25.8× | 6,833 ms | 351 ms | 19.5× |
| Action Center | 10,000 | 8,092 ms | 223 ms | 36.3× | 7,020 ms | 227 ms | 30.9× |
| Calendar (1 month) | 10,000 | 9,544 ms | 254 ms | 37.6× | 7,195 ms | 272 ms | 26.5× |

- **"After" times are stable** across the two sessions (within about 15%).
- **"Before" times differ by 20–45%** between sessions. The old pattern makes up to 10
  sequential round trips to a remote database, so it is the most sensitive to internet
  latency.
- **Summary of measurements:**
  - At 1,500 and 10,000 applications, the measured page load times were 9.5–38× shorter,
    and the results are now **complete** past 1,000.
  - Those ratios are **not** speed-ups on equivalent workloads, because "before" stopped
    at 1,000 records (see the caveat in section 5).
  - The only like-for-like comparison is at 150 applications: 1.8–2.5× faster.

**Frontend bundle** (production build, recorded in Milestone 7A.2): initial JavaScript fell from 504,261 B to
432,712 B raw (147,948 → 135,130 B gzip) after route-level code splitting, and Vite's
"chunk larger than 500 kB" warning disappeared. These sizes were not remeasured after
later changes, such as the final release's switch from the Inter web font to the system
font stack.

---

## 7. Request counts and transferred data

| Page | Account size | Requests before → after | Data before → after (uncompressed) | Change in data |
| --- | --- | --- | --- | --- |
| Dashboard | 150 | 6 → 5 | 267.5 KiB → 25.4 KiB | −90.5% |
| Dashboard | 1,500 | 22 → 5 | 1,777.5 KiB → 35.4 KiB | −98.0% |
| Dashboard | 10,000 | 22 → 5 | 1,814.2 KiB → 35.5 KiB | −98.0% |
| Priorities | 1,500 | 10 → 1 | 1,285.6 KiB → 13.1 KiB | −99.0% |
| Priorities | 10,000 | 10 → 1 | 1,322.6 KiB → 13.7 KiB | −99.0% |
| Action Center | 10,000 | 10 → 1 | 1,322.6 KiB → 103.9 KiB | −92.1% |
| Calendar (1 month) | 10,000 | 10 → 1 | 1,322.6 KiB → 2,748.2 KiB | **+107.8%** |

- Request counts include the dashboard's `GET /api/auth/me`; the browser makes 4 data
  requests.
- **The calendar response got larger.** It now returns **all** 2,058 events in the month
  for the full 10,000-application account, each with its application embedded. The old
  code had only the first 1,000 applications to work with. The response is fast (about
  0.25 s locally), but at 2.8 MB uncompressed it is the largest response. With
  compression it would be 93,370 B gzip or 43,530 B Brotli (measured with Node's `zlib`).
  The API does not compress responses yet; that is recorded as a future improvement.
- Identical request, record and byte counts were obtained in both benchmark sessions.

---

## 8. Automated testing results

| Suite | Tool | Before deployment (Milestone 7B.1 code) | Final release run (Milestone 7C.3) |
| --- | --- | --- | --- |
| Backend unit and HTTP tests | Node.js test runner | **362 / 362 passed** (14 files) | **367 / 367 passed** (15 files) |
| Frontend component and integration tests (12 files) | Vitest + React Testing Library (jsdom) | **240 / 240 passed** | **240 / 240 passed** |
| Backend integration tests against a real MongoDB `_test` database (5 files) | Node.js test runner | **25 / 25 passed** | **25 / 25 passed** |
| **Total** | | **627 passed, 0 failed** | **632 passed, 0 failed** |

- **627** is the count for the code that was deployed and smoke-tested.
- The **5 additional tests** (`backend/test/presentationDataset.test.js`, Milestone 7C)
  cover only the demonstration dataset and the safety checks of its seeding script. No
  application, scoring or API code changed after deployment.

- **Coverage areas:**
  - scoring rules and categories;
  - action classification and calendar ranges;
  - aggregation results, checked against an independent brute-force calculation on
    1,200 records;
  - authentication, token validation and per-user isolation;
  - input validation and error shapes;
  - log redaction and security controls (headers, CORS, body limits, rate limits,
    trusted proxy);
  - time-zone handling;
  - serverless initialization (concurrency, retry, safe `503`);
  - frontend pages, forms, dialogs, the calendar keyboard model, session handling and
    outage recovery.
- **Other checks on the same code:** ESLint was clean in both packages, `npm audit`
  found 0 vulnerabilities in both, and the production build succeeded on Node 22.
  Backend and integration suites also passed on Node 22, the production runtime.
- **Pre-deployment browser testing** (Milestone 7A.3, production build against the
  test database): 45/45 end-to-end steps passed in Chrome and in Microsoft Edge, and
  120/120 cross-user and token-security API checks passed.

---

## 9. Production smoke-test results

Run against the deployed application (Milestone 7B.5) with two disposable accounts and
synthetic records only.

| Area | Result |
| --- | --- |
| Deployment | HTTP → HTTPS redirects (308) on both projects; health endpoint `200`; security headers present (CSP, HSTS, nosniff, frame options, referrer policy); SPA deep links and reloads work on all routes; hashed assets cached for 1 year; the bundle targets only the production API; no requests to `localhost`; no database credentials or JWT secrets in the 13 JavaScript files |
| CORS | The production frontend origin is allowed. `https://evil.example`, a Vercel preview URL, the `http://` version of the site and `null` all received no allow header |
| Authentication and authorization | **30 / 30 checks achieved the intended security outcome.** Registration, duplicate rejection (409, case-insensitive), short-password rejection, wrong-password and unknown-email `401` with an identical message, login-injection `400`, HS256 tokens with a 1-hour lifetime, and `/me`. Missing, malformed, prefix-less, tampered and payload-forged tokens got `401` on all 6 protected endpoints. **Six unsigned (`alg: none`) JWT requests were rejected by Vercel's firewall (`403`, `x-vercel-mitigated: deny`) rather than by the application**, which returns `401` for such tokens when they reach it |
| Cross-user isolation | User B got `404` reading, updating and deleting user A's application. B's list, statistics and priorities contained none of A's data. A's record was unchanged |
| API workflows | **50 / 50 passed**: create (with validation errors), list and pagination, details, edit every field, status change, delete; statistics; priority ranking, category thresholds, explanations whose contributions add up to the score, filters and paginated global order; Action Center sections, "Show more", rescheduling and clearing follow-ups; calendar ranges; time zones (see section 12) |
| Browser (headless Chrome, production frontend) | **15 / 15 passed**: every page by direct navigation and reload; dashboard contents; priority breakdown panel; category filter; calendar Next / Previous / Today; **bulk add of two applications**; logged-out redirect; only production hosts contacted; no console errors |
| Rate limiting (`TRUST_PROXY=1`) | From one network, the 11th failed login got `429`, and client-supplied `X-Forwarded-For` values did not change the rate-limit key. The second-network half of the check was not performed |
| Manual checks by the project owner | Registration and login succeeded; Vercel runtime logs showed no errors |
| Cleanup | All smoke-test applications deleted through the API; both disposable accounts removed in Atlas; the owner's account was untouched |

**Production demonstration data (Milestone 7C).**
- A synthetic 30-application dataset was prepared for the presentation: 10 Saved,
  8 Applied, 6 Interviewing, 2 Offer and 4 Rejected, with fictional applications at
  recognizable companies.
- On the day it was designed, the real scoring module gave Critical 2, High 7, Medium 12,
  Low 5 and No action 4. Dates are relative to the account's time zone, and an automated
  test confirms the same distribution on every day of a year.
- Before production, the seeding script was tested only against an isolated local
  `_test` database. It works through the public API only.
- The dataset was then **populated in production and manually verified by the project
  owner**. No further automated production tests were run.

**Production latency observations.** These are kept separate from the controlled
benchmark, because they were measured differently and in a different environment:
- Sampled authenticated data endpoints (stats, priorities, actions, calendar, list; 3
  requests each) took about **160–280 ms** end to end from the tester's machine,
  including TLS setup.
- On one reused connection, repeat requests took 76–180 ms.
- The health endpoint took 0.31 s on the first request and about 0.16 s afterwards. The
  difference is mostly DNS and the TLS handshake.
- The first request was **not** shown to be a cold start, and cold-start latency was not
  measured.

---

## 10. Security mechanisms and their limitations

| Mechanism | Implementation | Limitation |
| --- | --- | --- |
| Password storage | bcrypt; `passwordHash` excluded from queries and responses (`select: false`) | — |
| Authentication | JWT HS256, 1-hour expiry, secret of at least 32 characters checked at startup | Stateless: logout doesn't revoke the token; a deleted account's token verifies until expiry (but can read nothing) |
| Token storage | `sessionStorage`, per tab | Readable by any script on the page, so it relies on XSS prevention (React escaping, CSP) |
| Authorization | Every query filtered by the token's user; other users' records return `404` | — |
| Input validation | Unknown fields and query parameters, operator objects and invalid ids → `400`; `jobUrl` must be http(s) | — |
| Transport and headers | HTTPS with HSTS; Helmet CSP, nosniff, frame options, referrer policy | — |
| CORS | Exact-origin allow-list; wildcards refused at startup | CORS protects browsers only; it is not authentication |
| Abuse limits | 100 KB JSON body limit; login limited to 10 failures per account per IP and 100 attempts per IP per 15 min; registration limited to 20 per IP per hour | Counters are in memory per serverless instance, so they are weaker under distributed attack and reset when instances recycle |
| Error handling and logs | Generic messages for 5xx; no stack traces to clients; connection strings, tokens and JWTs redacted from logs | Hobby keeps runtime logs for 1 hour |
| Database access | Production user `readWrite` on the production database only; development user restricted to the development, test and benchmark databases (verified denied on production) | Atlas network access is `0.0.0.0/0` (Vercel has no fixed outbound IPs on Hobby), so protection rests on credentials |
| Dependencies | `npm audit`: 0 vulnerabilities (Mongoose updated to fix an advisory) | Needs ongoing updates |

---

## 11. Accessibility verification and outstanding issues

**Method (Milestone 7A.3).**
- An automated axe-core scan (WCAG 2.0/2.1/2.2 A and AA rule sets plus best practices)
  of every page, dialog and sheet at 320, 375, 390, 768, 1024 and 1440 px, in Chrome and
  Edge.
- Scripted keyboard-only checks.
- Manual review of focus indicators and contrast.

**Fixes made.**
- Focus rings raised from 35–45% to 80% opacity (WCAG 1.4.11 non-text contrast).
- The secondary text colour was darkened: 3.3:1 → 4.96:1 on white (WCAG 1.4.3).
- Low-contrast month labels (3.33:1) were corrected.
- Calendar column headers were given accessible names.
- A missing spoken separator was added, so screen readers no longer read
  "Follow-upOverdue".
- Long text now wraps instead of being clipped at 375 px.

**Verified behaviour.**
- A skip link, and focus kept inside dialogs and restored when they close.
- Arrow-key radio groups.
- Invalid fields announced and linked to their messages, with focus moved to the first
  error.
- A live region for notifications.
- A calendar grid with a single tab stop and arrow, Home/End and PageUp/PageDown keys.
- Reduced motion honoured; no horizontal scrolling at 200% zoom.

**Outstanding.**
- axe still reports `label-content-name-mismatch` on calendar day buttons. This was
  kept deliberately: the accessible name starts with the full date and adds event counts
  and company names, which helps screen-reader users more than the visible day number
  alone.
- No manual screen-reader (VoiceOver or NVDA) testing was done.
- Firefox and Safari were not tested.
- **Full WCAG conformance is not claimed.**

---

## 12. Time-zone-aware scheduling experiment

**Design.**
- Deadlines and follow-ups are calendar dates (stored as UTC midnight).
- "Today" is the current date in the user's saved IANA time zone (UTC until they choose
  one), computed with `Intl.DateTimeFormat`.
- Scores, Action Center buckets and the calendar's "today" all use that date.
- Pages refetch at local midnight, and when the tab returns after the date has changed.

**Evidence.**
1. **Automated tests.** The backend `timezone.test.js` (21 declared test cases) and the
   frontend `timezone.test.jsx` (28) cover:
   - the reference date at zone boundaries;
   - invalid zones rejected;
   - date-only values unchanged;
   - the settings and suggestion UI.

   An integration test confirms that the priorities `referenceDate` matches "today" in
   Chicago against a real database.
2. **Simulated midnight (Milestone 7A.3).** In a real browser with a faked clock in
   `America/Chicago`, the Priorities page automatically requested new priorities after
   local midnight passed.
3. **Production experiment (Milestone 7B.5).** At the same instant, a follow-up dated
   **2026-12-08** was classified:

   | User time zone | Local date at test time | Bucket |
   | --- | --- | --- |
   | Europe/Berlin | 2026-12-08 | **today** |
   | Pacific/Honolulu | 2026-12-07 | **upcoming** (due in 1 day) |
   | Europe/Berlin again | 2026-12-08 | **today** |

   The stored value stayed `2026-12-08T00:00:00.000Z` throughout. Changing time zone
   moved the bucket, never the date.

---

## 13. Production deployment architecture

| Component | Configuration |
| --- | --- |
| Frontend | Vercel project (Hobby), root `frontend/`, Vite build → `dist/`, SPA rewrite to `index.html`, 1-year immutable caching for hashed assets, `nosniff`, `X-Frame-Options: DENY`, `strict-origin-when-cross-origin` |
| Backend | Vercel project (Hobby), root `backend/`, Express framework preset, entry `backend/index.js` (verified with a local `vercel build`), Node.js 22, Fluid compute, region `iad1` (Washington, D.C.) |
| Database | MongoDB Atlas M0, AWS N. Virginia (us-east-1), database `job_application_platform_prod`, dedicated least-privilege user |
| Configuration | API: `NODE_ENV`, `MONGODB_URI`, `MONGODB_DB_NAME`, `JWT_SECRET`, `FRONTEND_ORIGIN` (exact production origin), `TRUST_PROXY=1`. Frontend: `VITE_API_BASE_URL` (build-time, public) |
| Serverless lifecycle | Configuration validated on load. On each instance's first `/api` request: connect (pool of 10) and ensure indexes once; concurrent requests share the attempt; failures return `503` with `Retry-After` and are retried by the next request |
| Alternative (not used) | Render web service running `src/server.js` ([deployment.md, appendix A](deployment.md#appendix-a-render-fallback-for-the-backend)) |

Vercel was chosen over the originally planned Render backend for one main reason:
Render's free tier sleeps after inactivity, and waking it can take up to about a minute.
The trade-offs accepted were per-instance rate limiting, a 4.5 MB response cap, and
`0.0.0.0/0` database network access.

---

## 14. Major engineering challenges and how they were addressed

| Challenge | Resolution |
| --- | --- |
| **Client-side computation did not scale and was silently wrong above 1,000 applications** | Moved statistics, ranking, action classification and calendar ranges to the API, added compound indexes (confirmed with `explain()`), and verified the results against an independent brute-force calculation in integration tests |
| **"Today" differs by user**; naive UTC dates shifted deadlines | Date-only storage plus a per-user IANA time zone; one reference date per request; automatic refresh at local midnight |
| **Explainability of the score** | Pure scoring module returning per-factor score, weight, contribution and explanation; a breakdown panel in the UI |
| **Stale or duplicate requests** when navigating quickly (and React StrictMode double effects in development) | `AbortController` on every data hook; tests count requests in the production build |
| **API outages logged users out** on reload | Only `401` or an expired token ends the session. Network errors and 5xx responses show a "Can't reach the server" screen with automatic retry |
| **Running a conventional Express server as a serverless function** | Inspected Vercel's entry-point detection in the `@vercel/express` builder source and added `backend/index.js`. Built a shared, retryable initialization promise with a bounded pool. Worked around Mongoose's cached `Model.init()` failures. Verified with a local `vercel build` and by running the built function |
| **Vercel ignored the configured Node version** because of an open-ended `engines` range (it chose Node 26) | Pinned `"node": "22.x"` in both packages; confirmed `nodejs22.x` in the build output |
| **CORS without a wildcard** while the two deployments depended on each other's URLs | Documented order of operations: placeholder or predicted origin, then the exact production origin, then redeploy |
| **Least-privilege database access on a shared cluster** | A dedicated production user; the development user reduced from Atlas admin to `readWrite` on three non-production databases, with denial on production verified |
| **Accessibility gaps** found by the audit (contrast, focus visibility, screen-reader text) | Targeted fixes without changing the visual identity; the remaining finding is documented rather than hidden |

---

## 15. Future improvements

- A shared rate-limit store, and HttpOnly-cookie sessions with CSRF protection and token
  revocation.
- Response compression and a more compact calendar payload.
- Account deletion and data export.
- Email or push reminders, and iCal / Google Calendar export.
- Search, sorting and status filters on the Applications list.
- User-configurable weights, and a user study to evaluate the scoring.
- Screen-reader, Firefox and Safari testing.
- A separate Atlas project for production, and a paid tier with backups.
- Measuring production cold-start and latency distributions over time.

---

## Appendix: evidence sources

| Evidence | Location |
| --- | --- |
| Benchmark methodology, raw results and scripts | `docs/performance/` (`results/7a2-*.txt`, `results/7a3-rerun-*.txt`, `scripts/`) |
| Architecture, indexes, security controls, serverless design | `docs/architecture.md` |
| Production configuration, smoke-test procedure, limitations | `docs/deployment.md` |
| Scoring implementation and tests | `backend/src/services/priorityScoring.js`, `backend/test/priorityScoring.test.js` |
| Presentation dataset and seeding script | `backend/scripts/presentation/dataset.js`, `backend/scripts/seedPresentationDemo.js`, `backend/test/presentationDataset.test.js` |
| Serverless adapter and tests | `backend/index.js`, `backend/src/serverless.js`, `backend/test/serverless.test.js`, `backend/test/integration/serverless.integration.test.js` |
| Test counts, smoke-test results, accessibility results | Recorded in the milestone reports for 7A.3, 7B.1, 7B.5 and 7C.3 and summarised here |
