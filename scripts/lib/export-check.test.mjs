import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  checkRefs,
  collectAssetRefs,
  fileExistsIn,
  findSymlinks,
  pageUrlFor,
  resolveRef,
} from './export-check.mjs';

const basePath = '/care_sync';
const exists = (path) => !path.includes('missing');

function check(html, pageUrl = '/care_sync/', servedAnywhere = false) {
  return checkRefs(collectAssetRefs(html), { basePath, exists, pageUrl, servedAnywhere });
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

describe('collectAssetRefs attribute forms and link kinds', () => {
  it('matches unquoted attribute values', () => {
    const refs = collectAssetRefs(
      '<script src=/care_sync/a.js></script><link rel=icon href=/care_sync/i.svg><img src=/care_sync/p.png>',
    );
    expect(refs.map((ref) => ref.url)).toEqual([
      '/care_sync/a.js',
      '/care_sync/i.svg',
      '/care_sync/p.png',
    ]);
  });

  it('keeps links of asset kinds and records the rel', () => {
    const html = [
      '<link rel="stylesheet" href="/care_sync/a.css">',
      '<link rel=icon href=/care_sync/b.svg>',
      '<link rel="shortcut icon" href="/care_sync/c.ico">',
      '<link rel="PRELOAD" href="/care_sync/d.js" as="script">',
      '<link rel="modulepreload" href="/care_sync/e.js">',
      '<link rel="manifest" href="/care_sync/f.json">',
      '<link rel="apple-touch-icon" href="/care_sync/g.png">',
    ].join('');
    const refs = collectAssetRefs(html);
    expect(refs.map((ref) => ref.url)).toEqual([
      '/care_sync/a.css',
      '/care_sync/b.svg',
      '/care_sync/c.ico',
      '/care_sync/d.js',
      '/care_sync/e.js',
      '/care_sync/f.json',
      '/care_sync/g.png',
    ]);
    expect(refs[2]?.rel).toBe('shortcut icon');
  });

  it('keeps prefetch and prerender as assets and connection hints as connection-only', () => {
    const refs = collectAssetRefs(
      '<link rel="prefetch" href="/care_sync/a.js"><link rel="prerender" href="/care_sync/b/">' +
        '<link rel="preconnect" href="https://other.example"><link rel="dns-prefetch" href="//o.example">',
    );
    expect(refs.map((ref) => Boolean(ref.connectionOnly))).toEqual([false, false, true, true]);
  });

  it('skips links that are not file references', () => {
    const html =
      '<link rel="alternate" href="/care_sync/docs/"><link rel="canonical" href="/care_sync/">' +
      '<link href="/care_sync/docs/">';
    expect(collectAssetRefs(html)).toEqual([]);
  });
});

describe('resolveRef', () => {
  it('classifies data, external and local references', () => {
    expect(resolveRef('data:image/png;base64,AAAA', '/care_sync/')).toEqual({ kind: 'data' });
    for (const url of ['https://other.example/x.js', '//host/x.js', 'mailto:a@b.example']) {
      expect(resolveRef(url, '/care_sync/')).toEqual({ kind: 'external' });
    }
  });

  it('resolves absolute and relative references against the page URL', () => {
    expect(resolveRef('/care_sync/a.js?v=1#x', '/care_sync/docs/')).toEqual({
      kind: 'local',
      path: '/care_sync/a.js',
      relative: false,
    });
    expect(resolveRef('_next/a.js', '/care_sync/')).toEqual({
      kind: 'local',
      path: '/care_sync/_next/a.js',
      relative: true,
    });
    expect(resolveRef('./a.js', '/care_sync/docs/').path).toBe('/care_sync/docs/a.js');
    expect(resolveRef('../a.js', '/care_sync/docs/').path).toBe('/care_sync/a.js');
    expect(resolveRef('../../a.js', '/care_sync/').path).toBe('/a.js');
  });

  it('decodes the path', () => {
    expect(resolveRef('/care_sync/a%20b.js', '/care_sync/').path).toBe('/care_sync/a b.js');
    expect(resolveRef('/care_sync/%E0%A4%A.js', '/care_sync/').kind).toBe('local');
  });
});

describe('resolveRef unsafe paths', () => {
  it('flags decoded parent segments and encoded separators', () => {
    for (const url of [
      '/care_sync/..%2F..%2Fpackage.json',
      '/care_sync%2F_next/a.js',
      '/care_sync/a%5Cb.js',
      '/care_sync/%2e%2e%2fx.js',
    ]) {
      expect(resolveRef(url, '/care_sync/'), url).toEqual({ kind: 'unsafe' });
    }
  });
});

describe('pageUrlFor', () => {
  it('maps exported files to the URL they are served at', () => {
    expect(pageUrlFor('index.html', basePath)).toBe('/care_sync/');
    expect(pageUrlFor('a/index.html', basePath)).toBe('/care_sync/a/');
    expect(pageUrlFor('404.html', basePath)).toBe('/care_sync/404.html');
    expect(pageUrlFor('x.html', basePath)).toBe('/care_sync/x.html');
  });
});

describe('checkRefs', () => {
  it('resolves relative references against the page URL', () => {
    expect(check('<script src="_next/static/a.js"></script>')).toEqual([]);
    expect(check('<script src="./_next/static/a.js"></script>')).toEqual([]);
    expect(check('<script src="_next/static/missing.js"></script>')[0]).toContain('missing file');
    expect(check('<script src="./missing.js"></script>')[0]).toContain('missing file');
    expect(check('<script src="../x.js"></script>')[0]).toContain('missing the /care_sync prefix');
  });

  it('reports an unquoted reference to a missing file', () => {
    const problems = check('<script src=/care_sync/_next/static/missing.js></script>');
    expect(problems[0]).toContain('missing file');
  });

  it('reports a missing stylesheet but not an alternate link to a page directory', () => {
    expect(
      check('<link rel="stylesheet" href="/care_sync/_next/static/missing.css">')[0],
    ).toContain('missing file');
    expect(check('<link rel="alternate" href="/care_sync/docs/">')).toEqual([]);
  });

  it('rejects a relative reference in a page served at any URL', () => {
    const problems = check(
      '<script src="_next/static/a.js"></script>',
      '/care_sync/404.html',
      true,
    );
    expect(problems[0]).toContain('served at any URL');
    expect(
      check('<script src="/care_sync/_next/static/a.js"></script>', '/care_sync/404.html', true),
    ).toEqual([]);
  });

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

  it('checks prefetch like an asset and preconnect for its origin only', () => {
    expect(check('<link rel="prefetch" href="/_next/a.js">')[0]).toContain(
      'missing the /care_sync',
    );
    expect(check('<link rel="prefetch" href="/care_sync/missing.js">')[0]).toContain(
      'missing file',
    );
    expect(check('<link rel="prefetch" href="/care_sync/a.js">')).toEqual([]);
    expect(check('<link rel="preconnect" href="https://other.example">')[0]).toContain(
      'another origin',
    );
    expect(check('<link rel="dns-prefetch" href="//other.example">')[0]).toContain(
      'another origin',
    );
    expect(check('<link rel="preconnect" href="/">')).toEqual([]);
    expect(check('<link rel="expect" href="#x">')).toEqual([]);
    expect(check('<link rel="canonical" href="/care_sync/">')).toEqual([]);
  });

  it('reports encoded separators and parent segments', () => {
    expect(check('<script src="/care_sync/..%2F..%2Fpackage.json"></script>')[0]).toContain(
      'encoded or parent',
    );
    expect(check('<script src="/care_sync%2F_next/a.js"></script>')[0]).toContain(
      'encoded or parent',
    );
  });

  it('never finds files outside the root', () => {
    const root = mkdtempSync(join(tmpdir(), 'export-check-'));
    try {
      mkdirSync(join(root, 'out'));
      writeFileSync(join(root, 'secret.txt'), '');
      writeFileSync(join(root, 'out', 'a.js'), '');
      const has = fileExistsIn(join(root, 'out'));
      expect(has('/a.js')).toBe(true);
      expect(has('/../secret.txt')).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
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
        expect(run(`<link rel="icon" href="${url}">`)[0]).toContain('missing file');
        expect(run(`<script src="${url}"></script>`)[0]).toContain('missing file');
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('ignores anchors to other sites and data URLs', () => {
    expect(
      check('<a href="https://example.org/">x</a><img src="data:image/png;base64,AAAA">'),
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

  /** Writes `html` as out/index.html (plus optional extra files) and runs the check. */
  const withPage = (html, extra = {}) => {
    const { dir, out } = fixture();
    writeFileSync(join(out, 'index.html'), `<html><body><h1>CareSync</h1>${html}</body></html>`);
    writeFileSync(join(out, '_next', 'static', 'a.js'), '');
    for (const [name, body] of Object.entries(extra)) {
      mkdirSync(dirname(join(out, name)), { recursive: true });
      writeFileSync(join(out, name), body);
    }
    return run(dir);
  };

  it('fails on a missing relative asset and passes on an existing one', () => {
    const missing = withPage('<script src="_next/static/missing.js"></script>');
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('missing.js');
    expect(withPage('<script src="_next/static/a.js"></script>').status).toBe(0);
  });

  it('fails on an unquoted reference to a missing asset', () => {
    const result = withPage('<script src=/care_sync/_next/static/missing.js></script>');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('missing.js');
    expect(withPage('<script src=/care_sync/_next/static/a.js></script>').status).toBe(0);
  });

  it('passes on an alternate link to a page directory and fails on a missing stylesheet', () => {
    const docs = { 'docs/index.html': '<html></html>' };
    expect(withPage('<link rel="alternate" href="/care_sync/docs/">', docs).status).toBe(0);
    const result = withPage(
      '<link rel="stylesheet" href="/care_sync/_next/static/missing.css">',
      docs,
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('missing file');
  });

  it('fails on a relative reference in 404.html', () => {
    const result = withPage('', { '404.html': '<script src="_next/static/a.js"></script>' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('served at any URL');
  });
});
