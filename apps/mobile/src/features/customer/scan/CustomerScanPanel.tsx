import { useToast } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { ScannerView, type ScanResult } from '@/components/ScannerView';
import { useContainer } from '@/providers/ContainerProvider';
import { useDeepLinks } from '@/providers/DeepLinkProvider';
import { parseScannedCode, type ScanPayload, type ScanRejection } from './scan-payload';

export const SCAN_REJECTION_KEYS = {
  empty: 'customer.scan.rejected.empty',
  malformedInvoice: 'customer.scan.rejected.malformedInvoice',
  businessLink: 'customer.scan.rejected.businessLink',
  foreign: 'scanner.notPravahCode',
} as const satisfies Record<ScanRejection, string>;

export type InvoiceScan = Extract<ScanPayload, { kind: 'invoice' }>;

export interface CustomerScanPanelProps {
  readonly onInvoice: (invoice: InvoiceScan) => void;
  /** Stops reading codes while a claim is submitting or its result is open. */
  readonly paused: boolean;
}

/**
 * The customer Scan tab's camera: invoice QR codes start a claim, Pravah links open (public and
 * customer ones), anything else gets a clear notice. Built on the shell's `ScannerView` so the
 * camera pauses while the result sheet is up and one receipt is never claimed twice.
 */
export function CustomerScanPanel({ onInvoice, paused }: CustomerScanPanelProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const container = useContainer();
  const { open } = useDeepLinks();

  const handleScan = (scan: ScanResult) => {
    const payload = parseScannedCode(scan.data, container.deepLinks);
    switch (payload.kind) {
      case 'invoice':
        container.analytics.track('code_scanned', { kind: 'invoice' });
        container.haptics.play('scanAccepted');
        onInvoice(payload);
        return;
      case 'link':
        container.analytics.track('code_scanned', { kind: payload.target.kind });
        container.haptics.play('scanAccepted');
        open(payload.target, 'scan');
        return;
      case 'unsupported':
        container.analytics.track('code_scanned', { kind: scan.type });
        container.haptics.play('scanRejected');
        toast.show({ id: 'scan-result', title: t(SCAN_REJECTION_KEYS[payload.reason]), tone: 'warning' });
    }
  };

  return <ScannerView onScan={handleScan} paused={paused} testID="code-scanner" />;
}
