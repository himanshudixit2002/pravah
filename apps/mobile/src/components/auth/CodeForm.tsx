import { type DomainError, type Result } from '@pravah/kernel';
import { Button, OtpInput, Text } from '@pravah/ui-native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useErrorMessage, type UserFacingError } from '../../hooks/useErrorMessage';

/** Resending is offered 30 seconds after the last code, matching Supabase's per-number rate limit. */
export const RESEND_DELAY_MS = 30_000;
const CODE_LENGTH = 6;

export interface CodeFormProps {
  readonly label: string;
  readonly submitLabel: string;
  readonly submittingLabel: string;
  readonly onSubmit: (code: string) => Promise<Result<void, DomainError>>;
  /** Offered when given: resend the code (phone/email OTP; not for authenticator apps). */
  readonly onResend?: (() => Promise<Result<void, DomainError>>) | undefined;
  /** Epoch ms of the last code sent; the resend button unlocks `RESEND_DELAY_MS` later. */
  readonly sentAt?: number | undefined;
  readonly testID?: string;
}

function secondsLeft(sentAt: number | undefined, now: number): number {
  if (sentAt === undefined) return 0;
  return Math.max(0, Math.ceil((sentAt + RESEND_DELAY_MS - now) / 1000));
}

/** Six-digit code entry shared by the OTP and two-factor screens; submits when complete. */
export function CodeForm({
  label,
  submitLabel,
  submittingLabel,
  onSubmit,
  onResend,
  sentAt,
  testID,
}: CodeFormProps) {
  const { t } = useTranslation();
  const describeError = useErrorMessage();
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<UserFacingError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const wait = secondsLeft(sentAt, now);

  useEffect(() => {
    if (sentAt === undefined) return undefined;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [sentAt]);

  const submit = async (value: string) => {
    if (value.length !== CODE_LENGTH || submitting) return;
    setSubmitting(true);
    setError(null);
    const result = await onSubmit(value);
    setSubmitting(false);
    if (!result.ok) {
      setError(describeError(result.error));
      setCode('');
    }
  };

  const resend = async () => {
    if (onResend === undefined) return;
    setError(null);
    const result = await onResend();
    if (result.ok) setNotice(t('auth.verify.resent'));
    else setError(describeError(result.error));
  };

  return (
    <View className="gap-5" testID={testID}>
      <OtpInput
        label={label}
        accessibilityLabel={label}
        value={code}
        onChange={setCode}
        onComplete={(value) => void submit(value)}
        length={CODE_LENGTH}
        autoFocus
        errorText={error?.message}
      />
      {error ? (
        <Text variant="caption" tone="muted">
          {t('errors.code', { code: error.code })}
        </Text>
      ) : null}
      {notice ? (
        <Text variant="caption" tone="success" accessibilityLiveRegion="polite">
          {notice}
        </Text>
      ) : null}
      <Button
        label={submitLabel}
        loading={submitting}
        loadingLabel={submittingLabel}
        disabled={code.length !== CODE_LENGTH}
        onPress={() => void submit(code)}
        fullWidth
        size="lg"
      />
      {onResend ? (
        <Button
          variant="ghost"
          label={wait > 0 ? t('auth.verify.resendIn', { seconds: wait }) : t('auth.verify.resend')}
          disabled={wait > 0}
          onPress={() => void resend()}
          fullWidth
        />
      ) : null}
    </View>
  );
}
