import { describe, expect, it } from 'vitest';
import { TEMPLATE_KEYS, TemplateRegistry, defineTemplate, isTemplateKey } from './templates';

const alwaysOk = {
  safeParse: (input: unknown) => ({ success: true as const, data: input as { name: string } }),
};
const alwaysFails = {
  safeParse: () => ({
    success: false as const,
    error: { issues: [{ path: ['name'], message: 'Required' }] },
  }),
};

describe('defineTemplate', () => {
  it('builds a definition with defaults and renders', () => {
    const t = defineTemplate('order.status_changed', 2, {
      category: 'orders',
      channels: ['push', 'in_app', 'push'],
      params: alwaysOk,
      render: (p, locale) => ({ title: `${p.name}-${locale}`, body: '', deepLink: null, data: {} }),
    });
    expect(t.key).toBe('order.status_changed');
    expect(t.version).toBe(2);
    expect(t.priority).toBe('normal');
    expect(t.digest).toBeNull();
    expect(t.channels).toEqual(['push', 'in_app']);
    expect(t.render({ name: 'x' }, 'hi-IN').title).toBe('x-hi-IN');
    expect(t.parseParams({ name: 'x' })).toEqual({ ok: true, value: { name: 'x' } });
  });

  it('turns schema issues into InvalidTemplateParams', () => {
    const t = defineTemplate('order.status_changed', 1, {
      category: 'orders',
      channels: ['in_app'],
      params: alwaysFails,
      render: () => ({ title: '', body: '', deepLink: null, data: {} }),
    });
    const parsed = t.parseParams({});
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error.code).toBe('NOTIFICATION_TEMPLATE_PARAMS_INVALID');
    expect(parsed.error.details).toEqual({
      templateKey: 'order.status_changed',
      issues: ['name: Required'],
    });
  });

  it('rejects bad versions, empty channels and digest windows', () => {
    const base = {
      category: 'orders' as const,
      params: alwaysOk,
      render: () => ({ title: '', body: '', deepLink: null, data: {} }),
    };
    expect(() =>
      defineTemplate('order.status_changed', 0, { ...base, channels: ['push'] }),
    ).toThrow(/version/);
    expect(() =>
      defineTemplate('order.status_changed', 1.5, { ...base, channels: ['push'] }),
    ).toThrow(/version/);
    expect(() => defineTemplate('order.status_changed', 1, { ...base, channels: [] })).toThrow(
      /channel/,
    );
    expect(() =>
      defineTemplate('order.status_changed', 1, {
        ...base,
        channels: ['push'],
        digest: { windowMinutes: 0 },
      }),
    ).toThrow(/digest/);
  });
});

describe('TemplateRegistry', () => {
  const a = defineTemplate('claim.approved', 1, {
    category: 'claims',
    channels: ['in_app'],
    params: alwaysOk,
    render: () => ({ title: '', body: '', deepLink: null, data: {} }),
  });

  it('looks templates up and reports unknown keys', () => {
    const registry = new TemplateRegistry([a]);
    expect(registry.get('claim.approved')).toBe(a);
    expect(registry.get('claim.rejected')).toBeNull();
    expect(registry.keys()).toEqual(['claim.approved']);
    expect(registry.all()).toEqual([a]);
    expect(registry.require('claim.approved')).toEqual({ ok: true, value: a });
    const missing = registry.require('nope');
    expect(!missing.ok && missing.error.code).toBe('NOTIFICATION_TEMPLATE_NOT_FOUND');
    const known = registry.require('claim.rejected');
    expect(known.ok).toBe(false);
  });

  it('refuses duplicate keys', () => {
    expect(() => new TemplateRegistry([a, a])).toThrow(/Duplicate/);
  });

  it('knows its keys', () => {
    expect(isTemplateKey('stock.low')).toBe(true);
    expect(isTemplateKey('stock.high')).toBe(false);
    expect(TEMPLATE_KEYS).toHaveLength(19);
  });
});
