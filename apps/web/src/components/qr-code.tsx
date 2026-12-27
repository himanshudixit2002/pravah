import { QrCodeImage } from '@pravah/ui-web/components/qr-code-image';
import { getTranslations } from 'next-intl/server';
import QRCode from 'qrcode';

export interface QrCodeProps {
  /** What the code encodes: a signed voucher or invoice payload, a URL. */
  readonly value: string;
  /** What it is, for screen readers ("Voucher PRV-1234"). */
  readonly label: string;
  /** Human-readable text under the code, usually the code itself. */
  readonly caption?: string;
  readonly size?: number;
  readonly className?: string;
}

/** Encodes on the server (no QR library in the browser bundle); errors are handled by the caller's boundary. */
export function qrDataUrl(value: string, size: number): Promise<string> {
  return QRCode.toDataURL(value, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: size * 2,
    color: { dark: '#1c1917', light: '#ffffff' },
  });
}

/** A scannable QR on a white quiet zone (readable in dark mode too). */
export async function QrCode({ value, label, caption, size = 160, className }: QrCodeProps) {
  const [src, t] = await Promise.all([qrDataUrl(value, size), getTranslations('common.qr')]);
  return (
    <QrCodeImage
      src={src}
      alt={t('alt', { label })}
      size={size}
      caption={caption}
      className={className}
    />
  );
}
