import { describe, expect, it } from 'vitest';
import { Textarea } from '../components/textarea';
import { renderWithProviders, screen } from './test-utils';

describe('Textarea', () => {
  it('counts characters for uncontrolled usage', async () => {
    const { user } = renderWithProviders(
      <Textarea aria-label="Notes" showCount maxLength={50} defaultValue="Hi" />,
    );
    expect(screen.getByText('2 / 50')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Notes'), ' there');
    expect(screen.getByText('8 / 50')).toBeInTheDocument();
  });

  it('announces the count only near the limit', async () => {
    const { user } = renderWithProviders(<Textarea aria-label="Notes" showCount maxLength={12} />);
    const counter = screen.getByText('0 / 12');
    expect(counter).toHaveAttribute('aria-live', 'off');
    await user.type(screen.getByLabelText('Notes'), 'seven ch');
    expect(screen.getByText('8 / 12')).toHaveAttribute('aria-live', 'polite');
  });
});
