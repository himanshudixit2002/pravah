import {
  Fragment,
  forwardRef,
  type AnchorHTMLAttributes,
  type HTMLAttributes,
  type ReactNode,
} from 'react';
import { Slot } from 'radix-ui';
import { ChevronRight, Ellipsis } from 'lucide-react';
import { cn } from '../lib/cn';

export interface BreadcrumbProps extends HTMLAttributes<HTMLElement> {
  label?: string | undefined;
}

const DEFAULT_LABEL = 'Breadcrumb';

export const Breadcrumb = forwardRef<HTMLElement, BreadcrumbProps>(
  ({ label = DEFAULT_LABEL, ...props }, ref) => <nav ref={ref} aria-label={label} {...props} />,
);
Breadcrumb.displayName = 'Breadcrumb';

export const BreadcrumbList = forwardRef<HTMLOListElement, HTMLAttributes<HTMLOListElement>>(
  ({ className, ...props }, ref) => (
    <ol
      ref={ref}
      className={cn(
        'text-muted-foreground flex flex-wrap items-center gap-1.5 text-sm break-words sm:gap-2',
        className,
      )}
      {...props}
    />
  ),
);
BreadcrumbList.displayName = 'BreadcrumbList';

export const BreadcrumbItem = forwardRef<HTMLLIElement, HTMLAttributes<HTMLLIElement>>(
  ({ className, ...props }, ref) => (
    <li ref={ref} className={cn('inline-flex items-center gap-1.5', className)} {...props} />
  ),
);
BreadcrumbItem.displayName = 'BreadcrumbItem';

export interface BreadcrumbLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  asChild?: boolean | undefined;
}

export const BreadcrumbLink = forwardRef<HTMLAnchorElement, BreadcrumbLinkProps>(
  ({ asChild, className, ...props }, ref) => {
    const Comp = asChild ? Slot.Root : 'a';
    return (
      <Comp
        ref={ref}
        className={cn(
          'duration-fast focus-visible:ring-ring rounded-sm transition-colors outline-none hover:text-foreground focus-visible:ring-2',
          className,
        )}
        {...props}
      />
    );
  },
);
BreadcrumbLink.displayName = 'BreadcrumbLink';

export const BreadcrumbPage = forwardRef<HTMLSpanElement, HTMLAttributes<HTMLSpanElement>>(
  ({ className, ...props }, ref) => (
    <span
      ref={ref}
      role="link"
      aria-disabled="true"
      aria-current="page"
      className={cn('font-medium text-foreground', className)}
      {...props}
    />
  ),
);
BreadcrumbPage.displayName = 'BreadcrumbPage';

export function BreadcrumbSeparator({
  children,
  className,
  ...props
}: HTMLAttributes<HTMLLIElement>) {
  return (
    <li
      role="presentation"
      aria-hidden="true"
      className={cn('[&>svg]:size-3.5', className)}
      {...props}
    >
      {children ?? <ChevronRight />}
    </li>
  );
}

export function BreadcrumbEllipsis({
  className,
  label = 'More',
  ...props
}: HTMLAttributes<HTMLSpanElement> & { label?: string | undefined }) {
  return (
    <span
      role="presentation"
      aria-hidden="true"
      className={cn('flex size-6 items-center justify-center', className)}
      {...props}
    >
      <Ellipsis className="size-4" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export interface BreadcrumbCrumb {
  label: ReactNode;
  href?: string | undefined;
}

/** Shorthand for the usual trail: the last crumb is the current page. */
export function Breadcrumbs({
  items,
  label,
  className,
}: {
  items: readonly BreadcrumbCrumb[];
  label?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <Breadcrumb label={label} className={className}>
      <BreadcrumbList>
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return (
            <Fragment key={index}>
              <BreadcrumbItem>
                {last || !item.href ? (
                  <BreadcrumbPage>{item.label}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink href={item.href}>{item.label}</BreadcrumbLink>
                )}
              </BreadcrumbItem>
              {last ? null : <BreadcrumbSeparator />}
            </Fragment>
          );
        })}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
