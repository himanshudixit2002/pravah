'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Heart } from 'lucide-react';
import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useOptimistic, useState, useTransition } from 'react';
import { signInPathFor } from '@/lib/routing/redirect';
import { notify } from '../components/notify';
import { PUBLIC_NOT_CONNECTED } from '../model/loaded';
import { businessPath } from '../model/paths';
import { followBusiness, unfollowBusiness } from '../server/actions';

/**
 * Follow a business, optimistically: the button flips at once and flips back with a message if
 * the server refuses. Signed-out visitors get a sign-in link that brings them back here.
 */
export function FollowButton({
  organizationId,
  slug,
  following,
}: {
  readonly organizationId: string;
  readonly slug: string;
  /** `null` for signed-out visitors. */
  readonly following: boolean | null;
}) {
  const t = useTranslations('public.storefront');
  const [confirmed, setConfirmed] = useState(following ?? false);
  const [optimistic, setOptimistic] = useOptimistic(confirmed);
  const [pending, startTransition] = useTransition();

  if (following === null) {
    return (
      <Button asChild variant="outline" leadingIcon={<Heart />}>
        <Link href={signInPathFor(businessPath(slug)) as Route}>{t('followSignIn')}</Link>
      </Button>
    );
  }

  const toggle = () => {
    const next = !optimistic;
    startTransition(async () => {
      setOptimistic(next);
      const action = next ? followBusiness : unfollowBusiness;
      const result = await action({ organizationId, slug });
      if (result.ok) {
        setConfirmed(result.data.following);
        return;
      }
      await notify.error(result.error.code === PUBLIC_NOT_CONNECTED ? t('followNotConnected') : t('followFailed'));
    });
  };

  return (
    <Button
      type="button"
      variant={optimistic ? 'secondary' : 'default'}
      aria-pressed={optimistic}
      aria-busy={pending}
      leadingIcon={<Heart className={optimistic ? 'fill-current' : undefined} />}
      onClick={toggle}
    >
      {optimistic ? t('following') : t('follow')}
    </Button>
  );
}
