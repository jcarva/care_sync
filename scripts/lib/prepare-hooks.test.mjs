import { describe, expect, it } from 'vitest';
import { decide } from './prepare-hooks.mjs';

describe('decide', () => {
  it('skips when hooks are disabled', () => {
    expect(decide({ env: { HUSKY: '0' }, inWorkTree: true, hooksPath: '' })).toBe('skip-disabled');
  });

  it('skips outside a Git work tree', () => {
    expect(decide({ env: {}, inWorkTree: false, hooksPath: '' })).toBe('skip-no-git');
  });

  it('keeps a hooks path set by another hook runner', () => {
    expect(decide({ env: {}, inWorkTree: true, hooksPath: '/opt/hooks' })).toBe('keep-existing');
  });

  it('installs when no hooks path is set', () => {
    expect(decide({ env: {}, inWorkTree: true, hooksPath: '' })).toBe('install');
    expect(decide({ env: {}, inWorkTree: true, hooksPath: undefined })).toBe('install');
  });

  it('installs again when the hooks path is the hook folder of this tool', () => {
    expect(decide({ env: {}, inWorkTree: true, hooksPath: '.husky/_' })).toBe('install');
  });

  it('lets a disabled setting win over an existing hooks path', () => {
    expect(decide({ env: { HUSKY: '0' }, inWorkTree: true, hooksPath: '/opt/hooks' })).toBe(
      'skip-disabled',
    );
  });
});
