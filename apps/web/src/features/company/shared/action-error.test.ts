import { describe, expect, it, vi } from 'vitest';
import { type ActionError } from '@/lib/actions/action-result';
import { applyActionError, stripPrefixes } from './action-error';

const error = (
  fieldErrors: ActionError['fieldErrors'],
  code = 'VALIDATION_FAILED',
): ActionError => ({
  code,
  message: 'Please check the highlighted fields.',
  fieldErrors,
});

describe('applyActionError', () => {
  it('puts field messages on their fields and nothing on the root', () => {
    const setError = vi.fn();
    const placed = applyActionError(setError, error({ gstin: ['Enter a valid GSTIN.'] }));
    expect(placed).toBe(true);
    expect(setError).toHaveBeenCalledTimes(1);
    expect(setError).toHaveBeenCalledWith('gstin', {
      type: 'server',
      message: 'Enter a valid GSTIN.',
    });
  });

  it('maps server paths through the mapper and sends unknown ones to the root', () => {
    const setError = vi.fn();
    applyActionError(
      setError,
      error({ 'input.value.gstin': ['Bad GSTIN'], 'tax.stateCode': ['Mismatch'], other: ['?'] }),
      { mapPath: stripPrefixes('input.value.', 'tax.') },
    );
    expect(setError).toHaveBeenCalledWith('gstin', {
      type: 'server',
      message: 'Bad GSTIN',
    });
    expect(setError).toHaveBeenCalledWith('stateCode', {
      type: 'server',
      message: 'Mismatch',
    });
    expect(setError).toHaveBeenCalledWith('root', { type: 'server', message: '?' });
  });

  it('uses the translated top-level message when no field matches', () => {
    const setError = vi.fn();
    const placed = applyActionError(setError, error({}, 'CONFLICT'));
    expect(placed).toBe(false);
    expect(setError).toHaveBeenCalledWith('root', {
      type: 'server',
      message: 'Please check the highlighted fields.',
    });
  });

  it('ignores fields the form does not have', () => {
    const setError = vi.fn();
    applyActionError(setError, error({ secret: ['Nope'] }), { fields: ['name'] });
    expect(setError).toHaveBeenCalledWith('root', { type: 'server', message: 'Nope' });
  });
});
