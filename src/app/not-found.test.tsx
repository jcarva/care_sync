// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import NotFoundPage from './not-found';

afterEach(cleanup);

describe('not found page', () => {
  it('renders a single main landmark and a level-1 heading', () => {
    render(<NotFoundPage />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy();
  });

  it('links back to the home page', () => {
    render(<NotFoundPage />);
    expect(screen.getByRole('link', { name: 'Back to the home page' }).getAttribute('href')).toBe(
      '/',
    );
  });
});
