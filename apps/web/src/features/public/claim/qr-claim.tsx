'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { Camera, CameraOff, ImageUp, QrCode } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { signInPathFor } from '@/lib/routing/redirect';
import { QrClaimSchema } from '../model/claim-schemas';
import { submitQrClaim } from '../server/actions';
import { ClaimSuccess, FieldError, FormMessage, SignInToClaim, claimFieldErrors, useSubmitErrorMessage, type FieldErrors } from './claim-shared';

/** The slice of the Barcode Detection API this page uses (not in TypeScript's DOM types yet). */
interface DetectedBarcode {
  readonly rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<readonly DetectedBarcode[]>;
}
type BarcodeDetectorConstructor = new (options: { readonly formats: readonly string[] }) => BarcodeDetectorLike;

const SCAN_INTERVAL_MS = 300;

function barcodeDetector(): BarcodeDetectorConstructor | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as Window & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
  return candidate ?? null;
}

const noopSubscribe = () => () => undefined;

/** Whether this browser can read QR codes itself (false while server rendering). */
function useCanDetect(): boolean {
  return useSyncExternalStore(noopSubscribe, () => barcodeDetector() !== null, () => false);
}

/**
 * Claim route 1: scan the QR printed on a Pravah invoice with the camera (`BarcodeDetector`), read
 * it from a photo, or paste the code printed under it. A signed-in customer's scan is submitted at
 * once ("instant verification"); the rewards module checks the signature and evaluates the reward.
 */
export function QrClaim({ signedIn, returnPath }: { readonly signedIn: boolean; readonly returnPath: string }) {
  const t = useTranslations('public.claim');
  const router = useRouter();
  const ids = useId();
  const submitMessage = useSubmitErrorMessage();
  const canDetect = useCanDetect();
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [scanning, setScanning] = useState(false);
  const [payload, setPayload] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  const stopCamera = useCallback(() => {
    for (const track of stream.current?.getTracks() ?? []) track.stop();
    stream.current = null;
    setScanning(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const submit = useCallback(
    async (value: string) => {
      const parsed = QrClaimSchema.safeParse({ payload: value });
      if (!parsed.success) {
        setErrors(claimFieldErrors(parsed.error));
        return;
      }
      setErrors({});
      setMessage(null);
      if (!signedIn) return;
      setPending(true);
      const result = await submitQrClaim(parsed.data);
      setPending(false);
      if (result.ok) {
        setDone(true);
        return;
      }
      if (result.error.code === 'UNAUTHENTICATED') {
        router.push(signInPathFor(returnPath) as Route);
        return;
      }
      setMessage(submitMessage(result.error));
    },
    [signedIn, router, returnPath, submitMessage],
  );

  const found = useCallback(
    (value: string) => {
      setPayload(value);
      setNotice(t('qr.detected'));
      void submit(value);
    },
    [submit, t],
  );

  useEffect(() => {
    const Detector = barcodeDetector();
    if (!scanning || !Detector) return undefined;
    const detector = new Detector({ formats: ['qr_code'] });
    const timer = setInterval(() => {
      const element = video.current;
      if (!element || element.readyState < 2) return;
      detector
        .detect(element)
        .then((codes) => {
          const code = codes[0]?.rawValue;
          if (code) {
            stopCamera();
            found(code);
          }
        })
        .catch(() => undefined);
    }, SCAN_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [scanning, stopCamera, found]);

  const startCamera = async () => {
    setNotice(null);
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      stream.current = media;
      if (video.current) {
        video.current.srcObject = media;
        await video.current.play();
      }
      setScanning(true);
    } catch {
      setNotice(t('qr.cameraDenied'));
    }
  };

  const readPhoto = async (file: File | undefined) => {
    const Detector = barcodeDetector();
    if (!file || !Detector) return;
    try {
      const bitmap = await createImageBitmap(file);
      const codes = await new Detector({ formats: ['qr_code'] }).detect(bitmap);
      bitmap.close();
      const code = codes[0]?.rawValue;
      if (code) found(code);
      else setNotice(t('qr.notFound'));
    } catch {
      setNotice(t('qr.notFound'));
    }
  };

  if (done) {
    return (
      <ClaimSuccess
        onAnother={() => {
          setDone(false);
          setPayload('');
          setNotice(null);
        }}
      />
    );
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void submit(payload);
  };

  return (
    <div className="space-y-6">
      {canDetect ? (
        <div className="space-y-3">
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-border bg-muted">
            <video ref={video} aria-label={t('qr.videoLabel')} muted playsInline className="size-full object-cover" hidden={!scanning} />
            {!scanning ? (
              <div className="absolute inset-0 flex items-center justify-center text-muted-foreground">
                <QrCode aria-hidden="true" className="size-16" />
              </div>
            ) : (
              <div aria-hidden="true" className="pointer-events-none absolute inset-10 rounded-xl border-2 border-dashed border-white/80" />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {scanning ? (
              <Button type="button" variant="outline" leadingIcon={<CameraOff />} onClick={stopCamera}>
                {t('qr.stop')}
              </Button>
            ) : (
              <Button type="button" leadingIcon={<Camera />} onClick={() => void startCamera()}>
                {t('qr.start')}
              </Button>
            )}
            <Button asChild variant="outline" leadingIcon={<ImageUp />}>
              <label htmlFor={`${ids}-photo`} className="cursor-pointer">
                {t('qr.uploadPhoto')}
              </label>
            </Button>
            <input
              id={`${ids}-photo`}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              onChange={(event) => void readPhoto(event.target.files?.[0])}
            />
          </div>
          {scanning ? <p className="text-sm text-muted-foreground">{t('qr.scanning')}</p> : null}
        </div>
      ) : (
        <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">{t('qr.unsupported')}</p>
      )}
      {notice ? (
        <p role="status" className="text-sm font-medium text-foreground">
          {notice}
        </p>
      ) : null}
      <form onSubmit={onSubmit} noValidate className="space-y-3" aria-label={t('methods.qr')}>
        <div className="space-y-1.5">
          <Label htmlFor={`${ids}-payload`}>{t('qr.pasteLabel')}</Label>
          <Input
            id={`${ids}-payload`}
            value={payload}
            autoComplete="off"
            placeholder={t('qr.pastePlaceholder')}
            aria-invalid={errors.payload !== undefined || undefined}
            aria-describedby={errors.payload ? `${ids}-payload-error` : undefined}
            onChange={(event) => setPayload(event.target.value)}
          />
          <FieldError id={`${ids}-payload-error`} code={errors.payload} />
        </div>
        <FormMessage>{message}</FormMessage>
        {signedIn ? (
          <Button type="submit" size="lg" loading={pending} loadingLabel={t('submitting')}>
            {t('submit')}
          </Button>
        ) : (
          <SignInToClaim returnPath={returnPath} />
        )}
      </form>
    </div>
  );
}
