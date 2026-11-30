import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { expectNoAxeViolations } from './support/axe';
import { IGNORED_EXPORT_FILES, PAGES } from './support/pages';
import { SITE } from './support/site';
import { visit } from './support/visit';

for (const page of PAGES) {
  test.describe(page.name, () => {
    test('loads cleanly with the expected structure', async ({ page: browserPage }) => {
      const errors: string[] = [];
      const outside: string[] = [];
      const failed: string[] = [];
      browserPage.on('pageerror', (error) => errors.push(error.message));
      browserPage.on('requestfailed', (request) => failed.push(request.url()));
      browserPage.on('request', (request) => {
        if (!request.url().startsWith(SITE)) outside.push(request.url());
      });
      browserPage.on('response', (response) => {
        const isOwnDocument = response.request().isNavigationRequest() && page.status === 404;
        if (response.status() >= 400 && !isOwnDocument) {
          failed.push(`${response.status()} ${response.url()}`);
        }
      });

      const response = await visit(browserPage, page.path);
      expect(response?.status()).toBe(page.status);
      await expect(browserPage.locator('html')).toHaveAttribute('lang', 'en');
      expect(await browserPage.title()).not.toBe('');
      await expect(browserPage.locator('main')).toHaveCount(1);
      await expect(browserPage.locator('h1')).toHaveCount(1);
      // Requests that start after the network goes idle are not covered by these checks.
      await browserPage.waitForLoadState('networkidle');

      expect(errors).toEqual([]);
      expect(failed).toEqual([]);
      expect(outside).toEqual([]);
    });

    test('has no accessibility violations', async ({ page: browserPage }) => {
      await visit(browserPage, page.path);
      await expectNoAxeViolations(browserPage);
    });
  });
}

function htmlFiles(dir: string, prefix = ''): string[] {
  return readdirSync(join(dir, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === '_next' ? [] : htmlFiles(dir, path);
    return entry.name.endsWith('.html') ? [path] : [];
  });
}

test('every exported HTML file is a listed page or an ignored alias', () => {
  const known = new Set<string>([
    ...PAGES.map((p) => p.file),
    ...Object.keys(IGNORED_EXPORT_FILES),
  ]);
  const unknown = htmlFiles('out').filter((file) => !known.has(file));
  expect(unknown, 'add each of these to the e2e page list in e2e/support/pages.ts').toEqual([]);
});
