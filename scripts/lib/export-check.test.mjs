import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { checkRefs, collectAssetRefs, fileExistsIn, findSymlinks } from './export-check.mjs';

const basePath = '/care_sync';
const exists = (path) => path !== '/_next/static/missing.js';

function check(html) {
  return checkRefs(collectAssetRefs(html), { basePath, exists });
}

describe('collectAssetRefs', () => {
  it('collects script, link and img references and ignores anchors', () => {
    const refs = collectAssetRefs(
      `<link rel="icon" href="/care_sync/icon.svg"><script src='/care_sync/a.js' async></script>` +
        `<img src="/care_sync/i.png"><a href="https://example.org/">x</a>`,
    );
    expect(refs.map((ref) => ref.url)).toEqual([
      '/care_sync/icon.svg',
      '/care_sync/a.js',
      '/care_sync/i.png',
    ]);
  });
});

describe('checkRefs', () => {
  it('accepts prefixed references to existing files', () => {
    expect(check('<script src="/care_sync/_next/static/a.js?v=1"></script>')).toEqual([]);
  });

  it('reports a reference without the base path', () => {
    const problems = check('<script src="/_next/static/a.js"></script>');
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('missing the /care_sync prefix');
  });

  it('reports a script loaded from another origin', () => {
    const problems = check('<script src="https://other.example/x.js"></script>');
    expect(problems[0]).toContain('another origin');
    expect(check('<script src="//other.example/x.js"></script>')[0]).toContain('another origin');
  });

  it('reports a missing file', () => {
    const problems = check('<script src="/care_sync/_next/static/missing.js"></script>');
    expect(problems[0]).toContain('missing file');
  });

  it('reports a reference that resolves to a directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'export-check-'));
    try {
      mkdirSync(join(root, 'docs'));
      writeFileSync(join(root, 'index.html'), '');
      writeFileSync(join(root, 'a.js'), '');
      const run = (html) =>
        checkRefs(collectAssetRefs(html), { basePath, exists: fileExistsIn(root) });
      expect(run('<script src="/care_sync/a.js"></script>')).toEqual([]);
      for (const url of ['/care_sync', '/care_sync/', '/care_sync/docs']) {
        expect(run(`<img src="${url}">`)[0]).toContain('missing file');
        expect(run(`<link rel="x" href="${url}">`)[0]).toContain('missing file');
        expect(run(`<script src="${url}"></script>`)[0]).toContain('missing file');
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('ignores anchors to other sites, data URLs and relative references', () => {
    expect(
      check(
        '<a href="https://example.org/">x</a><img src="data:image/png;base64,AAAA"><img src="a.png">',
      ),
    ).toEqual([]);
  });
});

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Creates a minimal valid export in a temp dir; returns the dir and its `out/` path. */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'export-check-'));
  roots.push(dir);
  const out = join(dir, 'out');
  mkdirSync(join(out, '_next', 'static'), { recursive: true });
  writeFileSync(join(out, 'index.html'), '<html><body><h1>CareSync</h1></body></html>');
  writeFileSync(join(out, '404.html'), '<html><body>Not found</body></html>');
  writeFileSync(join(dir, 'secret.txt'), 'outside');
  return { dir, out };
}

describe('findSymlinks', () => {
  it('returns nothing for a tree without links', () => {
    expect(findSymlinks(fixture().out)).toEqual([]);
  });

  it('lists file and directory links, sorted, without following them', () => {
    const { dir, out } = fixture();
    symlinkSync(join(dir, 'secret.txt'), join(out, 'leak.txt'));
    symlinkSync(dir, join(out, '_next', 'dir'));
    expect(findSymlinks(out)).toEqual(['_next/dir', 'leak.txt']);
  });
});

describe('check-export command line', () => {
  const script = fileURLToPath(new URL('../check-export.mjs', import.meta.url));
  const run = (cwd) => spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });

  it('passes on a valid export and fails once it holds a symbolic link', () => {
    const { dir, out } = fixture();
    expect(run(dir).status).toBe(0);
    symlinkSync(join(dir, 'secret.txt'), join(out, 'leak.txt'));
    const result = run(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'out/leak.txt is a symbolic link; the Pages upload would publish its target',
    );
  });

  it('fails when out itself is a symbolic link', () => {
    const { dir, out } = fixture();
    renameSync(out, join(dir, 'real-out'));
    symlinkSync(join(dir, 'real-out'), out);
    const result = run(dir);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'out is a symbolic link; the Pages upload would publish its target',
    );
  });
});
