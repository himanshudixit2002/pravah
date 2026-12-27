import { Button, TextArea } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type DeepLinkConfig } from '@/lib/deeplinks';
import { SCAN_REJECTION_KEYS, type InvoiceScan } from '../scan/CustomerScanPanel';
import { parseScannedCode } from '../scan/scan-payload';

export interface CodeEntryFormProps {
  readonly deepLinks: DeepLinkConfig;
  readonly submitting: boolean;
  readonly onInvoice: (invoice: InvoiceScan) => void;
}

/**
 * The manual path of the Scan tab: paste or type the code (or link) printed under the receipt's
 * QR code when the camera cannot read it.
 */
export function CodeEntryForm({ deepLinks, submitting, onInvoice }: CodeEntryFormProps) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const submit = () => {
    const payload = parseScannedCode(code, deepLinks);
    if (payload.kind === 'invoice') {
      setProblem(null);
      onInvoice(payload);
      return;
    }
    setProblem(
      payload.kind === 'link'
        ? t('customer.claimForm.linkNotInvoice')
        : t(SCAN_REJECTION_KEYS[payload.reason]),
    );
  };

  return (
    <View className="gap-3" testID="code-entry-form">
      <TextArea
        label={t('customer.claimForm.code')}
        placeholder={t('customer.claimForm.codePlaceholder')}
        helperText={t('customer.claimForm.codeHelp')}
        value={code}
        onChangeText={(text) => {
          setCode(text);
          setProblem(null);
        }}
        autoCapitalize="none"
        autoCorrect={false}
        minRows={2}
        maxLength={2048}
        showCount={false}
        errorText={problem ?? undefined}
        testID="claim-code-input"
      />
      <Button
        label={t('customer.claimForm.claimCode')}
        loading={submitting}
        loadingLabel={t('customer.claimForm.submitting')}
        disabled={code.trim() === ''}
        onPress={submit}
        fullWidth
        testID="claim-code-submit"
      />
    </View>
  );
}
