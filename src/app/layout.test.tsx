import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import RootLayout, { metadata } from './layout';

describe('root layout', () => {
  it('declares the document language', () => {
    const html = renderToStaticMarkup(
      <RootLayout>
        <p>content</p>
      </RootLayout>,
    );
    expect(html).toContain('<html lang="en">');
    expect(html).toContain('<p>content</p>');
  });

  it('sets a title and a description', () => {
    expect(metadata.title).toBe('CareSync');
    expect(typeof metadata.description).toBe('string');
  });
});
