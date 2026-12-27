import { type Money as KernelMoney } from '@pravah/kernel';
import { Button, Card, Money, MoneyInput, Text, TextArea, useToast } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { type TenderMethod } from '../cart/tenders';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessErrorMessage } from '../data/errors';
import { type CashSessionDto } from '../data/gateways/sales';
import { formatDateTime, useLocale } from '../data/format';
import { useBusinessServices } from '../data/services';
import { useBusinessSession } from '../session/BusinessSession';
import { cashCloseRows, countedAmounts, totalVariance } from './cash-close';
import { useCashSession, useCloseCashSession, useOpenCashSession } from './use-sales';

/**
 * End-of-day cash close for the branch: the session's expected cash, UPI and card takings next to
 * what was counted, the difference, a note, then the close (sales `CloseCashSession`). Opens a
 * session with the morning float when none is running.
 */
export function CashCloseScreen() {
  const { t } = useTranslation();
  const back = useBack();
  const { sales } = useBusinessServices();
  const { branch } = useBusinessSession();
  const session = useCashSession(branch?.id ?? null);

  const state =
    sales === null || branch === null
      ? ({ status: 'ready' } as const)
      : session.isPending
        ? ({ status: 'loading' } as const)
        : session.isError
          ? ({
              status: 'error',
              error: session.error,
              onRetry: () => void session.refetch(),
            } as const)
          : ({ status: 'ready' } as const);

  return (
    <Screen
      title={t('business.cashClose.title')}
      subtitle={branch?.name ?? undefined}
      onBack={back}
      edges={['top', 'bottom']}
      state={state}
      testID="cash-close-screen"
    >
      {sales === null ? (
        <UnavailableNotice description={t('business.unavailable.sales')} />
      ) : branch === null ? (
        <UnavailableNotice description={t('business.pos.noBranch')} />
      ) : session.data === null || session.data === undefined ? (
        <OpenSession branchId={branch.id} />
      ) : (
        <CloseSession session={session.data} onClosed={back} />
      )}
    </Screen>
  );
}

function OpenSession({ branchId }: { readonly branchId: string }) {
  const { t } = useTranslation();
  const describeError = useBusinessErrorMessage();
  const open = useOpenCashSession();
  const [float, setFloat] = useState<KernelMoney | null>(null);
  return (
    <Card variant="outline" padding="md">
      <View className="gap-3">
        <Text variant="h4">{t('business.cashClose.noSession')}</Text>
        <Text variant="bodySm" tone="muted">
          {t('business.cashClose.openHelp')}
        </Text>
        <MoneyInput label={t('business.cashClose.float')} value={float} onChange={setFloat} />
        <Button
          label={t('business.cashClose.open')}
          loading={open.isPending}
          disabled={float === null}
          onPress={() => {
            if (float !== null) open.mutate({ branchId, openingFloat: float.toJSON() });
          }}
        />
        {open.isError ? (
          <Text variant="caption" tone="danger" accessibilityRole="alert">
            {describeError(open.error).message}
          </Text>
        ) : null}
      </View>
    </Card>
  );
}

function CloseSession({
  session,
  onClosed,
}: {
  readonly session: CashSessionDto;
  readonly onClosed: () => void;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const locale = useLocale();
  const container = useContainer();
  const describeError = useBusinessErrorMessage();
  const { timezone, currency } = useBusinessSession();
  const close = useCloseCashSession();
  const [counted, setCounted] = useState<Partial<Record<TenderMethod, KernelMoney | null>>>({});
  const [notes, setNotes] = useState('');
  const rows = cashCloseRows(session.expected, counted, currency);
  const variance = totalVariance(rows, currency);
  const amounts = countedAmounts(rows);

  return (
    <View className="gap-4">
      <Text variant="bodySm" tone="muted">
        {t('business.cashClose.openedAt', {
          time: formatDateTime(session.openedAt, locale, timezone),
        })}
      </Text>
      {rows.map((row) => (
        <Card key={row.method} variant="outline" padding="md" testID={`cash-close-${row.method}`}>
          <View className="gap-2">
            <View className="flex-row items-center justify-between">
              <Text variant="label">{t(`business.payment.methods.${row.method}`)}</Text>
              <Text variant="caption" tone="muted">
                {t('business.cashClose.expected', { amount: row.expected.format({ locale }) })}
              </Text>
            </View>
            <MoneyInput
              label={t('business.cashClose.counted')}
              value={row.counted}
              onChange={(value) => {
                setCounted((current) => ({ ...current, [row.method]: value }));
              }}
            />
            {row.variance === null || row.variance.isZero() ? null : (
              <Text variant="caption" tone={row.variance.isNegative() ? 'danger' : 'warning'}>
                {t(
                  row.variance.isNegative()
                    ? 'business.cashClose.short'
                    : 'business.cashClose.over',
                  {
                    amount: row.variance.abs().format({ locale }),
                  },
                )}
              </Text>
            )}
          </View>
        </Card>
      ))}
      <View className="flex-row items-center justify-between">
        <Text variant="h4">{t('business.cashClose.variance')}</Text>
        {variance === null ? (
          <Text tone="muted">{t('business.cashClose.countAll')}</Text>
        ) : (
          <Money value={variance} locale={locale} variant="h4" signed />
        )}
      </View>
      <TextArea
        label={t('business.cashClose.notes')}
        value={notes}
        onChangeText={setNotes}
        maxLength={500}
      />
      <Button
        label={t('business.cashClose.close')}
        size="lg"
        fullWidth
        loading={close.isPending}
        disabled={amounts === null}
        onPress={() => {
          if (amounts === null) return;
          close.mutate(
            {
              sessionId: session.id,
              counted: amounts,
              notes: notes.trim() === '' ? null : notes.trim(),
            },
            {
              onSuccess: () => {
                container.haptics.play('actionConfirmed');
                toast.show({ title: t('business.cashClose.closed'), tone: 'success' });
                onClosed();
              },
            },
          );
        }}
      />
      {close.isError ? (
        <Text variant="caption" tone="danger" accessibilityRole="alert">
          {describeError(close.error).message}
        </Text>
      ) : null}
    </View>
  );
}
