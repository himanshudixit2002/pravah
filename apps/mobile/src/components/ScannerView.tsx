import Ionicons from '@expo/vector-icons/Ionicons';
import { Button, IconButton, Spinner, Text, useTheme } from '@pravah/ui-native';
import { CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera';
import { useIsFocused } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, StyleSheet, View } from 'react-native';

/** QR codes (invoices, vouchers, storefront links) plus the retail barcodes products carry. */
export const DEFAULT_BARCODE_TYPES: readonly BarcodeType[] = [
  'qr',
  'ean13',
  'ean8',
  'upc_a',
  'upc_e',
  'code128',
  'code39',
];

/** The same code is reported many times a second while in view; one scan per window. */
export const SCAN_COOLDOWN_MS = 1500;

export interface ScanResult {
  readonly data: string;
  readonly type: string;
}

export interface ScannerViewProps {
  readonly onScan: (scan: ScanResult) => void;
  readonly barcodeTypes?: readonly BarcodeType[];
  /** Stop reporting codes (while a result sheet is open). */
  readonly paused?: boolean;
  readonly testID?: string;
}

/**
 * Camera barcode and QR scanning for both modes: permission flow, torch, one result per code,
 * and the camera released whenever the screen loses focus.
 */
export function ScannerView({
  onScan,
  barcodeTypes = DEFAULT_BARCODE_TYPES,
  paused = false,
  testID,
}: ScannerViewProps) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const focused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const lastScan = useRef<{ data: string; at: number } | null>(null);

  if (permission === null) {
    return (
      <View className="flex-1 items-center justify-center" testID={testID}>
        <Spinner accessibilityLabel={t('common.loading')} />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View className="flex-1 items-center justify-center gap-3 px-6" testID={testID}>
        <Text variant="h4" align="center">
          {t('scanner.permissionTitle')}
        </Text>
        <Text tone="muted" align="center">
          {t('scanner.permissionDescription')}
        </Text>
        {permission.canAskAgain ? (
          <Button label={t('scanner.grant')} onPress={() => void requestPermission()} />
        ) : (
          <Button label={t('common.openSettings')} onPress={() => void Linking.openSettings()} />
        )}
      </View>
    );
  }

  const handleScan = (result: ScanResult) => {
    const now = Date.now();
    const previous = lastScan.current;
    if (
      previous !== null &&
      previous.data === result.data &&
      now - previous.at < SCAN_COOLDOWN_MS
    ) {
      return;
    }
    lastScan.current = { data: result.data, at: now };
    onScan({ data: result.data, type: result.type });
  };

  return (
    <View
      className="flex-1 overflow-hidden rounded-2xl bg-black"
      accessibilityLabel={t('scanner.label')}
      testID={testID}
    >
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        active={focused}
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: [...barcodeTypes] }}
        onBarcodeScanned={paused ? undefined : handleScan}
      />
      <View className="flex-1 items-center justify-center" pointerEvents="none">
        <View className="h-56 w-56 rounded-3xl border-2 border-white" />
      </View>
      <View className="flex-row items-center justify-between gap-3 p-4">
        <Text variant="bodySm" className="flex-1 text-white">
          {t('scanner.hint')}
        </Text>
        <IconButton
          icon={
            <Ionicons
              name={torch ? 'flashlight' : 'flashlight-outline'}
              size={22}
              color={theme.colors.primaryForeground}
            />
          }
          accessibilityLabel={torch ? t('scanner.torchOff') : t('scanner.torchOn')}
          accessibilityState={{ checked: torch }}
          variant="primary"
          round
          onPress={() => {
            setTorch((value) => !value);
          }}
        />
      </View>
    </View>
  );
}
