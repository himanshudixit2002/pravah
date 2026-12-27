import { claim, iso, reward } from '../testing/fixtures';
import { claimOutcome, claimSteps, claimTone, sortRewards } from './claim-status';

const labels = { submitted: 'Submitted', review: 'Review', approved: 'Approved', rejected: 'Rejected' };
const time = (value: string) => `at ${value}`;

describe('claimOutcome', () => {
  it('celebrates approved claims with rewards and explains the rest', () => {
    expect(claimOutcome(claim({ rewards: [reward({ id: 'r', kind: 'voucher' })] }))).toBe('rewarded');
    expect(claimOutcome(claim({ status: 'auto_matched', rewards: [reward({ id: 'r', kind: 'points' })] }))).toBe(
      'rewarded',
    );
    expect(claimOutcome(claim({ rewards: [] }))).toBe('approved');
    expect(claimOutcome(claim({ status: 'submitted' }))).toBe('pending');
    expect(claimOutcome(claim({ status: 'under_review' }))).toBe('pending');
    expect(claimOutcome(claim({ status: 'rejected' }))).toBe('rejected');
  });

  it('colours statuses consistently', () => {
    expect(claimTone('approved')).toBe('success');
    expect(claimTone('auto_matched')).toBe('success');
    expect(claimTone('rejected')).toBe('danger');
    expect(claimTone('under_review')).toBe('warning');
    expect(claimTone('submitted')).toBe('info');
  });
});

describe('sortRewards', () => {
  it('puts games and vouchers before points and perks', () => {
    const sorted = sortRewards([
      reward({ id: '1', kind: 'points' }),
      reward({ id: '2', kind: 'draw_entries' }),
      reward({ id: '3', kind: 'instant_win_play' }),
      reward({ id: '4', kind: 'voucher' }),
    ]);
    expect(sorted.map((item) => item.kind)).toEqual(['instant_win_play', 'voucher', 'draw_entries', 'points']);
  });
});

describe('claimSteps', () => {
  it('shows review in progress for a submitted claim', () => {
    const steps = claimSteps(claim({ status: 'under_review', decidedAt: null }), labels, time);
    expect(steps.map((step) => [step.id, step.status])).toEqual([
      ['submitted', 'done'],
      ['review', 'active'],
      ['decision', 'pending'],
    ]);
  });

  it('skips the review step when the claim matched automatically', () => {
    const steps = claimSteps(claim({ status: 'auto_matched' }), labels, time);
    expect(steps.map((step) => [step.id, step.status])).toEqual([
      ['submitted', 'done'],
      ['decision', 'done'],
    ]);
  });

  it('ends a rejected claim with an error step at the decision time', () => {
    const decidedAt = iso(-1000);
    const reviewedAt = iso(-5000);
    const steps = claimSteps(
      claim({ status: 'rejected', decidedAt, history: [{ status: 'under_review', at: reviewedAt }] }),
      labels,
      time,
    );
    expect(steps).toEqual([
      { id: 'submitted', title: 'Submitted', time: expect.any(String), status: 'done' },
      { id: 'review', title: 'Review', time: `at ${reviewedAt}`, status: 'done' },
      { id: 'decision', title: 'Rejected', time: `at ${decidedAt}`, status: 'error' },
    ]);
  });
});
