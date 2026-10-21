import { describe, expect, it } from 'vitest';
import { qrModuleCount, qrModulesToPath } from './qr';

describe('qr path', () => {
  it('merges horizontal runs into one rect each', () => {
    const modules = [
      [true, true, false, true],
      [false, false, false, false],
      [true, false, true, true],
    ];
    expect(qrModulesToPath(modules)).toBe('M0 0h2v1h-2zM3 0h1v1h-1zM0 2h1v1h-1zM2 2h2v1h-2z');
    expect(qrModuleCount(modules)).toBe(3);
  });
  it('scales by module size and handles empty input', () => {
    expect(qrModulesToPath([[true]], 4)).toBe('M0 0h4v4h-4z');
    expect(qrModulesToPath([])).toBe('');
  });
});
