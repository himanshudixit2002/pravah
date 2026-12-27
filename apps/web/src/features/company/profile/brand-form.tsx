'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { HexColorSchema } from '@pravah/organizations';
import { Button } from '@pravah/ui-web/components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@pravah/ui-web/components/card';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
} from '@pravah/ui-web/components/form';
import { Input } from '@pravah/ui-web/components/input';
import { toast } from '@pravah/ui-web/components/toaster';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FileUpload } from '@/components/file-upload/file-upload';
import { applyActionError, stripPrefixes } from '../shared/action-error';
import { KEYED_ERRORS, useFormErrorTranslator } from '../shared/form-errors';
import { useActionRunner } from '../shared/use-action-runner';
import { updateProfile } from './actions';

const BrandFormSchema = z.object({
  brandColor: z
    .string()
    .trim()
    .refine((value) => value === '' || HexColorSchema.safeParse(value).success, {
      message: 'HEX_COLOR_INVALID',
    }),
});

export interface BrandFormProps {
  readonly orgSlug: string;
  /** The organization's `version` for optimistic concurrency. */
  readonly version: number;
  readonly brandColor: string | null;
  readonly logoFileId: string | null;
  /** Public URL of the current logo, resolved on the server. */
  readonly logoUrl: string | null;
}

/**
 * Logo and brand colour, shared by documents and the storefront. A new logo is attached as soon as
 * it finishes uploading; the colour is saved with the form.
 */
export function BrandForm({ orgSlug, version, brandColor, logoFileId, logoUrl }: BrandFormProps) {
  const t = useTranslations('dashboard.company.brand');
  const tCommon = useTranslations('dashboard.company.common');
  const tActions = useTranslations('common.actions');
  const te = useFormErrorTranslator();
  const { pending, run } = useActionRunner();
  const form = useForm({
    resolver: zodResolver(BrandFormSchema, KEYED_ERRORS),
    defaultValues: { brandColor: brandColor ?? '' },
    mode: 'onTouched',
  });

  const setLogo = (fileId: string | null) =>
    run(
      () => updateProfile({ orgSlug, input: { expectedVersion: version, logoFileId: fileId } }),
      { success: fileId === null ? t('logoRemoved') : t('logoUpdated') },
    );

  const submit = async ({ brandColor: color }: z.output<typeof BrandFormSchema>) => {
    const result = await updateProfile({
      orgSlug,
      input: { expectedVersion: version, brandColor: color === '' ? null : color },
    });
    if (result.ok) {
      form.reset({ brandColor: result.data.brandColor ?? '' });
      toast.success(tCommon('saved'));
      return;
    }
    applyActionError(form.setError, result.error, { mapPath: stripPrefixes('input.') });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6 md:grid-cols-[12rem_1fr]">
        <div className="grid content-start gap-3">
          <p className="text-sm font-medium">{t('logo')}</p>
          <div className="flex size-32 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted">
            {logoUrl ? (
              <Image
                src={logoUrl}
                alt={t('logoAlt')}
                width={128}
                height={128}
                className="size-full object-contain"
              />
            ) : (
              <span className="px-3 text-center text-xs text-muted-foreground">{t('noLogo')}</span>
            )}
          </div>
          {logoFileId ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={pending}
              onClick={() => setLogo(null)}
            >
              {t('removeLogo')}
            </Button>
          ) : null}
        </div>
        <div className="grid content-start gap-6">
          <div className="grid gap-2">
            <FileUpload
              purpose="logo"
              orgSlug={orgSlug}
              accept={['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']}
              onUploaded={(file) => setLogo(file.id)}
            />
            <p className="text-xs text-muted-foreground">{t('logoHint')}</p>
          </div>
          <Form form={form} onSubmit={submit} className="grid gap-4">
            <FormField
              control={form.control}
              name="brandColor"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('color')}</FormLabel>
                  <div className="flex items-center gap-3">
                    <input
                      type="color"
                      aria-label={t('colorPicker')}
                      value={/^#[0-9a-f]{6}$/i.test(field.value) ? field.value : '#000000'}
                      onChange={(event) => field.onChange(event.target.value)}
                      className="size-10 shrink-0 cursor-pointer rounded-md border border-border bg-background p-1"
                    />
                    <FormControl>
                      <Input {...field} placeholder="#E8590C" maxLength={7} className="max-w-40" />
                    </FormControl>
                  </div>
                  <FormDescription>{t('colorHint')}</FormDescription>
                  <FormMessage t={te} />
                </FormItem>
              )}
            />
            <FormRootMessage />
            <CardFooter className="justify-end p-0">
              <Button
                type="submit"
                loading={form.formState.isSubmitting}
                disabled={!form.formState.isDirty}
              >
                {tActions('save')}
              </Button>
            </CardFooter>
          </Form>
        </div>
      </CardContent>
    </Card>
  );
}
