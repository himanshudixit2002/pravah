import { describe, expect, it } from 'vitest';
import { normalizeTags, validateBirthday, validateGstin, validateProfile } from './profile';

describe('profile validation', () => {
  it('fills from a base on updates', () => {
    const base = validateProfile({
      displayName: 'A',
      phone: '9876543210',
      tags: ['x'],
      consent: { marketing: true },
    });
    expect(base.ok).toBe(true);
    if (!base.ok) return;
    const next = validateProfile({ displayName: 'B' }, base.value);
    expect(next.ok && next.value).toMatchObject({
      displayName: 'B',
      phone: '+919876543210',
      tags: ['x'],
      consent: { marketing: true, whatsapp: false },
    });
    const cleared = validateProfile({ displayName: 'B', phone: '', tags: [] }, base.value);
    expect(cleared.ok && cleared.value).toMatchObject({ phone: null, tags: [] });
  });

  it('implies b2b from a gstin', () => {
    const r = validateProfile({ displayName: 'Co', gstin: '27AAPFU0939F1ZV', isB2b: false });
    expect(r.ok && r.value.isB2b).toBe(true);
  });

  it('validates tags, birthdays and gstins', () => {
    expect(normalizeTags(['  B ', 'a', 'b', ''])).toEqual({ ok: true, value: ['a', 'b'] });
    expect(validateBirthday('2024-02-29').ok).toBe(true);
    expect(validateBirthday('2023-02-29').ok).toBe(false);
    expect(validateGstin('27aapfu0939f1zv')).toEqual({ ok: true, value: '27AAPFU0939F1ZV' });
    expect(validateGstin('27AAPFU0939F1Z').ok).toBe(false);
  });
});
