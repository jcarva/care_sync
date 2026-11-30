import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { resolveInside } from './static-server.mjs';

const TAG_RE = /<(script|link|img)\b([^>]*)>/gi;

const ASSET_RELS = [
  'stylesheet',
  'icon',
  'apple-touch-icon',
  'preload',
  'modulepreload',
  'manifest',
  'prefetch',
  'prerender',
];

// These only open a connection: they get the other-origin check but no file check.
const CONNECTION_RELS = ['preconnect', 'dns-prefetch'];

function attr(attrs, name) {
  const match = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`,
    'i',
  ).exec(attrs);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

/**
 * Lists the assets an HTML document asks the browser to load: script[src], img[src] and
 * link[href] for asset kinds (ASSET_RELS) and connection hints (CONNECTION_RELS). Plain anchors
 * and page links such as `alternate` or `canonical` are not included. Each entry has `tag`, `url`
 * and, for links, `rel`.
 */
export function collectAssetRefs(html) {
  const refs = [];
  for (const [, tag, attrs] of html.matchAll(TAG_RE)) {
    const kind = tag.toLowerCase();
    if (kind === 'link') {
      const rel = attr(attrs, 'rel') ?? '';
      const tokens = rel.toLowerCase().split(/\s+/);
      const url = attr(attrs, 'href');
      if (url && tokens.some((token) => ASSET_RELS.includes(token))) {
        refs.push({ tag: kind, url, rel });
      } else if (url && tokens.some((token) => CONNECTION_RELS.includes(token))) {
        refs.push({ tag: kind, url, rel, connectionOnly: true });
      }
    } else {
      const url = attr(attrs, 'src');
      if (url) refs.push({ tag: kind, url });
    }
  }
  return refs;
}

/**
 * Resolves a reference against the URL path of the page that holds it. Returns
 * `{ kind: 'data' }`, `{ kind: 'external' }` (another origin or scheme),
 * `{ kind: 'unsafe' }` (a decoded segment is `..` or holds `/` or `\`) or
 * `{ kind: 'local', path, relative }`, where `path` is the decoded pathname and `relative` is
 * true when the reference does not start with `/`.
 */
export function resolveRef(url, pageUrl) {
  if (/^data:/i.test(url)) return { kind: 'data' };
  const site = 'http://site.invalid';
  let resolved;
  try {
    resolved = new URL(url, site + pageUrl);
  } catch {
    return { kind: 'external' };
  }
  if (resolved.origin !== site) return { kind: 'external' };
  let path = resolved.pathname;
  try {
    const segments = path.split('/').map((segment) => decodeURIComponent(segment));
    if (segments.some((segment) => segment === '..' || /[\\/]/.test(segment))) {
      return { kind: 'unsafe' };
    }
    path = segments.join('/');
  } catch {
    // keep the raw path; it will not exist
  }
  return { kind: 'local', path, relative: !url.startsWith('/') };
}

/** URL path under which an exported file (relative to `out`) is served. */
export function pageUrlFor(file, basePath) {
  if (file === 'index.html') return `${basePath}/`;
  if (file.endsWith('/index.html')) return `${basePath}/${file.slice(0, -'index.html'.length)}`;
  return `${basePath}/${file}`;
}

/**
 * Checks asset references against the base path. `exists(path)` receives the path with the base
 * path removed (for example `/_next/static/a.js`). `pageUrl` is where the page is served;
 * `servedAnywhere` marks a page served at any missing URL, where relative references would break.
 * Returns a list of problem descriptions.
 */
export function checkRefs(refs, { basePath, exists, pageUrl = `${basePath}/`, servedAnywhere }) {
  const problems = [];
  for (const { tag, url, connectionOnly } of refs) {
    const ref = resolveRef(url, pageUrl);
    if (ref.kind === 'data') continue;
    if (ref.kind === 'external') {
      problems.push(`${tag} loads from another origin: ${url}`);
      continue;
    }
    if (ref.kind === 'unsafe') {
      problems.push(`${tag} has an encoded or parent path segment: ${url}`);
      continue;
    }
    if (connectionOnly) continue;
    if (servedAnywhere && ref.relative) {
      problems.push(`${tag} has a relative reference in a page served at any URL: ${url}`);
      continue;
    }
    const { path } = ref;
    if (path !== basePath && !path.startsWith(`${basePath}/`)) {
      problems.push(`${tag} is missing the ${basePath} prefix: ${url}`);
      continue;
    }
    const local = path.slice(basePath.length) || '/';
    if (!exists(local)) problems.push(`${tag} points at a missing file: ${url}`);
  }
  return problems;
}

/**
 * Builds an `exists` callback that accepts regular files under `root` only, not directories.
 * Paths that would leave `root` (see resolveInside) never exist.
 */
export function fileExistsIn(root) {
  const base = resolve(root);
  return (path) => {
    try {
      const file = resolveInside(base, path.replace(/^\/+/, ''));
      return file !== null && statSync(file).isFile();
    } catch {
      return false;
    }
  };
}

/**
 * Lists every symbolic link under `root` as a path relative to `root`, sorted.
 * Links are not followed: the Pages upload would publish their targets.
 */
export function findSymlinks(root) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isSymbolicLink()) found.push(relative(root, path));
      else if (entry.isDirectory()) walk(path);
    }
  };
  walk(root);
  return found.sort();
}
