const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { RATE_LIMITS } = require('../config/security');
const { normalizeEmail } = require('../validators/authValidators');

const TOO_MANY = 'Too many attempts. Please wait a few minutes and try again.';

function limiter({ windowMs, limit }, options = {}) {
  return rateLimit({
    windowMs,
    limit,
    // RateLimit / RateLimit-Policy headers (IETF draft 8) and Retry-After; no legacy X-RateLimit-*.
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Same JSON shape as every other error; no internal details.
    handler: (req, res, next, opts) => res.status(opts.statusCode).json({ status: 'error', message: TOO_MANY }),
    ...options,
  });
}

/**
 * Rate limiters for the unauthenticated auth endpoints. `limits` overrides the
 * defaults (tests use small limits). Keys use the client IP as Express resolves
 * it (see TRUST_PROXY), with IPv6 addresses grouped by /56 subnet so one
 * client can't rotate through its own addresses.
 */
function createAuthRateLimiters(limits = RATE_LIMITS) {
  return {
    loginPerAccount: limiter(limits.loginPerAccount, {
      // Only failed attempts (4xx/5xx) count against the account.
      skipSuccessfulRequests: true,
      keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${typeof req.body?.email === 'string' ? normalizeEmail(req.body.email) : ''}`,
    }),
    loginPerIp: limiter(limits.loginPerIp),
    register: limiter(limits.register),
  };
}

module.exports = { createAuthRateLimiters, TOO_MANY };
