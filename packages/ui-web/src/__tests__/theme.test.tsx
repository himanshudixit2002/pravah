import { describe, expect, it } from 'vitest';
import { memoryStorage } from '../lib/storage';
import { ThemeProvider, ThemeToggle, useTheme } from '../components/theme';
import { renderWithProviders, screen } from './test-utils';

function Current() {
  const { theme, resolvedTheme } = useTheme();
  return (
    <p>
      {theme}/{resolvedTheme}
    </p>
  );
}

describe('ThemeProvider', () => {
  it('applies the dark class on html and persists through the storage adapter', async () => {
    const storage = memoryStorage();
    const { user } = renderWithProviders(
      <ThemeProvider storage={storage} defaultTheme="light">
        <ThemeToggle variant="switch" />
        <Current />
      </ThemeProvider>,
    );
    expect(document.documentElement).not.toHaveClass('dark');
    expect(screen.getByText('light/light')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Change theme' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(screen.getByText('dark/dark')).toBeInTheDocument();
    expect(storage.get('pravah.theme')).toBe('dark');
  });

  it('restores the stored theme', () => {
    const storage = memoryStorage({ 'pravah.theme': 'dark' });
    renderWithProviders(
      <ThemeProvider storage={storage}>
        <Current />
      </ThemeProvider>,
    );
    expect(screen.getByText('dark/dark')).toBeInTheDocument();
    expect(document.documentElement).toHaveClass('dark');
  });
});
