import { Card, CardContent, CardHeader, CardTitle } from '@pravah/ui-web';
import type { Route } from 'next';
import Link from 'next/link';
import { type ReactNode } from 'react';

/** The frame every home widget shares: a title, an optional "view all" link and the content. */
export function WidgetCard({
  title,
  link,
  children,
}: {
  readonly title: ReactNode;
  readonly link?: { readonly href: string; readonly label: string } | undefined;
  readonly children: ReactNode;
}) {
  return (
    <Card className="h-full">
      <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
        <CardTitle className="text-base">{title}</CardTitle>
        {link ? (
          <Link
            href={link.href as Route}
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {link.label}
          </Link>
        ) : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** What an empty widget says instead of an empty box. */
export function WidgetEmpty({ children }: { readonly children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;
}
