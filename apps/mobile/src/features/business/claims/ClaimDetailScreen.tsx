import {
  Badge,
  BottomSheet,
  Button,
  Card,
  Money,
  Radio,
  RadioGroup,
  SectionHeader,
  Text,
  TextArea,
  useToast,
} from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessErrorMessage } from '../data/errors';
import {
  CLAIM_REJECTION_REASONS,
  type ClaimDetailDto,
  type ClaimRejectionReason,
} from '../data/gateways/rewards';
import { formatDate, formatDateTime, useLocale } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { CLAIM_STATUS_TONES, RISK_TONES, isDecidable, riskLevel } from './claim-model';
import { EvidenceViewer } from './EvidenceViewer';
import { useClaim, useDecideClaim, useLiveClaims } from './use-claims';

/** One claim: the invoice details, evidence, risk factors, a matching imported sale, the decision. */
export function ClaimDetailScreen({ claimId }: { readonly claimId: string }) {
  const { t } = useTranslation();
  const back = useBack();
  const { rewards } = useBusinessServices();
  useLiveClaims();
  const claim = useClaim(claimId);
  return (
    <Screen
      title={t('business.claims.detailTitle')}
      onBack={back}
      edges={['top', 'bottom']}
      state={
        rewards === null
          ? { status: 'ready' }
          : claim.isPending
            ? { status: 'loading' }
            : claim.isError
              ? { status: 'error', error: claim.error, onRetry: () => void claim.refetch() }
              : { status: 'ready' }
      }
      testID="claim-detail-screen"
    >
      {rewards === null ? (
        <UnavailableNotice description={t('business.unavailable.rewards')} />
      ) : claim.data === undefined ? null : (
        <ClaimBody claim={claim.data} />
      )}
    </Screen>
  );
}

function ClaimBody({ claim }: { readonly claim: ClaimDetailDto }) {
  const { t } = useTranslation();
  const toast = useToast();
  const locale = useLocale();
  const container = useContainer();
  const describeError = useBusinessErrorMessage();
  const { timezone, can } = useBusinessSession();
  const decide = useDecideClaim(claim.id);
  const [rejecting, setRejecting] = useState(false);
  const level = riskLevel(claim.riskScore);
  const decidable = isDecidable(claim.status) && can('claim.review');

  const decided = (approved: boolean) => {
    container.haptics.play(approved ? 'actionConfirmed' : 'attention');
    toast.show({
      title: approved ? t('business.claims.approved') : t('business.claims.rejected'),
      tone: approved ? 'success' : 'warning',
    });
  };

  return (
    <View className="gap-4">
      <View className="flex-row flex-wrap items-center gap-2">
        <Badge
          label={t(`business.claims.status.${claim.status}`)}
          tone={CLAIM_STATUS_TONES[claim.status]}
        />
        <Badge
          label={t(`business.claims.risk.${level}`, { score: claim.riskScore })}
          tone={RISK_TONES[level]}
        />
        <Badge label={t(`business.claims.methods.${claim.method}`)} tone="neutral" />
      </View>
      <Card variant="outline" padding="md">
        <View className="gap-1">
          <Text variant="h4">{claim.customerName}</Text>
          {claim.customerPhoneMasked === null ? null : (
            <Text variant="caption" tone="muted">
              {claim.customerPhoneMasked}
            </Text>
          )}
          {claim.campaignName === null ? null : (
            <Text variant="bodySm">
              {t('business.claims.campaign', { name: claim.campaignName })}
            </Text>
          )}
          <Text variant="bodySm">
            {t('business.claims.invoiceLine', {
              number: claim.invoiceNumber ?? t('business.claims.noNumber'),
            })}
          </Text>
          {claim.invoiceAmount === null ? null : (
            <Money value={claim.invoiceAmount} locale={locale} />
          )}
          {claim.invoiceDate === null ? null : (
            <Text variant="caption" tone="muted">
              {formatDate(claim.invoiceDate, locale, timezone)}
            </Text>
          )}
          <Text variant="caption" tone="muted">
            {t('business.claims.submitted', {
              time: formatDateTime(claim.submittedAt, locale, timezone),
            })}
          </Text>
        </View>
      </Card>
      <SectionHeader title={t('business.claims.evidence')} />
      <EvidenceViewer evidence={claim.evidence} />
      {claim.matchedSale === null ? null : (
        <Card variant="filled" padding="md">
          <Text variant="bodySm">
            {t('business.claims.matchedSale', {
              number: claim.matchedSale.invoiceNumber,
              date: formatDate(claim.matchedSale.soldAt, locale, timezone),
            })}
          </Text>
        </Card>
      )}
      {claim.riskFactors.length === 0 ? null : (
        <View className="gap-1">
          <SectionHeader title={t('business.claims.riskFactors')} />
          {claim.riskFactors.map((factor) => (
            <Text key={factor.key} variant="bodySm">
              {t('business.claims.riskFactor', { factor: factor.key, points: factor.points })}
            </Text>
          ))}
        </View>
      )}
      {claim.decisionReason === null ? null : (
        <Text variant="bodySm" tone="muted">
          {t('business.claims.decisionReason', { reason: claim.decisionReason })}
        </Text>
      )}
      {decide.isError ? (
        <Text variant="bodySm" tone="danger" accessibilityRole="alert">
          {describeError(decide.error).message}
        </Text>
      ) : null}
      {decidable ? (
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Button
              variant="outline"
              label={t('business.claims.reject')}
              fullWidth
              disabled={decide.isPending}
              onPress={() => {
                setRejecting(true);
              }}
              testID="claim-reject"
            />
          </View>
          <View className="flex-1">
            <Button
              label={t('business.claims.approve')}
              fullWidth
              loading={decide.isPending}
              onPress={() => {
                decide.mutate(
                  { approve: true },
                  {
                    onSuccess: () => {
                      decided(true);
                    },
                  },
                );
              }}
              testID="claim-approve"
            />
          </View>
        </View>
      ) : null}
      <RejectSheet
        open={rejecting}
        submitting={decide.isPending}
        onClose={() => {
          setRejecting(false);
        }}
        onReject={(reason, note) => {
          decide.mutate(
            { approve: false, reason, note },
            {
              onSuccess: () => {
                setRejecting(false);
                decided(false);
              },
            },
          );
        }}
      />
    </View>
  );
}

function RejectSheet({
  open,
  submitting,
  onClose,
  onReject,
}: {
  readonly open: boolean;
  readonly submitting: boolean;
  readonly onClose: () => void;
  readonly onReject: (reason: ClaimRejectionReason, note: string | null) => void;
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<ClaimRejectionReason | null>(null);
  const [note, setNote] = useState('');
  const needsNote = reason === 'other';
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={t('business.claims.rejectTitle')}
      snapPoints={[0.85]}
      scrollable
      closeLabel={t('common.close')}
      testID="claim-reject-sheet"
    >
      <View className="gap-4">
        <Text variant="bodySm" tone="muted">
          {t('business.claims.rejectHelp')}
        </Text>
        <RadioGroup
          value={reason}
          onChange={(value) => {
            setReason(CLAIM_REJECTION_REASONS.find((entry) => entry === value) ?? null);
          }}
          accessibilityLabel={t('business.claims.rejectTitle')}
        >
          {CLAIM_REJECTION_REASONS.map((entry) => (
            <Radio key={entry} value={entry} label={t(`business.claims.reasons.${entry}`)} />
          ))}
        </RadioGroup>
        <TextArea
          label={needsNote ? t('business.claims.noteRequired') : t('business.claims.note')}
          value={note}
          onChangeText={setNote}
          maxLength={500}
        />
        <Button
          variant="destructive"
          label={t('business.claims.confirmReject')}
          fullWidth
          loading={submitting}
          disabled={reason === null || (needsNote && note.trim() === '')}
          onPress={() => {
            if (reason !== null) onReject(reason, note.trim() === '' ? null : note.trim());
          }}
          testID="claim-reject-confirm"
        />
      </View>
    </BottomSheet>
  );
}
