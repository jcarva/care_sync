import { describe, expect, it } from 'vitest';
import { DOMAIN_MODULE } from './index';

describe('domain entry', () => {
  it('exports the module marker', () => {
    expect(DOMAIN_MODULE).toBe('care-sync-domain');
  });
});
