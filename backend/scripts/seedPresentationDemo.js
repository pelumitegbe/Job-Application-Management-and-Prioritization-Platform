#!/usr/bin/env node
// Seeds the 30-application presentation dataset (scripts/presentation/dataset.js)
// into an EXISTING account through the public HTTP API: the same validation,
// ownership and authentication as the web app. It never connects to a database.
//
// Usage (from backend/):
//   node scripts/seedPresentationDemo.js --offline [--timezone America/Chicago]
//       Preview only: no network, no credentials. Prints the dataset with the scores
//       the real scoring module gives today in that time zone.
//   node scripts/seedPresentationDemo.js --email you@example.com --dry-run [--api-url URL]
//       Signs in, reads the account's time zone and existing applications (GET only),
//       and reports what would be created or skipped. Writes nothing.
//   node scripts/seedPresentationDemo.js --email you@example.com [--api-url URL]
//       Creates the missing demo applications, then verifies their scores via the API.
//
// --api-url defaults to http://localhost:5001. Any host other than localhost/127.0.0.1/::1
// is treated as production: it must use https, needs --allow-remote, and you must type
// the host name at an interactive confirmation prompt.
//
// Safety:
//   * The password is read from a masked prompt (or, for local URLs only, from piped
//     stdin). It and the access token are kept in memory only: never printed, logged,
//     written to disk or passed on the command line.
//   * Only POST /api/applications is used to write. Nothing is ever updated or deleted.
//   * Before inserting, every existing application is fetched (all pages). A demo row
//     is skipped when the account already has an application with the same company and
//     position (case-insensitive), so reruns and retries after a partial failure never
//     create duplicates. POSTs are not retried automatically: rerun the script instead.

const readline = require('node:readline');
const { buildPresentationDataset, naturalKey } = require('./presentation/dataset');
const { scoreApplication } = require('../src/services/priorityScoring');
const { calendarDateInTimeZone, isValidTimeZone } = require('../src/utils/timezone');
const { validateCreateApplication } = require('../src/validators/applicationValidators');

const DEFAULT_API_URL = 'http://localhost:5001';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const PAGE_LIMIT = 100;
const REQUEST_TIMEOUT_MS = 20000;

class UsageError extends Error {}

// ---------------------------------------------------------------- arguments

function parseArgs(argv) {
  const options = { apiUrl: DEFAULT_API_URL, dryRun: false, offline: false, allowRemote: false, timezone: null, email: null };
  const takesValue = { '--api-url': 'apiUrl', '--email': 'email', '--timezone': 'timezone' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--offline') options.offline = true;
    else if (arg === '--allow-remote') options.allowRemote = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (takesValue[arg]) {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new UsageError(`${arg} needs a value.`);
      options[takesValue[arg]] = value;
      i += 1;
    } else if (arg === '--password' || arg === '--token') {
      throw new UsageError(`${arg} is not accepted: credentials are never passed on the command line. You will be prompted.`);
    } else throw new UsageError(`Unknown argument: ${arg}`);
  }
  return options;
}

/** Normalizes the API URL to its origin (a trailing "/api" is accepted and removed). */
function parseApiUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new UsageError(`--api-url is not a valid URL: ${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UsageError('--api-url must use http or https.');
  if (url.username || url.password) throw new UsageError('--api-url must not contain credentials.');
  if (url.search || url.hash || !/^\/?(api\/?)?$/.test(url.pathname)) {
    throw new UsageError('--api-url must be the API origin, e.g. https://api.example.com (optionally ending in /api).');
  }
  const isLocal = LOCAL_HOSTS.has(url.hostname);
  if (!isLocal && url.protocol !== 'https:') throw new UsageError('Remote API URLs must use https.');
  return { origin: url.origin, host: url.host, isLocal };
}

// ---------------------------------------------------------------- terminal input

function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
  return new Promise((resolve) => rl.question(question, (answer) => { rl.close(); resolve(answer); }));
}

/** Reads a line without echoing it (TTY only). Ctrl+C aborts. */
function askHidden(question) {
  return new Promise((resolve, reject) => {
    const { stdin } = process;
    process.stderr.write(question);
    let value = '';
    const finish = (err) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      process.stderr.write('\n');
      if (err) reject(err); else resolve(value);
    };
    const onData = (chunk) => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return finish();
        if (ch === '\u0003') return finish(new UsageError('Cancelled.'));
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

/** Reads the first line of piped stdin (non-interactive use against a LOCAL API only). */
async function readPipedLine() {
  let data = '';
  for await (const chunk of process.stdin) data += chunk;
  return data.split(/\r?\n/)[0];
}

async function readPassword(api) {
  if (process.stdin.isTTY) return askHidden('Password (input hidden): ');
  if (!api.isLocal) throw new UsageError('A remote API requires an interactive terminal for the password prompt.');
  return readPipedLine();
}

async function confirmRemote(api, options) {
  if (api.isLocal) return;
  if (!options.allowRemote) {
    throw new UsageError(`${api.host} is not a local API. Re-run with --allow-remote to target production.`);
  }
  if (!process.stdin.isTTY) throw new UsageError('Writing to or reading from a remote API requires an interactive terminal.');
  const action = options.dryRun ? 'READ (dry run, no writes)' : 'CREATE APPLICATIONS IN';
  process.stderr.write(`\n*** PRODUCTION: this will ${action} the account ${options.email} at ${api.origin} ***\n`);
  const typed = (await ask(`Type the host name (${api.host}) to continue: `)).trim();
  if (typed !== api.host) throw new UsageError('Host name did not match. Nothing was done.');
}

// ---------------------------------------------------------------- HTTP

function createClient(origin) {
  let token = null; // in memory only
  async function request(method, path, body) {
    let res;
    try {
      res = await fetch(`${origin}${path}`, {
        method,
        headers: { Accept: 'application/json', ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (err) {
      const error = new Error(`network error (${err.name === 'TimeoutError' ? 'timed out' : err.cause?.code || err.message})`);
      error.network = true;
      throw error;
    }
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
    if (!res.ok) {
      const error = new Error(`HTTP ${res.status}${json?.message ? `: ${json.message}` : ''}`);
      error.status = res.status;
      error.details = json?.errors;
      throw error;
    }
    return json;
  }
  return {
    request,
    async login(email, password) {
      const result = await request('POST', '/api/auth/login', { email, password });
      if (!result?.token) throw new Error('Login response did not contain a token.');
      token = result.token;
      return result.user;
    },
  };
}

/** Every application of the account, following pagination to the end. */
async function fetchAllApplications(client) {
  const all = [];
  for (let page = 1; ; page += 1) {
    const { applications, pagination } = await client.request('GET', `/api/applications?page=${page}&limit=${PAGE_LIMIT}`);
    all.push(...applications);
    if (!pagination?.hasNextPage) {
      if (pagination && all.length !== pagination.total) throw new Error(`Expected ${pagination.total} applications but read ${all.length}; the list changed while reading. Rerun.`);
      return all;
    }
  }
}

/** Every ranked application including rejected ones, with the server's reference date. */
async function fetchAllPriorities(client) {
  const items = [];
  let referenceDate = null;
  for (let page = 1; ; page += 1) {
    const result = await client.request('GET', `/api/applications/priorities?page=${page}&limit=${PAGE_LIMIT}&includeRejected=true`);
    items.push(...result.applications);
    referenceDate = result.scoring?.referenceDate ?? referenceDate;
    if (!result.pagination?.hasNextPage) return { items, referenceDate };
  }
}

// ---------------------------------------------------------------- dataset preview

function plannedRows(today) {
  const reference = new Date(`${today}T00:00:00.000Z`);
  return buildPresentationDataset(today).map(({ key, body }) => {
    const validation = validateCreateApplication(body);
    if (validation.errors.length) throw new Error(`Dataset row ${key} is invalid: ${validation.errors.join(' ')}`);
    return { key, body, priority: scoreApplication(validation.value, reference) };
  });
}

function printTable(rows, extraColumn) {
  const header = ['key', 'company', 'status', 'deadline', 'follow-up', 'int', 'score', 'category', ...(extraColumn ? [extraColumn.title] : [])];
  const lines = rows.map((r) => [
    r.key, r.body.company, r.body.status, r.body.deadline ?? '-', r.body.followUpDate ?? '-', String(r.body.interestLevel),
    String(r.priority.score), r.priority.category, ...(extraColumn ? [extraColumn.value(r)] : []),
  ]);
  const widths = header.map((h, i) => Math.max(h.length, ...lines.map((l) => l[i].length)));
  const fmt = (cells) => cells.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd();
  console.log(fmt(header));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const l of lines) console.log(fmt(l));
}

function printCategorySummary(rows) {
  const counts = {};
  for (const r of rows) counts[r.priority.category] = (counts[r.priority.category] || 0) + 1;
  console.log(`\nCategories: ${['Critical', 'High', 'Medium', 'Low', 'No action'].map((c) => `${c} ${counts[c] || 0}`).join(', ')}`);
}

// ---------------------------------------------------------------- main

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(require('node:fs').readFileSync(__filename, 'utf8').split('\n').slice(1, 30).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
    return 0;
  }

  if (options.offline) {
    const timezone = options.timezone || 'America/Chicago';
    if (!isValidTimeZone(timezone)) throw new UsageError(`Unknown time zone: ${timezone}`);
    const today = calendarDateInTimeZone(new Date(), timezone);
    console.log(`Offline preview for ${today} (${timezone}). No network requests were made.\n`);
    const rows = plannedRows(today).sort((a, b) => b.priority.score - a.priority.score);
    printTable(rows);
    printCategorySummary(rows);
    return 0;
  }

  if (options.timezone) throw new UsageError('--timezone applies to --offline only; online runs use the account\'s configured time zone.');
  if (!options.email) throw new UsageError('--email is required (or use --offline).');
  const api = parseApiUrl(options.apiUrl);
  await confirmRemote(api, options);

  const client = createClient(api.origin);
  const password = await readPassword(api);
  if (!password) throw new UsageError('No password entered.');
  await client.login(options.email, password);
  // The password is not needed after login; the token stays inside the client.

  const { user } = await client.request('GET', '/api/auth/me');
  const timezone = user.timezone;
  const today = calendarDateInTimeZone(new Date(), timezone);
  console.log(`Signed in to ${api.origin}. Account time zone: ${timezone} (${user.timezoneSource}); local date ${today}.`);

  const rows = plannedRows(today);
  const existing = await fetchAllApplications(client);
  const existingKeys = new Set(existing.map(naturalKey));
  console.log(`The account has ${existing.length} existing application(s).`);

  const toCreate = rows.filter((r) => !existingKeys.has(naturalKey(r.body)));
  const skipped = rows.filter((r) => existingKeys.has(naturalKey(r.body)));
  console.log(`Plan: create ${toCreate.length}, skip ${skipped.length} (same company and position already present).\n`);
  printTable([...rows].sort((a, b) => b.priority.score - a.priority.score), {
    title: 'action', value: (r) => (existingKeys.has(naturalKey(r.body)) ? 'skip (exists)' : 'create'),
  });
  printCategorySummary(rows);

  if (options.dryRun) {
    console.log('\nDry run: nothing was created.');
    return 0;
  }

  const created = [];
  const failed = [];
  for (const row of toCreate) {
    try {
      await client.request('POST', '/api/applications', row.body);
      created.push(row);
      console.log(`  created  ${row.key}  ${row.body.company} - ${row.body.position}`);
    } catch (err) {
      failed.push({ row, err });
      console.log(`  FAILED   ${row.key}  ${row.body.company} - ${row.body.position}: ${err.message}`);
      if (err.status === 401) {
        console.log('  Session is no longer valid; stopping. Rerun the script to continue.');
        break;
      }
    }
  }
  const notAttempted = toCreate.length - created.length - failed.length;

  console.log(`\nResult: ${created.length} created, ${skipped.length} skipped (already present), ${failed.length} failed${notAttempted ? `, ${notAttempted} not attempted` : ''}.`);
  if (failed.some(({ err }) => err.network)) {
    console.log('Note: a request that failed with a network error may still have been saved. Rerunning is safe: existing rows are skipped.');
  }

  // Verify the scores the deployed scoring engine reports for the demo rows.
  const { items, referenceDate } = await fetchAllPriorities(client);
  const byKey = new Map(items.map((item) => [naturalKey(item), item]));
  if (referenceDate && referenceDate !== today) console.log(`Warning: the server's reference date is ${referenceDate}, the script used ${today} (midnight passed during the run?).`);
  let matches = 0;
  const mismatches = [];
  for (const row of rows) {
    const item = byKey.get(naturalKey(row.body));
    if (!item) continue;
    if (item.priority.score === row.priority.score && item.priority.category === row.priority.category) matches += 1;
    else mismatches.push(`${row.key} ${row.body.company}: expected ${row.priority.score} ${row.priority.category}, API ${item.priority.score} ${item.priority.category}`);
  }
  console.log(`Verification: ${matches} of ${rows.length} demo applications have the expected score and category.`);
  for (const m of mismatches) console.log(`  differs: ${m}${skipped.length ? ' (a pre-existing application with the same company and position?)' : ''}`);

  return failed.length || notAttempted ? 1 : 0;
}

if (require.main === module) {
  main().then(
    (code) => { process.exitCode = code; },
    (err) => {
      console.error(err instanceof UsageError ? err.message : `Error: ${err.message}`);
      process.exitCode = err instanceof UsageError ? 2 : 1;
    }
  );
}

module.exports = { parseArgs, parseApiUrl, plannedRows };
