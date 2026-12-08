# Deployment guide

**Deployed (Milestone 7B.5):** frontend https://job-track-platform.vercel.app, API
https://job-application-management-and-prio.vercel.app, database
`job_application_platform_prod` on Atlas M0 (AWS us-east-1). The production smoke-test
results are in [evaluation-summary.md](evaluation-summary.md#9-production-smoke-test-results).

Production runs on **two Vercel projects** (Hobby plan) built from the same GitHub
repository, plus MongoDB Atlas:

```
 Browser ──HTTPS──► Vercel project "web"  (static React build, root: frontend/)
    │
    └──HTTPS (fetch, Authorization: Bearer <JWT>)──► Vercel project "api"  (Express as one
                                                      Vercel Function, root: backend/)
                                                         │
                                                         └──TLS (mongodb+srv)──► MongoDB Atlas M0
                                                                                  (AWS us-east-1)
```

- The **frontend** is a static single-page app. It holds no secrets; its only setting is
  the public API URL, baked in at build time.
- The **backend** runs as a single Vercel Function using Vercel's Express preset. Its
  entry point is `backend/index.js` (section 3). It connects to MongoDB on the first
  `/api` request handled by each function instance and reuses that connection afterwards.
- Render is kept as a **fallback** host for the backend (appendix A). The code supports
  both; nothing else changes.
- Steps marked **[manual]** need the account owner (account access, secrets or DNS).
  Never paste passwords, `JWT_SECRET` or connection strings into chats, issues or
  commits.

---

## 1. Prerequisites

- The GitHub repository, owned by your **personal** GitHub account. Vercel Hobby can't
  connect repositories owned by GitHub organizations.
- **[manual]** A Vercel account (Hobby) linked to GitHub, and the MongoDB Atlas project
  that contains the cluster.
- **Node.js 22.** Both `package.json` files declare `"engines": { "node": "22.x" }`.
  Vercel uses `engines` in preference to the project's Node.js setting: an open-ended
  range such as `>=20.19.0` made a local `vercel build` select Node 26, so the version is
  pinned. Locally, other versions still work, but `npm install` prints an `EBADENGINE`
  warning. Node 22 is supported until April 2027; move both projects to the next LTS
  (24.x) after testing on it.
- Passing checks on the commit you deploy:

```bash
cd backend && npm ci && npm test && npm run lint && npm audit
```

```bash
cd frontend && npm ci && npm test && npm run lint && npm run build && npm audit
```

---

## 2. MongoDB Atlas

Current setup: cluster `JobApplicationCluster` (M0, AWS N. Virginia `us-east-1`),
production database `job_application_platform_prod`, database user `jobapp_prod`.

1. **Databases are kept apart by name.** The app selects the database with
   `MONGODB_DB_NAME`, so one cluster holds separate databases that don't share data:

   | Purpose | `MONGODB_DB_NAME` |
   | --- | --- |
   | Development | `job_application_platform` (the default) |
   | Automated integration tests | `job_application_platform_test` (tests refuse names not ending in `_test`) |
   | Production | `job_application_platform_prod` |

2. **Production user (done).** `jobapp_prod` has `readWrite` on
   `job_application_platform_prod` **only**, restricted to this cluster. That is
   everything the app needs, including `createIndex`. It can't read or change the
   development or test databases.
3. **[manual] Network access.** Vercel functions use dynamic outbound IP addresses
   (fixed IPs are a paid Pro feature), so Atlas must allow `0.0.0.0/0`. Read
   [section 2.1](#21-what-allowing-00000-means-for-this-atlas-project) before adding it.
4. **Connection string.** In Atlas, open **Connect → Drivers** and copy the
   `mongodb+srv://` string (TLS is on by default):
   `mongodb+srv://jobapp_prod:<password>@<cluster-host>/?retryWrites=true&w=majority`.
   Insert the password from your password manager **directly in the Vercel field**
   (section 3), not in a file or chat. Atlas-generated passwords need no URL-encoding;
   other passwords must be URL-encoded. The database comes from `MONGODB_DB_NAME`, not
   the URI path.
5. **Indexes are created by the app.** No manual step. The first request handled by each
   function instance runs Mongoose's index build (`Model.init()`), which creates missing
   indexes and never drops any:
   - `users`: unique `email`;
   - `jobapplications`: `{ user, createdAt, _id }`, `{ user, followUpDate }`,
     `{ user, status, deadline }`.

   The database and its collections are created by that first build. It runs once per
   instance, not per request. When the indexes already exist, it only confirms them.

### 2.1 What allowing `0.0.0.0/0` means for this Atlas project

- The IP access list belongs to the **Atlas project**, not to a database. Adding
  `0.0.0.0/0` lets any internet address reach **every cluster in the project**. That
  includes your development database (`job_application_platform`) and the test database,
  not only production.
- Reaching the cluster isn't the same as reading data. Every connection still needs a
  database user's password (SCRAM) over TLS. The exposure is therefore **every database
  user in the project**:
  - `jobapp_prod` can only touch the production database.
  - **[manual]** Check your existing development user in **Security → Database
    Access**. Its password is in `backend/.env` on your computer. If its role is broad
    (`atlasAdmin`, `readWriteAnyDatabase`), anyone holding that file could read and change
    **production** from anywhere once `0.0.0.0/0` is added. Restrict it to `readWrite`
    on `job_application_platform` and `job_application_platform_test`, or at least make
    sure its password is long and random. Delete any users you no longer use.
- Atlas emails the project's users when a `0.0.0.0/0` entry is added. That is expected.
- **Stronger isolation (free).** Put production in a **separate Atlas project** with its
  own M0 cluster (M0 is limited to one per project). Then only the production project
  needs `0.0.0.0/0`. The development project keeps its access list restricted to your
  own IP. This means creating `jobapp_prod` again in the new project. Recommended before
  real users rely on the app. Not required for a course demo.

---

## 3. Backend: Vercel project "api"

**[manual]** Vercel → **Add New → Project** → import the GitHub repository.

| Setting | Value |
| --- | --- |
| Project Name | for example `jobapp-api` (gives `https://jobapp-api.vercel.app` if available) |
| Root Directory | `backend` |
| Framework Preset | **Express** (auto-detected) |
| Build Command | leave empty (default). The backend has no build step. |
| Output Directory | **leave empty**. If set, Vercel looks for the entry point inside it. |
| Install Command | leave default |
| Node.js Version | 22.x (Settings → Build and Deployment). `engines` enforces it anyway. |
| Function Region | **Washington, D.C., USA (`iad1`)**, the default for new projects (Settings → Functions). It is the Vercel region nearest Atlas `us-east-1`. Hobby allows one region. |
| Fluid compute | Enabled (default for new projects; Settings → Functions) |

### How Vercel finds the entry point

Vercel's Express preset uses the **first** of `app`, `index`, `server`, `src/app`,
`src/index`, `src/server` (with `.js`, `.cjs`, `.mjs`, `.ts`, `.cts` or `.mts`) whose
source imports `express`. This order is from Vercel's Express documentation and the
`@vercel/express` builder source. `backend/index.js` comes before `src/app.js`, and there
is no root `app.js`, so `index.js` is always chosen. The build log shows
`Multiple entrypoints found: index.js, src/app.js. Using index.js.`. That is expected:
`src/app.js` also imports Express. A test (`test/serverless.test.js`) fails if a file
Vercel would prefer is ever added.

`index.js` exports the app and never calls `listen()`, `process.exit()` or signal
handlers. `src/server.js` (`npm start`, `npm run dev`) is unchanged and is what local
development and the Render fallback use.

### Environment variables (Settings → Environment Variables)

Add them for the **Production** environment only. If a backend preview deployment had
the production `MONGODB_URI` and `JWT_SECRET`, unreviewed branches could reach the
production database. Without them, a preview answers `503` (safe).

| Name | Value | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Makes `FRONTEND_ORIGIN` mandatory. |
| `MONGODB_URI` | **[manual]** the `mongodb+srv://jobapp_prod:…` string | Secret. Mark it **Sensitive** if offered. |
| `MONGODB_DB_NAME` | `job_application_platform_prod` | Never the development or `_test` database. |
| `JWT_SECRET` | **[manual]** 128 random hex characters | Secret. Mark it **Sensitive**. At least 32 characters, or every request gets `503`. |
| `FRONTEND_ORIGIN` | `https://<web-project>.vercel.app` | Exact origin: scheme and host, no path, no trailing slash, no wildcard. Comma-separate several. See section 5 for the first deploy. |
| `TRUST_PROXY` | `1` | See below. |
| `HTTP_LOGGING` | `true` (optional) | One line per request (method, path, status, time). Bodies, tokens and query strings are never logged. |
| `PORT` | *(do not set)* | Not used on Vercel. |

**[manual] Generating `JWT_SECRET` without displaying it.** On macOS, this copies a new
secret straight to the clipboard; paste it into the Vercel field:

```bash
node -e "process.stdout.write(require('crypto').randomBytes(64).toString('hex'))" | pbcopy
```

Vercel applies environment-variable changes only to **new** deployments. After changing
one, use **Deployments → ⋯ → Redeploy**.

### Trusted proxy (`TRUST_PROXY=1`)

The login and registration rate limits are keyed by the client IP (`req.ip`). Vercel's
request-header documentation says Vercel **overwrites** `X-Forwarded-For` with the
client's IP and doesn't forward IPs supplied by clients, to prevent spoofing (and that
`x-real-ip` is identical). So exactly one trusted hop is right: `TRUST_PROXY=1` makes
Express use that Vercel-provided address. Without it, every request would appear to come
from Vercel's internal address and all users would share one bucket. `true` is refused at
startup, because then a client could choose its own address.

This is based on Vercel's documentation; Vercel's edge can't be run locally.
**[manual] Verify after the first deploy:** from network A (for example home Wi-Fi), make
11 failed logins for one email; the 11th must return `429`. Then, from network B (for
example a phone hotspot), a failed login for the same email must return `401`, not
`429`. If B is also blocked, the hop count is wrong; review Vercel's current header
documentation and adjust.

### Health check

Vercel has no health-check setting. `GET /api/health` waits for the instance's database
initialization like every `/api` route:

- `200 {"status":"ok",…}`: configuration valid, MongoDB connected, indexes in place.
- `503 {"status":"error","message":"The service is temporarily unavailable. Please try again shortly."}`
  with `Retry-After: 5`: configuration is invalid or the database couldn't be reached.
  The reason is in **Logs** (runtime logs), as `[serverless] Invalid configuration: …` or
  `[serverless] Initialization failed: …`. Connection-string credentials are redacted.
  The next request retries the connection.

CORS preflights and Helmet headers don't depend on the database, so even a `503` carries
the CORS headers and the browser can read it. The frontend then shows its "Can't reach
the server" screen and keeps the session.

### Serverless behaviour to know about

- **Connection reuse.** An instance connects once (the first `/api` request) and reuses
  the connection. Concurrent first requests share **one** connection attempt. If it fails,
  they all get `503` and the next request starts a new attempt.
- **Pool size.** Each instance's pool is capped at **10** connections. The long-running
  server keeps the driver default (100). Atlas M0 allows a few hundred connections in
  total, and the platform may run several instances.
- **Cold starts.** A new instance pays for Vercel starting the function, the MongoDB
  TLS/SRV/authentication handshake and the index check, before its first response. This
  hasn't been measured on Vercel yet; check it in the smoke test. With Fluid compute, one
  instance serves many requests and stays warm for a while, but after a quiet period the
  next visitor pays the cold start again.
- **Response size limit: 4.5 MB** per response (Vercel Functions). The largest response
  in our local benchmarks was a dense calendar month for a 10,000-application test
  account: 2.8 MB uncompressed. That fits, but with less than 2× headroom. Real accounts
  are far smaller. These numbers come from local benchmarks
  ([docs/performance/](performance/README.md)), not from the deployed application.
- **Request bodies:** Vercel allows 4.5 MB; the API's own limit (100 KB, `413`) is lower.
- **Duration:** Hobby allows up to 300 s per request, far above what the API needs.
- **Rate limits are per instance** (in memory). Each instance counts separately, and the
  count resets when an instance is recycled. An attacker whose requests are spread over
  several instances gets several times the 10-failed-logins allowance. This was accepted
  for this release; a shared store would remove it.
- **Logs** are kept for 1 hour on Hobby. Check them right after a deploy.
- **Hobby usage limits** (Vercel's Hobby plan page): 1,000,000 function invocations,
  4 active-CPU hours, 360 GB-hours of provisioned memory and 100 GB of data transfer,
  included. If you exceed them, Vercel pauses the feature until the 30-day window resets;
  Hobby doesn't bill you. Waiting for the database doesn't count as active CPU.

---

## 4. Frontend: Vercel project "web"

**[manual]** Vercel → **Add New → Project** → import the **same** repository again.

| Setting | Value |
| --- | --- |
| Project Name | for example `jobapp-web` (gives `https://jobapp-web.vercel.app` if available) |
| Root Directory | `frontend` |
| Framework Preset | Vite (also set in `frontend/vercel.json`) |
| Build Command | `npm run build` (from `vercel.json`) |
| Output Directory | `dist` (from `vercel.json`) |
| Install Command | leave default |
| Node.js Version | 22.x (enforced by `engines`) |

Both projects rebuild on every push to `main`. That is fine: each build only uses its own
root directory.

### Environment variable

| Name | Value | Environments |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `https://<api-project>.vercel.app` (no trailing slash, no `/api`) | Production |

- Vite embeds this value into the JavaScript **at build time**. After changing it,
  redeploy the frontend.
- Only `VITE_*` variables reach the browser, and everything in them is public. Never put
  secrets in the frontend project.
- If the variable is missing, the app doesn't fall back to `localhost`. Every API call
  fails with "VITE_API_BASE_URL is not set", which makes the mistake obvious.

### Client-side routing

`frontend/vercel.json` rewrites every path to `/index.html`, so direct visits and reloads
of `/priorities`, `/calendar`, `/applications/bulk` and others load the app instead of a
404. Hashed files in `/assets/` are served directly and cached for a year. The same file
adds `nosniff`, `X-Frame-Options: DENY` and a referrer policy.

### CORS, domains and previews

- Use each project's **production domain** (`https://<project>.vercel.app`, shown under
  **Settings → Domains**), not a per-deployment URL
  (`https://<project>-<hash>-<team>.vercel.app`). Per-deployment URLs change on every
  deploy.
- The API accepts only the exact origins in `FRONTEND_ORIGIN`, so frontend previews
  can't call the production API. That is intentional. Never use `*` to work around it.
- `*.vercel.app` hosts are separate sites, so the frontend and API are cross-origin. That
  is fine: tokens travel in the `Authorization` header, not in cookies.

---

## 5. Order of operations (CORS without a wildcard)

The frontend needs the API URL at build time, and the API needs the frontend's origin.
Break the cycle like this:

1. **[manual]** Atlas network access (section 2, step 3).
2. **[manual]** Create the **api** project (section 3). Set every variable. For
   `FRONTEND_ORIGIN`, use the production domain the **web** project will have
   (`https://<web-project>.vercel.app`), if you have checked that the name is free.
   Otherwise use the placeholder `https://example.invalid`. Never use `*`.
3. Open `https://<api-project>.vercel.app/api/health`. Expect `200`. If you get `503`,
   check the runtime logs (section 7).
4. **[manual]** Create the **web** project (section 4) with `VITE_API_BASE_URL` set to the
   API's production domain.
5. If the web project's domain differs from what you set in step 2, update
   `FRONTEND_ORIGIN` on the api project to the exact domain and **Redeploy** the api
   project.
6. Run the smoke test (section 6) and verify `TRUST_PROXY` (section 3).

---

## 6. Production smoke test

Replace `API` and `WEB` with the two production domains. Use a new throwaway account,
never a real user's.

```bash
curl -s https://API/api/health
```

Expected: `{"status":"ok","message":"Job Application Platform API is running"}`.

```bash
curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" https://API/api/applications
```

Expected: `401`. The time shows the request latency; run it twice to see warm versus
cold.

```bash
curl -sI -H "Origin: https://evil.example" https://API/api/health | grep -i access-control-allow-origin
```

Expected: no output (the origin is not allowed).

```bash
curl -sI -H "Origin: https://WEB" https://API/api/health | grep -iE "access-control-allow-origin|strict-transport|x-content-type"
```

Expected: `https://WEB`, plus the HSTS and nosniff headers.

In the browser, on `https://WEB`:

1. Register a test account. It should open the dashboard.
2. Reload; you should still be signed in. Open `/calendar` directly in a new tab; it
   should load, not show a Vercel 404.
3. Add an application with a deadline in 2 days and a follow-up for today. It should
   appear on the dashboard (Top priorities, Upcoming actions), in Priorities, in the
   Action Center ("Due today") and in the Calendar.
4. Edit it, reschedule the follow-up from the Action Center, then delete it.
5. In Settings, choose your time zone and reload. The choice should persist.
6. Log out, then try to open `/dashboard`. You should be redirected to the login page.
7. In developer tools → Network, requests should go to `https://API` over HTTPS, with no
   console errors and no requests to `localhost`.
8. In the api project's **Logs**, there should be one `[database] Connected to MongoDB
   database: job_application_platform_prod` line per instance, and no
   `[serverless]` errors.
9. Delete the test data. The app has no account-deletion feature, so remove the test
   user and its applications in Atlas → Browse Collections →
   `job_application_platform_prod`.

---

## 7. Troubleshooting

All `[serverless] …` messages appear in the api project's runtime logs (kept 1 hour on
Hobby).

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Every API request returns `503`; log: `Invalid configuration: … JWT_SECRET must be at least 32 characters long.` | Missing or short secret | Set a 128-character `JWT_SECRET`, then Redeploy. |
| `503`; log: `Invalid configuration: … FRONTEND_ORIGIN must be set in production` | `NODE_ENV=production` without `FRONTEND_ORIGIN` | Set it (exact origin), then Redeploy. |
| `503`; log: `Invalid configuration: … Invalid FRONTEND_ORIGIN entry …` | Trailing slash, path or `*` | Use `https://host` exactly. |
| `503`; log: `Invalid configuration: … MONGODB_URI is not set` | Variable missing, or only set for another environment | Set it for **Production**, then Redeploy. |
| `503`; log: `Initialization failed: … Failed to connect to MongoDB …` | Wrong URI or password, user lacks access, or Atlas network access blocks Vercel | Check the URI, `jobapp_prod`'s role, and that `0.0.0.0/0` is in Atlas Network Access. |
| `503`; log: `Invalid configuration: … Invalid TRUST_PROXY …` | `true` or a non-integer | Use `1`. |
| Build log: `No entrypoint found` | Root Directory isn't `backend`, or Output Directory is set | Fix the project settings. |
| Build uses an unexpected Node version | `engines` changed | Keep `"node": "22.x"` in both `package.json` files. |
| Browser console: "blocked by CORS policy" | `FRONTEND_ORIGIN` doesn't exactly match the site's origin (custom domain, preview URL) | Add the exact origin, then Redeploy the api project. |
| Every request fails: "VITE_API_BASE_URL is not set" | Variable missing at build time | Set it on the web project and Redeploy. |
| 404 when reloading `/priorities` | Rewrites not applied | The web project's Root Directory must be `frontend`. |
| First request after a quiet period is slow | Cold start (section 3) | Expected. Later requests reuse the instance. |
| Everyone gets `429 Too many attempts` at once | Client IPs not resolved | Check `TRUST_PROXY=1` (section 3). |
| Vercel error page for a very large calendar month | Response over 4.5 MB | Extrapolating the local benchmark data, only accounts with roughly 16,000+ applications could reach this; see limitations. |
| Users are logged out after 1 hour | By design: tokens expire after 1 hour | Log in again. |

---

## 8. Rollback

- **Either project:** Deployments → choose the last good deployment → **Promote to
  Production** (Instant Rollback). It takes effect immediately, without a rebuild.
- **Configuration mistakes:** fix the environment variable, then Redeploy.
- **Database:** this release has no schema migrations. Indexes are only ever added, so
  rolling code back needs no database change. M0 has no automatic backups. Before risky
  data operations, export the production database with `mongodump`.
- **Secret leak:** rotate `JWT_SECRET` (this signs out every user), rotate
  `jobapp_prod`'s password in Atlas, update `MONGODB_URI`, and Redeploy.

---

## 9. Deployment status

Done:
- Atlas: the production user `jobapp_prod` (`readWrite` on the production database
  only), network access, and the development user restricted to `readWrite` on the
  development, test and benchmark databases (verified: it is denied on production).
- Both Vercel projects created and configured; production deployed.
- Smoke test (Milestone 7B.5) passed. All smoke-test applications were deleted, and the
  two disposable accounts were removed in Atlas.
- Vercel runtime logs inspected manually: no errors observed.
- `TRUST_PROXY=1`, verified from one network: the 11th failed login returned `429`, and
  client-supplied `X-Forwarded-For` values did not change the rate-limit key.
- Presentation demonstration data (Milestone 7C): populated through the API with
  `backend/scripts/seedPresentationDemo.js` (see the README, "Presentation demo data")
  and verified manually by the project owner.

Still open (optional):
- **[manual]** The second-network half of the `TRUST_PROXY` check (section 3).

---

## 10. Known limitations at release

None of these block deployment:

- **Per-instance rate limiting** (section 3). Accepted for this release.
- **Shared Atlas project.** `0.0.0.0/0` applies to the development and test databases'
  cluster too, so protection depends on every user's credentials (section 2.1).
- **No response compression** from the API. The largest local-benchmark response is
  2.8 MB uncompressed; Vercel's limit is 4.5 MB per response.
- **Cold starts and Vercel latency are not measured yet.** All performance figures in
  this repository are from local runs.
- **Token in `sessionStorage`.** Any script on the page can read it, so an XSS bug could
  steal it. Logout doesn't revoke it on the server; it expires after 1 hour. A deleted
  account's token still verifies until expiry but can read nothing. See
  [architecture.md](architecture.md#6-security).
- **Accessibility.** axe-core reports one remaining finding,
  `label-content-name-mismatch` on calendar day buttons. It was kept on purpose, because
  their longer accessible name (full date, event counts, companies) is more useful to
  screen-reader users. No full WCAG conformance is claimed; there was no manual
  screen-reader test.
- **Browsers tested:** Chrome and Microsoft Edge (both Chromium). Firefox and Safari
  were not tested.
- **Logs** are kept 1 hour on Hobby; M0 has no automatic backups.

---

## Appendix A. Render fallback for the backend

**Alternative only. Not part of the production deployment.** If Vercel doesn't work out
for the API, deploy `backend/` as a Render Web Service
instead. The code supports it unchanged. Render runs `src/server.js`, which connects and
builds indexes **before** listening, uses the driver's default pool, and shuts down
gracefully on `SIGTERM`. `index.js` and `src/serverless.js` are simply unused.

**[manual]** Render → New → Web Service → connect the repository.

| Setting | Value |
| --- | --- |
| Root Directory | `backend` |
| Runtime | Node (version from `engines`: 22.x) |
| Region | Virginia (US East), nearest Atlas `us-east-1` |
| Build Command | `npm ci --omit=dev` |
| Start Command | `npm start` (runs `node src/server.js`) |
| Health Check Path | `/api/health` |

- Environment variables: the same as section 3, with `TRUST_PROXY=1` for Render's single
  proxy hop. Don't set `PORT`; Render provides it. Verify `TRUST_PROXY` with the same
  two-network test.
- Differences: `/api/health` is a liveness check there; the service only starts once
  MongoDB is reachable, and a failed start fails the deploy. The free tier sleeps after
  a period without traffic, and the next request waits for it to start again. Rate
  limits are per process (one instance) and reset on restart.
- Switching hosts: set the web project's `VITE_API_BASE_URL` to
  `https://<service>.onrender.com` and redeploy it. `FRONTEND_ORIGIN` stays the same.
- Rollback on Render: Events/Deploys → last good deploy → **Rollback**.
