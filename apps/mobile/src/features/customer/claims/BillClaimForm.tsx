import { type Money } from '@pravah/kernel';
import { Button, Chip, Input, MoneyInput } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import {
  formatIndianDate,
  localIsoDate,
  validateBillClaim,
  type BillClaimErrors,
  type BillClaimField,
  type BillClaimProblem,
  type ValidBillClaim,
} from './bill-claim';
import { BusinessPicker, type PickedBusiness } from './BusinessPicker';

const PROBLEM_KEYS = {
  'business.required': 'customer.claimForm.errors.businessRequired',
  'invoiceNumber.required': 'customer.claimForm.errors.invoiceRequired',
  'invoiceNumber.invalid': 'customer.claimForm.errors.invoiceInvalid',
  'amount.required': 'customer.claimForm.errors.amountRequired',
  'amount.invalid': 'customer.claimForm.errors.amountInvalid',
  'date.required': 'customer.claimForm.errors.dateRequired',
  'date.invalid': 'customer.claimForm.errors.dateInvalid',
  'date.future': 'customer.claimForm.errors.dateFuture',
  'date.tooOld': 'customer.claimForm.errors.dateTooOld',
} as const;

type ProblemId = keyof typeof PROBLEM_KEYS;

function problemKey(field: BillClaimField, problem: BillClaimProblem) {
  const id = `${field}.${problem}`;
  return Object.hasOwn(PROBLEM_KEYS, id) ? PROBLEM_KEYS[id as ProblemId] : null;
}

const DAY_MS = 86_400_000;

export interface BillClaimFormProps {
  readonly nowMs: number;
  readonly submitting: boolean;
  readonly onSubmit: (claim: ValidBillClaim) => void;
}

/** Business, invoice number, amount and date of a bill without a Pravah QR code. */
export function BillClaimForm({ nowMs, submitting, onSubmit }: BillClaimFormProps) {
  const { t } = useTranslation();
  const [business, setBusiness] = useState<PickedBusiness | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [amount, setAmount] = useState<Money | null>(null);
  const [date, setDate] = useState('');
  const [errors, setErrors] = useState<BillClaimErrors>({});
  const today = localIsoDate(nowMs);
  const yesterday = localIsoDate(nowMs - DAY_MS);

  const message = (field: BillClaimField): string | undefined => {
    const problem = errors[field];
    const key = problem === undefined ? null : problemKey(field, problem);
    return key === null ? undefined : t(key);
  };

  const submit = () => {
    const result = validateBillClaim(
      { organizationId: business?.organizationId ?? null, invoiceNumber, amount, date },
      today,
    );
    if (!result.ok) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    onSubmit(result.value);
  };

  return (
    <View className="gap-4" testID="bill-claim-form">
      <BusinessPicker value={business} onChange={setBusiness} errorText={message('business')} />
      <Input
        label={t('customer.claimForm.invoiceNumber')}
        placeholder={t('customer.claimForm.invoiceNumberPlaceholder')}
        value={invoiceNumber}
        onChangeText={setInvoiceNumber}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={40}
        errorText={message('invoiceNumber')}
        testID="claim-invoice-number"
      />
      <MoneyInput
        label={t('customer.claimForm.amount')}
        value={amount}
        onChange={setAmount}
        errorText={message('amount')}
        testID="claim-amount"
      />
      <View className="gap-2">
        <Input
          label={t('customer.claimForm.date')}
          placeholder={t('customer.claimForm.datePlaceholder')}
          value={date}
          onChangeText={setDate}
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          errorText={message('date')}
          testID="claim-date"
        />
        <View className="flex-row gap-2">
          <Chip
            size="sm"
            label={t('customer.claimForm.today')}
            selected={date === formatIndianDate(today)}
            onPress={() => {
              setDate(formatIndianDate(today));
            }}
          />
          <Chip
            size="sm"
            label={t('customer.claimForm.yesterday')}
            selected={date === formatIndianDate(yesterday)}
            onPress={() => {
              setDate(formatIndianDate(yesterday));
            }}
          />
        </View>
      </View>
      <Button
        label={t('customer.claimForm.submit')}
        loading={submitting}
        loadingLabel={t('customer.claimForm.submitting')}
        onPress={submit}
        fullWidth
        size="lg"
        testID="claim-submit"
      />
    </View>
  );
}
