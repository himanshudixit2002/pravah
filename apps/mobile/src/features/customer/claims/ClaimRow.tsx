import { Badge, ListItem } from '@pravah/ui-native';
import { useTranslation } from 'react-i18next';
import { type ClaimStatus, type ClaimSummary } from '../data/rewards';
import { useRelativeTime, type Formatters } from '../shared/use-formatters';
import { CLAIM_STATUS_KEYS, claimTone } from './claim-status';

export function ClaimStatusBadge({ status }: { readonly status: ClaimStatus }) {
  const { t } = useTranslation();
  return <Badge label={t(CLAIM_STATUS_KEYS[status])} tone={claimTone(status)} size="sm" />;
}

/** One claim in the list: business, bill reference, when, and where it stands. */
export function ClaimRow({
  claim,
  fmt,
  onPress,
}: {
  readonly claim: ClaimSummary;
  readonly fmt: Formatters;
  readonly onPress: () => void;
}) {
  const { t } = useTranslation();
  const relative = useRelativeTime();
  const reference = [
    claim.invoiceNumber === null
      ? null
      : t('customer.claims.invoiceNumber', { number: claim.invoiceNumber }),
    claim.amount === null ? null : fmt.money(claim.amount),
    relative(claim.submittedAt),
  ]
    .filter((part): part is string => part !== null)
    .join(' · ');
  return (
    <ListItem
      title={claim.businessName}
      subtitle={reference}
      trailing={<ClaimStatusBadge status={claim.status} />}
      onPress={onPress}
      divider
      testID={`claim-${claim.id}`}
    />
  );
}
