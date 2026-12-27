'use client';

import type { VerificationRequestDto } from '@pravah/organizations';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@pravah/ui-web/components/card';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { toast } from '@pravah/ui-web/components/toaster';
import { BadgeCheck, Hourglass, ShieldAlert, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useState, useTransition } from 'react';
import { FileUpload } from '@/components/file-upload/file-upload';
import { formatDate } from '@/i18n/format';
import { requestVerification } from '../profile/actions';
import { verificationState } from './verification-state';

const MAX_DOCUMENTS = 10;

export interface VerificationCardProps {
  readonly orgSlug: string;
  readonly verifiedAt: string | null;
  readonly latest: VerificationRequestDto | null;
  readonly timeZone: string;
}

/**
 * The verified badge flow: upload documents (GST certificate, shop licence), submit, and follow the
 * status. Platform admins decide; a rejection shows their reason and allows a new request.
 */
export function VerificationCard({ orgSlug, verifiedAt, latest, timeZone }: VerificationCardProps) {
  const t = useTranslations('dashboard.company.verification');
  const locale = useLocale();
  const notesId = useId();
  const [files, setFiles] = useState<{ readonly id: string; readonly name: string }[]>([]);
  const [notes, setNotes] = useState('');
  const [pending, startTransition] = useTransition();
  const state = verificationState(verifiedAt, latest);
  const date = (value: string) => formatDate(value, { locale, timeZone });

  const submit = () =>
    startTransition(async () => {
      const result = await requestVerification({
        orgSlug,
        input: { documentFileIds: files.map((file) => file.id), notes: notes.trim() || null },
      });
      if (result.ok) {
        toast.success(t('submitted'));
        setFiles([]);
        setNotes('');
      } else {
        toast.error(result.error.message);
      }
    });

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-lg">{t('title')}</CardTitle>
          {state === 'verified' ? (
            <Badge variant="success" icon={<BadgeCheck aria-hidden="true" />}>
              {t('verified')}
            </Badge>
          ) : state === 'pending' ? (
            <Badge variant="info" icon={<Hourglass aria-hidden="true" />}>
              {t('pending')}
            </Badge>
          ) : state === 'rejected' ? (
            <Badge variant="destructive" icon={<ShieldAlert aria-hidden="true" />}>
              {t('rejected')}
            </Badge>
          ) : (
            <Badge variant="outline">{t('notVerified')}</Badge>
          )}
        </div>
        <CardDescription>
          {state === 'verified' && verifiedAt
            ? t('verifiedSince', { date: date(verifiedAt) })
            : state === 'pending' && latest
              ? t('pendingSince', { date: date(latest.createdAt) })
              : t('description')}
        </CardDescription>
      </CardHeader>
      {state === 'none' || state === 'rejected' ? (
        <>
          <CardContent className="grid gap-4">
            {state === 'rejected' && latest?.reason ? (
              <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
                {t('reason', { reason: latest.reason })}
              </p>
            ) : null}
            <FileUpload
              purpose="verification_doc"
              orgSlug={orgSlug}
              maxFiles={MAX_DOCUMENTS}
              accept={['application/pdf', 'image/png', 'image/jpeg']}
              onUploaded={(file) =>
                setFiles((current) => [...current, { id: file.id, name: file.fileName ?? file.id }])
              }
            />
            {files.length > 0 ? (
              <ul className="grid gap-1 text-sm">
                {files.map((file) => (
                  <li key={file.id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{file.name}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t('removeDocument', { name: file.name })}
                      onClick={() => setFiles((current) => current.filter((item) => item.id !== file.id))}
                    >
                      <X aria-hidden="true" />
                    </Button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="grid gap-2">
              <label htmlFor={notesId} className="text-sm font-medium">
                {t('notes')}
              </label>
              <Textarea
                id={notesId}
                value={notes}
                maxLength={1000}
                rows={3}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
          </CardContent>
          <CardFooter className="justify-between gap-3">
            <p className="text-xs text-muted-foreground">{t('documentsHint')}</p>
            <Button loading={pending} disabled={files.length === 0} onClick={submit}>
              {t('submit')}
            </Button>
          </CardFooter>
        </>
      ) : null}
    </Card>
  );
}
