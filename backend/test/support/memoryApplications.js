// In-memory stand-in for the JobApplication queries used by the read endpoints
// (priorities, actions, calendar, stats), for HTTP tests that run without MongoDB.
//
// Supports what the services use: find(filter) returning a chainable query
// (select, lean, sort, skip, limit, then), exists(filter) and an aggregate
// pipeline of $match + $group by status. Filters support equality, $ne, $in,
// $lt, $lte, $gt, $gte and a top-level $or. Every filter must be scoped to a
// user, as in production; an unscoped query throws.

const mongoose = require('mongoose');

const value = (v) => (v instanceof Date ? v.getTime() : v instanceof mongoose.Types.ObjectId ? v.toString() : v);

function matchCondition(actual, condition) {
  const isOperatorObject =
    condition && typeof condition === 'object' && !(condition instanceof Date) && !(condition instanceof mongoose.Types.ObjectId) && Object.keys(condition).every((k) => k.startsWith('$'));
  if (!isOperatorObject) return String(value(actual)) === String(value(condition));
  const a = value(actual);
  return Object.entries(condition).every(([op, expected]) => {
    const e = value(expected);
    switch (op) {
      case '$ne':
        return e === null ? a !== null && a !== undefined : String(a) !== String(e);
      case '$in':
        return expected.map((x) => String(value(x))).includes(String(a));
      case '$lt':
        return a !== undefined && a !== null && a < e;
      case '$lte':
        return a !== undefined && a !== null && a <= e;
      case '$gt':
        return a !== undefined && a !== null && a > e;
      case '$gte':
        return a !== undefined && a !== null && a >= e;
      default:
        throw new Error(`Unsupported operator in test store: ${op}`);
    }
  });
}

function matches(doc, filter) {
  return Object.entries(filter).every(([key, condition]) =>
    key === '$or' ? condition.some((branch) => matches(doc, branch)) : matchCondition(doc[key], condition)
  );
}

function project(object, spec) {
  if (!spec) return object;
  const fields = spec.split(/\s+/).filter(Boolean);
  if (fields.every((f) => f.startsWith('-'))) {
    const copy = { ...object };
    for (const f of fields) delete copy[f.slice(1)];
    return copy;
  }
  return Object.fromEntries(Object.entries(object).filter(([k]) => k === '_id' || fields.includes(k)));
}

/**
 * Installs the mocks. `store` is an array of JobApplication documents (created
 * with `new JobApplication(...)`); every filter passed to the model is pushed
 * to `queries` so tests can assert on how the database was queried.
 */
function installMemoryApplications({ JobApplication, mock, store, queries }) {
  const scoped = (filter) => {
    queries.push(filter);
    if (!filter || filter.user === undefined) throw new Error('Unscoped query');
    return store.filter((doc) => matches(doc, filter));
  };

  mock.method(JobApplication, 'find', (filter) => {
    let selectSpec = null;
    let isLean = false;
    let skip = 0;
    let limit = Infinity;
    const query = {
      select(spec) { selectSpec = spec; return query; },
      lean() { isLean = true; return query; },
      sort() { return query; },
      skip(n) { skip = n; return query; },
      limit(n) { limit = n; return query; },
      then(resolve, reject) {
        try {
          const docs = scoped(filter).slice(skip, skip + limit);
          resolve(isLean ? docs.map((doc) => project(doc.toObject(), selectSpec)) : docs);
        } catch (err) {
          reject(err);
        }
      },
    };
    return query;
  });

  mock.method(JobApplication, 'exists', async (filter) => {
    const found = scoped(filter)[0];
    return found ? { _id: found._id } : null;
  });

  mock.method(JobApplication, 'aggregate', async (pipeline) => {
    const match = pipeline.find((stage) => stage.$match).$match;
    const counts = new Map();
    for (const doc of scoped(match)) counts.set(doc.status, (counts.get(doc.status) ?? 0) + 1);
    return [...counts].map(([status, count]) => ({ _id: status, count }));
  });
}

module.exports = { installMemoryApplications, matches };
