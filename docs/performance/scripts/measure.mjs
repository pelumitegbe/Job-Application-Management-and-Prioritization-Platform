// Replays each page's API request pattern and reports requests, records, bytes and time.
// Usage: node measure.mjs <apiBase> <usersJson> <before|after> [runs]
// "before" = the request pattern of the code before Milestone 7A.2; "after" = the new pattern.
import fs from 'node:fs';

const [apiBase, usersJson, mode, runsArg] = process.argv.slice(2);
const RUNS = Number(runsArg || 5);
const { users } = JSON.parse(fs.readFileSync(usersJson, 'utf8'));

async function login(u) {
  const res = await fetch(`${apiBase}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password: u.password }) });
  if (!res.ok) throw new Error(`login ${res.status}`);
  return (await res.json()).token;
}

function countRecords(body) {
  if (!body) return 0;
  let n = 0;
  if (Array.isArray(body.applications)) n += body.applications.length;
  if (Array.isArray(body.events)) n += body.events.length;
  if (body.sections) for (const s of Object.values(body.sections)) n += s.actions.length;
  return n;
}

async function get(token, p, acc) {
  const t0 = performance.now();
  const res = await fetch(`${apiBase}${p}`, { headers: { Authorization: `Bearer ${token}` } });
  const text = await res.text();
  const ms = performance.now() - t0;
  if (!res.ok) throw new Error(`${p} -> ${res.status} ${text.slice(0, 200)}`);
  const body = text ? JSON.parse(text) : null;
  acc.requests += 1;
  acc.bytes += Buffer.byteLength(text);
  acc.records += countRecords(body);
  acc.serial.push({ p, ms });
  return body;
}

// Sequential paginated loader with the old 10-page cap.
async function allPages(token, base, acc) {
  for (let page = 1; page <= 10; page += 1) {
    const body = await get(token, `${base}${base.includes('?') ? '&' : '?'}page=${page}&limit=100`, acc);
    if (!body.pagination.hasNextPage) break;
  }
}

const today = new Date().toISOString().slice(0, 10);
function gridRange() {
  const [y, m] = today.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lead = first.getUTCDay();
  const daysIn = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = Math.ceil((lead + daysIn) / 7) * 7;
  const from = new Date(Date.UTC(y, m - 1, 1 - lead)).toISOString().slice(0, 10);
  const to = new Date(Date.UTC(y, m - 1, 1 - lead + cells - 1)).toISOString().slice(0, 10);
  return { from, to };
}

const SCENARIOS = {
  before: {
    dashboard: (t, acc) => Promise.all([
      get(t, '/api/auth/me', acc),
      allPages(t, '/api/applications', acc),
      get(t, '/api/applications/priorities?page=1&limit=5', acc),
      allPages(t, '/api/applications/priorities?includeRejected=true', acc),
    ]),
    priorities: (t, acc) => allPages(t, '/api/applications/priorities?includeRejected=true', acc),
    actions: (t, acc) => allPages(t, '/api/applications/priorities?includeRejected=true', acc),
    calendar: (t, acc) => allPages(t, '/api/applications/priorities?includeRejected=true', acc),
  },
  after: {
    dashboard: (t, acc) => Promise.all([
      get(t, '/api/auth/me', acc),
      get(t, '/api/applications/stats', acc),
      get(t, '/api/applications?page=1&limit=3', acc),
      get(t, '/api/applications/priorities?page=1&limit=5', acc),
      get(t, '/api/applications/actions?limit=5', acc),
    ]),
    priorities: (t, acc) => get(t, '/api/applications/priorities?page=1&limit=10&includeRejected=false', acc),
    actions: (t, acc) => get(t, '/api/applications/actions?limit=20', acc),
    calendar: (t, acc) => { const { from, to } = gridRange(); return get(t, `/api/applications/calendar?from=${from}&to=${to}`, acc); },
  },
};

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

for (const u of users) {
  const token = await login(u);
  console.log(`\n=== ${mode}: user with ${u.count} applications`);
  for (const [name, run] of Object.entries(SCENARIOS[mode])) {
    const walls = [];
    let last;
    for (let i = 0; i < RUNS; i += 1) {
      const acc = { requests: 0, bytes: 0, records: 0, serial: [] };
      const t0 = performance.now();
      await run(token, acc);
      walls.push(performance.now() - t0);
      last = acc;
    }
    console.log(`${name.padEnd(10)} requests=${String(last.requests).padStart(2)} records=${String(last.records).padStart(5)} bytes=${(last.bytes / 1024).toFixed(1).padStart(8)} KiB  median wall=${median(walls).toFixed(0).padStart(5)} ms (n=${RUNS})`);
  }
}
