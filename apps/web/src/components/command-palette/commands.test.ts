import { describe, expect, it, vi } from 'vitest';
import { visibleItems } from '@/navigation/access';
import { DASHBOARD_CREATE_ACTIONS, DASHBOARD_ITEMS } from '@/navigation/dashboard';
import { buildPaletteGroups } from './commands';

function setup(permissions: '*' | readonly string[], features: Record<string, boolean> = {}) {
  const navigate = vi.fn();
  const setTheme = vi.fn();
  const showShortcuts = vi.fn();
  const access = { permissions, features };
  const groups = buildPaletteGroups({
    base: '/app/acme',
    items: visibleItems(DASHBOARD_ITEMS, access),
    createActions: visibleItems(DASHBOARD_CREATE_ACTIONS, access),
    labels: {
      groups: { navigation: 'Go to', create: 'Create', preferences: 'Preferences' },
      item: (key) => `item:${key}`,
      create: (key) => `create:${key}`,
      locked: 'Not in your plan',
      theme: { light: 'Light', dark: 'Dark', system: 'System' },
      shortcuts: 'Shortcuts',
    },
    navigate,
    setTheme,
    showShortcuts,
  });
  return { groups, navigate, setTheme, showShortcuts };
}

describe('buildPaletteGroups', () => {
  it('offers create actions, destinations and preferences, in that order', () => {
    const { groups } = setup('*');
    expect(groups.map((group) => group.id)).toEqual(['create', 'navigation', 'preferences']);
  });

  it('navigates to the destination below the organization', () => {
    const { groups, navigate } = setup('*');
    groups
      .find((group) => group.id === 'create')
      ?.items.find((item) => item.id === 'create:invoice')
      ?.onSelect();
    expect(navigate).toHaveBeenCalledWith('/app/acme/sales/invoices/new');
  });

  it('keeps permission-filtered entries out and marks plan-locked ones', () => {
    const { groups } = setup(['invoice.view', 'pos.use']);
    const navigation = groups.find((group) => group.id === 'navigation')?.items ?? [];
    expect(navigation.map((item) => item.id)).toEqual(['go:home', 'go:invoices', 'go:pos']);
    expect(navigation.find((item) => item.id === 'go:pos')?.description).toBe('Not in your plan');
    expect(groups.find((group) => group.id === 'create')).toBeUndefined();
  });

  it('switches theme and opens the shortcuts help', () => {
    const { groups, setTheme, showShortcuts } = setup('*');
    const preferences = groups.find((group) => group.id === 'preferences')?.items ?? [];
    preferences.find((item) => item.id === 'theme:dark')?.onSelect();
    preferences.find((item) => item.id === 'shortcuts')?.onSelect();
    expect(setTheme).toHaveBeenCalledWith('dark');
    expect(showShortcuts).toHaveBeenCalledOnce();
  });
});
