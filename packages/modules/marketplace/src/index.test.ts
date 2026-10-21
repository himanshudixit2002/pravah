import { describe, expect, it } from 'vitest';
import { MODULE_NAME } from './index';

describe('marketplace module', () => {
  it('exposes its name', () => {
    expect(MODULE_NAME).toBe('marketplace');
  });
});
