import { QrCodeView } from '@pravah/ui-native';
import { useMemo } from 'react';
import { encodeQr, type QrErrorLevel } from './qr-encoder';

export interface PayloadQrCodeProps {
  /** The exact text to encode (a signed voucher payload); never altered on the device. */
  readonly payload: string;
  readonly size: number;
  readonly accessibilityLabel: string;
  readonly level?: QrErrorLevel;
  readonly testID?: string | undefined;
}

/** Encodes a payload on the device and draws it with the design system's QR view. */
export function PayloadQrCode({
  payload,
  size,
  accessibilityLabel,
  level = 'M',
  testID,
}: PayloadQrCodeProps) {
  const modules = useMemo(() => encodeQr(payload, { level }).modules, [payload, level]);
  return (
    <QrCodeView
      modules={modules}
      size={size}
      quietZone={4}
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    />
  );
}
