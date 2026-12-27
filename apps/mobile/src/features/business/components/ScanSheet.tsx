import { BottomSheet } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ScannerView, type ScanResult } from '@/components/ScannerView';

export interface ScanSheetProps {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  /** One scan per opening: the sheet closes as the code is handed over. */
  readonly onScan: (scan: ScanResult) => void;
  readonly testID?: string | undefined;
}

/**
 * The shared camera scanner in a sheet, for adding products at the counter, checking stock or
 * reading a customer's voucher QR without leaving the screen.
 */
export function ScanSheet({ open, title, onClose, onScan, testID }: ScanSheetProps) {
  const { t } = useTranslation();
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={title}
      snapPoints={[0.75]}
      closeLabel={t('common.close')}
      testID={testID}
    >
      <View className="flex-1 pb-2">
        {open ? (
          <ScannerView
            onScan={(scan) => {
              onClose();
              onScan(scan);
            }}
            {...(testID === undefined ? {} : { testID: `${testID}-camera` })}
          />
        ) : null}
      </View>
    </BottomSheet>
  );
}
