import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  checkRefs,
  collectAssetRefs,
  fileExistsIn,
  findSymlinks,
  pageUrlFor,
  resolveRef,
} from './lib/export-check.mjs';
import { createStaticServer } from './lib/static-server.mjs';

const BASE_PATH = '/care_sync';
const OUT = 'out';
const problems = [];

if (lstatSync(OUT, { throwIfNoEntry: false })?.isSymbolicLink()) {
  problems.push(`${OUT} is a symbolic link; the Pages upload would publish its target`);
} else if (existsSync(OUT)) {
  for (const link of findSymlinks(OUT)) {
    problems.push(`${OUT}/${link} is a symbolic link; the Pages upload would publish its target`);
  }
}

for (const file of ['index.html', '404.html']) {
  if (!existsSync(join(OUT, file))) problems.push(`${OUT}/${file} is missing`);
}

function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(path);
    return entry.name.endsWith('.html') ? [path] : [];
  });
}

const assets = new Set();
if (problems.length === 0) {
  const exists = fileExistsIn(OUT);
  for (const file of htmlFiles(OUT)) {
    const name = relative(OUT, file).split(sep).join('/');
    const pageUrl = pageUrlFor(name, BASE_PATH);
    const refs = collectAssetRefs(readFileSync(file, 'utf8'));
    const servedAnywhere = name === '404.html';
    for (const problem of checkRefs(refs, {
      basePath: BASE_PATH,
      exists,
      pageUrl,
      servedAnywhere,
    })) {
      problems.push(`${file}: ${problem}`);
    }
    for (const { url } of refs) {
      const ref = resolveRef(url, pageUrl);
      if (ref.kind === 'local' && ref.path.startsWith(`${BASE_PATH}/`)) assets.add(ref.path);
    }
  }
}

if (problems.length === 0) {
  const server = createStaticServer({ root: OUT, basePath: BASE_PATH });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const expectStatus = async (path, expected, check) => {
    const res = await fetch(origin + path);
    if (res.status !== expected)
      problems.push(`GET ${path} returned ${res.status}, want ${expected}`);
    else if (check && !check(await res.text())) problems.push(`GET ${path} has unexpected content`);
  };
  await expectStatus(`${BASE_PATH}/`, 200, (body) => /<h1[^>]*>CareSync<\/h1>/.test(body));
  for (const asset of assets) await expectStatus(asset, 200);
  await expectStatus('/', 404);
  await expectStatus(`${BASE_PATH}/no-such-page/`, 404, (body) => /not found/i.test(body));
  server.close();
}

if (problems.length > 0) {
  console.error('Static export check failed:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
console.log(`Static export check passed (${assets.size} assets served under ${BASE_PATH}/).`);
