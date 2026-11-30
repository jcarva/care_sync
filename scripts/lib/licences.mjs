/**
 * Licence policy check over the npm lockfile. Pure functions: no file access.
 * Fails closed: anything that cannot be parsed or recognised is a problem.
 */

const TOKEN = /\s*(\(|\)|[^\s()]+)/y;

/** Splits an SPDX expression into tokens. */
function tokenise(text) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const match = TOKEN.exec(text);
    if (!match) break;
    tokens.push(match[1]);
  }
  return tokens;
}

/**
 * Parses an SPDX licence expression (ids, AND, OR, WITH, parentheses; uppercase operators only).
 * Returns a tree of `{ id }`, `{ op: 'AND' | 'OR', left, right }`, or `null` when malformed.
 * `X WITH Y` becomes a single id `"X WITH Y"`.
 */
export function parseLicence(text) {
  const tokens = tokenise(text);
  let pos = 0;
  const isId = (token) => token !== undefined && !['(', ')', 'AND', 'OR', 'WITH'].includes(token);

  function parseOr() {
    let left = parseAnd();
    while (left && tokens[pos] === 'OR') {
      pos += 1;
      const right = parseAnd();
      left = right && { op: 'OR', left, right };
    }
    return left;
  }

  function parseAnd() {
    let left = parseTerm();
    while (left && tokens[pos] === 'AND') {
      pos += 1;
      const right = parseTerm();
      left = right && { op: 'AND', left, right };
    }
    return left;
  }

  function parseTerm() {
    const token = tokens[pos];
    if (token === '(') {
      pos += 1;
      const inner = parseOr();
      if (!inner || tokens[pos] !== ')') return null;
      pos += 1;
      return inner;
    }
    if (!isId(token)) return null;
    pos += 1;
    if (tokens[pos] === 'WITH') {
      const exception = tokens[pos + 1];
      if (!isId(exception)) return null;
      pos += 2;
      return { id: `${token} WITH ${exception}` };
    }
    return { id: token };
  }

  const tree = parseOr();
  return tree && pos === tokens.length ? tree : null;
}

/** True when the parsed expression is satisfied by the set of allowed ids. */
export function isAllowed(tree, allowedIds) {
  if (!tree) return false;
  if (tree.id !== undefined) return allowedIds.has(tree.id);
  const left = isAllowed(tree.left, allowedIds);
  const right = isAllowed(tree.right, allowedIds);
  return tree.op === 'OR' ? left || right : left && right;
}

/** The ids contained in a parsed expression. */
function idsOf(tree) {
  if (!tree) return [];
  return tree.id !== undefined ? [tree.id] : [...idsOf(tree.left), ...idsOf(tree.right)];
}

/** The package name of a lockfile path: the part after the last `node_modules/`. */
function nameOf(path) {
  const marker = 'node_modules/';
  const at = path.lastIndexOf(marker);
  return at === -1 ? path : path.slice(at + marker.length);
}

/**
 * Checks every lockfile package against the policy.
 * Returns `{ problems, counts }`; `counts` maps each declared licence string to its package count.
 */
export function checkLicences(lock, policy) {
  const problems = [];
  const counts = {};
  if (!(lock.lockfileVersion >= 2) || !lock.packages || typeof lock.packages !== 'object') {
    return {
      problems: ['lockfile: lockfileVersion 2 or later with a "packages" map is required'],
      counts,
    };
  }
  const entries = Object.entries(lock.packages).filter(
    ([path, entry]) => path !== '' && !entry.link,
  );
  if (entries.length === 0) {
    return { problems: ['lockfile: "packages" has no entries besides the root'], counts };
  }
  const exceptions = policy.exceptions ?? [];
  const allowed = new Set(policy.allowed ?? []);
  const devOnly = policy.devOnly ?? [];
  const exceptionLicences = new Map();
  for (const exception of exceptions) {
    for (const name of exception.packages ?? []) {
      exceptionLicences.set(name, [...(exceptionLicences.get(name) ?? []), exception.licence]);
    }
  }
  const defaultSets = { base: allowed, withDev: new Set([...allowed, ...devOnly]) };
  const setsByName = new Map();
  for (const [name, licences] of exceptionLicences) {
    const base = new Set([...allowed, ...licences]);
    setsByName.set(name, { base, withDev: new Set([...base, ...devOnly]) });
  }

  for (const exception of exceptions) {
    if (typeof exception.reason !== 'string' || exception.reason.trim() === '') {
      problems.push(`policy: the exception for "${exception.licence}" has no reason`);
    }
    for (const name of exception.packages ?? []) {
      const matches = entries.filter(([path]) => nameOf(path) === name);
      if (matches.length === 0) {
        problems.push(`policy: exception for "${name}" is stale (package not in the lockfile)`);
      } else if (
        !matches.some(([, entry]) =>
          idsOf(parseLicence(String(entry.license))).includes(exception.licence),
        )
      ) {
        problems.push(
          `policy: exception for "${name}" is stale (its licence no longer includes ${exception.licence})`,
        );
      }
    }
  }

  for (const [path, entry] of entries) {
    const label = `${path}@${entry.version}`;
    if (typeof entry.license !== 'string') {
      problems.push(`${label}: licence is missing or not an SPDX string`);
      continue;
    }
    counts[entry.license] = (counts[entry.license] ?? 0) + 1;
    const name = nameOf(path);
    const { base, withDev } = setsByName.get(name) ?? defaultSets;
    const tree = parseLicence(entry.license);
    if (isAllowed(tree, base)) continue;
    if (entry.dev === true && isAllowed(tree, withDev)) continue;
    problems.push(
      `${label}: licence "${entry.license}" is not allowed` +
        (isAllowed(tree, withDev) ? ' for runtime dependencies' : ''),
    );
  }
  return { problems, counts };
}
