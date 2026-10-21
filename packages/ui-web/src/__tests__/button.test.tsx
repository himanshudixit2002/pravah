import { describe, expect, it, vi } from 'vitest';
import { Button } from '../components/button';
import { renderWithProviders, screen } from './test-utils';

describe('Button', () => {
  it('applies variant and size classes', () => {
    renderWithProviders(
      <>
        <Button variant="destructive">Delete</Button>
        <Button variant="outline" size="sm">
          Small
        </Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveClass('bg-destructive');
    expect(screen.getByRole('button', { name: 'Small' })).toHaveClass('border-input', 'h-8');
  });

  it('shows a spinner, is busy and blocks clicks while loading', async () => {
    const onClick = vi.fn();
    const { user } = renderWithProviders(
      <Button loading loadingLabel="Saving" onClick={onClick}>
        Save
      </Button>,
    );
    const button = screen.getByRole('button', { name: /Save/ });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toBeDisabled();
    expect(screen.getByText('Saving')).toBeInTheDocument();
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('respects disabled', async () => {
    const onClick = vi.fn();
    const { user } = renderWithProviders(
      <Button disabled onClick={onClick}>
        Nope
      </Button>,
    );
    await user.click(screen.getByRole('button', { name: 'Nope' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('activates with the keyboard', async () => {
    const onClick = vi.fn();
    const { user } = renderWithProviders(<Button onClick={onClick}>Go</Button>);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Go' })).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('renders the child element with asChild', () => {
    renderWithProviders(
      <Button asChild variant="link">
        <a href="/invoices">Invoices</a>
      </Button>,
    );
    const link = screen.getByRole('link', { name: 'Invoices' });
    expect(link).toHaveAttribute('href', '/invoices');
    expect(link).toHaveClass('text-primary');
  });
});
