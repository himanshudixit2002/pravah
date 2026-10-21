import { describe, expect, it } from 'vitest';
import { cn } from './cn';

describe('cn', () => {
  it('merges conflicting utilities', () => {
    expect(cn('p-2', 'p-4')).toBe('p-4');
    const hidden = [].length > 0;
    expect(cn('text-sm', hidden && 'hidden', 'font-medium')).toBe('text-sm font-medium');
  });
});
