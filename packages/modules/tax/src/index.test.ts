import { describe, expect, it } from 'vitest';
import { MODULE_NAME } from './index';

describe('tax module', () => {
  it('exposes its name', () => {
    expect(MODULE_NAME).toBe('tax');
  });
});
