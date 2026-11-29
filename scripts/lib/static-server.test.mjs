import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStaticServer } from './static-server.mjs';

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

  it('answers 404 for a missing file', async () => {
    expect((await fetch(`${origin}/care_sync/nope.js`)).status).toBe(404);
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
