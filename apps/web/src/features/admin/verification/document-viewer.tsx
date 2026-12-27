'use client';

import { Button } from '@pravah/ui-web/components/button';
import { ExternalLink, FileText, FileWarning, ImageIcon } from 'lucide-react';
import Image from 'next/image';
import { useFormatter, useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/lib/cn';

/** A verification document with its short-lived URL and what the files module knows about it. */
export interface ReviewDocument {
  readonly fileId: string;
  /** Signed for a few minutes; `null` when it could not be signed. */
  readonly url: string | null;
  readonly expiresAt: string | null;
  readonly fileName: string | null;
  readonly contentType: string | null;
}

function isImage(document: ReviewDocument): boolean {
  return document.contentType?.startsWith('image/') ?? false;
}

/**
 * The reviewer's document viewer: images preview inline (the CSP admits storage images), other
 * files (PDFs) open in a new tab through their signed link, whose expiry is shown. Documents that
 * could not be signed say so instead of breaking the page.
 */
export function DocumentViewer({ documents }: { readonly documents: readonly ReviewDocument[] }) {
  const t = useTranslations('admin.verification.detail');
  const format = useFormatter();
  const [selected, setSelected] = useState(0);
  const current = documents[selected] ?? documents[0];
  if (!current) {
    return <p className="text-sm text-muted-foreground">{t('noDocuments')}</p>;
  }
  const label = (document: ReviewDocument, index: number) =>
    document.fileName ?? t('document', { index: index + 1 });

  return (
    <div className="grid gap-4 lg:grid-cols-[14rem_1fr]">
      <ul className="flex gap-2 overflow-x-auto lg:flex-col" aria-label={t('documents')}>
        {documents.map((document, index) => {
          const Icon = document.url === null ? FileWarning : isImage(document) ? ImageIcon : FileText;
          return (
            <li key={document.fileId} className="shrink-0">
              <button
                type="button"
                aria-pressed={index === selected}
                onClick={() => setSelected(index)}
                className={cn(
                  'flex w-full min-w-40 items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-sm',
                  'outline-none transition-colors duration-fast focus-visible:ring-2 focus-visible:ring-ring',
                  index === selected ? 'border-primary bg-primary/5' : 'hover:bg-muted',
                )}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{label(document, index)}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <figure className="grid gap-3">
        {current.url === null ? (
          <div
            role="alert"
            className="flex min-h-48 items-center justify-center rounded-xl border border-dashed border-destructive/40 p-6 text-sm text-destructive"
          >
            {t('documentFailed')}
          </div>
        ) : isImage(current) ? (
          <div className="relative h-[28rem] w-full overflow-hidden rounded-xl border border-border bg-muted">
            <Image
              src={current.url}
              alt={label(current, selected)}
              fill
              unoptimized
              sizes="(min-width: 1024px) 60vw, 100vw"
              className="object-contain"
            />
          </div>
        ) : (
          <div className="flex min-h-48 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            <FileText aria-hidden="true" className="size-8" />
            <p>{t('noPreview')}</p>
          </div>
        )}
        {current.url !== null ? (
          <figcaption className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              {current.expiresAt
                ? t('linkExpires', { time: format.dateTime(new Date(current.expiresAt), 'time') })
                : null}
            </span>
            <Button asChild variant="outline" size="sm" trailingIcon={<ExternalLink />}>
              <a href={current.url} target="_blank" rel="noopener noreferrer">
                {t('open')}
              </a>
            </Button>
          </figcaption>
        ) : null}
      </figure>
    </div>
  );
}
