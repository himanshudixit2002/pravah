import { Button, Input, OtpInput, Text } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type LinkVerificationDto } from '../data/linking';
import { InlineError } from '../shared/components/InlineError';
import { useCustomerErrorMessage } from '../shared/use-customer-error';
import { useLinkVerification } from './use-linking';

const OTP_LENGTH = 6;

/**
 * Prove the phone or email a business recorded: the code goes to that contact (sent by the server,
 * never generated on the device), and confirming links every business that recorded it.
 */
export function LinkVerificationForm({ onLinked }: { readonly onLinked: (count: number) => void }) {
  const { t } = useTranslation();
  const describe = useCustomerErrorMessage();
  const { start, confirm } = useLinkVerification();
  const [contact, setContact] = useState('');
  const [verification, setVerification] = useState<LinkVerificationDto | null>(null);
  const [code, setCode] = useState('');
  const failure = verification === null ? start.error : confirm.error;

  const submitCode = (value: string) => {
    if (verification === null || value.length !== OTP_LENGTH || confirm.isPending) return;
    confirm.mutate(
      { verificationId: verification.id, otp: value },
      {
        onSuccess: (result) => {
          setVerification(null);
          setContact('');
          setCode('');
          onLinked(result.linked.length);
        },
        onError: () => {
          setCode('');
        },
      },
    );
  };

  if (verification !== null) {
    return (
      <View className="gap-3" testID="link-verify-code">
        <Text tone="muted">
          {t('customer.linked.codeSent', { contact: verification.contactMasked })}
        </Text>
        <OtpInput
          label={t('customer.linked.code')}
          accessibilityLabel={t('customer.linked.code')}
          value={code}
          onChange={setCode}
          onComplete={submitCode}
          length={OTP_LENGTH}
          autoFocus
        />
        <InlineError error={failure === null ? null : describe(failure)} />
        <Button
          label={t('customer.linked.confirm')}
          loading={confirm.isPending}
          disabled={code.length !== OTP_LENGTH}
          onPress={() => {
            submitCode(code);
          }}
          fullWidth
        />
        <Button
          variant="ghost"
          label={t('customer.linked.changeContact')}
          onPress={() => {
            setVerification(null);
            setCode('');
          }}
          fullWidth
        />
      </View>
    );
  }

  return (
    <View className="gap-3" testID="link-verify-start">
      <Input
        label={t('customer.linked.contact')}
        helperText={t('customer.linked.contactHelp')}
        value={contact}
        onChangeText={setContact}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        maxLength={254}
      />
      <InlineError error={failure === null ? null : describe(failure)} />
      <Button
        label={t('customer.linked.sendCode')}
        loading={start.isPending}
        disabled={contact.trim().length < 3}
        onPress={() => {
          start.mutate({ contact: contact.trim() }, { onSuccess: setVerification });
        }}
        fullWidth
      />
    </View>
  );
}
