import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { createStaticServer, resolveInside } from './static-server.mjs';

let dir;
let server;
let origin;

beforeAll(async () => {
  const parent = mkdtempSync(join(tmpdir(), 'static-server-'));
  dir = join(parent, 'out');
  mkdirSync(dir);
  writeFileSync(join(dir, 'index.html'), '<h1>Home</h1>');
  writeFileSync(join(dir, 'a.js'), 'export {};');
  writeFileSync(join(dir, 'blob.bin'), 'x');
  writeFileSync(join(parent, 'secret.txt'), 'secret');
  writeFileSync(join(dir, '404.html'), '<h1>Custom not found</h1>');
  server = createStaticServer({ root: dir, basePath: '/care_sync' });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((done) => server.close(done));
  rmSync(join(dir, '..'), { recursive: true, force: true });
});

describe('createStaticServer', () => {
  it('serves the index of a directory under the base path', async () => {
    const res = await fetch(`${origin}/care_sync/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('<h1>Home</h1>');
  });

  it('serves files with a content type', async () => {
    const res = await fetch(`${origin}/care_sync/a.js`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/javascript');
    const other = await fetch(`${origin}/care_sync/blob.bin`);
    expect(other.headers.get('content-type')).toBe('application/octet-stream');
  });

  it('answers 404 outside the base path', async () => {
    expect((await fetch(`${origin}/`)).status).toBe(404);
    expect((await fetch(`${origin}/a.js`)).status).toBe(404);
  });

  it('answers a missing path under the base path with the 404 page', async () => {
    const res = await fetch(`${origin}/care_sync/nope.js`);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('Custom not found');
  });

  it('answers a path outside the base path with the plain 404', async () => {
    const res = await fetch(`${origin}/x`);
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('Not found');
  });

  it('refuses path traversal', async () => {
    const encoded = await fetch(`${origin}/care_sync/%2e%2e/secret.txt`);
    expect(encoded.status).toBe(404);
    const raw = await fetch(`${origin}/care_sync/../secret.txt`);
    expect(raw.status).toBe(404);
    for (const path of ['/care_sync/..%2fsecret.txt', '/care_sync/%2e%2e%2fsecret.txt']) {
      expect((await fetch(origin + path)).status).toBe(404);
    }
  });
});

describe('resolveInside', () => {
  const base = '/srv/out';

  it('rejects a `..` segment even when the result stays inside (first guard only)', () => {
    expect(resolveInside(base, 'a/../b.txt')).toBeNull();
  });

  it('rejects an absolute path and a sibling directory (second guard only)', () => {
    expect(resolveInside(base, '/etc/passwd')).toBeNull();
    expect(resolveInside(base, '/srv/out-other/x')).toBeNull();
  });

  it('rejects a backslash traversal (first guard only)', () => {
    expect(resolveInside(base, '..\\secret.txt')).toBeNull();
  });

  it('rejects a plain traversal (defence in depth: both guards)', () => {
    expect(resolveInside(base, '../secret.txt')).toBeNull();
  });

  it('resolves ordinary paths', () => {
    expect(resolveInside(base, '')).toBe(base);
    expect(resolveInside(base, 'a/b.js')).toBe('/srv/out/a/b.js');
  });

  it('never returns a path outside the base', () => {
    fc.assert(
      fc.property(fc.string(), (relative) => {
        const result = resolveInside(base, relative);
        expect(result === null || result === base || result.startsWith(base + sep)).toBe(true);
      }),
    );
  });
});
