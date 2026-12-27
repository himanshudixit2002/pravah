'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '@pravah/ui-web/components/sheet';
import { Menu } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useState } from 'react';

export interface MobileMenuLink {
  readonly href: string;
  readonly label: string;
}

/** The header links in a sheet below the `md` breakpoint. */
export function PublicMobileMenu({
  links,
  title,
  description,
}: {
  readonly links: readonly MobileMenuLink[];
  readonly title: string;
  readonly description: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label={title}>
          <Menu aria-hidden="true" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72">
        <SheetTitle>{title}</SheetTitle>
        <SheetDescription className="sr-only">{description}</SheetDescription>
        <nav aria-label={title} className="mt-6 flex flex-col gap-1">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href as Route}
              onClick={() => setOpen(false)}
              className="rounded-md px-3 py-3 text-base font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </SheetContent>
    </Sheet>
  );
}
