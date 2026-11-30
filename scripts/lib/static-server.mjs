import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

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

/** Serves `root` only under `basePath`, like a project site on GitHub Pages. */
export function createStaticServer({ root, basePath }) {
  const base = resolve(root);
  return createServer(async (req, res) => {
    try {
      const { pathname } = new URL(req.url ?? '/', 'http://localhost');
      if (pathname !== basePath && !pathname.startsWith(`${basePath}/`)) return notFound(res);
      const relative = decodeURIComponent(pathname.slice(basePath.length));
      if (relative.split('/').includes('..')) return notFound(res);
      let file = resolve(join(base, normalize(relative)));
      if (file !== base && !file.startsWith(base + sep)) return notFound(res);
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      });
      res.end(body);
    } catch {
      notFound(res);
    }
  });
}
