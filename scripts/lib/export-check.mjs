import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const TAG_RE = /<(script|link|img)\b([^>]*)>/gi;

function attr(attrs, name) {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(attrs);
  return match ? (match[2] ?? match[3]) : undefined;
}

/**
 * Lists the assets an HTML document asks the browser to load:
 * script[src], link[href] (all link kinds) and img[src]. Plain anchors are not included.
 */
export function collectAssetRefs(html) {
  const refs = [];
  for (const [, tag, attrs] of html.matchAll(TAG_RE)) {
    const name = tag.toLowerCase() === 'link' ? 'href' : 'src';
    const url = attr(attrs, name);
    if (url) refs.push({ tag: tag.toLowerCase(), url });
  }
  return refs;
}

/**
 * Checks asset references against the base path. `exists(path)` receives the path with the base
 * path removed (for example `/_next/static/a.js`). Returns a list of problem descriptions.
 */
export function checkRefs(refs, { basePath, exists }) {
  const problems = [];
  for (const { tag, url } of refs) {
    if (url.startsWith('data:')) continue;
    if (/^([a-z][a-z0-9+.-]*:)?\/\//i.test(url)) {
      problems.push(`${tag} loads from another origin: ${url}`);
      continue;
    }
    if (!url.startsWith('/')) continue;
    const path = url.split(/[?#]/)[0];
    if (path !== basePath && !path.startsWith(`${basePath}/`)) {
      problems.push(`${tag} is missing the ${basePath} prefix: ${url}`);
      continue;
    }
    const local = path.slice(basePath.length) || '/';
    if (!exists(local)) problems.push(`${tag} points at a missing file: ${url}`);
  }
  return problems;
}

/** Builds an `exists` callback that accepts regular files under `root` only, not directories. */
export function fileExistsIn(root) {
  return (path) => {
    try {
      return statSync(join(root, path)).isFile();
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
