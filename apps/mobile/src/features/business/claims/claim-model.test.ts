import { isDecidable, riskLevel } from './claim-model';

describe('claim model', () => {
  it('bands the risk score the way rewards routes claims', () => {
    expect(riskLevel(0)).toBe('low');
    expect(riskLevel(29)).toBe('low');
    expect(riskLevel(30)).toBe('medium');
    expect(riskLevel(59)).toBe('medium');
    expect(riskLevel(60)).toBe('high');
    expect(riskLevel(100)).toBe('high');
  });

  it('allows a decision only while the claim waits for one', () => {
    expect(isDecidable('submitted')).toBe(true);
    expect(isDecidable('under_review')).toBe(true);
    expect(isDecidable('approved')).toBe(false);
    expect(isDecidable('rejected')).toBe(false);
    expect(isDecidable('auto_matched')).toBe(false);
  });
});
