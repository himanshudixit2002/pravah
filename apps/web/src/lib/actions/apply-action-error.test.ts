import { describe, expect, it, vi } from 'vitest';
import { type ActionError } from './action-result';
import { applyActionError, stripPrefixes } from './apply-action-error';

interface Values {
  readonly name: string;
  readonly gstin: string;
  readonly lines: readonly { readonly price: string }[];
}

const failure = (fieldErrors: ActionError['fieldErrors'], code = 'VALIDATION_FAILED') => ({
  code,
  message: 'Please check the highlighted fields.',
  fieldErrors,
});

describe('applyActionError', () => {
  it('puts field messages on their fields, focusing the first, and nothing on the root', () => {
    const setError = vi.fn();
    const placed = applyActionError<Values>(
      setError,
      failure({ gstin: ['Enter a valid GSTIN.'], name: ['Enter a name.'] }),
      { fields: ['name', 'gstin'] },
    );
    expect(placed).toBe(true);
    expect(setError.mock.calls).toEqual([
      [
        'gstin',
        { type: 'VALIDATION_FAILED', message: 'Enter a valid GSTIN.' },
        { shouldFocus: true },
      ],
      ['name', { type: 'VALIDATION_FAILED', message: 'Enter a name.' }, { shouldFocus: false }],
    ]);
  });

  it('maps server paths and sends unknown or form-level ones to the root', () => {
    const setError = vi.fn();
    applyActionError<Values>(
      setError,
      failure({ 'input.value.gstin': ['Bad GSTIN'], secret: ['Not a field'], '': ['Form level'] }),
      { fields: ['name', 'gstin'], mapPath: stripPrefixes('input.value.', 'tax.') },
    );
    expect(setError).toHaveBeenCalledWith(
      'gstin',
      { type: 'VALIDATION_FAILED', message: 'Bad GSTIN' },
      { shouldFocus: true },
    );
    expect(setError).toHaveBeenCalledWith('root', {
      type: 'VALIDATION_FAILED',
      message: 'Not a field',
    });
  });

  it('accepts a type guard for dynamic paths', () => {
    const setError = vi.fn();
    const isLineField = (path: string): path is `lines.${number}.price` =>
      /^lines\.\d+\.price$/.test(path);
    applyActionError<Values>(setError, failure({ 'lines.2.price': ['Too low'] }), {
      fields: isLineField,
    });
    expect(setError).toHaveBeenCalledWith(
      'lines.2.price',
      { type: 'VALIDATION_FAILED', message: 'Too low' },
      { shouldFocus: true },
    );
  });

  it('falls back to the translated top-level message when no field matches', () => {
    const setError = vi.fn();
    expect(applyActionError<Values>(setError, failure({}, 'CONFLICT'), { fields: [] })).toBe(false);
    expect(setError).toHaveBeenCalledWith('root', {
      type: 'CONFLICT',
      message: 'Please check the highlighted fields.',
    });
  });
});
