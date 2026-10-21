import { palette } from '@pravah/design-tokens';
import { Canvas, Fill, FitBox, Path, rect } from '@shopify/react-native-skia';
import { useMemo, type ReactNode } from 'react';
import { View, type ViewProps } from 'react-native';
import { cn } from '../lib/cn';
import { qrModuleCount, qrModulesToPath } from '../lib/qr';
import { useTheme } from '../theme/ThemeProvider';

interface QrPathSource {
  /** SVG path data for the dark modules, in a `viewBox` x `viewBox` coordinate space. */
  readonly path: string;
  readonly viewBox: number;
  readonly modules?: undefined;
}

interface QrModulesSource {
  /** Row-major boolean matrix; true = dark module. */
  readonly modules: readonly (readonly boolean[])[];
  readonly path?: undefined;
  readonly viewBox?: undefined;
}

export type QrCodeViewProps = (QrPathSource | QrModulesSource) &
  Omit<ViewProps, 'accessibilityLabel'> & {
    readonly size?: number;
    /** Quiet zone in modules. Default 2. */
    readonly quietZone?: number;
    readonly color?: string | undefined;
    readonly backgroundColor?: string | undefined;
    /** Overlay centred on the code (a logo); keep it under ~20% of the size. */
    readonly overlay?: ReactNode;
    /** What the code encodes, e.g. "Invoice INV-42 claim code". */
    readonly accessibilityLabel: string;
  };

/**
 * Renders QR data the app has already encoded (as an SVG path or a module matrix) with Skia.
 * The package stays encoder-agnostic; it only draws.
 */
export function QrCodeView(props: QrCodeViewProps) {
  const { theme } = useTheme();
  const {
    size = 200,
    quietZone = 2,
    color,
    backgroundColor,
    overlay,
    accessibilityLabel,
    className,
    style,
    ...rest
  } = omitSource(props);
  const path = props.modules ? qrModulesToPath(props.modules) : props.path;
  const viewBox = props.modules ? qrModuleCount(props.modules) : props.viewBox;
  const fg = color ?? theme.colors.foreground;
  // Light in dark mode too: scanners expect dark modules on a light field.
  const bg = backgroundColor ?? palette.stone[0];
  const inner = size - quietZone * 2 * (size / Math.max(1, viewBox + quietZone * 2));
  const offset = (size - inner) / 2;
  const src = useMemo(() => rect(0, 0, Math.max(1, viewBox), Math.max(1, viewBox)), [viewBox]);
  const dst = useMemo(() => rect(offset, offset, inner, inner), [offset, inner]);

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      className={cn('items-center justify-center overflow-hidden rounded-2xl', className)}
      style={[{ width: size, height: size, backgroundColor: bg }, style]}
      {...rest}
    >
      <Canvas style={{ width: size, height: size }}>
        <Fill color={bg} />
        <FitBox src={src} dst={dst}>
          <Path path={path} color={fg} />
        </FitBox>
      </Canvas>
      {overlay ? (
        <View
          pointerEvents="none"
          className="absolute items-center justify-center rounded-lg p-1"
          style={{ backgroundColor: bg }}
        >
          {overlay}
        </View>
      ) : null}
    </View>
  );
}

function omitSource(props: QrCodeViewProps): Omit<QrCodeViewProps, 'path' | 'viewBox' | 'modules'> {
  const { path: _p, viewBox: _v, modules: _m, ...rest } = props;
  return rest;
}
