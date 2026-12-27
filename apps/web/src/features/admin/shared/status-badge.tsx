import { Badge, type BadgeProps } from '@pravah/ui-web/components/badge';
import { useTranslations } from 'next-intl';
import { type Messages } from '@/i18n/messages';

/**
 * One badge for every status the console shows (businesses, requests, reports, signals, jobs,
 * webhooks, health, sessions), so a status always reads and colours the same way. Works in Server
 * and Client Components (`useTranslations` in a synchronous component).
 */
type StatusMessages = Messages['admin']['status'];
export type StatusKind = keyof StatusMessages;
type Tone = NonNullable<BadgeProps['variant']>;

const TONES: { readonly [K in StatusKind]: Readonly<Record<keyof StatusMessages[K], Tone>> } = {
  business: { onboarding: 'info', active: 'success', suspended: 'warning', closed: 'secondary' },
  verification: { pending: 'warning', approved: 'success', rejected: 'destructive' },
  moderation: { open: 'warning', actioned: 'destructive', dismissed: 'secondary' },
  risk: { open: 'warning', resolved: 'success', blocked: 'destructive' },
  job: { running: 'info', ok: 'success', failed: 'destructive' },
  webhook: { processed: 'success', failed: 'destructive', pending: 'warning' },
  health: { ok: 'success', unknown: 'secondary', warn: 'warning', critical: 'destructive' },
  session: { active: 'success', ended: 'secondary', expired: 'outline' },
};

export function statusTone<K extends StatusKind>(kind: K, status: keyof StatusMessages[K]): Tone {
  return TONES[kind][status];
}

export interface StatusBadgeProps<K extends StatusKind> {
  readonly kind: K;
  readonly status: keyof StatusMessages[K] & string;
  readonly size?: BadgeProps['size'];
  readonly className?: string;
}

export function StatusBadge<K extends StatusKind>({
  kind,
  status,
  size = 'sm',
  className,
}: StatusBadgeProps<K>) {
  const t = useTranslations('admin.status');
  // `kind` and `status` are a valid pair by the props' types; the template literal loses that.
  const key = `${kind}.${status}` as Parameters<typeof t>[0];
  return (
    <Badge variant={statusTone(kind, status)} size={size} dot className={className}>
      {t(key)}
    </Badge>
  );
}
