'use client';

import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type HTMLAttributes,
} from 'react';
import { CloudUpload, File as FileIcon, X } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { formatNumber } from '../lib/number-format';
import { Button } from './button';

export type FileRejectionReason = 'too-large' | 'wrong-type' | 'too-many';

export interface FileRejection {
  file: File;
  reason: FileRejectionReason;
}

export interface FileDropzoneLabels {
  title: string;
  hint: string;
  browse: string;
  remove: (name: string) => string;
  tooLarge: (maxBytes: number) => string;
  wrongType: string;
  tooMany: (max: number) => string;
  dropHere: string;
}

const DEFAULT_LABELS: FileDropzoneLabels = {
  title: 'Drag and drop files here',
  hint: 'or',
  browse: 'Browse files',
  remove: (name) => `Remove ${name}`,
  tooLarge: (maxBytes) => `Files must be under ${formatBytes(maxBytes)}`,
  wrongType: 'This file type is not allowed',
  tooMany: (max) => `You can add up to ${max} files`,
  dropHere: 'Drop to upload',
};

export interface FileDropzoneProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onChange'> {
  /** MIME types or extensions, e.g. ['image/*', '.pdf']. */
  accept?: readonly string[] | undefined;
  maxSizeBytes?: number | undefined;
  maxFiles?: number | undefined;
  multiple?: boolean | undefined;
  disabled?: boolean | undefined;
  /** Controlled list of accepted files; previews are generated for images. */
  files: readonly File[];
  onFilesAccepted: (files: File[]) => void;
  onFilesRejected?: ((rejections: FileRejection[]) => void) | undefined;
  onRemove?: ((file: File, index: number) => void) | undefined;
  labels?: Partial<FileDropzoneLabels> | undefined;
  /** Per-file upload progress 0..100 keyed by `file.name`; shows a bar when present. */
  progress?: Readonly<Record<string, number>> | undefined;
  invalid?: boolean | undefined;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${formatNumber(bytes / 1024, { fractionDigits: 0 })} KB`;
  return `${formatNumber(bytes / (1024 * 1024), { fractionDigits: 1 })} MB`;
}

function matchesAccept(file: File, accept: readonly string[] | undefined): boolean {
  if (!accept || accept.length === 0) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return accept.some((rule) => {
    const pattern = rule.toLowerCase();
    if (pattern.startsWith('.')) return name.endsWith(pattern);
    if (pattern.endsWith('/*')) return type.startsWith(pattern.slice(0, -1));
    return type === pattern;
  });
}

/** Validates a selection against the dropzone rules. Exported so forms can reuse it. */
export function partitionFiles(
  candidates: readonly File[],
  rules: {
    accept?: readonly string[] | undefined;
    maxSizeBytes?: number | undefined;
    remainingSlots?: number | undefined;
  },
): { accepted: File[]; rejected: FileRejection[] } {
  const accepted: File[] = [];
  const rejected: FileRejection[] = [];
  for (const file of candidates) {
    if (!matchesAccept(file, rules.accept)) {
      rejected.push({ file, reason: 'wrong-type' });
    } else if (rules.maxSizeBytes !== undefined && file.size > rules.maxSizeBytes) {
      rejected.push({ file, reason: 'too-large' });
    } else if (rules.remainingSlots !== undefined && accepted.length >= rules.remainingSlots) {
      rejected.push({ file, reason: 'too-many' });
    } else {
      accepted.push(file);
    }
  }
  return { accepted, rejected };
}

function useObjectUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file?.type.startsWith('image/') || typeof URL.createObjectURL !== 'function')
      return undefined;
    const objectUrl = URL.createObjectURL(file);
    // Deferred so the state write happens outside the synchronous effect body.
    const frame = requestAnimationFrame(() => setUrl(objectUrl));
    return () => {
      cancelAnimationFrame(frame);
      URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [file]);
  return url;
}

function FilePreview({
  file,
  onRemove,
  removeLabel,
  progress,
}: {
  file: File;
  onRemove?: (() => void) | undefined;
  removeLabel: string;
  progress?: number | undefined;
}) {
  const url = useObjectUrl(file);
  return (
    <li className="border-border bg-card motion-safe:animate-rise flex items-center gap-3 rounded-lg border p-2 pr-3">
      <span className="bg-muted text-muted-foreground flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md">
        {url ? (
          <img src={url} alt="" className="size-full object-cover" />
        ) : (
          <FileIcon className="size-5" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{file.name}</span>
        <span className="text-muted-foreground block text-xs">{formatBytes(file.size)}</span>
        {progress !== undefined ? (
          <span
            className="bg-muted mt-1 block h-1 w-full overflow-hidden rounded-full"
            aria-hidden="true"
          >
            <span
              className="bg-primary duration-base block h-full rounded-full transition-transform"
              style={{ transform: `translateX(-${100 - Math.min(100, progress)}%)` }}
            />
          </span>
        ) : null}
      </span>
      {onRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={removeLabel}
          onClick={onRemove}
        >
          <X />
        </Button>
      ) : null}
    </li>
  );
}

/** Drag-and-drop upload surface with validation, previews and progress. The hidden input stays keyboard-accessible. */
export const FileDropzone = forwardRef<HTMLDivElement, FileDropzoneProps>(
  (
    {
      accept,
      maxSizeBytes,
      maxFiles,
      multiple = true,
      disabled,
      files,
      onFilesAccepted,
      onFilesRejected,
      onRemove,
      labels: labelOverrides,
      progress,
      invalid,
      className,
      ...props
    },
    ref,
  ) => {
    const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
    const inputId = useId();
    const inputRef = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    const handleFiles = (list: FileList | File[] | null) => {
      if (!list) return;
      const candidates = Array.from(list);
      const remaining = maxFiles === undefined ? undefined : Math.max(0, maxFiles - files.length);
      const { accepted, rejected } = partitionFiles(
        multiple ? candidates : candidates.slice(0, 1),
        { accept, maxSizeBytes, remainingSlots: remaining },
      );
      if (rejected.length > 0) {
        const first = rejected[0];
        if (first) {
          setMessage(
            first.reason === 'too-large' && maxSizeBytes !== undefined
              ? labels.tooLarge(maxSizeBytes)
              : first.reason === 'too-many' && maxFiles !== undefined
                ? labels.tooMany(maxFiles)
                : labels.wrongType,
          );
        }
        onFilesRejected?.(rejected);
      } else {
        setMessage(null);
      }
      if (accepted.length > 0) onFilesAccepted(accepted);
    };

    const onDrop = (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragging(false);
      if (disabled) return;
      handleFiles(event.dataTransfer.files);
    };

    return (
      <div ref={ref} className={cn('grid gap-3', className)} {...props}>
        <div
          onDragOver={(event) => {
            event.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          data-dragging={dragging ? '' : undefined}
          className={cn(
            'border-border bg-card/50 relative flex min-h-36 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center',
            'duration-base ease-emphasized transition-[border-color,background-color,transform]',
            'has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-ring/40 has-[input:focus-visible]:ring-2',
            dragging && 'border-primary bg-primary/5 scale-[1.01]',
            (invalid ?? message) && 'border-destructive',
            disabled && 'cursor-not-allowed opacity-60',
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              'bg-primary/10 text-primary duration-base ease-emphasized flex size-12 items-center justify-center rounded-full transition-transform [&_svg]:size-6',
              dragging && '-translate-y-1',
            )}
          >
            <CloudUpload />
          </span>
          <p className="text-sm font-medium text-foreground">
            {dragging ? labels.dropHere : labels.title}
          </p>
          <p className="text-muted-foreground text-xs">
            {labels.hint}{' '}
            <label
              htmlFor={inputId}
              className={cn(
                'text-primary cursor-pointer font-medium underline-offset-4 hover:underline',
                disabled && 'pointer-events-none',
              )}
            >
              {labels.browse}
            </label>
          </p>
          {accept || maxSizeBytes ? (
            <p className="text-2xs text-muted-foreground">
              {accept ? accept.join(', ') : null}
              {accept && maxSizeBytes ? ' · ' : null}
              {maxSizeBytes ? labels.tooLarge(maxSizeBytes) : null}
            </p>
          ) : null}
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            className="sr-only"
            accept={accept?.join(',')}
            multiple={multiple}
            disabled={disabled}
            aria-invalid={(invalid ?? message) ? true : undefined}
            onChange={(event) => {
              handleFiles(event.target.files);
              event.target.value = '';
            }}
          />
        </div>
        {message ? (
          <p role="alert" className="text-destructive text-xs">
            {message}
          </p>
        ) : null}
        {files.length > 0 ? (
          <ul className="grid gap-2">
            {files.map((file, index) => (
              <FilePreview
                key={`${file.name}-${file.size}-${index}`}
                file={file}
                removeLabel={labels.remove(file.name)}
                progress={progress?.[file.name]}
                onRemove={onRemove ? () => onRemove(file, index) : undefined}
              />
            ))}
          </ul>
        ) : null}
      </div>
    );
  },
);
FileDropzone.displayName = 'FileDropzone';
