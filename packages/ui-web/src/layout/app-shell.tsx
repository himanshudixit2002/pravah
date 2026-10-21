'use client';

import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { SidebarProvider, SidebarTrigger, type SidebarProviderProps } from './sidebar';

export interface AppShellLabels {
  skipToContent: string;
}

const DEFAULT_LABELS: AppShellLabels = { skipToContent: 'Skip to content' };

export interface AppShellProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** A `<Sidebar>` tree. */
  sidebar: ReactNode;
  /** Topbar content; the shell adds the sidebar trigger on the left. */
  topbar?: ReactNode;
  children: ReactNode;
  labels?: Partial<AppShellLabels> | undefined;
  sidebarProps?: Omit<SidebarProviderProps, 'children'> | undefined;
  /** Removes the max-width so dashboards can use the full viewport. */
  fluid?: boolean | undefined;
}

/**
 * Sidebar + topbar + content. Responsive: the sidebar becomes a sheet below `lg`, collapses to a
 * rail with mod+b, and the topbar stays sticky. Includes a skip link for keyboard users.
 */
export const AppShell = forwardRef<HTMLDivElement, AppShellProps>(
  (
    { sidebar, topbar, children, labels: labelOverrides, sidebarProps, fluid, className, ...props },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    return (
      <SidebarProvider {...sidebarProps}>
        <div
          ref={ref}
          className={cn('flex min-h-dvh w-full bg-background text-foreground', className)}
          {...props}
        >
          <a
            href="#app-shell-content"
            className="bg-primary text-primary-foreground sr-only z-70 rounded-md px-3 py-2 text-sm font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
          >
            {labels.skipToContent}
          </a>
          {sidebar}
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="border-border sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur-md sm:px-6">
              <SidebarTrigger />
              <div className="flex min-w-0 flex-1 items-center gap-3">{topbar}</div>
            </header>
            <main
              id="app-shell-content"
              tabIndex={-1}
              className={cn(
                'flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8',
                !fluid && 'mx-auto w-full max-w-screen-2xl',
              )}
            >
              {children}
            </main>
          </div>
        </div>
      </SidebarProvider>
    );
  },
);
AppShell.displayName = 'AppShell';
