import type { Page } from '@playwright/test';

/** The date every scenario runs on: a Monday, away from any Toronto clock change. */
export const ANCHOR_DATE = '2026-06-15';

/** Adds or replaces the `date` query parameter; other parameters and the hash are kept. */
export function withDate(path: string, date: string = ANCHOR_DATE): string {
  const url = new URL(path, 'http://site.invalid');
  url.searchParams.set('date', date);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** Opens a page with the date pinned. Specs use this instead of `page.goto`. */
export function visit(page: Page, path: string) {
  return page.goto(withDate(path));
}
