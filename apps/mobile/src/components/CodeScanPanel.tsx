import { useToast } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { audienceOf, parseDeepLink, type DeepLinkAudience } from '../lib/deeplinks';
import { useContainer } from '../providers/ContainerProvider';
import { useDeepLinks } from '../providers/DeepLinkProvider';
import { ScannerView, type ScanResult } from './ScannerView';

export interface CodeScanPanelProps {
  /**
   * Which Pravah links this scanner opens: public ones always, plus the current mode's own (a
   * cashier scanning a customer claim link must not be switched to customer mode).
   */
  readonly mode: Exclude<DeepLinkAudience, 'public'>;
  /** Everything else (product barcodes in business mode); unset shows a notice. */
  readonly onOtherCode?: ((scan: ScanResult) => void) | undefined;
}

/** Scanner shared by both modes: Pravah links (storefronts, draws, invites) open right away. */
export function CodeScanPanel({ mode, onOtherCode }: CodeScanPanelProps) {
  const { t } = useTranslation();
  const toast = useToast();
  const container = useContainer();
  const { open } = useDeepLinks();
  const handleScan = (scan: ScanResult) => {
    const parsed = parseDeepLink(scan.data, container.deepLinks);
    const audience = parsed === null ? null : audienceOf(parsed);
    const target = audience === 'public' || audience === mode ? parsed : null;
    container.analytics.track('code_scanned', { kind: target?.kind ?? scan.type });
    if (target !== null) {
      container.haptics.play('scanAccepted');
      open(target, 'scan');
      return;
    }
    if (onOtherCode) {
      onOtherCode(scan);
      return;
    }
    container.haptics.play('scanRejected');
    toast.show({ id: 'scan-result', title: t('scanner.notPravahCode'), tone: 'warning' });
  };
  return <ScannerView onScan={handleScan} testID="code-scanner" />;
}
