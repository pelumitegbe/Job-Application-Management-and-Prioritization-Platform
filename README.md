# JobTrack: Job Application Management and Prioritization Platform

A full-stack web application that helps job seekers track their applications, move them
through hiring stages, and decide **what to work on next**. A transparent, weighted
priority score and a date-aware Action Center and Calendar support that decision.

**Live application:** **https://job-track-platform.vercel.app**
(API: `https://job-application-management-and-prio.vercel.app`, which serves only the
`/api/*` routes)

**Status:** feature-complete and deployed (Milestone 7C, final release). An evidence
summary for the poster and presentation is in
[docs/evaluation-summary.md](docs/evaluation-summary.md).

## Contents

- [Problem and motivation](#problem-and-motivation)
- [Core features](#core-features)
- [Tech stack](#tech-stack)
- [System architecture](#system-architecture)
- [Priority scoring at a glance](#priority-scoring-at-a-glance)
- [Results at a glance](#results-at-a-glance) (tests, performance, production smoke test)
- [Known limitations](#known-limitations)
- [Future improvements](#future-improvements)
- [Documentation map](#documentation-map)
- Detailed reference:
  - [Project structure](#project-structure)
  - [Local setup](#prerequisites)
  - [Frontend](#frontend)
  - [Backend setup and environment variables](#backend-setup)
  - [Authentication API](#authentication-api)
  - [Job Applications API](#job-applications-api)
  - [Priority scoring](#priority-scoring)
  - [Automated tests](#automated-tests)

## Problem and motivation

An active job search can involve dozens of applications, each with its own deadline,
follow-up date, stage and level of interest. Spreadsheets and generic to-do lists
record this information but don't answer the question that matters each day: *which
application needs attention first?* Deadlines get missed, follow-ups are forgotten, and
promising opportunities get the same attention as weak ones.

This platform keeps all applications in one place and ranks them with an explainable
formula. Every score comes with a breakdown of why it is what it is. Overdue follow-ups,
things due today and upcoming deadlines are surfaced in an Action Center and a calendar.
"Today" is always computed in the user's own time zone.

## Core features

- **Accounts:** registration and login with bcrypt-hashed passwords and 1-hour JWT
  sessions. Every record is owned by and visible to one user only.
- **Application tracking:** create (one or up to 20 at once), list with pagination, view,
  edit and delete applications. Each has a company, position, status (Saved → Applied →
  Interviewing → Offer / Rejected), interest level, location, job URL, application date,
  deadline, follow-up date and notes.
- **Dashboard:** status statistics, the top five priorities, upcoming actions and the
  most recent applications.
- **Priorities:** every application ranked by `P = 0.40·D + 0.25·F + 0.20·S + 0.15·I`,
  with a per-factor breakdown, categories (Critical / High / Medium / Low / No action),
  category and status filters, and global ranks across pages.
- **Action Center:** overdue follow-ups, items due today, the coming 7 days and missed
  application deadlines. Follow-ups can be rescheduled or cleared in place.
- **Calendar:** a month grid of deadlines and follow-ups, with a day agenda, filters and
  full keyboard navigation.
- **Time zones:** "today" (and therefore every score and bucket) follows the user's
  chosen IANA time zone. Priorities, the Action Center and the Calendar refresh
  themselves at local midnight.
- **Accessibility and responsiveness:** keyboard-operable, screen-reader labelled, and
  checked with axe-core at widths from 320 to 1440 px.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | React 19, Vite 8, React Router 8, Tailwind CSS v4, shadcn/ui-style components, Lucide icons, Helvetica Neue system font stack |
| Backend | Node.js 22, Express 5, Helmet, express-rate-limit, jsonwebtoken, bcryptjs, Morgan |
| Database | MongoDB Atlas (M0, AWS us-east-1) via Mongoose 9 |
| Testing | Node's built-in test runner (backend), Vitest + React Testing Library (frontend), ESLint |
| Hosting | Vercel (two projects: static frontend, Express as a Vercel Function) |
| Language | JavaScript |

## System architecture

```
 Browser (React SPA)
    │  HTTPS
    ├──► Vercel project "frontend"  ─ static build of frontend/ (SPA rewrites, security headers)
    │
    └──► Vercel project "backend"   ─ Express 5 app (backend/index.js) as one Vercel Function, region iad1
              │  Authorization: Bearer <JWT>; CORS allows only the production frontend origin
              │  routes → validators → controllers → services (owner-scoped queries)
              │
              └──TLS──► MongoDB Atlas M0 (us-east-1), database job_application_platform_prod
```

- **Frontend:** pages are lazy-loaded. Hooks call a small API client (`fetch` +
  `AbortSignal`). `AuthContext` holds the session (JWT in `sessionStorage`) and the
  "server unreachable" state.
- **Backend:** a layered Express app. Requests pass through Helmet, CORS, a JSON body
  limit and auth rate limits, then validators, controllers and services. Every
  application query is scoped to the authenticated user.
- **Server-side aggregation:** statistics, priority ranking, action classification and
  calendar ranges are computed by the API over the user's full dataset. The browser
  receives one small page per view.
- **Serverless lifecycle:** each function instance connects to MongoDB once, on its first
  `/api` request (pool of 10), and builds indexes once. Concurrent cold requests share
  that attempt; a failure returns a safe `503` and is retried. Local development and the
  documented Render alternative use the conventional `src/server.js` instead.
- Details: [docs/architecture.md](docs/architecture.md) and
  [docs/deployment.md](docs/deployment.md).

## Priority scoring at a glance

```text
P = 0.40·D + 0.25·F + 0.20·S + 0.15·I        (each factor 0–100, P rounded to a whole number)
```

| Factor | Meaning | Values |
| --- | --- | --- |
| D (0.40) | Deadline urgency, only while the application is **Saved** | today 100 · 1–2 days 90 · 3–7 days 70 · 8–14 days 40 · 15–30 days 20 · later 10 · none or passed 0 |
| F (0.25) | Follow-up urgency | overdue or today 100 · 1–2 days 85 · 3–7 days 60 · 8–14 days 30 · later 10 · none 0 |
| S (0.20) | Stage | Saved 40 · Applied 60 · Interviewing 90 · Offer 100 · Rejected 0 |
| I (0.15) | Interest | level × 20 (1–5 → 20–100) |

Categories: **Critical** ≥ 75, **High** ≥ 50, **Medium** ≥ 25, **Low** ≥ 1, **No action**
= 0. Rejected applications always score 0. Ties are broken by the earliest next action
date, then by id.

Example: a Saved application with a deadline in 2 days, a follow-up in 7 days and
interest 4 scores 0.40·90 + 0.25·60 + 0.20·40 + 0.15·80 = 36 + 15 + 8 + 12 = **71
(High)**. Full rules, edge cases and the API are in [Priority scoring](#priority-scoring);
more worked examples are in [docs/evaluation-summary.md](docs/evaluation-summary.md).

## Results at a glance

### Automated tests (final release run, Milestone 7C.3)

| Suite | Result |
| --- | --- |
| Backend unit and HTTP tests (`backend/`, `npm test`) | **367 / 367 passed** (362 application tests + 5 demonstration-dataset tests) |
| Frontend tests (`frontend/`, `npm test`) | **240 / 240 passed** (12 files) |
| Backend integration tests against a real MongoDB `_test` database (`npm run test:integration`) | **25 / 25 passed** |
| **Total** | **632 passed, 0 failed** |

- **Before deployment (Milestone 7B.1 code, the version that was deployed):** 627 tests
  passed (362 backend, 240 frontend, 25 integration).
- **Added in Milestone 7C:** 5 tests in `backend/test/presentationDataset.test.js`. They
  cover only the demonstration dataset and the safety checks of its seeding script. No
  application, scoring or API code changed after deployment.

ESLint is clean in both packages. `npm audit` reports 0 vulnerabilities in both. The
production build succeeds without the 500 kB chunk warning.

### Controlled performance benchmark (local API, remote Atlas, Milestone 7A.2)

This is the median wall time for everything a page loads, with seeded test accounts, on
the development machine. It is **not** a measurement of the deployed application. See
[docs/performance/](docs/performance/README.md) for the methodology.

| Page (10,000-application account) | Before 7A.2 | After 7A.2 |
| --- | --- | --- |
| Dashboard | 22 requests · 1,814 KiB · 15.2 s | 5 requests · 35.5 KiB · 0.45 s |
| Priorities | 10 requests · 1,323 KiB · 8.6 s | 1 request · 13.7 KiB · 0.33 s |
| Action Center | 10 requests · 1,323 KiB · 8.1 s | 1 request · 103.9 KiB · 0.22 s |
| Calendar (one month) | 10 requests · 1,323 KiB · 9.5 s | 1 request · 2,748 KiB · 0.25 s |

The old code stopped at 1,000 applications. For large accounts, "before" processed only
the first 1,000 records, so the two sides did not do identical work. The table shows
**measured** times, not speed-ups on equivalent workloads. Before was slower **and**
incomplete. The only like-for-like comparison is the 150-application account, where
pages loaded 1.8–2.5× faster. An independent rerun (7 runs) agreed on request and byte counts;
its "before" times were 20–45% lower because of network variance.

### Production smoke test (Milestone 7B.5, deployed application)

| Check | Result |
| --- | --- |
| Deployment: HTTPS redirects, health endpoint, CORS allow-list (unapproved origins rejected), security headers, SPA deep links and reloads, API target in the bundle, no `localhost` requests, no secrets in the bundle | All passed |
| Authentication and authorization (two disposable accounts) | **30 / 30 achieved the intended security outcome.** 24 returned the expected status from the application. The 6 requests carrying an unsigned (`alg: none`) JWT were rejected by Vercel's firewall (`403`) before reaching the API, which itself returns `401` for such tokens. |
| Cross-user isolation (read, update, delete, list, stats, priorities) | Verified: `404` for another user's records; no data leaked into aggregates |
| API workflow checks (CRUD, pagination, stats, scoring, filters, Action Center, rescheduling, calendar, time zones) | **50 / 50 passed** |
| Browser checks in headless Chrome against the production frontend (pages, reloads, breakdown panel, filters, calendar navigation, bulk add, logged-out redirect, console) | **15 / 15 passed** |
| Manual registration and login by the project owner | Successful |
| Vercel runtime logs (manual inspection) | No errors observed |
| Cleanup | All smoke-test applications deleted through the API; both disposable accounts removed in Atlas |

**Production demonstration data (Milestone 7C).** The 30-application presentation
dataset was populated in production through the public API with the seeding script (see
[Presentation demo data](#presentation-demo-data-via-the-api-local-or-production)), and the
project owner verified the result manually in the deployed application.

**Production latency observations** (separate from the controlled benchmark): sampled
authenticated data endpoints (stats, priorities, actions, calendar, list) took
approximately **160–280 ms** end to end from the tester's machine, including the TLS
handshake. These are a small number of samples from one location. The first request was
not shown to be a cold start, and cold-start latency was not measured.

## Known limitations

- **Rate limits are kept in memory per serverless instance.** Each instance counts
  separately, so the login limit is weaker than on a single server.
- **Token storage:** the JWT lives in `sessionStorage`. Any script on the page can read
  it (an XSS risk). Logout doesn't revoke it on the server; it expires after 1 hour.
- **Atlas network access is open to `0.0.0.0/0`** (Vercel has no fixed outbound IPs on
  Hobby), so database protection rests on credentials and least-privilege users.
- **Response size:** Vercel caps responses at 4.5 MB. The API doesn't compress
  responses; the largest benchmark response was 2.8 MB.
- **Scoring cost:** priorities are recomputed per request in O(n log n), because they
  depend on "today". This is fine at personal scale (about 0.3 s at 10,000 applications
  locally).
- **Fixed weights and thresholds:** they aren't configurable or learned per user.
- **Accessibility:** one axe-core finding remains (`label-content-name-mismatch` on
  calendar day buttons, kept on purpose). No full WCAG conformance is claimed, and there
  was no screen-reader user testing.
- **Browsers:** tested in Chrome and Edge (Chromium) only; Firefox and Safari were not
  tested.
- **Not implemented:** account deletion, notifications or email reminders, and external
  calendar sync.

## Future improvements

- A shared rate-limit store, and HttpOnly-cookie sessions with CSRF protection and token
  revocation.
- Response compression and a compact calendar payload.
- Account deletion and data export.
- Email or push reminders for follow-ups and deadlines, and iCal / Google Calendar
  export.
- Search, sorting and status filters on the Applications list.
- User-adjustable weights, and evaluating the scoring with real users.
- Cross-browser (Firefox, Safari) and screen-reader testing.
- A separate Atlas project for production, and paid-tier backups.

## Documentation map

| Document | Contents |
| --- | --- |
| [docs/evaluation-summary.md](docs/evaluation-summary.md) | Consolidated, verified evidence for the poster and presentation |
| [docs/architecture.md](docs/architecture.md) | Data flow, indexes, security controls, serverless design, measurements |
| [docs/deployment.md](docs/deployment.md) | The production configuration (two Vercel projects + Atlas), smoke test, troubleshooting, rollback; Render as an alternative backend host |
| [docs/performance/](docs/performance/README.md) | Benchmark methodology, raw results and scripts |

**Quick start:** see [Running the app locally](#running-the-app-locally).

## Project structure

```text
job-application-platform/
├── backend/
│   ├── src/
│   │   ├── config/
│   │   │   ├── auth.js         # JWT secret validation, token lifetime, bcrypt work factor
│   │   │   ├── database.js     # MongoDB connection (Mongoose)
│   │   │   ├── env.js          # Loads and validates environment variables
│   │   │   └── security.js     # CORS origins, trust proxy, rate limits, body limit
│   │   ├── controllers/        # HTTP request/response handling (health, auth, applications)
│   │   ├── middleware/         # authenticate (JWT), rateLimiters, requestLogger (Morgan), 404 and error handling
│   │   ├── models/             # Mongoose models (User, JobApplication)
│   │   ├── routes/             # Express routers (/api/health, /api/auth, /api/applications)
│   │   ├── services/           # Business logic and database access (auth, token, application, priorityScoring, actionRules)
│   │   ├── utils/              # createHttpError helper, log redaction helpers, timezone.js (IANA validation, local calendar date)
│   │   ├── validators/         # Request validation (auth, applications)
│   │   ├── app.js              # Express app configuration (no network I/O)
│   │   ├── serverless.js       # Vercel adapter: one-time DB/index initialization per instance
│   │   └── server.js           # Startup (local dev, Render): load config, connect DB, start HTTP server
│   ├── scripts/
│   │   ├── demoData.js             # Development demo data (direct DB): inspect / seed / verify / remove
│   │   ├── seedPresentationDemo.js # Presentation dataset via the HTTP API (local or production)
│   │   └── presentation/dataset.js # The 30 synthetic presentation applications
│   ├── test/                   # Node built-in tests (no database required)
│   │   └── integration/        # Optional tests against a real test database
│   ├── index.js                # Vercel entry point (exports the serverless handler)
│   ├── .env.example
│   ├── .gitignore
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── applications/   # StatusBadge, InterestLevel, ApplicationList, Pagination, ApplicationFormDialog (add/edit), ApplicationDetailsSheet, DeleteApplicationDialog, BulkApplicationRow
│   │   │   ├── actions/        # Action Center: ActionSummary, ActionSection, ActionCard, ActionIndicators, Reschedule/ClearFollowUpDialog
│   │   │   ├── calendar/       # MonthGrid, DayAgenda, eventStyles.js
│   │   │   ├── priorities/     # PriorityList, PrioritySummary, PriorityFilters, PriorityIndicators, PriorityBreakdownSheet
│   │   │   ├── settings/       # TimezoneSettings, TimezoneSuggestion
│   │   │   ├── dashboard/      # StatsOverview, TopPriorities, UpcomingActions, RecentApplications
│   │   │   ├── ui/             # shadcn/ui-style primitives: button, input, textarea, native-select, label, badge, alert, dialog, sheet
│   │   │   ├── common/         # App components built on ui/: Button (loading), FormField, TextField, PasswordField, Alert, EmptyState, PageHeader, SectionHeader, StatBand, CompanyMonogram, Spinner, FullPageLoader, Logo (with BrandMark)
│   │   │   ├── layout/         # AuthLayout, AppLayout (sidebar + header), SidebarNav, navigation.js
│   │   │   └── routing/        # ProtectedRoute, GuestRoute, RouteFallback, SessionUnavailable
│   │   ├── constants/applications.js # Statuses, field limits, page size, status badge colours (mirror the backend)
│   │   ├── context/
│   │   │   ├── AuthContext.jsx # Current user, session status, login/logout, expiry timer
│   │   │   └── ToastContext.jsx # Success/error toast notifications
│   │   ├── hooks/              # useAuth, useFormSubmission, useApplications, useApplicationStats, usePriorities, usePriorityAutoRefresh, useActionCenter, useCalendarEvents
│   │   ├── pages/              # Login, Register, Dashboard, Applications, BulkAddApplications, Priorities, ActionCenter, Calendar, Settings, NotFound
│   │   ├── services/
│   │   │   ├── api.js          # Central fetch client (base URL, JSON, Bearer token, errors)
│   │   │   ├── authService.js  # register / login / me API calls
│   │   │   ├── applicationService.js # list / get / create / update / delete, statistics, priorities, actions, calendar events
│   │   │   ├── applicationEvents.js # "applications changed" signal so derived views refresh
│   │   │   └── tokenStorage.js # sessionStorage for the JWT and its expiry
│   │   ├── lib/                # utils.js (cn helper), useReturnFocus.js (dialog focus return)
│   │   ├── assets/             # jobtrack-dashboard-preview.webp (login/register product preview)
│   │   ├── styles/global.css   # Tailwind import, design tokens, base styles
│   │   ├── utils/              # validation.js (auth forms), applicationForm.js (add/edit form), bulkApplications.js, applicationStats.js, priorityInsights.js, actions.js, calendar.js, timezone.js, formatters.js
│   │   ├── test/               # Vitest + React Testing Library tests
│   │   ├── brand.js            # App names (JobTrack, full title) and tagline
│   │   ├── config.js           # Re-exports the names; VITE_API_BASE_URL lookup
│   │   ├── App.jsx             # Routes
│   │   └── main.jsx            # Entry point (router + auth provider)
│   ├── .env.example
│   ├── components.json         # shadcn/ui configuration (JavaScript, zinc, Lucide)
│   ├── jsconfig.json           # "@/..." import alias for editors
│   ├── index.html              # Page shell; title and metadata filled from src/brand.js
│   ├── public/favicon.svg      # The JobTrack logo mark
│   ├── vercel.json             # Vercel frontend project: build, SPA rewrites, security headers
│   ├── package.json
│   └── vite.config.js          # Dev server on port 5173, page title from brand.js, test configuration
├── .gitignore                  # Repository-wide credential and generated-file exclusions
└── README.md
```

## Prerequisites

- **Node.js 22** (both `package.json` files pin `"engines": { "node": "22.x" }` so that
  Vercel builds with Node 22). Other recent versions work locally, but `npm install`
  prints an `EBADENGINE` warning.
- **npm**
- **A MongoDB database**, either:
  - a local MongoDB server (e.g. installed with Homebrew: `brew tap mongodb/brew && brew install mongodb-community && brew services start mongodb-community`), or
  - a free MongoDB Atlas cluster (https://www.mongodb.com/atlas)

## Running the app locally

The frontend and backend are **separate applications** during development. Run each
in its own terminal.

| App      | Folder      | URL                     | Start command  |
| -------- | ----------- | ----------------------- | -------------- |
| Backend  | `backend/`  | `http://localhost:5001` | `npm run dev`  |
| Frontend | `frontend/` | `http://localhost:5173` | `npm run dev`  |

**One-time setup:**

```bash
cd backend && npm install
```

```bash
cd frontend && npm install && ([ -f .env ] || cp .env.example .env)
```

Then follow [Backend setup](#backend-setup) to configure `backend/.env`.

**Terminal 1 (backend):**

```bash
cd backend && npm run dev
```

**Terminal 2 (frontend):**

```bash
cd frontend && npm run dev
```

Open **http://localhost:5173**. The frontend calls the backend at the URL in
`frontend/.env`. The backend only accepts browser requests from `FRONTEND_ORIGIN`,
which defaults to `http://localhost:5173`. That's why the Vite dev server is pinned to
port 5173 with `strictPort`: if the port is taken, Vite fails instead of moving to a
port the backend would reject.

## Frontend

### UI and design system

This section describes the current interface. Earlier milestones (4A.2–5A.1) used a
purple-to-blue gradient design with illustrations. Milestone 7A.1 replaced it with the
design below, and the final release added the JobTrack name, logo favicon and typography.

**Branding:**
- **Names:** the short name **JobTrack** appears in compact spaces: the logo in the sidebar,
  the mobile menu and the login/registration header. The full title, **JobTrack: Job
  Application Management and Prioritization Platform**, is the browser page title and
  introduces the login and registration screens.
- **One source:** both names and the tagline are defined once in `src/brand.js`.
  `src/config.js` re-exports them for components, and `vite.config.js` fills them into
  `index.html` (title and `application-name` metadata) at build time.
- **Logo:** a jade tile with three rising "priority" bars and a check
  (`BrandMark` in `src/components/common/Logo.jsx`). The same mark is the favicon,
  `public/favicon.svg`.

**Visual direction:** a white editorial canvas with ink-coloured text, thin hairline
rules, and jade `#0e7c66` as the only brand accent. Other colours appear only where they
carry meaning: red, amber, orange, blue, teal and green mark urgency, priority category, event
type and application status.

| Role | Colour |
| ---- | ------ |
| Brand | Jade `#0e7c66` (hover `#0b6754`); soft tint `#e2f3ee` |
| Text | Ink `#15181e`, muted `#4a515e`, faint `#697080` |
| Surfaces | Canvas `#ffffff`, sidebar rail `#f7f7f8`, inset areas `#f8f8f9` |
| Lines | Hairlines `#e9ebee` / `#d9dce2`; form-field borders `#8c929c` |

**Typography:** `"Helvetica Neue", Helvetica, Arial, sans-serif` for all text, with no web
font download. Dates and figures use the system monospace, with tabular numbers.

**Styling:**
- Tailwind CSS v4 through `@tailwindcss/vite`, with no `tailwind.config.js`.
- Tokens are CSS variables in `src/styles/global.css`, mapped with `@theme inline`.
- Custom utilities are defined with `@utility`: `bg-jade-gradient` (the logo mark only),
  `eyebrow` (small uppercase labels) and `figure` (tabular figures).

**Components** follow the [shadcn/ui](https://ui.shadcn.com) pattern:
- Their source lives in `src/components/ui/`, using `cva` variants and `cn()`.
- `components.json` is set up for JavaScript.
- Radix Dialog powers the dialogs, the detail and breakdown sheets, and the mobile
  navigation drawer.
- Icons are `lucide-react`. Companies are shown as initials (`CompanyMonogram`). Apart from
  the favicon, the only image is the dashboard screenshot on the login and registration pages.

**Layout:**
- **Login and register** both render through `AuthLayout`.
  - Desktop: the form on the left; on the right, the full project title, a short
    description and a screenshot of the dashboard (`src/assets/jobtrack-dashboard-preview.webp`).
    The screenshot was captured from the real app in an isolated test database, using
    the synthetic presentation dataset; its alternative text says it shows sample data.
  - Below 1024px: the logo and the full project title above the form. The screenshot is
    not shown and not downloaded.
- **Signed-in pages** share `AppLayout`:
  - a light-gray sidebar with **Workspace** (Dashboard, Applications), **Plan**
    (Priorities, Action Center, Calendar) and **Account** (Settings) groups. Below
    1024px it becomes a slide-over drawer.
  - a top bar with the page title, the user's initials and name, and **Log out**.
- **Dashboard**, top to bottom: the time-zone suggestion (when it applies), the date
  and a welcome line summarising overdue, due-today and this-week actions, **Add
  application** and **View applications**, four figures (total, in progress, interviews,
  offers), **Top priorities**, **Upcoming actions**, **Recent applications**, and the
  account details.

**Accessibility:**
- **Focus:** every control has a visible 3px jade focus ring, and there's a "Skip to
  content" link.
- **Fields:** each has a `<label>`, and errors are linked with `aria-describedby` and
  `aria-invalid`.
- **Announcements:** alerts use `role="alert"` or `role="status"`.
- **Contrast (WCAG AA, on white):** ink 17:1, muted 7.4:1, faint 5.0:1 (4.6:1 on the
  sidebar), jade text 5.3:1, white on jade 5.3:1, form-field borders 3.1:1.
- **Touch targets:** buttons and fields are at least 40px tall.
- **Reduced motion:** `prefers-reduced-motion` turns animations and transitions off.

### Environment variables

| Variable            | Required | Example                 | Description |
| ------------------- | -------- | ----------------------- | ----------- |
| `VITE_API_BASE_URL` | Yes      | `http://localhost:5001` | Backend base URL, with no trailing slash |

Put it in `frontend/.env`, which is git-ignored; copy it from `frontend/.env.example`.
Only `VITE_`-prefixed variables reach the browser, and they are **built into the
JavaScript bundle**, so never put secrets there. A variable set in your shell overrides
`.env`, e.g. `VITE_API_BASE_URL=http://localhost:5098 npm run dev`.

### Scripts (run in `frontend/`)

| Command              | What it does |
| -------------------- | ------------ |
| `npm run dev`        | Starts the Vite dev server on http://localhost:5173 with hot reload |
| `npm test`           | Runs the test suite once (Vitest + React Testing Library, in jsdom) |
| `npm run test:watch` | Re-runs tests as you edit files |
| `npm run build`      | Builds the production bundle into `frontend/dist/` |
| `npm run lint`       | Runs ESLint (`eslint.config.js`); `npm run lint` in `backend/` lints the API |
| `npm run preview`    | Serves the built `dist/` on http://localhost:5173, to check a build |

`VITE_API_BASE_URL` is read when you run `npm run build`. Set it to the production API
URL before building for deployment. See [docs/deployment.md](docs/deployment.md) for the
full deployment guide (two Vercel projects plus MongoDB Atlas, with Render as a backend
fallback).

### Routes

| Path         | Who can see it | Behaviour |
| ------------ | -------------- | --------- |
| `/`          | Everyone       | Redirects to `/dashboard` if logged in, otherwise `/login` |
| `/login`     | Logged-out users | Logged-in users are redirected to the dashboard |
| `/register`  | Logged-out users | Same as `/login` |
| `/dashboard` | Logged-in users | Logged-out users are redirected to `/login`; after logging in they return here |
| `/applications` | Logged-in users | The user's job applications; `?page=N` selects the page |
| `/applications/bulk` | Logged-in users | Add several applications at once |
| `/priorities` | Logged-in users | Ranked applications; `?category=`, `?status=`, `?rejected=1` and `?page=N` keep the filters and page |
| `/actions` | Logged-in users | Action Center: overdue follow-ups, due today, the next 7 days, expired deadlines |
| `/calendar` | Logged-in users | Monthly calendar of application deadlines and follow-ups |
| `/settings` | Logged-in users | Time zone preference |
| anything else | Everyone      | "Page not found" |

While a stored session is being checked, protected and guest routes show
"Checking your session…" instead of redirecting too early. Refreshing the page on
`/dashboard` keeps you there as long as the session is still valid.

### Applications page (`/applications`)

**Listing:**
- Fetches `GET /api/applications?page=N&limit=10` through the shared API client, so
  the Bearer token is added automatically.
- Shows each application's position, company, status, location, application date,
  deadline and interest level, plus a link to the job posting when one is saved.
- Missing values show as "—".
- Dates come back from the API as midnight UTC (the backend stores `YYYY-MM-DD` that
  way), so they're formatted in UTC to show the same calendar day the user entered.
- **Status badges** always show the status as text; colour is never the only cue:

  | Status | Colour |
  | ------ | ------ |
  | Saved | gray |
  | Applied | blue |
  | Interviewing | teal |
  | Offer | green |
  | Rejected | red |

**Responsive layout:**
- From 768px up, a table (`ApplicationList`). The Location column appears from
  1024px.
- Below 768px, a stack of cards with no horizontal scrolling.
- Both are rendered and CSS hides the one that doesn't fit. `display: none` also
  hides it from screen readers.

**Pagination** is driven entirely by the backend's `pagination` metadata
(`page, limit, total, totalPages, hasNextPage, hasPrevPage`):
- The page lives in the URL (`?page=2`), so refresh and the browser's back button
  work. An invalid value means page 1.
- Previous and Next are disabled using `hasPrevPage`/`hasNextPage`. The footer shows
  "Showing 11–20 of 23" and "Page 2 of 3".
- Only the requested page is fetched; the client never downloads everything to
  paginate locally.
- While the next page loads, the current rows stay visible but dimmed.
- A page past the end (e.g. `?page=99`) jumps to the last page.

**States:**
- **Loading:** skeleton rows announced as "Loading applications…".
- **Empty:** a short empty-state message with an **Add application** button.
- **Error:** a readable message with **Try again**. It distinguishes network
  failures, server errors, unexpected response shapes and backend validation
  messages.
- **401:** ends the session, as on every other page (back to `/login` with "Your
  session is no longer valid").

### Adding an application

**Add application** opens a modal (`ApplicationFormDialog`, built on Radix Dialog).
The same dialog is used on the Applications page and from the dashboard's welcome
banner.
- **Accessibility:** focus moves into the dialog and is trapped there; Escape,
  Cancel or × close it without saving; focus then returns to the button. On phones
  it becomes a bottom sheet with Save and Cancel fixed at the bottom.
- **Fields** use the backend's exact names and rules:

  | Field | Control | Rule |
  | ----- | ------- | ---- |
  | `company` * | text | required, ≤ 150 |
  | `position` * | text | required, ≤ 150 |
  | `status` | select | Saved (default), Applied, Interviewing, Offer, Rejected |
  | `location` | text | optional, ≤ 200 |
  | `jobUrl` | url | optional, must start with `http://` or `https://` |
  | `applicationDate`, `deadline`, `followUpDate` | date picker | optional, sent as `YYYY-MM-DD` |
  | `interestLevel` | 1–5 segmented radio group | default 3 |
  | `notes` | textarea | optional, ≤ 5000 |

  Required fields have a red asterisk and the `required` attribute.
- **Client-side validation** runs before any request. It checks required fields,
  lengths, URL format and dates, shows messages under each field (linked with
  `aria-describedby`) and focuses the first invalid field.
- **What's sent:** trimmed values. Empty optional fields are left out of the request
  body entirely.
- **Server-side validation is still authoritative.** The backend's field-level
  `errors` are shown beside the matching inputs, with field names replaced by their
  labels, e.g. "Job posting URL must be a valid http or https URL.". Errors for
  fields the form doesn't show, and other API errors, appear in the form's alert.
- **While saving:** the button shows "Saving…", and the form, Cancel and the close
  button are disabled, so double clicks or Enter can't create duplicates.
- **On success (`201`):**
  - a toast says "Application added";
  - the dialog closes;
  - the list refreshes and goes back to page 1, where the new application appears
    first, since the backend lists newest first.
  - From the dashboard, the toast also offers a **View applications** link.
- **Network failures** keep the form open with the values intact. **401** ends the
  session.

### Adding multiple applications

**Add multiple**, next to **Add application** on the Applications page, opens a dedicated
page, `/applications/bulk`. A page was chosen over a dialog because it handles 10–20
entries better on phones, has its own URL, and returning to the list refreshes it.

**Entry:**
- It starts with **three empty, numbered cards** ("Application 1", 2, 3…).
  - **Add another** adds a card, up to **20**, and focuses its Company field.
  - The trash icon removes a card. The rest renumber, and at least one card always
    remains.
  - **Remove empty rows** clears any cards you haven't typed in.
- **Each card has every create field,** with the backend's names and rules:
  - Company \* and Position \* (required);
  - Status (default Saved) and Interest level (1–5, default 3), as selects;
  - Location, Job posting URL and Notes;
  - Application date, Deadline and Follow-up date, as date pickers.
- **Layout:** one column on phones, two on tablets, four on desktop. The Create/Cancel
  bar stays pinned to the bottom. White cards on the neutral background, with the
  jade primary button.

**Validation:**
- Every unsent card is checked with **the same rules as the single form**
  (`validateApplicationForm`): required fields, lengths, URL format and real
  calendar dates.
- **Errors** appear beside the affected field in the affected card, and focus moves
  to the first one.
- **If any card is invalid, nothing is sent.** Empty cards count as invalid; they're
  never silently skipped. Remove them or fill them in.

**Submission and retry:**
- **One request at a time:** each card goes to the existing
  `POST /api/applications`, sequentially, never in parallel. No new backend endpoint
  was added.
- **Progress** is announced ("Creating 2 of 5 applications…"), and the cards and
  buttons are locked while it runs, so nothing can be submitted twice.
- **Created cards** turn green, collapse to a "Created" summary, and are **never sent
  again**.
- **Failed cards** (backend validation errors or a network failure) are marked "Not
  created". They keep their values, show backend field errors beside the fields and
  any other message on the card, and the batch carries on with the remaining cards.
- **The summary** reads either "All N applications created" or "X created, Y not
  created". The button becomes **Retry N applications**, which sends only the cards
  that haven't been created.
- **A 401** stops the batch immediately: unsent cards aren't sent, and the session ends
  as everywhere else.
- **On success,** a toast offers **View applications**. When everything is created,
  the page offers **View applications** or **Start a new batch**. The Applications page
  refetches when you return, so the new entries appear.

### Viewing application details

Click a position in the list, or **Details** on a phone card, to open a side sheet.
The sheet is full width on phones.
- **Fresh data:** it loads the application with `GET /api/applications/:id`.
- **What it shows:**
  - company, position and status;
  - location and a job posting link (opens in a new tab);
  - application date, deadline and follow-up date;
  - interest level;
  - notes, with line breaks kept;
  - created and last-updated timestamps, in local time.

  Missing optional fields read "Not set".
- **Actions:** **Edit** and **Delete**.
- **If it no longer exists** (404, e.g. deleted in another tab), the sheet says so, a
  toast appears and the list refreshes.
- **Accessibility:** it's a Radix dialog with a focus trap and Escape to close, and
  focus returns to the button that opened it.

### Editing applications

Open **Edit** from a row's pencil icon, a phone card or the details sheet. It reuses
the add form (`ApplicationFormDialog` in edit mode):
- **Fresh data:** it loads the latest version with `GET /:id` first, so it never edits
  stale data. If the application was deleted elsewhere, it shows "Application not
  found".
- **Every supported field can be edited,** including **status**: Saved, Applied,
  Interviewing, Offer or Rejected (the exact backend enum; badge colours unchanged).
  Ownership and ID fields are never sent.
- **Validation** is the same as for adding, plus the backend's field-level errors
  beside each input.
- **Clearing a field:** emptying an optional field (location, job URL, any date,
  notes) sends `null`, which the backend removes with `$unset`. Company, position,
  status and interest level can't be cleared.
- **Only changed fields are sent** in the `PATCH /api/applications/:id` body. If
  nothing changed, no request is made and the form says so.
- **While saving,** "Saving…" shows and Cancel and close are disabled.
- **On success:** a "Changes saved" toast, then the current page reloads, so you stay
  on the page you were on.
- **Concurrent edits:** the backend has no version check, so the last save wins.
  Sending only the changed fields keeps an edit from overwriting other fields changed
  elsewhere.

### Deleting applications

**Delete** (trash icon, phone card button, or the details sheet) opens an accessible
confirmation dialog (`role="alertdialog"`, not `window.confirm()`):
- **It names the application** ("Frontend Engineer at Northwind Labs will be
  permanently deleted. This can't be undone.").
- **Safe defaults:** focus starts on **Cancel**, and Escape cancels.
- **While the request runs,** both buttons are disabled and the dialog can't be
  dismissed.
- **`204 No Content`** is handled without trying to parse a body. A "Application
  deleted" toast appears and the list refreshes.
- **Last item on a page:** deleting the only item on a page after the first moves to
  the previous page. Deleting the very last application shows the empty state.
- **Errors:**
  - **404** (already deleted elsewhere): a toast, then a refresh;
  - **401**: ends the session;
  - **network failure**: an error inside the dialog, which stays open for a retry.

### Dashboard statistics

The four statistic cards are counted **by the server** over all of the signed-in
user's applications (`GET /api/applications/stats`, Milestone 7A.2):

| Statistic | Definition (backend status enum) |
| --------- | -------------------------------- |
| Total applications | Every application. |
| In progress | **Applied + Interviewing**: submitted and still awaiting an outcome. Saved (not yet applied) and Offer/Rejected (outcomes) are excluded. |
| Interviews | **Interviewing** |
| Offers | **Offer** |

The definitions appear under each value on the dashboard (`src/utils/applicationStats.js`)
and are applied by `getApplicationStats` in `backend/src/services/applicationService.js`.

- **Requests:** one aggregate request plus one 3-item page
  (`GET /api/applications?page=1&limit=3`) for "Recent applications". The number of
  applications doesn't change the request count or the response size.
- **States:**
  - loading placeholders;
  - an error with **Try again**, and no numbers are shown;
  - an empty state with **Add your first application**;
  - **401** ends the session.
- **Refreshing:** statistics reload when the dashboard opens and after any application
  is created, edited or deleted (`services/applicationEvents.js`). Only the newest
  request may update the cards.

### Priorities page (`/priorities`)

The page shows the ranking from `GET /api/applications/priorities`. **The frontend
never recalculates a score:** every number, category, factor and explanation comes from
the API's `priority` object. The frontend only chooses labels, colours and which
explanation to show first (`src/utils/priorityInsights.js`).

**Loading the ranking (server-side, Milestone 7A.2).** Each view is one request:
`GET /api/applications/priorities?page=N&limit=10[&category][&status][&includeRejected=true]`.
The server scores and ranks **every** application first, then applies the filters and
cuts the page, so:
- each item's **rank** is its position in the full ranking, even when filters or paging
  hide other items (filtering to "Low" can show ranks #684–#693);
- `pagination` describes the filtered list, and `summary` (the cards below) describes the
  whole account;
- `hasApplications` tells an empty account apart from a filter that matches nothing.

There is no client-side cap: an account with 1,200 applications can page to rank #1,200.

**Summary cards** come from the server's `summary` and count over the whole ranking, never just the visible page:

| Card | Counts |
| ---- | ------ |
| Actionable | Applications that are not rejected |
| High priority | Category High or Critical |
| Overdue follow-ups | `factors.followUp.overdue` is true (not rejected) |
| Upcoming deadlines | Status Saved, the deadline applies and hasn't passed, and it is 0–7 calendar days away |

The cards don't change when you filter; they describe the whole account.

**Ranked list.** Each card shows:
- the rank, position and company;
- the status badge and the interest level (five pips);
- the next action date;
- the score as **"84/100" plus a bar**. The number is always printed, so the score
  reads the same without colour. Screen readers hear "Priority score 84 out of 100";
- the category badge;
- warning badges;
- the **most relevant explanation**. For a rejected application, this is the rejection
  message. Otherwise it is the time-based factor (deadline or follow-up) with the
  largest weighted contribution. If neither applies, it is an expired Saved deadline,
  and failing that, the stage.

A coloured left edge repeats the category. On phones the score bar moves below the
details; from 768px it gets its own column.

**Categories** are always shown by name. Colour only reinforces them:

| Category | Score | Colour |
| -------- | ----- | ------ |
| Critical | 75–100 | Red |
| High | 50–74 | Orange |
| Medium | 25–49 | Blue |
| Low | 1–24 | Gray |
| No action | 0 | Muted gray |

**Warnings** come from the backend's factor details, separately from the category.
For example, an overdue follow-up is still flagged in red on a Medium item. There are
five warnings:
- **Follow-up overdue by N days** (red);
- **Follow-up due today** (amber);
- **Deadline today** (red);
- **Deadline in N days** (amber, up to 7 days);
- **Deadline passed** (gray, for an expired Saved deadline).

Rejected applications show no warnings.

**Explainable breakdown.** Selecting a card (it is one large button) opens a side
sheet with:
- the overall score and category, and the next action date;
- the formula `P = 0.40D + 0.25F + 0.20S + 0.15I`;
- a table with each factor's **score out of 100**, **weight** and **weighted
  contribution in points**, plus the total (`rawScore`);
- every explanation the backend returned, and the reference date it used;
- for rejected applications, the override ("Rejected applications always score 0"),
  with the total labelled "before override";
- **Open application details**, which opens the existing details sheet. From there,
  Edit and Delete reuse the existing dialogs, and the ranking reloads after any change.

**Filters** (applied by the server to the full ranking, ordered by priority):
- **Category:** All, Critical, High, Medium, Low or No action.
- **Status:** All or any status. "Rejected" is only offered when rejected
  applications are included.
- **Include rejected:** off by default. Rejected applications always rank last at
  score 0. Unticking it also clears a "Rejected" status filter.
- **Reset filters** appears when any filter is set.

Filters and the page number are kept in the URL, so they survive reloads and Back.

**Pagination** reuses the Applications page's `Pagination` component, 10 per page. It
shows "Showing 11–20 of 23" and "Page 2 of 3" for the *filtered* list. A page past the
end jumps to the last page.

**States:**
- a loading skeleton;
- "No applications to prioritise" for an empty account;
- "No applications match these filters";
- error messages with **Try again** (network, 5xx, unexpected response shape).

A **401** ends the session through the shared API client and returns to login, as on
every other page.

### Dashboard: Top priorities

The dashboard's ranking card is now live. It makes one request,
`GET /api/applications/priorities?page=1&limit=5`, without `includeRejected`, so it shows the
top five **actionable** applications. For each one it shows:
- the rank, position and company;
- the score (number and bar) and the category;
- any warnings, and the most relevant explanation.

Other details:
- **View all priorities** links to `/priorities`.
- It has its own loading skeleton, empty state, and error with **Try again**.
- Adding an application from the dashboard refreshes it.
- The statistics, recent applications, deadline and follow-up cards, and account card
  are unchanged.

### Priorities UI limitations

- **Ranking cost grows with the account.** Filtering and paging are server-side, but the
  server still scores every non-rejected application on each request (scores depend on
  "today", so they can't be stored). See
  [Performance and scalability](#performance-scalability-and-security-milestone-7a2).
- **Scores refresh at local midnight, on tab return and on reconnect** (Milestone 5C;
  see [Time zones and automatic refresh](#time-zones-and-automatic-refresh)). The page
  header and the breakdown show the date and time zone the scores were computed for.
- **No reminders or notifications.** Warnings are visible only on these pages; reminders
  are a later milestone.

### Action Center (`/actions`)

The Action Center lists follow-ups and application deadlines that need attention. Since
Milestone 7A.2 the **server** builds and classifies the actions
(`GET /api/applications/actions`, rules in `backend/src/services/actionRules.js`). It
reads only applications that can produce an action (a follow-up or Saved deadline on or
before the end of the 7-day window, via the `{ user, followUpDate }` and
`{ user, status, deadline }` indexes) and returns:
- exact **summary counts** for all four sections, however many applications there are;
- the first **20 actions of each section**; **Show more** under a section loads its next
  20 (`?section=overdue&page=2`). Expanded sections are re-read on every refresh.

Each action's day count is the backend's, computed for "today" in the user's saved time
zone. The frontend adds no scoring or classification of its own.

**Action classification.** Each application yields at most two actions:
- a **follow-up action**, if it has a follow-up date and isn't rejected (any status);
- a **deadline action**, if its status is **Saved** and it has a deadline. This matches
  the scoring rule that a submission deadline stops mattering once you have applied.

Rejected applications produce no actions.

Each action falls into exactly one bucket:

| Bucket | Follow-up | Application deadline |
| ------ | --------- | -------------------- |
| **Overdue follow-ups** | before today | — |
| **Due today** | today | today |
| **Upcoming actions** | in 1–7 calendar days | in 1–7 calendar days |
| **Expired deadlines** | — | before today (a missed deadline, not an active one) |
| not shown | more than 7 days away | more than 7 days away |

**Summary cards** count actions per bucket. Each action is counted once, in exactly one
card. A Saved application with both a follow-up and a deadline today is two "due
today" actions, because there are two things to do.

**Sorting.**
- **Overdue:** most overdue first.
- **Due today:** deadlines first (they can't slip), then by priority rank.
- **Upcoming:** chronological. On the same day, the deadline comes first, then
  priority rank.
- **Expired:** most recently missed first.

**Action cards** show:
- the company and position;
- the status badge;
- the action type (**Follow-up** or **Application deadline**, each with its own icon
  and colour);
- the date as entered;
- the days remaining or overdue ("Overdue by 3 days", "Due today",
  "Deadline today", "Tomorrow", "In 5 days", "Passed 2 days ago");
- the backend's priority score (number and bar) and category.

Every card has **View** (the existing details sheet, with Edit and Delete) and
**Edit** (the existing edit form). Follow-up cards also have **Reschedule** and
**Clear**. Expired deadline cards say the deadline has passed. They offer only View
and Edit, with no reschedule or "due" wording that implies the deadline can still be
met.

**Rescheduling a follow-up.**
1. Press **Reschedule** on a follow-up card.
2. Pick a date. The dialog suggests today + 3 days, and has quick picks: Tomorrow, In 3
   days, In 1 week, In 2 weeks. "Today" is the backend's reference date for your saved
   time zone, not the browser's.
3. Press **Save follow-up date**.

This sends `PATCH /api/applications/:id` with `{ "followUpDate": "YYYY-MM-DD" }`. The
page updates right away (the change triggers a reload), and a toast confirms it.

**Clearing a follow-up.** **Clear** opens a confirmation dialog, with focus starting on
Cancel. Confirming sends `{ "followUpDate": null }`. The existing PATCH contract
already treats `null` as "remove this optional field" (`$unset`), so **no backend
change was needed**, and the application itself is kept.

**Failed updates** (network, 5xx or validation errors) are shown inside the dialog,
which stays open with your input so you can retry. A 404 (deleted elsewhere) closes it
with a toast and refreshes; a 401 ends the session.

**Time zones.** All buckets use the user's saved IANA time zone, because the backend
computes the day counts for that zone; the browser's zone is never used. The page
header shows "Today is Nov 23, 2026 in America/Chicago". Deadlines and follow-ups are
calendar dates, and `2026-11-30T00:00:00.000Z` is shown as Nov 30 everywhere.

**Refreshing.** The page reuses the refresh-aware priorities hook, so it reloads:
- after any create, edit, delete, reschedule or clear;
- after a time zone change;
- at local midnight, when actions move between buckets;
- on tab return and reconnect if the date has changed.

Stale responses are ignored, and there is no polling.

**States:**
- a loading skeleton;
- an error with **Try again**;
- 401 back to login;
- a single "No actions right now" state when nothing qualifies;
- a short empty message in each section ("No overdue follow-ups", "Nothing is due
  today", "No expired application deadlines", …).


### Dashboard: Upcoming actions

The two former "Coming soon" cards (Upcoming deadlines, Follow-up reminders) are
replaced by one **Upcoming actions** card. It lists up to five actions:
- overdue follow-ups first (most overdue first);
- then today's actions;
- then the next 7 days.

Expired deadlines are not included. Each row shows the company and position, the
action type, the date and an urgency badge. The card has its own loading, empty and
error-with-retry states and a **View Action Center** link.

It is one request, `GET /api/applications/actions?limit=5` (the summary sentence in
the dashboard header uses the same response's counts).

### Action Center limitations

- **The 7-day window is fixed.** Actions further out appear in the
  [Calendar](#calendar-calendar).
- **Only follow-up dates can be rescheduled or cleared here.** Deadlines are changed
  through the edit form, because a deadline belongs to the posting, not to you.
- **Expired deadlines stay listed** until you edit the deadline or change the status
  (for example, to Applied or Rejected). There is no "dismiss".
- **No reminders.** Nothing is sent by notification or email; you need to open the app.
- **One rescheduled follow-up per dialog.** There is no bulk reschedule.

### Calendar (`/calendar`)

A monthly calendar of application deadlines and follow-ups.

**Architecture.** The calendar adds no scoring or "days until" logic of its own:
- **Data:** `GET /api/applications/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD` for the
  **visible grid only** (the month plus the neighbouring months' days in its first and
  last weeks; at most 92 days per request). The server builds the events with the same
  rules as the Action Center and returns them sorted.
- **Cache:** loaded ranges are kept per time zone (`hooks/useCalendarEvents.js`), so
  returning to a month already seen makes no request. The cache is cleared by any
  application change, at local midnight, on tab return or reconnect after the date
  changed, and on **Try again**; a time zone change misses it (the zone is in the key).
- **New code:** only the month grid arithmetic (`utils/calendar.js`), which works on
  `YYYY-MM-DD` calendar dates with UTC arithmetic (no daylight saving, so no day can
  shift).
- **Agenda:** it reuses the Action Center cards and the Reschedule / Clear dialogs,
  plus the existing details sheet, edit form and delete dialog.
- **Requests:** one per month you visit (until the cache is cleared). While a new month
  loads, the grid dims and the filter counts show "–".

**Event eligibility.**
- **Application deadlines:** Saved applications only. A deadline stops mattering once
  you have applied.
- **Follow-ups:** every non-rejected application.
- **Rejected applications** never appear.
- An application with both a deadline and a follow-up produces **two events**, on the
  same day or different days.
- **Any distance:** events weeks or years away appear in their month. The 7-day
  window applies to the Action Center only.

**Event appearance.** Each kind has its own colour, its own icon and a text label (in
the legend, chip tooltips and the screen-reader label of each day):

| Event | Colour | Icon | Extra cue |
| ----- | ------ | ---- | --------- |
| Application deadline | Orange | Calendar with clock | — |
| Follow-up | Blue | Reply bubble | — |
| Overdue follow-up | Red | Warning triangle | — |
| Expired deadline | Gray | Crossed-out calendar | Company name struck through; the card says "Passed N days ago" and "This application deadline has passed" |

The Action Center's type badges use the same orange and blue.

**The month grid.**
- Seven columns, Sunday first, with the month and year label (for example "December
  2026").
- Days from the previous and next months are shown muted. Selecting one switches to
  its month.
- **Previous month / Next month** move one month, across year boundaries. **Today**
  returns to the current month and selects today.
- Month lengths and leap years (February 29, 2028; not 2100) come from the calendar
  date maths. A month shows 4–6 rows as needed.
- Today is highlighted (`aria-current="date"`). Today is **the user's saved time
  zone's date** (the backend's `referenceDate`), not the browser's.
- The calendar opens on the current month in the saved zone. If you change your time
  zone, it re-opens on that zone's current month.

**Overflow.** From 640px wide, a day shows up to two event previews and a "+N more"
line. Selecting the day (including the "+N more" line) lists **every** event for
that date in the agenda; none is hidden. Each day's accessible name also counts all
events, for example "Thursday, December 10, 2026: 2 application deadlines, 3
follow-ups".

**Agenda.** The selected date's events, as cards. Each card shows:
- the company, position and status;
- the event type, the date and the days remaining or overdue;
- the backend's score and category;
- the backend's explanation (for example "Follow-up is overdue by 2 days.").

The actions are:
- **Follow-ups:** View, Edit, Reschedule and Clear.
- **Deadlines:** View and Edit.
- **Expired deadlines:** View and Edit only, with the "has passed" note.

Rescheduling and clearing work exactly as in the Action Center (`PATCH
/api/applications/:id` with a date or `null`). The calendar redraws as soon as the
change is saved.

**Filters.** All events, Application deadlines or Follow-ups. The selected filter is
highlighted (a radio group), and a line says "Showing follow-ups · December 2026".
Each option shows its count for the shown month. Filters apply to every event in
the month: the previews, the "+N more" counts and the agenda. A day that overflowed
with mixed events can therefore show all of its deadlines once filtered.

**Phones.** The grid stays seven columns at full width, with single-letter weekdays.
Each day shows its number and up to three coloured markers ("+N" beyond that). The
agenda sits below the calendar instead of beside it. Long company names are
truncated in previews and wrap or truncate in cards, and nothing scrolls sideways.

**Keyboard.**
- The grid has a single Tab stop (the selected day).
- **Arrow keys** move by day and week, and **Home/End** go to the start or end of the
  week.
- **PageUp/PageDown** change month, keeping the day where possible.
- **Enter/Space** select the day.
- All other controls are ordinary buttons.

**Time zones and refreshing.** The calendar uses the shared refresh hook, so:
- at local midnight in the saved zone, today's highlight moves, and a follow-up dated
  "yesterday" turns into an overdue (red) event;
- a deadline dated "yesterday" becomes an expired (gray) event;
- a time zone change, any application change (including reschedule and clear), and
  returning to a stale tab or reconnecting all reload the data;
- timers and listeners are removed when you leave the page.

Date-only values are never shifted: `2026-12-15T00:00:00.000Z` is always shown on
December 15.

**States:**
- a loading placeholder;
- an error with **Try again**;
- 401 back to login;
- a note when there are no deadlines or follow-ups at all (the calendar still works);
- "No deadlines or follow-ups on this date" for an empty day;

### Calendar limitations

- **Very dense months send large responses.** Each event carries its application and
  priority breakdown (about 1.3 KB). A synthetic month with 2,058 events was 2.7 MB
  (measured); a realistic month is far smaller. Serving responses compressed (at the
  host or proxy) or a compact event shape would reduce this.
- **Month view only.** There are no week or day views, and no drag-and-drop
  rescheduling.
- **Weeks start on Sunday.** This isn't configurable or locale-based.
- **Only follow-ups can be rescheduled from the calendar.** Deadlines are changed
  through the edit form.
- **No external calendar sync** (iCal/Google) and no reminders.

### Time zones and automatic refresh

Deadline and follow-up urgency depend on what "today" is. Since Milestone 5C, today is
the **calendar date in the user's chosen time zone**, not the UTC date.

**The time zone preference.**
- Each user has an optional `timezone`: an IANA name such as `America/Chicago`.
- Accounts that never chose one, including every account created before 5C, use
  **UTC**. Nothing is written to existing records. `GET /api/auth/me` returns the
  effective `timezone` and `timezoneSource`: `"default"` until the user saves a
  choice, then `"user"`.
- **Settings** (`/settings`, in the sidebar) shows:
  - the saved time zone and the current time there;
  - the browser's time zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`);
  - a selector with every time zone the browser knows, grouped by region.

  **Use detected time zone** only fills in the selector. Nothing is saved until you
  press **Save** (`PATCH /api/auth/me`).
- **One-time suggestion.** When the account is still on the UTC default and the browser
  reports another zone, a banner at the top of each page asks "Use your time zone for
  priorities?". It has two buttons:
  - **Use America/Chicago** saves the browser zone.
  - **Keep UTC** saves UTC as a deliberate choice.

  Either choice is stored, so the banner doesn't return. A saved preference is never
  overwritten automatically.

**How the reference date is determined.**
1. The priorities endpoint loads the signed-in user's time zone, which is UTC if none
   is saved.
2. It takes the current instant and finds its calendar date in that zone with
   `Intl.DateTimeFormat`. For example, 03:00 UTC on Nov 30 is still Nov 29 in Chicago.
3. That date is passed to the unchanged, pure scoring engine as midnight UTC of the
   date (`referenceDate`).

The formula, weights, ranges, categories, explanations and the rejected rule are
exactly as before. The response's `scoring` object now also contains `timezone`:

```json
"scoring": { "formula": "P = 0.40D + 0.25F + 0.20S + 0.15I", "referenceDate": "2026-11-29", "timezone": "America/Chicago", "includeRejected": false }
```

**How date-only fields are interpreted.**
- `deadline`, `followUpDate` and `applicationDate` are **calendar dates**, not instants.
- A date entered as `2026-11-30` is stored as `2026-11-30T00:00:00.000Z`, as before.
- These dates are never converted to a time zone. The backend compares them by their
  UTC date, and the frontend formats them in UTC. **Nov 30 is Nov 30 for every user,
  in every browser**, and never shows as Nov 29 in Chicago, New York or Los Angeles.
- The edit form's date inputs use the same UTC date.
- Real timestamps (`createdAt`, `updatedAt`) are still shown in the browser's local
  time.

**When priority scores refresh automatically.** Both the Priorities page and the
dashboard's Top priorities refresh:
- **at local midnight** in the time zone the scores were computed for, plus 2 seconds
  so the server has certainly passed midnight. The next refresh is scheduled after
  every load;
- **when you return to the tab**, but only if the local date has changed since the
  scores were computed;
- **when the browser reconnects**, if the date has changed or the last load failed;
- **after creating, editing or deleting an application**, including each application
  in a bulk batch. The application service announces each change
  (`services/applicationEvents.js`), and the priority views reload. There is no
  global store;
- **after you change your time zone.** The views reload, and midnight is
  rescheduled for the new zone.

Request safety:
- At most one request runs at a time. A newer load aborts the older one, and only
  the newest response may update the page.
- Several triggers in the same moment are merged into one request.
- Timers and listeners are removed when the page unmounts.
- There is no polling. Outside these events, nothing is requested.

**Daylight saving.**
- The backend never adds 24 hours. It asks for the calendar date of an instant in the
  zone, so 23- and 25-hour days are handled.
- The frontend finds the next local midnight by binary search on the real local date,
  not by adding 24 hours. In Chicago, the next refresh after midnight on Mar 8 2026 is
  23 hours later, and after midnight on Nov 1 2026 it is 25 hours later.
- In zones where clocks jump at midnight (e.g. `America/Santiago`), the refresh happens
  at the first instant of the new day.

**Limitations.**
- The browser schedules the midnight refresh with its own clock. If that clock is wrong,
  the refresh comes early or late. Tab return and reconnect still catch up.
- A sleeping computer or a throttled background tab can delay the timer. The
  visibility check refreshes as soon as you return.
- Time zone names come from the runtime's time zone database (ICU). A zone the
  browser lists but the server's Node.js doesn't know is rejected with a 400.
  Deprecated aliases such as `US/Pacific` are accepted and stored under their current
  name.
- Dates sent as full ISO date-times with an offset (not by this UI) are stored as
  instants. Their calendar day is then their UTC date, as before.
- Dates are shown in a fixed short format. Timestamps use the browser's zone rather
  than the saved one.

### How authentication works

1. **Register:** `POST /api/auth/register` with name, email and password.
   - The form checks the same rules as the backend before sending (required fields,
     email format, a password of at least 8 characters, matching confirmation).
   - The backend's field-level `errors` are shown under the matching inputs. A `409`
     (email already registered) is shown on the email field.
   - On success you are sent to the login page with your email filled in. You are
     **not** logged in automatically, because the register endpoint doesn't issue a
     token.
2. **Log in:** `POST /api/auth/login`.
   - The response's `token` and `expiresAt` are saved in **`sessionStorage`**, and the
     `user` from the response is kept in React state.
   - Wrong email and wrong password show the same backend message:
     `Invalid email or password.`
3. **Using the session:** `src/services/api.js` adds `Authorization: Bearer <token>`
   to API requests. Login and register are sent without a token.
4. **When the app loads with a stored token,** it calls `GET /api/auth/me` before
   treating you as logged in. The JWT is never decoded or trusted on its own; only the
   server's answer counts.
   - `401`: the token is invalid, expired or the account was deleted. The token is
     removed and you see "Your session is no longer valid".
   - Server unreachable (no response), temporarily unavailable (502/503/504) or failing
     (other 5xx, malformed response): the session is **kept** and you are **not** sent to
     login. Protected pages (and `/`, `/login`, `/register`) show a **Can't reach the
     server** screen with the reason, **Try again** and **Log out**. It also retries by
     itself when the browser comes back online or the tab becomes visible (no polling).
     A stored session that expired in the meantime is discarded on the next retry.
   - Only a `401` means the credentials are invalid; nothing else logs you out.
   - A stored token past its `expiresAt` is discarded without calling the server.
5. **Expiry:** a timer logs you out at `expiresAt`, the backend's exact token expiry
   (1 hour after login). Any authenticated request that gets `401` also ends the
   session. That handler only clears state, and the route guards do the redirecting,
   so there can't be a redirect loop.
6. **Log out** clears `sessionStorage` and the in-memory user, then returns to
   `/login`.

**Token storage and its limits.** `sessionStorage` is cleared when the browser tab is
closed, and each tab has its own session. It is still **readable by any JavaScript
running on the page**, so a cross-site scripting (XSS) vulnerability could steal the
token. It is **not** equivalent to an `HttpOnly` cookie, which page scripts cannot
read. Moving to `HttpOnly` cookies would need backend changes: setting the cookie, CSRF
protection and credentialed CORS. React's default escaping of rendered text is the
main XSS protection here.

**What is never stored or logged:** passwords (they only live in form state until
submitted, and a failed login clears the password field), JWTs (no `console`
logging), and user details (only the token and expiry go into `sessionStorage`).

### API client (`src/services/api.js`)

- **Requests:** prefixes paths with `VITE_API_BASE_URL`, sends and accepts JSON, and
  adds the Bearer token unless `auth: false`.
- **Responses:** `204` (and empty bodies) return `null` without JSON parsing.
- **Errors:**
  - an HTTP error throws **`ApiError`**, with `status`, the backend's `message` and
    `fieldErrors` (the backend's `errors` object);
  - a response that isn't JSON gets a readable fallback message;
  - no response at all (server down, CORS failure, or a 15-second timeout) throws
    **`NetworkError`**, so the UI can tell "can't reach the server" apart from "the
    server said no".
- **No retries,** so a `POST` can never be sent twice by accident.

## Backend setup

```bash
cd backend
npm install
# Only copy if .env does not already exist:
[ -f .env ] || cp .env.example .env
```

Edit `backend/.env` and set:

| Variable      | Description                                   | Example                                              |
| ------------- | --------------------------------------------- | ---------------------------------------------------- |
| `PORT`        | Port for the API server (default `5001`)      | `5001`                                               |
| `MONGODB_URI` | MongoDB connection string (**required**)      | `mongodb://127.0.0.1:27017/job_application_platform` |
| `MONGODB_DB_NAME` | Explicit database name, overriding the URI database | `job_application_platform` |
| `FRONTEND_ORIGIN` | Allowed browser origin(s): one exact origin or a comma-separated list, no wildcard, path or trailing slash. Defaults to `http://localhost:5173` outside production; **required** when `NODE_ENV=production` | `http://localhost:5173` |
| `NODE_ENV` | Set to `production` when deploying (makes `FRONTEND_ORIGIN` mandatory) | *(unset)* |
| `TRUST_PROXY` | Number of reverse proxies in front of the API (e.g. `1` behind one load balancer), so rate limits see the real client address. Unset/`0` locally; `true` is refused | *(unset)* |
| `JWT_SECRET`  | Secret used to sign login tokens (**required**, at least 32 characters) | *(generate one – see below)* |
| `HTTP_LOGGING` | Optional. `true` or `false` to force HTTP request logging on or off (see [Logging](#logging)) | *(unset)* |

### Generating `JWT_SECRET`

The server refuses to start if `JWT_SECRET` is missing or shorter than 32 characters.
Generate a random 64-byte secret and append it to your existing `.env` **without
overwriting the file** (`>>` appends; run this once, from `backend/`):

```bash
grep -q '^JWT_SECRET=' .env || echo "JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(64).toString('hex'))")" >> .env
```

The `grep` guard prevents adding a second entry. If your `.env` was copied from
`.env.example` and already has the line `JWT_SECRET=change-me`, delete that line
first and then run the command. The secret is written straight into
`.env` and never printed. Keep it out of commits, screenshots and chat messages.
Changing it invalidates every issued token, so all users have to log in again.

The backend loads `backend/.env` regardless of the working directory; existing
shell environment variables take precedence. `atlas-credentials.env` is a private
reference file and is not loaded automatically. Leave existing credential files intact.

For MongoDB Atlas, create a cluster and database user, allow your development IP
in Network Access, and place the Atlas driver URI in `MONGODB_URI` in your local
`.env`. Percent-encode special characters in URI usernames/passwords. Do not paste
real connection strings into documentation, screenshots, logs, or commits.
`MONGODB_DB_NAME` defaults to `job_application_platform` and explicitly selects
that database even if the URI omits a database or names `test`.

Environment files and dependencies are ignored throughout the project;
`.env.example` stays trackable. Never commit real credentials. The existing
`project-review.zip` archive contains a credential-file entry and is also ignored;
avoid sharing it. Ignore rules do not remove previously committed secrets. If
credentials were shared or committed, rotate them in Atlas; review any history
cleanup separately.

## Running the backend

```bash
npm start     # production-style start
npm run dev   # restarts automatically when files change
```

On success you will see:

```text
[database] Connected to MongoDB database: job_application_platform
[server] Listening on http://localhost:5001
```

### Startup behaviour when the database is unavailable

The server connects to MongoDB **before** it starts listening for HTTP requests. If
`MONGODB_URI` is missing, or MongoDB cannot be reached within 5 seconds, the server
prints the reason and exits with status code `1`. It never reports a successful start
without a database connection. Example:

```text
[server] Startup failed: Failed to connect to MongoDB. Check credentials, network access, and Atlas configuration.
```

## Logging

### HTTP request logs (Morgan)

Every HTTP request is logged as one line in the terminal using
[Morgan](https://github.com/expressjs/morgan)'s built-in `dev` format:

```text
GET /api/health 200 4.913 ms - 68
POST /api/auth/login 200 212.402 ms - 377
GET /api/auth/me 200 61.950 ms - 121
POST /api/applications 201 98.117 ms - 452
GET /api/applications 401 0.731 ms - 55
PATCH /api/applications/6750a1b2c3d4e5f607182930 200 70.204 ms - 470
DELETE /api/applications/6750a1b2c3d4e5f607182930 204 64.380 ms - -
GET /api/nope 404 0.402 ms - 63
```

Each line has these parts:

| Part | Meaning |
| ---- | ------- |
| `GET` | HTTP method |
| `/api/applications/…` | Request path. The **query string is never logged**, so `?page=2&limit=10` doesn't appear. |
| `200` | Status code, colored: **green** 2xx success, **cyan** 3xx, **yellow** 4xx client error, **red** 5xx server error |
| `61.950 ms` | Time until the response headers were sent |
| `121` | Response body size in bytes (`-` when there's no body, e.g. `204`) |

Each request appears exactly once, including CORS preflight `OPTIONS` requests, 404s
and errors.

**What's never logged:** request bodies (so no passwords), headers (so no
`Authorization` / JWTs and no cookies), query strings, and MongoDB connection
details. Morgan's `dev` format only uses the method, URL, status, time and size. Its
`url` token is redefined in `src/middleware/requestLogger.js` to drop the query string.

**Turning it on and off:**

| Situation | Default |
| --------- | ------- |
| `npm start` / `npm run dev` | On |
| Automated tests (`npm test`, or `NODE_ENV=test`) | Off |

Set `HTTP_LOGGING` to override the default either way. Accepted values are `true`,
`false`, `1`, `0`, `on`, `off`, `yes` and `no`, in any letter case. Any other value
stops the server at startup with an error.

```bash
HTTP_LOGGING=false npm run dev                 # silence request logs for one run
```

```bash
HTTP_LOGGING=true node --test test/app.test.js # see request logs while testing
```

You can also add `HTTP_LOGGING=false` to your `.env` to make it permanent.

The colors are ANSI escape codes, which the VS Code terminal and macOS Terminal
display. If you redirect output to a file, the codes appear as raw characters.

### Error logs

Expected client errors (`400`, `401`, `404`, `409`, malformed JSON) only produce the
Morgan line above. They are part of normal operation, so no stack trace is printed.

Unexpected errors (`500`) are logged **once** by the central error handler
(`src/middleware/errorHandler.js`), together with the request line:

```text
[error] 500 GET /api/applications
Error: connection to mongodb+srv://<credentials>@cluster0.example.net failed
    at listApplications (…/src/services/applicationService.js:28:20)
    …
Caused by: …
GET /api/applications 500 3.120 ms - 49
```

- **What is logged:** the method, the path (without query string), the error name and
  message, up to three levels of `cause`, and the stack trace.
- **What isn't:** the error object as a whole, which could carry request data or
  connection details. Only those selected fields are logged.
- **Redaction:** all logged text is scrubbed of MongoDB connection-string credentials,
  `Bearer` tokens and JWT-shaped strings.
- **What the client sees:** only
  `{"status": "error", "message": "Internal server error"}`. Never a stack trace,
  error name or database detail.
- **Development vs production:** logging is the same in both. The stack trace stays
  in the server's own output, where it's needed for diagnosis in either environment.
- **Errors aren't swallowed:** an error after the response has already started
  streaming is still logged, then handed to Express's default handler, which closes
  the connection.

## Testing the health endpoint

With the server running:

```bash
curl -i http://localhost:5001/api/health
```

Expected response (HTTP 200):

```json
{
  "status": "ok",
  "message": "Job Application Platform API is running"
}
```

Unknown routes return HTTP 404 with a JSON error body, e.g.
`{"status": "error", "message": "Route not found: GET /api/nope"}`. The message shows only
the path; any query string is left out.

## Authentication API

All error responses have the form `{ "status": "error", "message": "..." }`, and
validation errors (`400`) add a field-level `errors` object (see
[Error responses](#error-responses)). Passwords and password hashes are never returned.

| Method | Path                 | Auth required | Success |
| ------ | -------------------- | ------------- | ------- |
| POST   | `/api/auth/register` | No            | 201     |
| POST   | `/api/auth/login`    | No            | 200     |
| GET    | `/api/auth/me`       | Bearer token  | 200     |

### `POST /api/auth/register`

Request body:

```json
{
  "name": "Test User",
  "email": "test@example.com",
  "password": "<at least 8 characters>"
}
```

Rules: all three fields are required strings. `email` must be a valid address and is
trimmed and lowercased before it is stored. `password` must be 8 characters to 72 bytes
long (bcrypt ignores anything beyond 72 bytes). Passwords are hashed with bcrypt at
work factor 12.

Response `201 Created`:

```json
{
  "user": {
    "id": "6650f1c2a1b2c3d4e5f60718",
    "name": "Test User",
    "email": "test@example.com",
    "createdAt": "2026-11-11T18:00:00.000Z"
  }
}
```

Errors: `400` for missing or invalid fields, and `409` if the email is already
registered. Example `400`:

```json
{
  "status": "error",
  "message": "Validation failed: name is required. email must be a valid email address. password must be at least 8 characters.",
  "errors": {
    "name": "name is required.",
    "email": "email must be a valid email address.",
    "password": "password must be at least 8 characters."
  }
}
```

### `POST /api/auth/login`

Request body:

```json
{
  "email": "test@example.com",
  "password": "<your password>"
}
```

Response `200 OK`:

```json
{
  "token": "<JWT>",
  "tokenType": "Bearer",
  "expiresIn": "1h",
  "expiresAt": "2026-11-11T19:00:00.000Z",
  "user": {
    "id": "6650f1c2a1b2c3d4e5f60718",
    "name": "Test User",
    "email": "test@example.com",
    "createdAt": "2026-11-11T18:00:00.000Z"
  }
}
```

The token is an HS256-signed JWT. It carries only the user ID (as `sub`) plus the
issued-at and expiry times, and it expires after 1 hour.

`expiresAt` is the exact expiry as an ISO 8601 UTC timestamp. It's read from the
token's own `exp` claim, so it always matches when the server starts rejecting the
token. The frontend can use it to log the user out, or prompt them to log in again,
before requests start failing. `expiresIn` is kept for compatibility.

Errors: `400` if `email` or
`password` is missing, and `401 {"message": "Invalid email or password."}` for a wrong
password **or** an unknown email. Both cases get the same response so it cannot be
used to discover which emails are registered.

### `GET /api/auth/me`

Send the token in the header `Authorization: Bearer <token>`.

Response `200 OK`:

```json
{
  "user": {
    "id": "6650f1c2a1b2c3d4e5f60718",
    "name": "Test User",
    "email": "test@example.com",
    "createdAt": "2026-11-11T18:00:00.000Z",
    "timezone": "UTC",
    "timezoneSource": "default"
  }
}
```

`timezone` is the effective IANA time zone used for priority scoring, which is `UTC`
until the user chooses one. `timezoneSource` is `"default"` or `"user"`. The same two
fields appear in the login and register responses.

Errors (all `401`):
- `Authentication required.` when there's no token or the header isn't a Bearer header.
- `Invalid or expired token.` when the token is malformed, wrongly signed, uses the wrong algorithm, or has expired.
- `User account no longer exists.` when the token is valid but the user has been deleted.

### `PATCH /api/auth/me`

Updates the signed-in user's **own** preferences. Only `timezone` can be changed here.
The user is always the token's user; there is no id in the URL or body.

```json
{ "timezone": "America/Chicago" }
```

- `timezone` must be an IANA identifier the server's runtime knows, such as
  `America/Chicago`, `Asia/Kolkata` or `UTC`.
  - Letter case is corrected, and `Etc/UTC` becomes `UTC`.
  - Offsets like `+05:00`, unknown names, empty values and non-strings return `400`
    with `errors.timezone`.
- Any other field (`email`, `password`, `id`, …) returns `400` with an error for that
  field, and nothing is saved.
- `200 OK` returns `{ "user": { … } }` in the same shape as `GET /api/auth/me`.
- `401` for a missing or invalid token, or `User account no longer exists.`

### Reusing the middleware

`src/middleware/authenticate.js` can protect any route. On success it sets
`req.auth.userId`:

```js
router.get('/something', authenticate, (req, res) => { /* req.auth.userId */ });
```

### Trying it manually

With the server running (`npm run dev`), use a throwaway account. The example
password below is a placeholder, not a real credential:

```bash
curl -i -X POST http://localhost:5001/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Test User","email":"test@example.com","password":"ChangeMe-Example-123"}'
```

```bash
TOKEN=$(curl -s -X POST http://localhost:5001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com","password":"ChangeMe-Example-123"}' \
  | node -e "process.stdin.on('data', d => process.stdout.write(JSON.parse(d).token || ''))")
```

```bash
curl -i http://localhost:5001/api/auth/me -H "Authorization: Bearer $TOKEN"
```

```bash
curl -i http://localhost:5001/api/auth/me
```

The first `me` call returns 200. The second returns 401 because it sends no token.
This test account is created in your **development** database, so delete it
afterwards in Atlas (Collections → `users`) if you don't want to keep it.

## Job Applications API

Every endpoint requires `Authorization: Bearer <token>` (from `POST /api/auth/login`).
Requests without a token, or with an invalid or expired one, get `401` as described
under [`GET /api/auth/me`](#get-apiauthme).

| Method | Path                     | Purpose                         | Success |
| ------ | ------------------------ | ------------------------------- | ------- |
| POST   | `/api/applications`      | Create an application           | 201     |
| GET    | `/api/applications`      | List your applications (paged)  | 200     |
| GET    | `/api/applications/stats` | Counts by status over all your applications | 200 |
| GET    | `/api/applications/priorities` | Ranked, filtered, paged priorities | 200 |
| GET    | `/api/applications/actions` | Action Center sections and counts | 200 |
| GET    | `/api/applications/calendar` | Deadline and follow-up events in a date range | 200 |
| GET    | `/api/applications/:id`  | Get one of your applications    | 200     |
| PATCH  | `/api/applications/:id`  | Update some fields              | 200     |
| DELETE | `/api/applications/:id`  | Delete one of your applications | 204     |

### Ownership-based authorization

Each application belongs to exactly one user: the user whose JWT created it.

- **Where the owner comes from.** The owner is always taken from the verified token.
  A `user` field in a request body is rejected with `400`, and a `user` query
  parameter is rejected as unknown. An application's owner can't be changed after
  it's created.
- **How it's enforced.** Ownership is checked inside the database query itself.
  Every read, update and delete filters on `{ _id: <id>, user: <your id> }`, and the
  list filters on `{ user: <your id> }`. A record is never loaded by ID first and
  checked afterwards.
- **What other users see.** If you ask for someone else's application, you get the
  same `404 Application not found.` as for an ID that doesn't exist. The API never
  reveals whether another user's record exists.

### JobApplication schema

| Field             | Type     | Rules                                                                                      |
| ----------------- | -------- | ------------------------------------------------------------------------------------------ |
| `id`              | string   | Set by the server.                                                                         |
| `user`            | string   | Owner's user ID. Set by the server from the JWT and can't be changed.                      |
| `company`         | string   | **Required.** Trimmed, 1–150 characters.                                                   |
| `position`        | string   | **Required.** Trimmed, 1–150 characters.                                                   |
| `status`          | string   | One of `Saved`, `Applied`, `Interviewing`, `Offer`, `Rejected` (case-sensitive). Default `Saved`. |
| `location`        | string   | Optional. Trimmed, up to 200 characters.                                                   |
| `jobUrl`          | string   | Optional. Must be an absolute `http://` or `https://` URL, up to 2048 characters.          |
| `applicationDate` | date     | Optional. When you submitted the application.                                              |
| `deadline`        | date     | Optional. The submission deadline.                                                         |
| `followUpDate`    | date     | Optional. When you plan to follow up.                                                      |
| `interestLevel`   | integer  | 1–5. Default `3`.                                                                          |
| `notes`           | string   | Optional. Up to 5000 characters, stored as written (not trimmed).                          |
| `createdAt`, `updatedAt` | date | Set by the server.                                                                    |

**Dates.** Send dates as `"YYYY-MM-DD"`, which is stored as midnight UTC, or as a full
ISO 8601 date-time with a time zone, e.g. `"2026-11-30T17:00:00Z"`. Responses always
return ISO 8601 UTC strings, e.g. `"2026-11-30T00:00:00.000Z"`. Impossible dates such
as `2026-02-30`, numeric timestamps and formats like `11/30/2026` are rejected.

**Strict types.** Values are not converted for you: `"5"` isn't accepted as an
`interestLevel`, and `"applied"` isn't accepted as a `status`.

**Clearing fields.** On create and update, sending `null` or `""` for an optional field
(`location`, `jobUrl`, the three dates, `notes`) means "no value". `company`,
`position`, `status` and `interestLevel` can't be cleared.

**Future prioritization.** The schema is ready for the planned
`P = 0.40D + 0.25F + 0.20S + 0.15I` formula: `deadline` gives D, `followUpDate` gives F,
`status` gives S, and `interestLevel` gives I. No score is calculated or stored yet.

**Index.** `{ user: 1, createdAt: -1, _id: -1 }` serves the owner-scoped,
newest-first list. Lookups by `{ _id, user }` use the built-in `_id` index.

### `POST /api/applications`

Only `company` and `position` are required. Example request body:

```json
{
  "company": "Microsoft",
  "position": "Software Engineering Intern",
  "status": "Applied",
  "location": "Redmond, WA",
  "jobUrl": "https://careers.microsoft.com/",
  "applicationDate": "2026-11-11",
  "deadline": "2026-11-30",
  "followUpDate": "2026-11-20",
  "interestLevel": 5,
  "notes": "Applied through the company careers portal."
}
```

Response `201 Created`:

```json
{
  "application": {
    "id": "6750a1b2c3d4e5f607182930",
    "user": "6650f1c2a1b2c3d4e5f60718",
    "company": "Microsoft",
    "position": "Software Engineering Intern",
    "status": "Applied",
    "location": "Redmond, WA",
    "jobUrl": "https://careers.microsoft.com/",
    "applicationDate": "2026-11-11T00:00:00.000Z",
    "deadline": "2026-11-30T00:00:00.000Z",
    "followUpDate": "2026-11-20T00:00:00.000Z",
    "interestLevel": 5,
    "notes": "Applied through the company careers portal.",
    "createdAt": "2026-11-11T18:00:00.000Z",
    "updatedAt": "2026-11-11T18:00:00.000Z"
  }
}
```

Optional fields that have no value are left out of responses entirely. They aren't
returned as `null`.

### `GET /api/applications`

Query parameters (both optional):

| Parameter | Default | Rules                       |
| --------- | ------- | --------------------------- |
| `page`    | `1`     | Positive integer            |
| `limit`   | `20`    | Positive integer, max `100` |

Results are sorted newest first (`createdAt` descending, with `_id` breaking ties).
Any other query parameter is rejected with `400`. Example:
`GET /api/applications?page=2&limit=10`. Response `200 OK`:

```json
{
  "applications": [ { "id": "6750a1b2c3d4e5f607182930", "company": "Microsoft", "...": "..." } ],
  "pagination": {
    "page": 2,
    "limit": 10,
    "total": 23,
    "totalPages": 3,
    "hasNextPage": true,
    "hasPrevPage": true
  }
}
```

A user with no applications gets `"applications": []` with `total: 0` and
`totalPages: 0`. Asking for a page past the end is not an error: it returns an empty
`applications` array.

### `GET /api/applications/:id`

Response `200 OK`: `{ "application": { ... } }`, in the same shape as the create response.

### `PATCH /api/applications/:id`

Send only the fields you want to change. Everything else is kept. Example:

```json
{ "status": "Interviewing", "followUpDate": "2026-12-02", "deadline": null }
```

Response `200 OK`: `{ "application": { ... } }` with the updated values. Mongoose
schema validation also runs on the update. A request is rejected with `400` if:
- the body is empty (`{}`);
- it contains an unknown field;
- it tries to set `user`, `id`, `_id`, `createdAt`, `updatedAt` or `__v`;
- any value is invalid.

### `DELETE /api/applications/:id`

Response `204 No Content` with an empty body. Only one application is deleted per
request; there is no bulk deletion.

### Status codes

| Code | When |
| ---- | ---- |
| 200  | Successful read or update |
| 201  | Application created |
| 204  | Application deleted |
| 400  | Validation failed: missing or invalid field, unknown or protected field, empty update, malformed ID (not 24 hex characters), invalid pagination, or malformed JSON (`Request body must be valid JSON.`) |
| 401  | Missing, invalid or expired token, or the token's user no longer exists (on create) |
| 404  | No application with that ID belongs to you, whether it doesn't exist or belongs to someone else |
| 500  | Unexpected server error (generic message; details are only logged on the server) |

Errors have the form `{ "status": "error", "message": "..." }`. On `400` responses an
`errors` object maps each invalid field to its message. See
[Error responses](#error-responses). Example:

```json
{
  "status": "error",
  "message": "Validation failed: company is required. interestLevel must be an integer from 1 to 5.",
  "errors": {
    "company": "company is required.",
    "interestLevel": "interestLevel must be an integer from 1 to 5."
  }
}
```

### Aggregated read endpoints (Milestone 7A.2)

These replace the frontend's old "download every page and count in the browser"
approach. All four are owner-scoped (every query includes the user id from the verified
token), reject unknown query parameters with `400`, and are registered before `/:id`.

**`GET /api/applications/stats`** → `200 { stats: { total, inProgress, interviews, offers, byStatus } }`.
One `$group` by status over `{ user }`, answered from the `{ user, status, deadline }`
index without reading documents. `inProgress` = Applied + Interviewing.

**`GET /api/applications/priorities`** — see [the endpoint](#get-apiapplicationspriorities).
New in 7A.2: `category` (Critical, High, Medium, Low, No action) and `status` filters
(`status=Rejected` requires `includeRejected=true`); the response adds `rank` per item,
`hasApplications`, `summary` (`actionable`, `highPriority`, `overdueFollowUps`,
`upcomingDeadlines`, over every non-rejected application) and `filters`. Ranking happens
before filtering and paging. `page` is capped at 100000 and `limit` at 100.

**`GET /api/applications/actions?limit=20[&section=overdue|today|upcoming|expired&page=N]`**
→ `200 { summary: { overdue, today, upcoming, expired }, sections: { <id>: { actions, pagination } }, scoring }`.
Without `section`: page 1 of every section; with it: one page of that section (`page`
is only accepted together with `section`). `limit` defaults to 20, max 100. Each action
is `{ key, type: 'followUp' | 'deadline', date, daysUntil, bucket, application }`;
`application` includes its `priority` and omits `notes`.

**`GET /api/applications/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD`** (both required,
inclusive, `to` ≥ `from`, at most 92 days) →
`200 { events: [{ key, type, date, day, daysUntil, bucket, application }], range, hasEvents, scoring }`.
Events are sorted by day, then overdue/today first, deadlines before follow-ups, then
priority. `hasEvents` says whether the account has any event at all (for the empty
state). Dates are compared as calendar days, so a date stored with a time of day still
lands on its day.

### Testing in Postman

Base URL: `http://localhost:5001`. Use a throwaway account, since anything you create
goes into your development database.

1. **Log in.** Send `POST {{baseUrl}}/api/auth/login` with a raw JSON body
   `{"email": "...", "password": "..."}`. Register first with
   `POST /api/auth/register` if you need an account.
2. **Save the token automatically.** In the login request's **Scripts → Post-response**
   tab, add:
   ```js
   pm.environment.set('token', pm.response.json().token);
   ```
3. **Send the token with every request.** In a collection (or each request), open the
   **Authorization** tab, choose **Bearer Token**, and enter `{{token}}`.
4. **Create:** send `POST {{baseUrl}}/api/applications` with the example body above,
   then copy `application.id` from the response. You can save it automatically with
   `pm.environment.set('appId', pm.response.json().application.id);`.
5. **List:** `GET {{baseUrl}}/api/applications?page=1&limit=20`.
6. **Read:** `GET {{baseUrl}}/api/applications/{{appId}}`.
7. **Update:** `PATCH {{baseUrl}}/api/applications/{{appId}}` with
   `{"status": "Interviewing"}`.
8. **Delete:** `DELETE {{baseUrl}}/api/applications/{{appId}}`. Expect `204`, and then
   `404` if you `GET` it again.
9. **Ownership check:**
   - Register and log in as a second user, and save that token as `token2`.
   - With `token2`, try to `GET`, `PATCH` and `DELETE` the first user's `{{appId}}`.
     Each should return `404`.
   - With `token2`, `GET /api/applications`. The first user's application should not
     appear in the list.
10. **Validation checks:**
    - `POST` with `{"company": "X"}` (no position) returns `400`.
    - `POST` with `"interestLevel": 7` returns `400`.
    - `PATCH` with `{}` returns `400`.
    - `PATCH` with `{"user": "<another id>"}` returns `400`.
    - `GET /api/applications/123` returns `400`.

Don't share exported Postman environments: they contain your tokens.

## Priority scoring

`GET /api/applications/priorities` ranks the signed-in user's applications by an
explainable priority score. The logic is a pure, independently tested module,
`backend/src/services/priorityScoring.js`:
- It doesn't use Express, the database or the system clock; the caller passes the
  reference date.
- The controller passes "now", and the service applies it to the user's applications.
- **Scores are never stored.** They're recalculated on every request, because urgency
  changes from day to day. The MongoDB schema is unchanged.

### Formula

```text
P = 0.40·D + 0.25·F + 0.20·S + 0.15·I
```

Each factor is on a 0–100 scale, so P is too.
- **Precision:** P is computed at full precision as the exact integer
  `(40D + 25F + 20S + 15I)`, divided by 100 once. It's then **rounded to the nearest
  whole number**, with .5 rounding up.
- **Breakdown:** each factor's score, weight and contribution are returned alongside.

**Days** are counted in **calendar dates**, not elapsed 24-hour periods. Deadlines and
follow-ups are date-only values (stored as midnight UTC of that date). "Today" is the
current date in the user's time zone (UTC until they choose one; see
[Time zones and automatic refresh](#time-zones-and-automatic-refresh)). A deadline of
`2026-11-30` is "today" all day on 30 November in that zone, "in 1 day" on the 29th,
and "passed" from 1 December.

### D: deadline urgency (weight 0.40)

This applies **only when the status is Saved**, i.e. the application hasn't been
submitted yet.

| Days until the deadline | Score |
| ----------------------- | ----- |
| Today (0) | 100 |
| 1–2 | 90 |
| 3–7 | 70 |
| 8–14 | 40 |
| 15–30 | 20 |
| More than 30 | 10 |
| No deadline | 0 |
| Deadline passed | 0 |

**Special cases:**
- **A passed deadline** scores 0, is flagged `expired: true`, and is explained ("Application
  deadline has passed (3 days ago)."). It's **not** treated as an overdue follow-up.
- **Applied, Interviewing, Offer and Rejected** applications get D = 0. Their
  explanation says the deadline no longer affects priority; no urgency message is
  generated.

### F: follow-up urgency (weight 0.25)

| Follow-up date | Score |
| -------------- | ----- |
| Overdue | 100 |
| Due today | 100 |
| In 1–2 days | 85 |
| In 3–7 days | 60 |
| In 8–14 days | 30 |
| More than 14 days away | 10 |
| No follow-up date | 0 |

### S: stage (weight 0.20) and I: interest (weight 0.15)

| Status | S |
| ------ | - |
| Saved | 40 |
| Applied | 60 |
| Interviewing | 90 |
| Offer | 100 |
| Rejected | 0 |

**I = interestLevel × 20**, so levels 1–5 give 20, 40, 60, 80 or 100.

### Special rules

- **Rejected** applications always score **0** and are categorised **"No action"**,
  whatever their dates or interest.
  - Their single explanation is "Application is rejected and requires no further
    action."
  - The underlying weighted sum is still reported as `rawScore`, with an `override`
    note, for transparency.
  - They're **excluded from the ranking by default**, in the database query itself.
    Add `?includeRejected=true` to include them; they then rank last.
- **Missing dates** contribute 0. No date is ever invented.

### Categories

| Score | Category |
| ----- | -------- |
| 75–100 | Critical |
| 50–74 | High |
| 25–49 | Medium |
| 1–24 | Low |
| 0 | No action |

### Ranking and tie-breaking

1. **Priority score**, highest first.
2. **Next action date**, earliest first. This is the earlier of:
   - the follow-up date (an overdue one counts, so it sorts before upcoming ones);
   - the deadline, only while it still applies (status Saved and not passed).

   Applications that have a next action date rank before those that don't.
3. **Application id** in ascending order (string comparison of the ObjectId), which
   is stable and unique.

Ranking is applied to the **complete set** of the user's eligible applications.
Pagination happens afterwards, so page 2 really is ranks 11–20 of a global ordering.

### `GET /api/applications/priorities`

Requires `Authorization: Bearer <token>`. Results are always scoped to the token's
user, and passing a `user` query parameter returns 400.

| Query parameter | Default | Rules |
| --------------- | ------- | ----- |
| `page` | `1` | Positive integer |
| `limit` | `20` | Positive integer, at most `100` |
| `includeRejected` | `false` | `true` or `false` |
| `category` | *(all)* | `Critical`, `High`, `Medium`, `Low` or `No action` |
| `status` | *(all)* | One status; `Rejected` requires `includeRejected=true` |

Any other query parameter returns `400` with the usual field-level `errors`. Each
application has the same fields as in `GET /api/applications`, plus `priority`:

```json
{
  "applications": [
    {
      "id": "6750a1b2c3d4e5f607182930",
      "user": "6650f1c2a1b2c3d4e5f60718",
      "company": "Microsoft",
      "position": "Software Engineering Intern",
      "status": "Saved",
      "deadline": "2026-11-25T00:00:00.000Z",
      "followUpDate": "2026-11-30T00:00:00.000Z",
      "interestLevel": 4,
      "createdAt": "2026-11-20T18:00:00.000Z",
      "updatedAt": "2026-11-20T18:00:00.000Z",
      "priority": {
        "score": 71,
        "category": "High",
        "rawScore": 71,
        "factors": {
          "deadline": { "score": 90, "weight": 0.4, "contribution": 36, "explanation": "Application deadline is in 2 days.", "daysUntil": 2, "expired": false, "applies": true },
          "followUp": { "score": 60, "weight": 0.25, "contribution": 15, "explanation": "Follow-up is due in 7 days.", "daysUntil": 7, "overdue": false },
          "stage": { "score": 40, "weight": 0.2, "contribution": 8, "explanation": "Application is saved but has not been submitted yet." },
          "interest": { "score": 80, "weight": 0.15, "contribution": 12, "explanation": "Interest level is 4 out of 5.", "level": 4 }
        },
        "explanations": [
          "Application deadline is in 2 days.",
          "Follow-up is due in 7 days.",
          "Application is saved but has not been submitted yet.",
          "Interest level is 4 out of 5."
        ],
        "nextActionDate": "2026-11-25"
      }
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "totalPages": 1, "hasNextPage": false, "hasPrevPage": false },
  "scoring": { "formula": "P = 0.40D + 0.25F + 0.20S + 0.15I", "referenceDate": "2026-11-23", "timezone": "UTC", "includeRejected": false }
}
```

`referenceDate` is today's calendar date in the user's time zone (`timezone`). See
[Time zones and automatic refresh](#time-zones-and-automatic-refresh).

An account with no eligible applications returns `"applications": []` with
`total: 0`.

### Worked example (reference date 2026-11-23)

Saved application, deadline 2026-11-25, follow-up 2026-11-30, interest level 4:

| Factor | Rule | Score | × Weight | Contribution |
| ------ | ---- | ----- | -------- | ------------ |
| D | Deadline in 2 days (1–2) | 90 | 0.40 | 36 |
| F | Follow-up in 7 days (3–7) | 60 | 0.25 | 15 |
| S | Saved | 40 | 0.20 | 8 |
| I | 4 × 20 | 80 | 0.15 | 12 |
| **P** | | | | **71 → High** |

The same application after it moves to **Applied** gets D = 0 and S = 60, so
P = 0 + 15 + 12 + 12 = **39 (Medium)**. If it's **Rejected**, P is **0 (No action)**.

### Demo data (development database)

`backend/scripts/demoData.js` adds 20 realistic sample applications to an **existing**
development account, so the ranking has something to show. Run it from `backend/`:

```bash
node scripts/demoData.js inspect
```

```bash
node scripts/demoData.js seed --email you@example.com
```

```bash
node scripts/demoData.js verify --email you@example.com
```

```bash
node scripts/demoData.js remove --email you@example.com
```

- **`inspect`** is read-only. It prints the database name and each user's application
  count.
- **`seed`** creates the demo applications:
  - companies include Google, Microsoft, Amazon, Meta, Apple, Netflix, Stripe and NVIDIA;
  - statuses are 5 Saved, 5 Applied, 4 Interviewing, 2 Offer and 4 Rejected;
  - dates are relative to today, so urgency is always varied: deadlines today or
    soon, overdue follow-ups, and some records with no dates.
- **`verify`** calls `GET /api/applications` and `/api/applications/priorities` through
  the real routes, in-process, and prints the totals, status distribution and
  ranking.
- **`remove`** deletes only the demo records.

**Safety:**
- It uses `backend/.env` and **refuses any database whose name ends in `_test`**.
- It never creates users and never touches non-demo applications.
- Records go through the same validation (`validateCreateApplication`) and service
  (`applicationService.createApplication`) as `POST /api/applications`, owned by the
  given user.
- Every demo record's notes start with `[DEMO DATA demo-NN]`. Seeding skips any key that
  already exists, so **rerunning never creates duplicates**.

### Presentation demo data (via the API, local or production)

`backend/scripts/seedPresentationDemo.js` adds a 30-application synthetic dataset
(`backend/scripts/presentation/dataset.js`) to an **existing** account through the
public HTTP API. It never connects to a database. The companies are recognizable but the
applications are fictional, not real job openings.

- **Statuses:** 10 Saved, 8 Applied, 6 Interviewing, 2 Offer, 4 Rejected; interest 1–5.
- **Categories:** Critical 2, High 7, Medium 12, Low 5, No action 4.
- **Dates:** relative to today in the account's configured time zone. The dataset
  includes overdue, due-today and upcoming follow-ups; upcoming, expired and missing
  deadlines; several events on one day; and events in the current and following month.
  `test/presentationDataset.test.js` checks that the categories and scenarios hold on
  every day of a year.

Set the account's time zone first (Settings), because dates are computed from it. Run
from `backend/`.

Offline preview (no network, no credentials):

```bash
node scripts/seedPresentationDemo.js --offline --timezone America/Chicago
```

Dry run (signs in, reads only, reports what would be created or skipped):

```bash
node scripts/seedPresentationDemo.js --email you@example.com --api-url http://localhost:5001 --dry-run
```

Create the missing applications, then verify their scores through the API:

```bash
node scripts/seedPresentationDemo.js --email you@example.com --api-url http://localhost:5001
```

For production, use `--api-url https://job-application-management-and-prio.vercel.app
--allow-remote`, with or without `--dry-run`.

**Safety:**
- **Production guard.** Any host other than localhost needs https, `--allow-remote`, an
  interactive terminal and the host name typed at a confirmation prompt.
- **Credentials.** The password is read from a hidden prompt (or from piped stdin, for
  local URLs only). It and the access token stay in memory and are never printed or
  saved. `--password` and `--token` are refused.
- **No duplicates.** Every existing application is read first, following all pages. A
  row is skipped when the account already has the same company and position (case and
  spacing ignored), so reruns and retries after a partial failure are safe.
- **Create only.** The script only calls `POST /api/applications`. It never updates or
  deletes anything.
- **Report.** It prints created, skipped and failed rows, and exits with code 1 if any
  row failed.

### Known limitations

- **Every request reads all of the user's eligible applications.** Scores depend on
  the date, so they can't be stored and sorted in MongoDB; ranking happens in
  application memory. That's fine for personal-scale data (hundreds or thousands of
  applications). At much larger scale it would need an aggregation pipeline that
  computes the factors in MongoDB, or caching per reference day.
- **Day-based scores change at midnight in the user's time zone** (UTC until the user
  chooses one), so two requests either side of that midnight can rank differently.
  `scoring.referenceDate` and `scoring.timezone` show which day and zone were used.
- **The thresholds and weights are fixed** in code, as specified. They aren't
  learned or configurable per user.

## Interpreting API responses (frontend guide)

The API contract as of Milestone 3B (field-level `errors`, `expiresAt`, clearer
malformed-JSON and 404 messages; every existing field was kept):

1. **Use the HTTP status code to tell success from failure.**
   - Any `2xx` is success.
   - A failure is always `4xx` or `5xx` with the body
     `{ "status": "error", "message": "<human-readable text>" }`, plus an optional
     `errors` object on `400`.
   - A successful response has no `status` field (except `/api/health`, which
     returns `"status": "ok"`).
2. **Success bodies contain the data directly under a named key:**

   | Endpoint | Success body |
   | -------- | ------------ |
   | `POST /api/auth/register` (201) | `{ user }` |
   | `POST /api/auth/login` (200) | `{ token, tokenType, expiresIn, expiresAt, user }` |
   | `GET /api/auth/me` (200) | `{ user }` |
   | `POST /api/applications` (201) | `{ application }` |
   | `GET /api/applications` (200) | `{ applications, pagination }` |
   | `GET` / `PATCH /api/applications/:id` (200) | `{ application }` |
   | `DELETE /api/applications/:id` (204) | *no body*: don't call `response.json()` |

3. **Handle errors by status code:**

   | Status | Meaning for the UI |
   | ------ | ------------------ |
   | `400` | The input was rejected. If `errors` is present, show each message next to its form field (`errors.company`, `errors.interestLevel`, ...). Otherwise show `message`, e.g. for an empty update or malformed JSON. |
   | `401` | Not logged in, or the session has expired. Clear the stored token and send the user to the login page. (On `POST /api/auth/login`, `401` means wrong email or password.) |
   | `404` | The application doesn't exist, or belongs to someone else. Show "not found" and refresh the list. |
   | `409` | The email is already registered (registration only). |
   | `413` | The request body is too large (over 100 kB). |
   | `500` | Server problem. Show a generic "something went wrong, please try again". The message is always `Internal server error`. |

4. **Messages are written for people.** They are safe to display, and never contain
   stack traces, database details, submitted values or passwords.
5. **Use `expiresAt` from login** to know when the session ends without decoding the
   JWT.
6. **Network failures have no status code.** If the server is down, `fetch` rejects
   before any of the above applies, so handle that case too.

### Error responses

```json
{
  "status": "error",
  "message": "Validation failed: company is required. jobUrl must be a valid http or https URL.",
  "errors": {
    "company": "company is required.",
    "jobUrl": "jobUrl must be a valid http or https URL."
  }
}
```

- **`status`** is always `"error"`.
- **`message`** is always present. On validation errors it still starts with
  `Validation failed:` and lists every problem in one string, exactly as before.
- **`errors`** is optional and only appears on `400` validation responses where a
  specific field is at fault. Each key is a field name and each value is that field's
  first problem.
  - Request body fields: `name`, `email`, `password`, `company`, `status`, … Unknown
    or protected fields are keyed by their own name, e.g.
    `"salary": "Unknown field: salary."` or `"user": "user cannot be set by the client."`.
  - Query parameters: `page`, `limit`, or an unknown parameter's name.
  - The URL ID: `id`.
- **When `errors` is absent:**
  - 400s with no single field at fault: an empty update body
    (`Request body must contain at least one field to update.`), a body that isn't a
    JSON object, or malformed JSON (`Request body must be valid JSON.`);
  - every `401`, `404`, `409`, `413` and `500`.
- **Never echoed back:** submitted values (including passwords), parser details and
  query strings.

## Performance, scalability and security (Milestone 7A.2)

The full write-up, with measurements, is in
[docs/architecture.md](docs/architecture.md). In short:

- **Server-side aggregation.** The dashboard, Priorities, Action Center and Calendar no
  longer download every application (they used to read up to 10 × 100 records and stop
  at 1,000). Counts, rankings, action classification and calendar ranges are computed
  by the API over the full dataset; the browser receives one small page.
- **Measured (10,000-application test account, isolated test database):** dashboard
  22 requests / 1.8 MB / 15.2 s → 4 data requests / 36 KB / 0.45 s; Priorities 10
  requests / 8.6 s → 1 request / 14 KB / 0.33 s. Every count is now exact past 1,000.
- **Indexes:** `{ user, createdAt, _id }` (list, ranking), `{ user, followUpDate }` and
  `{ user, status, deadline }` (action/calendar date windows; covered stats).
- **Bundle:** route-level `React.lazy` for every page except login, register and the
  dashboard. Initial JavaScript 504 KB → 433 KB raw (148 → 135 KB gzip); the
  over-500 kB build warning is gone.
- **Security:** Helmet headers, an exact-origin CORS list, a 100 KB JSON body limit, login
  and registration rate limits (per account and per address), explicit `TRUST_PROXY`,
  and production configuration checks. See [docs/architecture.md](docs/architecture.md#6-security).
- **Outages:** reloading a protected page while the API is down keeps the session and
  shows a recovery screen instead of the login page (see
  [How authentication works](#how-authentication-works)).
- **Linting:** `npm run lint` in `frontend/` and `backend/`.

## Production readiness (Milestone 7A.3)

- **Deployment guide:** [docs/deployment.md](docs/deployment.md) covers MongoDB Atlas,
  the two Vercel projects (API and frontend), environment variables, order of
  operations, a smoke test, troubleshooting, rollback and a Render fallback. Steps that
  need you are marked **[manual]**.
- **Vercel configuration:** `frontend/vercel.json` (SPA rewrite to `index.html`,
  long-lived caching for hashed assets, `nosniff`, `X-Frame-Options: DENY`,
  `strict-origin-when-cross-origin`).
- **Node versions:** both `package.json` files declare `"engines": { "node": "22.x" }`
  (see the Milestone 7B.1 section below).
- **Accessibility:** an axe-core audit (WCAG 2.0/2.1/2.2 A and AA rules) plus keyboard
  checks on every page, dialog and sheet at 320–1440 px. Fixes: focus rings raised to
  80% opacity (WCAG 1.4.11), `--ink-faint` darkened to meet 4.5:1 text contrast,
  low-contrast month labels, calendar column headers, a missing screen-reader separator,
  and long text wrapping in sheets and lists. This is not a claim of full WCAG
  conformance; see the remaining finding in [docs/deployment.md](docs/deployment.md).
- **Performance methodology and raw results:** [docs/performance/](docs/performance/README.md).

## Production deployment (Vercel, Milestones 7B.1–7B.5)

**This is the actual production configuration.** Render is documented only as an
alternative backend host ([docs/deployment.md, appendix A](docs/deployment.md#appendix-a-render-fallback-for-the-backend)).
It is not used in production.

| | URL |
| --- | --- |
| Frontend | https://job-track-platform.vercel.app |
| API | https://job-application-management-and-prio.vercel.app (`/api/*` only) |
| Database | MongoDB Atlas M0 (AWS us-east-1), database `job_application_platform_prod` |

Production hosts both the frontend and the API on Vercel (Hobby), as **two projects
connected to this repository**:

| Project | Root Directory | Framework preset | Entry / output |
| --- | --- | --- | --- |
| API | `backend` | Express | `backend/index.js` → one Vercel Function |
| Frontend | `frontend` | Vite | `frontend/dist` (static) |

- **API entry point.** `backend/index.js` exports the Express app built by
  `src/serverless.js`. On the first `/api` request handled by a function instance, it
  connects to MongoDB (pool capped at 10 per instance) and ensures the indexes, once.
  Concurrent requests wait for the same attempt; a failure returns a safe `503` and the
  next request retries. `npm run dev` and `npm start` still use `src/server.js`,
  unchanged, which is also the Render fallback.
- **Environment variables.** API: `NODE_ENV`, `MONGODB_URI`, `MONGODB_DB_NAME`,
  `JWT_SECRET`, `FRONTEND_ORIGIN`, `TRUST_PROXY=1`, optional `HTTP_LOGGING`. Frontend:
  `VITE_API_BASE_URL`.
- **Region and runtime.** Functions run in `iad1` (Washington, D.C.), the Vercel region
  nearest the Atlas cluster in AWS `us-east-1`, on Node 22.
- **Trade-offs.** Rate limits are per function instance. Cold starts include the MongoDB
  handshake. Responses are capped at 4.5 MB. Atlas network access must allow
  `0.0.0.0/0`. Details are in [docs/deployment.md](docs/deployment.md) and
  [docs/architecture.md](docs/architecture.md#6a-serverless-deployment-milestone-7b1).
- **Tests.** `backend/test/serverless.test.js` (no database) and
  `backend/test/integration/serverless.integration.test.js` (`_test` database) cover
  initialization, connection reuse, concurrent cold starts, recovery after failures,
  safe `503`s, configuration validation, and authentication and authorization through
  the serverless handler.

**Note for existing development databases.** An interim index from this milestone,
`user_1_deadline_1`, was created by the running dev server and is no longer declared.
It is harmless but unused; to remove it, run in `mongosh` against your development
database: `db.jobapplications.dropIndex("user_1_deadline_1")`.

## Automated tests

### Backend tests

From `backend/`, run:

```bash
npm test
```

Tests use Node's built-in test runner and a temporary local HTTP port. They import
only the Express app, without loading `.env` or connecting to MongoDB Atlas.

- `test/app.test.js` covers health status and JSON, 404 responses, malformed JSON,
  browser CORS permissions, and OPTIONS preflight requests.
- `test/auth.test.js` makes real HTTP calls to the auth endpoints. The User model's
  database calls are swapped for an in-memory store that behaves like the unique
  email index, so bcrypt, JWT signing/verification, validation, and the routes and
  middleware all run for real. A random JWT secret is generated for each run.
- `test/authUnits.test.js` covers input validation, JWT secret checks, and the User
  schema (required fields, lowercase email, unique index, hidden hash).
- `test/applications.test.js` makes real HTTP calls to every application endpoint,
  covering authentication, validation, pagination, CRUD and ownership isolation. The
  JobApplication model's database calls are swapped for an in-memory store. That
  store:
  - matches only on the filter it receives;
  - **throws on any query without a `user` condition**;
  - runs real Mongoose schema validation on create and update.

  The suite also checks that every query included the caller's user ID, and that no
  JWT or secret was logged.
- `test/applicationUnits.test.js` covers the application validators (dates, IDs,
  pagination, strict types), the JobApplication schema and index, and how Mongoose
  errors are mapped to 400 responses.
- `test/responses.test.js` covers the response improvements:
  - field-level `errors` for auth, application, ID and pagination validation, and for
    Mongoose errors;
  - no `errors` key where no field is at fault, or on non-400 errors;
  - `expiresAt` matching the JWT `exp` claim;
  - the generic malformed-JSON message;
  - query-free 404 messages.
- `test/priorityScoring.test.js` (69 tests) unit-tests the pure scoring engine:
  - every deadline and follow-up range, at both edges;
  - missing, expired and overdue dates;
  - all five statuses and all five interest levels;
  - Rejected scoring 0;
  - the worked example and rounding at .5;
  - an exhaustive check that every score is an integer from 0 to 100;
  - category boundaries;
  - UTC calendar-day edges (23:59:59 vs 00:00, month, year and leap-day);
  - deterministic ranking with each tie-break.
- `test/priorities.test.js` (12 tests) makes real HTTP calls to
  `GET /api/applications/priorities` with a pinned clock and an in-memory store that
  throws on any query not scoped to a user. It covers:
  - authentication;
  - `/priorities` not being treated as an `:id`;
  - empty results and the exact response shape;
  - ranking order;
  - global ranking before pagination;
  - rejected applications excluded and `includeRejected`;
  - owner isolation, with a `user` query parameter rejected;
  - query validation;
  - scores never being written to the database.
- `test/timezone.test.js` (27 tests) covers Milestone 5C:
  - IANA validation: case fixing, aliases, and rejecting offsets, unknown names,
    injection-like strings and non-strings;
  - the User model validator and the UTC default for accounts without a preference;
  - the local calendar date for UTC, Chicago, New York, Los Angeles, Tokyo, Kolkata
    and Kiritimati;
  - zones ahead of UTC;
  - daylight-saving transitions (Chicago spring and fall, Sydney);
  - deadline and follow-up scores changing exactly at local midnight;
  - date-only values keeping their calendar date;
  - identical results for UTC users;
  - `PATCH /api/auth/me`: own account only, validators on, other fields rejected,
    401s;
  - the priorities metadata per time zone.
- `test/logging.test.js` covers Morgan request logging and server-error logging:
  - one colored line per request, with status, response time and size;
  - no query strings, passwords, JWTs, `Authorization` headers or cookies in the logs;
  - `HTTP_LOGGING` on/off and the defaults;
  - identical responses with logging on and off;
  - single, redacted 500 logs, and no logs for expected 4xx errors.
- `test/presentationDataset.test.js` (5 tests, Milestone 7C) checks the presentation
  dataset and its seeding script: the status mix, interest levels 1–5, valid API bodies,
  the same category distribution and all date scenarios on every day of a year, and the
  script's refusal of command-line credentials and non-https remote URLs.

### Frontend tests

From `frontend/`:

```bash
npm test
```

The tests use Vitest, React Testing Library and jsdom. No backend or database is
needed: `fetch` is replaced with a mock that answers like the real API.

- `api.test.js`:
  - base URL handling, JSON headers and the Bearer token;
  - `204` handling and non-JSON responses;
  - `ApiError` vs `NetworkError`, and timeouts;
  - no retries;
  - when the 401 handler runs;
  - no console logging.
- `tokenStorage.test.js`: sessionStorage save and load, expiry, corrupt data, and
  that only the token and expiry are stored.
- `Register.test.jsx`:
  - required fields, email and password rules, and password confirmation;
  - backend field errors and the 409 duplicate email;
  - loading state and duplicate-submit prevention;
  - network errors and the password visibility toggle.
- `Login.test.jsx`:
  - success, which stores the token and expiry and opens the dashboard;
  - invalid credentials;
  - required fields, loading state and network errors.
- `calendar.test.jsx` (23 tests):
  - grid maths: Sunday-first weeks with weekday alignment, outside days, month lengths,
    leap years (2024, 2028, 2000, 2100), 4- and 6-row months, year boundaries;
  - event eligibility: Saved-only deadlines, rejected excluded, two events per
    application, events beyond 7 days;
  - the route requiring login;
  - the initial month and today in the saved zone, even when the browser zone differs;
  - previous, next and Today, across years and to February 29, 2028, with no requests
    while navigating;
  - event colours, icons, labels and the legend;
  - overflow with "+N more", and the agenda listing every event;
  - filters across the whole month (previews, counts and agenda);
  - agenda details and per-type actions, the expired-deadline restrictions, and the
    empty day;
  - the details sheet;
  - reschedule and clear updating the grid;
  - a refresh after application changes;
  - a time zone change moving "today" and the month;
  - date-only values with the browser in Los Angeles;
  - keyboard navigation;
  - loading, error with retry, the empty note, 401, and the cap notice;
  - the responsive layout;
  - at local midnight: today moving, follow-ups turning overdue and deadlines
    expiring, then nothing after unmount.
- `actionCenter.test.jsx` (23 tests):
  - classification into overdue, today, upcoming (1–7 days), expired and later;
  - Saved-only deadlines, and rejected applications excluded;
  - an expired deadline never counted as upcoming or overdue;
  - sorting in every section;
  - each action counted once;
  - the dashboard list order and limit;
  - labels and calendar arithmetic;
  - the page: summary counts, card fields, type distinction, contextual buttons,
    expired-deadline wording, and the date in the saved zone;
  - empty, loading, network-error-with-retry and 401 states;
  - rescheduling with quick picks and typed dates (the exact PATCH body, and the card
    moving sections);
  - clearing with confirmation (Cancel focused, then `null` sent);
  - failed updates (500, 400 field error, network), with nothing changed or reloaded;
  - editing from a card refreshes the page;
  - time zones: the same instant is "Tomorrow" in Chicago and "Due today" in Tokyo;
  - local midnight moving actions between sections;
  - date-only values displayed as entered with the browser in Los Angeles;
  - the dashboard card: five items, order, link, empty state, and error with retry;
  - the responsive layout and the mobile navigation link.
- `timezone.test.jsx` (31 tests), with deterministic fake clocks:
  - browser time zone detection and validation;
  - next local midnight, including 23- and 25-hour days and a skipped midnight;
  - the refresh hook:
    - midnight scheduling and rescheduling;
    - time zone changes;
    - tab visibility only when the date changed;
    - reconnect;
    - no refresh while one is running;
    - timer and listener cleanup;
  - in the app:
    - a real midnight refresh on the Priorities page, with no polling afterwards;
    - a midnight refresh of the dashboard's Top priorities ("due today" becoming "overdue");
    - no requests after leaving the page (timers and listeners removed);
    - tab-return and reconnect refreshes;
    - refreshes after create, update and delete, with simultaneous triggers
      merged;
    - stale responses ignored;
    - consistent multi-page reads across midnight;
  - Settings: loading, changing and saving, and server errors;
  - the one-time suggestion: no save without a click, "Use …" and "Keep UTC", and
    hidden when not needed;
  - date-only values showing as entered with the browser in Los Angeles, Chicago and
    Tokyo, in the list, details, edit value and priorities.
- `priorities.test.jsx` (28 tests), against an in-memory priorities backend in the
  real response shape:
  - rendering: backend order and global ranks, every field, the most relevant
    explanation;
  - the score shown as text plus a bar of matching width;
  - category names and colours;
  - warnings, including an overdue follow-up on a Medium item;
  - summary cards from the server's `summary`, not the visible page;
  - one request per view with page, filters and size sent to the server; more than
    1,000 applications paged to rank #1,200 with no cap notice; a malformed response;
  - the breakdown: factor scores, weights, contributions, total, explanations,
    formula, the rejected override, and opening the existing details sheet;
  - category and status filters across all pages, Include rejected, URL filters and
    Reset;
  - pagination totals and ranks on every page, and a page past the end;
  - loading, empty, filtered-empty, 500 with retry, and 401 back to login;
  - the route requiring authentication;
  - responsive classes and the mobile navigation link;
  - dashboard Top priorities: one `limit=5` request, the fields, the link, and error
    with retry;
  - the insight helpers.
- The read endpoints are faked by `src/test/fakeReadApi.js`, which follows the backend
  contracts (rank → filter → page, action sections, calendar ranges).
- `bulkCreate.test.jsx` (16 tests) covers bulk entry:
  - opening it from the Applications page;
  - three numbered rows with defaults;
  - adding rows up to 20, and removing and renumbering them;
  - the responsive grid;
  - per-row validation: nothing sent while invalid, focus on the first error, URL
    checks, removing empty rows;
  - the exact POST payload;
  - sequential creation with progress (at most one request in flight);
  - partial failures with backend field errors;
  - retry sending only failed rows, never created ones;
  - duplicate-submit prevention;
  - 401 stopping the batch;
  - the route requiring authentication.
- `applicationManagement.test.jsx` (31 tests), against an in-memory backend that
  follows the real contract, with `:id` routes:
  - details, including "Not set" fields and 404 handling;
  - editing:
    - pre-filled values;
    - only changed fields sent;
    - status updates;
    - `null` to clear;
    - no-change notice;
    - client and backend validation;
    - page kept;
    - 404 on load or save;
    - 401;
  - deleting:
    - named confirmation and Cancel focus;
    - Cancel and Escape;
    - disabled while the request runs;
    - last item on a page;
    - the empty state;
    - 404, network failure and 401;
  - statistics:
    - real counts from `GET /api/applications/stats`;
    - more than 1,000 applications: one aggregate request and one 3-item page, exact
      counts, no cap notice;
    - a refresh after an application changes elsewhere;
    - empty state, error with retry, and 401;
  - focus returning to the button that opened each dialog.
- `applications.test.jsx` (30 tests):
  - loading, empty and listing states;
  - every field and status badge;
  - responsive table and cards;
  - pagination: next/previous, URL page, a page past the end, disabled buttons, one
    request per page;
  - errors: network with retry, 500, unexpected shape, 400, 401 back to login;
  - the form: fields, defaults, required markers, Cancel and Escape;
  - client validation, exact POST payload, refresh and return to page 1;
  - backend field errors beside inputs;
  - duplicate-submit prevention;
  - network and 401 during save;
  - the dashboard's Add application flow.
- `authFlow.test.jsx`:
  - protected and guest route redirects, and the not-found page;
  - session initialization through `/api/auth/me` (valid token, 401, deleted
    account, expired session);
  - outages: the recovery screen instead of a redirect, the session kept, Try again,
    automatic retry when back online, Log out, 500/502/503 kept apart from 401, and a
    session that expired during the outage;
  - lazy-loaded pages showing the app-shell fallback;
  - logout;
  - automatic logout at `expiresAt`;
  - a dashboard shell with no fake data;
  - Priorities in the sidebar as a link.

### Integration tests (optional, real database)

These run against a real MongoDB server:

- `test/integration/aggregates.integration.test.js` inserts **1,200 applications** for
  one user (plus another user's data) and checks `/stats`, `/priorities` (totals, first
  and last ranks, a category filter with global ranks, the summary), `/actions` counts
  and `/calendar` ranges against an independent brute-force calculation, owner
  isolation, and that the date-window query uses the `user_1_followUpDate_1` and
  `user_1_status_1_deadline_1` indexes.
- `test/integration/auth.integration.test.js` runs register → login → `me` → delete,
  and checks that the database rejects concurrent duplicate registrations.
- `test/integration/applications.integration.test.js` runs the full CRUD lifecycle
  and checks:
  - pagination order;
  - `$unset` behaviour;
  - that update validators run in the database path;
  - the owner-scoped index;
  - ownership isolation between two users.
- `test/integration/priorities.integration.test.js` scores real stored applications,
  with dates relative to today in UTC. It checks:
  - authentication;
  - ranking order and categories;
  - expired-deadline and overdue explanations;
  - rejected applications excluded by default and included on request;
  - pagination of the global ranking;
  - isolation between two users;
  - that no priority field is ever stored;
  - the time zone preference (Milestone 5C):
    - a registered account has no stored `timezone` and reports the UTC default;
    - `PATCH /api/auth/me` stores only that user's zone, and an invalid zone is
      rejected;
    - the priorities `referenceDate` matches today in Chicago;
    - the stored application record is byte-for-byte unchanged;
  - follow-up rescheduling and clearing (Milestone 6A):
    - the new date is stored as a calendar date;
    - `null` removes the field from the document, leaving other fields untouched;
    - the priority factors report no follow-up;
    - another user gets 404.

- `test/integration/serverless.integration.test.js` runs the Vercel serverless handler
  against the real database. It checks that concurrent first requests share one
  connection with a pool of 10, that the indexes exist, and register, login, `/me`
  and cross-user 404s through the handler.

Safeguards:
- **They're skipped unless `TEST_MONGODB_URI` is set.** They never read `MONGODB_URI`
  or `.env` themselves.
- They refuse to run unless the database name ends in `_test` (the default is
  `job_application_platform_test`).
- They only create users with `@integration-test.invalid` emails, and afterwards delete
  only the users from their own run and the applications those users own.

```bash
TEST_MONGODB_URI="<connection string for a test cluster or local MongoDB>" npm run test:integration
```

You can reuse your Atlas cluster: the tests then write to the separate
`job_application_platform_test` database, never to `job_application_platform`. To
reuse the URI from your `.env` without typing it or printing it, run this from
`backend/`:

```bash
TEST_MONGODB_URI="$(node -e "process.stdout.write(require('dotenv').parse(require('fs').readFileSync('.env')).MONGODB_URI)")" npm run test:integration
```

Don't paste the connection string anywhere it could be recorded.

CORS permits browser access from the origins listed in `FRONTEND_ORIGIN` only, with
no credential support. A disallowed origin receives no `Access-Control-Allow-Origin`
header, so the browser blocks response access. CORS is a browser policy, not authentication;
clients such as curl can still access the API without an Origin header.
