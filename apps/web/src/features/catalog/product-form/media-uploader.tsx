'use client';

import type { FileDto } from '@pravah/files';
import { FileDropzone, formatBytes } from '@pravah/ui-web/components/file-dropzone';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { uploadOneFile, type UploadDependencies } from '@/components/file-upload/upload-file';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { finalizeUpload, requestUpload } from '@/server/actions/files';

export interface UploadRules {
  readonly accept: readonly string[];
  readonly maxBytes: number;
}

/**
 * The files module's three-step upload (signed URL, direct upload, finalize) through the shell's
 * `uploadOneFile` and file actions. Unlike the shell's `FileUpload`, finished files leave the
 * dropzone at once: they appear in the media grid instead (SHELL_REQUESTS.md asks for an option).
 */
const dependencies: UploadDependencies = {
  requestUpload: (input) => requestUpload(input),
  finalizeUpload: (input) => finalizeUpload(input),
  putObject: async (target, file) => {
    const { error } = await getSupabaseBrowserClient()
      .storage.from(target.bucket)
      .uploadToSignedUrl(target.path, target.token, file, { contentType: target.contentType });
    return { error: error ? error.message : null };
  },
  measureImage: async (file) => {
    try {
      const bitmap = await createImageBitmap(file);
      const size = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return size;
    } catch {
      return null;
    }
  },
};

export interface MediaUploaderProps {
  readonly orgSlug: string;
  readonly rules: UploadRules;
  /** Free media slots on the product. */
  readonly remaining: number;
  readonly disabled?: boolean | undefined;
  /** Each finished upload, with a local preview URL of the bytes the merchant picked. */
  readonly onUploaded: (file: FileDto, previewUrl: string) => void;
}

export function MediaUploader({
  orgSlug,
  rules,
  remaining,
  disabled,
  onUploaded,
}: MediaUploaderProps) {
  const t = useTranslations('common.upload');
  const [pending, setPending] = useState<File[]>([]);
  const [progress, setProgress] = useState<Record<string, number>>({});

  const upload = async (accepted: File[]) => {
    setPending((current) => [...current, ...accepted]);
    for (const file of accepted) {
      setProgress((current) => ({ ...current, [file.name]: 10 }));
      const outcome = await uploadOneFile(
        file,
        { purpose: 'product_image', orgSlug },
        dependencies,
      );
      setPending((current) => current.filter((candidate) => candidate !== file));
      setProgress(({ [file.name]: _done, ...rest }) => rest);
      if (outcome.ok) {
        onUploaded(outcome.file, URL.createObjectURL(file));
      } else {
        const detail = typeof outcome.error === 'string' ? '' : ` ${outcome.error.message}`;
        toast.error(`${t('failed', { name: file.name })}${detail}`);
      }
    }
  };

  return (
    <FileDropzone
      files={pending}
      accept={rules.accept}
      maxSizeBytes={rules.maxBytes}
      maxFiles={Math.max(remaining, 0)}
      multiple
      disabled={disabled || remaining <= 0}
      progress={progress}
      onFilesAccepted={(accepted) => void upload(accepted)}
      labels={{
        title: t('title'),
        hint: t('hint'),
        browse: t('browse'),
        dropHere: t('dropHere'),
        wrongType: t('wrongType'),
        remove: (name) => t('remove', { name }),
        tooLarge: (bytes) => t('tooLarge', { size: formatBytes(bytes) }),
        tooMany: (count) => t('tooMany', { count }),
      }}
    />
  );
}
