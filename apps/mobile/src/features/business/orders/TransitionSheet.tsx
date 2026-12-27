import {
  BottomSheet,
  Button,
  Input,
  Radio,
  RadioGroup,
  Spinner,
  Text,
  TextArea,
} from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { type TransitionInput } from '../data/gateways/orders';
import { useBusinessErrorMessage } from '../data/errors';
import { type OrderActionView } from './order-actions';
import { useDeliveryStaff, useOrderTransition } from './use-orders';

export interface TransitionSheetProps {
  readonly orderId: string;
  /** The step being taken; null keeps the sheet closed. Proof steps use the proof screen. */
  readonly view: OrderActionView | null;
  readonly onClose: () => void;
  readonly onDone: () => void;
}

const NOTE_MAX = 500;

/** A status update with what it needs: a note, courier details, the delivery person or a reason. */
export function TransitionSheet({ orderId, view, onClose, onDone }: TransitionSheetProps) {
  const { t } = useTranslation();
  return (
    <BottomSheet
      open={view !== null}
      onClose={onClose}
      title={view === null ? undefined : t(`business.orders.sheetTitles.${view.action}`)}
      snapPoints={[0.8]}
      scrollable
      closeLabel={t('common.close')}
      testID="order-transition-sheet"
    >
      {view === null ? null : (
        <TransitionForm key={view.action} orderId={orderId} view={view} onDone={onDone} />
      )}
    </BottomSheet>
  );
}

function trimmedOrNull(text: string): string | null {
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
}

function TransitionForm({
  orderId,
  view,
  onDone,
}: {
  readonly orderId: string;
  readonly view: OrderActionView;
  readonly onDone: () => void;
}) {
  const { t } = useTranslation();
  const describeError = useBusinessErrorMessage();
  const transition = useOrderTransition(orderId);
  const staff = useDeliveryStaff(view.input === 'assignee');
  const [note, setNote] = useState('');
  const [courier, setCourier] = useState('');
  const [tracking, setTracking] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [assignee, setAssignee] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  const build = (): TransitionInput | null => {
    const trimmedNote = trimmedOrNull(note);
    switch (view.action) {
      case 'ship':
        return courier.trim() === ''
          ? null
          : {
              action: 'ship',
              courierName: courier.trim(),
              trackingNumber: trimmedOrNull(tracking),
              trackingUrl: trimmedOrNull(trackingUrl),
              note: trimmedNote,
            };
      case 'start_delivery':
        if (view.input === 'assignee' && assignee === null) return null;
        return { action: 'start_delivery', assigneeUserId: assignee, note: trimmedNote };
      case 'cancel':
      case 'return':
        return trimmedNote === null ? null : { action: view.action, note: trimmedNote };
      case 'confirm':
      case 'pack':
      case 'deliver':
        return { action: view.action, note: trimmedNote };
    }
  };

  const submit = () => {
    const input = build();
    setMissing(input === null);
    if (input === null) return;
    transition.mutate(input, { onSuccess: onDone });
  };

  return (
    <View className="gap-4">
      {view.input === 'courier' ? (
        <>
          <Input
            label={t('business.orders.form.courier')}
            value={courier}
            onChangeText={setCourier}
            errorText={missing ? t('business.orders.form.courierRequired') : undefined}
            testID="order-courier"
          />
          <Input
            label={t('business.orders.form.tracking')}
            value={tracking}
            onChangeText={setTracking}
            autoCapitalize="characters"
          />
          <Input
            label={t('business.orders.form.trackingUrl')}
            value={trackingUrl}
            onChangeText={setTrackingUrl}
            keyboardType="url"
            autoCapitalize="none"
          />
        </>
      ) : null}
      {view.input === 'assignee' ? (
        <View className="gap-2">
          <Text variant="label">{t('business.orders.form.assignee')}</Text>
          {staff.isPending ? <Spinner accessibilityLabel={t('common.loading')} /> : null}
          <RadioGroup
            value={assignee}
            onChange={setAssignee}
            accessibilityLabel={t('business.orders.form.assignee')}
          >
            {(staff.data ?? []).map((member) => (
              <Radio key={member.userId} value={member.userId} label={member.name} />
            ))}
          </RadioGroup>
          {missing ? (
            <Text variant="caption" tone="danger" accessibilityRole="alert">
              {t('business.orders.form.assigneeRequired')}
            </Text>
          ) : null}
        </View>
      ) : null}
      <TextArea
        label={
          view.input === 'reason'
            ? t('business.orders.form.reason')
            : t('business.orders.form.note')
        }
        value={note}
        onChangeText={setNote}
        maxLength={NOTE_MAX}
        errorText={
          view.input === 'reason' && missing ? t('business.orders.form.reasonRequired') : undefined
        }
        testID="order-note"
      />
      {transition.isError ? (
        <Text variant="bodySm" tone="danger" accessibilityRole="alert">
          {describeError(transition.error).message}
        </Text>
      ) : null}
      <Button
        label={t(`business.orders.confirmAction.${view.action}`)}
        variant={view.emphasis === 'destructive' ? 'destructive' : 'primary'}
        fullWidth
        loading={transition.isPending}
        onPress={submit}
        testID="order-transition-submit"
      />
    </View>
  );
}
