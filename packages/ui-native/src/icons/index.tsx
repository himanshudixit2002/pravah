import { View, type ViewStyle } from 'react-native';

/**
 * A tiny icon set drawn with plain views so the package stays icon-library-agnostic. Apps pass
 * their own icons (vector-icons, SVG) wherever a component exposes an `icon` slot; these cover the
 * handful of glyphs the primitives need internally.
 */
export interface IconProps {
  readonly size?: number;
  readonly color: string;
  readonly strokeWidth?: number;
  readonly style?: ViewStyle | undefined;
}

export function CheckIcon({ size = 14, color, strokeWidth = 2, style }: IconProps) {
  return (
    <View
      accessibilityElementsHidden
      style={[
        {
          width: size * 0.9,
          height: size * 0.5,
          borderLeftWidth: strokeWidth,
          borderBottomWidth: strokeWidth,
          borderColor: color,
          transform: [{ translateY: -size * 0.12 }, { rotate: '-45deg' }],
        },
        style,
      ]}
    />
  );
}

export type ChevronDirection = 'up' | 'down' | 'left' | 'right';

const CHEVRON_ROTATION: Record<ChevronDirection, string> = {
  up: '-45deg',
  right: '45deg',
  down: '135deg',
  left: '225deg',
};

export function ChevronIcon({
  size = 12,
  color,
  strokeWidth = 2,
  direction = 'right',
  style,
}: IconProps & { readonly direction?: ChevronDirection }) {
  return (
    <View
      accessibilityElementsHidden
      style={[
        {
          width: size * 0.6,
          height: size * 0.6,
          borderTopWidth: strokeWidth,
          borderRightWidth: strokeWidth,
          borderColor: color,
          transform: [{ rotate: CHEVRON_ROTATION[direction] }],
        },
        style,
      ]}
    />
  );
}

function Bar({
  length,
  thickness,
  color,
  rotate,
}: {
  readonly length: number;
  readonly thickness: number;
  readonly color: string;
  readonly rotate: string;
}) {
  return (
    <View
      style={{
        position: 'absolute',
        width: length,
        height: thickness,
        borderRadius: thickness / 2,
        backgroundColor: color,
        transform: [{ rotate }],
      }}
    />
  );
}

export function CloseIcon({ size = 14, color, strokeWidth = 2 }: IconProps) {
  return (
    <View
      accessibilityElementsHidden
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Bar length={size} thickness={strokeWidth} color={color} rotate="45deg" />
      <Bar length={size} thickness={strokeWidth} color={color} rotate="-45deg" />
    </View>
  );
}

export function PlusIcon({ size = 14, color, strokeWidth = 2 }: IconProps) {
  return (
    <View
      accessibilityElementsHidden
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Bar length={size} thickness={strokeWidth} color={color} rotate="0deg" />
      <Bar length={size} thickness={strokeWidth} color={color} rotate="90deg" />
    </View>
  );
}

export function MinusIcon({ size = 14, color, strokeWidth = 2 }: IconProps) {
  return (
    <View
      accessibilityElementsHidden
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <Bar length={size} thickness={strokeWidth} color={color} rotate="0deg" />
    </View>
  );
}

export function SearchIcon({ size = 16, color, strokeWidth = 2 }: IconProps) {
  const ring = size * 0.68;
  return (
    <View accessibilityElementsHidden style={{ width: size, height: size }}>
      <View
        style={{
          width: ring,
          height: ring,
          borderRadius: ring / 2,
          borderWidth: strokeWidth,
          borderColor: color,
        }}
      />
      <View
        style={{
          position: 'absolute',
          right: size * 0.02,
          bottom: size * 0.06,
          width: size * 0.4,
          height: strokeWidth,
          borderRadius: strokeWidth / 2,
          backgroundColor: color,
          transform: [{ rotate: '45deg' }],
        }}
      />
    </View>
  );
}

/** Small solid triangle, used for KPI deltas and the spin-wheel pointer. */
export function TriangleIcon({
  size = 8,
  color,
  direction = 'up',
}: Omit<IconProps, 'strokeWidth'> & { readonly direction?: 'up' | 'down' }) {
  return (
    <View
      accessibilityElementsHidden
      style={{
        width: 0,
        height: 0,
        borderLeftWidth: size * 0.6,
        borderRightWidth: size * 0.6,
        borderBottomWidth: size,
        borderLeftColor: 'transparent',
        borderRightColor: 'transparent',
        borderBottomColor: color,
        transform: [{ rotate: direction === 'up' ? '0deg' : '180deg' }],
      }}
    />
  );
}

/** A filled circle, used as a status dot. */
export function DotIcon({ size = 8, color }: Omit<IconProps, 'strokeWidth'>) {
  return (
    <View
      accessibilityElementsHidden
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }}
    />
  );
}
