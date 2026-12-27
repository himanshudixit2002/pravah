'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Printer } from 'lucide-react';

/** Opens the browser's print dialog; the page's print styles hide the app frame. */
export function PrintButton({ label }: { readonly label: string }) {
  return (
    <Button
      variant="outline"
      leadingIcon={<Printer />}
      onClick={() => window.print()}
      className="print:hidden"
    >
      {label}
    </Button>
  );
}
