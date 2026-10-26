import { Email, type DomainError, type Result } from '@pravah/kernel';
import {
  Button,
  Input,
  PhoneInput,
  SegmentedControl,
  Text,
  phoneFromDigits,
} from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useErrorMessage, type UserFacingError } from '../../hooks/useErrorMessage';
import { type OtpChannel } from '../../providers/AuthProvider';

export interface SignInFormProps {
  /** Sends the one-time code; resolves with the use case's result so errors show inline. */
  readonly onSubmit: (
    channel: OtpChannel,
    destination: string,
  ) => Promise<Result<void, DomainError>>;
  readonly initialChannel?: OtpChannel;
}

/**
 * Phone (default, India) or email entry for passwordless sign-in. Input is normalised through the
 * kernel value objects before it reaches identity-access: E.164 phones, lower-cased emails.
 */
export function SignInForm({ onSubmit, initialChannel = 'phone' }: SignInFormProps) {
  const { t } = useTranslation();
  const describeError = useErrorMessage();
  const [channel, setChannel] = useState<OtpChannel>(initialChannel);
  const [phoneDigits, setPhoneDigits] = useState('');
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<UserFacingError | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const destination = (): string | null => {
    if (channel === 'phone') return phoneFromDigits(phoneDigits)?.e164 ?? null;
    const parsed = Email.create(email);
    return parsed.ok ? parsed.value.value : null;
  };

  const submit = async () => {
    const value = destination();
    setSubmitError(null);
    if (value === null) {
      setFieldError(
        channel === 'phone' ? t('auth.signIn.phoneInvalid') : t('auth.signIn.emailInvalid'),
      );
      return;
    }
    setFieldError(null);
    setSubmitting(true);
    const result = await onSubmit(channel, value);
    setSubmitting(false);
    if (!result.ok) setSubmitError(describeError(result.error));
  };

  const changeChannel = (next: OtpChannel) => {
    setChannel(next);
    setFieldError(null);
    setSubmitError(null);
  };

  return (
    <View className="gap-5" testID="sign-in-form">
      <SegmentedControl<OtpChannel>
        accessibilityLabel={t('auth.signIn.methodLabel')}
        value={channel}
        onChange={changeChannel}
        options={[
          { value: 'phone', label: t('auth.signIn.methodPhone') },
          { value: 'email', label: t('auth.signIn.methodEmail') },
        ]}
      />
      {channel === 'phone' ? (
        <PhoneInput
          label={t('auth.signIn.phoneLabel')}
          placeholder={t('auth.signIn.phonePlaceholder')}
          helperText={t('auth.signIn.phoneHelp')}
          errorText={fieldError ?? undefined}
          value={phoneDigits}
          onChangeText={setPhoneDigits}
          onSubmitEditing={() => void submit()}
          returnKeyType="send"
          testID="sign-in-phone"
        />
      ) : (
        <Input
          label={t('auth.signIn.emailLabel')}
          placeholder={t('auth.signIn.emailPlaceholder')}
          helperText={t('auth.signIn.emailHelp')}
          errorText={fieldError ?? undefined}
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          textContentType="emailAddress"
          onSubmitEditing={() => void submit()}
          returnKeyType="send"
          testID="sign-in-email"
        />
      )}
      {submitError ? (
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          className="gap-1"
        >
          <Text tone="danger">{submitError.message}</Text>
          <Text variant="caption" tone="muted">
            {t('errors.code', { code: submitError.code })}
          </Text>
        </View>
      ) : null}
      <Button
        label={t('auth.signIn.submit')}
        loading={submitting}
        loadingLabel={t('auth.signIn.sending')}
        onPress={() => void submit()}
        fullWidth
        size="lg"
        testID="sign-in-submit"
      />
    </View>
  );
}
