import { Image as ExpoImage, type ImageSource } from 'expo-image';
import { useState } from 'react';
import { View, type ViewProps } from 'react-native';
import { DotIcon } from '../icons';
import { initials, stableBucket } from '../lib/avatar';
import { cn } from '../lib/cn';
import { useTheme } from '../theme/ThemeProvider';
import { Text, type TextVariant } from './Text';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type AvatarStatus = 'online' | 'offline' | 'busy';

const SIZES: Record<AvatarSize, { readonly px: number; readonly text: TextVariant }> = {
  xs: { px: 24, text: 'caption' },
  sm: { px: 32, text: 'caption' },
  md: { px: 40, text: 'label' },
  lg: { px: 56, text: 'h4' },
  xl: { px: 80, text: 'h2' },
};

/** Soft background tints for initials, chosen by a stable hash of the name. */
const TINTS = [
  'bg-teal-100 dark:bg-teal-900',
  'bg-saffron-100 dark:bg-saffron-900',
  'bg-blue-100 dark:bg-blue-600/30',
  'bg-green-100 dark:bg-green-700/30',
  'bg-amber-100 dark:bg-amber-700/30',
  'bg-stone-200 dark:bg-stone-700',
] as const;

export interface AvatarProps extends ViewProps {
  readonly name: string;
  readonly source?: ImageSource | string | null | undefined;
  readonly blurhash?: string | undefined;
  readonly size?: AvatarSize;
  readonly status?: AvatarStatus | undefined;
  /** Square with rounded corners (for businesses) instead of a circle (for people). */
  readonly shape?: 'circle' | 'rounded';
}

/** Picture with initials fallback. Falls back to initials again if the image fails to load. */
export function Avatar({
  name,
  source,
  blurhash,
  size = 'md',
  status,
  shape = 'circle',
  className,
  ...rest
}: AvatarProps) {
  const { theme } = useTheme();
  const [failed, setFailed] = useState(false);
  const { px, text } = SIZES[size];
  const radius = shape === 'circle' ? px / 2 : Math.round(px * 0.25);
  const showImage = source !== null && source !== undefined && !failed;
  const statusColor = {
    online: theme.colors.success,
    offline: theme.colors.mutedForeground,
    busy: theme.colors.destructive,
  };

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={name}
      className={cn(
        'items-center justify-center',
        TINTS[stableBucket(name, TINTS.length)],
        className,
      )}
      style={{ width: px, height: px, borderRadius: radius, overflow: 'visible' }}
      {...rest}
    >
      {showImage ? (
        <ExpoImage
          source={typeof source === 'string' ? { uri: source } : source}
          placeholder={blurhash ? { blurhash } : null}
          contentFit="cover"
          transition={200}
          recyclingKey={typeof source === 'string' ? source : (source.uri ?? name)}
          onError={() => setFailed(true)}
          style={{ width: px, height: px, borderRadius: radius }}
          accessible={false}
        />
      ) : (
        <Text variant={text} weight="semibold" tone="default" allowFontScaling={false}>
          {initials(name)}
        </Text>
      )}
      {status ? (
        <View
          className="absolute items-center justify-center rounded-full"
          style={{
            right: -1,
            bottom: -1,
            width: Math.max(10, px * 0.28),
            height: Math.max(10, px * 0.28),
            backgroundColor: theme.colors.card,
          }}
        >
          <DotIcon size={Math.max(6, px * 0.18)} color={statusColor[status]} />
        </View>
      ) : null}
    </View>
  );
}
