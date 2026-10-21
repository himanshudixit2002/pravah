import { render, type RenderOptions } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement, ReactNode } from 'react';
import { MotionProvider } from '../motion/provider';
import { TooltipProvider } from '../components/tooltip';

function Providers({ children }: { children: ReactNode }) {
  return (
    <MotionProvider>
      <TooltipProvider>{children}</TooltipProvider>
    </MotionProvider>
  );
}

/** Renders with the package providers and returns a user-event instance. */
export function renderWithProviders(ui: ReactElement, options?: Omit<RenderOptions, 'wrapper'>) {
  const user = userEvent.setup();
  return { user, ...render(ui, { wrapper: Providers, ...options }) };
}

export { screen, within, waitFor, act, fireEvent } from '@testing-library/react';
