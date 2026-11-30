import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

/**
 * Resolves `relative` under the absolute directory `base`. Returns null when it holds a `..`
 * segment or when the result would leave `base`. Each check is needed on its own: the first
 * rejects `a/../b.txt`, which stays inside; the second rejects an absolute `relative`.
 */
export function resolveInside(base, relative) {
  if (relative.split(/[\\/]/).includes('..')) return null;
  const file = resolve(base, relative);
  if (file !== base && !file.startsWith(base + sep)) return null;
  return file;
}

async function readPage(file) {
  return { file, body: await readFile(file) };
}

function send(res, status, { file, body }) {
  res.writeHead(status, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
  });
  res.end(body);
}

/**
 * Serves `root` only under `basePath`, like a project site on GitHub Pages. It follows symbolic
 * links inside `root` and is meant to listen on localhost only; the export check rejects links.
 */
export function createStaticServer({ root, basePath }) {
  const base = resolve(root);
  return createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');
      if (pathname !== basePath && !pathname.startsWith(`${basePath}/`)) return notFound(res);
      const relative = decodeURIComponent(pathname.slice(basePath.length)).replace(/^\/+/, '');
      const resolved = resolveInside(base, relative);
      if (resolved === null) return notFound(res);
      let file = resolved;
      try {
        if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
        return send(res, 200, await readPage(file));
      } catch {
        // A missing path under the base path gets the site's 404 page, as on GitHub Pages.
        const page = await readPage(join(base, '404.html')).catch(() => null);
        if (page === null) return notFound(res);
        return send(res, 404, page);
      }
    } catch {
      notFound(res);
    }
  });
}
