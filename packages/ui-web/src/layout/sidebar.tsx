'use client';

import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { Slot } from 'radix-ui';
import { PanelLeft } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { localStorageAdapter, type StorageAdapter } from '../lib/storage';
import { useMediaQuery } from '../lib/use-media-query';
import { matchesShortcut, isEditableTarget } from '../lib/keyboard';
import { Button } from '../components/button';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '../components/sheet';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/tooltip';
import { Separator } from '../components/separator';

export const SIDEBAR_STORAGE_KEY = 'pravah.sidebar';
export const SIDEBAR_WIDTH = '16rem';
export const SIDEBAR_WIDTH_COLLAPSED = '4rem';
const MOBILE_QUERY = '(max-width: 1023px)';

export interface SidebarLabels {
  toggle: string;
  navigation: string;
}

const DEFAULT_LABELS: SidebarLabels = { toggle: 'Toggle sidebar', navigation: 'Main navigation' };

interface SidebarContextValue {
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
  toggle: () => void;
  isMobile: boolean;
  openMobile: boolean;
  setOpenMobile: (open: boolean) => void;
  labels: SidebarLabels;
}

const SidebarContext = createContext<SidebarContextValue | null>(null);

export function useSidebar(): SidebarContextValue {
  const context = useContext(SidebarContext);
  if (!context) throw new Error('useSidebar must be used within <SidebarProvider>');
  return context;
}

interface CollapsedStore {
  subscribe: (onChange: () => void) => () => void;
  getSnapshot: () => boolean;
  getServerSnapshot: () => boolean;
  set: (value: boolean) => void;
}

function createCollapsedStore(
  storage: StorageAdapter,
  key: string,
  fallback: boolean,
): CollapsedStore {
  const listeners = new Set<() => void>();
  let cached: boolean | null = null;
  return {
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    getSnapshot: () => {
      if (cached === null) {
        const stored = storage.get(key);
        cached = stored === null ? fallback : stored === 'collapsed';
      }
      return cached;
    },
    getServerSnapshot: () => fallback,
    set: (value) => {
      cached = value;
      storage.set(key, value ? 'collapsed' : 'expanded');
      listeners.forEach((listener) => listener());
    },
  };
}

export interface SidebarProviderProps {
  children: ReactNode;
  defaultCollapsed?: boolean | undefined;
  collapsed?: boolean | undefined;
  onCollapsedChange?: ((collapsed: boolean) => void) | undefined;
  storage?: StorageAdapter | undefined;
  storageKey?: string | undefined;
  /** "mod+b" by default. */
  shortcut?: string | null | undefined;
  labels?: Partial<SidebarLabels> | undefined;
}

export function SidebarProvider({
  children,
  defaultCollapsed = false,
  collapsed: controlled,
  onCollapsedChange,
  storage,
  storageKey = SIDEBAR_STORAGE_KEY,
  shortcut = 'mod+b',
  labels: labelOverrides,
}: SidebarProviderProps) {
  const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
  const [store] = useState(() =>
    createCollapsedStore(storage ?? localStorageAdapter(), storageKey, defaultCollapsed),
  );
  const stored = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const collapsed = controlled ?? stored;
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const [openMobile, setOpenMobile] = useState(false);

  const setCollapsed = useCallback(
    (next: boolean) => {
      if (controlled === undefined) store.set(next);
      onCollapsedChange?.(next);
    },
    [controlled, onCollapsedChange, store],
  );
  const toggle = useCallback(() => {
    if (isMobile) setOpenMobile((open) => !open);
    else setCollapsed(!collapsed);
  }, [isMobile, collapsed, setCollapsed]);

  useSidebarShortcut(shortcut, toggle);

  const value = useMemo(
    () => ({ collapsed, setCollapsed, toggle, isMobile, openMobile, setOpenMobile, labels }),
    [collapsed, setCollapsed, toggle, isMobile, openMobile, labels],
  );
  return (
    <SidebarContext.Provider value={value}>
      <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
    </SidebarContext.Provider>
  );
}

/** Keyboard shortcut (default mod+b) that toggles the sidebar unless the user is typing. */
export function useSidebarShortcut(shortcut: string | null | undefined, toggle: () => void): void {
  useEffect(() => {
    if (!shortcut) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (matchesShortcut(event, shortcut) && !isEditableTarget(event.target)) {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcut, toggle]);
}

export interface SidebarProps extends HTMLAttributes<HTMLElement> {
  /** Title announced for the mobile sheet. */
  mobileTitle?: string | undefined;
}

/** The sidebar surface: fixed rail on desktop (collapsible to icons), a sheet on phones. */
export const Sidebar = forwardRef<HTMLElement, SidebarProps>(
  ({ className, children, mobileTitle, ...props }, ref) => {
    const { collapsed, isMobile, openMobile, setOpenMobile, labels } = useSidebar();
    if (isMobile) {
      return (
        <Sheet open={openMobile} onOpenChange={setOpenMobile}>
          <SheetContent
            side="left"
            className="bg-sidebar text-sidebar-foreground w-72 p-0"
            hideClose
          >
            <SheetTitle className="sr-only">{mobileTitle ?? labels.navigation}</SheetTitle>
            <SheetDescription className="sr-only">{labels.navigation}</SheetDescription>
            <nav aria-label={labels.navigation} className="flex h-full flex-col">
              {children}
            </nav>
          </SheetContent>
        </Sheet>
      );
    }
    return (
      <aside
        ref={ref}
        data-collapsed={collapsed ? '' : undefined}
        // Width is a layout property and never animates (motion rule 1): collapsing is instant.
        className={cn(
          'group/sidebar border-sidebar-border bg-sidebar text-sidebar-foreground sticky top-0 hidden h-dvh shrink-0 flex-col border-r lg:flex',
          className,
        )}
        style={{ width: collapsed ? SIDEBAR_WIDTH_COLLAPSED : SIDEBAR_WIDTH }}
        {...props}
      >
        <nav aria-label={labels.navigation} className="flex h-full flex-col overflow-hidden">
          {children}
        </nav>
      </aside>
    );
  },
);
Sidebar.displayName = 'Sidebar';

export const SidebarHeader = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('flex h-16 shrink-0 items-center gap-2 px-3', className)}
      {...props}
    />
  ),
);
SidebarHeader.displayName = 'SidebarHeader';

export const SidebarContent = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 py-2', className)}
      {...props}
    />
  ),
);
SidebarContent.displayName = 'SidebarContent';

export const SidebarFooter = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'border-sidebar-border mt-auto flex shrink-0 flex-col gap-2 border-t p-2',
        className,
      )}
      {...props}
    />
  ),
);
SidebarFooter.displayName = 'SidebarFooter';

export const SidebarGroup = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('flex flex-col gap-1', className)} {...props} />
  ),
);
SidebarGroup.displayName = 'SidebarGroup';

export const SidebarGroupLabel = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'text-2xs text-muted-foreground px-3 pb-1 font-semibold tracking-wider uppercase',
        'group-data-collapsed/sidebar:sr-only',
        className,
      )}
      {...props}
    />
  ),
);
SidebarGroupLabel.displayName = 'SidebarGroupLabel';

export const SidebarMenu = forwardRef<HTMLUListElement, HTMLAttributes<HTMLUListElement>>(
  ({ className, ...props }, ref) => (
    <ul ref={ref} className={cn('flex flex-col gap-0.5', className)} {...props} />
  ),
);
SidebarMenu.displayName = 'SidebarMenu';

export const SidebarMenuItem = forwardRef<HTMLLIElement, HTMLAttributes<HTMLLIElement>>(
  ({ className, ...props }, ref) => (
    <li ref={ref} className={cn('relative', className)} {...props} />
  ),
);
SidebarMenuItem.displayName = 'SidebarMenuItem';

export interface SidebarMenuButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  asChild?: boolean | undefined;
  active?: boolean | undefined;
  icon?: ReactNode;
  /** Count or status chip at the trailing edge. */
  badge?: ReactNode;
  /** Text shown in the tooltip when collapsed; defaults to the children text. */
  tooltip?: string | undefined;
}

/** Navigation entry. When the rail is collapsed only the icon shows and the label moves to a tooltip. */
export const SidebarMenuButton = forwardRef<HTMLButtonElement, SidebarMenuButtonProps>(
  ({ asChild, active, icon, badge, tooltip, className, children, onClick, ...props }, ref) => {
    const { collapsed, isMobile, setOpenMobile } = useSidebar();
    const Comp = asChild ? Slot.Root : 'button';
    const button = (
      <Comp
        ref={ref}
        aria-current={active ? 'page' : undefined}
        data-active={active ? '' : undefined}
        className={cn(
          'text-sidebar-foreground flex min-h-10 w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm font-medium',
          'duration-fast transition-[background-color,color]',
          'hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
          'focus-visible:ring-ring outline-none focus-visible:ring-2',
          'data-active:bg-sidebar-primary/10 data-active:text-sidebar-primary',
          'disabled:pointer-events-none disabled:opacity-50',
          '[&_svg]:size-5 [&_svg]:shrink-0',
          collapsed && !isMobile && 'justify-center px-0',
          className,
        )}
        {...props}
        // Composed after the spread so a consumer's navigation handler cannot replace the close.
        onClick={(event) => {
          onClick?.(event);
          if (isMobile) setOpenMobile(false);
        }}
      >
        {icon}
        <span className={cn('flex-1 truncate', collapsed && !isMobile && 'sr-only')}>
          {children}
        </span>
        {badge && !(collapsed && !isMobile) ? <span className="ml-auto">{badge}</span> : null}
      </Comp>
    );
    if (!collapsed || isMobile) return button;
    return (
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent side="right">
          {tooltip ?? (typeof children === 'string' ? children : null)}
        </TooltipContent>
      </Tooltip>
    );
  },
);
SidebarMenuButton.displayName = 'SidebarMenuButton';

export function SidebarSeparator({ className }: { className?: string | undefined }) {
  return <Separator className={cn('bg-sidebar-border my-1', className)} />;
}

export interface SidebarTriggerProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'onClick'
> {}

/** Hamburger / collapse button for the topbar. */
export const SidebarTrigger = forwardRef<HTMLButtonElement, SidebarTriggerProps>(
  ({ className, ...props }, ref) => {
    const { toggle, labels, collapsed, isMobile, openMobile } = useSidebar();
    return (
      <Button
        ref={ref}
        variant="ghost"
        size="icon"
        aria-label={labels.toggle}
        aria-expanded={isMobile ? openMobile : !collapsed}
        onClick={toggle}
        className={className}
        {...props}
      >
        <PanelLeft />
      </Button>
    );
  },
);
SidebarTrigger.displayName = 'SidebarTrigger';
