'use client';

import { type FileDto, type FilePurpose } from '@pravah/files';
import { FileDropzone, formatBytes } from '@pravah/ui-web/components/file-dropzone';
import { toast } from '@pravah/ui-web/components/toaster';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { finalizeUpload, requestUpload } from '@/server/actions/files';
import { uploadOneFile, type UploadDependencies } from './upload-file';

export interface FileUploadProps {
  readonly purpose: FilePurpose;
  /** Organization files (logos, product images, documents); omit for avatars and claim uploads. */
  readonly orgSlug?: string;
  /** MIME types or extensions the picker offers; the server enforces the real allow-list. */
  readonly accept?: readonly string[];
  readonly maxSizeBytes?: number;
  readonly maxFiles?: number;
  /** Called with each file once it is `ready` (attach it to your record with its id). */
  readonly onUploaded: (file: FileDto) => void;
}

/**
 * The browser side of the upload flow (Server Actions, Supabase storage, image measuring), for
 * screens that run `uploadOneFile` themselves and render uploads their own way (product media).
 */
export const browserUploadDependencies: UploadDependencies = {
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

/**
 * Drag-and-drop or browse, then the files module's upload flow per file (signed URL, direct upload
 * to storage, finalize). Shows progress per file and a translated error per failure.
 */
export function FileUpload({
  purpose,
  orgSlug,
  accept,
  maxSizeBytes,
  maxFiles = 1,
  onUploaded,
}: FileUploadProps) {
  const t = useTranslations('common.upload');
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<Record<string, number>>({});

  const upload = async (accepted: File[]) => {
    setFiles((current) => [...current, ...accepted]);
    for (const file of accepted) {
      setProgress((current) => ({ ...current, [file.name]: 10 }));
      const outcome = await uploadOneFile(
        file,
        { purpose, ...(orgSlug ? { orgSlug } : {}) },
        browserUploadDependencies,
      );
      if (outcome.ok) {
        setProgress((current) => ({ ...current, [file.name]: 100 }));
        onUploaded(outcome.file);
      } else {
        setFiles((current) => current.filter((candidate) => candidate !== file));
        setProgress(({ [file.name]: _removed, ...rest }) => rest);
        const detail = typeof outcome.error === 'string' ? '' : ` ${outcome.error.message}`;
        toast.error(`${t('failed', { name: file.name })}${detail}`);
      }
    }
  };

  return (
    <FileDropzone
      files={files}
      accept={accept}
      maxSizeBytes={maxSizeBytes}
      maxFiles={maxFiles}
      multiple={maxFiles > 1}
      progress={progress}
      onFilesAccepted={(accepted) => void upload(accepted)}
      onRemove={(file) => setFiles((current) => current.filter((candidate) => candidate !== file))}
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
