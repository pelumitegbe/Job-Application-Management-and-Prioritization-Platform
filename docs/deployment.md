# Deployment guide

The production target is:

```
 Browser ──HTTPS──► Vercel (static React build, frontend/)
    │
    └──HTTPS (fetch, Authorization: Bearer <JWT>)──► Render Web Service (Express API, backend/)
                                                         │
                                                         └──TLS (mongodb+srv)──► MongoDB Atlas
```

- The frontend is a static single-page app. It holds no secrets; its only setting is the
  public API URL, baked in at build time.
- The backend is a stateless Node.js process. It connects to MongoDB **before** it
  listens, creates any missing indexes, and then serves `/api/*`.
- Nothing in this guide has been run against real hosting accounts yet. Steps marked
  **[manual]** need you (account access, secrets or DNS).

---

## 1. Prerequisites

- A GitHub repository containing this project. Vercel and Render both deploy from it.
- **[manual]** Accounts on MongoDB Atlas, Render and Vercel.
- Node.js `^20.19.0 || >=22.12.0` locally. The backend's `engines` field is `>=20.19.0`
  (required by Mongoose 9); the frontend's matches Vite 8. Node 22 LTS is a good choice
  for both.
- Passing checks on the commit you deploy:

```bash
cd backend && npm ci && npm test && npm run lint && npm audit
```

```bash
cd frontend && npm ci && npm test && npm run lint && npm run build && npm audit
```

---

## 2. MongoDB Atlas

1. **[manual]** Create a cluster (M0 is fine for a demo; M10+ for real use, which adds
   backups).
2. **Database name.** Use a dedicated production database, for example
   `job_application_platform_prod`. The app selects it with `MONGODB_DB_NAME`, so the
   same cluster can hold separate databases without sharing data:

   | Purpose | `MONGODB_DB_NAME` |
   | --- | --- |
   | Development | `job_application_platform` (the default) |
   | Automated integration tests | `job_application_platform_test` (tests refuse names not ending in `_test`) |
   | Production | `job_application_platform_prod` (example) |

   A separate Atlas **project or cluster** for production is stronger isolation and
   is recommended if you can.
3. **[manual] Database user.** Create a user for the API only, with the built-in role
   **`readWrite` on the production database only** (not `atlasAdmin`, not
   `readWriteAnyDatabase`). Generate a long random password. The app needs no other
   privileges. It creates its indexes with `createIndex`, which `readWrite` allows.
4. **[manual] Network access.** Render's free and starter services do not have a fixed
   outbound IP, so Atlas usually needs `0.0.0.0/0` (any address). The connection is
   still protected by TLS and the database user's password. On a paid Render plan you
   can allow-list only Render's published outbound IP ranges for your region.
5. **Connection string.** Use the `mongodb+srv://` string (TLS is on by default):
   `mongodb+srv://<user>:<password>@<cluster-host>/?retryWrites=true&w=majority`.
   URL-encode special characters in the password. The database comes from
   `MONGODB_DB_NAME`, not the URI path.
6. **Indexes.** No manual step is needed. On startup the server runs
   `User.init()` and `JobApplication.init()`, which create missing indexes and never
   drop any:
   - `users`: unique `email`;
   - `jobapplications`: `{ user, createdAt, _id }`, `{ user, followUpDate }`,
     `{ user, status, deadline }`.

   On a large existing collection, the first start after a deploy can take longer while
   indexes build. A fresh production database is empty, so this is instant.

---

## 3. Backend on Render

**[manual]** New → Web Service → connect the GitHub repository.

| Setting | Value |
| --- | --- |
| Root Directory | `backend` |
| Runtime | Node |
| Build Command | `npm ci --omit=dev` |
| Start Command | `npm start` (runs `node src/server.js`) |
| Health Check Path | `/api/health` |
| Auto-Deploy | On commit to `main` (or off, if you prefer manual deploys) |

Render reads the Node version from `engines` in `backend/package.json`. To pin an exact
version instead, set the environment variable `NODE_VERSION` (for example `22.12.0`).

### Environment variables (Render → Environment)

| Name | Value | Notes |
| --- | --- | --- |
| `NODE_ENV` | `production` | Makes `FRONTEND_ORIGIN` mandatory. |
| `MONGODB_URI` | **[manual]** Atlas `mongodb+srv://…` string | Secret. Never commit it. |
| `MONGODB_DB_NAME` | `job_application_platform_prod` | Must not be your development or `_test` database. |
| `JWT_SECRET` | **[manual]** 64+ random hex characters | Secret. At least 32 characters, or startup fails. Generate it with `node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"`. |
| `FRONTEND_ORIGIN` | `https://<your-project>.vercel.app` | Exact origin: scheme and host, no path, no trailing slash. Comma-separate several (for example a custom domain). |
| `TRUST_PROXY` | `1` | Render puts one proxy hop in front of the service; see below. |
| `HTTP_LOGGING` | `true` (optional) | One log line per request (method, path, status, time). Bodies, tokens and query strings are never logged. |
| `PORT` | *(do not set)* | Render injects `PORT`; the server reads it. |

### Health check

`GET /api/health` returns `200 {"status":"ok",…}` without authentication or a database
query. It is a **liveness** check. The server only starts listening after MongoDB
connects, so a failed connection fails the deploy (the process exits with
`Startup failed: Failed to connect to MongoDB…`) instead of serving errors. If the
database becomes unreachable later, the health check stays green, and data requests
return `500 Internal server error` until the driver reconnects.

### Trusted proxy (`TRUST_PROXY`)

The login and registration rate limits are keyed by client IP address (`req.ip`).
Behind Render's load balancer every request arrives from the proxy's address, so
without `TRUST_PROXY` all users would share one rate-limit bucket. `TRUST_PROXY=1`
trusts exactly one `X-Forwarded-For` hop. `true` is refused at startup, because then
any client could choose its own address.

**[manual] Verify after the first deploy.** From two different networks (for example
home Wi-Fi and a phone hotspot), make 11 failed logins for the same email from network A.
The 11th should return `429`. A login attempt for that email from network B should still
return `401`, not `429`. If network B is also blocked, the hop count is wrong; review
Render's current proxy documentation and adjust `TRUST_PROXY`.

### Graceful shutdown

On `SIGTERM` (sent by Render during deploys and restarts), the server stops accepting
connections, lets in-flight requests finish, closes the MongoDB connection and exits
with code 0.

---

## 4. Frontend on Vercel

**[manual]** Add New → Project → import the GitHub repository.

| Setting | Value |
| --- | --- |
| Root Directory | `frontend` |
| Framework Preset | Vite (also set in `frontend/vercel.json`) |
| Build Command | `npm run build` |
| Output Directory | `dist` |
| Install Command | `npm ci` |

### Environment variable

| Name | Value | Environments |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `https://<your-service>.onrender.com` (no trailing slash) | Production (and Preview, if you use preview builds) |

- Vite embeds this value into the JavaScript **at build time**. After changing it,
  redeploy the frontend.
- Only `VITE_*` variables reach the browser, and everything in them is public. Never put
  secrets in Vercel environment variables for this project.
- If the variable is missing, the app does not fall back to `localhost`. Every API
  call fails with "VITE_API_BASE_URL is not set", which makes the mistake obvious.

### Client-side routing

`frontend/vercel.json` rewrites every path to `/index.html`, so direct visits and reloads
of `/priorities`, `/calendar`, `/applications/bulk` and others load the app instead of a
404. The rewrite does not affect the hashed files in `/assets/`, which are served directly
and cached for a year. The same file adds `nosniff`, `X-Frame-Options: DENY` and a
referrer policy to the static pages.

### Preview deployments and CORS

Vercel preview URLs (`https://<project>-<hash>-<team>.vercel.app`) change on every
deploy. The API only accepts the exact origins in `FRONTEND_ORIGIN`, so previews cannot
call the production API. That is intentional. Test previews against a separate staging
backend, or add a stable preview alias to that backend's `FRONTEND_ORIGIN`.

---

## 5. Order of operations

1. Create the Atlas database user and network access (section 2).
2. Deploy the backend on Render. For now, set `FRONTEND_ORIGIN` to a placeholder such as
   `https://example.invalid`, because the Vercel URL is not known yet. Wait for the
   health check to pass.
3. Deploy the frontend on Vercel with `VITE_API_BASE_URL` set to the Render URL.
4. Set `FRONTEND_ORIGIN` on Render to the real Vercel origin. Render restarts the
   service.
5. Run the smoke test (section 6).

---

## 6. Production smoke test

Use a new throwaway account, never a real user's.

```bash
curl -s https://<your-service>.onrender.com/api/health
```

Expected: `{"status":"ok","message":"Job Application Platform API is running"}`.

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://<your-service>.onrender.com/api/applications
```

Expected: `401`.

```bash
curl -sI -H "Origin: https://evil.example" https://<your-service>.onrender.com/api/health | grep -i access-control-allow-origin
```

Expected: no output (the origin is not allowed).

```bash
curl -sI -H "Origin: https://<your-project>.vercel.app" https://<your-service>.onrender.com/api/health | grep -iE "access-control-allow-origin|strict-transport|x-content-type"
```

Expected: your Vercel origin, plus the HSTS and nosniff headers.

In the browser, on the Vercel URL:

1. Register a test account. It should open the dashboard.
2. Reload the page; you should still be signed in. Open `/calendar` directly in a new
   tab; it should load, not show a Vercel 404.
3. Add an application with a deadline in 2 days and a follow-up for today. It should
   appear on the dashboard (Top priorities, Upcoming actions), in Priorities, in the
   Action Center ("Due today") and in the Calendar.
4. Edit it, reschedule the follow-up from the Action Center, then delete it.
5. In Settings, choose your time zone and reload. The choice should persist.
6. Log out, then try to open `/dashboard`. You should be redirected to the login page.
7. Open the browser's developer tools → Network. Requests should go to the Render URL
   over HTTPS. The page should have no console errors and no requests to `localhost`.
8. Delete the test data. The app has no account-deletion feature, so remove the test
   user and its applications in Atlas → Browse Collections.

---

## 7. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Render deploy fails: `Startup failed: JWT_SECRET must be at least 32 characters long.` | Missing or short secret | Set a 64+ character `JWT_SECRET`. |
| `Startup failed: FRONTEND_ORIGIN must be set in production` | `NODE_ENV=production` without `FRONTEND_ORIGIN` | Set it (exact origin). |
| `Startup failed: Invalid FRONTEND_ORIGIN entry …` | Trailing slash, path or `*` | Use `https://host` exactly. |
| `Startup failed: Failed to connect to MongoDB…` | Wrong URI or password, user lacks access, or Atlas network access blocks Render | Check the URI (URL-encode the password), the user's role, and Atlas Network Access. |
| `Startup failed: Invalid TRUST_PROXY …` | `true` or a non-integer | Use `1`. |
| Browser console: "blocked by CORS policy" | `FRONTEND_ORIGIN` doesn't exactly match the site's origin (`www.`, custom domain, preview URL) | Add the exact origin; comma-separate several. |
| Every request fails: "VITE_API_BASE_URL is not set" | Variable missing at build time | Set it in Vercel and redeploy. |
| Requests go to the wrong URL, or to `http://` | Old build or wrong variable | Fix `VITE_API_BASE_URL` (https, no trailing slash) and redeploy. |
| 404 when reloading `/priorities` | Rewrites not applied (wrong root directory) | Root Directory must be `frontend` so `vercel.json` is used. |
| "Can't reach the server" screen after a period of inactivity | Render free instance spun down; the first request takes up to about a minute | Press **Try again** (it also retries automatically when the tab regains focus), or use a paid instance. |
| Everyone gets `429 Too many attempts` at once | Proxy hops misconfigured: all clients share one IP | Check `TRUST_PROXY` (section 3). |
| Users are logged out after 1 hour | By design: tokens expire after 1 hour | Log in again. |

---

## 8. Rollback

- **Frontend (Vercel):** Deployments → choose the last good deployment → **Promote to
  Production** (Instant Rollback). This takes effect immediately and needs no rebuild.
- **Backend (Render):** Events/Deploys → pick the last good deploy → **Rollback**. Render
  redeploys that commit with the current environment variables.
- **Configuration mistakes:** revert the environment variable on Render (restart) or
  Vercel (redeploy).
- **Database:** this release has no schema migrations. Indexes are only ever added, so
  rolling the code back needs no database change. Before risky data operations, use
  Atlas backups (M10+) or `mongodump` of the production database.
- **Secret leak:** rotate `JWT_SECRET` on Render, which signs out every user (their
  tokens stop verifying). Rotate the Atlas database user's password and update
  `MONGODB_URI`.

---

## 9. What still needs you

- **[manual]** Creating the Atlas cluster, database user and network rule; the Render
  service; the Vercel project; and every secret value.
- **[manual]** Verifying `TRUST_PROXY=1` on Render (section 3).
- **[manual]** Removing smoke-test data from production.
- **[manual]** Optional: a custom domain. Add it to `FRONTEND_ORIGIN` as well.

---

## 10. Known limitations at release

None of these block deployment, but you should know about them:

- **Rate limits are kept in memory.** A restart, or Render running more than one
  instance, resets them or splits them. Use one instance, or add a shared store later.
- **No response compression.** A dense calendar month for a very large account can be
  2.8 MB uncompressed (about 93 KB with gzip). Typical accounts are far smaller.
- **Token in `sessionStorage`.** Any script on the page can read it, so an XSS bug
  could steal it. Logout does not revoke it on the server; it expires after 1 hour. A
  deleted account's token still verifies until expiry but can read nothing. See
  [architecture.md](architecture.md#6-security).
- **Accessibility.** axe-core reports one remaining finding,
  `label-content-name-mismatch` on calendar day buttons. Their accessible name starts
  with the full date and adds event counts and company names, while the visible text is
  only the day number and short previews. This was kept on purpose because the longer
  name is more useful to screen-reader users. No full WCAG conformance is claimed; there
  was no manual screen-reader test (VoiceOver/NVDA).
- **Browsers tested:** Chrome and Microsoft Edge (both Chromium). Firefox and Safari
  were not tested.
- **Render free tier cold starts** (see Troubleshooting).
