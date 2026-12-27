'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@pravah/ui-web/components/dialog';
import { Input } from '@pravah/ui-web/components/input';
import { Spinner } from '@pravah/ui-web/components/spinner';
import { Camera, ScanBarcode } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition } from 'react';
import { formatQuantity } from '@/features/catalog/shared/quantity';
import { scanStockAction, type ScanResult } from '../server/actions';
import type { Location } from '../server/load';
import { useInventoryErrors } from '../shared/use-inventory-errors';

/** The slice of the Barcode Detection API this dialog uses (not in TypeScript's DOM types yet). */
interface DetectedBarcode {
  readonly rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<readonly DetectedBarcode[]>;
}
interface BarcodeDetectorConstructor {
  new (options?: { formats?: readonly string[] }): BarcodeDetectorLike;
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'];
const SCAN_INTERVAL_MS = 300;

function barcodeDetector(): BarcodeDetectorConstructor | null {
  const candidate = (globalThis as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
  return candidate ?? null;
}

/**
 * Point the camera at a barcode (Barcode Detection API, where the browser has it) or type the
 * code, and see the item's stock at every location. Nothing is changed from here.
 */
export function ScannerDialog({
  orgSlug,
  locations,
  open,
  onOpenChange,
}: {
  readonly orgSlug: string;
  readonly locations: readonly Location[];
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('dashboard.inventory.scanner');
  const locale = useLocale();
  const errors = useInventoryErrors();
  const video = useRef<HTMLVideoElement | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState(false);
  const [code, setCode] = useState('');
  const [result, setResult] = useState<ScanResult | null | undefined>(undefined);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const supported = barcodeDetector() !== null;

  const look = (value: string) => {
    const trimmed = value.trim();
    if (trimmed === '') return;
    setCode(trimmed);
    startTransition(async () => {
      const found = await scanStockAction({ orgSlug, code: trimmed });
      if (found.ok) {
        setResult(found.data);
        setFailure(null);
      } else {
        setFailure(errors.message(found.error));
      }
    });
  };

  // the camera loop calls the latest `look` without restarting the camera on every render
  const lookLatest = useRef(look);
  useEffect(() => {
    lookLatest.current = look;
  });

  useEffect(() => {
    const Detector = barcodeDetector();
    if (!open || !cameraOn || Detector === null) return undefined;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    const detector = new Detector({ formats: FORMATS });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then(async (media) => {
        if (stopped) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = media;
        const element = video.current;
        if (!element) return;
        element.srcObject = media;
        await element.play();
        timer = window.setInterval(() => {
          void detector.detect(element).then((codes) => {
            const first = codes[0]?.rawValue;
            if (first) {
              window.clearInterval(timer);
              setCameraOn(false);
              lookLatest.current(first);
            }
          });
        }, SCAN_INTERVAL_MS);
      })
      .catch(() => {
        setCameraError(true);
        setCameraOn(false);
      });
    return () => {
      stopped = true;
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [open, cameraOn]);

  const locationName = (id: string) => locations.find((location) => location.id === id)?.name ?? '—';

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setCameraOn(false);
          setResult(undefined);
          setCode('');
        }
        onOpenChange(next);
      }}
    >
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{supported ? t('description') : t('descriptionNoCamera')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {supported ? (
            cameraOn ? (
              <div className="overflow-hidden rounded-lg bg-black">
                <video ref={video} className="aspect-video w-full object-cover" muted playsInline aria-label={t('camera')} />
              </div>
            ) : (
              <Button type="button" variant="outline" leadingIcon={<Camera />} onClick={() => setCameraOn(true)}>
                {t('useCamera')}
              </Button>
            )
          ) : null}
          {cameraError ? <p className="text-sm text-destructive">{t('cameraError')}</p> : null}
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              look(code);
            }}
          >
            <Input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder={t('codePlaceholder')}
              aria-label={t('code')}
              maxLength={64}
              autoComplete="off"
              prefix={<ScanBarcode />}
            />
            <Button type="submit" loading={pending}>
              {t('look')}
            </Button>
          </form>
          <div aria-live="polite">
            {pending ? (
              <div className="flex justify-center p-4">
                <Spinner label={t('looking')} />
              </div>
            ) : failure ? (
              <p className="text-sm text-destructive">{failure}</p>
            ) : result === null ? (
              <p className="text-sm text-muted-foreground">{t('notFound', { code })}</p>
            ) : result ? (
              <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
                <p className="font-medium">{result.name}</p>
                {result.sku ? <p className="text-xs text-muted-foreground">{result.sku}</p> : null}
                {result.levels.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('noStock')}</p>
                ) : (
                  <ul className="flex flex-col gap-1 text-sm">
                    {result.levels.map((level) => (
                      <li key={level.locationId} className="flex items-center justify-between gap-2">
                        <span>{locationName(level.locationId)}</span>
                        <span className="flex items-center gap-2 tabular-nums">
                          {t('onHand', { quantity: formatQuantity(level.onHand, locale), unit: result.unit })}
                          {level.isLow ? (
                            <Badge variant="warning" size="sm">
                              {t('low')}
                            </Badge>
                          ) : null}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
