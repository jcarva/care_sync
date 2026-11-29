// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import HomePage from './page';

afterEach(cleanup);

describe('home page', () => {
  it('renders a single main landmark', () => {
    render(<HomePage />);
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('renders a level-1 heading named CareSync', () => {
    render(<HomePage />);
    expect(screen.getByRole('heading', { level: 1, name: 'CareSync' })).toBeTruthy();
  });
});
