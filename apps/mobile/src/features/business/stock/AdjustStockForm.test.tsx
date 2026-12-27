import { screen, userEvent } from '@testing-library/react-native';
import { renderWithProviders } from '@/test-utils/render';
import { AdjustStockForm } from './AdjustStockForm';

function renderForm(overrides: Partial<Parameters<typeof AdjustStockForm>[0]> = {}) {
  const onSubmit = jest.fn();
  const view = renderWithProviders(
    <AdjustStockForm
      unit="pcs"
      onHand="12"
      submitting={false}
      errorMessage={null}
      onSubmit={onSubmit}
      {...overrides}
    />,
  );
  return { onSubmit, view };
}

describe('AdjustStockForm', () => {
  it('refuses to save without a quantity or a reason', async () => {
    const { onSubmit, view } = renderForm();
    await view;

    await userEvent.setup().press(screen.getByRole('button', { name: 'Save adjustment' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(
      screen.getByText('Enter a quantity above zero with at most three decimals.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Give a reason for this change.')).toBeOnTheScreen();
  });

  it('records damaged stock taken off the shelf as a write-off', async () => {
    const { onSubmit, view } = renderForm();
    await view;
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Quantity to change (pcs)'), '2');
    await user.press(screen.getByRole('radio', { name: 'Damaged' }));

    expect(screen.getByText('On hand 12 → 10 pcs')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Save adjustment' }));

    expect(onSubmit).toHaveBeenCalledWith({
      kind: 'damage',
      delta: '-2',
      counted: null,
      reason: 'Damaged',
    });
  });

  it('sets the counted quantity, an empty shelf included', async () => {
    const { onSubmit, view } = renderForm();
    await view;
    const user = userEvent.setup();

    await user.press(screen.getByRole('tab', { name: 'Count' }));
    await user.type(screen.getByLabelText('Counted quantity (pcs)'), '0');
    await user.press(screen.getByRole('radio', { name: 'Recount' }));
    await user.press(screen.getByRole('button', { name: 'Save adjustment' }));

    expect(onSubmit).toHaveBeenCalledWith({
      kind: 'adjustment',
      delta: null,
      counted: '0',
      reason: 'Recount',
    });
  });

  it("stores the cashier's own words for another reason", async () => {
    const { onSubmit, view } = renderForm();
    await view;
    const user = userEvent.setup();

    await user.press(screen.getByRole('tab', { name: 'Add' }));
    await user.type(screen.getByLabelText('Quantity to change (pcs)'), '5');
    await user.press(screen.getByRole('radio', { name: 'Other' }));
    await user.press(screen.getByRole('button', { name: 'Save adjustment' }));
    expect(onSubmit).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Reason in your words'), 'Supplier bonus pack');
    await user.press(screen.getByRole('button', { name: 'Save adjustment' }));

    expect(onSubmit).toHaveBeenCalledWith({
      kind: 'adjustment',
      delta: '5',
      counted: null,
      reason: 'Supplier bonus pack',
    });
  });

  it('shows the refusal the server sent back', async () => {
    const { view } = renderForm({ errorMessage: 'Not enough stock of this item at this branch.' });
    await view;

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Not enough stock of this item at this branch.',
    );
  });
});
