// HTTP security settings read from the environment. Every parser throws on an
// invalid value, so a misconfigured deployment fails at startup (loadConfig)
// instead of running with a weaker setting.

const DEV_FRONTEND_ORIGIN = 'http://localhost:5173';

// JSON request bodies larger than this are rejected with 413 before parsing.
// The largest legitimate body is one application with 5,000-character notes.
const JSON_BODY_LIMIT = '100kb';

// Brute-force protection for the unauthenticated auth endpoints (per process;
// see README "Security controls" for multi-instance deployments).
const RATE_LIMITS = Object.freeze({
  // Failed logins for one email from one IP address. Successful logins don't count.
  loginPerAccount: { windowMs: 15 * 60 * 1000, limit: 10 },
  // All login attempts from one IP address, across every email (password spraying).
  loginPerIp: { windowMs: 15 * 60 * 1000, limit: 100 },
  // Account creation from one IP address.
  register: { windowMs: 60 * 60 * 1000, limit: 20 },
});

const isProduction = (env) => env.NODE_ENV === 'production';

/**
 * FRONTEND_ORIGIN: one origin, or several separated by commas, e.g.
 * "https://app.example.com,https://www.example.com". Each must be an exact
 * http(s) origin (no path, no trailing slash, no wildcard). Required in
 * production; defaults to the Vite dev server otherwise.
 */
function parseAllowedOrigins(env = process.env) {
  const raw = (env.FRONTEND_ORIGIN ?? '').trim();
  if (!raw) {
    if (isProduction(env)) throw new Error('FRONTEND_ORIGIN must be set in production (the exact origin of the deployed frontend).');
    return [DEV_FRONTEND_ORIGIN];
  }
  return raw.split(',').map((entry) => {
    const origin = entry.trim();
    let url;
    try {
      url = new URL(origin);
    } catch {
      throw new Error(`Invalid FRONTEND_ORIGIN entry "${origin}". Use an origin such as https://app.example.com.`);
    }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin) {
      throw new Error(`Invalid FRONTEND_ORIGIN entry "${origin}". Use an exact origin with no path or trailing slash, such as https://app.example.com.`);
    }
    return origin;
  });
}

/**
 * TRUST_PROXY: how many reverse proxies (load balancer, PaaS router) sit in
 * front of the API. 0 or unset = none, so the client address is the TCP peer
 * and X-Forwarded-For is ignored. Set it to the real number of hops when
 * deployed behind a proxy, otherwise every client shares the proxy's address
 * for rate limiting. "true" is refused: it would trust X-Forwarded-For sent by
 * anyone, letting a client choose its own rate-limit key.
 */
function parseTrustProxy(env = process.env) {
  const raw = (env.TRUST_PROXY ?? '').trim();
  if (raw === '' || raw === '0' || raw.toLowerCase() === 'false') return false;
  if (/^[1-9]\d{0,1}$/.test(raw)) return Number(raw);
  throw new Error(`Invalid TRUST_PROXY value "${raw}". Use the number of trusted proxy hops (e.g. 1), or 0 for none.`);
}

module.exports = { parseAllowedOrigins, parseTrustProxy, JSON_BODY_LIMIT, RATE_LIMITS, DEV_FRONTEND_ORIGIN };
