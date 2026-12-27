import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
} from '@pravah/ui-web/components/card';
import { type ReactNode } from 'react';

export interface AuthPageFrameProps {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly children: ReactNode;
  /** Secondary links under the card body ("New to Pravah? Create an account"). */
  readonly footer?: ReactNode;
}

/** The card every auth screen sits in: one `h1`, a short description, the form, then links. */
export function AuthPageFrame({ title, description, children, footer }: AuthPageFrameProps) {
  return (
    <div className="mx-auto w-full max-w-md">
      <Card>
        <CardHeader className="space-y-1.5">
          <h1 className="font-display text-2xl leading-tight font-bold tracking-tight">{title}</h1>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </CardHeader>
        <CardContent>{children}</CardContent>
        {footer ? (
          <CardFooter className="flex-wrap justify-center gap-x-1 text-sm text-muted-foreground">
            {footer}
          </CardFooter>
        ) : null}
      </Card>
    </div>
  );
}
