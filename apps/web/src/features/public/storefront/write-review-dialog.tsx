'use client';

import { Button } from '@pravah/ui-web/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@pravah/ui-web/components/dialog';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { Rating } from '@pravah/ui-web/components/rating';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { PenLine } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useId, useState, useTransition, type FormEvent } from 'react';
import { signInPathFor } from '@/lib/routing/redirect';
import { notify } from '../components/notify';
import { PUBLIC_NOT_CONNECTED } from '../model/loaded';
import { postReview } from '../server/actions';

const TITLE_MAX = 120;
const BODY_MAX = 2000;

/**
 * "Write a review" for signed-in customers: stars, an optional headline and text. The reviews
 * module decides the verified-purchase badge (an invoice of theirs from this business).
 */
export function WriteReviewDialog({
  organizationId,
  productId = null,
  slug,
  subjectName,
  returnPath,
}: {
  readonly organizationId: string;
  readonly productId?: string | null;
  readonly slug: string;
  readonly subjectName: string;
  /** Where sign-in brings the visitor back to. */
  readonly returnPath: string;
}) {
  const t = useTranslations('public');
  const router = useRouter();
  const ids = useId();
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (rating < 1) {
      setError(t('reviewForm.ratingRequired'));
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await postReview({
        organizationId,
        productId,
        slug,
        rating,
        title: title.trim() || null,
        body: body.trim() || null,
      });
      if (result.ok) {
        setOpen(false);
        setRating(0);
        setTitle('');
        setBody('');
        await notify.success(t('reviewForm.posted'));
        router.refresh();
        return;
      }
      if (result.error.code === 'UNAUTHENTICATED') {
        router.push(signInPathFor(returnPath) as Route);
        return;
      }
      setError(result.error.code === PUBLIC_NOT_CONNECTED ? t('reviewForm.notConnected') : result.error.message || t('reviewForm.failed'));
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" leadingIcon={<PenLine />}>
          {t('storefront.reviews.write')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="space-y-5" noValidate>
          <DialogHeader>
            <DialogTitle>{t('reviewForm.title', { name: subjectName })}</DialogTitle>
            <DialogDescription>{t('reviewForm.description')}</DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('reviewForm.rating')}</legend>
            <Rating
              value={rating}
              onChange={setRating}
              size="lg"
              name={`${ids}-rating`}
              labels={{
                rating: t('reviewForm.rating'),
                star: (value) => t('storefront.reviews.stars', { stars: value }),
                current: (value) => t('storefront.reviews.average', { rating: value }),
              }}
            />
          </fieldset>
          <div className="space-y-1.5">
            <Label htmlFor={`${ids}-title`}>{t('reviewForm.headline')}</Label>
            <Input
              id={`${ids}-title`}
              value={title}
              maxLength={TITLE_MAX}
              placeholder={t('reviewForm.headlinePlaceholder')}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${ids}-body`}>{t('reviewForm.body')}</Label>
            <Textarea
              id={`${ids}-body`}
              value={body}
              rows={5}
              maxLength={BODY_MAX}
              placeholder={t('reviewForm.bodyPlaceholder')}
              onChange={(event) => setBody(event.target.value)}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" loading={pending}>
              {t('reviewForm.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
