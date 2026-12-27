import { type RoleDto } from '@pravah/organizations';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/features/company/shared/test-utils';
import { type PermissionGroup } from '../permission-groups';
import { RoleBuilder, type RoleBuilderProps } from './role-builder';

const GROUPS: PermissionGroup[] = [
  {
    key: 'sales',
    label: 'Sales',
    permissions: [
      { key: 'invoice.create', label: 'Create draft invoices' },
      { key: 'invoice.void', label: 'Void invoices' },
    ],
  },
  { key: 'team', label: 'Team', permissions: [{ key: 'team.view', label: 'See team members' }] },
];

const ROLE: RoleDto = {
  id: '00000000-0000-4000-8000-000000000001',
  organizationId: '00000000-0000-4000-8000-000000000002',
  key: 'billing_desk',
  name: 'Billing desk',
  description: null,
  isSystem: false,
  permissions: ['invoice.create'],
  version: 1,
};

function setup(overrides: Partial<RoleBuilderProps> = {}) {
  const onSubmit = vi.fn<RoleBuilderProps['onSubmit']>(async () => ({ ok: true as const, data: ROLE }));
  const onSaved = vi.fn();
  renderWithIntl(
    <RoleBuilder
      groups={GROUPS}
      granted={['invoice.create', 'team.view']}
      templates={[{ key: 'viewer', name: 'Viewer', permissions: ['team.view'] }]}
      onSubmit={onSubmit}
      onSaved={onSaved}
      onCancel={vi.fn()}
      {...overrides}
    />,
  );
  return { onSubmit, onSaved, user: userEvent.setup() };
}

describe('RoleBuilder', () => {
  it('toggles a whole area but never a permission the author does not hold', async () => {
    const { user } = setup();
    expect(screen.getByRole('checkbox', { name: /^Void invoices/ })).toBeDisabled();

    const salesArea = screen.getByRole('checkbox', { name: 'Select every Sales permission' });
    await user.click(salesArea);
    expect(screen.getByRole('checkbox', { name: /^Create draft invoices/ })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^Void invoices/ })).not.toBeChecked();
    expect(salesArea).toHaveAttribute('data-state', 'indeterminate');
    expect(screen.getByText('1 of 2')).toBeInTheDocument();

    await user.click(salesArea);
    expect(screen.getByRole('checkbox', { name: /^Create draft invoices/ })).not.toBeChecked();
    expect(salesArea).toHaveAttribute('data-state', 'unchecked');
  });

  it('derives the key from the name and saves the chosen permissions', async () => {
    const { onSubmit, onSaved, user } = setup();
    await user.type(screen.getByLabelText('Role name'), 'Billing desk');
    expect(screen.getByLabelText('Key')).toHaveValue('billing_desk');
    await user.click(screen.getByRole('checkbox', { name: /^Create draft invoices/ }));
    await user.click(screen.getByRole('checkbox', { name: /^See team members/ }));
    await user.click(screen.getByRole('button', { name: 'Create role' }));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith({
        key: 'billing_desk',
        name: 'Billing desk',
        description: null,
        permissions: ['invoice.create', 'team.view'],
      }),
    );
    expect(onSaved).toHaveBeenCalledWith(ROLE);
  });

  it('asks for at least one permission', async () => {
    const { onSubmit, user } = setup();
    await user.type(screen.getByLabelText('Role name'), 'Empty role');
    await user.click(screen.getByRole('button', { name: 'Create role' }));
    expect(await screen.findByText('Choose at least one permission.')).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('filters permissions by the search text', async () => {
    const { user } = setup();
    await user.type(screen.getByRole('searchbox', { name: 'Search permissions' }), 'void');
    expect(screen.getByRole('checkbox', { name: /^Void invoices/ })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: /^See team members/ })).not.toBeInTheDocument();
  });

  it('keeps the key of an existing role fixed', () => {
    setup({
      initial: {
        key: 'billing_desk',
        name: 'Billing desk',
        description: null,
        permissions: ['invoice.create'],
      },
    });
    expect(screen.getByLabelText('Key')).toHaveAttribute('readonly');
    expect(screen.getByRole('checkbox', { name: /^Create draft invoices/ })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
  });
});
