import { describe, expect, it } from 'vitest';
import { MODULE_NAME } from './index';

describe('identity-access module', () => {
  it('exposes its name', () => {
    expect(MODULE_NAME).toBe('identity-access');
  });
});
