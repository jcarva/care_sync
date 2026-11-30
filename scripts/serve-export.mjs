import { existsSync } from 'node:fs';
import { createStaticServer } from './lib/static-server.mjs';

const ROOT = 'out';
const BASE_PATH = '/care_sync';
const PORT = 4173;

if (!existsSync(`${ROOT}/index.html`)) {
  console.error(`${ROOT}/ is missing: run npm run verify:build first`);
  process.exit(1);
}

createStaticServer({ root: ROOT, basePath: BASE_PATH }).listen(PORT, '127.0.0.1', () => {
  console.log(`Serving ${ROOT}/ at http://127.0.0.1:${PORT}${BASE_PATH}/`);
});
