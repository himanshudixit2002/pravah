import Ionicons from '@expo/vector-icons/Ionicons';
import { IconButton, Image, PressableScale, Text, useTheme } from '@pravah/ui-native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Modal, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { type ClaimEvidenceDto } from '../data/gateways/rewards';

/**
 * The customer's invoice photos and PDFs: thumbnails that open full screen (images) or in the
 * system viewer (PDFs). URLs are short-lived signed links from rewards.
 */
export function EvidenceViewer({ evidence }: { readonly evidence: readonly ClaimEvidenceDto[] }) {
  const { t } = useTranslation();
  const { theme } = useTheme();
  const [open, setOpen] = useState<ClaimEvidenceDto | null>(null);
  if (evidence.length === 0) {
    return (
      <Text variant="bodySm" tone="muted">
        {t('business.claims.noEvidence')}
      </Text>
    );
  }
  return (
    <View className="flex-row flex-wrap gap-3" testID="claim-evidence">
      {evidence.map((item, index) =>
        item.kind === 'image' ? (
          <PressableScale
            key={item.id}
            accessibilityRole="imagebutton"
            accessibilityLabel={t('business.claims.openEvidence', { number: index + 1 })}
            onPress={() => {
              setOpen(item);
            }}
            containerStyle={{ width: '47%' }}
          >
            <Image
              source={item.url}
              aspectRatio={3 / 4}
              radius={12}
              accessibilityLabel={item.name ?? t('business.claims.evidenceImage')}
            />
          </PressableScale>
        ) : (
          <PressableScale
            key={item.id}
            accessibilityRole="link"
            accessibilityLabel={t('business.claims.openPdf', { name: item.name ?? '' })}
            onPress={() => void Linking.openURL(item.url)}
            containerStyle={{ width: '47%' }}
            className="aspect-[3/4] items-center justify-center gap-2 rounded-xl border border-dashed p-3"
          >
            <Ionicons name="document-text-outline" size={32} color={theme.colors.primary} />
            <Text variant="caption" align="center" numberOfLines={2}>
              {item.name ?? t('business.claims.pdf')}
            </Text>
          </PressableScale>
        ),
      )}
      <Modal
        visible={open !== null}
        animationType="fade"
        onRequestClose={() => {
          setOpen(null);
        }}
      >
        <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background }}>
          <View className="flex-row justify-end p-2">
            <IconButton
              icon={<Ionicons name="close" size={24} color={theme.colors.foreground} />}
              accessibilityLabel={t('common.close')}
              variant="ghost"
              onPress={() => {
                setOpen(null);
              }}
            />
          </View>
          {open === null ? null : (
            <Image
              source={open.url}
              contentFit="contain"
              style={{ flex: 1 }}
              accessibilityLabel={open.name ?? t('business.claims.evidenceImage')}
            />
          )}
        </SafeAreaView>
      </Modal>
    </View>
  );
}
