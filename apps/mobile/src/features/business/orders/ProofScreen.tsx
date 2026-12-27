import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Button,
  Image,
  OtpInput,
  SegmentedControl,
  Text,
  useTheme,
  useToast,
} from '@pravah/ui-native';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { Screen } from '@/components/Screen';
import { useBack } from '@/hooks/useBack';
import { useContainer } from '@/providers/ContainerProvider';
import { UnavailableNotice } from '../components/UnavailableNotice';
import { useBusinessErrorMessage } from '../data/errors';
import { type ProofInput } from '../data/gateways/orders';
import { useBusinessServices } from '../data/services';
import { useCaptureProof } from './use-orders';

type ProofMode = 'photo' | 'otp';

interface Photo {
  readonly uri: string;
  readonly mimeType: string;
}

/** Orders-fulfillment's OTP length. */
const OTP_LENGTH = 6;

/**
 * Proof of delivery at the door: a photo taken with the camera, or the six-digit code the
 * customer received. Either marks the order delivered (`CaptureProofOfDelivery`).
 */
export function ProofScreen({ orderId }: { readonly orderId: string }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const back = useBack();
  const toast = useToast();
  const container = useContainer();
  const describeError = useBusinessErrorMessage();
  const { orders } = useBusinessServices();
  const capture = useCaptureProof(orderId);
  const [mode, setMode] = useState<ProofMode>('otp');
  const [code, setCode] = useState('');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [cameraDenied, setCameraDenied] = useState(false);

  const takePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      setCameraDenied(true);
      return;
    }
    setCameraDenied(false);
    const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.6 });
    const asset = result.canceled ? undefined : result.assets[0];
    if (asset !== undefined) setPhoto({ uri: asset.uri, mimeType: asset.mimeType ?? 'image/jpeg' });
  };

  const submit = (proof: ProofInput) => {
    capture.mutate(proof, {
      onSuccess: () => {
        container.haptics.play('actionConfirmed');
        toast.show({ title: t('business.proof.done'), tone: 'success' });
        back();
      },
      onError: () => {
        container.haptics.play('actionFailed');
        setCode('');
      },
    });
  };

  return (
    <Screen
      title={t('business.proof.title')}
      subtitle={t('business.proof.subtitle')}
      onBack={back}
      edges={['top', 'bottom']}
      testID="proof-screen"
    >
      {orders === null ? (
        <UnavailableNotice description={t('business.unavailable.orders')} />
      ) : (
        <View className="gap-4">
          <SegmentedControl<ProofMode>
            accessibilityLabel={t('business.proof.modeLabel')}
            value={mode}
            onChange={setMode}
            options={[
              { value: 'otp', label: t('business.proof.otp') },
              { value: 'photo', label: t('business.proof.photo') },
            ]}
          />
          {mode === 'otp' ? (
            <View className="gap-3">
              <Text variant="bodySm" tone="muted">
                {t('business.proof.otpHelp')}
              </Text>
              <OtpInput
                label={t('business.proof.otpLabel')}
                accessibilityLabel={t('business.proof.otpLabel')}
                value={code}
                onChange={setCode}
                length={OTP_LENGTH}
                onComplete={(value) => {
                  submit({ kind: 'otp', code: value });
                }}
              />
            </View>
          ) : (
            <View className="gap-3">
              {photo === null ? null : (
                <Image
                  source={photo.uri}
                  aspectRatio={3 / 4}
                  radius={16}
                  accessibilityLabel={t('business.proof.photoPreview')}
                />
              )}
              <Button
                variant={photo === null ? 'primary' : 'outline'}
                label={photo === null ? t('business.proof.takePhoto') : t('business.proof.retake')}
                leftIcon={
                  <Ionicons
                    name="camera-outline"
                    size={18}
                    color={
                      photo === null ? theme.colors.primaryForeground : theme.colors.foreground
                    }
                  />
                }
                onPress={() => void takePhoto()}
              />
              {cameraDenied ? (
                <View className="gap-2">
                  <Text variant="caption" tone="warning">
                    {t('business.proof.cameraDenied')}
                  </Text>
                  <Button
                    variant="ghost"
                    size="sm"
                    label={t('common.openSettings')}
                    onPress={() => void Linking.openSettings()}
                  />
                </View>
              ) : null}
              {photo === null ? null : (
                <Button
                  label={t('business.proof.submitPhoto')}
                  loading={capture.isPending}
                  onPress={() => {
                    submit({ kind: 'photo', localUri: photo.uri, mimeType: photo.mimeType });
                  }}
                />
              )}
            </View>
          )}
          {capture.isError ? (
            <Text variant="bodySm" tone="danger" accessibilityRole="alert">
              {describeError(capture.error).message}
            </Text>
          ) : null}
        </View>
      )}
    </Screen>
  );
}
