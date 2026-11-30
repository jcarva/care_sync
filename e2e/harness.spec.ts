import { expect, test } from '@playwright/test';
import { expectNoAxeViolations } from './support/axe';
import { ANCHOR_DATE, visit, withDate } from './support/visit';

test.describe('withDate', () => {
  test('adds the date', () => {
    expect(withDate('/care_sync/')).toBe(`/care_sync/?date=${ANCHOR_DATE}`);
  });

  test('replaces an existing date', () => {
    expect(withDate('/care_sync/?date=2020-01-01')).toBe(`/care_sync/?date=${ANCHOR_DATE}`);
    expect(withDate('/care_sync/', '2026-01-05')).toBe('/care_sync/?date=2026-01-05');
  });

  test('keeps other parameters and the hash', () => {
    expect(withDate('/care_sync/?x=1#h')).toBe(`/care_sync/?x=1&date=${ANCHOR_DATE}#h`);
  });
});

test('visit opens the page with the date pinned', async ({ page }) => {
  await visit(page, '/care_sync/');
  expect(new URL(page.url()).searchParams.get('date')).toBe(ANCHOR_DATE);
});

test.describe('axe helper', () => {
  test('throws for an image without alt text in a document without a language', async ({
    page,
  }) => {
    await page.setContent(
      '<html><head><title>t</title></head><body><main><img src="x.png"></main></body></html>',
    );
    await expect(expectNoAxeViolations(page)).rejects.toThrow(/image-alt/);
  });

  test('passes a clean document', async ({ page }) => {
    await page.setContent(
      '<html lang="en"><head><title>t</title></head><body><main><h1>Title</h1></main></body></html>',
    );
    await expectNoAxeViolations(page);
  });
});
