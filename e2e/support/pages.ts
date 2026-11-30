/** Every page of the export. Add a page here when it is added to the app. */
export const PAGES = [
  { name: 'home', path: '/care_sync/', file: 'index.html', status: 200 },
  { name: 'not found', path: '/care_sync/no-such-page/', file: '404.html', status: 404 },
] as const;

/** Exported HTML files that are not separate pages, each with the reason. */
export const IGNORED_EXPORT_FILES: Record<string, string> = {
  '404/index.html': 'the not-found page again, under a directory URL (same content as 404.html)',
  '_not-found/index.html': 'the not-found route as built by Next (same content as 404.html)',
};
