import { describe, expect, it } from 'vitest';
import { MODULE_NAME } from './index';

describe('payments module', () => {
  it('exposes its name', () => {
    expect(MODULE_NAME).toBe('payments');
  });
});
