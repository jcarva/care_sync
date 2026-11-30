import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkRefs, collectAssetRefs, fileExistsIn } from './export-check.mjs';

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
